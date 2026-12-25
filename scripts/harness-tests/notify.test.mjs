// Notifications: the routing table (rows × OS · Alert · Needs you · Feed · HUD ·
// Sound), read by every surface:
//   · Rust's table (src-tauri/src/notifications.rs ROUTES) is the table: its rows,
//     groups and cues are parsed here, and the Console's sample table
//     (scripts/console-fixtures/system.js) names only rows Rust has;
//   · every cue a row may bind is a sound-catalogue.js mount;
//   · the game window plays a row's cue when it fires.
// The table's screen is the Console's System ▸ Settings ▸ Routes (sx-system.test.mjs).
//
//   node scripts/harness-tests/notify.test.mjs
import { JSDOM } from 'jsdom';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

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
check('Rust lists 19 rows in four groups', RUST.length === 19 && new Set(RUST.map((r) => r[2])).size === 4, RUST.length);
const RCUES = [...rs.slice(rs.indexOf('pub const CUES')).split('];')[0].matchAll(/\("([a-z_.]+)", "([^"]+)"\)/g)].map((m) => [m[1], m[2]]);

const sample = readFileSync(resolve(repo, 'scripts', 'console-fixtures', 'system.js'), 'utf8');
const block = sample.slice(sample.indexOf('routes: { rows: ['), sample.indexOf('].map(', sample.indexOf('routes: { rows: [')));
const sampleRows = [...block.matchAll(/\["([a-z_]+)", "([^"]+)", "([^"]+)"/g)].map((m) => [m[1], m[2], m[3]]);
const off = sampleRows.filter(([k, label, group]) => !RUST.some((r) => r[0] === k && r[1] === label && r[2] === group)).map((r) => r.join('/'));
check('the Console\'s sample table names only rows Rust has, by key, label and group', sampleRows.length > 0 && off.length === 0, off.join(', '));

// Every cue is a catalogue mount.
const cat = readFileSync(resolve(repo, 'frontend', 'sound-catalogue.js'), 'utf8');
const box = { window: {} };
vm.runInNewContext(cat, box);
const C = box.window.StructsSoundCatalogue;
check('every cue a row may bind is a sound-catalogue mount', RCUES.every(([id]) => C.has(id)), RCUES.filter(([id]) => !C.has(id)).map((x) => x[0]).join(','));
check('the table\'s own cues are Alarm · Chime · Hit · Low', ['alert.alarm', 'alert.chime', 'alert.hit', 'alert.low'].map((id) => C.byId[id] && C.byId[id].label).join(' · ') === 'Alarm · Chime · Hit · Low');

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
g.listeners['notify-route'][0]({ payload: { row: 'raid_on_us', cue: 'alert.alarm' } });
check('a firing plays its cue once, in the game window', g.gw.cues.length === 1 && g.gw.cues[0][0][0] === 'alert.alarm');
g.listeners['notify-route'][0]({ payload: { row: 'agent_acted', cue: null } });
check('a row bound to none plays nothing', g.gw.cues.length === 1);
// The strip over the game is built by the player now (off by default) and colours a reading from the
// player's own thresholds, not from the notification routes: see hud.test.mjs.

console.log(failures ? `\n${failures} FAILED` : '\nall ok');
process.exit(failures ? 1 : 0);
