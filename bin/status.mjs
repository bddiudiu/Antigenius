#!/usr/bin/env node
import { pathToFileURL } from 'node:url';
import { realpathSync } from 'node:fs';

const parts = new Intl.Segmenter('en', { granularity: 'grapheme' });
function width(g) {
  if (/^[\p{Mark}\u200d]+$/u.test(g)) return 0;
  return /[\p{Extended_Pictographic}\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\uff01-\uff60\u3000-\u303f]/u.test(
    g,
  )
    ? 2
    : 1;
}
export function columns(text) {
  return [...parts.segment(text)].reduce((n, g) => n + width(g.segment), 0);
}
function safe(value) {
  return String(value ?? '')
    .replace(/\p{Cc}/gu, '')
    .trim()
    .slice(0, 256);
}
function shorten(text, max) {
  if (columns(text) <= max) return text;
  let str = '',
    used = 1;
  for (const { segment } of parts.segment(text)) {
    used += width(segment);
    if (used > max) break;
    str += segment;
  }
  return str + '…';
}

export function status(
  input,
  max = input?.terminal_width ?? process.stdout.columns ?? 90,
  color = !('NO_COLOR' in process.env),
) {
  if (!input || typeof input !== 'object') return '';
  max = Math.max(1, Math.min(512, Math.trunc(Number(max)) || 90));
  const model = input.model;
  const label = safe(typeof model === 'string' ? model : (model?.display_name ?? model?.name ?? model?.id));
  const ctx = input.context_window || {};
  const capacity = ctx.context_window_size ?? ctx.max_tokens;
  const used = ctx.used_tokens ?? ctx.current_usage?.input_tokens;
  const raw = ctx.used_percentage ?? (capacity > 0 ? (used * 100) / capacity : NaN);
  const pct = Number.isFinite(Number(raw)) ? Math.min(100, Math.max(0, Math.round(raw))) : null;
  const text = pct === null ? '' : pct + '%';
  const n = Math.round(pct / 10);
  const gauge = text && '▰'.repeat(n) + '▱'.repeat(10 - n) + ' ' + text;
  const at = safe(input.vcs?.branch);
  const branch = at && at + (input.vcs.dirty ? '*' : '');
  const folder = safe(input.project_name || input.workspace_dir?.split(/[\\/]/).filter(Boolean).at(-1));
  const phase = safe(input.agent_state?.name ?? input.agent_state?.state ?? input.agent_state).replaceAll(
    '_',
    ' ',
  );
  const layouts = [
    [label, gauge, folder, branch, phase],
    [label, text, branch, phase],
    [label, text, phase],
    [label, text],
  ];
  for (const layout of layouts) {
    const display = layout.filter(Boolean).join('  ·  ');
    if (columns(display) > max) continue;
    if (!color || !text) return display;
    const tone = pct < 65 ? 36 : pct < 88 ? 33 : 31;
    return display.replace(text, '\x1b[' + tone + 'm' + text + '\x1b[0m');
  }
  const suffix = text && max > text.length + 2 ? ' ' + text : '';
  return shorten(label || text, max - suffix.length) + suffix;
}

if (process.argv[1] && pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url) {
  try {
    let raw = '';
    for await (const chunk of process.stdin.setEncoding('utf8')) {
      raw += chunk;
      if (raw.length > 1024 * 1024) throw new Error('Too large');
    }
    const value = status(JSON.parse(raw));
    if (value) process.stdout.write(value + '\n');
  } catch {
    /* Invalid status samples must not disrupt a terminal session. */
  }
}
