import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { gem, names, home } from './io.mjs';

const require = createRequire(import.meta.url);
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

// Decode only the wire types used by the local generation records.
export function fields(bytes) {
  const data = Buffer.from(bytes ?? []);
  const out = new Map();
  let pos = 0;
  function number() {
    let value = 0;
    for (let shift = 0; shift < 70 && pos < data.length; shift += 7) {
      const digit = data[pos++];
      value += (digit & 127) * 2 ** shift;
      if (!(digit & 128)) return value;
    }
    throw new Error('Truncated varint');
  }
  while (pos < data.length) {
    const tag = number(),
      key = Math.floor(tag / 8),
      kind = tag % 8;
    if (!key) throw new Error('Invalid field');
    if (!kind) {
      out.set(key, number());
      continue;
    }
    const size = kind === 2 ? number() : kind === 1 ? 8 : kind === 5 ? 4 : -1;
    if (size < 0 || pos + size > data.length) throw new Error('Invalid wire length');
    if (kind === 2) out.set(key, data.subarray(pos, pos + size));
    pos += size;
  }
  return out;
}

export function sample(blob) {
  const chat = fields(fields(blob).get(1));
  const use = fields(chat.get(4));
  if (!use.size) return null;
  function seconds(key) {
    const time = fields(chat.get(key));
    return (time.get(1) || 0) + (time.get(2) || 0) / 1e9;
  }
  const size = fields(fields(chat.get(9)).get(10)).get(4);
  return {
    input: use.get(2) || 0,
    cache: use.get(5) || 0,
    output: use.get(3) || 0,
    thinking: use.get(9) || 0,
    response: use.get(10) || 0,
    limit: size,
    first: seconds(11),
    stream: seconds(12),
  };
}

export function profiles() {
  const dirs = [gem];
  if (process.env.ANTIGENIUS_HOME) return dirs;
  if (process.platform === 'win32') {
    for (const dist of names('\\\\wsl.localhost\\')) {
      const parent = path.join('\\\\wsl.localhost\\', dist, 'home');
      for (const name of names(parent)) dirs.push(path.join(parent, name, '.gemini'));
    }
  } else if (process.env.WSL_DISTRO_NAME) {
    for (const user of names('/mnt/c/Users')) dirs.push(path.join('/mnt/c/Users', user, '.gemini'));
  }
  return dirs.filter((p) => fs.existsSync(p) && p !== home);
}

function database(file, work) {
  const entry = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!entry?.isFile()) return null;
  let db;
  try {
    const { DatabaseSync } = require('node:sqlite');
    db = new DatabaseSync(file, { readOnly: true });
    db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=100; PRAGMA trusted_schema=OFF;');
    return work(db);
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

function totals(db) {
  const counts = { calls: 0, input: 0, output: 0, cache: 0, thinking: 0, response: 0 };
  let last;
  for (const row of db.prepare('SELECT data FROM gen_metadata ORDER BY idx').iterate()) {
    let item;
    try {
      item = sample(row.data);
    } catch {
      continue;
    }
    if (!item) continue;
    counts.calls++;
    for (const key of ['input', 'output', 'cache', 'thinking', 'response']) counts[key] += item[key];
    last = item;
  }
  if (!last) return null;
  let turns = 0;
  try {
    turns = db.prepare('SELECT count(*) AS n FROM steps WHERE step_type = ?').get(14).n;
  } catch {}
  return { last, counts, turns };
}

const relationships = new Map();
function children(folder, id) {
  const found = [];
  const queue = new Set([id]);
  const edges = [];
  for (const name of names(folder)) {
    if (!name.endsWith('.db') || !uuid.test(name.slice(0, -3)) || name === id + '.db') continue;
    const file = path.join(folder, name);
    const mtime = fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs;
    let record = relationships.get(file);
    if (!record || record.mtime !== mtime) {
      const ids = database(file, (db) => {
        const row = db.prepare('SELECT data FROM trajectory_metadata_blob LIMIT 1').get();
        const meta = fields(row?.data);
        return [5, 6].map((key) => meta.get(key)?.toString());
      });
      record = { ids, mtime };
      relationships.set(file, record);
    }
    if (record.ids) edges.push({ file, id: name.slice(0, -3), parents: record.ids });
  }
  for (const parent of queue) {
    for (const edge of edges) {
      if (queue.has(edge.id) || !edge.parents.includes(parent)) continue;
      queue.add(edge.id);
      const stats = database(edge.file, totals);
      if (stats) found.push({ id: edge.id, ...stats.counts });
    }
  }
  return found;
}

export function metrics(id, fallback = 256000, includeChildren = false) {
  if (!uuid.test(id)) return null;
  for (const dir of profiles()) {
    const folder = path.join(dir, 'antigravity/conversations');
    const result = database(path.join(folder, id + '.db'), totals);
    if (!result) continue;
    const { last, counts } = result;
    const used = last.input + last.cache;
    return {
      ...result,
      id,
      used,
      capacity: last.limit || fallback,
      hit: counts.cache / Math.max(1, counts.input + counts.cache),
      speed: last.stream ? last.output / last.stream : null,
      children: includeChildren ? children(folder, id) : [],
    };
  }
  return null;
}
