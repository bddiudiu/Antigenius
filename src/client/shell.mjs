// Each feature receives the same document-scoped API. A hot reload owns a fresh lifetime.
export function mount(info, features, binding, secret) {
  if (!document.body || window.top !== window) return false;
  const reopen = document.querySelector('[data-gk-panel="settings"]')?.open;
  window.__gravityKit?.dispose();
  const { opts, translations } = info;
  const active = new AbortController();
  const teardown = [];
  const scans = [];
  const pending = new Map();
  let nextId = 0;
  const query = (selector, parent = document) => parent.querySelector(selector);
  const all = (selector, parent = document) => [...parent.querySelectorAll(selector)];
  const test = (name) => '[data-testid="' + name + '"]';
  const t = (en, zh) => (opts.language === 'zh' ? zh || translations[en] || en : en);
  const send = window[binding];
  function rpc(method, args = {}) {
    if (active.signal.aborted) return Promise.reject(new Error('Page closed'));
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reply(id, null, 'Request timed out'), 125000);
      pending.set(id, { resolve, reject, timer });
      try {
        send(JSON.stringify({ id, method, args, secret }));
      } catch (e) {
        reply(id, null, e.message);
      }
    });
  }
  function reply(id, result, error) {
    const req = pending.get(id);
    if (!req) return;
    clearTimeout(req.timer);
    pending.delete(id);
    if (error) req.reject(new Error(error));
    else req.resolve(result);
  }
  function on(target, type, handler, options = {}) {
    target.addEventListener(type, handler, { ...options, signal: active.signal });
  }
  function element(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    node.dataset.gk = '';
    for (const [key, value] of Object.entries(attrs)) {
      if (key === 'class') node.className = value;
      else if (key.startsWith('on') && typeof value === 'function')
        node.addEventListener(key.slice(2), value);
      else if (key.startsWith('data-') || key.startsWith('aria-') || key === 'role')
        node.setAttribute(key, value);
      else node[key] = value;
    }
    node.append(...children.flat().filter((x) => x !== undefined && x !== null && x !== false));
    if (tag === 'button' && !node.title && typeof children[0] === 'string' && children[0].length > 42)
      node.title = children[0];
    return node;
  }
  function notify(message) {
    if (active.signal.aborted) return;
    query('#gk-toast')?.remove();
    const el = element('div', { id: 'gk-toast', role: 'status' }, String(message));
    document.body.append(el);
    setTimeout(() => el.remove(), 4200);
  }
  function guard(fn) {
    return async (...args) => {
      try {
        return await fn(...args);
      } catch (error) {
        notify(error.message);
      }
    };
  }
  function button(label, fn, attrs = {}) {
    return element('button', { type: 'button', onclick: guard(fn), ...attrs }, label);
  }
  function panel(title, key, ...nodes) {
    const modal = element('dialog', { 'data-gk-panel': key, class: 'gk-dialog' });
    const close = () => {
      if (modal.open) modal.close();
      modal.remove();
    };
    modal.append(
      element(
        'header',
        {},
        element('strong', {}, title),
        button('×', close, { 'aria-label': t('Close', '关闭') }),
      ),
      ...nodes,
    );
    modal.addEventListener('close', () => modal.remove(), { once: true });
    modal.addEventListener('click', (e) => {
      if (e.target !== modal) return;
      const box = modal.getBoundingClientRect();
      if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom)
        close();
    });
    document.body.append(modal);
    if (typeof modal.showModal === 'function') modal.showModal();
    else {
      modal.open = true;
      modal.close = () => modal.remove();
    }
    return modal;
  }
  function popup(anchor, children, coords) {
    query('#gk-popup')?.remove();
    const pop = element('div', { id: 'gk-popup', class: 'gk-surface', role: 'menu' }, children);
    (anchor?.closest('dialog') || document.body).append(pop);
    const rect = anchor?.getBoundingClientRect();
    const x = coords?.x ?? rect?.left ?? 0,
      y = coords?.y ?? rect?.bottom ?? 0;
    pop.style.left = Math.max(6, Math.min(x, innerWidth - pop.offsetWidth - 10)) + 'px';
    pop.style.top = Math.max(6, Math.min(y, innerHeight - pop.offsetHeight - 10)) + 'px';
    return pop;
  }
  on(
    document,
    'pointerdown',
    (event) => {
      if (!event.target.closest?.('#gk-popup')) query('#gk-popup')?.remove();
    },
    { capture: true },
  );
  on(document, 'keydown', (event) => {
    if (event.key === 'Escape') query('#gk-popup')?.remove();
  });

  // Host props are optional. Missing contracts leave the native control usable.
  function find(node, match) {
    const seen = new Set();
    function inspect(value, depth = 0) {
      if (!value || typeof value !== 'object' || seen.has(value)) return;
      seen.add(value);
      if (match(value)) return value;
      if (!depth) {
        for (const key of [
          'value',
          'current',
          'inputBoxRef',
          'sidebarStore',
          'sidebarActions',
          'sidebarRouter',
          'quotaSvc',
          'agentService',
          'prefStore',
          'preferences',
          'stepHandler',
          'revertState',
          'context',
        ]) {
          const found = inspect(value[key], 1);
          if (found) return found;
        }
      }
    }
    for (let dom = node; dom; dom = dom.parentElement) {
      const names = Object.keys(dom);
      const props = inspect(dom[names.find((k) => k.startsWith('__reactProps$'))]);
      if (props) return props;
      let fiber = dom[names.find((k) => k.startsWith('__reactFiber$'))];
      for (let depth = 0; fiber && depth < 90; depth++, fiber = fiber.return) {
        const got =
          inspect(fiber.memoizedProps) || inspect(fiber.pendingProps) || inspect(fiber.stateNode?.props);
        if (got) return got;
        for (let dep = fiber.dependencies?.firstContext; dep; dep = dep.next) {
          const value = inspect(dep.memoizedValue) || inspect(dep.context?._currentValue);
          if (value) return value;
        }
      }
      if (fiber) break;
    }
  }
  const html = document.documentElement;
  const css = element('style', {}, info.css);
  document.head.append(css);
  html.dataset.gravity = opts.active ? 'on' : 'paused';
  if (opts.active && opts.skin) html.dataset.gravitySkin = 'on';
  const vars = element(
    'style',
    {},
    'html[data-gravity]{--gk-cjk:' +
      opts.glyphScale +
      '%;' +
      (opts.accent ? '--gk-accent:' + opts.accent + ';' : '') +
      '}',
  );
  document.head.append(vars);
  const api = {
    info,
    opts,
    t,
    rpc,
    query,
    all,
    test,
    on,
    element,
    button,
    panel,
    popup,
    notify,
    guard,
    find,
    scan: (fn) => scans.push(fn),
    cleanup: (fn) => teardown.push(fn),
    signal: active.signal,
    composer: () =>
      query(test('agent-input-box')) || document.getElementById('antigravity.agentSidePanelInputBox'),
    conversation: () =>
      location.pathname.match(/\/c\/([\w-]+)/)?.[1] ||
      query('[data-cascade-id][data-active="true"],[data-cascade-id][aria-current="page"]')?.dataset
        .cascadeId ||
      find(query(test('autoscroll-viewport')), (p) => p.trajectorySlice)?.trajectorySlice?.conversationId,
  };
  let queued;
  function sync() {
    queued = undefined;
    for (const fn of scans) {
      try {
        fn();
      } catch (err) {
        console.warn('[GravityKit]', err.message);
      }
    }
  }
  const observer = new MutationObserver((records) => {
    if (queued || records.every((r) => r.target.closest?.('[data-gk]'))) return;
    queued = setTimeout(sync, 90);
  });
  function dispose(restore) {
    observer.disconnect();
    if (queued) clearTimeout(queued);
    active.abort();
    for (const fn of teardown.reverse()) {
      try {
        fn(restore);
      } catch {}
    }
    for (const id of pending.keys()) reply(id, null, 'Reloaded');
    all('[data-gk]').forEach((node) => node.remove());
    delete html.dataset.gravity;
    delete html.dataset.gravitySkin;
    delete window.__gravityKit;
  }
  window.__gravityKit = { reply, dispose, version: info.version };
  for (const [index, feature] of features.entries()) {
    if (index && !opts.active) break;
    try {
      feature(api);
    } catch (error) {
      console.warn('[GravityKit]', error.message);
    }
  }
  sync();
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: [
      'data-state',
      'data-active',
      'aria-expanded',
      'data-running',
      'aria-busy',
      'data-theme',
    ],
  });
  if (reopen) api.openSettings?.();
  return true;
}
