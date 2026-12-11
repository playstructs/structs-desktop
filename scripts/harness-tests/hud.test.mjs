// The HUD strip over the game (frontend/structs-config.js, the `P4-P · HUD
// strip` block; DESIGN §1 rule 1, §3a one story; K0 parts 11 and 23) and ⌘K's
// pinned `Stand down ↵` (board-terminal.js; DESIGN §1 rule 7, §4).
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/hud.test.mjs
//
// structs-config.js is wired into the game's own page, so the HUD block is
// lifted out of it by its markers and run in a bare page with a stub
// __TAURI__ whose answers follow §3a's story block by block.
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
const words = (n) => String((n && n.textContent) || '').replace(/[\s ]+/g, ' ').trim();

const src = readFileSync(resolve(repo, 'frontend', 'structs-config.js'), 'utf8');
const a = src.indexOf('// ── P4-P · HUD strip over the game');
const b = src.indexOf('// ── end P4-P HUD strip ──');
check('the HUD block exists between its markers, before the replicants panel', a > 0 && b > a && b < src.indexOf('// ── Replicants on the game HUD'));
const block = src.slice(a, b);
check('the replicants panel stands aside while the strip draws', /if \(window\.__STRUCTS_HUD__\) return;/.test(src.slice(src.indexOf('// ── Replicants on the game HUD'))));
check('no var(--x, #fallback), no hardcoded colour in the block', !/var\(--[a-z0-9-]+,/.test(block) && !/#[0-9a-fA-F]{3,8}\b/.test(block.replace(/'#'|"#"/g, '')));

/* §3a's one story as the reads answer it at a block. */
function world(at) {
  const raid = at >= 2591400 && at < 2591407;
  return {
    terminal_replication: { replicants: at >= 2591370 ? 416 : 412 },
    mcp_orders_status: { orders: [{ id: 'replicate', state: at >= 2591353 ? 'running' : 'blocked', blocked_by: at >= 2591353 ? null : 'power' }] },
    terminal_energy: { supply_mw: (at >= 2591352 ? 20.8 : (at >= 2591348 ? 19.8 : 18.4)) * 1e6, draw_mw: 16.9e6 },
    mcp_needs_you: { count: at >= 2591352 ? (raid ? 1 : 0) : (at >= 2591348 ? 1 : (at >= 2591345 ? 2 : (at >= 2591344 ? 3 : 4))) },
    mcp_raids: { raids: raid ? [{ live: true, our_side: 'defender', planet_id: '2-4410' }] : [] },   // never read: no raid chip
    mcp_status: { verdict: 'ok' },
    crew_work_config: { config: { enabled: true } },
  };
}
async function boot(at, opts = {}) {
  const dom = new JSDOM('<!doctype html><html><head></head><body><div id="hud-container"></div></body></html>', {
    url: pathToFileURL(resolve(repo, 'frontend', 'index.html')).href, runScripts: 'outside-only', pretendToBeVisual: true,
  });
  const w = dom.window;
  const store = new Map();
  store.set('structs.command_layer', opts.on === false ? '0' : '1');
  Object.defineProperty(w, 'localStorage', { configurable: true, value: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) } });
  const calls = [];
  const state = { at, keys: [] };
  w.__TAURI__ = { core: { invoke: (cmd, args) => {
    calls.push({ cmd, args });
    const W = world(state.at);
    if (cmd === 'terminal_energy' && state.energy) return Promise.resolve(state.energy);
    if (cmd === state.failedRead) return Promise.reject(Error('Unavailable'));
    if (cmd === 'open_console_window' && opts.noWindow) return Promise.reject('Command open_console_window not found');
    if (cmd === 'mcp_status' && opts.status) return Promise.resolve(JSON.parse(JSON.stringify(opts.status)));
    if (cmd in W) return Promise.resolve(JSON.parse(JSON.stringify(W[cmd])));
    return Promise.resolve({ ok: true });
  } } };
  w.focus = () => {};
  w.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'k') state.keys.push('⌘K'); });
  w.eval('(function(){\n' + block + '\n})();');
  return { dom, w, d: w.document, calls, state };
}
const strip = (d) => d.getElementById('structs-hud-strip');
// What an item says: its name (the game's tooltip) then what it shows.
const vis = (x) => [...x.children].map(words).filter(Boolean).join(' ');
const said = (x) => x.getAttribute('data-chip') === 'palette' ? vis(x) : (x.getAttribute('data-sui-tooltip') + ' ' + vis(x)).trim();
const chips = (d) => [...strip(d).querySelectorAll('a')].map((x) => (x.getAttribute('data-chip') === 'palette' ? 'K' : (x.getAttribute('data-state') || '')) + ':' + said(x));
const keycap = (n) => n.querySelector('[data-chip="palette"]');

// ── Off: the strip is Command's; without it the game keeps its panel ──
{
  const { d, w } = await boot(2591340, { on: false });
  await tick(50);
  check('Command off: no strip, and the replicants panel is not told to stand aside', !d.getElementById('structs-hud-strip') && !w.__STRUCTS_HUD__);
}

// ── 2,591,340 (now): K0 part 11 ──
console.log('— K0 part 11 at now');
let t = await boot(2591340);
await until(() => strip(t.d) && strip(t.d).querySelectorAll('a').length === 4);
let n = strip(t.d);
check('one nav `Structs.app`, the game\'s own status-bar panel, fixed on <body> (never in the webapp\'s containers)',
  n.tagName === 'NAV' && n.getAttribute('aria-label') === 'Structs.app' && n.classList.contains('sui-status-bar-panel') && n.parentNode === t.d.body
    && /position:fixed/.test(n.getAttribute('style')));
check('…each item a `.sui-resource` like the corners: a game icon, a value, its name in the game\'s tooltip',
  [...n.querySelectorAll('a')].every((a) => a.classList.contains('sui-resource') && a.hasAttribute('data-sui-tooltip'))
    && ['sui-icon-players', 'sui-icon-energy-insufficient', 'icon-computer'].every((c, i) => n.querySelectorAll('a')[i].querySelector('i.sui-icon.sui-icon-md.' + c)));
check('…a warning value in the game\'s warning colour', n.querySelector('[data-chip="power"] span').classList.contains('sui-text-warning'));
{
  // The corners grow with #hud-container (main.css: 2× / 4× breakpoints); so does the strip.
  check('with no game HUD scale it draws at 1×, 2px from the top like the corners', /scale\(1\)/.test(n.getAttribute('style')) && /top:2px/.test(n.getAttribute('style')), n.getAttribute('style'));
  const hud = t.d.getElementById('hud-container');
  hud.style.transform = 'scale(2)';
  t.w.dispatchEvent(new t.w.Event('resize'));
  check('…and at the game\'s 2× it takes 2× (read from #hud-container, never restated)', /scale\(2\)/.test(n.getAttribute('style')) && /top:4px/.test(n.getAttribute('style')), n.getAttribute('style'));
  hud.style.transform = '';
  t.w.dispatchEvent(new t.w.Event('resize'));
}
{
  // Over the HUD; under the menu page, the top dialogue, banners, popups and
  // the loading screen. Read the layer from the game's own tokens.
  const tok = {};
  for (const m of readFileSync(repo + '/frontend/css/sui/sui.css', 'utf8').matchAll(/--([a-z-]+-z-index):\s*(-?\d+)/g)) tok[m[1]] = Number(m[2]);
  const z = /z-index:\s*calc\(var\(--([a-z-]+)\)\s*-\s*(\d+)\)/.exec(n.getAttribute('style'));
  const at = z && tok[z[1]] !== undefined ? tok[z[1]] - Number(z[2]) : NaN;
  check('the strip sits on a game layer token, not a magic number', !!z, n.getAttribute('style'));
  check('…over the HUD', at > tok['hud-z-index'], 'z=' + at);
  check('…under the menu page, a top dialogue, a banner, a popup and the loading screen',
    ['menu-page-z-index', 'notification-dialogue-z-index', 'banner-z-index', 'popup-z-index', 'loading-screen-z-index'].every((k) => at < tok[k]), 'z=' + at);
}
{
  // place() drops the strip below the game's own corners where it would cover
  // them, by measuring them with the game's class names. Those names are the
  // webapp's, so assert the game still writes them: if a release renames a
  // corner, querySelectorAll finds nothing, `below` stays 0 and the strip sits
  // over the game's readouts with no error anywhere. (Upstream reshuffles that
  // status bar — c1b674ae drew the Objectives button into the top-left one.)
  const place = block.slice(block.indexOf('function place()'), block.indexOf('function ensure()'));
  const corners = [...place.matchAll(/\.(status-bar-panel-[a-z-]+)/g)].map((m) => m[1]);
  check('place() measures the game\'s corners by name', corners.length > 0, corners.join(', '));
  const hudDir = repo + '/structs-webapp/src/js/view_models/components/hud';
  const hudSrc = readdirSync(hudDir).filter((f) => f.endsWith('.js'))
    .map((f) => readFileSync(hudDir + '/' + f, 'utf8')).join('\n');
  for (const c of corners) {
    check(`the game still draws .${c}`, hudSrc.includes(c),
      'no HUD component writes it — the strip would cover the game\'s readouts');
  }
}
check('three chips then the keycap: `REPLICANTS 412 · blocked by power` (amber) · `POWER USED 92%` (amber) · `CLUSTER · shared work enabled` · `⌘K 4`',
  chips(t.d).join(' | ') === 'warn:Replicants 412 · blocked by power | warn:Power used 92% | :Cluster · shared work enabled | K:⌘K 4', chips(t.d).join(' | '));
check('the Replicants chip is named `Replicants 412, Replicate blocked by power`', n.querySelector('[data-chip="replicate"]').getAttribute('aria-label') === 'Replicants 412, Replicate blocked by power');
check('the keycap is named `Command palette, 4 need you`, its badge (a SUI badge) 4', keycap(n).getAttribute('aria-label') === 'Command palette, 4 need you' && words(keycap(n).querySelector('.sui-badge.sui-mod-solid')) === '4');
check('the reads are the HUD\'s polls (the board family\'s events never reach the game)', ['terminal_replication', 'mcp_orders_status', 'terminal_energy', 'mcp_needs_you'].every((c) => t.calls.some((x) => x.cmd === c)));
// Chips open replacement workspaces; the keycap opens Cmd-K; F6 focuses the strip.
n.querySelector('[data-chip="power"]').click();
await tick();
check('Power opens the new Energy workspace', t.calls.some((c) => c.cmd === 'open_console_window' && c.args.route === 'energy'));
n.querySelector('[data-chip="replicate"]').click();
n.querySelector('[data-chip="cluster"]').click();
await tick();
check('Replicants and Cluster open their new workspaces', ['armada', 'cluster'].every((route) => t.calls.some((c) => c.cmd === 'open_console_window' && c.args.route === route)));
keycap(n).click();
check('the keycap opens ⌘K empty (the ⌘K keystroke the palette block answers)', t.state.keys.length === 1);
t.w.dispatchEvent(new t.w.KeyboardEvent('keydown', { key: 'F6', bubbles: true, cancelable: true }));
check('F6 focuses the strip (its first chip)', t.d.activeElement === n.querySelector('a'));
t.w.dispatchEvent(new t.w.KeyboardEvent('keydown', { key: 'F6', bubbles: true, cancelable: true }));
check('F6 from the strip gives the keyboard back to the game', !n.contains(t.d.activeElement));
const S = t.w.StructsHUD;
check('StructsHUD.chips is a pure function of the state', S && S.chips({ replicants: 412, replicate: { state: 'blocked', blocked_by: 'power' }, used: 92, cluster: 'in sync', raid: null }).map((c) => c.cls + ':' + c.v).join(',') === 'warn:412 · blocked by power,warn:92%,:');

S.state.replicants=3038;S.paint();
check('Replicants have no grouping separator', n.querySelector('[data-chip="replicate"] span').textContent.startsWith('3038'));
const computer=n.querySelector('[data-chip="cluster"]');
check('Cluster uses a white icon with its state in the tooltip',!words(computer)&&computer.getAttribute('aria-label')==='Cluster · shared work enabled'&&computer.firstChild.style.color==='var(--text-ticker)');
for (const [reading,value,description] of [
  [{supply_mw:0,draw_mw:500},'—','Power used · no supply recorded'],
  [{supply_mw:1000,draw_mw:null},'—','Power reading unavailable'],
  [{supply_mw:1000,draw_mw:0},'0%','Power used 0%']
]) {
  t.state.energy=reading;await S.read();
  const power=n.querySelector('[data-chip="power"]');
  check('Power reading: '+description,words(power)===value && power.getAttribute('aria-label')===description);
}
delete t.state.energy;
// A missing Console route is reported instead of silently opening a legacy card.
t = await boot(2591340, { noWindow: true });
await until(() => strip(t.d));
strip(t.d).querySelector('[data-chip="replicate"]').click();
await tick(50);
check('failed launch exposes a retry message without opening a legacy card', /Could not open Armada/.test(strip(t.d).querySelector('[role=alert]')?.textContent||'') && !t.calls.some(c=>['open_terminal_card_new','mcp_appliance_window'].includes(c.cmd)));

// ── The story: each chip goes calm on its block ──
console.log('— §3a one story: calm on the story\'s blocks');
const at = async (blk) => { const x = await boot(blk); await until(() => strip(x.d) && strip(x.d).querySelectorAll('a').length >= 4); return chips(x.d).join(' | '); };
let c = await at(2591348);
check('348 (B8:1a): `POWER USED 85%` plain, REPLICANTS keeps its amber, ⌘K 1', c === 'warn:Replicants 412 · blocked by power | :Power used 85% | :Cluster · shared work enabled | K:⌘K 1', c);
c = await at(2591352);
check('352: `POWER USED 81%`, no badge', /\| :Power used 81% \|/.test(c) && /K:⌘K$/.test(c), c);
c = await at(2591353);
check('353 (K0 part 23, B10:3r): every chip plain with no state word; the keycap has no badge', c === ':Replicants 412 | :Power used 81% | :Cluster · shared work enabled | K:⌘K', c);
let x = await boot(2591353);
await until(() => strip(x.d) && keycap(strip(x.d)));
check('…named `Command palette, nothing needs you`; no chip carries a state name', keycap(strip(x.d)).getAttribute('aria-label') === 'Command palette, nothing needs you' && strip(x.d).querySelector('[data-chip="replicate"]').getAttribute('aria-label') === 'Replicants 412');
c = await at(2591400);
check('400: a raid on us adds no chip (too common to hold a place over the game); it reaches ⌘K\'s count, `REPLICANTS 416`; ⌘K 1',
  c === ':Replicants 416 | :Power used 81% | :Cluster · shared work enabled | K:⌘K 1', c);
x = await boot(2591400);
await until(() => strip(x.d) && keycap(strip(x.d)));
check('…no raid chip and no raid read; the keycap is `Command palette, 1 needs you`',
  !strip(x.d).querySelector('[data-chip="raid"]') && !x.calls.some((c2) => c2.cmd === 'mcp_raids') && keycap(strip(x.d)).getAttribute('aria-label') === 'Command palette, 1 needs you');
// A re-read keeps focus on the chip it was on.
x = await boot(2591340);
await until(() => strip(x.d));
strip(x.d).querySelector('[data-chip="power"]').focus();
x.state.at = 2591348;
await x.w.StructsHUD.read();
check('a re-read redraws the chips and keeps focus on the same chip', x.d.activeElement === strip(x.d).querySelector('[data-chip="power"]') && said(strip(x.d).querySelector('[data-chip="power"]')) === 'Power used 85%');

// ── r24 1A: the machine's verdict on the HUD (Y1 1a) ──
console.log('— the verdict on the HUD: Stopped only');
{
  const verdict = (v, words) => ({ verdict: v, word: v === 'ok' ? 'OK' : v[0].toUpperCase() + v.slice(1), words, ok_of: '11 of 12 OK', parts: [] });
  check('the HUD reads the one verdict (mcp_status), deciding none', /ask\('mcp_status'\)/.test(block));
  let v = await boot(2591340, { status: verdict('degraded', 'relay 2') });
  await until(() => strip(v.d) && strip(v.d).querySelectorAll('a').length === 4 && v.calls.some((c2) => c2.cmd === 'mcp_status'));
  await tick(50);
  check('Degraded never reaches the HUD (its fallback carries the work)', !strip(v.d).querySelector('[data-chip="system"]'), chips(v.d).join(' | '));
  check('Degraded colours the computer red and explains the issue in its tooltip',strip(v.d).querySelector('[data-chip="cluster"] i').style.color==='var(--icon-colour-destructive)' && strip(v.d).querySelector('[data-chip="cluster"]').getAttribute('data-sui-tooltip').includes('relay 2'));
  const recovered = await boot(2591340);
  for (const cmd of ['crew_work_config','mcp_status']) {
    recovered.state.failedRead = cmd;
    await recovered.w.StructsHUD.read();
    const indicator = strip(recovered.d).querySelector('[data-chip="cluster"]');
    check(cmd+' failure is red and explained',indicator.dataset.state==='warn' && indicator.getAttribute('aria-label').includes('unavailable'));
    recovered.state.failedRead = null;
    await recovered.w.StructsHUD.read();
    check(cmd+' recovery clears the warning',!strip(recovered.d).querySelector('[data-chip="cluster"]').hasAttribute('data-state'));
  }
  v = await boot(2591340, { status: verdict('stopped', 'signer link') });
  await until(() => strip(v.d) && strip(v.d).querySelector('[data-chip="system"]'));
  const sys = strip(v.d).querySelector('[data-chip="system"]');
  check('Stopped leads, amber: `System stopped · signer link`', chips(v.d)[0] === 'warn:System stopped · signer link', chips(v.d).join(' | '));
  check('…with the game\'s attention icon', !!sys.querySelector('i.sui-icon.sui-icon-md.sui-icon-attention'));
  check('…named `System stopped, signer link, open Network diagnostics`', sys.getAttribute('aria-label') === 'System stopped, signer link, open Network diagnostics', sys.getAttribute('aria-label'));
  v.w.dispatchEvent(new v.w.KeyboardEvent('keydown', { key: 'F6', bubbles: true, cancelable: true }));
  check('…and is F6\'s first stop', v.d.activeElement === sys);
  {
    const bar = strip(v.d);
    const cause = sys.querySelector('[data-hud-detail]');
    const originalRect = bar.getBoundingClientRect;
    const originalWidth = v.w.innerWidth;
    bar.getBoundingClientRect = () => {
      const width = cause.hidden ? 390 : 1050;
      const left = (v.w.innerWidth - width) / 2;
      return { width, left, right: left + width, top: 2, bottom: 38 };
    };
    v.w.innerWidth = 490;
    v.w.dispatchEvent(new v.w.Event('resize'));
    check('an overflowing warning keeps its cause in the tooltip and its control focused',
      cause.hidden && sys.getAttribute('data-sui-tooltip') === sys.getAttribute('aria-label') && v.d.activeElement === sys);
    v.w.innerWidth = 1440;
    v.w.dispatchEvent(new v.w.Event('resize'));
    check('a wider window restores the inline cause without moving focus',
      !cause.hidden && sys.getAttribute('data-sui-tooltip') === 'System' && v.d.activeElement === sys);
    bar.getBoundingClientRect = originalRect;
    v.w.innerWidth = originalWidth;
    v.w.dispatchEvent(new v.w.Event('resize'));
  }
  sys.click();
  await tick();
  check('…opening Network diagnostics', v.calls.some((c2) => c2.cmd === 'open_console_window' && c2.args.route === 'lab/network'));
  check('the pure chips() agrees', v.w.StructsHUD.chips({ replicants: 1, used: 10, cluster: 'in sync', status: verdict('stopped', 'clock') })[0].v === 'stopped · clock'
    && v.w.StructsHUD.chips({ replicants: 1, used: 10, cluster: 'in sync', status: verdict('degraded', 'relay 2') }).every((c2) => c2.key !== 'system'));
}

// ══════════════════════════════════════════════════════════════════════════
// ⌘K's pinned `Stand down ↵`
// ══════════════════════════════════════════════════════════════════════════
console.log('— ⌘K pinned Stand down');
const harness = resolve(repo, 'frontend', '_harness.html');
if (!existsSync(harness)) { console.error('missing frontend/_harness.html — run: bash scripts/make_harness.sh'); process.exit(2); }
const pdom = await JSDOM.fromFile(harness, {
  url: pathToFileURL(harness).href + '?view=palette&fixture=orders', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
  beforeParse(w) { w.focus = () => {}; },
});
const pw = pdom.window, pd = pw.document;
await until(() => pw.Board && pw.Board.Terminal && pd.getElementById('tm-palette'), 10000);
const T = pw.Board.Terminal;
const rows = T.emptyRows();
const sd = rows.filter((r) => r.standDown)[0];
check('the empty palette pins `Stand down` under Pinned', sd && sd.group === 'Pinned' && rows.indexOf(sd) === rows.length - 1);
const node = sd.node(true);
check('subject → verb: `Stand down Enter` (r24 K3: a word keycap) over the .s2 preview `6 Orders · Response no reply · guards not kept`',
  words(node.querySelector('.t')) === 'Stand down Enter' && words(node.querySelector('.s2')) === '6 Orders · Response no reply · guards not kept' && node.classList.contains('sel'));
check('Says: "Stand down. 6 Orders, Response no reply, guards not kept. Enter: Stand down."', sd.says === 'Stand down. 6 Orders, Response no reply, guards not kept. Enter: Stand down.');
// Draw the palette so its Ticket slot exists, then press Enter on the row.
const cmd = pd.getElementById('tm-cmd');
cmd.value = ''; cmd.dispatchEvent(new pw.Event('input', { bubbles: true }));
await tick(100);
sd.activate();
const findSd = () => { const h = pd.getElementById('tm-ticket'); const r = h && (h.shadowRoot || h); return r && r.querySelector('[data-result="stand_down"]'); };
const slot = await until(findSd, 5000);
const holds = pw.__HARNESS_CALLS__.filter((c2) => c2.cmd === 'mcp_orders_hold');
check('Enter holds the six that spend charge: mcp_orders_hold {scope:"stand_down"}', holds.length === 1 && holds[0].args.scope === 'stand_down');
check('its result is drawn in ⌘K: `✓ Stood down 6 Orders · until you resume` + `Resume 6` (role=status on the words)',
  slot && words(slot.querySelector('[role="status"]')) === '✓ Stood down 6 Orders · until you resume' && words(slot.querySelector('button.lb')) === 'Resume 6', slot && words(slot));
slot.querySelector('button.lb').click();
await until(() => /Resumed/.test(words(slot)), 3000);
check('Resume 6 resumes them', pw.__HARNESS_CALLS__.some((c2) => c2.cmd === 'mcp_orders_resume') && words(slot.querySelector('[role="status"]')) === '✓ Resumed 6 Orders');

console.log(failures ? failures + ' failing check(s)' : 'all checks passed');
process.exit(failures ? 1 : 0);
