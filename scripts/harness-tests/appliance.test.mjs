// The glances (frontend/structs-config.js, the strip's block; design:
// .claude/canvas-desktop-sui/b_more.py More-Glances, Hud-Game): a reading on
// the strip over the game opens a small panel under it. They took the place of
// the appliance WINDOWS (Power, Replicate, Cluster).
//
//   node scripts/harness-tests/appliance.test.mjs
import { JSDOM } from 'jsdom';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';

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
const words = (n) => String((n && n.textContent) || '').replace(/[\s ]+/g, ' ').trim();

// ══════════════════════════════════════════════════════════════════════════
// The glances
// ══════════════════════════════════════════════════════════════════════════
console.log('— the glances over the game');
{
  const src = readFileSync(resolve(repo, 'frontend', 'structs-config.js'), 'utf8');
  const block = src.slice(src.indexOf('// ── P4-P · HUD strip over the game'), src.indexOf('// ── end P4-P HUD strip ──'));
  const KEY = 'structs.hud.strip';
  const WORLD = () => ({
    terminal_replication: { replicants: 182, queue: 2, incubating: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], next_round_ms: 42000, enabled: true,
      config: { enabled: true, ceiling: 200 }, rates: { ore_g_h: 412, alpha_ualpha_h: 37500000 }, hashing: { cpu_1m: 0.75, pending: 545 } },
    terminal_energy: { supply_mw: 166000, draw_mw: 141000, headroom_mw: 25000, rentals: [{ id: '11-9', blocks_remaining: 410 }], block_secs: 6 },
    mcp_needs_you: { count: 0, rows: [] },
    matrix_unread: { count: 3, mention: false },
    mcp_status: { verdict: 'ok', word: 'OK', words: '', parts: [{ key: 'work', state: 'ok', words: ['GPU', '412 MH/s'] }, { key: 'cluster', state: 'ok', words: ['in sync', '14 pherals'] }] },
    crew_work_config: { config: { enabled: true, cap_pct: 17 }, tally: { helped: [{ player_id: '1-5', proofs: 90 }, { player_id: '1-9', proofs: 2 }] } },
  });
  async function boot(items, opts = {}) {
    const dom = new JSDOM('<!doctype html><html><head></head><body><div id="hud-container"></div><main id="game">the game</main></body></html>', {
      url: pathToFileURL(resolve(repo, 'frontend', 'index.html')).href, runScripts: 'outside-only', pretendToBeVisual: true,
    });
    const w = dom.window;
    const store = new Map([[KEY, JSON.stringify({ on: true, top: opts.top !== false, names: false, items })]]);
    Object.defineProperty(w, 'localStorage', { configurable: true, value: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) } });
    const calls = [];
    const state = { world: Object.assign(WORLD(), opts.world || {}), fail: {}, keys: [] };
    w.__TAURI__ = { core: { invoke: (cmd, args) => {
      calls.push({ cmd, args });
      if (state.fail[cmd]) return Promise.reject(Error(String(state.fail[cmd])));
      return Promise.resolve(cmd in state.world ? JSON.parse(JSON.stringify(state.world[cmd])) : { ok: true });
    } } };
    w.gameState = { currentBlockHeight: 2612440, keyPlayers: { player: { id: '1-194', player: { guild_id: '0-1' } } } };
    w.focus = () => {};
    w.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'k') state.keys.push('⌘K'); });
    w.eval('(function(){\n' + block + '\n})();');
    const d = w.document;
    await until(() => d.getElementById('structs-hud-strip') && d.querySelector('[data-hud-value]') && words(d.querySelector('[data-hud-value]')) !== '—', 4000);
    return { w, d, calls, state, strip: d.getElementById('structs-hud-strip'), routes: () => calls.filter((c) => c.cmd === 'open_console_window').map((c) => c.args.route) };
  }
  const chip = (t, id) => t.strip.querySelector('[data-chip="' + id + '"]');
  const glance = (t) => t.strip.querySelector('[data-hud-glance]');
  const acts = (t) => [...glance(t).querySelectorAll('[data-glance-act]')].map(words);
  const press = async (t, text) => { [...glance(t).querySelectorAll('[data-glance-act]')].filter((x) => words(x) === text)[0].click(); await tick(); };
  const rows = (t) => [...glance(t).querySelectorAll('div')].filter((r) => r.children.length >= 2 && [...r.children].every((c) => c.tagName !== 'DIV')).map((r) => [...r.children].map(words).filter(Boolean).join(' '));

  // Replicants
  let t = await boot([{ id: 'replicants' }, { id: 'power_used' }, { id: 'hash_rate' }, { id: 'messages' }]);
  check('closed until asked for: a reading says it opens a dialog', !glance(t) && chip(t, 'replicants').getAttribute('aria-haspopup') === 'dialog' && chip(t, 'replicants').getAttribute('aria-expanded') === 'false');
  chip(t, 'replicants').click();
  await until(() => glance(t));
  let g = glance(t);
  check('a reading opens its glance: a SUI panel (edges and chunk) under it, a dialog named for the reading',
    g.classList.contains('sui-panel') && g.classList.contains('sui-theme-player') && !!g.querySelector('.sui-panel-edge-left') && !!g.querySelector('.sui-panel-edge-right') && !!g.querySelector('.sui-panel-chunk')
      && g.getAttribute('role') === 'dialog' && g.getAttribute('aria-label') === 'Replicants' && g.parentNode === t.strip && /top:100%/.test(g.getAttribute('style'))
      && chip(t, 'replicants').getAttribute('aria-expanded') === 'true');
  check('Replicants: the count of its ceiling', words(g.querySelector('[data-glance-big]')) === '182' && rows(t).includes('182 of 200'), rows(t).join(' | '));
  check('…one meter, at 91%', g.querySelectorAll('.sui-progress-bar').length === 1 && g.querySelector('.sui-progress-bar-fill').style.width === '91%' && g.querySelector('.sui-progress-bar').getAttribute('aria-label') === '91%');
  check('…incubating, waiting, next in, by itself', ['Incubating 3', 'Waiting 2', 'Next in 0:42', 'By itself On'].every((r) => rows(t).includes(r)), rows(t).join(' | '));
  check('…its actions: REPLICATE and OPEN ARMADA', acts(t).join(' | ') === 'Replicate | Open Armada' && glance(t).querySelector('[data-glance-act="replicate"]').classList.contains('sui-screen-btn'), acts(t).join(' | '));
  check('opening it moves focus to its first action and reads fresh figures', t.d.activeElement === g.querySelector('[data-glance-act]') || t.d.activeElement === glance(t).querySelector('[data-glance-act]'));
  await press(t, 'Open Armada');
  check('OPEN ARMADA opens the Console at armada/replication', t.routes().join() === 'armada/replication', t.routes().join());
  await press(t, 'Replicate');
  check('REPLICATE opens the Console\'s review (the game window may not queue a birth itself)', t.routes().slice(-1)[0] === 'armada/replication/create' && !t.calls.some((c) => c.cmd === 'mcp_queue_replication'));
  // It stays open and current while its reading is re-read.
  t.state.world.terminal_replication.replicants = 183;
  await t.w.StructsHUD.read();
  check('a re-read redraws the open glance in place', words(glance(t).querySelector('[data-glance-big]')) === '183' && chip(t, 'replicants').getAttribute('aria-expanded') === 'true');
  // Closing.
  t.w.dispatchEvent(new t.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  check('Esc closes it back to its reading', !glance(t) && t.d.activeElement === chip(t, 'replicants') && chip(t, 'replicants').getAttribute('aria-expanded') === 'false');
  chip(t, 'replicants').click();
  await until(() => glance(t));
  chip(t, 'replicants').click();
  check('pressing the reading again closes it', !glance(t));
  chip(t, 'replicants').click();
  await until(() => glance(t));
  t.d.getElementById('game').click();
  check('a click on the game closes it', !glance(t));
  chip(t, 'replicants').click();
  await until(() => glance(t));
  chip(t, 'power_used').click();
  await until(() => glance(t) && glance(t).getAttribute('aria-label') === 'Power used');
  check('another reading swaps the glance: only one is ever open', t.strip.querySelectorAll('[data-hud-glance]').length === 1);

  // Power
  g = glance(t);
  check('Power: used %, what of what, one meter', words(g.querySelector('[data-glance-big]')) === '85%' && rows(t).includes('85% 141 W of 166 W') && g.querySelector('.sui-progress-bar-fill').style.width === '85%', rows(t).join(' | '));
  check('…headroom and when the rent ends', rows(t).includes('Headroom 25 W') && rows(t).includes('Rent ends 41 MIN'), rows(t).join(' | '));
  check('…its actions: INFUSE, SELL SPARE, RENT, OPEN ENERGY', acts(t).join(' | ') === 'Infuse | Sell spare | Rent | Open Energy', acts(t).join(' | '));
  await press(t, 'Rent');
  await press(t, 'Open Energy');
  check('RENT opens energy/market, OPEN ENERGY opens energy', t.routes().slice(-2).join() === 'energy/market,energy', t.routes().join());
  check('…and nothing is rented or signed from the game window', !t.calls.some((c) => /mcp_energy_rent|mcp_ticket_sign|terminal_contribute_power/.test(c.cmd)));
  {
    const hot = await boot([{ id: 'power_used', amberOver: 80 }], { world: { terminal_energy: { supply_mw: 100000, draw_mw: 120000, headroom_mw: -20000, rentals: [], block_secs: 6 } } });
    chip(hot, 'power_used').click();
    await until(() => glance(hot));
    check('over its amber line the glance takes the warning colour; a deficit is destructive; no rental is a dash',
      glance(hot).querySelector('[data-glance-big]').classList.contains('sui-text-warning') && glance(hot).querySelector('.sui-progress-bar-fill').style.width === '100%'
        && rows(hot).includes('Headroom -20 W') && rows(hot).includes('Rent ends —') && !!glance(hot).querySelector('.sui-text-destructive'), rows(hot).join(' | '));
  }

  // Cluster
  chip(t, 'hash_rate').click();
  await until(() => glance(t) && glance(t).getAttribute('data-hud-glance') === 'cluster' && rows(t).some((r) => /^Proofs for others/.test(r)));
  g = glance(t);
  check('Cluster: the rate, in sync, proofs', words(g.querySelector('[data-glance-big]')) === '412 MH/s' && ['CPU in use 75%', 'In sync Yes', 'Proofs waiting 545', 'Proofs for others 92'].every((r) => rows(t).includes(r)), rows(t).join(' | '));
  check('…Contribute shows its state and where to change it', rows(t).includes('Contribute On Change') && acts(t).join(' | ') === 'Change | Open Work', rows(t).join(' | '));
  check('…its state is read (crew_work_config), never written from the game window', t.calls.some((c) => c.cmd === 'crew_work_config') && !t.calls.some((c) => c.cmd === 'crew_work_set'));
  await press(t, 'Change');
  await press(t, 'Open Work');
  check('CHANGE and OPEN WORK open the Console at cluster', t.routes().slice(-2).join() === 'cluster,cluster', t.routes().join());
  {
    const solo = await boot([{ id: 'cpu' }], { world: { mcp_status: { verdict: 'ok', parts: [{ key: 'work', state: 'ok', words: ['idle'] }, { key: 'cluster', state: 'ok', words: ['me'] }] }, crew_work_config: { config: { enabled: false }, tally: { helped: [] } } } });
    chip(solo, 'cpu').click();
    await until(() => glance(solo) && rows(solo).some((r) => /^Proofs for others/.test(r)));
    check('not in sync, not contributing, idle: it says so', words(glance(solo).querySelector('[data-glance-big]')) === 'idle' && rows(solo).includes('In sync No') && rows(solo).includes('Contribute Off Change'), rows(solo).join(' | '));
  }

  // Any other reading: one number and its door.
  chip(t, 'messages').click();
  await until(() => glance(t) && glance(t).getAttribute('aria-label') === 'Messages');
  check('any other reading: its number and OPEN <ROOM>', words(glance(t).querySelector('[data-glance-big]')) === '3' && acts(t).join() === 'Open Messages', acts(t).join());
  await press(t, 'Open Messages');
  check('…which opens that room', t.routes().slice(-1)[0] === 'comms');
  t.state.fail.open_console_window = 'no such window';
  await press(t, 'Open Messages');
  await tick(50);
  check('a door that fails to open says so on the strip', /Could not open Messages/.test(words(t.strip.querySelector('[role=alert]'))));

  const low = await boot([{ id: 'replicants' }], { top: false, world: { terminal_replication: { replicants: 7, incubating: 0, config: { ceiling: 0 }, enabled: false } } });
  chip(low, 'replicants').click();
  await until(() => glance(low));
  check('on a bottom strip the glance opens upward', /bottom:100%/.test(glance(low).getAttribute('style')));
  check('no ceiling set: no "of", no meter; nothing waiting: no row for it', !glance(low).querySelector('.sui-progress-bar') && rows(low).join(' | ') === 'Incubating 0 | By itself Off', rows(low).join(' | '));

  const hostile = await boot([{ id: 'guild_token' }], { world: { mcp_inventory: { assets: [{ denom: 'uguild.0-1', amount: 5000000, exponent: 6, guild_id: '0-1', guild_tag: '<img src=x onerror="window.__PWN__=1">' }] } } });
  await until(() => chip(hostile, 'guild_token') && /5/.test(words(chip(hostile, 'guild_token'))));
  chip(hostile, 'guild_token').click();
  await until(() => glance(hostile));
  check('a guild\'s own tag is text, never markup', !hostile.w.__PWN__ && !hostile.strip.querySelector('img') && /<img src=x/.test(words(glance(hostile))));

  check('nothing this file opens is an appliance window any more', !/mcp_appliance_window/.test(src));
}

console.log(failures ? failures + ' failing check(s)' : 'all checks passed');
process.exit(failures ? 1 : 0);
