export function mount(api) {
  if (api.opts.language !== 'zh') return;
  const roots =
    [
      'settings-dialog',
      'settings-sidebar',
      'customizations-page',
      'overview-panel',
      'sidebar-navigation-items',
      'settings-content',
      'settings-search-results',
      'plugins-section',
      'settings-search-empty',
    ]
      .map(api.test)
      .join(',') + ',nav,[role="menu"],[role="menuitem"],[role="tooltip"],[role="listbox"],button';
  const skip =
    '[data-gk],textarea,[contenteditable="true"],code,pre,[data-markdown-root],[data-cascade-id],[data-testid="user-message"],[data-testid="model-selector-trigger"],[data-testid="permissions-selector-trigger"]';
  const original = new Map();
  const dict = api.info.translations;
  const lookup = (value) => {
    const key = value?.trim();
    return key && Object.hasOwn(dict, key) && typeof dict[key] === 'string'
      ? value.replace(key, () => dict[key])
      : value;
  };
  function apply(el) {
    if (!el || el.closest(skip)) return;
    for (const attr of ['title', 'aria-label', 'placeholder']) {
      if (!el.hasAttribute(attr)) continue;
      const before = el.getAttribute(attr),
        after = lookup(before);
      if (after === before) continue;
      const saved = original.get(el) || {};
      saved[attr] = [before, after];
      original.set(el, saved);
      el.setAttribute(attr, after);
    }
    for (const node of el.childNodes) {
      if (node.nodeType !== Node.TEXT_NODE) continue;
      const before = node.nodeValue,
        after = lookup(before);
      if (after === before) continue;
      original.set(node, [before, after]);
      node.nodeValue = after;
    }
  }
  api.scan(() => {
    const scanned = new Set();
    for (const root of api.all(roots + ',input[placeholder]')) {
      if (root.closest(skip) || scanned.has(root)) continue;
      apply(root);
      for (const item of api.all('*', root)) {
        scanned.add(item);
        apply(item);
      }
    }
    for (const node of original.keys()) if (!node.isConnected) original.delete(node);
  });
  api.cleanup(() => {
    for (const [node, saved] of original) {
      if (Array.isArray(saved)) {
        if (node.nodeValue === saved[1]) node.nodeValue = saved[0];
      } else
        for (const [name, [before, after]] of Object.entries(saved)) {
          if (node.getAttribute(name) === after) node.setAttribute(name, before);
        }
    }
  });
}
