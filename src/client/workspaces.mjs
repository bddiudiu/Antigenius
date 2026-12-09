export function mount(api) {
  const { opts, query: q, all, test, t, rpc, find, button, element: h, panel, popup, notify } = api;
  const sidebar = () => q(test('conversation-list-sidebar'));
  function bindings() {
    const side = sidebar();
    const adapter = find(side, (p) => p.sidebarStore?.getState);
    if (adapter) return adapter;
    const provider = find(side, (p) => p.store?.getState && p.store.getState()?.trajectorySummaries);
    if (provider) return { sidebarStore: provider.store };
  }
  api.sidebar = bindings;
  const getState = () => bindings()?.sidebarStore?.getState() || {};
  let trusted = [];
  function matchesFolder(project, folder) {
    if (!project || typeof project !== 'object') return false;
    const paths = [
      project.path,
      project.uri,
      project.folderPath,
      project.rootUri,
      project.workspaceUri,
      ...[
        project.folderUris,
        project.folders,
        project.workspaceUris,
        project.workspaces,
        project.workspaceFolders,
      ]
        .filter(Array.isArray)
        .flat(),
    ];
    return paths.some((value) => {
      const raw = typeof value === 'string' ? value : value?.uri || value?.path || value?.folderUri;
      if (typeof raw !== 'string') return false;
      try {
        const name = raw.startsWith('file:') ? decodeURIComponent(new URL(raw).pathname) : raw;
        return name.replace(/\/$/, '') === folder.replace(/\/$/, '');
      } catch {
        return false;
      }
    });
  }
  function bindWorkspace() {
    const state = getState();
    const nativeId =
      state.trajectorySummaries?.summaries?.[api.conversation()]?.trajectoryMetadata?.projectId;
    const records = state.sidebarProjects?.projects || {};
    const native = records[nativeId] || Object.values(records).find((p) => p.id === nativeId);
    api.projectId = trusted.find((p) => matchesFolder(native, p.folder))?.id;
  }
  if (opts.workspaces)
    rpc('projects')
      .then((items) => {
        trusted = items || [];
        bindWorkspace();
      })
      .catch(() => {});
  const seconds = (v) => Number(v?.seconds || v || 0);
  function list() {
    const state = getState();
    const projects = state.sidebarProjects?.projects || {};
    return Object.entries(state.trajectorySummaries?.summaries || {})
      .map(([id, chat]) => {
        const meta = chat.annotations || {};
        const projectId = chat.trajectoryMetadata?.projectId;
        const project =
          projectId && (projects[projectId] || Object.values(projects).find((p) => p.id === projectId));
        return {
          id,
          title: meta.title || chat.summary || id,
          archived: !!meta.archived,
          pinned: !!meta.pinned,
          modified: seconds(chat.lastModifiedTime),
          projectId,
          project: project?.name || project?.displayName || '',
          pending: chat.status === 1 || chat.isRunning === true || chat.status === 'RUNNING',
        };
      })
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.modified - a.modified);
  }
  const actions = () => bindings()?.sidebarActions || find(sidebar(), (v) => v.updateConversationAnnotations);
  function go(id) {
    const router = bindings()?.sidebarRouter || find(sidebar(), (v) => v.navigate && v.state?.location);
    if (router?.navigate) return router.navigate({ to: '/c/$cascadeId', params: { cascadeId: id } });
    const el = all('[data-cascade-id]').find(
      (el) => el.dataset.cascadeId === id && !el.hasAttribute('data-gk'),
    );
    if (!el) throw new Error(t('Open this chat in the native sidebar', '请从原生侧栏打开该会话'));
    el.click();
  }
  function row(item, close) {
    const open = button(
      (item.pinned ? '★  ' : '') + item.title,
      () => {
        go(item.id);
        close?.();
      },
      { title: item.project || item.title },
    );
    api.drag(open, item.id);
    const menu = () => {
      const handler = actions();
      const options = [];
      function action(label, fn) {
        options.push(
          button(label, async () => {
            pop.remove();
            await fn();
            render(true);
          }),
        );
      }
      action(t('Copy chat ID', '复制对话 ID'), async () => {
        await navigator.clipboard.writeText(item.id);
        notify(t('Copied', '已复制'));
      });
      if (handler?.updateConversationAnnotations) {
        const update = (patch) => handler.updateConversationAnnotations(item.id, patch, true);
        action(item.pinned ? t('Unpin', '取消置顶') : t('Pin', '置顶'), () =>
          update({ pinned: !item.pinned }),
        );
        action(t('Rename', '重命名'), () => {
          const title = prompt(t('Chat name', '对话名称'), item.title)?.trim();
          if (title) return update({ title });
        });
        action(item.archived ? t('Restore', '恢复') : t('Archive', '归档'), () =>
          update({ archived: !item.archived }),
        );
      }
      if (handler?.forkConversation)
        action(t('Branch conversation', '创建对话分支'), async () => {
          const fork = await handler.forkConversation({ sourceCascadeId: item.id, targetForkWorkspace: 1 });
          if (fork?.newCascadeId) go(fork.newCascadeId);
        });
      if (handler?.deleteCascadeTrajectory)
        action(t('Delete', '删除'), () => {
          if (confirm(t('Delete this chat permanently?', '永久删除这段对话？') + '\n' + item.title))
            return handler.deleteCascadeTrajectory(item.id);
        });
      const pop = popup(open, options);
    };
    const node = h(
      'div',
      { class: 'gk-chat' },
      open,
      button('···', menu, { 'aria-label': t('More', '更多操作') }),
    );
    node.oncontextmenu = (e) => {
      if (!e.altKey) {
        e.preventDefault();
        menu();
      }
    };
    return node;
  }
  let last = '',
    archived = false,
    subscribed,
    unsubscribe;
  const nativeView = (state) => {
    const inbox = find(sidebar(), (p) => Object.hasOwn(p, 'inboxMode'));
    if (inbox?.inboxMode) return true;
    const cfg =
      state.sidebarGroups?.customizeSidebar ||
      state.sidebarGroups?.settings ||
      state.sidebarSettings ||
      state.sidebarGroups ||
      {};
    return !!(
      cfg.archivedOnly ||
      cfg.inboxMode ||
      (cfg.groupBy && cfg.groupBy !== 'project') ||
      (cfg.lastActivity && cfg.lastActivity !== 'any') ||
      cfg.filterBy?.some?.((v) => !['scheduled', 'plugins'].includes(v))
    );
  };
  function unhide() {
    for (const el of all('[data-gk-hidden="sidebar"]')) delete el.dataset.gkHidden;
  }
  function render(force = false) {
    const side = sidebar();
    if (!side) return;
    bindWorkspace();
    const state = getState(),
      data = list(),
      store = bindings()?.sidebarStore;
    if (subscribed !== store) {
      unsubscribe?.();
      subscribed = store;
      unsubscribe = store?.subscribe?.(queueSidebar);
    }
    if (opts.workspaces && !q('#gk-projects')) {
      const target = q(test('sidebar-navigation-items')) || side.parentElement;
      target?.prepend(button(t('Projects', '项目'), projects, { id: 'gk-projects' }));
    }
    if (opts.badges) {
      for (const label of all('[data-sidebar-row-folder-id]', side)) {
        const id = label.dataset.sidebarRowFolderId;
        const count = data.filter((item) => item.projectId === id && item.pending && !item.archived).length;
        const badge = q('.gk-badge', label);
        if (count && !badge) label.append(h('small', { class: 'gk-badge' }, count));
        else if (!count) badge?.remove();
        else if (badge.textContent !== String(count)) badge.textContent = count;
      }
    }
    const show = opts.recents !== 'native' && data.length && !nativeView(state);
    const old = q('#gk-recents');
    if (!show) {
      old?.remove();
      unhide();
      last = '';
      return;
    }
    const stamp = JSON.stringify([data, archived]);
    if (!old || force || stamp !== last) {
      last = stamp;
      old?.remove();
      const items = data.filter((item) => item.archived === archived);
      const listBox = h(
        'section',
        { id: 'gk-recents' },
        h(
          'div',
          { class: 'gk-row' },
          h('strong', {}, archived ? t('Archived', '已归档') : t('Recent chats', '最近对话')),
          button(archived ? t('Back', '返回') : t('Archive', '归档'), () => {
            archived = !archived;
            render(true);
          }),
        ),
      );
      let shown = 0;
      function addBatch() {
        const chunk = items.slice(shown, shown + 60);
        shown += chunk.length;
        listBox.append(...chunk.map((item) => row(item)));
        if (shown < items.length) {
          const next = button(t('Show more', '查看更多'), () => {
            next.remove();
            addBatch();
          });
          listBox.append(next);
        }
      }
      addBatch();
      side.prepend(listBox);
    }
    if (opts.recents === 'combined' && q('#gk-recents', side)) {
      for (const native of all(test('conversation-row-sidebar') + ',' + test('project-header'), side)) {
        if (native.closest('[data-sidebar-section-id="pinned"],[data-sidebar-row-folder-id]')) continue;
        native.dataset.gkHidden = 'sidebar';
      }
    }
  }
  let pendingRender;
  function queueSidebar() {
    if (pendingRender || api.signal.aborted) return;
    pendingRender = setTimeout(() => {
      pendingRender = null;
      render();
    }, 100);
  }
  api.scan(() => render());
  api.cleanup(() => {
    clearTimeout(pendingRender);
    unsubscribe?.();
    unhide();
  });
  async function projects() {
    const allProjects = (await rpc('projects')) || [];
    const card = h('div', { class: 'gk-project-list' });
    const modal = panel(t('Projects', '项目'), 'projects', card);
    async function load(first) {
      const collection = Array.isArray(first) ? first : await rpc('projects');
      trusted = collection;
      bindWorkspace();
      card.replaceChildren();
      for (const project of collection)
        card.append(button(project.name, () => details(project, collection), { title: project.folder }));
      card.append(
        button(
          t('Add local folder', '添加本地文件夹'),
          async () => {
            if (await rpc('add')) await load();
          },
          { class: 'gk-primary' },
        ),
      );
    }
    await load(allProjects);
    async function details(project, collection) {
      let data = await rpc('project', { id: project.id });
      const prompt = h('textarea', {
        rows: 4,
        placeholder: t('Start a new conversation…', '在项目中发起对话…'),
      });
      const rules = h('textarea', { rows: 8, value: data.instructions, 'aria-label': 'AGENTS.md' });
      const refBox = h('div', { class: 'gk-stack' });
      const message = h('div', { class: 'gk-note' }, project.folder);
      const choices = h('div', { class: 'gk-row' });
      const submit = async (text, files = []) => {
        const state = getState();
        const native = Object.entries(state.sidebarProjects?.projects || {}).find(([, p]) =>
          matchesFolder(p, project.folder),
        );
        const action = actions();
        const projectKey = native?.[1]?.id || native?.[0];
        const header =
          projectKey &&
          all(test('project-header'))
            .map((node) => ({
              node,
              props: find(node, (p) => p.projectId === projectKey && typeof p.onAddClick === 'function'),
            }))
            .find((value) => !!value.props);
        if (!native || (!header && !action?.setLastSelectedProject)) {
          await navigator.clipboard.writeText(text);
          notify(
            files.length
              ? t('Text copied. Attachments are still here.', '仅复制了文字，附件仍留在项目面板。')
              : t(
                  'Prompt copied. Select this folder in the native project menu.',
                  '提示词已复制，请在原生项目菜单选择该目录。',
                ),
          );
          return;
        }
        const start = q(test('new-conversation-button'));
        if (!text.trim()) throw new Error(t('Enter a message', '请输入消息'));
        if (!start && !header) throw new Error(t('New conversation is unavailable', '找不到新建会话入口'));
        if (
          api.editor()?.textContent?.trim() ||
          api.editor()?.value?.trim() ||
          api.input()?.getMediaAttachments?.()?.length
        )
          throw new Error(t('Save the existing draft first', '请先保存当前草稿'));
        if (header) {
          const trigger = all('button,[role="button"]', header.node).find(
            (node) => node.ariaLabel && node.ariaLabel === header.props.newChatLabel,
          );
          if (trigger) trigger.click();
          else await header.props.onAddClick(new MouseEvent('click', { bubbles: true }));
        } else {
          await action.setLastSelectedProject(projectKey);
          start.click();
        }
        for (let attempt = 0; attempt < 25; attempt++) {
          await new Promise((resolve) => setTimeout(resolve, 80));
          if (api.editor() && !api.editor().textContent?.trim() && !api.editor().value?.trim()) break;
        }
        const target = api.editor();
        if (!target || target.textContent?.trim() || target.value?.trim() || !api.insert(target, text))
          throw new Error(t('Composer unavailable', '暂时无法使用输入框'));
        if (files.length) {
          const receiver = api.input();
          if (!receiver?.attachFiles)
            throw new Error(
              t('Draft prepared. Attachments are still here.', '草稿已准备，附件仍在项目面板中。'),
            );
          await receiver.attachFiles(files);
        }
        modal.close();
        notify(t('Review the draft before sending', '请核对项目和草稿后发送'));
      };
      const attachments = [];
      const count = h('small', {});
      const attach = (files) => {
        const accepted = [...files].filter((f) => f.type.startsWith('image/') || f.type === 'text/plain');
        if (attachments.length + accepted.length > 5)
          return notify(t('Attach up to five items', '最多添加五个附件'));
        if (accepted.length !== files.length)
          notify(t('Only images and text files can be attached here', '此处支持图片和文本文件'));
        attachments.push(...accepted);
        count.textContent = attachments.map((f) => f.name).join(', ');
      };
      prompt.onpaste = (e) => {
        if (e.clipboardData?.files.length) {
          e.preventDefault();
          attach(e.clipboardData.files);
          return;
        }
        const text = e.clipboardData?.getData('text/plain') || '';
        if (!opts.clip || e.altKey || text.length < opts.clipLength || attachments.length >= 5) return;
        const file = new File([text], 'note-' + Date.now() + '.txt', { type: 'text/plain' });
        if (file.size > 1048576) return;
        e.preventDefault();
        attach([file]);
        const undo = button(t('Restore pasted text', '展开为正文'), () => {
          const pos = attachments.indexOf(file);
          if (pos >= 0) attachments.splice(pos, 1);
          count.textContent = attachments.map((f) => f.name).join(', ');
          api.insert(prompt, text);
          undo.remove();
        });
        count.after(undo);
      };
      prompt.ondragover = (e) => e.preventDefault();
      prompt.ondrop = (e) => {
        if (e.dataTransfer?.files.length) {
          e.preventDefault();
          attach(e.dataTransfer.files);
        }
      };
      prompt.oninput = () => {
        choices.replaceChildren();
        if (!prompt.value.endsWith('@')) return;
        for (const ref of [
          ...data.references,
          ...list()
            .slice(0, 12)
            .map((v) => v.id),
        ]) {
          choices.append(
            button(ref.split(/[\\/]/).at(-1), () => {
              api.insert(prompt, ref + ' ');
              choices.replaceChildren();
            }),
          );
        }
      };
      const save = async () => {
        data = await rpc('edit', {
          id: project.id,
          revision: data.revision,
          instructions: rules.value,
          references: data.references,
          linked: data.linked,
        });
        notify(t('Saved', '已保存'));
      };
      function references() {
        refBox.replaceChildren();
        for (const ref of data.references) {
          const file = button(
            ref.split(/[\\/]/).at(-1),
            () => rpc('file', { operation: 'open', target: ref, id: project.id }),
            { title: ref },
          );
          api.drag(file, ref);
          refBox.append(
            h(
              'div',
              { class: 'gk-row' },
              file,
              button('×', () => {
                data.references = data.references.filter((f) => f !== ref);
                references();
              }),
            ),
          );
        }
        for (const other of collection.filter((p) => p.id !== project.id)) {
          const select = h('input', { type: 'checkbox', checked: data.linked.includes(other.id) });
          select.onchange = () => {
            data.linked = select.checked
              ? [...data.linked, other.id]
              : data.linked.filter((id) => id !== other.id);
          };
          refBox.append(h('label', {}, select, other.name));
        }
      }
      references();
      const tasks = h('div', { class: 'gk-stack' });
      const refreshTasks = () => {
        tasks.replaceChildren();
        for (const task of data.tasks) {
          tasks.append(
            h(
              'div',
              { class: 'gk-row' },
              button(task.name, () => submit(task.prompt)),
              button(t('Edit', '编辑'), () => taskForm(task)),
              button(t('Delete', '删除'), async () => {
                if (!confirm(t('Remove schedule?', '删除这项任务？'))) return;
                data = await rpc('task', { id: project.id, task, remove: true, revision: data.revision });
                refreshTasks();
              }),
            ),
          );
        }
      };
      function taskForm(old = {}) {
        const fields = {};
        const form = h('section', { class: 'gk-stack' });
        for (const [name, title, value] of [
          ['name', t('Task name', '任务名称'), ''],
          ['prompt', t('Instructions', '执行指令'), ''],
          ['model', t('Model ID', '模型 ID'), ''],
          ['frequency', t('Frequency', '频次'), 'manual'],
          ['time', t('Time', '时间'), '09:00'],
          ['day', t('Weekday, Sunday = 0', '星期，周日为 0'), 1],
          ['zone', t('Time zone', '时区'), Intl.DateTimeFormat().resolvedOptions().timeZone],
          ['custom', t('Cron expression', 'Cron 表达式'), ''],
        ]) {
          const field =
            name === 'frequency'
              ? h(
                  'select',
                  {},
                  ['manual', 'hourly', 'daily', 'weekdays', 'weekly', 'custom'].map((option) =>
                    h('option', { value: option }, t(option)),
                  ),
                )
              : name === 'prompt'
                ? h('textarea', { rows: 4 })
                : h('input', { type: name === 'time' ? 'time' : 'text' });
          field.value = old[name] ?? value;
          fields[name] = field;
          form.append(h('label', { class: 'gk-row' }, title, field));
        }
        const dlg = panel(t('Project task', '项目任务'), 'task', form);
        dlg.append(
          button(
            t('Save task', '保存任务'),
            async () => {
              const task = {
                ...old,
                ...Object.fromEntries(Object.entries(fields).map(([k, el]) => [k, el.value])),
              };
              if (
                task.frequency !== 'manual' &&
                !confirm(
                  t('Allow Antigravity to run this scheduled prompt?', '允许 Antigravity 按此计划执行指令？'),
                )
              )
                return;
              data = await rpc('task', { id: project.id, task, revision: data.revision });
              refreshTasks();
              dlg.close();
            },
            { class: 'gk-primary' },
          ),
        );
      }
      refreshTasks();
      card.replaceChildren(
        h(
          'section',
          { class: 'gk-project gk-stack' },
          h(
            'div',
            { class: 'gk-row' },
            button('‹ ' + t('Projects', '项目'), load),
            h('strong', {}, project.name),
          ),
          message,
          prompt,
          count,
          choices,
          button(t('Prepare chat', '准备新对话'), () => submit(prompt.value, attachments), {
            class: 'gk-primary',
          }),
          h(
            'details',
            {},
            h('summary', {}, t('Chat history', '对话历史')),
            list()
              .filter((i) =>
                matchesFolder(getState().sidebarProjects?.projects?.[i.projectId], project.folder),
              )
              .map((i) => row(i, () => modal.close())),
          ),
          h('h3', {}, 'AGENTS.md'),
          rules,
          h('h3', {}, t('References and linked folders', '参考文件与关联目录')),
          refBox,
          h(
            'div',
            { class: 'gk-row' },
            button(t('Add reference', '添加引用'), async () => {
              const file = await rpc('reference', { id: project.id });
              if (file) {
                data.references = [...new Set([...data.references, file])];
                references();
              }
            }),
            button(t('Save project', '保存项目'), save, { class: 'gk-primary' }),
          ),
          h('h3', {}, t('Scheduled tasks', '定时任务')),
          tasks,
          button(t('New task', '新建任务'), () => taskForm()),
        ),
      );
    }
  }
  api.projects = projects;
}
