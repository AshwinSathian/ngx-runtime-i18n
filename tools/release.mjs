#!/usr/bin/env node
// Publishes every package whose version in package.json is not on npm yet, in dependency order.
// One tag is pushed at a time, and the next waits until npm serves the last one: GitHub starts no workflow when
// more than three tags arrive in one push, and angular must not reach npm before the core it needs.
//
// It releases origin/main, whatever is checked out here, once CI is green. Running it again after a failure continues.
//
// Run via: npm run release   (add `-- --dry-run` to only print the plan)

import { execFileSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

export const ORDER = [
  'libs/runtime-i18n',
  'libs/runtime-i18n-angular',
  'libs/runtime-i18n-material',
  'libs/runtime-i18n-primeng',
  'libs/runtime-i18n-schematics',
  'tools/cli',
];

const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit' });
const read = (cmd, args) =>
  execFileSync(cmd, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  }).trim();

/**
 * Publishes the packages npm does not have yet, in the order given. Stops at the first failure.
 * A package whose tag is already there failed last time, so its workflow is run again instead of pushing the tag twice.
 */
export async function release({ packages, onNpm, tagged, publish, resume }) {
  const todo = [];
  for (const p of packages) if (!(await onNpm(p))) todo.push(p);
  for (const p of todo) {
    const tag = `${p.name}@${p.version}`;
    await ((await tagged(tag)) ? resume : publish)(tag, p);
  }
  return todo;
}

/** Waits for a workflow run and returns it. Throws with the names of the jobs that failed. `after` skips older attempts. */
export async function runGreen(
  what,
  { view, after = 0, tries = 240, wait = 15_000 },
) {
  const done = await until(
    async () => {
      const r = await view();
      return r && r.attempt > after && r.status === 'completed' && r;
    },
    what,
    { tries, wait },
  );
  if (done.conclusion === 'success') return done;
  const failed = done.jobs
    .filter((j) => !['success', 'skipped'].includes(j.conclusion))
    .map((j) => `${j.name} (${j.conclusion})`);
  throw new Error(
    `${what} ended in ${done.conclusion}: ${failed.join(', ') || 'no job ran'}. ${done.url}`,
  );
}

/** Finishes a tag whose publish did not reach npm: waits for its run, or runs the failed jobs again once. */
export async function recover(tag, { view, rerun, wait }) {
  const last = await view();
  if (!last)
    throw new Error(
      `The tag ${tag} has no release run, so nothing was published. Delete it with \`git push origin :refs/tags/${tag}\` and run this again.`,
    );
  if (last.status === 'completed' && last.conclusion === 'success') return;
  const after = last.status === 'completed' ? last.attempt : 0;
  if (after) await rerun(last.databaseId);
  try {
    await runGreen(`The release run of ${tag}`, { view, after, wait });
  } catch (e) {
    throw new Error(
      `${e.message}\nIf the cause is in the code, fix it and release a new version: a tag always builds the commit it points at.`,
      { cause: e },
    );
  }
}

/** Calls `fn` until it returns something truthy. */
export async function until(fn, what, { tries = 120, wait = 5000 } = {}) {
  for (let i = 0; i < tries; i++) {
    if (i) await sleep(wait);
    const value = await fn();
    if (value) return value;
  }
  throw new Error(`Gave up waiting for ${what}.`);
}

async function onNpm({ name, version }) {
  const res = await fetch(
    `https://registry.npmjs.org/${name.replace('/', '%2f')}/${version}`,
    {
      signal: AbortSignal.timeout(30_000),
    },
  );
  if (res.ok || res.status === 404) return res.ok;
  throw new Error(`npm answered ${res.status} for ${name}@${version}.`);
}

/** Reads the newest run of a workflow that matches `args`, or undefined. */
export const viewRun =
  (...args) =>
  () =>
    JSON.parse(
      read('gh', [
        ...['run', 'list', ...args, '--limit', '1', '--json'],
        'databaseId,attempt,status,conclusion,url',
      ]),
    ).map((r) =>
      r.status === 'completed'
        ? {
            ...r,
            ...JSON.parse(
              read('gh', ['run', 'view', `${r.databaseId}`, '--json', 'jobs']),
            ),
          }
        : r,
    )[0];

/** Waits until CI has passed on a commit of main. */
export const ciGreen = (sha) =>
  runGreen(`CI on main (${sha.slice(0, 7)})`, {
    view: viewRun('--workflow', 'ci.yml', '--branch', 'main', '--commit', sha),
  });

async function main() {
  const dry = process.argv.includes('--dry-run');
  // Everything is read from origin/main, so what is checked out here does not matter.
  run('git', ['fetch', '--quiet', 'origin', 'main']);
  const sha = read('git', ['rev-parse', 'FETCH_HEAD']);
  const packages = ORDER.map((dir) =>
    JSON.parse(read('git', ['show', `${sha}:${dir}/package.json`])),
  );
  if (!dry) await ciGreen(sha);
  const releaseRun = (tag) =>
    viewRun('--workflow', 'release.yml', '--branch', tag);
  const served = async (tag, p) => {
    await until(() => onNpm(p), `${tag} on npm`);
    console.log(`Published ${tag}.`);
  };
  const done = await release({
    packages,
    onNpm,
    tagged: (tag) =>
      read('git', ['ls-remote', 'origin', `refs/tags/${tag}`]) !== '',
    publish: async (tag, p) => {
      if (dry) return console.log(`Would publish ${tag}.`);
      run('git', ['push', 'origin', `${sha}:refs/tags/${tag}`]);
      await runGreen(`The release run of ${tag}`, { view: releaseRun(tag) });
      await served(tag, p);
    },
    resume: async (tag, p) => {
      if (dry)
        return console.log(`Would finish ${tag}, which is tagged already.`);
      await recover(tag, {
        view: releaseRun(tag),
        rerun: (id) => run('gh', ['run', 'rerun', `${id}`, '--failed']),
      });
      await served(tag, p);
    },
  });
  if (!done.length) console.log('npm already has every version on main.');
}

if (import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
