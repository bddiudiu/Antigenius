import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { home, names, read } from '../io.mjs';

export function ports() {
  const dir =
    process.platform === 'darwin'
      ? path.join(home, 'Library/Application Support')
      : process.platform === 'win32'
        ? process.env.APPDATA || path.join(home, 'AppData/Roaming')
        : process.env.XDG_CONFIG_HOME || path.join(home, '.config');
  const folders = [dir];
  if (process.env.WSL_DISTRO_NAME && !process.env.ANTIGENIUS_HOME) {
    for (const user of names('/mnt/c/Users'))
      folders.push(path.join('/mnt/c/Users', user, 'AppData/Roaming'));
  }
  const values = new Set();
  for (const folder of folders) {
    try {
      const line = read(path.join(folder, 'Antigravity/DevToolsActivePort')).split(/\r?\n/)[0];
      if (/^\d+$/.test(line) && Number(line) > 0 && Number(line) <= 65535) values.add(Number(line));
    } catch {}
  }
  return [...values];
}
export function candidate(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol === 'file:')
      return /(?:^|\/)Antigravity(?:\.app|\/)/i.test(decodeURIComponent(url.pathname));
    if (url.protocol === 'vscode-file:') return /antigravity/i.test(decodeURIComponent(url.pathname));
    return (
      ['http:', 'https:'].includes(url.protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    );
  } catch {
    return false;
  }
}
export function productIdentity(versionInfo) {
  const ua = [versionInfo?.Browser, versionInfo?.['User-Agent']].join(' ');
  return /\bAntigravity(?:\/|\s|$)/i.test(ua);
}
export async function targets() {
  const list = [];
  const found = ports();
  if (!found.length) found.push(9222);
  await Promise.all(
    found.map(async (port) => {
      async function load(route) {
        const res = await fetch('http://127.0.0.1:' + port + '/json/' + route, {
          redirect: 'error',
          signal: AbortSignal.timeout(1600),
        });
        return res.json();
      }
      try {
        const product = await load('version');
        if (!productIdentity(product)) return;
        for (const tab of await load('list')) {
          if (tab.type !== 'page' || !candidate(tab.url) || !/^[a-z0-9_-]+$/i.test(tab.id)) continue;
          list.push('ws://127.0.0.1:' + port + '/devtools/page/' + tab.id);
        }
      } catch {
        /* An idle desktop is normal. */
      }
    }),
  );
  return list;
}

export class Channel {
  #waiting = new Map();
  #seq = 0;
  constructor(url, timeout = 5500) {
    if (!/^ws:\/\/127\.0\.0\.1:\d+\/devtools\/page\/[a-z0-9_-]+$/i.test(url))
      throw new Error('Expected a local CDP page');
    this.timeout = timeout;
    this.socket = new WebSocket(url);
    this.ready = new Promise((ok, fail) => {
      const timer = setTimeout(() => {
        fail(new Error('Connection timed out'));
        this.close();
      }, timeout);
      this.socket.onopen = () => {
        clearTimeout(timer);
        ok();
      };
      this.socket.onerror = () => {
        clearTimeout(timer);
        fail(new Error('CDP connection failed'));
      };
      this.socket.onclose = () => {
        clearTimeout(timer);
        fail(new Error('CDP closed'));
        for (const entry of this.#waiting.values()) entry.finish(null, 'CDP closed');
        this.closed = true;
      };
    });
    this.socket.onmessage = (e) => {
      let msg;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      if (msg.id) this.#waiting.get(msg.id)?.finish(msg.result, msg.error?.message);
      else this.event?.(msg.method, msg.params);
    };
  }
  async call(method, params = {}) {
    await this.ready;
    if (this.socket.readyState !== 1) throw new Error('Connection closed');
    const id = ++this.#seq;
    return new Promise((resolve, reject) => {
      const finish = (value, error) => {
        clearTimeout(timer);
        this.#waiting.delete(id);
        if (error) reject(new Error(error));
        else resolve(value);
      };
      const timer = setTimeout(() => finish(null, 'CDP timeout: ' + method), this.timeout);
      this.#waiting.set(id, { finish });
      try {
        this.socket.send(JSON.stringify({ method, params, id }));
      } catch (e) {
        finish(null, e.message);
      }
    });
  }
  async evaluate(expression, contextId) {
    const result = await this.call('Runtime.evaluate', {
      expression,
      contextId,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails)
      throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result?.value;
  }
  close() {
    this.socket.close();
  }
}

function inspectHost() {
  if (window !== top || !document.body) return false;
  const descriptor = Object.getOwnPropertyDescriptor(window, 'electronNative');
  const host = descriptor?.value;
  if (!host || descriptor.configurable || descriptor.writable || !Object.isFrozen(host)) return false;
  const methods = ['getZoomLevel', 'getPathForFile', 'openExternal', 'zoomIn', 'zoomOut', 'resetZoom'];
  if (
    !methods.every(
      (key) =>
        typeof host[key] === 'function' &&
        /\[native code\]/.test(Function.prototype.toString.call(host[key])),
    )
  )
    return false;
  return !!document.querySelector(
    '[data-testid="agent-input-box"],[data-testid="conversation-list-sidebar"],[data-testid="settings-sidebar"],[data-testid="model-selector-trigger"]',
  );
}
const identity = '(' + inspectHost.toString() + ')()';
const nonce = () => randomBytes(22).toString('hex');

export class Desktop {
  constructor(channel, dispatch) {
    this.channel = channel;
    this.dispatch = dispatch;
    this.contexts = new Map();
    this.inUse = 0;
    channel.event = (method, params) => {
      if (method === 'Runtime.executionContextCreated') {
        const ctx = params.context;
        if (ctx.auxData?.isDefault) this.contexts.set(ctx.auxData.frameId, ctx.id);
      }
      if (method === 'Runtime.executionContextDestroyed') {
        for (const [key, value] of this.contexts)
          if (value === params.executionContextId) this.contexts.delete(key);
        if (this.current?.id === params.executionContextId) this.current = null;
      }
      if (method === 'Runtime.executionContextsCleared') {
        this.current = null;
        this.contexts.clear();
      }
      if (method === 'Runtime.bindingCalled') this.receive(params).catch(() => {});
    };
  }
  async start() {
    await this.channel.call('Runtime.enable');
    await this.channel.call('Page.enable');
    return this;
  }
  async probe() {
    const { frameTree } = await this.channel.call('Page.getFrameTree');
    const id = this.contexts.get(frameTree.frame.id);
    if (!id || !candidate(frameTree.frame.url)) return null;
    return (await this.channel.evaluate(identity, id)) ? id : null;
  }
  async sync(bundle) {
    const id = await this.probe();
    if (!id) {
      this.current = null;
      return false;
    }
    if (
      this.current?.id === id &&
      this.current.hash === bundle.hash &&
      (await this.channel.evaluate('!!window.__antigenius', id))
    )
      return true;
    if (this.current?.id === id) {
      await this.channel.call('Runtime.removeBinding', { name: this.current.name }).catch(() => {});
    }
    const name = 'gk_' + nonce();
    const secret = nonce();
    await this.channel.call('Runtime.addBinding', { name, executionContextId: id });
    this.current = { id, name, secret, hash: bundle.hash };
    const result = await this.channel.evaluate(bundle.render(name, secret), id);
    if (!result) this.current = null;
    return !!result;
  }
  async receive({ name, payload, executionContextId }) {
    const session = this.current;
    if (
      !session ||
      session.name !== name ||
      session.id !== executionContextId ||
      payload.length > 2500000 ||
      this.inUse >= 20
    )
      return;
    const msg = JSON.parse(payload);
    if (msg.secret !== session.secret || !Number.isSafeInteger(msg.id)) return;
    this.inUse++;
    let result, error;
    try {
      result = await this.dispatch(msg.method, msg.args);
    } catch (err) {
      error = String(err.message).slice(0, 450);
    } finally {
      this.inUse--;
    }
    if (session !== this.current) return;
    const args = JSON.stringify([msg.id, result, error]);
    await this.channel.evaluate('window.__antigenius?.reply(...' + args + ')', session.id);
  }
  async dispose(restore) {
    const session = this.current;
    this.current = null;
    try {
      if (session) {
        await this.channel.evaluate(
          'window.__antigenius?.dispose(' + JSON.stringify(restore || null) + ')',
          session.id,
        );
        await this.channel.call('Runtime.removeBinding', { name: session.name });
      }
    } finally {
      this.channel.close();
    }
  }
}
