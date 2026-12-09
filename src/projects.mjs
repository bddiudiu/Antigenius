import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { home, gem, join, json, object, save, noLinks, write, read, digest, inside, names } from './io.mjs';
import { profiles } from './metrics.mjs';

const index = join('workspaces.json');
const safeName = /^[a-z0-9][a-z0-9-]{0,58}$/;
const excluded =
  /(^|[\\/])(\.git|\.ssh|\.aws|\.gnupg|\.kube|\.config|\.gemini|\.env(?:\..*)?|\.npmrc|\.netrc|credentials|id_rsa|id_ed25519)([\\/]|$)|\.(key|pem|p12|pfx)$/i;

export function projectList() {
  return Object.entries(object(noLinks(index))).map(([id, folder]) => ({
    id,
    folder,
    name: path.basename(folder),
  }));
}

// Only the local CLI or the OS folder picker may grant a new workspace.
export function enroll(folder) {
  const base = fs.realpathSync(path.resolve(folder));
  if (
    !fs.statSync(base).isDirectory() ||
    base === path.parse(base).root ||
    base === fs.realpathSync(home) ||
    excluded.test(base) ||
    inside(base, home) ||
    /^\/(?:etc|usr|bin|sbin|var\/db|System|Library|Applications)(\/|$)/.test(base)
  ) {
    throw new Error('Pick a dedicated project folder');
  }
  const id = digest(base).slice(0, 18);
  save(index, { ...object(noLinks(index)), [id]: base });
  return { id, folder: base };
}
export function forget(id) {
  const entries = object(noLinks(index));
  delete entries[id];
  save(index, entries);
}

export function workspace(id) {
  const project = projectList().find((item) => item.id === id);
  if (!project || fs.realpathSync(project.folder) !== project.folder)
    throw new Error('Workspace is not trusted');
  return project.folder;
}
export function localFile(target, initialId) {
  if (typeof target !== 'string' || !target || target.includes('\0')) throw new Error('Invalid path');
  let file = target.startsWith('file:') ? fileURLToPath(target) : target;
  if (process.env.WSL_DISTRO_NAME && /^[a-z]:[\\/]/i.test(file)) {
    file = '/mnt/' + file[0].toLowerCase() + file.slice(2).replaceAll('\\', '/');
  }
  if (!path.isAbsolute(file)) file = path.join(workspace(initialId), file);
  file = path.resolve(file);
  const item = projectList().find((p) => inside(p.folder, file));
  if (!item) throw new Error('Add this project to Antigenius first');
  const root = workspace(item.id);
  if (excluded.test(path.relative(root, file))) throw new Error('Private path');
  return noLinks(file, root);
}

const workspaceFile = (id) => join('projects', id + '.json');
function details(id) {
  workspace(id);
  const meta = { references: [], linked: [], tasks: [], ...object(noLinks(workspaceFile(id))) };
  for (const key of ['references', 'linked', 'tasks'])
    if (!Array.isArray(meta[key])) throw new Error('Invalid project data: ' + key);
  return meta;
}
export function context(id) {
  const base = workspace(id);
  const rules = noLinks(path.join(base, 'AGENTS.md'), base);
  if (fs.statSync(rules, { throwIfNoEntry: false })?.size > 1024 * 1024)
    throw new Error('AGENTS.md exceeds 1 MiB');
  const instructions = read(rules);
  const meta = details(id);
  return { ...meta, id, instructions, revision: digest(instructions + JSON.stringify(meta)) };
}
export function editProject({ id, instructions, revision, references, linked }) {
  const current = context(id);
  if (current.revision !== revision) throw new Error('Project changed on disk. Reopen it before saving.');
  if (typeof instructions !== 'string' || Buffer.byteLength(instructions) > 1024 * 1024)
    throw new Error('Invalid instructions');
  const files = [...new Set(references || [])].map((f) => localFile(f, id));
  const related = [...new Set(linked || [])].filter((k) => k !== id);
  related.forEach(workspace);
  const base = workspace(id);
  if (instructions !== current.instructions) write(path.join(base, 'AGENTS.md'), instructions, base);
  save(workspaceFile(id), { ...details(id), references: files, linked: related });
  return context(id);
}

export function schedule({ frequency, time = '09:00', day = 1, zone, custom }) {
  if (frequency === 'manual') return null;
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) || !/^[0-6]$/.test(String(day)))
    throw new Error('Invalid schedule time');
  const [h, m] = time.split(':').map(Number);
  const expressions = {
    hourly: m + ' * * * *',
    daily: m + ' ' + h + ' * * *',
    weekdays: m + ' ' + h + ' * * 1-5',
    weekly: m + ' ' + h + ' * * ' + day,
    custom,
  };
  const cron = expressions[frequency];
  if (typeof cron !== 'string' || !/^[\d*/,-]+(?: [\d*/,-]+){4}$/.test(cron))
    throw new Error('Expected five cron fields');
  const timezone = zone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  new Intl.DateTimeFormat('en', { timeZone: timezone });
  return 'CRON_TZ=' + timezone + ' ' + cron;
}

export function manageTask({ id, task, remove = false, revision }) {
  const folder = workspace(id);
  if (context(id).revision !== revision) throw new Error('Stale project revision');
  const meta = details(id);
  const old = meta.tasks.find((t) => t.key === task.key);
  if ((task.key || remove) && !old) throw new Error('Unknown task');
  const key = old?.key || randomUUID();
  if (!/^[0-9a-f-]{36}$/.test(key)) throw new Error('Invalid task id');
  const target = noLinks(path.join(gem, 'config/sidecars', 'antigenius-' + id + '-' + key, 'sidecar.json'));
  const onDisk = read(target, null);
  if (onDisk !== null && digest(onDisk) !== old?.hash)
    throw new Error('Schedule was modified outside Antigenius');
  meta.tasks = meta.tasks.filter((t) => t.key !== key);
  if (!remove) {
    const { name, prompt, model, frequency, time, zone, day, custom } = task;
    if (!name?.trim() || !prompt?.trim() || !/^[\w./:-]+$/.test(model || 'default'))
      throw new Error('Invalid task');
    const cron = schedule(task);
    const next = { key, name, prompt, model, frequency, time, zone, day, custom };
    if (cron) {
      if (!model) throw new Error('Scheduled tasks require a model identifier');
      save(target, {
        builtin: 'schedule',
        display_name: name,
        description: name,
        restart_policy: 'always',
        args: [cron, 'agentapi', 'new-conversation', '--model=' + model, '--', prompt],
        agent_permissions: { workspace_uris: [pathToFileURL(folder).href] },
      });
      next.hash = digest(read(target));
    } else if (onDisk !== null) fs.unlinkSync(target);
    meta.tasks.push(next);
  } else if (onDisk !== null) fs.unlinkSync(target);
  save(workspaceFile(id), meta);
  return context(id);
}

const registry = (kind) => path.join(gem, 'config', kind === 'skill' ? 'skills' : 'agents');
export function publishTool({ kind, name, description, body, tools = [], markdown }) {
  if (
    !['agent', 'skill'].includes(kind) ||
    !safeName.test(name) ||
    ['self', 'browser', 'research', 'deepagent', 'review-agent', 'image-generator'].includes(name)
  )
    throw new Error('Invalid or reserved name');
  const location =
    kind === 'skill' ? path.join(registry(kind), name, 'SKILL.md') : path.join(registry(kind), name + '.md');
  if (fs.existsSync(noLinks(location))) throw new Error('That name already exists');
  // Imported files provide instructions, never permissions. Rebuild a small,
  // supported header from explicit user choices instead of interpreting arbitrary YAML.
  if (markdown !== undefined) {
    const text = markdown;
    if (
      typeof text !== 'string' ||
      !/^---\r?\n[\s\S]+?\r?\n---\r?\n/.test(text) ||
      Buffer.byteLength(text) > 256000
    )
      throw new Error('Expected Markdown with front matter');
    const parsed = text.match(/^---\r?\n([\s\S]+?)\r?\n---\r?\n([\s\S]*)$/);
    const caption = parsed[1].match(/^description:\s*([^\r\n]+)$/m)?.[1];
    description = description?.trim() || caption?.trim().replace(/^["']|["']$/g, '') || name;
    body = parsed[2];
  }
  if (!Array.isArray(tools)) throw new Error('Invalid tool selection');
  if (!description?.trim() || !body?.trim()) throw new Error('Enter a description and instructions');
  const permitted = ['read_file', 'write_file', 'edit_file', 'run_command', 'manage_task', 'search_web'];
  const requested = tools.length ? tools : ['read_file', 'search_web'];
  if (!requested.every((t) => permitted.includes(t))) throw new Error('Unknown tool permission');
  const header = ['---', 'name: ' + name, 'description: ' + JSON.stringify(description)];
  if (kind === 'agent')
    header.push('subagent: true', 'mainAgent: false', 'tools: ' + JSON.stringify(requested));
  const text = [...header, '---', '', body, ''].join('\n');
  fs.mkdirSync(path.dirname(location), { recursive: true, mode: 0o700 });
  fs.writeFileSync(location, text, { flag: 'wx', mode: 0o600 });
  return { location };
}

export function inventory(id) {
  const groups = {
    skills: new Set(),
    agents: new Set(),
    rules: new Set(),
    plugins: new Set(),
    mcp: new Set(),
  };
  function scan(dir, group) {
    for (const name of names(dir)) {
      if (name.startsWith('.')) continue;
      if (group === 'skills' && !fs.existsSync(path.join(dir, name, 'SKILL.md'))) continue;
      if (['rules', 'agents'].includes(group) && !name.endsWith('.md')) continue;
      groups[group].add(name);
    }
  }
  for (const dir of profiles()) {
    const cfg = path.join(dir, 'config');
    for (const k of ['skills', 'rules', 'agents']) scan(path.join(cfg, k), k);
    if (fs.existsSync(path.join(dir, 'AGENTS.md'))) groups.rules.add('Global AGENTS.md');
    scan(path.join(dir, 'antigravity/builtin/skills'), 'skills');
    for (const parent of [path.join(cfg, 'plugins'), path.join(dir, 'antigravity/plugins')]) {
      for (const plugin of names(parent)) {
        if (plugin.startsWith('.')) continue;
        groups.plugins.add(plugin);
        for (const k of ['skills', 'agents', 'rules']) scan(path.join(parent, plugin, k), k);
      }
    }
    for (const where of [path.join(cfg, 'mcp_config.json'), path.join(dir, 'antigravity/mcp_config.json')]) {
      try {
        for (const key of Object.keys(json(where).mcpServers || {})) groups.mcp.add(key);
      } catch {}
    }
  }
  let git = null;
  if (id) {
    const cwd = workspace(id);
    if (fs.existsSync(path.join(cwd, 'AGENTS.md'))) groups.rules.add('Project AGENTS.md');
    scan(path.join(cwd, '.agents/skills'), 'skills');
    try {
      const status = execFileSync(
        'git',
        ['-c', 'core.fsmonitor=false', '--no-optional-locks', 'status', '-b', '--porcelain'],
        {
          cwd,
          encoding: 'utf8',
          timeout: 2000,
          stdio: ['ignore', 'pipe', 'ignore'],
        },
      )
        .trimEnd()
        .split('\n');
      git = { branch: status[0].slice(3), changed: status.length - 1 };
    } catch {}
  }
  return { git, ...Object.fromEntries(Object.entries(groups).map(([key, set]) => [key, [...set].sort()])) };
}
