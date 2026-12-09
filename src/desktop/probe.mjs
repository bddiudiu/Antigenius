import { Channel, Desktop, targets } from './transport.mjs';

// Read only feature availability. Never transfer text, account details or project names.
function inspectSurface() {
  function has(id) {
    return !!document.querySelector('[data-testid="' + id + '"]');
  }
  return {
    composer: has('agent-input-box'),
    model: has('model-selector-trigger'),
    conversations: has('conversation-list-sidebar'),
    settings: has('settings-sidebar'),
    overview: has('overview-panel'),
    projects: has('project-header'),
    mounted: !!window.__gravityKit,
  };
}

export async function probe() {
  const list = await targets();
  const results = [];
  for (const url of list) {
    const channel = new Channel(url);
    try {
      const app = await new Desktop(channel, () => {}).start();
      const id = await app.probe();
      if (id) results.push(await channel.evaluate('(' + inspectSurface.toString() + ')()', id));
    } catch {
      /* Windows can close while a probe is in progress. */
    } finally {
      channel.close();
    }
  }
  return { eligible: list.length, verified: results.length, windows: results };
}
