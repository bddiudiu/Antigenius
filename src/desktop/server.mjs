import { acquire, join, read, settings, object, receipt, json } from '../io.mjs';
import { request } from '../broker.mjs';
import { build } from './payload.mjs';
import { Channel, Desktop, targets, ports } from './transport.mjs';
import { updates } from '../update.mjs';

export async function serve(once = false) {
  const release = acquire(join('server.pid'));
  const start = Date.now();
  const active = new Map();
  const retryAt = new Map();
  let stop = false,
    notify,
    lastCheck = 0,
    original = object(receipt).originalPrefs;
  const quit = () => {
    stop = true;
    notify?.();
  };
  process.once('SIGTERM', quit);
  process.once('SIGINT', quit);
  try {
    do {
      const record = object(receipt);
      original = record.originalPrefs || original;
      if (Number(read(join('stop'))) >= start) break;
      const bundle = await build();
      const pages = await targets();
      for (const [key, app] of active) {
        if (!pages.includes(key) || app.channel.closed) {
          await app.dispose().catch(() => {});
          active.delete(key);
        }
      }
      await Promise.all(
        pages.map(async (url) => {
          if (retryAt.get(url) > Date.now()) return;
          let app = active.get(url);
          try {
            if (!app) {
              app = new Desktop(new Channel(url), request);
              await app.start();
            }
            if (await app.sync(bundle)) active.set(url, app);
            else {
              active.delete(url);
              app.channel.close();
              retryAt.set(url, Date.now() + 6000);
            }
          } catch (err) {
            console.error('Connection:', err.message);
            app?.channel.close();
            active.delete(url);
            retryAt.set(url, Date.now() + 10000);
          }
        }),
      );
      const opts = settings();
      if (!once && opts.autoUpgrade && Date.now() - lastCheck > 12 * 3600 * 1000) {
        lastCheck = Date.now();
        updates(true).catch((err) => console.error('Upgrade:', err.message));
      }
      if (once) return { connected: active.size, ports: ports() };
      if (!stop)
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, 2300);
          notify = () => {
            clearTimeout(timer);
            resolve();
          };
        });
    } while (!stop);
  } finally {
    const restore = json(join('restore.json'), original);
    await Promise.allSettled([...active.values()].map((app) => app.dispose(restore)));
    process.off('SIGINT', quit);
    process.off('SIGTERM', quit);
    release();
  }
}
