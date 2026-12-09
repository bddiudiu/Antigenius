import { configPath, settings, object, save } from './io.mjs';
import { preferences } from './options.mjs';

// Only map data keys. A legacy installation, its assets and its code stay untouched.
const renamed = {
  antiClaudeEnabled: 'active',
  metrics: 'usage',
  zoomShortcuts: 'zoom',
  claudeUxCollapseAnimation: 'animate',
  claudeUxRunningTimer: 'timer',
  claudeUxContextRing: 'ring',
  claudeUxModelMenu: 'modelPicker',
  claudeUxInlineUndo: 'revise',
  claudeUxLongPasteAttach: 'clip',
  claudeUxFolderStatus: 'badges',
  claudeUxProjects: 'workspaces',
  claudeUxCustomizations: 'library',
  claudeUxCodeFold: 'foldCode',
  claudeUxFileReveal: 'fileMenu',
  claudeUxOverviewPanel: 'insight',
  claudeUxFileCards: 'files',
};
export function translateSettings(source) {
  const patch = {};
  const flags = source.modules || {};
  for (const [old, key] of Object.entries(renamed)) {
    if (typeof flags[old] === 'boolean') patch[key] = flags[old];
  }
  if (typeof flags.i18n === 'boolean') patch.language = flags.i18n ? 'zh' : 'en';
  if (flags.claudeUxTurnEndFold === true) patch.timeline = 'summary';
  else if (typeof flags.claudeUxStepUnfold === 'boolean')
    patch.timeline = flags.claudeUxStepUnfold ? 'open' : 'native';
  if (
    typeof flags.claudeUxHideSidebarProjects === 'boolean' ||
    typeof flags.claudeUxRecentSection === 'boolean'
  ) {
    patch.recents = flags.claudeUxHideSidebarProjects
      ? 'combined'
      : flags.claudeUxRecentSection
        ? 'extra'
        : 'native';
  }
  for (const [from, to] of Object.entries({
    longPasteThreshold: 'clipLength',
    fileCardsFoldThreshold: 'visibleFiles',
    contextLimit: 'contextSize',
    cjkFontScale: 'glyphScale',
  })) {
    const num = source[from];
    if ((typeof num === 'number' || (typeof num === 'string' && num.trim())) && Number.isFinite(Number(num)))
      patch[to] = Number(num);
  }
  return patch;
}
export function importSettings(file) {
  if (!file || !file.endsWith('.json')) throw new Error('Choose a settings JSON file');
  const patch = translateSettings(object(file));
  if (!Object.keys(patch).length) throw new Error('No compatible settings found');
  const current = settings();
  const next = preferences({ ...current, ...patch });
  save(configPath, next);
  return { changed: Object.keys(patch).filter((key) => current[key] !== next[key]) };
}
