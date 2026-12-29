#!/usr/bin/env node
// The one way to put the docs site live. It ships origin/main, whatever is checked out here: it waits for that commit's
// CI, then runs that commit's own copy of this script in a temporary worktree. There it lints, tests, builds, deploys to
// Cloudflare Pages and proves the live site serves that build. If the proof fails and the live deployment is the one it
// made, it puts back the deployment before it.
//
// Run via: npm run deploy:site

import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ciGreen } from './release.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const OUT = path.join(ROOT, 'dist/apps/site/browser');
const SITE = 'https://i18n.ashwinsathian.com';
const PROJECT = 'ngx-runtime-i18n-site';
// The login can see more than one account, and wrangler cannot ask which one without a terminal.
const ACCOUNT =
  process.env.CLOUDFLARE_ACCOUNT_ID ?? '5e8cabf1f94e15e681dfe58d4164a8ed';
// An exact version, so a deploy never runs a wrangler published a minute ago.
const WRANGLER = ['--yes', 'wrangler@4.171.0'];

const env = { ...process.env, CLOUDFLARE_ACCOUNT_ID: ACCOUNT };
const run = (cmd, args) =>
  execFileSync(cmd, args, { cwd: ROOT, env, stdio: 'inherit' });
const read = (cmd, args) =>
  execFileSync(cmd, args, {
    cwd: ROOT,
    env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  }).trim();

/** Checks the live site once: the stamp of this build, a docs page with this build's script, and the 404 page. */
export async function check({ stamp, script, get = fetch }) {
  const page = async (url) => {
    const res = await get(`${SITE}${url}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
    return { status: res.status, body: await res.text() };
  };
  const live = await page(`/build.txt?${Date.now()}`);
  if (live.status !== 200 || live.body.trim() !== stamp)
    throw new Error(`${SITE}/build.txt is not this build.`);
  for (const url of ['/', '/docs/getting-started/']) {
    const { status, body } = await page(url);
    if (status !== 200 || !body.includes(script))
      throw new Error(`${url} returned ${status} without ${script}.`);
  }
  if ((await page(`/${script}`)).status !== 200)
    throw new Error(`/${script} is missing.`);
  if ((await page('/no-such-page')).status !== 404)
    throw new Error('An unknown page does not return 404.');
}

/** Repeats a check while the deployment spreads to Cloudflare's edge. */
export async function retry(fn, { tries = 20, wait = 3000 } = {}) {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= tries) throw e;
      await sleep(wait);
    }
  }
}

/** What was live, and the newest production deployment, before ours. */
export const snapshot = ({ canonical, deployments }) => ({
  id: canonical?.id,
  newest:
    deployments
      .map((d) => d.created_on)
      .sort()
      .at(-1) ?? '',
});

/**
 * The deployment to return to: the one live immediately before ours. Throws unless the live one is provably ours.
 * That is what was live before we started, or a deployment someone else made between then and ours.
 */
export function previousDeployment({ canonical, deployments }, before, mark) {
  if (canonical?.deployment_trigger?.metadata?.commit_message !== mark)
    throw new Error(
      `Not rolled back: live is ${canonical?.id ?? 'unknown'}, which this run did not deploy.`,
    );
  const between = deployments
    .filter(
      (d) =>
        d.id !== canonical.id &&
        d.created_on > before.newest &&
        d.created_on < canonical.created_on &&
        d.latest_stage?.name === 'deploy' &&
        d.latest_stage.status === 'success',
    )
    .sort((a, b) => a.created_on.localeCompare(b.created_on));
  const id = between.at(-1)?.id ?? before.id;
  if (!id || id === canonical.id)
    throw new Error(
      `Not rolled back: live is ${canonical.id} from this run, and nothing was live before it.`,
    );
  return id;
}

/** Deploys and smoke-tests. After a failure it restores what `previous` names, and always throws. */
export async function ship({ deploy, smoke, previous, rollback }) {
  try {
    await deploy();
    await smoke();
  } catch (e) {
    let outcome;
    try {
      const id = await previous();
      await rollback(id);
      outcome = `Rolled back to ${id}.`;
    } catch (r) {
      outcome = r.message;
    }
    throw new Error(`The deploy failed: ${e.message}\n${outcome}`, {
      cause: e,
    });
  }
}

// wrangler has no command for a Pages rollback, so this calls the API with wrangler's own login.
async function api(url, method = 'GET') {
  const auth = JSON.parse(
    read('npx', [...WRANGLER, 'auth', 'token', '--json']),
  );
  const headers =
    auth.type === 'api_key'
      ? { 'X-Auth-Key': auth.key, 'X-Auth-Email': auth.email }
      : { Authorization: `Bearer ${auth.token}` };
  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/pages/projects/${PROJECT}${url}`,
    { method, headers, signal: AbortSignal.timeout(30_000) },
  );
  const body = await res.json();
  if (!body.success)
    throw new Error(
      `Cloudflare API ${res.status}: ${JSON.stringify(body.errors)}`,
    );
  return body.result;
}

const state = async () => ({
  canonical: (await api('')).canonical_deployment,
  deployments: await api('/deployments?env=production&per_page=20'),
});

/** Runs a command in its own process group, so that stopping this script stops all of it before the clean-up. */
function runGroup(cmd, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd,
      detached: true,
      env: { ...env, NX_DAEMON: 'false', NX_WORKSPACE_ROOT_PATH: undefined },
      stdio: ['ignore', 'inherit', 'inherit'],
    });
    const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
    const stop = (s) => {
      try {
        process.kill(-child.pid, s);
      } catch {
        // It has already ended.
      }
    };
    const off = () => signals.forEach((s) => process.off(s, stop));
    signals.forEach((s) => process.on(s, stop));
    child.on('error', (e) => {
      off();
      reject(e);
    });
    child.on('exit', (code, signal) => {
      off();
      if (code === 0) resolve();
      else
        reject(
          new Error(
            signal
              ? `Stopped by ${signal}. Check what is live before deploying again.`
              : `${cmd} ${args.join(' ')} failed.`,
          ),
        );
    });
  });
}

async function fromMain() {
  run('git', ['fetch', '--quiet', 'origin', 'main']);
  const sha = read('git', ['rev-parse', 'FETCH_HEAD']);
  if (read('git', ['status', '--porcelain']))
    console.log(
      'Note: this checkout has uncommitted changes. They are not in this deploy.',
    );
  const ahead = read('git', ['rev-list', '--count', `${sha}..HEAD`]);
  if (ahead !== '0')
    console.log(
      `Note: this checkout has ${ahead} commit(s) that are not on main. They are not in this deploy.`,
    );
  await ciGreen(sha);
  const temp = realpathSync(mkdtempSync(path.join(tmpdir(), 'ngx-i18n-site-')));
  const tree = path.join(temp, 'repo');
  try {
    run('git', ['worktree', 'add', '--quiet', '--detach', tree, sha]);
    const ci = ['ci', '--ignore-scripts', '--no-audit', '--no-fund'];
    await runGroup('npm', ci, tree);
    await runGroup('node', ['tools/deploy-site.mjs', '--this-checkout'], tree);
  } finally {
    rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
    run('git', ['worktree', 'prune']);
  }
}

async function thisCheckout() {
  await state(); // Fails now, not after the build, if wrangler is not signed in.
  // Fails now if the site cannot be reached from here to test it.
  const now = await fetch(SITE, { signal: AbortSignal.timeout(10_000) });
  console.log(`${SITE} answers ${now.status} now.`);
  // Without the cache: Nx does not count the root CHANGELOG.md, which the site renders, as an input of the build.
  run('npx', [
    'nx',
    'run-many',
    '-t',
    'lint,test,copy-404',
    '-p',
    'site',
    '--skip-nx-cache',
  ]);
  const script = readFileSync(path.join(OUT, 'index.html'), 'utf8').match(
    /main-[A-Z0-9]+\.js/,
  )?.[0];
  if (!script) throw new Error('The built index.html has no main script.');
  // Unique to this run: it tells this build and this deployment apart from any other.
  const stamp = `${read('git', ['rev-parse', '--short', 'HEAD'])} ${randomUUID()}`;
  writeFileSync(path.join(OUT, 'build.txt'), `${stamp}\n`);
  const before = snapshot(await state());
  await ship({
    // --branch=main makes it a production deployment whatever branch is checked out.
    deploy: () =>
      run('npx', [
        ...WRANGLER,
        'pages',
        'deploy',
        OUT,
        `--project-name=${PROJECT}`,
        '--branch=main',
        `--commit-message=${stamp}`,
        '--commit-dirty=true',
      ]),
    smoke: () => retry(() => check({ stamp, script })),
    previous: async () => previousDeployment(await state(), before, stamp),
    rollback: (id) => api(`/deployments/${id}/rollback`, 'POST'),
  });
  console.log(`${SITE} serves ${stamp}.`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href)
  (process.argv.includes('--this-checkout')
    ? thisCheckout()
    : fromMain()
  ).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
