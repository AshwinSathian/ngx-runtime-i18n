import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  check,
  previousDeployment,
  retry,
  ship,
  snapshot,
} from './deploy-site.mjs';

const fail = () => {
  throw new Error('boom');
};

// A fake Pages project: the newest deployment is live until a rollback points somewhere else.
const pages = () => {
  const s = { canonical: null, deployments: [] };
  const put = (id, commit_message, status = 'success') => {
    const d = {
      id,
      created_on: `2026-01-01T00:00:0${s.deployments.length}Z`,
      deployment_trigger: { metadata: { commit_message } },
      latest_stage: { name: 'deploy', status },
    };
    s.deployments.unshift(d);
    if (status === 'success') s.canonical = d;
  };
  const rollback = (id) => {
    s.canonical = s.deployments.find((d) => d.id === id);
  };
  put('old', 'theirs');
  const steps = (more = {}) => {
    const before = snapshot(s);
    return {
      deploy: () => put('ours', 'mark'),
      smoke: () => null,
      previous: () => previousDeployment(s, before, 'mark'),
      rollback,
      ...more,
    };
  };
  return { put, rollback, steps, live: () => s.canonical.id };
};

test('a good deploy stays live', async () => {
  const p = pages();
  await ship(p.steps());
  assert.equal(p.live(), 'ours');
});

test('a failed smoke test restores the previous deployment and still fails', async () => {
  const p = pages();
  await assert.rejects(
    ship(p.steps({ smoke: fail })),
    /boom\nRolled back to old/,
  );
  assert.equal(p.live(), 'old');
});

test('a deploy that never went live is not rolled back', async () => {
  const p = pages();
  await assert.rejects(ship(p.steps({ deploy: fail })), /live is old/);
  assert.equal(p.live(), 'old');
});

test("race: someone else's deploy that replaced ours is left alone", async () => {
  const p = pages();
  const smoke = () => {
    p.put('newer', 'theirs');
    fail();
  };
  await assert.rejects(
    ship(p.steps({ smoke })),
    /newer, which this run did not/,
  );
  assert.equal(p.live(), 'newer');
});

test('race: a rollback returns to a deploy that landed just before ours', async () => {
  const p = pages();
  const deploy = () => {
    p.put('between', 'theirs');
    p.put('broken', 'theirs', 'failure');
    p.put('ours', 'mark');
  };
  await assert.rejects(ship(p.steps({ deploy, smoke: fail })));
  assert.equal(p.live(), 'between');
});

test('a deployment that was rolled back earlier does not come back', async () => {
  const p = pages();
  p.put('bad', 'theirs');
  p.rollback('old');
  await assert.rejects(ship(p.steps({ smoke: fail })));
  assert.equal(p.live(), 'old');
});

test('a failed rollback is reported with the first failure', async () => {
  const p = pages();
  const rollback = () => {
    throw new Error('api down');
  };
  await assert.rejects(
    ship(p.steps({ smoke: fail, rollback })),
    /boom\napi down/,
  );
});

const site =
  (over = {}) =>
  async (url) => {
    const p = new URL(url).pathname;
    const pages = {
      '/build.txt': 'abc 1\n',
      '/': 'main-A1.js',
      '/docs/getting-started/': 'main-A1.js',
      '/main-A1.js': 'js',
      ...over,
    };
    return p in pages
      ? new Response(pages[p])
      : new Response('', { status: 404 });
  };
const build = { stamp: 'abc 1', script: 'main-A1.js' };

test('the smoke test passes only for this build', async () => {
  await check({ ...build, get: site() });
  await assert.rejects(
    check({ ...build, get: site({ '/build.txt': 'abc 0\n' }) }),
    /not this build/,
  );
  await assert.rejects(
    check({ ...build, get: site({ '/docs/getting-started/': 'main-B2.js' }) }),
    /getting-started/,
  );
  await assert.rejects(
    check({ ...build, get: site({ '/no-such-page': 'home' }) }),
    /404/,
  );
});

test('retry waits for a slow edge and gives up in the end', async () => {
  let n = 0;
  await retry(() => (++n < 3 ? fail() : n), { wait: 0 });
  assert.equal(n, 3);
  await assert.rejects(retry(fail, { tries: 2, wait: 0 }), /boom/);
});
