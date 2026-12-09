import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'antigenius-check-'));
process.env.ANTIGENIUS_HOME = temp;
try {
  for (const dir of ['bin', 'src', 'test', 'scripts']) {
    for (const entry of fs.readdirSync(path.join(root, dir), { recursive: true })) {
      if (entry.endsWith('.mjs')) execFileSync(process.execPath, ['--check', path.join(root, dir, entry)]);
    }
  }
  const { build } = await import('../src/desktop/payload.mjs');
  const payload = await build();
  const { version } = await import('../src/io.mjs');
  assert.match(version(), /^\d+\.\d+\.\d+$/);
  assert.ok(payload.render('x', 'y').includes('Antigenius'));
  await import('../src/broker.mjs');
  const help = execFileSync(process.execPath, ['bin/antigenius.mjs', 'help'], {
    cwd: root,
    encoding: 'utf8',
  });
  assert.ok(help.includes(version()));
  console.log('Validated commands, server modules and desktop payload.');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
