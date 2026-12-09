import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { file, home, put, get, read, cli } from './profile.mjs';
const { enroll, context, editProject, localFile, manageTask, schedule, publishTool, inventory } =
  await import('../src/projects.mjs');
const { request } = await import('../src/broker.mjs');
put('demo/readme.txt', 'hello');
const { id } = enroll(file('demo'));

test('workspace access rejects parent escapes, sensitive names and symlinks', () => {
  assert.throws(() => enroll(home));
  assert.throws(() => localFile('../other', id));
  assert.throws(() => localFile('.env.production', id));
  fs.symlinkSync(home, file('demo', 'link'), 'dir');
  assert.throws(() => localFile('link/password', id));
  assert.equal(localFile('readme.txt', id), file('demo/readme.txt'));
  assert.equal(cli('projects')[0].id, id);
});
test('saving instructions checks disk revisions and preserves other files', async () => {
  const initial = context(id);
  const saved = editProject({ ...initial, instructions: '新指令\n', references: ['readme.txt'] });
  assert.equal(get('demo/AGENTS.md'), '新指令\n');
  assert.equal(saved.references[0], file('demo/readme.txt'));
  put('demo/AGENTS.md', 'local edit');
  assert.throws(() => editProject(saved), /changed/);
  assert.equal(await request('file', { id, target: 'readme.txt', operation: 'read' }), 'hello');
  assert.throws(() => editProject({ ...context(id), references: ['../config'] }));
});
test('native scheduled tasks persist, support edits, and preserve foreign changes', () => {
  const data = {
    name: 'Verify',
    prompt: 'Check the project',
    model: 'demo-1',
    frequency: 'weekdays',
    time: '08:15',
    zone: 'Asia/Taipei',
  };
  const added = manageTask({ id, task: data, revision: context(id).revision });
  const task = added.tasks[0];
  const target = '.gemini/config/sidecars/gravitykit-' + id + '-' + task.key + '/sidecar.json';
  assert.equal(read(target).args[0], 'CRON_TZ=Asia/Taipei 15 8 * * 1-5');
  const next = manageTask({ id, task: { ...task, frequency: 'daily' }, revision: added.revision });
  assert.equal(next.tasks[0].key, task.key);
  const before = get(target);
  put(target, '{}');
  assert.throws(() => manageTask({ id, task, remove: true, revision: next.revision }), /outside/);
  put(target, before);
  manageTask({ id, task, remove: true, revision: next.revision });
  assert.ok(!fs.existsSync(file(target)));
  assert.equal(schedule({ frequency: 'manual' }), null);
  assert.throws(() => schedule({ frequency: 'daily', time: '99:00' }));
  assert.throws(() => schedule({ frequency: 'custom', custom: '* * * * * ; hi' }));
});
test('agent and skill tools have an allowlist and cannot overwrite content', () => {
  const doc = { name: 'issue-triage', description: 'Summarize reports', body: 'Read reports' };
  publishTool({ kind: 'skill', ...doc });
  assert.throws(() => publishTool({ kind: 'skill', ...doc }));
  publishTool({ kind: 'agent', ...doc });
  assert.throws(() => publishTool({ ...doc, kind: 'agent', name: 'other', tools: ['unknown'] }));
  assert.throws(() => publishTool({ ...doc, name: '../evil', kind: 'skill' }));
  assert.deepEqual(inventory(id).skills, ['issue-triage']);
  assert.deepEqual(inventory(id).agents, ['issue-triage.md']);
  publishTool({
    kind: 'agent',
    name: 'imported',
    markdown: '---\nname: other\ntools: [unrelated]\ndescription: Imported\n---\nReview local changes',
  });
  const imported = get('.gemini/config/agents/imported.md');
  assert.match(imported, /name: imported/);
  assert.doesNotMatch(imported, /unrelated|name: other/);
});
test('page RPC cannot grant trust or enable arbitrary script execution', async () => {
  await assert.rejects(request('trust', { folder: home }));
  const cfg = await request('prefs', {
    visibleFiles: 99,
    clipLength: 105,
    customScript: true,
    autoUpgrade: true,
  });
  assert.equal(cfg.customScript, false);
  assert.equal(cfg.autoUpgrade, false);
  assert.equal(cfg.visibleFiles, 15);
  assert.equal(cfg.clipLength, 1000);
});
