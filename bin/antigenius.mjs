#!/usr/bin/env node
import { configPath, save, settings, version } from '../src/io.mjs';
import { defaults, preferences } from '../src/options.mjs';
import { doctor, fonts, install, uninstall } from '../src/install.mjs';
import { enroll, forget, projectList } from '../src/projects.mjs';
import { launch } from '../src/service.mjs';
import { updates } from '../src/update.mjs';
import { ports } from '../src/desktop/transport.mjs';
import { importSettings } from '../src/transfer.mjs';
import { probe } from '../src/desktop/probe.mjs';
import { serve } from '../src/desktop/server.mjs';

const [action = 'help', ...args] = process.argv.slice(2);
const flags = new Set(args);
const help = [
  'Antigenius ' + version(),
  '  install [--cli-only | --cli | --no-cli] [--no-service] [--no-steps] [--no-rules]',
  '  serve                       Connect to Antigravity on localhost',
  '  launch                      Start Antigravity with local debugging',
  '  doctor                      Show setup and detected ports',
  '  probe                       Inspect desktop compatibility without installing',
  '  trust <folder> | forget <id> | projects',
  '  import-settings <file.json>  Import compatible data preferences only',
  '  config [key value]          Read or change a preference',
  '  check-update | upgrade | auto-update-on | auto-update-off',
  '  sync-fonts | uninstall',
].join('\n');

function change(key, raw) {
  if (!Object.hasOwn(defaults, key)) throw new Error('Unknown key: ' + key);
  const value = typeof defaults[key] === 'string' ? raw : JSON.parse(raw);
  const opts = preferences({ ...settings(), [key]: value });
  if (opts[key] !== value) throw new Error('Invalid preference value');
  save(configPath, opts);
  return { [key]: value };
}
async function execute() {
  switch (action) {
    case 'help':
    case '-h':
    case '--help':
      return help;
    case '-v':
    case '--version':
      return version();
    case 'install': {
      const allowed = [
        '--cli',
        '--cli-only',
        '--no-cli',
        '--no-rules',
        '--no-agents-rule',
        '--no-steps',
        '--no-step-unlock',
        '--replace-status',
        '--no-cli-statusline',
        '--no-service',
        '--no-auto-update',
      ];
      for (const f of args) if (!allowed.includes(f)) throw new Error('Unknown option ' + f);
      if (flags.has('--no-cli') && (flags.has('--cli') || flags.has('--cli-only')))
        throw new Error('Choose one CLI mode');
      const result = install(flags);
      if (flags.has('--no-auto-update')) change('autoUpgrade', 'false');
      return result;
    }
    case 'probe':
      return probe();
    case 'doctor':
      return { ...doctor(), ports: ports() };
    case 'serve':
      return serve();
    case 'launch':
      return launch();
    case 'trust':
      if (!args[0]) throw new Error('Specify a workspace path');
      return enroll(args[0]);
    case 'forget':
      forget(args[0]);
      return projectList();
    case 'projects':
      return projectList();
    case 'import-settings':
      return importSettings(args[0]);
    case 'config':
      return args.length ? change(args[0], args[1]) : settings();
    case 'check-update':
      return updates(false, true);
    case 'upgrade':
    case 'sync-upgrade':
      return updates(true);
    case 'auto-update-on':
    case 'auto-update-off':
      return change('autoUpgrade', action.endsWith('on') ? 'true' : 'false');
    case 'sync-fonts':
      return fonts();
    case 'uninstall':
      return uninstall();
    default:
      throw new Error('Unknown command: ' + action + '\n' + help);
  }
}
try {
  const result = await execute();
  if (result !== undefined)
    console.log(typeof result === 'string' ? result : JSON.stringify(result, null, 2));
} catch (error) {
  console.error('Antigenius:', error.message);
  process.exitCode = 1;
}
