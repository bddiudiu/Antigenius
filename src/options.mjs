export const defaults = Object.freeze({
  active: true,
  skin: true,
  language: 'en',
  glyphScale: 95,
  zoom: true,
  timeline: 'open',
  animate: true,
  timer: true,
  foldCode: true,
  codeLines: 40,
  files: true,
  fileMenu: true,
  visibleFiles: 4,
  revise: true,
  clip: false,
  clipLength: 2000,
  recents: 'combined',
  badges: true,
  workspaces: true,
  library: true,
  insight: true,
  modelPicker: true,
  usage: true,
  ring: true,
  contextSize: 256000,
  accent: '',
  customStyle: true,
  customScript: false,
  autoCheck: true,
  autoUpgrade: false,
});

const limits = {
  glyphScale: [94.5, 95, 100],
  language: ['en', 'zh'],
  timeline: ['open', 'native', 'summary'],
  recents: ['combined', 'extra', 'native'],
};

export function preferences(input = {}) {
  const result = { ...defaults };
  for (const [key, initial] of Object.entries(defaults)) {
    const value = input?.[key];
    if (Object.hasOwn(limits, key)) {
      if (limits[key].includes(value)) result[key] = value;
    } else if (typeof initial === 'boolean' && typeof value === 'boolean') {
      result[key] = value;
    } else if (key === 'accent' && typeof value === 'string' && /^#[a-f0-9]{6}$/i.test(value)) {
      result.accent = value;
    }
  }
  for (const [key, low, high] of [
    ['visibleFiles', 1, 15],
    ['clipLength', 1000, 8000],
    ['codeLines', 8, 500],
    ['contextSize', 1024, 10000000],
  ]) {
    const n = input?.[key];
    if (Number.isFinite(n)) result[key] = Math.max(low, Math.min(high, Math.round(n)));
  }
  return result;
}
