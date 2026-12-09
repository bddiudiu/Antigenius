// Exercise a real DevTools connection in a throwaway profile, without a user session.
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'gk-browser-'));
process.env.ANTIGENIUS_HOME = temp;
const { Channel, Desktop } = await import('../src/desktop/transport.mjs');
const { build } = await import('../src/desktop/payload.mjs');
const { request } = await import('../src/broker.mjs');
const { save, configPath } = await import('../src/io.mjs');
const chrome =
  process.env.CHROME_BIN ||
  (process.platform === 'darwin'
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    : 'google-chrome');
const server = http.createServer((_, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
  });
  res.end(
    '<!doctype html><title>Antigenius test fixture</title><body><nav data-testid="settings-sidebar"><button>Settings</button></nav>' +
      '<article data-testid="agent-response">' +
      Array.from({ length: 6 }, (_, i) => '<a href="file:///tmp/f' + i + '.md">file</a> ').join('') +
      '</article></body>',
  );
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = 'http://127.0.0.1:' + server.address().port;
const browser = spawn(
  chrome,
  [
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--user-data-dir=' + temp,
    '--remote-debugging-port=0',
    base,
  ],
  { stdio: 'ignore' },
);
let app;
try {
  let page, port;
  for (let i = 0; i < 120 && !page; i++) {
    await sleep(100);
    try {
      port = fs.readFileSync(path.join(temp, 'DevToolsActivePort'), 'utf8').split('\n')[0];
      const response = await fetch('http://127.0.0.1:' + port + '/json/list');
      page = (await response.json()).find((p) => p.url === base + '/');
    } catch {}
  }
  assert.ok(page, 'Chrome failed to start. Set CHROME_BIN to your browser executable.');
  const channel = new Channel('ws://127.0.0.1:' + port + '/devtools/page/' + page.id);
  app = await new Desktop(channel, request).start();
  const ev = (js) => channel.evaluate(js);
  let ready = false;
  for (let n = 0; n < 120; n++) {
    ready = await ev(
      "document.readyState==='complete' && !!document.querySelector('[data-testid=settings-sidebar]')",
    ).catch(() => false);
    if (ready) break;
    await sleep(50);
  }
  assert.ok(ready, 'Fixture not ready');
  assert.equal(await app.probe(), null, 'Ordinary localhost must be rejected');
  assert.equal(await ev('!!window.__antigenius'), false);
  // Simulate the host boundary in this test tab only. No identifying override exists in production.
  await ev(
    "Object.defineProperty(window,'electronNative',{value:Object.freeze({getZoomLevel:Math.abs,zoomIn:Math.floor,zoomOut:Math.ceil,resetZoom:Math.round,getPathForFile:Math.sqrt,openExternal:Math.cos})});true",
  );
  save(configPath, { language: 'zh', autoCheck: false });
  const bundle = await build();
  assert.equal(await app.sync(bundle), true);
  assert.equal(await ev("document.querySelectorAll('.gk-file:not([hidden])').length"), 4);
  assert.equal(await ev("document.querySelector('nav button').textContent"), '设置');
  await ev("document.querySelector('#gk-dock').click()");
  assert.ok(await ev("!!document.querySelector('dialog[open]')"));
  if (process.env.ANTIGENIUS_PREVIEW) {
    const img = await channel.call('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(process.env.ANTIGENIUS_PREVIEW, Buffer.from(img.data, 'base64'));
  }
  await ev(
    "const el=document.querySelector('[name=visibleFiles]');el.value=2;el.dispatchEvent(new Event('input'));document.querySelector('footer button').click()",
  );
  for (let i = 0; i < 100 && JSON.parse(fs.readFileSync(configPath)).visibleFiles !== 2; i++) await sleep(25);
  assert.equal(JSON.parse(fs.readFileSync(configPath)).visibleFiles, 2);
  const next = await build();
  assert.notEqual(next.hash, bundle.hash);
  await app.sync(next);
  assert.equal(await ev("document.querySelectorAll('.gk-file:not([hidden])').length"), 2);
  assert.equal(await ev("document.querySelectorAll('#gk-dock').length"), 1);
  await ev('window.__antigenius.dispose()');
  assert.equal(await ev("document.querySelectorAll('[data-gk]').length"), 0);
  assert.equal(await ev("document.querySelector('nav button').textContent"), 'Settings');
  console.log(
    'Chrome passed: ordinary page denied, injection, settings RPC, live reload, file folding and teardown.',
  );
} finally {
  if (app) await app.dispose().catch(() => {});
  server.close();
  if (browser.exitCode === null) {
    const exited = once(browser, 'exit');
    browser.kill('SIGTERM');
    await Promise.race([exited, sleep(3000, undefined, { ref: false })]);
    if (browser.exitCode === null && browser.signalCode === null) browser.kill('SIGKILL');
  }
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 });
}
