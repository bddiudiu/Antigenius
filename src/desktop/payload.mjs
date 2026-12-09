import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { pathToFileURL } from 'node:url';
import { root, join, settings, digest, version, object, receipt, read, noLinks } from '../io.mjs';

const folder = path.join(root, 'src/client');
const features = [
  'shell',
  'preferences',
  'conversation',
  'composer',
  'usage',
  'workspaces',
  'library',
  'translate',
];
let previous;
export async function build() {
  const opts = settings();
  const css =
    read(path.join(folder, 'theme.css')) +
    '\n' +
    (opts.customStyle ? read(noLinks(join('personal.css'))) : '');
  const script = opts.customScript ? read(noLinks(join('personal.js'))) : '';
  const translations = { ...object(path.join(folder, 'zh.json')), ...object(noLinks(join('zh.json'))) };
  const state = object(receipt);
  const info = {
    opts,
    css,
    translations,
    version: version(),
    liveSteps: !!state.liveSteps,
    platform: process.platform,
  };
  const files = features.map((name) => path.join(folder, name + '.mjs'));
  const revisions = files.map((file) => digest(fs.readFileSync(file)));
  const hash = digest(JSON.stringify(info) + script + revisions.join(''));
  if (previous?.hash === hash) return previous;
  const loaded = await Promise.all(
    files.map((file, i) => import(pathToFileURL(file).href + '?v=' + revisions[i])),
  );
  const [main, ...modules] = loaded.map((entry) => entry.mount.toString());
  if (script.trim()) modules.push('function local(api){\n' + script + '\n}');
  const source = '(' + main + ')(' + JSON.stringify(info) + ',[' + modules.join(',\n') + '],';
  const render = (binding, token) => source + JSON.stringify(binding) + ',' + JSON.stringify(token) + ')';
  new vm.Script(render('test', 'token'));
  previous = { hash, render };
  return previous;
}
