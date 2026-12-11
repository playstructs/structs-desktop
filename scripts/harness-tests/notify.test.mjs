// Notifications: the B14:3 routing table (DESIGN §8c "Notifications"; CODEMAP
// §1.14, D12; P6-S). One table, rows × OS · Alert · Needs you · Feed · HUD ·
// Sound, read by every surface:
//   · Rust's table (src-tauri/src/notifications.rs ROUTES) is the fixture's table
//     (parsed here, row by row), so the UI is tested against the real rules;
//   · every cue a row may bind is a sound-catalogue.js mount;
//   · System / Notifications draws and writes it (mcp_notify_route_set);
//   · the command strip's Alert chips, the HUD strip over the game, the feed
//     stream (quiet lines) and the game window's cue follow it.
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/notify.test.mjs
import { JSDOM } from 'jsdom';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const harness = resolve(repo, 'frontend', '_harness_command.html');
if (!existsSync(harness)) { console.error('missing frontend/_harness_command.html — run: bash scripts/make_harness.sh'); process.exit(2); }

let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ok ' : 'FAIL ') + name + (ok || detail == null ? '' : ' — ' + detail));
  if (!ok) failures++;
}
async function until(fn, ms = 15000) {
  const t0 = Date.now();
  for (;;) { let v = null; try { v = fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t0 > ms) return null; await new Promise((r) => setTimeout(r, 25)); }
}
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const fold = (s) => String(s || '').replace(/[\s ]+/g, ' ').trim();
const words = (n) => fold(n && n.textContent);

// ══════════════════════════════════════════════════════════════════════════
console.log('— Rust\'s table is the table');
const rs = readFileSync(resolve(repo, 'src-tauri', 'src', 'notifications.rs'), 'utf8');
const consts = {};
for (const m of rs.matchAll(/const (\w+): &\[&str\] = &\[([^\]]*)\];/g)) consts[m[1]] = [...m[2].matchAll(/"([a-z]+)"/g)].map((x) => x[1]);
const list = (v) => (consts[v.trim()] ? consts[v.trim()] : [...v.matchAll(/"([a-z]+)"/g)].map((x) => x[1]));
const RUST = [...rs.matchAll(/RouteRow \{ key: "([a-z_]+)", label: "([^"]+)", group: "([^"]+)", opens: "([^"]+)",\s*allowed: ([^,]+?|&\[[^\]]*\]), defaults: (&\[[^\]]*\]|\w+), locked: (&\[[^\]]*\]), cue: (None|Some\("([^"]+)"\)) \}/g)]
  .map((m) => [m[1], m[2], m[3], m[4], list(m[5]), list(m[6]), list(m[7]), m[9] || null]);
check('Rust lists 16 rows in four groups', RUST.length === 16 && new Set(RUST.map((r) => r[2])).size === 4, RUST.length);
const RCUES = [...rs.slice(rs.indexOf('pub const CUES')).split('];')[0].matchAll(/\("([a-z_.]+)", "([^"]+)"\)/g)].map((m) => [m[1], m[2]]);

let dom = await JSDOM.fromFile(harness, { url: pathToFileURL(harness).href + '?fixture=system#/system/notifications', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
  beforeParse(w) {
    const mem = new Map();
    Object.defineProperty(w, 'localStorage', { configurable: true, value: { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) } });
    w.focus = () => {};
    const desc = Object.getOwnPropertyDescriptor(w.HTMLIFrameElement.prototype, 'src');
    Object.defineProperty(w.HTMLIFrameElement.prototype, 'src', { configurable: true, get: desc.get, set(v) { desc.set.call(this, v); const fw = this.contentWindow; if (fw) { const m2 = new Map(); Object.defineProperty(fw, 'localStorage', { configurable: true, value: { getItem: (k) => (m2.has(k) ? m2.get(k) : null), setItem: (k, x) => m2.set(k, String(x)), removeItem: (k) => m2.delete(k) } }); fw.focus = () => {}; } } });
  } });
let w = dom.window, d = w.document;
await until(() => w.__HARNESS_SYSTEM__);
const FX = w.__HARNESS_SYSTEM__;
check('the fixture mirrors every Rust row (key, label, group, opens, allowed, defaults, locked, cue)',
  JSON.stringify(FX.ROWS) === JSON.stringify(RUST), FX.ROWS.filter((r, i) => JSON.stringify(r) !== JSON.stringify(RUST[i])).map((r) => r[0]).join(','));
check('…and every cue', JSON.stringify(FX.CUES) === JSON.stringify(RCUES));

// Every cue is a catalogue mount.
const cat = readFileSync(resolve(repo, 'frontend', 'sound-catalogue.js'), 'utf8');
const box = { window: {} };
vm.runInNewContext(cat, box);
const C = box.window.StructsSoundCatalogue;
check('every cue a row may bind is a sound-catalogue mount', RCUES.every(([id]) => C.has(id)), RCUES.filter(([id]) => !C.has(id)).map((x) => x[0]).join(','));
check('the table\'s own cues are Alarm · Chime · Hit · Low', ['alert.alarm', 'alert.chime', 'alert.hit', 'alert.low'].map((id) => C.byId[id] && C.byId[id].label).join(' · ') === 'Alarm · Chime · Hit · Low');

// ══════════════════════════════════════════════════════════════════════════
console.log('— System / Notifications (B14:3)');
const host = () => d.getElementById('cmd-native-system');
await until(() => host() && host().querySelector('table[role="grid"] tr[data-row]'));
const t = host().querySelector('table[role="grid"]');
check('one grid named Notifications', t.getAttribute('aria-label') === 'Notifications');
// r24 5Y: the routing table is Notifications' Ticket, beside Settings' rows.
const head = () => [...host().querySelector('[data-card="notifications"] .pnl-h').children].map(words).filter(Boolean).join(' ');
check('header: Notifications · yours · saved · Sounds ›', /^Notifications yours · saved Sounds ›$/.test(head()), head());
const cols = [...t.querySelectorAll('thead th')].map(words);
check('columns Channel · OS · Alert · Needs you · Feed · HUD · Sound · Click opens · (Mute)', cols.join('|') === 'Channel|OS|Alert|Needs you|Feed|HUD|Sound|Click opens|Mute', cols.join('|'));
const groups = [...t.querySelectorAll('tr.grp th')].map(words);
check('four groups', groups.join(' · ') === 'Raids · Power and guild · Orders and seats · Comms and system', groups.join(' · '));
check('each group is a rowgroup labelled by its row', [...t.querySelectorAll('tbody')].every((tb) => d.getElementById(tb.getAttribute('aria-labelledby'))));
const rows = [...t.querySelectorAll('tr[data-row]')];
check('16 rows, named by their headers', rows.length === 16 && rows.every((r) => r.querySelector('th[scope="row"].rh')));
check('Agent acted and Order acted are two rows', rows.some((r) => words(r.querySelector('th')) === 'Agent acted') && rows.some((r) => words(r.querySelector('th')) === 'Order acted'));
check('`Mention or Direct`, never DM', rows.some((r) => words(r.querySelector('th')) === 'Mention or Direct') && !/\bDM\b/.test(words(t)));
const grid = () => host().querySelector('table[role="grid"]');
const cell = (row, dest) => grid().querySelector('tr[data-row="' + row + '"] [data-dest="' + dest + '"]');
check('Raid on us never reaches the HUD (too common for a chip over the game)', cell('raid_on_us', 'hud').getAttribute('aria-checked') !== 'true' && cell('raid_on_us', 'hud').getAttribute('aria-disabled') === 'true' && cell('raid_on_us', 'hud').getAttribute('aria-label') === 'Raid on us, HUD, not offered');
check('a surface a row never reaches is a disabled box', cell('raid_end_ours', 'hud').getAttribute('aria-disabled') === 'true' && cell('raid_end_ours', 'hud').getAttribute('aria-label') === 'Raid end · ours, HUD, not offered');
check('every cell is a kit checkbox named ‹row›, ‹surface›', [...t.querySelectorAll('.ck')].every((b) => b.getAttribute('role') === 'checkbox' && /, (OS|Alert|Needs you|Feed|HUD)/.test(b.getAttribute('aria-label'))));
check('one tab stop in the grid', [...t.querySelectorAll('.ck')].filter((b) => b.tabIndex === 0).length === 1 && cell('raid_on_us', 'os').tabIndex === 0);
check('Sound and Click opens', /Alarm/.test(words(t.querySelector('tr[data-row="raid_on_us"] .pick'))) && /Map · Planet/.test(words(t.querySelector('tr[data-row="raid_on_us"]'))));
check('Needs you is on only for §3a\'s sources', rows.filter((r) => { const c = r.querySelector('[data-dest="needs"]'); return c && c.getAttribute('aria-checked') === 'true'; }).map((r) => r.getAttribute('data-row')).join(',') === 'raid_on_us,raid_at_risk,struct_unguarded,power_used,member_offline,join_request');

// A click writes one cell.
cell('join_request', 'needs').click();
await until(() => FX.sets.length === 1 && cell('join_request', 'needs') && cell('join_request', 'needs').getAttribute('aria-checked') === 'false');
check('a box writes {row, dest, on}', JSON.stringify(FX.sets[0]) === JSON.stringify({ row: 'join_request', dest: 'needs', on: false }), JSON.stringify(FX.sets[0]));
check('the header says saved', /yours · saved/.test(head()), head());
check('focus stays on the cell it toggled', d.activeElement === cell('join_request', 'needs'));
// Keys: arrows move, Space toggles.
const k = (el, key) => el.dispatchEvent(new w.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
k(cell('join_request', 'needs'), 'ArrowRight');
check('→ moves to Feed', d.activeElement === cell('join_request', 'feed') && cell('join_request', 'feed').tabIndex === 0);
k(cell('join_request', 'feed'), 'ArrowDown');
check('↓ moves a row down', d.activeElement === cell('order_blocked', 'feed'));
k(cell('order_blocked', 'feed'), ' ');
await until(() => FX.sets.length === 2);
check('Space toggles', JSON.stringify(FX.sets[1]) === JSON.stringify({ row: 'order_blocked', dest: 'feed', on: false }));
// A disabled box writes nothing.
await until(() => cell('raid_on_us', 'hud'));
cell('raid_on_us', 'hud').click();
await tick(50);
check('a disabled box writes nothing', FX.sets.length === 2);
// Sound: a cue from the catalogue, or none.
t.ownerDocument.querySelector('tr[data-row="raid_end_ours"] .pick').click();
await tick();
const opts = [...host().querySelectorAll('tr[data-row="raid_end_ours"] [role="menuitemradio"]')].map(words);
check('the cue menu: none, then the catalogue cues', opts[0] === 'none' && opts.slice(1, 5).join(' · ') === 'Alarm · Chime · Hit · Low', opts.join(' · '));
[...host().querySelectorAll('tr[data-row="raid_end_ours"] [role="menuitemradio"]')].find((b) => words(b) === 'Chime').click();
await until(() => FX.sets.length === 3);
check('choosing Chime writes {dest: sound, cue}', JSON.stringify(FX.sets[2]) === JSON.stringify({ row: 'raid_end_ours', dest: 'sound', cue: 'alert.chime' }));
await until(() => /Chime/.test(words(host().querySelector('tr[data-row="raid_end_ours"] .pick'))));
check('…and the row reads Chime', /Chime/.test(words(host().querySelector('tr[data-row="raid_end_ours"] .pick'))));
// Mute 1 h under ⋯; a live mute shows its Unmute · time.
host().querySelector('tr[data-row="raid_outcome"] .door.more').click();
await tick();
[...host().querySelectorAll('[role="menuitem"]')].find((b) => words(b) === 'Mute 1 h').click();
await until(() => host().querySelector('tr[data-row="raid_outcome"] .lb'));
check('Mute 1 h → `Unmute · 08:13`', words(host().querySelector('tr[data-row="raid_outcome"] .lb')) === 'Unmute · 08:13', words(host().querySelector('tr[data-row="raid_outcome"] .lb')));
host().querySelector('tr[data-row="raid_outcome"] .lb').click();
await until(() => !host().querySelector('tr[data-row="raid_outcome"] .lb'));
check('Unmute ends it now', JSON.stringify(FX.sets[4]) === JSON.stringify({ row: 'raid_outcome', dest: 'mute', minutes: 0 }));

// ══════════════════════════════════════════════════════════════════════════
console.log('— the command strip\'s Alert column');
const chipWords = () => [...d.querySelectorAll('#cmd-chips a')].map(words);
await until(() => chipWords().some((x) => /Power used 92%/.test(x)));
check('Power used 92% draws while its Alert is on', chipWords().some((x) => x === 'Power used 92%'), chipWords().join(' | '));
w.__HARNESS_FIXTURES__.mcp_notify_route_set({ row: 'power_used', dest: 'alert', on: false });
await until(() => !chipWords().some((x) => /Power used/.test(x)));
check('Alert off: the chip is gone', !chipWords().some((x) => /Power used/.test(x)));
w.__HARNESS_EMIT__('notify-route', { row: 'join_request', label: 'Join request', words: 'Saltglass asks to join', alert: true, hud: false, cue: 'alert.chime' });
await until(() => chipWords().some((x) => x === 'Saltglass asks to join'));
check('a row that fires with Alert on leads with its chip', chipWords()[0] === 'Saltglass asks to join', chipWords().join(' | '));
d.querySelector('#cmd-chips a').click();
await until(() => /#\/guild\/requests/.test(w.location.hash));
check('its chip opens the row\'s door (Guild / Requests) and goes', /#\/guild\/requests/.test(w.location.hash) && !chipWords().some((x) => x === 'Saltglass asks to join'));
w.__HARNESS_EMIT__('notify-route', { row: 'agent_acted', words: 'x', alert: false, hud: false, cue: null });
await tick();
check('a firing without Alert draws no chip', !chipWords().some((x) => x === 'x'));

// A Matrix alert keeps the reading session even after a different room fires.
const route='comms/0-1%231-9/!ops%3Ag/event/%24raid%2F8';
const mention=(words,target)=>w.__HARNESS_EMIT__('notify-route',{row:'mention_direct',words,target,alert:true});
const chip=text=>[...d.querySelectorAll('#cmd-chips a')].find(a=>words(a)===text);
mention('Direct · Scout',route);
mention('Mention · Defence','comms/0-1/!defence%3Ag/event/%24point');
await until(()=>chip('Direct · Scout')&&chip('Mention · Defence'));
w.__HARNESS_FIXTURES__.open_console_workspace=()=>Promise.reject(new Error('window unavailable'));
chip('Direct · Scout').click();
await until(()=>chip('Retry opening Direct · Scout'));
w.__HARNESS_FIXTURES__.open_console_workspace=()=>true;
chip('Retry opening Direct · Scout').click();
await until(()=>!chip('Retry opening Direct · Scout'));
check('the original DM opens in the exact receiving session after retry',
  w.__HARNESS_CALLS__.filter(c=>c.cmd==='open_console_workspace').at(-1)?.args.route===route && !!chip('Mention · Defence'));
mention('Mention · Updated','comms/0-1/!defence%3Ag/event/%24next');
await until(()=>chip('Mention · Updated'));
check('the newest event replaces its own room alert',!chip('Mention · Defence')&&!!chip('Mention · Updated'));

w.__BOARD_WEB__=true;
mention('Mention · Browser',route);
await until(()=>chip('Mention · Browser'));
const webLink=chip('Mention · Browser');
check('the browser command strip opens the message in Console',webLink.getAttribute('href')==='console/index.html#'+route&&webLink.target==='_blank');
delete w.__BOARD_WEB__;

// ══════════════════════════════════════════════════════════════════════════
console.log('— the feed stream skips quiet lines');
const F = w.StructsFeed;
F.set({ lines: [{ id: 'a', actor: 'ORDER', order: 'Harvest', words: 'refined ore', t_ms: 1 }, { id: 'b', actor: 'AGENT', words: 'set Patrol', t_ms: 2, quiet: true }] });
check('a quiet line (its row\'s Feed off) stays out of the stream', F.lines().map((l) => l.id).join(',') === 'a');
F.push({ id: 'a', actor: 'ORDER', order: 'Harvest', words: 'refined ore', t_ms: 1, quiet: true });
check('a line turned quiet leaves the stream', F.lines().length === 0);
w.close();

// ══════════════════════════════════════════════════════════════════════════
console.log('— the HUD strip and the cue over the game');
const src = readFileSync(resolve(repo, 'frontend', 'structs-config.js'), 'utf8');
const hud = src.slice(src.indexOf('// ── P4-P · HUD strip over the game'), src.indexOf('// ── end P4-P HUD strip ──'));
const cue = src.slice(src.indexOf('// ── P6-S · a notification row\'s cue'), src.indexOf('// ── end P6-S ──'));
check('the cue block exists after the HUD strip', cue.length > 100 && src.indexOf('// ── P6-S · a notification row\'s cue') > src.indexOf('// ── end P4-P HUD strip ──'));
async function game(routes) {
  const g = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: pathToFileURL(resolve(repo, 'frontend', 'index.html')).href, runScripts: 'outside-only', pretendToBeVisual: true });
  const gw = g.window;
  const store = new Map([['structs.command_layer', '1']]);
  Object.defineProperty(gw, 'localStorage', { configurable: true, value: { getItem: (x) => (store.has(x) ? store.get(x) : null), setItem: (x, v) => store.set(x, String(v)), removeItem: (x) => store.delete(x) } });
  const listeners = {};
  gw.StructsEvents = { listen: (n, cb) => { (listeners[n] = listeners[n] || []).push(cb); return Promise.resolve(() => {}); } };
  gw.__TAURI__ = { core: { invoke: (cmd) => Promise.resolve(JSON.parse(JSON.stringify({
    terminal_replication: { replicants: 412 },
    mcp_orders_status: { orders: [{ id: 'replicate', state: 'blocked', blocked_by: 'power' }] },
    terminal_energy: { supply_mw: 18.4e6, draw_mw: 16.9e6 },
    mcp_needs_you: { count: 4 }, mcp_raids: { raids: [] }, crew_work_config: { config: { enabled: true } },
    mcp_notify_routes: routes, mcp_status: {verdict:'healthy'},
  }[cmd] || { ok: true }))) } };
  gw.cues = [];
  gw.StructsSound = { cue: (ids, ctx) => { gw.cues.push([ids, ctx]); } };
  gw.focus = () => {};
  gw.eval('(function(){\n' + hud + '\n' + cue + '\n})();');
  return { gw, listeners };
}
const strip = (gw) => gw.document.getElementById('structs-hud-strip');
// A chip (not the ⌘K keycap): its state, then its name (the game's tooltip) and what it shows.
const hudChips = (gw) => [...strip(gw).querySelectorAll('a.sui-resource:not([data-chip="palette"])')].map((x) => (x.getAttribute('data-state') || '') + ':' + x.getAttribute('data-sui-tooltip') + ' ' + [...x.children].map(words).filter(Boolean).join(' ')).map(s=>s.trimEnd());
let g = await game({ rows: [] });
await until(() => strip(g.gw) && strip(g.gw).querySelectorAll('a').length === 4);
check('HUD on (default): Power used 92% and Replicants blocked draw amber', hudChips(g.gw).join(' | ') === 'warn:Replicants 412 · blocked by power | warn:Power used 92% | :Cluster · shared work enabled', hudChips(g.gw).join(' | '));
g.listeners['notify-route'][0]({ payload: { row: 'raid_on_us', cue: 'alert.alarm' } });
check('a firing plays its cue once, in the game window', g.gw.cues.length === 1 && g.gw.cues[0][0][0] === 'alert.alarm');
g.listeners['notify-route'][0]({ payload: { row: 'agent_acted', cue: null } });
check('a row bound to none plays nothing', g.gw.cues.length === 1);
g = await game({ rows: [{ row: 'power_used', dests: { hud: { on: false, allowed: true } } }, { row: 'order_blocked', dests: { hud: { on: false, allowed: true } } }] });
await until(() => strip(g.gw) && strip(g.gw).querySelectorAll('a').length === 4 && !/warn/.test(hudChips(g.gw).join()));
check('HUD off: the chips keep their figure, without the state', hudChips(g.gw).join(' | ') === ':Replicants 412 | :Power used 92% | :Cluster · shared work enabled', hudChips(g.gw).join(' | '));

console.log(failures ? `\n${failures} FAILED` : '\nall ok');
process.exit(failures ? 1 : 0);
