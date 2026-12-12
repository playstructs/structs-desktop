// The strip over the game (frontend/structs-config.js, the `P4-P · HUD strip`
// block; design: .claude/canvas-desktop-sui/b_more.py Hud-Game, More-Glances,
// Hud-Settings) and ⌘K's pinned `Stand down ↵` (board-terminal.js).
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/hud.test.mjs
//
// structs-config.js is wired into the game's own page, so the strip's block is
// lifted out of it by its markers and run in a bare page with a stub
// __TAURI__. The glances are pinned in appliance.test.mjs.
import { JSDOM } from 'jsdom';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { readFileSync, existsSync, readdirSync } from 'node:fs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ok ' : 'FAIL ') + name + (ok || detail == null ? '' : ' — ' + detail));
  if (!ok) failures++;
}
async function until(fn, ms = 8000) {
  const t0 = Date.now();
  for (;;) { let v = null; try { v = fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t0 > ms) return null; await new Promise((r) => setTimeout(r, 25)); }
}
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const words = (n) => String((n && n.textContent) || '').replace(/[\s ]+/g, ' ').trim();

const src = readFileSync(resolve(repo, 'frontend', 'structs-config.js'), 'utf8');
const a = src.indexOf('// ── P4-P · HUD strip over the game');
const b = src.indexOf('// ── end P4-P HUD strip ──');
check('the strip\'s block exists between its markers', a > 0 && b > a);
const block = src.slice(a, b);
const code = block.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.replace(/\/\/.*$/, '')).join('\n');
check('no var(--x, #fallback), no hardcoded colour in the block', !/var\(--[a-z0-9-]+,/.test(block) && !/#[0-9a-fA-F]{3,8}\b/.test(block.replace(/'#'|"#"/g, '')));
check('it builds no markup from strings', !/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(code));
check('the old fixed chips, the appliance windows and the replicants panel are gone',
  !/mcp_appliance_window|structs-replicants-hud|__STRUCTS_HUD__|Replicants on the game HUD/.test(src) && !/open_terminal_card_new/.test(code));
check('the game window signs and sets nothing from the strip (Rust refuses its writes)',
  !/crew_work_set|mcp_queue_replication|mcp_config_set|mcp_orders_hold|mcp_energy_rent/.test(code));

/* What the app answers. Real shapes: auto_replicate.rs view() + terminal_replication,
 * energy_card.rs terminal_energy, needs_you.rs scoped_reply, order_book.rs
 * mcp_orders_status, matrix_unread, status.rs Status, board_pages.rs mcp_inventory. */
const WORLD = () => ({
  terminal_replication: { replicants: 3038, queue: 2, incubating: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], next_round_ms: 42000, enabled: true,
    config: { enabled: true, ceiling: 3200 }, rates: { ore_g_h: 412.4, alpha_ualpha_h: 37500000 }, hashing: { cpu_1m: 0.93, pending: 545, saturated: false } },
  terminal_energy: { supply_mw: 166000, draw_mw: 141000, headroom_mw: 25000, rentals: [{ id: '11-4', blocks_remaining: 9000 }, { id: '11-9', blocks_remaining: 410 }], block_secs: 6 },
  mcp_needs_you: { count: 3, rows: [{ key: 'raid-on-us:2-8812', kind: 'raid_on_us' }, { key: 'rally:x', kind: 'rally' }, { key: 'dark:4-7', kind: 'dark' }] },
  mcp_orders_status: { orders: [], counts: { running: 8, holding: 3, blocked: 1 } },
  matrix_unread: { count: 3, mention: false },
  mcp_status: { verdict: 'ok', word: 'OK', words: '', parts: [{ key: 'work', state: 'ok', words: ['GPU', '412 MH/s'] }, { key: 'cluster', state: 'ok', words: ['in sync', '14 pherals'] }] },
  mcp_inventory: { assets: [{ denom: 'ualpha', amount: 5 }, { denom: 'uguild.0-7', amount: 310000000, exponent: 6, guild_id: '0-7', guild_tag: 'TIDE' },
    { denom: 'uguild.0-1', amount: 4200000000, exponent: 6, guild_id: '0-1', guild_tag: 'HYDRO' }] },
  crew_work_config: { config: { enabled: true }, tally: { helped: [{ player_id: '1-5', proofs: 92 }] } },
});
const GAME = () => ({ currentBlockHeight: 2612440, keyPlayers: { player: { id: '1-194', lastActionBlockHeight: 2612400, player: { guild_id: '0-1', spendable_alpha_p: '2418900000', ore: '12' } } } });
const KEY = 'structs.hud.strip';

async function boot(saved, opts = {}) {
  const dom = new JSDOM('<!doctype html><html><head></head><body><div id="hud-container"></div></body></html>', {
    url: pathToFileURL(resolve(repo, 'frontend', 'index.html')).href, runScripts: 'outside-only', pretendToBeVisual: true,
  });
  const w = dom.window;
  const store = new Map();
  if (saved !== undefined) store.set(KEY, typeof saved === 'string' ? saved : JSON.stringify(saved));
  Object.defineProperty(w, 'localStorage', { configurable: true, value: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) } });
  const calls = [];
  const state = { keys: [], world: WORLD(), fail: {}, timers: [], hidden: false };
  Object.assign(state.world, opts.world || {});
  w.__TAURI__ = { core: { invoke: (cmd, args) => {
    calls.push({ cmd, args });
    if (state.fail[cmd]) return Promise.reject(Error(String(state.fail[cmd])));
    if (cmd in state.world) return Promise.resolve(JSON.parse(JSON.stringify(state.world[cmd])));
    return Promise.resolve({ ok: true });
  } } };
  if (opts.game !== null) w.gameState = opts.game || GAME();
  w.focus = () => {};
  Object.defineProperty(w.document, 'hidden', { configurable: true, get: () => state.hidden });
  const realInterval = w.setInterval.bind(w);
  w.setInterval = (fn, ms) => { state.timers.push({ fn, ms }); return realInterval(() => {}, 1e9); };
  w.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'k') state.keys.push('⌘K'); });
  w.eval('(function(){\n' + block + '\n})();');
  const d = w.document;
  const save = (v) => { store.set(KEY, JSON.stringify(v)); w.dispatchEvent(Object.assign(new w.Event('storage'), { key: KEY })); };
  return { dom, w, d, calls, state, store, save, asked: (cmd) => calls.filter((c) => c.cmd === cmd).length };
}
const strip = (d) => d.getElementById('structs-hud-strip');
const chips = (d) => [...strip(d).querySelectorAll('a.sui-resource')].map((x) => x.getAttribute('data-chip'));
const chip = (d, id) => strip(d).querySelector('[data-chip="' + id + '"]');
const value = (d, id) => chip(d, id) && chip(d, id).querySelector('[data-hud-value]');
const keycap = (d) => chip(d, 'palette');
const ALL = ['replicants', 'power_used', 'alpha', 'messages', 'ore_hour', 'alpha_hour', 'cpu', 'hash_rate', 'proofs', 'headroom', 'rental_ends',
  'orders_blocked', 'guild_raids', 'needs_you', 'charge', 'ore', 'block', 'guild_token'];
const on = (ids, more) => Object.assign({ on: true, top: true, names: false, items: ids.map((i) => (typeof i === 'string' ? { id: i } : i)) }, more || {});

// ── Off by default: nothing but the keycap ──
console.log('— off by default');
{
  const t = await boot(undefined);
  await until(() => strip(t.d) && t.asked('mcp_needs_you') && keycap(t.d).querySelector('.sui-badge'));
  const n = strip(t.d);
  check('with nothing saved the strip is off: only the ⌘K keycap is drawn', chips(t.d).join() === 'palette' && n.getAttribute('data-strip') === 'off' && !n.querySelector('[data-hud-glance]'), chips(t.d).join());
  check('…named `Menu, 3 need you`, its count a SUI badge', keycap(t.d).getAttribute('aria-label') === 'Menu, 3 need you' && words(keycap(t.d).querySelector('.sui-badge.sui-mod-solid')) === '3' && /⌘K/.test(words(keycap(t.d))));
  check('…and it asks the app only for that count and the verdict', [...new Set(t.calls.map((c) => c.cmd))].sort().join() === 'mcp_needs_you,mcp_status', [...new Set(t.calls.map((c) => c.cmd))].join());
  keycap(t.d).click();
  check('the keycap opens ⌘K empty (the keystroke the palette block answers)', t.state.keys.length === 1);
  t.state.world.mcp_needs_you = { count: 0, rows: [] };
  await t.w.StructsHUD.read();
  check('at Needs you 0 the keycap has no badge: `Menu, nothing needs you`', !keycap(t.d).querySelector('.sui-badge') && keycap(t.d).getAttribute('aria-label') === 'Menu, nothing needs you');
  check('keycapLabel: 1 needs you, singular', t.w.StructsHUD.keycapLabel(1) === 'Menu, 1 needs you');

  for (const [name, saved] of [['on:false with items', { on: false, items: [{ id: 'replicants' }] }], ['on:true with no items', { on: true, items: [] }],
    ['unreadable settings', '{not json'], ['only unknown readings', { on: true, items: [{ id: 'nope' }, { id: 'constructor' }, null, 7] }]]) {
    const x = await boot(saved);
    await until(() => strip(x.d) && x.asked('mcp_needs_you'));
    await tick();
    check(name + ': still only the keycap, and no reading is asked for', chips(x.d).join() === 'palette' && !x.asked('terminal_replication') && !x.asked('terminal_energy'), chips(x.d).join());
  }
  const s = await boot(undefined, { world: { mcp_status: { verdict: 'stopped', word: 'Stopped', words: 'signer link', parts: [] } } });
  await until(() => strip(s.d) && /stopped/.test(keycap(s.d).getAttribute('aria-label')));
  check('off, a stop still reaches the pilot on the keycap itself (nothing more is drawn)', chips(s.d).join() === 'palette'
    && keycap(s.d).getAttribute('aria-label') === 'Menu, 3 need you, System stopped, signer link' && !!keycap(s.d).querySelector('.sui-text-label.sui-text-warning'), keycap(s.d).getAttribute('aria-label'));
}

// ── On: the chosen readings, in the chosen order ──
console.log('— on: the player\'s readings');
let t = await boot(on(['power_used', 'replicants', 'messages']));
await until(() => strip(t.d) && value(t.d, 'messages') && words(value(t.d, 'messages')) === '3' && words(value(t.d, 'replicants')) === '3,038');
let n = strip(t.d);
check('one nav `Structs.app` in the game\'s own status-bar frame (no panel edges), fixed on <body>',
  n.tagName === 'NAV' && n.getAttribute('aria-label') === 'Structs.app' && n.classList.contains('sui-status-bar-panel') && n.classList.contains('sui-theme-player')
    && !n.classList.contains('sui-panel') && n.parentNode === t.d.body && /position:fixed/.test(n.getAttribute('style')));
check('the readings in the saved order, then the keycap', chips(t.d).join() === 'power_used,replicants,messages,palette', chips(t.d).join());
check('each a `.sui-resource`: an icon and a value, its name in the game\'s tooltip and its accessible name',
  ['power_used', 'replicants', 'messages'].every((id) => chip(t.d, id).classList.contains('sui-resource') && chip(t.d, id).querySelector('i.sui-icon') && chip(t.d, id).children.length === 2)
    && chip(t.d, 'power_used').getAttribute('data-sui-tooltip') === 'Power used' && chip(t.d, 'power_used').getAttribute('aria-label') === 'Power used 85%'
    && words(chip(t.d, 'replicants')) === '3,038');
check('icons are the game\'s: SUI sprites and Structicons', !!chip(t.d, 'power_used').querySelector('i.sui-icon.sui-icon-energy') && !!chip(t.d, 'replicants').querySelector('i.sui-icon.sui-icon-md.icon-member')
  && chip(t.d, 'replicants').querySelector('i').style.color === 'var(--accent-secondary)');
check('it asks only for what those readings need', [...new Set(t.calls.map((c) => c.cmd))].sort().join() === 'matrix_unread,mcp_needs_you,mcp_status,terminal_energy,terminal_replication', [...new Set(t.calls.map((c) => c.cmd))].join());
{
  check('at the top, 2px in like the corners, at the game\'s HUD scale', /top:2px/.test(n.getAttribute('style')) && /scale\(1\)/.test(n.getAttribute('style')) && !/bottom:/.test(n.getAttribute('style')), n.getAttribute('style'));
  const hud = t.d.getElementById('hud-container');
  hud.style.transform = 'scale(2)';
  t.w.dispatchEvent(new t.w.Event('resize'));
  check('…and at the game\'s 2× it takes 2× (read from #hud-container, never restated)', /scale\(2\)/.test(n.getAttribute('style')) && /top:4px/.test(n.getAttribute('style')), n.getAttribute('style'));
  hud.style.transform = '';
  t.w.dispatchEvent(new t.w.Event('resize'));
  // Over the HUD; under the menu page, the top dialogue, banners, popups and
  // the loading screen. Read the layer from the game's own tokens.
  const tok = {};
  for (const m of readFileSync(repo + '/frontend/css/sui/sui.css', 'utf8').matchAll(/--([a-z-]+-z-index):\s*(-?\d+)/g)) tok[m[1]] = Number(m[2]);
  const z = /z-index:\s*calc\(var\(--([a-z-]+)\)\s*-\s*(\d+)\)/.exec(n.getAttribute('style'));
  const at = z && tok[z[1]] !== undefined ? tok[z[1]] - Number(z[2]) : NaN;
  check('the strip sits on a game layer token, not a magic number', !!z, n.getAttribute('style'));
  check('…over the HUD, under the menu page, a top dialogue, a banner, a popup and the loading screen',
    at > tok['hud-z-index'] && ['menu-page-z-index', 'notification-dialogue-z-index', 'banner-z-index', 'popup-z-index', 'loading-screen-z-index'].every((k) => at < tok[k]), 'z=' + at);
  // place() moves the strip past the game's own corners where it would cover
  // them, by measuring them with the game's class names. Those names are the
  // webapp's, so assert the game still writes the top ones.
  const place = block.slice(block.indexOf('function place()'), block.indexOf('function ensure()'));
  const corners = [...new Set([...place.matchAll(/\.(status-bar-panel-top-[a-z-]+)/g)].map((m) => m[1]))];
  const hudDir = repo + '/structs-webapp/src/js/view_models/components/hud';
  const hudSrc = readdirSync(hudDir).filter((f) => f.endsWith('.js')).map((f) => readFileSync(hudDir + '/' + f, 'utf8')).join('\n');
  check('place() measures the game\'s top corners by the names the game still writes', corners.length === 2 && corners.every((c) => hudSrc.includes(c)), corners.join(', '));
}

// The settings screen is another window: its write arrives as `storage`.
t.save(on(['replicants', { id: 'power_used', amberOver: 80, redOver: 98 }, 'alpha'], { names: true, top: false }));
await until(() => chips(t.d).join() === 'replicants,power_used,alpha,palette' && words(value(t.d, 'alpha')) === '2,418');
n = strip(t.d);
check('a `storage` event redraws: new order, new reading', chips(t.d).join() === 'replicants,power_used,alpha,palette', chips(t.d).join());
check('names:true adds the label beside the value', [...chip(t.d, 'power_used').children].map(words).join('|') === '|Power used|85%' && chip(t.d, 'power_used').children[1].classList.contains('sui-text-hint'));
check('top:false moves it to the bottom edge', /bottom:2px/.test(n.getAttribute('style')) && !/(^|;)top:/.test(n.getAttribute('style')) && chip(t.d, 'alpha').getAttribute('data-sui-mod-placement') === 'top', n.getAttribute('style'));
check('over amberOver the value is the warning colour', chip(t.d, 'power_used').getAttribute('data-state') === 'amber' && value(t.d, 'power_used').classList.contains('sui-text-warning') && !chip(t.d, 'replicants').hasAttribute('data-state'));
t.store.set(KEY, JSON.stringify(on([{ id: 'power_used', amberOver: 50, redOver: 84 }, { id: 'cpu', amberOver: 90, redOver: 98 }, { id: 'messages', onlyWhen: 'nonzero' }, { id: 'orders_blocked', onlyWhen: 'nonzero' }])));
t.w.dispatchEvent(new t.w.CustomEvent('structs-hud-strip'));
await until(() => value(t.d, 'cpu') && words(value(t.d, 'cpu')) === '93%' && value(t.d, 'orders_blocked'));
check('a `structs-hud-strip` event redraws too (a writer in this window)', chips(t.d).join() === 'power_used,cpu,messages,orders_blocked,palette', chips(t.d).join());
check('over redOver the value is the destructive colour (and a glyph takes it)', chip(t.d, 'power_used').getAttribute('data-state') === 'red' && value(t.d, 'power_used').classList.contains('sui-text-destructive')
  && chip(t.d, 'cpu').getAttribute('data-state') === 'amber' && chip(t.d, 'cpu').querySelector('i').style.color === 'var(--text-warning)');
check('a threshold is strictly over: 85% is not over 85', t.w.StructsHUD.view(on([{ id: 'power_used', amberOver: 85 }]))[0].tone === '' && t.w.StructsHUD.view(on([{ id: 'power_used', amberOver: 84 }]))[0].tone === 'amber');
t.state.world.matrix_unread = { count: 0, mention: false };
t.state.world.mcp_orders_status = { orders: [], counts: { running: 9, holding: 3, blocked: 0 } };
await t.w.StructsHUD.read();
check('onlyWhen:nonzero hides a reading at zero', chips(t.d).join() === 'power_used,cpu,palette', chips(t.d).join());
t.state.world.matrix_unread = { count: 2, mention: false };
await t.w.StructsHUD.read();
check('…and it comes back when it is not', chips(t.d).join() === 'power_used,cpu,messages,palette' && words(value(t.d, 'messages')) === '2', chips(t.d).join());

// ── The catalogue ──
console.log('— the catalogue');
{
  const x = await boot(on(ALL));
  await until(() => strip(x.d) && value(x.d, 'guild_token') && words(value(x.d, 'guild_token')) === '4,200' && words(value(x.d, 'hash_rate')) === '412 MH/s' && words(value(x.d, 'rental_ends')) !== '—');
  const C = x.w.StructsHudCatalogue;
  check('window.StructsHudCatalogue lists every reading the strip can draw', Array.isArray(C) && C.map((c) => c.id).sort().join() === [...ALL].sort().join(), C && C.map((c) => c.id).join());
  check('…each with its label, icon class, source and where it is read from', C.every((c) => c.label && /^sui-icon /.test(c.icon) && c.source && c.from && c.unit && c.room && 'route' in c));
  check('…and left in localStorage for the settings screen (another window)', JSON.stringify(JSON.parse(x.store.get(KEY + '.catalogue'))) === JSON.stringify(C));
  check('no GPU reading is offered: the app measures no GPU load', !C.some((c) => c.id === 'gpu'));
  const got = Object.fromEntries(ALL.map((id) => [id, words(value(x.d, id))]));
  const want = { replicants: '3,038', power_used: '85%', alpha: '2,418', messages: '3', ore_hour: '412/H', alpha_hour: '37.5/H', cpu: '93%', hash_rate: '412 MH/s', proofs: '545',
    headroom: '25 W', rental_ends: '41 MIN', orders_blocked: '1', guild_raids: '2', needs_you: '3', charge: '40', ore: '12', block: '2,612,440', guild_token: '4,200' };
  for (const id of ALL) check(id + ' reads ' + want[id], got[id] === want[id], got[id]);
  check('the guild token is the primary\'s own guild\'s, named by its tag', chip(x.d, 'guild_token').getAttribute('aria-label') === 'HYDRO 4,200', chip(x.d, 'guild_token').getAttribute('aria-label'));
  check('every reading\'s route is one Rust allows (command_windows.rs console_route)', (() => {
    const rust = readFileSync(repo + '/src-tauri/src/mcp/command_windows.rs', 'utf8');
    const allow = rust.slice(rust.indexOf('match route {', rust.indexOf('fn console_route')));
    const routes = [...new Set([...C.map((c) => c.route).filter(Boolean), ...[...block.matchAll(/'((?:armada|energy|cluster|lab|settings|comms|decks)(?:\/[a-z-]+)*)'/g)].map((m) => m[1])])];
    const bad = routes.filter((r) => !allow.includes('"' + r + '"'));
    return bad.length ? bad.join() : true;
  })() === true);

  // An absent reading is not zero.
  const e = await boot(on(ALL), { game: null, world: { terminal_replication: {}, terminal_energy: { supply_mw: 0, draw_mw: 500 }, mcp_needs_you: {}, mcp_orders_status: {}, matrix_unread: {}, mcp_status: { verdict: 'ok', parts: [] }, mcp_inventory: {} } });
  await until(() => strip(e.d) && e.asked('mcp_inventory') && e.asked('terminal_energy'));
  await tick(50);
  const dashes = ALL.filter((id) => words(value(e.d, id)) !== '—');
  check('an absent reading draws a dash, never 0 (no supply is not 0% either)', dashes.length === 0, dashes.map((id) => id + '=' + words(value(e.d, id))).join(' '));
  check('…and a dash is never coloured or hidden by a rule', e.w.StructsHUD.view(on([{ id: 'messages', onlyWhen: 'nonzero', amberOver: 0 }])).map((v) => v.text + v.tone).join() === '—');
  const idle = await boot(on(['hash_rate']), { world: { mcp_status: { verdict: 'ok', parts: [{ key: 'work', state: 'ok', words: ['idle'] }] } } });
  await until(() => strip(idle.d) && value(idle.d, 'hash_rate') && words(value(idle.d, 'hash_rate')) === 'idle');
  check('an idle engine says so', words(value(idle.d, 'hash_rate')) === 'idle');
}

{
  const x = await boot({ on: true, items: [{ id: 'blocked' }, { id: 'needs' }, { id: 'ore_held' }, { id: 'orders_blocked' }, { id: 'gpu' }] });
  await until(() => strip(x.d) && value(x.d, 'needs_you') && words(value(x.d, 'needs_you')) === '3');
  check('a reading saved under its other spelling still draws, once; one the strip cannot draw is left out', chips(x.d).join() === 'orders_blocked,needs_you,ore,palette', chips(x.d).join());
}

// ── Polling: one timer, quiet while hidden, no faster than before ──
console.log('— polling');
{
  const x = await boot(on(['replicants', 'guild_token']));
  await until(() => strip(x.d) && words(value(x.d, 'guild_token')) === '4,200');
  check('one shared timer, at the 15 s the strip has always polled at', x.state.timers.length === 1 && x.state.timers[0].ms === 15000, JSON.stringify(x.state.timers.map((q) => q.ms)));
  const poll = x.state.timers[0].fn;
  let before = x.calls.length;
  x.state.hidden = true;
  poll(); poll();
  await tick();
  check('hidden, a tick asks the app nothing', x.calls.length === before, String(x.calls.length - before));
  x.state.hidden = false;
  before = x.asked('terminal_replication');
  const bank = x.asked('mcp_inventory');
  poll(); await tick(); poll(); await tick(); poll(); await tick();
  check('shown, each tick reads each needed source once', x.asked('terminal_replication') === before + 3, String(x.asked('terminal_replication') - before));
  check('…the vault only every fourth tick (a chain read)', x.asked('mcp_inventory') - bank <= 1, String(x.asked('mcp_inventory') - bank));
  // A failed read keeps the last figure for a minute, then says it has none.
  x.state.fail.terminal_replication = 'Unavailable';
  poll(); await tick();
  check('a failed read keeps the last figure', words(value(x.d, 'replicants')) === '3,038');
  poll(); await tick(); poll(); await tick(); poll(); await tick();
  check('…four in a row and the reading is a dash, not a stale number', words(value(x.d, 'replicants')) === '—', words(value(x.d, 'replicants')));
  x.state.fail = {};
  poll(); await tick();
  check('…and it recovers on the next good read', words(value(x.d, 'replicants')) === '3,038');
  // A re-read keeps focus on the reading it was on.
  chip(x.d, 'replicants').focus();
  x.state.world.terminal_replication.replicants = 3040;
  await x.w.StructsHUD.read();
  check('a re-read redraws and keeps focus on the same reading', x.d.activeElement === chip(x.d, 'replicants') && words(value(x.d, 'replicants')) === '3,040');
  x.w.dispatchEvent(new x.w.KeyboardEvent('keydown', { key: 'F6', bubbles: true, cancelable: true }));
  check('F6 from the strip gives the keyboard back to the game', !strip(x.d).contains(x.d.activeElement));
  x.w.dispatchEvent(new x.w.KeyboardEvent('keydown', { key: 'F6', bubbles: true, cancelable: true }));
  check('F6 focuses the strip (its first reading)', x.d.activeElement === strip(x.d).querySelector('a'));
}

// ── The machine's verdict on the strip: Stopped only ──
console.log('— the verdict: Stopped only');
{
  const verdict = (v, w2) => ({ verdict: v, word: v === 'ok' ? 'OK' : v[0].toUpperCase() + v.slice(1), words: w2, ok_of: '11 of 12 OK', parts: [] });
  let v = await boot(on(['replicants']), { world: { mcp_status: verdict('degraded', 'relay 2') } });
  await until(() => strip(v.d) && v.asked('mcp_status') && value(v.d, 'replicants'));
  await tick(50);
  check('Degraded never reaches the strip (its fallback carries the work)', !chip(v.d, 'system'), chips(v.d).join());
  v = await boot(on(['replicants']), { world: { mcp_status: verdict('stopped', 'signer link') } });
  await until(() => strip(v.d) && chip(v.d, 'system'));
  const sys = chip(v.d, 'system');
  check('Stopped leads the strip, amber, with the game\'s attention icon: `System stopped · signer link`', chips(v.d)[0] === 'system' && words(sys) === 'System stopped · signer link'
    && sys.getAttribute('data-state') === 'amber' && !!sys.querySelector('i.sui-icon.sui-icon-md.sui-icon-attention') && !!sys.querySelector('.sui-text-warning'));
  check('…named `System stopped, signer link, open Network diagnostics`', sys.getAttribute('aria-label') === 'System stopped, signer link, open Network diagnostics', sys.getAttribute('aria-label'));
  sys.click();
  await tick();
  check('…opening Network diagnostics in the Console', v.calls.some((c2) => c2.cmd === 'open_console_window' && c2.args.route === 'lab/network'));
  v.state.fail.open_console_window = 'Command open_console_window not found';
  sys.click();
  await tick(50);
  check('a launch that fails says so on the strip, and opens no legacy window', /Could not open Network/.test(words(strip(v.d).querySelector('[role=alert]')))
    && !v.calls.some((c2) => ['open_terminal_card_new', 'mcp_appliance_window'].includes(c2.cmd)), words(strip(v.d)));
  v.state.fail = {};
  chip(v.d, 'system').click();
  await tick(50);
  check('…and the message clears once it opens', !strip(v.d).querySelector('[role=alert]'));
}

// ⌘K's pinned `Stand down` is a row of the menu now: commandk.test.mjs.

console.log(failures ? failures + ' failing check(s)' : 'all checks passed');
process.exit(failures ? 1 : 0);
