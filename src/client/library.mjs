export function mount(api) {
  if (!api.opts.library) return;
  const { t, element: h, panel, query: q, test, button, rpc, notify } = api;
  function wizard(kind, done) {
    const name = h('input', { placeholder: 'workspace-guide' });
    const description = h('input', { placeholder: t('Description', '描述') });
    const body = h('textarea', { rows: 7, placeholder: t('Instructions', '执行说明') });
    const file = h('input', { type: 'file', accept: '.md,text/markdown' });
    const boxes = ['read_file', 'search_web', 'write_file', 'edit_file', 'run_command', 'manage_task'].map(
      (value, index) => h('input', { type: 'checkbox', value, checked: index < 2 }),
    );
    const form = h(
      'div',
      { class: 'gk-stack' },
      h('label', {}, t('Name', '名称'), name),
      description,
      body,
      kind === 'agent'
        ? h(
            'div',
            { class: 'gk-stack' },
            boxes.map((box) => h('label', {}, box, box.value)),
          )
        : null,
      h('label', {}, t('Import Markdown instead', '或导入 Markdown'), file),
    );
    const dlg = panel(
      kind === 'skill' ? t('Add skill', '添加技能') : t('New subagent', '新建子智能体'),
      'library',
      form,
    );
    dlg.append(
      button(
        t('Create', '创建'),
        async () => {
          const selected = file.files[0];
          if (
            selected &&
            !confirm(t('Import trusted instructions only. Continue?', '请只导入可信指令，是否继续？'))
          )
            return;
          await rpc('tool', {
            kind,
            name: name.value,
            description: description.value,
            body: body.value,
            tools: boxes.filter((b) => b.checked).map((b) => b.value),
            markdown: selected ? await selected.text() : undefined,
          });
          dlg.close();
          notify(t('Created', '已创建'));
          await done();
        },
        { class: 'gk-primary' },
      ),
    );
  }
  api.scan(() => {
    const host = q(test('customizations-page'));
    if (!host || q('#gk-library')) return;
    const list = h('div', { class: 'gk-catalog' });
    let key = 'skills';
    async function refresh() {
      const result = await rpc('inventory', { id: api.projectId });
      list.replaceChildren(...result[key].map((name) => h('span', {}, name)));
    }
    const tabs = ['skills', 'agents', 'rules', 'plugins', 'mcp'].map((k) =>
      button(t(k), () => {
        key = k;
        return refresh();
      }),
    );
    host.prepend(
      h(
        'section',
        { id: 'gk-library', class: 'gk-surface' },
        h('div', { class: 'gk-row' }, tabs),
        list,
        button(t('Add skill', '添加技能'), () => wizard('skill', refresh)),
        button(t('New subagent', '新建子智能体'), () => wizard('agent', refresh)),
      ),
    );
    api.guard(refresh)();
  });
}
