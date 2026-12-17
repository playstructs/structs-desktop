// Boots the Console (kit + shell + the named rooms) in jsdom on sample data.
//   const w = await boot({ hash: '#armada/roster', rooms: ['armada'], fixtures: ['armada'], fix: { extra_command: {...} } });
//   text(w) → the visible text of the room; calls(w, 'mcp_roster') → recorded invokes.
// Run from the repo root: node scripts/harness-tests/sx-armada.test.mjs
import { JSDOM } from './node_modules/jsdom/lib/api.js';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
export const settle = (w, ms = 30) => new Promise(r => w.setTimeout(r, ms));

// merged: true loads every fixture file the way the merged browser page does (_merge.js: the room on screen answers).
export async function boot({ hash = '#armada', rooms = [], fixtures = [], fix = {}, extra = [], merged = false } = {}) {
  const dom = new JSDOM('<!doctype html><body class="sui-theme-player"><div id="sx-root"></div></body>', { url: 'https://app.test/console/index.html' + hash, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  w.eval(read('scripts/console-fixtures/_base.js'));
  if (merged) w.eval(read('scripts/console-fixtures/_merge.js'));
  for (const f of fixtures) { if (merged) w.__FIXTURE__(f); w.eval(read('scripts/console-fixtures/' + f + '.js')); }
  if (merged) w.__FIXTURE__('');
  Object.assign(w.__FIX__, fix);
  for (const f of ['frontend/units.js', 'frontend/console/assignment-rules.js', 'frontend/console/services.js', 'frontend/console/kit.js', 'frontend/console/awards.js', 'frontend/console/menu.js', 'frontend/console/shell.js', 'frontend/console/invites.js', 'frontend/console/energy-grid.js', 'frontend/console/energy-power.js', 'frontend/console/access.js', ...rooms.map(r => 'frontend/console/room-' + r + '.js'), ...extra]) w.eval(read(f));
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  await settle(w, 60);
  return w;
}
export const text = w => w.document.getElementById('workspace').textContent.replace(/\s+/g, ' ').trim();
export const calls = (w, command) => w.__CALLS__.filter(c => c.command === command);
export async function go(w, hash) { w.location.hash = hash; await settle(w, 80); }

let failed = 0;
export function check(name, ok, detail = '') { if (ok) console.log('ok   ' + name); else { failed++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); } }
export function done() { if (failed) { console.log(failed + ' failed'); process.exit(1); } console.log('all passed'); process.exit(0); }
