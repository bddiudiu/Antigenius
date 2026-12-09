import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { put } from './profile.mjs';
const { build } = await import('../src/desktop/payload.mjs');
const tick = async (ms = 32) => new Promise((r) => setTimeout(r, ms));
const id = '54cdc414-f9eb-4407-a791-e9c5cf1ceef6';
async function page(t, opts = {}, body = '', props = {}, handle = () => null) {
  put('.gemini/antigenius/settings.json', { autoCheck: false, ...opts });
  const bundle = await build();
  const fixture = new JSDOM('<!DOCTYPE html><html><head></head><body>' + body + '</body></html>', {
    url: 'http://127.0.0.1/c/' + id,
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  const w = fixture.window,
    d = w.document;
  const q = (s) => d.querySelector(s);
  const all = (s) => [...d.querySelectorAll(s)];
  const log = [];
  w.console.warn = (...args) => log.push(args.join(' '));
  d.body.__reactFiber$sample = { memoizedProps: props };
  w.pipe = (message) => {
    const data = JSON.parse(message);
    assert.equal(data.secret, 'sandbox');
    Promise.resolve(handle(data.method, data.args)).then((value) => w.__antigenius?.reply(data.id, value));
  };
  const boot = () => w.eval(bundle.render('pipe', 'sandbox'));
  boot();
  t.after(() => {
    w.__antigenius?.dispose();
    w.close();
    assert.deepEqual(log, []);
  });
  return { w, d, q, all, boot };
}

test('hot mount has one dock, loads localized settings and restores host content', async (t) => {
  const { w, q, all, boot } = await page(
    t,
    { language: 'zh' },
    '<nav data-testid="settings-sidebar"><button>Appearance</button><input data-testid="settings-search-input"></nav>',
  );
  assert.equal(q('nav button').textContent, '外观');
  boot();
  assert.equal(all('#gk-dock').length, 1);
  q('nav .gk-settings').click();
  assert.ok(q('dialog[open]'));
  q('input[data-testid]').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  assert.equal(q('dialog'), null);
  w.__antigenius.dispose();
  assert.equal(q('nav button').textContent, 'Appearance');
  assert.equal(q('[data-gk]'), null);
});
test('file rows default to four, can fold and expand, and ignore external URLs', async (t) => {
  const links = Array.from({ length: 7 }, (_, i) => '<a href="file:///tmp/prj/doc' + i + '.md">doc</a>').join(
    '',
  );
  const { w, all, q } = await page(
    t,
    {},
    '<section data-testid="agent-response">' + links + '<a href="https://example.org">web</a></section>',
  );
  assert.equal(all('.gk-file:not([hidden])').length, 4);
  q('.gk-files>button').click();
  assert.equal(all('.gk-file:not([hidden])').length, 7);
  q('.gk-files>button').click();
  assert.equal(all('.gk-file[hidden]').length, 3);
  q('a').dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, altKey: true }));
  assert.equal(q('#gk-popup'), null);
  q('a').dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  assert.equal(all('#gk-popup button').length, 7);
});
test('turn details and code folding are reversible', async (t) => {
  const { w, q } = await page(
    t,
    { timeline: 'summary' },
    '<section data-testid="agent-response"><div data-testid="tool-group-collapsible">action</div><div data-testid="planner-response-text">final<pre>' +
      'code\n'.repeat(40) +
      '</pre></div></section>',
  );
  assert.ok(q('[data-gk-hidden="process"]'));
  q('.gk-progress').click();
  assert.equal(q('[data-gk-hidden="process"]'), null);
  assert.equal(q('pre').dataset.gkCode, 'short');
  q('.gk-code-toggle').click();
  assert.equal(q('pre').dataset.gkCode, 'full');
  w.__antigenius.dispose();
  assert.equal(q('pre').dataset.gkCode, undefined);
});
test('model picker defers to locked native menu and honors effort visibility', async (t) => {
  let selected;
  const props = {
    modelOptions: [
      { label: 'A Low', value: 1 },
      { label: 'A High', value: 2 },
    ],
    selectedModel: { value: 2 },
    setSelectedModel: (option) => (selected = option),
    locked: true,
  };
  const { w, q } = await page(
    t,
    { usage: false, ring: false },
    '<button data-testid="model-selector-trigger">A</button>',
    props,
  );
  const trigger = q('[data-testid]');
  trigger.click();
  assert.equal(q('#gk-popup'), null);
  props.locked = false;
  props.hideThinkingEffort = true;
  trigger.click();
  assert.ok(q('#gk-popup'));
  assert.equal(q('#gk-popup details'), null);
  w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: '1', bubbles: true }));
  assert.equal(selected.value, 2);
  props.hideThinkingEffort = false;
  trigger.click();
  assert.ok(q('#gk-popup details'));
});
test('sidebar yields to native filtered views and keeps pinned controls', async (t) => {
  let changed;
  const state = {
    trajectorySummaries: { summaries: { aa: { summary: 'Review design', annotations: {} } } },
    sidebarSettings: { groupBy: 'project' },
  };
  const props = {
    sidebarStore: {
      getState: () => state,
      subscribe: (fn) => {
        changed = fn;
        return () => {};
      },
    },
    sidebarRouter: { navigate: () => {} },
  };
  const { q } = await page(
    t,
    {},
    '<aside data-testid="conversation-list-sidebar"><div data-testid="conversation-row-sidebar">recent</div><div data-sidebar-section-id="pinned"><div data-testid="conversation-row-sidebar">pinned</div></div></aside>',
    props,
  );
  assert.match(q('#gk-recents').textContent, /Review design/);
  assert.ok(q('[data-gk-hidden="sidebar"]'));
  assert.equal(q('[data-sidebar-section-id] [data-gk-hidden]'), null);
  state.sidebarSettings.groupBy = 'status';
  changed();
  await tick(130);
  assert.equal(q('#gk-recents'), null);
  assert.equal(q('[data-gk-hidden]'), null);
});
test('long paste stays private, restores on undo, and falls back on a failed upload', async (t) => {
  let files = [];
  const entry = {
    attachFiles: async (items) => files.push(...items),
    getMediaAttachments: () => files,
    setMediaAttachments: (v) => (files = v),
  };
  const { w, q } = await page(
    t,
    { clip: true, clipLength: 1000 },
    '<div data-testid="agent-input-box"><textarea></textarea></div>',
    { inputBoxRef: { current: entry } },
  );
  const paste = () => {
    const e = new w.Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { getData: () => 'a'.repeat(1300), files: [] } });
    q('textarea').dispatchEvent(e);
    return e.defaultPrevented;
  };
  assert.ok(paste());
  await tick();
  assert.equal(files.length, 1);
  assert.equal(files[0].type, 'text/plain');
  q('.gk-undo').click();
  assert.equal(files.length, 0);
  assert.equal(q('textarea').value.length, 1300);
  entry.attachFiles = async () => {
    throw new Error('blocked');
  };
  assert.ok(paste());
  await tick();
  assert.equal(q('textarea').value.length, 2600);
});
test('version notice offers a checked upgrade and settings save normalized values', async (t) => {
  const methods = [];
  const { w, q, all } = await page(t, { autoCheck: true }, '', {}, (method, args) => {
    methods.push([method, args]);
    if (method === 'release')
      return { available: true, current: '0.1.0', latest: '0.2.0', title: 'A new build' };
    if (method === 'upgrade') return { current: '0.2.0', upgraded: true };
  });
  await tick();
  q('#gk-dock').click();
  assert.match(q('.gk-note').textContent, /A new build/);
  all('.gk-note button')[0].click();
  await tick();
  assert.match(q('.gk-note').textContent, /0.2.0/);
  const slider = q('input[name=visibleFiles]');
  slider.value = 7;
  slider.dispatchEvent(new w.Event('input'));
  q('footer button').click();
  await tick();
  assert.equal(methods.at(-1)[1].visibleFiles, 7);
});

test('current desktop zoom API works without a zoom level setter', async (t) => {
  const { w, d } = await page(t);
  const keys = [];
  w.electronNative = {
    zoomIn: () => keys.push('+'),
    zoomOut: () => keys.push('-'),
    resetZoom: () => keys.push('0'),
  };
  for (const key of ['=', '-', '0'])
    d.dispatchEvent(new w.KeyboardEvent('keydown', { key, metaKey: true, bubbles: true }));
  assert.deepEqual(keys, ['+', '-', '0']);
});

test('Redux provider supports native quota snapshots and project history', async (t) => {
  const state = {
    sidebarProjects: { projects: { p: { id: 'p', name: 'Sample', folderUris: ['file:///tmp/kit'] } } },
    trajectorySummaries: {
      summaries: { [id]: { summary: 'Token budget', trajectoryMetadata: { projectId: 'p' } } },
    },
    userStatus: { isUsingLocalGeminiApiKey: true },
    modelQuotaApi: {
      queries: {
        current: {
          endpointName: 'getModelQuota',
          data: {
            groups: [
              {
                displayName: 'Example',
                buckets: [{ displayName: '5 h', remaining: { case: 'remainingFraction', value: 0.35 } }],
              },
            ],
          },
        },
      },
    },
  };
  const props = { store: { getState: () => state, subscribe: () => () => {} } };
  const { q } = await page(
    t,
    {},
    '<nav data-testid="sidebar-navigation-items"></nav><aside data-testid="conversation-list-sidebar"></aside><button data-testid="model-selector-trigger"></button>',
    props,
    (method) =>
      method === 'projects'
        ? [{ id: 'example', name: 'Sample', folder: '/tmp/kit' }]
        : method === 'project'
          ? { instructions: '', tasks: [], references: [], linked: [] }
          : null,
  );
  await tick();
  assert.match(q('#gk-recents').textContent, /Token budget/);
  q('#gk-usage').click();
  await tick();
  assert.match(q('dialog').textContent, /65%/);
  assert.match(q('dialog').textContent, /own API key/);
  q('dialog').close();
  q('#gk-projects').click();
  await tick();
  q('.gk-project-list button').click();
  await tick();
  assert.match(q('.gk-project').textContent, /Token budget/);
});
test('canceling deletion never calls the host action', async (t) => {
  const state = { trajectorySummaries: { summaries: { aa: { summary: 'Keep this chat' } } } };
  const removed = [];
  const props = {
    sidebarStore: { getState: () => state },
    sidebarActions: { deleteCascadeTrajectory: (id) => removed.push(id) },
  };
  const { w, q, all } = await page(t, {}, '<aside data-testid="conversation-list-sidebar"></aside>', props);
  for (const answer of [false, true]) {
    w.confirm = () => answer;
    q('.gk-chat button:last-child').click();
    all('#gk-popup button')
      .find((b) => b.textContent === 'Delete')
      .click();
    await tick();
    assert.equal(removed.length, Number(answer));
  }
});
