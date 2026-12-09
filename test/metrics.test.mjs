import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import { file } from './profile.mjs';
const { metrics, sample, fields } = await import('../src/metrics.mjs');
const fixture = Buffer.from([
  10, 22, 34, 10, 16, 40, 24, 24, 40, 60, 72, 4, 80, 20, 90, 2, 8, 1, 98, 2, 8, 2, 8, 0,
]);
test('partial and malformed protobuf records do not fabricate usage', () => {
  assert.equal(sample(Buffer.alloc(0)), null);
  assert.throws(() => fields([10, 99, 0]));
  assert.throws(() => fields([0]));
  assert.throws(() => fields([128]));
  assert.equal(metrics('../secrets'), null);
});
test('read-only SQLite sampling covers output, cache, first token and stream speed', () => {
  const id = 'b66ee4fc-2fdd-49d4-8dd2-a8d2951e97a5';
  const folder = file('.gemini/antigravity/conversations');
  fs.mkdirSync(folder, { recursive: true });
  const location = folder + '/' + id + '.db';
  const db = new DatabaseSync(location);
  db.exec(
    'create table gen_metadata(idx integer,data blob); create table steps(step_type integer);insert into steps values(14);',
  );
  db.prepare('insert into gen_metadata values(1,?)').run(fixture);
  db.close();
  const before = fs.readFileSync(location);
  const stats = metrics(id, 1000);
  assert.equal(stats.used, 100);
  assert.equal(stats.speed, 12);
  assert.equal(stats.hit, 0.6);
  assert.equal(stats.turns, 1);
  assert.equal(stats.last.first, 1);
  assert.equal(stats.counts.thinking, 4);
  assert.deepEqual(fs.readFileSync(location), before);
});
