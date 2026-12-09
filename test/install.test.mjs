import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { file, put, get, read, cli } from './profile.mjs';
import { columns, status } from '../bin/status.mjs';

const conf = '.gemini/config/config.json',
  pb = '.gemini/antigravity/antigravity_state.pbtxt';
const rules = '.gemini/AGENTS.md',
  cfg = '.gemini/antigravity-cli/settings.json';
test('desktop installation is repeatable and only restores owned preferences', () => {
  put(conf, { userSettings: { verboseConversationSteps: false, foo: 9 } });
  put(pb, 'product_skin: PRODUCT_SKIN_NON_TECHNICAL\nother: 9\n');
  put(rules, 'Local directions\n');
  put(cfg, { theme: 'blue' });
  const result = cli('install', '--cli');
  assert.equal(result.desktop, true);
  assert.match(read(cfg).statusLine.command, /status\.mjs/);
  assert.equal(read(conf).userSettings.verboseConversationSteps, true);
  assert.match(get(pb), /SKIN_DEVELOPER/);
  cli('install', '--cli-only');
  assert.equal(cli('doctor').desktop, true);
  assert.equal(get(rules).split('antigenius:begin').length, 2);
  fs.appendFileSync(file(rules), 'New instructions');
  put(conf, { ...read(conf), other: 'keep' });
  put(cfg, { statusLine: { command: 'user override' } });
  const teardown = cli('uninstall');
  assert.equal(teardown.warnings.length, 1);
  assert.equal(get(rules), 'Local directions\nNew instructions');
  assert.equal(read(cfg).statusLine.command, 'user override');
  assert.deepEqual(read(conf), { userSettings: { verboseConversationSteps: false, foo: 9 }, other: 'keep' });
  assert.match(get(pb), /NON_TECHNICAL/);
  assert.equal(cli('uninstall').removed, false);
});
test('CLI-only keeps an existing command and never writes desktop preferences', () => {
  const original = get(conf);
  const result = cli('install', '--cli-only', '--no-rules');
  assert.equal(result.desktop, false);
  assert.equal(result.warnings.length, 1);
  assert.equal(get(conf), original);
  assert.equal(read(cfg).statusLine.command, 'user override');
  cli('install', '--cli-only', '--replace-status', '--no-rules');
  assert.match(read(cfg).statusLine.command, /status.mjs/);
  cli('uninstall');
  assert.equal(read(cfg).statusLine.command, 'user override');
});
test('bad input fails before modifying existing configuration', () => {
  put(cfg, '{');
  assert.throws(() => cli('install', '--cli-only'));
  assert.equal(get(cfg), '{');
  assert.throws(() => cli('install', '--cli-only', '--no-cli'));
  assert.throws(() => cli('config', 'visibleFiles', '99'));
});
test('settings import transfers only compatible data and ignores executable options', () => {
  put('previous.json', {
    modules: { i18n: true, claudeUxHideSidebarProjects: true, claudeUxRecentSection: false, customJs: true },
    fileCardsFoldThreshold: 7,
    cjkFontScale: '94.5',
    customScript: true,
    autoUpgrade: true,
  });
  cli('import-settings', file('previous.json'));
  const opts = cli('config');
  assert.equal(opts.visibleFiles, 7);
  assert.equal(opts.language, 'zh');
  assert.equal(opts.glyphScale, 94.5);
  assert.equal(opts.recents, 'combined');
  assert.equal(opts.customScript, false);
  assert.equal(opts.autoUpgrade, false);
});

test('service definitions use platform-appropriate launchers', async () => {
  const { servicePlan } = await import('../src/service.mjs');
  assert.match(servicePlan('linux').body, /Restart=on-failure/);
  assert.match(servicePlan('win32').body, /WScript/);
  assert.match(servicePlan('darwin').body, /antigenius\.mjs/);
});
test('terminal status fits multilingual output and rejects malformed input', () => {
  const event = {
    model: { name: '银河 🌏 model' },
    workspace_dir: '/code/maps',
    agent_state: 'running',
    context_window: { used_tokens: 50, max_tokens: 200 },
    vcs: { branch: 'trunk', dirty: true },
  };
  for (let i = 1; i < 95; i++) assert.ok(columns(status(event, i, false)) <= i);
  assert.match(status(event, 120, false), /25%.*maps.*trunk\*.*running/);
  assert.equal(columns('中🧑‍💻'), 4);
  assert.equal(
    spawnSync(process.execPath, ['bin/status.mjs'], { input: '{bad', encoding: 'utf8' }).stdout,
    '',
  );
});
