import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { preferences } from './options.mjs';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const home = path.resolve(process.env.GRAVITYKIT_HOME || os.homedir());
export const gem = path.join(home, '.gemini');
export const data = path.join(gem, 'gravitykit');
export const join = (...parts) => path.join(data, ...parts);
export const configPath = join('settings.json');
export const receipt = join('installation.json');
export const digest = (input) => crypto.createHash('sha256').update(input).digest('hex');
export const stringify = (obj) => JSON.stringify(obj, null, 2) + '\n';

export function read(file, missing = '') {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return missing;
    throw e;
  }
}

export function json(file, missing = {}) {
  const raw = read(file, null);
  if (raw === null) return missing;
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('Invalid JSON in ' + file + '. No changes made to this file.');
  }
}

export function object(file) {
  const value = json(file);
  if (!value || Array.isArray(value) || typeof value !== 'object') {
    throw new Error('Expected an object in ' + file);
  }
  return value;
}

export const settings = () => preferences(object(configPath));
export const version = () => json(path.join(root, 'package.json')).version;
export const inside = (base, file) => {
  const delta = path.relative(base, file);
  return !path.isAbsolute(delta) && delta !== '..' && !delta.startsWith('..' + path.sep);
};

export function noLinks(file, base = home) {
  const full = path.resolve(file);
  if (!inside(base, full)) throw new Error('Outside allowed directory');
  let current = base;
  for (const part of path.relative(base, full).split(path.sep)) {
    current = path.join(current, part);
    if (fs.lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) {
      throw new Error('Symbolic link refused: ' + current);
    }
  }
  return full;
}

export function write(file, content, base = home) {
  noLinks(file, base);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = file + '.' + crypto.randomUUID() + '.part';
  try {
    const mode = fs.statSync(file, { throwIfNoEntry: false })?.mode & 0o777;
    fs.writeFileSync(tmp, content, { flag: 'wx', mode: mode || 0o600 });
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

export function save(file, obj, base) {
  write(file, stringify(obj), base);
}

export function names(folder) {
  try {
    return fs.readdirSync(folder);
  } catch (err) {
    if (['ENOENT', 'ENOTDIR', 'EACCES'].includes(err.code)) return [];
    throw err;
  }
}

export function acquire(file) {
  noLinks(file);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const id = String(process.pid);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.writeFileSync(file, id, { flag: 'wx', mode: 0o600 });
      return () => {
        if (read(file) === id) fs.unlinkSync(file);
      };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      const pid = Number(read(file));
      if (!Number.isInteger(pid) || pid < 1) throw new Error('Invalid lock: ' + file, { cause: error });
      try {
        process.kill(pid, 0);
      } catch (e) {
        if (e.code === 'ESRCH') {
          fs.unlinkSync(file);
          continue;
        }
        throw e;
      }
      throw new Error('Already running (pid ' + pid + ')', { cause: error });
    }
  }
  throw new Error('Cannot acquire lock');
}
