// Boots the menu alone, as the window over the game loads it (frontend/console/menu.html).
//   const { w, rows, type, key, calls } = await overlay({ fix: {...} });
import { JSDOM } from './node_modules/jsdom/lib/api.js';
import { readFileSync } from 'node:fs';

export const read = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
export const settle = (w, ms = 40) => new Promise(r => w.setTimeout(r, ms));
export const NOW = Date.now();
export const SAMPLE = {
  mcp_needs_you: { count: 2, rows: [
    { key: 'raid:2-223', kind: 'raid_on_us', room: 'military', title: 'Raid on 2-223', reason: 'Kestrel · shield 62%', plan: { act: 'map', args: { planet_id: '2-223' } } },
    { key: 'dark:4-17', kind: 'dark', room: 'industry', title: 'North Ring is dark', reason: '3 members offline', plan: { act: 'open', args: { substation_id: '4-17' } } }], status: [] },
  mcp_roster: { rows: [{ player_id: '1-194', role: 'primary', planet_id: '2-223', fleet_id: '9-194' }, { player_id: '1-271', role: 'productive', planet_id: '2-900' }], refreshed_at_ms: NOW },
  mcp_raids: { raids: [
    { planet_id: '2-223', fleet_id: '9-88', status: 'shieldsVulnerable', defender: 'You', attacker: 'Kestrel', our_side: 'defender', live: true },
    { planet_id: '2-4410', fleet_id: '9-194', status: 'ongoing', defender: 'Marrow', attacker: 'You', our_side: 'attacker', live: true },
    { planet_id: '2-500', fleet_id: '9-12', status: 'raidSuccessful', defender: 'You', attacker: 'Vanta', our_side: 'defender', live: false }], live: 2, ours: 2 },
  matrix_unread: { count: 3, mention: 1 },
  mcp_player_search: a => ({ results: !/ash|xx/i.test(a.query) ? [] : [
    { player_id: '1-3021', username: 'Asher', guild_id: '0-7', guild_name: 'Tidewright', planet_id: '2-8812', fleet_id: '9-3021' },
    { player_id: '1-88', username: '<img src=x onerror=alert(1)>', guild_id: '0-9', planet_id: null }] }),
  // An object's card (matrix_refs): what an id is called, its kind's owner and guild tag.
  matrix_refs: a => ({ refs: (a.ids || []).map(id => ({
    '2-8812': { id, kind: 'planet', title: 'Planet 2-8812', owner: { id: '1-3021', name: 'Asher', tag: 'TW' } },
    '0-12': { id, kind: 'guild', title: 'Tidewright', tag: 'TW', owner: { id: '1-3021', name: 'Asher', tag: 'TW' } },
    '1-3021': { id, kind: 'player', title: 'Asher', owner: { id: '1-3021', name: 'Asher', tag: 'TW' } },
  })[id]).filter(Boolean) }),
  get_guild_configs: [{ guild_id: '0-12', name: 'Tidewright', guild_tag: 'TW', is_active: false }, { guild_id: '0-1', name: 'Orbital Hydro', guild_tag: 'OH', is_active: true }],
  open_console_window: { ok: true },
  mcp_palette_overlay: a => ({ open: !!a.open }),
};

export async function overlay({ fix = {} } = {}) {
  const page = read('frontend/console/menu.html');
  const scripts = [...page.matchAll(/<script src="([^"]+)"/g)].map(m => 'frontend/console/' + m[1]);
  const dom = new JSDOM('<!doctype html><html class="sx-menu-only"><body class="sui-theme-player"><div id="sx-root"></div></body></html>',
    { url: 'https://app.test/console/menu.html', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  w.eval(read('scripts/console-fixtures/_base.js'));
  Object.assign(w.__FIX__, SAMPLE, fix);
  for (const f of scripts) w.eval(read(f));
  await settle(w, 60);
  const d = w.document, field = () => d.querySelector('input');
  return {
    w, d, scripts, page, field,
    rows: () => [...d.querySelectorAll('.sx-menu-row')],
    names: () => [...d.querySelectorAll('.sx-menu-row .sx-name')].map(n => n.textContent),
    groups: () => [...d.querySelectorAll('[role=listbox] > .sui-text-label')].map(n => n.textContent),
    async type(q) { field().value = q; field().dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w, 280); },
    async key(init, type = 'keydown') { field().dispatchEvent(new w.KeyboardEvent(type, Object.assign({ bubbles: true, cancelable: true }, init))); await settle(w); },
    calls: cmd => w.__CALLS__.filter(c => c.command === cmd),
    reset() { w.__CALLS__.length = 0; },
  };
}

let failed = 0;
export function check(name, ok, detail = '') { if (ok) console.log('ok   ' + name); else { failed++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); } }
export function done() { if (failed) { console.log(failed + ' failed'); process.exit(1); } console.log('all passed'); process.exit(0); }
