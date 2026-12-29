import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ORDER, recover, release, runGreen, until } from './release.mjs';

const manifest = (dir) =>
  JSON.parse(
    readFileSync(new URL(`../${dir}/package.json`, import.meta.url), 'utf8'),
  );
const packages = ['core', 'angular', 'cli'].map((name) => ({
  name,
  version: '1.0.0',
}));

test('every package comes after the packages it needs', () => {
  const names = ORDER.map((dir) => manifest(dir).name);
  ORDER.forEach((dir, i) => {
    const { dependencies = {}, peerDependencies = {} } = manifest(dir);
    for (const need of Object.keys({ ...dependencies, ...peerDependencies }))
      if (names.includes(need))
        assert.ok(
          names.indexOf(need) < i,
          `${names[i]} is published before ${need}`,
        );
  });
});

test('publishes only what npm lacks, one at a time and in order', async () => {
  const log = [];
  const publish = async (tag) => {
    log.push(`start ${tag}`);
    await null;
    log.push(`end ${tag}`);
  };
  await release({
    packages,
    onNpm: (p) => p.name === 'core',
    tagged: () => false,
    publish,
  });
  assert.deepEqual(log, [
    'start angular@1.0.0',
    'end angular@1.0.0',
    'start cli@1.0.0',
    'end cli@1.0.0',
  ]);
});

test('a failure stops the packages after it', async () => {
  const tried = [];
  const publish = (tag) => {
    tried.push(tag);
    throw new Error('boom');
  };
  await assert.rejects(
    release({ packages, onNpm: () => false, tagged: () => false, publish }),
    /boom/,
  );
  assert.deepEqual(tried, ['core@1.0.0']);
});

test('running it again finishes a tagged package, then publishes the rest', async () => {
  const log = [];
  await release({
    packages,
    onNpm: () => false,
    tagged: (tag) => tag === 'core@1.0.0',
    publish: (tag) => log.push(`publish ${tag}`),
    resume: (tag) => log.push(`resume ${tag}`),
  });
  assert.deepEqual(log, [
    'resume core@1.0.0',
    'publish angular@1.0.0',
    'publish cli@1.0.0',
  ]);
});

const attempt = (n, conclusion) => ({
  databaseId: 7,
  attempt: n,
  status: conclusion ? 'completed' : 'in_progress',
  conclusion,
  url: 'u',
  jobs: [
    { name: 'build', conclusion: 'success' },
    { name: 'publish', conclusion },
  ],
});
const recoverWith = async (states) => {
  const reruns = [];
  const view = () => (states.length > 1 ? states.shift() : states[0]);
  await recover('t', { view, rerun: (id) => reruns.push(id), wait: 0 });
  return reruns;
};

test('a failed run is run again once, and its old result is not mistaken for the new one', async () => {
  const states = [attempt(1, 'failure'), attempt(1, 'failure')];
  states.push(attempt(2), attempt(2, 'success'));
  assert.deepEqual(await recoverWith(states), [7]);
  await assert.rejects(
    recoverWith([attempt(1, 'failure'), attempt(2, 'failure')]),
    /publish \(failure\).*\n.*new version/,
  );
});

test('a run that is going or has passed is not run again', async () => {
  assert.deepEqual(await recoverWith([attempt(1), attempt(1, 'success')]), []);
  assert.deepEqual(await recoverWith([attempt(1, 'success')]), []);
});

test('a tag without a run says how to clear it', async () => {
  await assert.rejects(recoverWith([undefined]), /git push origin :refs/);
});

test('a red run names the job that failed', async () => {
  const view = () => attempt(1, 'failure');
  await assert.rejects(runGreen('CI', { view }), /CI .*: publish \(failure\)/);
});

test('until gives up', async () => {
  await assert.rejects(
    until(() => '', 'a run', { tries: 2, wait: 0 }),
    /Gave up waiting for a run/,
  );
});
