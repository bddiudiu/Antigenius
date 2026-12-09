import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { defaults } from './options.mjs';
import {
  home,
  data,
  root,
  gem,
  read,
  write,
  save,
  object,
  receipt,
  configPath,
  noLinks,
  join,
  digest,
  version,
  acquire,
  names,
} from './io.mjs';
import { service, servicePlan } from './service.mjs';

const cli = path.join(gem, 'antigravity-cli/settings.json');
const stateFile = path.join(gem, 'antigravity/antigravity_state.pbtxt');
const host = path.join(gem, 'config/config.json');
const rules = path.join(gem, 'AGENTS.md');
const start = '<!-- gravitykit:begin -->';
const end = '<!-- gravitykit:end -->';
const block = [
  start,
  '## Working together',
  'Use the language of the current request. For a longer task, share a short progress note when the next action changes.',
  'Keep a visible checklist for multi-stage work using update_steps and update_focus when supported. Use ask_question for consequential choices.',
  'Finish with the result, checks performed, and any remaining constraints.',
  end,
].join('\n');
const skin = /^([ \t]*product_skin[ \t]*:[ \t]*)[A-Za-z0-9_]+[ \t]*$/m;
const desired = 'PRODUCT_SKIN_DEVELOPER';
const quote = (s) =>
  process.platform === 'win32' ? '"' + s.replaceAll('"', '""') + '"' : "'" + s.replaceAll("'", "'\\''") + "'";
const cliValue = () => ({
  type: 'command',
  enabled: true,
  command: [process.execPath, path.join(root, 'bin/status.mjs')].map(quote).join(' '),
});

function hasCli() {
  const executable = process.platform === 'win32' ? 'agy.exe' : 'agy';
  return (
    fs.existsSync(path.dirname(cli)) ||
    (!process.env.GRAVITYKIT_HOME &&
      (process.env.PATH || '').split(path.delimiter).some((dir) => fs.existsSync(path.join(dir, executable))))
  );
}

function diskField(record, key, file, field, value, warnings, protect = false) {
  const raw = read(noLinks(file), null);
  const doc = object(file);
  const name = field.at(-1);
  let cursor = doc;
  for (const level of field.slice(0, -1)) {
    cursor[level] ??= {};
    if (Array.isArray(cursor[level]) || typeof cursor[level] !== 'object')
      throw new Error('Invalid ' + field.join('.'));
    cursor = cursor[level];
  }
  const old = record.edits[key];
  const before = cursor[name];
  if (isDeepStrictEqual(before, value)) return;
  if ((old && !isDeepStrictEqual(before, old.value)) || (!old && protect && before !== undefined)) {
    warnings.push('Kept user setting: ' + field.join('.'));
    return;
  }
  cursor[name] = value;
  const output = JSON.stringify(doc, null, 2) + '\n';
  // Retain only the field we own, never a second copy of unrelated credentials.
  record.edits[key] = {
    previous: old ? old.previous : before,
    value,
    created: old?.created ?? raw === null,
    field,
  };
  save(receipt, record);
  write(file, output);
}

function installRule(record, warnings) {
  const old = read(noLinks(rules), null);
  if (record.edits.rules || old?.includes(start) || old?.includes(end)) {
    if (!old?.includes(block)) warnings.push('Kept locally edited collaboration rules');
    return;
  }
  const piece = block + (old ? '\n\n' : '\n');
  record.edits.rules = { piece, created: old === null };
  save(receipt, record);
  write(rules, piece + (old || ''));
}

function unlock(record, warnings) {
  diskField(record, 'steps', host, ['userSettings', 'verboseConversationSteps'], true, warnings);
  const content = read(noLinks(stateFile), null);
  if (content === null || record.edits.skin) return;
  const found = content.match(skin);
  if (!found || found[0].endsWith(desired)) return;
  const updated = found[1] + desired;
  record.edits.skin = { original: found[0], updated };
  save(receipt, record);
  write(
    stateFile,
    content.replace(skin, () => updated),
  );
}

function restoreField(file, edit, warnings) {
  if (!edit || !fs.existsSync(noLinks(file))) return;
  const doc = object(file);
  const leaf = edit.field.at(-1);
  const top = edit.field.length === 1 ? doc : doc[edit.field[0]];
  if (!top || !isDeepStrictEqual(top[leaf], edit.value)) {
    warnings.push('Kept changed preference: ' + leaf);
    return;
  }
  if (edit.previous === undefined) delete top[leaf];
  else top[leaf] = edit.previous;
  if (top !== doc && Object.keys(top).length === 0 && edit.created) delete doc[edit.field[0]];
  if (edit.created && !Object.keys(doc).length) fs.unlinkSync(file);
  else save(file, doc);
}

function restoreText(file, owned, replacement, created, warnings) {
  const raw = read(noLinks(file), null);
  if (raw === null) return;
  if (!raw.includes(owned)) {
    warnings.push('Kept changed file: ' + file);
    return;
  }
  const next = raw.replace(owned, () => replacement);
  if (!next && created) fs.unlinkSync(file);
  else write(file, next);
}

export function fonts() {
  if (process.platform !== 'darwin' || process.env.GRAVITYKIT_HOME) return [];
  const folder = '/Applications/Claude.app/Contents/Resources/fonts';
  const added = [];
  const record = object(receipt);
  if (!record.desktop) throw new Error('Install desktop support first');
  record.fonts ??= {};
  for (const file of names(folder)) {
    if (!/^anthropic.*\.(otf|ttf|woff2?)$/i.test(file)) continue;
    const out = path.join(home, 'Library/Fonts', file);
    if (fs.existsSync(out)) continue;
    const bytes = fs.readFileSync(path.join(folder, file));
    write(out, bytes);
    record.fonts[file] = digest(bytes);
    save(receipt, record);
    added.push(file);
  }
  return added;
}

export function install(flags) {
  const unlockFile = acquire(join('install.lock'));
  try {
    const record = object(noLinks(receipt));
    record.edits ??= {};
    const warnings = [];
    const desktop = !flags.has('--cli-only');
    const terminal = !flags.has('--no-cli') && (!desktop || flags.has('--cli') || hasCli());
    if (!terminal && !desktop) throw new Error('No installation target');
    object(noLinks(configPath));
    if (desktop && !flags.has('--no-steps') && !flags.has('--no-step-unlock')) {
      object(noLinks(host));
      noLinks(stateFile);
    }
    if (terminal && !flags.has('--no-cli-statusline')) object(noLinks(cli));
    if (!flags.has('--no-rules') && !flags.has('--no-agents-rule')) noLinks(rules);
    fs.rmSync(noLinks(join('restore.json')), { force: true });
    record.version = version();
    record.desktop = Boolean(record.desktop || desktop);
    record.cli = Boolean(record.cli || terminal);
    if (!fs.existsSync(configPath)) save(configPath, defaults);
    save(receipt, record);
    if (desktop && !flags.has('--no-steps') && !flags.has('--no-step-unlock')) {
      unlock(record, warnings);
      record.liveSteps = true;
    }
    if (!flags.has('--no-rules') && !flags.has('--no-agents-rule')) installRule(record, warnings);
    if (terminal && !flags.has('--no-cli-statusline')) {
      diskField(record, 'status', cli, ['statusLine'], cliValue(), warnings, !flags.has('--replace-status'));
    }
    if (desktop && !flags.has('--no-service') && !process.env.GRAVITYKIT_HOME) {
      const previous = record.service;
      const plan = servicePlan();
      const current = read(noLinks(plan.file), null);
      if (current !== null && current !== previous && current !== plan.body)
        throw new Error('Existing service file is not managed by GravityKit');
      record.service = plan.body;
      save(receipt, record);
      try {
        service(true, previous);
      } catch (e) {
        warnings.push('Service registration failed. Use serve in foreground. ' + e.message);
      }
    }
    save(receipt, record);
    return { desktop: record.desktop, cli: record.cli, warnings, directory: data };
  } finally {
    unlockFile();
  }
}

export function uninstall() {
  if (!fs.existsSync(receipt)) return { removed: false, warnings: [] };
  const release = acquire(join('install.lock'));
  try {
    const record = object(noLinks(receipt));
    const edits = record.edits;
    const warnings = [];
    if (record.originalPrefs) save(join('restore.json'), record.originalPrefs);
    write(join('stop'), String(Date.now()));
    let servicePending = false;
    if (record.service && !process.env.GRAVITYKIT_HOME) {
      try {
        service(false, record.service);
      } catch (err) {
        servicePending = true;
        warnings.push('Retry service removal: ' + err.message);
      }
    }
    restoreField(cli, edits.status, warnings);
    restoreField(host, edits.steps, warnings);
    if (edits.skin) restoreText(stateFile, edits.skin.updated, edits.skin.original, false, warnings);
    if (edits.rules) restoreText(rules, edits.rules.piece, '', edits.rules.created, warnings);
    for (const [name, hash] of Object.entries(record.fonts || {})) {
      if (name !== path.basename(name)) continue;
      const file = noLinks(path.join(home, 'Library/Fonts', name));
      if (fs.existsSync(file) && digest(fs.readFileSync(file)) === hash) fs.unlinkSync(file);
    }
    if (servicePending) save(receipt, { service: record.service, edits: {} });
    else fs.unlinkSync(receipt);
    return { removed: !servicePending, retained: data, warnings };
  } finally {
    release();
  }
}

export function doctor() {
  const record = object(noLinks(receipt));
  const pid = Number(read(join('server.pid')));
  let running = false;
  if (pid > 0) {
    try {
      process.kill(pid, 0);
      running = true;
    } catch {}
  }
  return {
    version: version(),
    runtime: process.version,
    platform: process.platform,
    directory: data,
    desktop: Boolean(record.desktop),
    cli: Boolean(record.cli),
    agyDetected: hasCli(),
    serviceRegistered: !!record.service && read(servicePlan().file) === record.service,
    running,
    rules: read(rules).includes(block),
    steps: object(host).userSettings?.verboseConversationSteps === true,
    terminal: isDeepStrictEqual(object(cli).statusLine, cliValue()),
  };
}
