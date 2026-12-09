export function mount(api) {
  const { opts, find, t, query: q, test, on, element: h, button, notify, guard } = api;
  const input = () =>
    find(api.composer(), (v) => v.inputBoxRef?.current)?.inputBoxRef.current ||
    find(api.composer(), (v) => v.attachFiles && v.getMediaAttachments);
  api.input = input;
  function insert(editor, text) {
    if (!editor?.isConnected) return false;
    editor.focus();
    if (editor.setRangeText) editor.setRangeText(text, editor.selectionStart, editor.selectionEnd, 'end');
    else if (document.execCommand?.('insertText', false, text)) return true;
    else {
      const sel = getSelection();
      if (sel?.rangeCount && editor.contains(sel.anchorNode)) {
        const r = sel.getRangeAt(0);
        r.deleteContents();
        const n = document.createTextNode(text);
        r.insertNode(n);
        sel.collapse(n, n.length);
      } else editor.append(document.createTextNode(text));
    }
    editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    return true;
  }
  api.insert = insert;
  api.editor = () =>
    input()?.lexicalRef?.current?.getRootElement?.() ||
    q('[contenteditable="true"],textarea', api.composer() || document.createDocumentFragment());
  if (opts.clip)
    on(
      document,
      'paste',
      (event) => {
        const editor = event.target.closest('[contenteditable="true"],textarea');
        const data = event.clipboardData;
        if (
          event.altKey ||
          event.defaultPrevented ||
          !editor ||
          !api.composer()?.contains(editor) ||
          !data ||
          data.files?.length
        )
          return;
        const text = data.getData('text/plain');
        if (text.length < opts.clipLength || text.length > 1048576) return;
        const receiver = input();
        const props = find(
          api.composer(),
          (v) => v.isRemote || v.remoteAuthority || v.allowedMimeTypes || v.supportedMimeTypes,
        );
        const activeModel = find(
          q(test('model-selector-trigger')),
          (v) => v.selectedModel?.supportedMimeTypes,
        )?.selectedModel;
        const accepted =
          props?.allowedMimeTypes || props?.supportedMimeTypes || activeModel?.supportedMimeTypes;
        if (
          props?.isRemote ||
          props?.remoteAuthority ||
          (Array.isArray(accepted) && !accepted.includes('text/plain') && !accepted.includes('text/*'))
        )
          return;
        if (!receiver?.attachFiles || !receiver.getMediaAttachments || !receiver.setMediaAttachments) return;
        const before = receiver.getMediaAttachments() || [];
        if (before.length >= 5) return;
        const tag = /^diff --git/m.test(text)
          ? 'changes'
          : /^\s*[{[]/.test(text)
            ? 'data'
            : /\b(error|exception|traceback)\b/i.test(text)
              ? 'log'
              : 'note';
        const file = new File([text], tag + '-' + Date.now().toString(36) + '.txt', { type: 'text/plain' });
        if (file.size > 1048576) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        guard(async () => {
          let attached;
          try {
            await receiver.attachFiles([file]);
            for (let retry = 0; retry < 10; retry++) {
              attached = receiver
                .getMediaAttachments()
                .find((x) => [x.name, x.description, x.uri].some((s) => s?.endsWith(file.name)));
              if (attached) break;
              await new Promise((r) => setTimeout(r, 60));
            }
          } catch {}
          if (!attached) {
            if (!insert(editor, text))
              notify(t('Paste again in the active conversation', '请在当前对话重新粘贴'));
            return;
          }
          const undo = button(
            t('Restore pasted text', '展开为正文'),
            () => {
              const items = receiver.getMediaAttachments();
              const previous = items.find((x) => x === attached || (x.uri && x.uri === attached.uri));
              if (previous && insert(editor, text))
                receiver.setMediaAttachments(items.filter((x) => x !== previous));
              undo.remove();
            },
            { class: 'gk-undo' },
          );
          editor.after(undo);
        })();
      },
      { capture: true },
    );
  if (opts.revise)
    on(
      document,
      'click',
      (e) => {
        const control = e.target.closest(test('revert-button'));
        if (!control || e.altKey) return;
        const box =
          control.closest(
            test('user-input-step') + ',' + test('user-message') + ',' + test('user-message-bubble'),
          ) || control.parentElement;
        const ui = find(control, (p) => p.revertState?.canRevert && Array.isArray(p.items));
        const revert = ui?.revertState?.revertPreviewState;
        if (!revert?.revert || !input()?.submit || !box) return;
        if (ui.items.some((item) => item.chunk?.case !== 'text')) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (q('.gk-revision', box)) return;
        const edit = h('textarea', { value: ui.items.map((i) => i.chunk.value).join(''), rows: 5 });
        const keep = h('input', { type: 'checkbox', checked: true });
        const form = h('div', { class: 'gk-revision gk-surface' }, edit);
        if (revert.conversationOnlyRevertEnabled)
          form.append(h('label', {}, keep, t('Keep code changes', '保留代码更改')));
        form.append(
          button(t('Cancel', '取消'), () => form.remove()),
          button(
            t('Revert and resend', '撤回并重发'),
            async (event) => {
              if (!edit.value.trim()) return;
              const draft = api.editor();
              if (draft?.textContent?.trim() || draft?.value?.trim())
                throw new Error(t('Save your draft first', '请先保存当前草稿'));
              if (
                !confirm(
                  t(
                    'Revert this conversation and resend the edited message?',
                    '确认撤回此后的对话并重发修改后的消息？',
                  ),
                )
              )
                return;
              event.currentTarget.disabled = true;
              if (revert.conversationOnlyRevertEnabled) await revert.setConversationOnly?.(keep.checked);
              await revert.revert();
              const editor = api.editor();
              if (!insert(editor, edit.value)) {
                await navigator.clipboard.writeText(edit.value);
                throw new Error(t('Edited message copied to clipboard', '修改后的消息已复制到剪贴板'));
              }
              await input().submit();
              form.remove();
            },
            { class: 'gk-primary' },
          ),
        );
        box.append(form);
        edit.focus();
      },
      { capture: true },
    );
  on(
    document,
    'drop',
    (e) => {
      const ref = e.dataTransfer?.getData('application/x-antigenius-reference');
      if (!ref || e.altKey) return;
      const editor = e.target.closest('[contenteditable="true"],textarea');
      if (!editor || (!api.composer()?.contains(editor) && !editor.closest('.gk-project'))) return;
      e.preventDefault();
      e.stopPropagation();
      insert(editor, '@' + ref + ' ');
    },
    { capture: true },
  );
  api.drag = (node, id) => {
    node.draggable = true;
    node.ondragstart = (e) => {
      if (e.altKey) return;
      e.dataTransfer.setData('application/x-antigenius-reference', id);
      e.dataTransfer.setData('text/plain', '@' + id);
    };
  };
}
