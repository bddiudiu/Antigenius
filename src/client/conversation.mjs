export function mount(api) {
  const { query: q, all, test, opts, rpc, t, on, element: h, button, notify, popup } = api;
  const timers = new Map();
  const codeMemory = new Map();
  const turnMemory = new Map();
  const revealed = new WeakSet();
  const fileSelector =
    '[data-file-uri],[data-uri],a[href],' +
    test('changed-files-card-file') +
    ',' +
    test('artifact-row') +
    ',code:not(pre code)';
  const running =
    '[data-running="true"],[aria-busy="true"],[data-state="running"],[data-status="running"],[role="progressbar"],.animate-spin';
  const stop = test('input-cancel-button');
  const fileName = (p) => p.split(/[\\/]/).filter(Boolean).at(-1) || p;
  const remember = (map, key, value) => {
    map.set(key, value);
    if (map.size > 240) map.delete(map.keys().next().value);
  };
  function fileAt(el) {
    const direct =
      el.dataset.fileUri || el.dataset.uri || el.getAttribute('href') || el.getAttribute('title');
    const raw = (direct || el.textContent || '').trim();
    if (
      !raw ||
      raw.includes('\n') ||
      raw.length > 2048 ||
      /^(?:https?:|data:|javascript:|\/(?:c|settings|project)\/)/i.test(raw)
    )
      return;
    if (
      !/^(?:file:\/\/|[A-Za-z]:[\\/]|\/(?:Users|home|mnt|tmp|private|opt|var|Volumes|workspaces?)\/|\.{1,2}\/)/i.test(
        raw,
      )
    )
      return;
    if (raw.startsWith('file:')) {
      try {
        const url = new URL(raw);
        if (url.host && url.host !== 'localhost') return;
        return decodeURIComponent(url.pathname).replace(/^\/(?=[a-z]:\/)/i, '');
      } catch {
        return;
      }
    }
    return raw.replace(/:\d+(?::\d+)?$/, '');
  }
  const fileRun = (target, operation) => rpc('file', { target, operation, id: api.projectId });
  function menu(anchor, target, coords) {
    const choices = [
      ['open', t('Open', '打开')],
      ['editor', t('Open in VS Code', '在 VS Code 中打开')],
      ['choose', t('Open with…', '打开方式…')],
      ['save', t('Save a copy…', '另存为…')],
      ['path', t('Copy path', '复制路径')],
      ['read', t('Copy contents', '复制文件内容')],
      ['reveal', t('Show in folder', '在文件夹中显示')],
    ];
    const pop = popup(
      anchor,
      choices.map(([id, label]) =>
        button(label, async () => {
          pop.remove();
          if (id === 'path' || id === 'read') {
            await navigator.clipboard.writeText(id === 'path' ? target : await fileRun(target, 'read'));
            notify(t('Copied', '已复制'));
          } else await fileRun(target, id);
        }),
      ),
      coords,
    );
  }
  if (opts.fileMenu || opts.files)
    on(
      document,
      'contextmenu',
      (e) => {
        if (
          e.altKey ||
          !window.getSelection()?.isCollapsed ||
          e.target.closest('pre,[data-diff-type],input,textarea,[contenteditable="true"]')
        )
          return;
        const row = e.target.closest('[data-gk-file]');
        const item = row || e.target.closest(fileSelector);
        if (!item || (!opts.fileMenu && !row && !opts.files)) return;
        const target = row?.dataset.gkFile || fileAt(item);
        if (!target) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        menu(item, target, { x: e.clientX, y: e.clientY });
      },
      { capture: true },
    );

  function files(turn) {
    const entries = new Map();
    for (const item of all(fileSelector, turn)) {
      if (item.closest('[data-gk],pre,[data-diff-type]')) continue;
      const target = fileAt(item);
      if (!target) continue;
      const label = item.closest(test('changed-files-card-file'))?.textContent || item.textContent;
      const diff =
        label
          .match(/[+−-]\s*\d+/g)
          ?.slice(-2)
          .join(' ') || '';
      if (!entries.has(target) || diff) entries.set(target, diff);
    }
    let box = q('.gk-files', turn);
    const stamp = JSON.stringify([...entries]);
    if (!entries.size) {
      box?.remove();
      return;
    }
    if (box?.dataset.stamp === stamp) return;
    const expanded = box?.dataset.expanded === 'yes';
    box?.remove();
    box = h('section', { class: 'gk-files', 'data-stamp': stamp });
    const rows = [...entries].map(([target, diff]) => {
      const line = h('div', { class: 'gk-file', 'data-gk-file': target, title: target });
      line.append(
        button(fileName(target), () => fileRun(target, 'open')),
        h('small', {}, diff),
        button('···', () => menu(line, target), { 'aria-label': t('File actions', '文件操作') }),
      );
      return line;
    });
    const more = button('', () => paint(box.dataset.expanded !== 'yes'));
    function paint(open) {
      box.dataset.expanded = open ? 'yes' : 'no';
      rows.forEach((r, i) => (r.hidden = !open && i >= opts.visibleFiles));
      more.textContent = open
        ? t('Show less', '收起')
        : t('More files', '更多文件') + '  +' + (rows.length - opts.visibleFiles);
    }
    paint(expanded);
    box.append(...rows);
    if (rows.length > opts.visibleFiles) box.append(more);
    turn.append(box);
  }

  function code(turn) {
    for (const pre of all('pre', turn)) {
      if (pre.closest('[data-gk]')) continue;
      const lines = pre.querySelectorAll('.code-line').length || pre.textContent.trimEnd().split('\n').length;
      if (lines < opts.codeLines || pre.dataset.gkCode) continue;
      const key = [api.conversation(), pre.textContent.slice(0, 140), lines, pre.textContent.slice(-60)].join(
        '|',
      );
      const toggle = button(
        '',
        () => {
          remember(codeMemory, key, pre.dataset.gkCode === 'short');
          paint();
        },
        { class: 'gk-code-toggle' },
      );
      function paint() {
        const full = !!codeMemory.get(key);
        pre.dataset.gkCode = full ? 'full' : 'short';
        toggle.textContent = (full ? t('Collapse', '收起') : t('Expand code', '展开代码')) + ' · ' + lines;
        toggle.setAttribute('aria-expanded', String(full));
      }
      paint();
      pre.after(toggle);
    }
  }
  function timeline(turn, index) {
    const busy = !!q(running, turn) || (turn === all(test('agent-response')).at(-1) && q(stop));
    if (opts.timeline === 'open') {
      for (const part of all(test('worked-for-collapsible'), turn)) {
        const trigger =
          q('[aria-expanded="false"]', part) ||
          (part.getAttribute('aria-expanded') === 'false' ? part : null);
        if (trigger && !revealed.has(trigger)) {
          revealed.add(trigger);
          trigger.click();
        }
      }
    }
    if (opts.timeline === 'summary') {
      const answer = all(test('planner-response-text') + ',[data-markdown-root]', turn).at(-1);
      const candidates = all(
        [
          test('worked-for-collapsible'),
          test('tool-group-collapsible'),
          test('thinking-collapsible-trigger'),
          test('planner-response-text'),
        ].join(','),
        turn,
      );
      const details = candidates.filter(
        (el) =>
          answer &&
          !el.contains(answer) &&
          el.compareDocumentPosition(answer) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
      let toggle = q('.gk-progress', turn);
      if (busy || !details.length) {
        toggle?.remove();
        for (const item of all('[data-gk-hidden="process"]', turn)) delete item.dataset.gkHidden;
      } else {
        const key = (api.conversation() || '') + ':' + index + ':' + answer.textContent.slice(0, 50);
        if (toggle?.dataset.key !== key) {
          toggle?.remove();
          toggle = null;
        }
        if (!toggle) {
          toggle = button(
            '',
            () => {
              remember(turnMemory, key, !turnMemory.get(key));
              timeline(turn, index);
            },
            { class: 'gk-progress', 'data-key': key },
          );
          details[0].before(toggle);
        }
        const expanded = turnMemory.get(key) === true;
        const title = expanded ? t('Hide process', '收起过程') : t('Show process', '查看过程');
        if (toggle.textContent !== title) toggle.textContent = title;
        toggle.setAttribute('aria-expanded', String(expanded));
        for (const el of details) {
          if (expanded) delete el.dataset.gkHidden;
          else el.dataset.gkHidden = 'process';
        }
      }
    }
    if (opts.timer) {
      for (const row of all(test('tool-group-collapsible') + ',[data-tool-call]', turn)) {
        if (!row.matches(running) && !q(running, row)) continue;
        if (!timers.has(row)) {
          const badge = h('small', { class: 'gk-clock' }, '0s');
          row.append(badge);
          timers.set(row, { badge, start: Date.now() });
        }
      }
    }
  }
  const ticker = setInterval(() => {
    for (const [row, entry] of timers) {
      if (!row.isConnected || (!row.matches(running) && !q(running, row))) {
        entry.badge.remove();
        timers.delete(row);
      } else entry.badge.textContent = Math.floor((Date.now() - entry.start) / 1000) + 's';
    }
  }, 1000);
  if (opts.animate) document.documentElement.dataset.gkMotion = 'yes';
  api.scan(() => {
    const turns = all(test('agent-response'));
    for (const [index, turn] of turns.entries()) {
      if (opts.foldCode) code(turn);
      timeline(turn, index);
      if (opts.files) files(turn);
    }
  });
  api.cleanup(() => {
    clearInterval(ticker);
    delete document.documentElement.dataset.gkMotion;
    for (const el of all('[data-gk-code]')) delete el.dataset.gkCode;
    for (const el of all('[data-gk-hidden="process"]')) delete el.dataset.gkHidden;
  });
}
