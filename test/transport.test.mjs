import test from 'node:test';
import assert from 'node:assert/strict';
import './profile.mjs';
import { Channel, Desktop, candidate, productIdentity } from '../src/desktop/transport.mjs';

test('accepts product metadata and loopback origins only', () => {
  assert.equal(productIdentity({ 'User-Agent': 'Mozilla/5.0 Antigravity/2.39.0 Electron/40' }), true);
  assert.equal(productIdentity({ Browser: 'Chrome/100' }), false);
  assert.equal(candidate('https://127.0.0.1:41412/'), true);
  assert.equal(candidate('https://localhost.example.net'), false);
  assert.equal(candidate('file:///tmp/index.html'), false);
  assert.equal(candidate('https://antigravity.example.net'), false);
  assert.throws(() => new Channel('ws://external.example.net/devtools/page/abc'));
});
test('a page request must come from the attached context and present its own capability', async () => {
  const outputs = [],
    calls = [];
  const channel = { evaluate: async (code) => outputs.push(code) };
  const app = new Desktop(channel, async (method) => {
    calls.push(method);
    return 'done';
  });
  app.current = { name: 'test', secret: 'one', id: 42 };
  const valid = {
    name: 'test',
    executionContextId: 42,
    payload: JSON.stringify({ id: 7, secret: 'one', method: 'projects' }),
  };
  await app.receive({ ...valid, executionContextId: 41 });
  await app.receive({ ...valid, name: 'other' });
  await app.receive({ ...valid, payload: valid.payload.replace('one', 'two') });
  assert.equal(calls.length, 0);
  await app.receive(valid);
  assert.deepEqual(calls, ['projects']);
  assert.match(outputs[0], /done/);
  channel.event('Runtime.executionContextsCleared', {});
  await app.receive(valid);
  assert.equal(calls.length, 1);
});
test('closed CDP sockets reject all pending calls promptly', async (t) => {
  class Mock {
    constructor() {
      this.readyState = 1;
      queueMicrotask(() => this.onopen());
    }
    send() {
      queueMicrotask(() => this.onclose());
    }
    close() {}
  }
  const previous = globalThis.WebSocket;
  globalThis.WebSocket = Mock;
  t.after(() => {
    globalThis.WebSocket = previous;
  });
  const ch = new Channel('ws://127.0.0.1:1234/devtools/page/ABC', 1000);
  await assert.rejects(ch.call('Page.enable'), /closed/);
});
