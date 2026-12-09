export function mount(api) {
  const { info, opts, query, element: h, test, button, panel, on, t, rpc, guard, notify, find } = api;
  const groups = [
    [
      t('Appearance', '界面外观'),
      [
        ['active', 'Antigenius'],
        ['skin', t('Reading theme', '阅读主题')],
        [
          'language',
          t('Interface language', '界面语言'),
          [
            ['en', 'English'],
            ['zh', '简体中文'],
          ],
        ],
        ['glyphScale', t('Chinese text size', '中文字号'), [94.5, 95, 100].map((n) => [n, n + '%'])],
        ['zoom', t('Zoom keys', '缩放快捷键')],
        ['customStyle', t('Personal stylesheet', '个人样式表')],
      ],
    ],
    [
      t('Conversation', '对话'),
      [
        [
          'timeline',
          t('Execution details', '过程展示'),
          [
            ['open', t('Expanded', '平铺')],
            ['summary', t('Fold after reply', '回答后收起')],
            ['native', t('Native', '跟随原生')],
          ],
        ],
        ['timer', t('Tool timers', '工具计时')],
        ['animate', t('Motion', '折叠动画')],
        ['foldCode', t('Fold code', '代码折叠')],
        ['codeLines', t('Code lines', '折叠行数'), [8, 500, 1]],
        ['revise', t('Edit in place', '原地撤回重编')],
        ['clip', t('Paste text as attachment', '长粘贴转附件')],
        ['clipLength', t('Character threshold', '字符阈值'), [1000, 8000, 500]],
        ['fileMenu', t('File menu', '文件右键菜单')],
        ['files', t('File summary', '回合文件卡片')],
        ['visibleFiles', t('Visible files', '默认展示文件数'), [1, 15, 1]],
      ],
    ],
    [
      t('Workspace', '工作区'),
      [
        [
          'recents',
          t('Sidebar', '侧栏'),
          [
            ['combined', t('All recent chats', '统一最近对话')],
            ['extra', t('Separate list', '附加列表')],
            ['native', t('Native', '跟随原生')],
          ],
        ],
        ['badges', t('Folder status', '文件夹状态')],
        ['workspaces', t('Projects', '项目')],
        ['library', t('Skills and agents', '技能和智能体')],
        ['insight', t('Overview', '概览')],
        ['modelPicker', t('Model picker', '模型菜单')],
        ['usage', t('Performance', '性能指标')],
        ['ring', t('Context and quotas', '上下文与额度')],
        ['autoCheck', t('Check for updates', '检查更新')],
      ],
    ],
  ];
  let news;
  function mark(release) {
    news = release;
    for (const entry of api.all('.gk-settings')) {
      entry.classList.toggle('gk-available', !!release?.available);
      entry.title = release?.available ? t('Update available', '有可用更新') : 'Antigenius';
    }
  }
  function openSettings() {
    if (query('[data-gk-panel="settings"]')) return;
    const patch = {};
    const box = h('section', { class: 'gk-stack' });
    const note = h('div', { class: 'gk-note' });
    function paint(value) {
      mark(value);
      const item = value?.available ? '  →  ' + value.latest : '';
      note.replaceChildren(
        h('strong', {}, 'Antigenius  ' + (value?.current || info.version) + item),
        h('div', {}, value?.reason || value?.title || ''),
      );
      if (value?.available && !value.reason) {
        note.append(
          button(t('Update now', '立即更新'), async (e) => {
            e.currentTarget.disabled = true;
            try {
              const next = await rpc('upgrade');
              paint(next);
              notify(t('Updated to ', '已更新到 ') + next.current);
            } catch (err) {
              paint(value);
              throw err;
            }
          }),
        );
      }
      note.append(
        button(t('Check for updates', '检查更新'), async () => paint(await rpc('release', { force: true }))),
      );
    }
    paint(news);
    box.append(note);
    const entries = {};
    function visibility() {
      for (const [child, parent] of [
        ['clipLength', 'clip'],
        ['visibleFiles', 'files'],
        ['codeLines', 'foldCode'],
      ]) {
        entries[child].hidden = !(patch[parent] ?? opts[parent]);
      }
    }
    for (const [label, items] of groups) {
      box.append(h('h3', {}, label));
      for (const [key, title, choices] of items) {
        const range = choices && typeof choices[0] === 'number';
        const field = range
          ? h('input', {
              type: 'range',
              min: choices[0],
              max: choices[1],
              step: choices[2],
              value: opts[key],
            })
          : choices
            ? h(
                'select',
                {},
                choices.map(([v, caption]) => h('option', { value: v, selected: v === opts[key] }, caption)),
              )
            : h('input', { type: 'checkbox', checked: opts[key] });
        field.name = key;
        const amount = h('output', {}, range ? opts[key] : '');
        field.oninput = () => {
          patch[key] =
            field.type === 'checkbox'
              ? field.checked
              : typeof opts[key] === 'number'
                ? Number(field.value)
                : field.value;
          if (range) amount.textContent = field.value;
          visibility();
        };
        entries[key] = h('label', { class: 'gk-row' }, h('span', {}, title), range ? amount : null, field);
        box.append(entries[key]);
      }
    }
    visibility();
    const modal = panel(t('Preferences', '偏好设置'), 'settings', box);
    modal.append(
      h(
        'footer',
        {},
        button(
          t('Apply', '应用'),
          async () => {
            await rpc('prefs', patch);
            modal.close();
            notify(t('Preferences saved', '设置已保存'));
          },
          { class: 'gk-primary' },
        ),
      ),
    );
  }
  api.openSettings = openSettings;
  const launch = () => button('Antigenius', openSettings, { class: 'gk-settings' });
  const dock = launch();
  dock.id = 'gk-dock';
  document.body.append(dock);
  if (opts.autoCheck)
    rpc('release')
      .then(mark)
      .catch(() => {});
  api.scan(() => {
    const nav = query(test('settings-sidebar'));
    if (nav && !query('.gk-settings', nav)) {
      nav.append(launch());
      mark(news);
    }
    const modal = query('[data-gk-panel="settings"]');
    if (modal?.dataset.inHost === 'yes' && !nav) modal.close();
    if (modal && nav) modal.dataset.inHost = 'yes';
  });
  on(
    document,
    'click',
    (e) => {
      if (
        e.target.closest?.(
          '[data-testid^="settings-nav-item-"],[data-testid="settings-search-results"] [role="option"]',
        )
      )
        query('[data-gk-panel="settings"]')?.close();
    },
    { capture: true },
  );
  on(document, 'keydown', (e) => {
    if (
      e.key === 'Enter' &&
      e.target.matches?.(test('settings-search-input') + ',[data-settings-search="true"]')
    )
      query('[data-gk-panel="settings"]')?.close();
    if (e.altKey && e.shiftKey && e.code === 'KeyG') openSettings();
    if (
      !opts.active ||
      !opts.zoom ||
      !(e.metaKey || e.ctrlKey) ||
      e.altKey ||
      !['=', '+', '-', '0'].includes(e.key)
    )
      return;
    const bridge = window.electronNative;
    const action = e.key === '0' ? 'resetZoom' : e.key === '-' ? 'zoomOut' : 'zoomIn';
    if (typeof bridge?.[action] !== 'function') return;
    e.preventDefault();
    guard(() => bridge[action]())();
  });
  if (info.liveSteps && opts.active) {
    let sent = false;
    api.scan(() => {
      if (sent) return;
      const store = find(
        api.composer() || query(test('conversation-list-sidebar')),
        (v) => v.getPrefValue && v.setPrefValue,
      );
      if (!store) return;
      sent = true;
      guard(async () => {
        const mode = await store.getPrefValue('project4kMode');
        const verbose = await store.getPrefValue('verboseConversationSteps');
        if (Number.isInteger(mode) && typeof verbose === 'boolean') {
          await rpc('rememberSteps', { mode, verbose });
          await store.setPrefValue('project4kMode', 1);
          await store.setPrefValue('verboseConversationSteps', true);
          api.cleanup((original) => {
            if (!original) return;
            store.setPrefValue('project4kMode', original.mode);
            store.setPrefValue('verboseConversationSteps', original.verbose);
          });
        }
      })();
    });
  }
}
