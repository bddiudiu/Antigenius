import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after } from 'node:test';
import { execFileSync } from 'node:child_process';

export const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'antigenius-test-')));
export const home = path.join(temp, 'home');
fs.mkdirSync(home);
process.env.ANTIGENIUS_HOME = home;
export const file = (...parts) => path.join(home, ...parts);
export const get = (name) => fs.readFileSync(file(name), 'utf8');
export const read = (name) => JSON.parse(get(name));
export function put(name, value) {
  fs.mkdirSync(path.dirname(file(name)), { recursive: true });
  fs.writeFileSync(file(name), typeof value === 'string' ? value : JSON.stringify(value));
}
export function cli(...args) {
  const result = execFileSync(process.execPath, ['bin/antigenius.mjs', ...args], {
    encoding: 'utf8',
    stdio: 'pipe',
  });
  return JSON.parse(result);
}
after(() => fs.rmSync(temp, { recursive: true, force: true }));
