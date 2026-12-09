import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { temp } from './profile.mjs';
const { updater, newer } = await import('../src/update.mjs');
const origin = path.join(temp, 'origin');
const client = path.join(temp, 'client');
const git = (cwd, ...args) =>
  execFileSync(
    'git',
    [
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.invalid',
      '-c',
      'commit.gpgSign=false',
      '-c',
      'core.hooksPath=/dev/null',
      ...args,
    ],
    { cwd, stdio: 'pipe', encoding: 'utf8' },
  ).trim();
function release(version, broken = false) {
  fs.mkdirSync(path.join(origin, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(origin, 'package.json'), JSON.stringify({ version }));
  fs.writeFileSync(path.join(origin, 'scripts/check.mjs'), 'process.exit(' + Number(broken) + ');');
  git(origin, 'add', '.');
  git(origin, 'commit', '--allow-empty', '-m', 'Version ' + version);
}
test('only higher stable versions are offered', () => {
  assert.equal(newer('0.11.0', '0.9.52'), true);
  assert.equal(newer('1.1.0', '1.1.0'), false);
  assert.equal(newer('1.1.1-rc.1', '1.1.0'), false);
});
test('upgrade tests use local Git repositories without contacting GitHub', async (t) => {
  git(temp, 'init', '-b', 'main', origin);
  release('0.1.0');
  git(temp, 'clone', origin, client);
  const svc = updater(client, (value) => value === origin);
  await t.test(
    'rejects unknown sources',
    async () => await assert.rejects(updater(client).check(), /Unknown/),
  );
  await t.test('ignores commits without a version bump', async () => {
    release('0.1.0');
    assert.equal((await svc.check()).available, false);
  });
  await t.test('protects work in progress and detached checkouts', async () => {
    release('0.2.0');
    fs.writeFileSync(path.join(client, 'notes.txt'), 'local');
    await assert.rejects(svc.upgrade(), /local changes/);
    assert.equal(fs.readFileSync(path.join(client, 'notes.txt'), 'utf8'), 'local');
    fs.unlinkSync(path.join(client, 'notes.txt'));
    git(client, 'checkout', '--detach');
    await assert.rejects(svc.upgrade(), /main/);
    git(client, 'switch', 'main');
  });
  await t.test('advances by fast-forward after validation', async () => {
    assert.equal((await svc.upgrade()).current, '0.2.0');
    assert.equal(git(client, 'rev-parse', 'HEAD'), git(origin, 'rev-parse', 'HEAD'));
  });
  await t.test('failed checks restore the prior commit', async () => {
    const tip = git(client, 'rev-parse', 'HEAD');
    release('0.3.0', true);
    await assert.rejects(svc.upgrade(), /restored/);
    assert.equal(git(client, 'rev-parse', 'HEAD'), tip);
  });
  await t.test('diverged history is left intact', async () => {
    git(client, 'commit', '--allow-empty', '-m', 'local work');
    const tip = git(client, 'rev-parse', 'HEAD');
    await assert.rejects(svc.upgrade(), /diverged/);
    assert.equal(git(client, 'rev-parse', 'HEAD'), tip);
  });
});
