import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { acquire, join, root, save, json } from './io.mjs';

const invoke = promisify(execFile);
const originPattern = /^(?:https:\/\/github\.com\/|git@github\.com:)bddiudiu\/gravitykit(?:\.git)?$/i;

export function newer(remote, current) {
  const parse = (x) => /^(\d+)\.(\d+)\.(\d+)$/.exec(x)?.slice(1).map(Number);
  const a = parse(remote),
    b = parse(current);
  if (!a || !b) return false;
  const index = a.findIndex((v, i) => v !== b[i]);
  return index !== -1 && a[index] > b[index];
}

export function updater(repo = root, allowed = (value) => originPattern.test(value)) {
  const git = async (...args) =>
    (
      await invoke('git', ['-c', 'core.hooksPath=/dev/null', ...args], {
        cwd: repo,
        timeout: 35000,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      })
    ).stdout.trim();
  const here = () => json(path.join(repo, 'package.json')).version;
  const clean = async () => {
    if ((await git('branch', '--show-current')) !== 'main') return 'Switch to main before upgrading';
    if (await git('status', '--porcelain')) return 'Save local changes before upgrading';
    return '';
  };
  async function check() {
    const current = here();
    const remote = await git('remote', 'get-url', 'origin');
    if (!allowed(remote)) throw new Error('Unknown update source');
    await git('fetch', '--no-tags', 'origin', 'refs/heads/main:refs/remotes/origin/main');
    const target = await git('rev-parse', 'refs/remotes/origin/main');
    const base = await git('rev-parse', 'HEAD');
    const [ahead, behind] = (await git('rev-list', '--left-right', '--count', base + '...' + target))
      .split(/\s+/)
      .map(Number);
    const latest = JSON.parse(await git('show', target + ':package.json')).version;
    const reason = (await clean()) || (ahead > 0 ? 'History diverged or local commits exist' : '');
    return {
      current,
      latest,
      target,
      base,
      ahead,
      behind,
      reason,
      title: await git('log', '-1', '--format=%s', target),
      available: behind > 0 && newer(latest, current),
    };
  }
  async function upgrade() {
    const release = acquire(join('upgrade.lock'));
    try {
      const info = await check();
      if (info.reason) throw new Error(info.reason);
      if (!info.available) return { ...info, upgraded: false };
      if ((await clean()) || (await git('rev-parse', 'HEAD')) !== info.base)
        throw new Error('Checkout changed during upgrade');
      await git('merge', '--ff-only', info.target);
      try {
        await invoke(process.execPath, ['scripts/check.mjs'], { cwd: repo, timeout: 35000 });
        if (here() !== info.latest) throw new Error('Unexpected version');
      } catch (e) {
        if ((await git('rev-parse', 'HEAD')) === info.target && !(await clean())) {
          await git('reset', '--keep', info.base);
          throw new Error('Validation failed. Previous version restored.', { cause: e });
        }
        throw new Error('Validation failed and files changed. Inspect this checkout before continuing.', {
          cause: e,
        });
      }
      return { current: here(), upgraded: true, available: false, title: info.title };
    } finally {
      release();
    }
  }
  return { check, upgrade };
}

let inFlight;
export async function updates(apply = false, force = false) {
  const cache = join('release.json');
  const stored = json(cache);
  if (!apply && !force && stored.time > Date.now() - 4 * 3600000) return stored;
  if (inFlight && !apply) return inFlight;
  const service = updater();
  const request = (apply ? service.upgrade() : service.check()).then((result) => {
    const value = { ...result, time: Date.now() };
    save(cache, value);
    return value;
  });
  inFlight = request;
  try {
    return await request;
  } finally {
    if (request === inFlight) inFlight = null;
  }
}
