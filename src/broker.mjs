import { settings, save, configPath, object, receipt, version } from './io.mjs';
import { preferences } from './options.mjs';
import { context, editProject, inventory, manageTask, projectList, publishTool } from './projects.mjs';
import { fileAction, pickProject, pickReference } from './native.mjs';
import { metrics } from './metrics.mjs';
import { updates } from './update.mjs';

export async function request(method, args = {}) {
  const opts = settings();
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Invalid request');
  switch (method) {
    case 'prefs': {
      const patch = { ...args };
      // Code execution and unattended upgrade are local CLI decisions.
      delete patch.customScript;
      delete patch.autoUpgrade;
      const next = preferences({ ...opts, ...patch });
      save(configPath, next);
      return next;
    }
    case 'projects':
      return projectList();
    case 'add':
      return pickProject();
    case 'reference':
      return pickReference(args.id);
    case 'project':
      return context(args.id);
    case 'edit':
      return editProject(args);
    case 'task':
      return manageTask(args);
    case 'tool':
      return publishTool(args);
    case 'inventory':
      return inventory(args.id);
    case 'file':
      return fileAction(args);
    case 'metrics':
      return metrics(args.id, opts.contextSize, args.details === true);
    case 'release':
      return args.force || opts.autoCheck ? updates(false, !!args.force) : { current: version() };
    case 'upgrade':
      return updates(true);
    case 'rememberSteps': {
      const state = object(receipt);
      if (!state.liveSteps || state.originalPrefs) return false;
      const { mode, verbose } = args;
      if (!Number.isInteger(mode) || typeof verbose !== 'boolean') return false;
      state.originalPrefs = { mode, verbose };
      save(receipt, state);
      return true;
    }
    default:
      throw new Error('Unsupported action');
  }
}
