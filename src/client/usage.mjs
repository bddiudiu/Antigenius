export function mount(api) {
  const { opts, element: h, query: q, test, on, button, find, t, panel, popup, rpc, guard } = api;
  const trigger = () => q(test('model-selector-trigger'));
  const modelApi = () =>
    find(
      trigger(),
      (p) =>
        Array.isArray(p.modelOptions) && p.setSelectedModel && ('locked' in p || p.orchestratorExecutors),
    ) || find(trigger(), (p) => Array.isArray(p.modelOptions) && p.setSelectedModel);
  const current = () => modelApi()?.selectedModel?.label || '';
  const tier = /\s*[([]?(extra high|xhigh|high|low|medium|extra|minimal)[)\]]?$/i;
  let native = false,
    shortcuts = [];
  function models(el, host) {
    shortcuts = [];
    const groups = new Map();
    for (const model of host.modelOptions) {
      const title = String(model.label || model.modelId || model.value);
      const band = title.match(tier)?.[1];
      const key = band ? title.replace(tier, '').trim() : title;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ model, band });
    }
    async function choose(model) {
      if (model.disabled) return;
      await host.setSelectedModel(model);
      q('#gk-popup')?.remove();
    }
    const list = h('div', { class: 'gk-stack' });
    const more = h('details', {}, h('summary', {}, t('Other models', '其他模型')));
    let count = 0;
    for (const [label, options] of groups) {
      const preferred =
        options.find((o) => o.model.value === host.selectedModel?.value) ||
        options.find((o) => o.band?.toLowerCase() === 'high' && !o.model.disabled) ||
        options.find((o) => !o.model.disabled);
      const first = count++ < 5;
      const dest = first ? list : more;
      const apply = () => preferred && choose(preferred.model);
      if (first) shortcuts.push(apply);
      const picked = options.some((o) => o.model.value === host.selectedModel?.value);
      const row = button((first ? count + '   ' : '') + label + (picked ? '  ✓' : ''), apply, {
        disabled: !preferred,
      });
      dest.append(row);
      if (options.length > 1 && !host.hideThinkingEffort) {
        dest.append(
          h(
            'details',
            {},
            h('summary', {}, t('Thinking effort', '思考强度')),
            options.map(({ model, band }) =>
              button(band || model.label, () => choose(model), { disabled: !!model.disabled }),
            ),
          ),
        );
      }
    }
    if (count > 5) list.append(more);
    for (const [key, caption, picker] of [
      ['orchestratorPlanners', t('Planning model', '规划模型'), host.orchestratorPick],
      [
        'orchestratorExecutors',
        t('Execution model', '执行模型'),
        host.orchestratorExecutorPick || host.executorPick,
      ],
    ]) {
      const values = host[key];
      if (!Array.isArray(values) || !values.length) continue;
      const section = h('details', {}, h('summary', {}, caption));
      const selected = picker?.model?.value ?? picker?.model;
      for (const option of values)
        section.append(
          button(
            (option.label || String(option.value)) + (selected === option.value ? '  ✓' : ''),
            async () => {
              if (picker?.select) await picker.select(option.value);
              else if (key === 'orchestratorExecutors' && host.setOrchestratorExecutor)
                await host.setOrchestratorExecutor(option.value);
              else return original();
              if (key === 'orchestratorPlanners') {
                const orchestrator = host.modelOptions.find(
                  (m) => m.isOrchestrator || /orchestrat/i.test(m.label),
                );
                if (orchestrator) await choose(orchestrator);
              }
              q('#gk-popup')?.remove();
            },
            { disabled: !!option.disabled },
          ),
        );
      list.append(section);
    }
    function original() {
      q('#gk-popup')?.remove();
      native = true;
      try {
        el.click();
      } finally {
        native = false;
      }
    }
    list.append(button(t('Native menu', '原生菜单'), original));
    const pop = popup(el, [list]);
    pop.dataset.models = 'true';
  }
  if (opts.modelPicker) {
    on(
      document,
      'click',
      (e) => {
        const el = e.target.closest(test('model-selector-trigger'));
        if (!el || native || e.altKey) return;
        const host = modelApi();
        if (!host?.modelOptions.length || host.locked || host.lockedReason) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        models(el, host);
      },
      { capture: true },
    );
    on(
      document,
      'keydown',
      (e) => {
        if (q('#gk-popup[data-models]') && /^[1-5]$/.test(e.key)) {
          e.preventDefault();
          e.stopPropagation();
          guard(async () => shortcuts[Number(e.key) - 1]?.())();
        }
      },
      { capture: true },
    );
  }

  let latest,
    pending,
    stamp = 0;
  const pretty = (n) => Number(n).toLocaleString();
  const percent = (x) => Math.round(100 * x) + '%';
  function draw() {
    const node = q('#gk-usage');
    if (!node) return;
    const line = [];
    if (opts.ring) {
      const ratio = latest ? latest.used / latest.capacity : 0;
      const ring = h('i', { class: 'gk-ring' });
      ring.style.setProperty('--gk-ratio', Math.min(1, ratio) * 360 + 'deg');
      line.push(ring, latest ? percent(ratio) : t('Usage', '用量'));
    }
    if (opts.usage && latest) {
      line.push(
        h(
          'small',
          {},
          (latest.speed?.toFixed(1) || '—') + ' tok/s  ·  ' + latest.last.first.toFixed(2) + 's TTFT',
        ),
      );
      node.title =
        pretty(latest.used) +
        ' / ' +
        pretty(latest.capacity) +
        ' · ' +
        t('Cache', '缓存') +
        ' ' +
        percent(latest.hit) +
        ' · ' +
        t('Stream', '生成') +
        ' ' +
        latest.last.stream.toFixed(2) +
        's';
    }
    node.replaceChildren(...line);
  }
  async function refresh(detailed = false) {
    const id = api.conversation();
    if (!id) {
      latest = null;
      draw();
      return;
    }
    if (!detailed && (pending || (id === latest?.id && Date.now() - stamp < 3000))) return;
    pending = true;
    try {
      const data = await rpc('metrics', { id, details: detailed });
      if (id === api.conversation()) {
        latest = data;
        stamp = Date.now();
        draw();
      }
      return data;
    } finally {
      pending = false;
    }
  }
  async function compact(e) {
    const control = e.currentTarget;
    const props = find(api.composer(), (p) => p.handleSubmit && Array.isArray(p.slashCommandItems));
    const cmd = props?.slashCommandItems.find(
      (c) => (c.info?.name || c.title)?.replace(/^\//, '') === 'compact',
    );
    if (!cmd?.info) throw new Error(t('Use /compact in the native composer', '请在原生输入框使用 /compact'));
    control.disabled = true;
    control.textContent = t('Compacting…', '压缩中…');
    const trajectory = () => find(q(test('autoscroll-viewport')), (p) => p.trajectorySlice)?.trajectorySlice;
    const before = trajectory()?.stepsInSlice?.length || 0;
    const item = {
      chunk: { case: 'item', value: { scopeItem: { case: 'slashCommand', value: { info: cmd.info } } } },
    };
    try {
      await props.handleSubmit([item, { chunk: { case: 'text', value: ' ' } }], [], () => {});
      let n = 0;
      const watch = setInterval(() => {
        const data = trajectory()?.stepsInSlice || [];
        const done = data.slice(before).some((s) => s.step?.case === 'checkpoint' || s.type === 23);
        if (done || ++n >= 120 || !control.isConnected || api.signal.aborted) {
          clearInterval(watch);
          control.disabled = false;
          control.textContent = done ? t('Compacted', '已压缩') : t('Compact', '压缩上下文');
          if (done) guard(refresh)();
        }
      }, 1000);
    } catch (err) {
      control.disabled = false;
      control.textContent = t('Compact', '压缩上下文');
      throw err;
    }
  }
  async function fillQuota(section) {
    const matches = (v) => typeof v.retrieveUserQuotaSummary === 'function';
    const service =
      find(trigger(), matches) ||
      find(api.composer(), matches) ||
      find(q(test('conversation-list-sidebar')), matches);
    const data = api.sidebar?.()?.sidebarStore?.getState?.();
    const byok = data?.geminiApiKeyApi?.queries?.['getGeminiApiKeyStatus(all)']?.data;
    if (byok?.isActive || data?.userStatus?.isUsingLocalGeminiApiKey)
      section.append(h('p', {}, t('Gemini uses your own API key.', 'Gemini 使用你的个人 API 密钥。')));
    let response = Object.values(data?.modelQuotaApi?.queries || {})
      .filter((row) => row.endpointName === 'getModelQuota' && row.data?.groups)
      .sort((a, b) => (b.fulfilledTimeStamp || 0) - (a.fulfilledTimeStamp || 0))[0]?.data;
    if (!response && service) {
      try {
        response = await service.retrieveUserQuotaSummary({ forceRefresh: true });
      } catch {
        response = await service.retrieveUserQuotaSummary(true);
      }
    }
    if (!response) {
      section.append(h('p', {}, t('Quota service unavailable', '暂时无法获取套餐额度')));
      return;
    }
    const groups = (response?.response || response)?.groups || [];
    for (const group of groups) {
      section.append(h('h3', {}, group.displayName || current()));
      for (const bucket of group.buckets || []) {
        const left = bucket.remainingFraction ?? bucket.remaining?.value;
        if (!Number.isFinite(left)) continue;
        const reset = Number(bucket.resetTime?.seconds);
        const bar = h('progress', { value: 1 - left, max: 1 });
        section.append(
          h(
            'div',
            { class: 'gk-row' },
            h('span', {}, String(bucket.displayName || bucket.window || '')),
            bar,
            percent(1 - left) + ' ' + t('used', '已用'),
          ),
        );
        if (reset)
          section.append(h('small', {}, t('Resets ', '重置于 ') + new Date(reset * 1000).toLocaleString()));
      }
    }
  }
  async function summary() {
    const info = h('div', { class: 'gk-stack' });
    const quota = h('section', {});
    const modal = panel(
      t('Context and usage', '上下文与用量'),
      'usage',
      info,
      button(t('Compact', '压缩上下文'), compact),
      quota,
    );
    const data = await refresh(true);
    if (data) {
      info.append(
        h('strong', {}, pretty(data.used) + ' / ' + pretty(data.capacity) + ' tokens'),
        h(
          'p',
          {},
          t('Cache hit rate', '缓存命中率') +
            ' ' +
            percent(data.hit) +
            ' · ' +
            data.turns +
            ' ' +
            t('turns', '轮'),
        ),
        h(
          'p',
          {},
          'In ' +
            pretty(data.counts.input) +
            ' · Cache ' +
            pretty(data.counts.cache) +
            ' · Out ' +
            pretty(data.counts.output),
        ),
      );
      for (const child of data.children)
        info.append(h('small', {}, child.id.slice(0, 8) + ' · ' + child.calls + ' ' + t('calls', '次调用')));
    } else info.append(h('small', {}, t('No local sample for this chat', '当前会话暂无本地样本')));
    if (modal.isConnected) await fillQuota(quota);
  }
  api.summary = summary;
  api.scan(() => {
    const anchor = trigger() || api.composer();
    if ((opts.ring || opts.usage) && anchor && !q('#gk-usage')) {
      anchor.after(button('', summary, { id: 'gk-usage', 'aria-label': t('Usage', '用量') }));
      draw();
      guard(refresh)();
    }
    const overview = q(test('overview-panel'));
    if (!opts.insight || !overview || q('#gk-overview', overview)) return;
    const card = h('section', { id: 'gk-overview', class: 'gk-surface' });
    const details = h('div', {});
    async function render() {
      const stats = await rpc('inventory', { id: api.projectId });
      const snap = await refresh(true);
      details.replaceChildren();
      if (stats.git)
        details.append(
          h('p', {}, stats.git.branch + ' · ' + stats.git.changed + ' ' + t('changes', '处修改')),
        );
      if (snap)
        details.append(
          h(
            'p',
            {},
            pretty(snap.used) +
              ' / ' +
              pretty(snap.capacity) +
              ' · ' +
              percent(snap.hit) +
              ' ' +
              t('cached', '缓存命中'),
          ),
          h('p', {}, t('Side chats', '子对话') + ' ' + snap.children.length),
        );
      for (const key of ['skills', 'rules', 'agents', 'plugins', 'mcp']) {
        details.append(
          h(
            'details',
            {},
            h('summary', {}, t(key) + '  ' + stats[key].length),
            stats[key].map((value) => h('div', {}, value)),
          ),
        );
      }
      if (opts.ring) await fillQuota(details);
    }
    card.append(
      h(
        'div',
        { class: 'gk-row' },
        button(t('Usage', '用量'), summary),
        button(t('Refresh', '刷新'), render),
      ),
      details,
    );
    overview.prepend(card);
    guard(render)();
  });
  const clock = setInterval(() => {
    if (!document.hidden && q('#gk-usage')) refresh().catch(() => {});
  }, 4000);
  api.cleanup(() => clearInterval(clock));
}
