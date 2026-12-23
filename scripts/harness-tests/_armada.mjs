// What Armada's suites share (sx-armada, sx-armada-orders, sx-armada-more): a Console on the made-up armada, its Orders,
// behaviours and settings (console-fixtures/orders.js).
import { randomUUID } from 'node:crypto';
import { boot, settle } from './_sx.mjs';
export * from './_war.mjs';
const ROOMS = ['war', 'armada', 'energy', 'assets', 'guild', 'work', 'intel', 'sim', 'system'];
export const at = async (hash, n = 24, kind = 'quiet', fix = {}, ms = 500) => {
  const w = await boot({ hash, rooms: ROOMS, fixtures: ['shared', 'command', 'armada', 'orders'], extra: ['dossier', 'objects', 'needs'].map(f => 'frontend/console/' + f + '.js'),
    pre: 'window.__CMD_N__ = ' + n + '; window.__CMD_CASE__ = ' + JSON.stringify(kind) + ';', fix });
  if (!w.crypto.randomUUID) Object.defineProperty(w.crypto, 'randomUUID', { value: randomUUID });
  await settle(w, ms); return w;
};
/* A control by the start of its name for assistive tech: what it is, whatever it shows. */
export const named = (w, words) => [...w.document.querySelectorAll('#workspace [aria-label]')].find(x => x.getAttribute('aria-label').startsWith(words));
export const tap = async (w, words, ms = 80) => { const x = named(w, words); if (!x) throw Error('nothing named ' + words); x.click(); await settle(w, ms); };
