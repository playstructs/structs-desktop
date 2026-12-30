// Boots the Console (kit + shell + the named rooms) in jsdom on sample data.
//   const w = await boot({ hash: '#armada/roster', rooms: ['armada'], fixtures: ['armada'], fix: { extra_command: {...} } });
//   text(w) → the visible text of the room; calls(w, 'mcp_roster') → recorded invokes.
// Run from the repo root: node scripts/harness-tests/sx-armada.test.mjs
import { JSDOM } from './node_modules/jsdom/lib/api.js';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
export const settle = (w, ms = 30) => new Promise(r => w.setTimeout(r, ms));

// The Messages window's page: its own scripts, in its own order (messages.html), on #tel. The Console loads only the chat's
// connection, its message box and its acts, which is what the room 'messages' means here.
const CHAT = ['comms', 'composer', 'comms-acts'].map(f => 'frontend/console/' + f + '.js');
const PAGE = read('frontend/console/messages.html');
export const WINDOW_SCRIPTS = [...PAGE.matchAll(/<script src="([^"]+)"/g)].map(m => (m[1].startsWith('../') ? 'frontend/' + m[1].slice(3) : 'frontend/console/' + m[1]));
export async function bootWindow({ hash = '#comms', search = '', fixtures = ['messages'], fix = {}, extra = [], before = null, ms = 160 } = {}) {
  const dom = new JSDOM('<!doctype html><body class="sui-theme-player" data-window="messages"><div id="tel" class="tel"></div><div id="sx-root"></div></body>', { url: 'https://app.test/console/messages.html' + search + hash, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  w.eval(read('scripts/console-fixtures/_base.js'));
  for (const f of fixtures) w.eval(read('scripts/console-fixtures/' + f + '.js'));
  Object.assign(w.__FIX__, fix);
  if (before) before(w);
  for (const f of WINDOW_SCRIPTS.concat(extra.filter(x => !WINDOW_SCRIPTS.includes(x)))) w.eval(read(f));
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  await settle(w, ms);
  return w;
}

// The Console's own frame (rooms/frame.js) comes with the room 'command', in the order index.html has them; without it the
// shell keeps its plain frame, as the Messages, map and menu windows do.
const at = f => 'frontend/console/rooms/' + f + '.js', FRAME = ['frontend/sref.js', 'frontend/battle-art.js'].concat(['live', 'paint', 'frame'].map(at));
// 'war' brings the frame, Command, Since You Left, War and the two-panel player and planet pages.
const WAR = ['field', 'odds', 'command', 'away', 'war', 'page'].map(at), ARMADA = ['armada', 'orders', 'behaviours', 'kept'].map(at), WORK = ['cluster', 'work'].map(at),
  ENERGY = ['energy', 'capacity', 'stations', 'spare', 'market', 'energy-pages'].map(at),
  // Guild and You stand on Energy's parts (its figures, its page frame), so 'guild' and 'assets' bring those when 'energy' is not asked for.
  GUILD = ['guild-acts', 'guild-kept', 'guild', 'guild-page', 'members', 'rights', 'bank', 'run', 'depot'].map(at), YOU = ['you-acts', 'you'].map(at),
  // System stands on Energy's and Guild's parts too.
  SYSTEM = ['system-acts', 'system', 'signed', 'devices', 'settings', 'signals'].map(at),
  // Metrics too, and it is the only room that brings its own three files.
  METRICS = ['metrics', 'metrics-fix', 'metrics-play'].map(at),
  framed = rooms => !rooms.includes('stand') && ['command', 'war', 'armada', 'work', 'energy', 'guild', 'assets', 'system', 'metrics'].some(r => rooms.includes(r));
// merged: true loads every fixture file the way the merged browser page does (_merge.js: the room on screen answers).
const need = rooms => { if (rooms.includes('stand') || !['guild', 'assets', 'system', 'metrics'].some(r => rooms.includes(r))) return rooms; const first = rooms.filter(r => !['guild', 'assets', 'system', 'metrics'].includes(r)); return [...first, ...(first.includes('energy') ? [] : ['energy']), ...rooms.filter(r => r === 'guild'), ...rooms.filter(r => r === 'assets'), ...rooms.filter(r => r === 'system'), ...rooms.filter(r => r === 'metrics')]; };
export async function boot({ hash = '#armada', rooms = [], fixtures = [], fix = {}, extra = [], merged = false, pre = '' } = {}) {
  const dom = new JSDOM('<!doctype html><body class="sui-theme-player"><div id="sx-root"></div></body>', { url: 'https://app.test/console/index.html' + hash, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  w.eval(read('scripts/console-fixtures/_base.js'));
  if (pre) w.eval(pre);
  if (merged) w.eval(read('scripts/console-fixtures/_merge.js'));
  for (const f of fixtures) { if (merged) w.__FIXTURE__(f); w.eval(read('scripts/console-fixtures/' + f + '.js')); }
  if (merged) w.__FIXTURE__('');
  Object.assign(w.__FIX__, fix);
  for (const f of ['frontend/units.js', 'frontend/chat-text.js', 'frontend/console/assignment-rules.js', 'frontend/console/services.js', 'frontend/console/kit.js', 'frontend/console/awards.js', 'frontend/console/menu.js', ...(framed(rooms) ? FRAME : []), 'frontend/console/shell.js', 'frontend/console/invites.js', at('energy-acts'), ...(framed(rooms) ? [at('parts')] : []), ...need(rooms).flatMap(r => (r === 'guild' ? (rooms.includes('stand') ? [] : GUILD) : r === 'assets' ? (rooms.includes('stand') ? [] : [...(rooms.includes('guild') ? [] : [at('guild-acts'), at('guild')]), ...YOU]) : r === 'system' ? (rooms.includes('stand') ? [] : [...(rooms.includes('guild') || rooms.includes('assets') ? [] : [at('guild-acts'), at('guild')]), ...SYSTEM]) : r === 'metrics' ? [...(['guild', 'assets', 'system'].some(x => rooms.includes(x)) ? [] : [at('guild-acts'), at('guild')]), ...METRICS] : r === 'messages' ? CHAT : r === 'stand' ? ['scripts/harness-tests/_stand.js'] : r === 'armada' ? ARMADA : r === 'work' ? WORK : r === 'energy' ? (rooms.includes('stand') ? [] : rooms.includes('war') ? ENERGY : [at('page'), ...ENERGY]) : r === 'war' ? WAR : r === 'command' ? (rooms.includes('war') ? [] : [at('command')]) : ['frontend/console/room-' + r + '.js'])), ...extra]) w.eval(read(f));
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
