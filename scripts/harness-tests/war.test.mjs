// War (DESIGN §2 Standings, §5c Raid Ticket, §8c Targets / Posture / Simulator / race
// readout; boards B6:1–4r incl. 1b, 2a, 2b, 2b′, 4r; CODEMAP §1.9, N1, N9, D4; P5-W).
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/war.test.mjs
//
// The world is `?fixture=war` (scripts/make_harness.sh, _fixtures_war.js): B6 at 07:13
// (block 2,591,340) in P5-R's shapes (src-tauri/src/mcp/war.rs): mcp_war_targets with
// `sims`, mcp_board_prices, mcp_ticket_preview / mcp_ticket_sign for raid · raid_bulk ·
// posture · raid_call_off. Halcyon's 2-8812 is P5-S's B7 planet. &live=1 starts with
// Raid 2-8812 under way. The Simulator window's raid mode (simulator-raid.js) and the
// two raidview fixes (end banner by seat; a raid-status rebuild re-places structs) are
// checked at the end.
import { JSDOM } from 'jsdom';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const harness = resolve(repo, 'frontend', '_harness_command.html');
const raidHarness = resolve(repo, 'frontend', '_harness_raid.html');
const simPage = resolve(repo, 'frontend', 'simulator.html');
for (const f of [harness, raidHarness, resolve(repo, 'frontend', '_fixtures_war.js')]) {
  if (!existsSync(f)) { console.error('missing ' + f + ' — run: bash scripts/make_harness.sh'); process.exit(2); }
}

let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ok ' : 'FAIL ') + name + (ok || detail == null ? '' : ' — ' + detail));
  if (!ok) failures++;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 15000) {
  const t0 = Date.now();
  for (;;) { let v = null; try { v = fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(30); }
}
const fold = (s) => String(s || '').replace(/[\s ]+/g, ' ').trim();
/* What a reader meets: a line break, a plan phrase (`.pl`, its dots drawn by the kit) and a
 * menu item's description are word breaks. */
function words(n) {
  if (!n) return '';
  const c = n.cloneNode(true);
  c.querySelectorAll && c.querySelectorAll('br').forEach((b) => b.replaceWith(' '));
  c.querySelectorAll && c.querySelectorAll('.segs > .pl + .pl, [role=menuitemradio] > .s2').forEach((p) => p.before(p.classList.contains('pl') ? ' · ' : ' '));
  return fold(c.textContent).replace(/^✓(?=\S)/, '✓ ');
}
function memStorage(w, shared) {
  const mem = shared || new Map();
  Object.defineProperty(w, 'localStorage', { configurable: true, value: {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); },
    removeItem: (k) => { mem.delete(k); }, clear: () => mem.clear(),
  } });
  return mem;
}
const errors = [];
function load(query, hash = '#/war/targets') {
  return JSDOM.fromFile(harness, {
    url: pathToFileURL(harness).href + query + hash, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) {
      memStorage(w);
      w.focus = () => {};
      w.addEventListener('error', (e) => errors.push(String(e.message)));
      const desc = Object.getOwnPropertyDescriptor(w.HTMLIFrameElement.prototype, 'src');
      Object.defineProperty(w.HTMLIFrameElement.prototype, 'src', { configurable: true, get: desc.get, set(v) { desc.set.call(this, v); const fw = this.contentWindow; if (fw) { memStorage(fw); fw.focus = () => {}; } } });
    },
  });
}
const calls = (w, cmd) => w.__HARNESS_CALLS__.filter((c) => c.cmd === cmd);
const keyOn = (w, el, k, o = {}) => el.dispatchEvent(new w.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, o)));
const effOf = (root) => [...root.querySelectorAll('dl.eff > div')].map((d) => words(d.querySelector('dt')) + ': ' + words(d.querySelector('dd')));
/* A ▲ press and hold: pointerdown, then wait past the second. */
async function holdPress(w, b) { b.dispatchEvent(new w.Event('pointerdown', { bubbles: true })); await sleep(1150); }
const host = (d) => d.getElementById('cmd-native-war');
const tabWords = (d) => [...d.querySelectorAll('#cmd-tabs [role=tab]')].map(words).join('|');

// ══════════════════════════════════════════════════════════════════════════
// B6:1 / M1:3 — Targets, ranked by expected ore for the raiders' reach (r24 5M:
// ore as ore, never priced in α; War is the Military room's)
// ══════════════════════════════════════════════════════════════════════════
console.log('— Targets (B6:1)');
let dom = await load('?fixture=war');
let w = dom.window, d = w.document;
await until(() => host(d) && host(d).querySelector('tbody tr'), 25000);
const W = w.War.state;
check('War draws in the Military room (r24 5M): M1\'s seven tabs', /^Readiness( \d+)?\|Record\|Targets\|Raids( \d+)?\|Force\|Rivals & allies\|Doctrine$/.test(tabWords(d)), tabWords(d));
const seg = host(d).querySelector('[role=radiogroup][aria-label=Show]');
check('Show radiogroup: Raidable 23 · Window open 2 · Rivals 3 (counts from the app)', seg && [...seg.children].map(words).join('|') === 'Raidable 23|Window open 2|Rivals 3', seg && [...seg.children].map(words).join('|'));
check('…Raidable checked', seg && seg.querySelector('[aria-checked=true]').getAttribute('data-show') === 'all');
const table = host(d).querySelector('table.war-targets');
check('the table is a grid named Targets', table && table.getAttribute('role') === 'grid' && table.getAttribute('aria-label') === 'Targets');
const heads = [...table.querySelectorAll('thead th')].map(words);
check('8 headers (M1:3): Target Window Ore Expected ore · 20 runs Hull lost in Shield Contest points', heads.join('|') === 'Target|Window|Ore|Expected ore|20 runs|Hull lost in|Shield|Contest points', heads.join('|'));
check('…Expected ore is sorted descending; Contest points is a contest part', table.querySelectorAll('thead th')[3].getAttribute('aria-sort') === 'descending' && table.querySelectorAll('thead th')[7].getAttribute('data-ctx') === 'contest');
check('…the app is asked for the board by expected ore', calls(w, 'mcp_war_targets').filter((c) => c.args && c.args.page_size !== 1).every((c) => c.args.sort === 'expected'));
// The two passes: the board, then the board priced with SimRaid's runs.
const tc = calls(w, 'mcp_war_targets').filter((c) => c.args && c.args.page_size !== 1);
const priced = tc.filter((c) => c.args.sims);
check('Targets are read twice: unpriced, then with `sims` keyed by planet', tc.length >= 2 && priced.length >= 1 && priced[0].args.sims['2-8812']);
const sim88 = priced.length ? priced[priced.length - 1].args.sims['2-8812'] : null;
check('…each run seeded by the row\'s own sim_seed (2-8812@2590718)', sim88 && sim88.seed === '2-8812@2590718', sim88 && sim88.seed);
check('…every visible row was priced', priced.length && Object.keys(priced[priced.length - 1].args.sims).length >= 20, priced.length && Object.keys(priced[priced.length - 1].args.sims).length);
check('…SimRaid got the board prices as they are (mcp_board_prices rows)', calls(w, 'mcp_board_prices').length >= 1);
const rows = [...table.querySelectorAll('tbody tr')];
const nets = rows.map((r) => words(r.children[3])).map((v) => v ? Number(v.replace(/[~ ,]/g, '').replace('−', '-')) : null);
check('rows sort by expected ore, high to low', nets.every((n, i) => i === 0 || n == null || nets[i - 1] == null || nets[i - 1] >= n), nets.join(','));
check('no α anywhere in Targets (ore is ore)', !/α/.test(words(table)));
const hal = table.querySelector('tr[data-planet="2-8812"]');
const halCells = hal ? [...hal.children].map(words) : [];
check('Halcyon leads: name · id, planet · guild · ambit, Priority', /^Halcyon · 1-3318 2-8812 · 0-9 · space Priority$/.test(halCells[0]), halCells[0]);
check('…Window by kind: `open ·` then `Command Ship offline since 06:12`', halCells[1] === 'open · Command Ship offline since 06:12', halCells[1]);
check('…Ore 3,900 · Shield `37 · 0 defenders`', halCells[2] === '3,900' && halCells[6] === '37 · 0 defenders', halCells[2] + '|' + halCells[6]);
check('…Expected ore `~n` from the runs, the 20 runs drawn as a strip named by its counts', /^~[\d,]+$/.test(halCells[3]) && /^Halcyon: \d+ of 20 runs land/.test(hal.children[4].querySelector('svg').getAttribute('aria-label')), halCells[3] + ' | ' + (hal.children[4].querySelector('svg') && hal.children[4].querySelector('svg').getAttribute('aria-label')));
check('…its contest: `+300 · sector 44`', halCells[7] === '+300 · sector 44', halCells[7]);
const kes = table.querySelector('tr[data-planet="2-5307"]');
const kesCells = kes ? [...kes.children].map(words) : [];
check('Kestrin: Rival pill (them), `open · fleet away · one move shuts it`', /Rival · not picked/.test(kesCells[0]) && kes.querySelector('.pill.them.std') && kesCells[1] === 'open · fleet away · one move shuts it', kesCells[0] + ' | ' + kesCells[1]);
check('…the gate that drops it under its name: `not picked · ore 310 · min 1,000`', /not picked · ore 310 · min 1,000$/.test(kesCells[0]), kesCells[0]);
const lossCells = rows.map((r) => words(r.children[5]));
check('Hull lost in: `k of 20` from the same runs, or `none`', lossCells.every((c) => c === 'none' || c === '' || /^\d+ of 20$/.test(c)), lossCells.slice(0, 4).join(' / '));
const strip = host(d).querySelector('.pnl .strip');
check('footer: `1–n of 23 · order picks 19 · 1 protected · not listed` + Lists ›', /^1–\d+ of 23 · order picks 19 · 1 protected · not listed/.test(words(strip)) && /Lists ›$/.test(words(strip)), words(strip));
check('a Protected player is never named in Targets', !/1-248|Phoniffer/.test(words(host(d))));
check('row says its line (name, planet, window, expected ore, runs, Picked)', /^1, Halcyon, planet 2-8812, window open, Command Ship offline, Priority, ore 3,900, shield 37, 0 defenders\. About [\d,]+ ore expected\. Halcyon: \d+ of 20 runs land(, \d+ shut with a hull lost)?\. Picked\.$/.test(hal.getAttribute('aria-label')), hal.getAttribute('aria-label'));
check('one tab stop in the grid', [...table.querySelectorAll('tbody tr')].filter((r) => r.tabIndex === 0).length === 1);
// Focus follows: ↓ moves and the pane opens that player's Dossier.
const first = table.querySelector('tbody tr[tabindex="0"]');
first.focus();
keyOn(w, first, 'ArrowDown');
await sleep(80);
check('↓ moves the tab stop and the pane follows (player Dossier)', d.activeElement === rows[1] && w.Command.dossier && w.Command.dossier.kind === 'player' && w.Command.dossier.id === rows[1].getAttribute('data-player'), w.Command.dossier && w.Command.dossier.id);
// Show Rivals
seg.querySelector('[data-show=rivals]').click();
await until(() => host(d).querySelector('[data-show=rivals][aria-checked=true]') && host(d).querySelectorAll('tbody tr').length === 3, 20000);
check('Rivals 3: only Rival rows, the filter word passed to the app', [...host(d).querySelectorAll('tbody tr')].every((r) => r.querySelector('.pill.them.std')) && calls(w, 'mcp_war_targets').some((c) => c.args && c.args.filter === 'rivals'));
host(d).querySelector('[data-show=all]').click();
await until(() => host(d).querySelector('[data-show=all][aria-checked=true]') && host(d).querySelectorAll('tbody tr').length > 3, 20000);
// Reach of ▾ lists ⌘1 Raiders
const reach = host(d).querySelector('[data-reach]');
reach.click();
const rm = reach.parentNode.querySelector('[role=menu]');
check('Reach of Cmd 1 Raiders ▾ (it opens on ⌘1; r24 K3: the keycap in words): All raiders + ⌘1 Raiders (4 replicants)', /^Reach of Cmd 1 Raiders ▾$/.test(words(reach)) && rm && [...rm.querySelectorAll('[role=menuitemradio]')].map(words).join('|') === 'All raiders|⌘1 Raiders 4 replicants', rm && [...rm.querySelectorAll('[role=menuitemradio]')].map(words).join('|'));
keyOn(w, rm, 'Escape');
check('…Esc closes it back to the pick', !reach.parentNode.querySelector('[role=menu]') && reach.getAttribute('aria-expanded') === 'false');

// ══════════════════════════════════════════════════════════════════════════
// B6:1b — Space checks rows; the plan group above the table is the bulk act
// ══════════════════════════════════════════════════════════════════════════
console.log('— Three targets checked (B6:1b)');
const rowOf = (p) => host(d).querySelector('tbody tr[data-planet="' + p + '"]');
for (const p of ['2-8812', '2-3381', '2-6604']) { const r = rowOf(p); r.focus(); keyOn(w, r, ' '); await sleep(30); }
const t2 = host(d).querySelector('table.war-targets');
const heads2 = [...t2.querySelectorAll('thead th')].map((th) => th.getAttribute('aria-label') || (th.querySelector('[role=checkbox]') && th.querySelector('[role=checkbox]').getAttribute('aria-label')) || words(th));
check('boxes show: Select first (`Select all, n`), Picked gives way', /^Select all, \d+$/.test(heads2[0]) && heads2.indexOf('Picked') < 0, heads2.join('|'));
check('…the header box is mixed; three rows checked (aria-checked + teal)', t2.querySelector('thead [role=checkbox]').getAttribute('aria-checked') === 'mixed' && t2.querySelectorAll('tbody tr[aria-checked=true].sel').length === 3);
check('…a row the order drops says which gate under its name', /not picked · ore 310 · min 1,000/.test(words(rowOf('2-5307').children[1])), words(rowOf('2-5307').children[1]));
const bulkPlan = host(d).querySelector('[data-bulk]');
check('plan group: `3 checked` + `Raid 3 planets · 3 of ⌘1 · charge each lead ▸`', bulkPlan && /3 checked/.test(words(bulkPlan.parentNode)) && words(bulkPlan) === 'Raid 3 planets · 3 of ⌘1 · charge each lead ▸', words(bulkPlan));

// ══════════════════════════════════════════════════════════════════════════
// B6:2b — one Raid Ticket for three planets, one fleet a planet
// ══════════════════════════════════════════════════════════════════════════
console.log('— Bulk Raid Ticket (B6:2b)');
bulkPlan.click();
const btk = await until(() => d.querySelector('#cmd-native-war .war-tk section[data-ticket=raid_bulk] dl.eff div'), 20000);
const bT = d.querySelector('section[data-ticket=raid_bulk]');
check('the Ticket opens in main (the pane keeps the Dossier); the tab body is covered', !!btk && host(d).querySelector('.war-body').classList.contains('hidden'));
check('…H2 `Raid · 3 planets` · `as Vesk · 1-195 · built at block 2,591,340`', words(bT.querySelector('h2')) === 'Raid · 3 planets' && /as Vesk · 1-195 · built at block 2,591,340/.test(words(bT.querySelector('.pnl-h'))), words(bT.querySelector('.pnl-h')));
const leadsB = [...bT.querySelectorAll('.war-bulk [data-lead]')].map((b) => b.getAttribute('aria-label'));
check('a row per planet with its own lead (one fleet a planet)', leadsB.length === 3 && new Set(leadsB.map((x) => x.split(', ')[1])).size === 3, leadsB.join(' / '));
check('focus lands on the first Lead ▾', d.activeElement && d.activeElement.getAttribute('data-lead') === '2-8812');
const bEff = effOf(bT);
check('Effect: each planet\'s row, Home, the Raid order (amber: this send blocks it) and Signs', bEff.some((e) => /^2-8812: Tollan-3 · open · Command Ship offline · 3,900 ore$/.test(e)) && bEff.some((e) => /^Home: 3 windows open while away/.test(e))
  && bEff.some((e) => e === 'Raid order: blocked by raids · 3 in flight, max 2 · until one ends') && bT.querySelector('dl.eff .val.warn') && bEff.some((e) => /^Signs: /.test(e) && /move 3/.test(e) && /attack 6/.test(e) && /raid proof 3/.test(e) && /12 signatures$/.test(e)), bEff.join(' / '));
const bPlan = bT.querySelector('[data-plan]');
check('the plan is plain while its Effect adds an amber row (no keycap, no Enter)', bPlan && !bPlan.classList.contains('pri') && !bPlan.querySelector('.kbd') && bPlan.getAttribute('data-key') === 'none', bPlan && bPlan.outerHTML.slice(0, 120));
check('…it names the plan: `Raid 3 planets · 3 raiders · charge each lead 5 → 0`', words(bPlan) === 'Raid 3 planets · 3 raiders · charge each lead 5 → 0', words(bPlan));
check('Simulate 3 planets › sits after Cancel', words(bT.querySelector('.btns').lastChild) === 'Simulate 3 planets ›');
const bPrev = calls(w, 'mcp_ticket_preview').filter((c) => c.args.act === 'raid_bulk').pop();
check('the preview carries raiders, planets and one SimRaid run per planet (`sims`)', bPrev && bPrev.args.args.planets.join() === '2-8812,2-3381,2-6604' && bPrev.args.args.raiders.length === 3 && Object.keys(bPrev.args.args.sims || {}).length === 3, bPrev && JSON.stringify(bPrev.args.args.raiders));
bPlan.click();
const bRes = await until(() => host(d).querySelector('.war-res p.res [role=status]'), 20000);
const bSign = calls(w, 'mcp_ticket_sign').filter((c) => c.args.act === 'raid_bulk');
check('a click signs raid_bulk once, the same args', bSign.length === 1 && bSign[0].args.args.planets.length === 3);
check('result: `✓ Sent Raid 3 planets · 2-8812, 2-3381, 2-6604 · block 2,591,354`', bRes && words(bRes) === '✓ Sent Raid 3 planets · 2-8812, 2-3381, 2-6604 · block 2,591,354', words(bRes));
await until(() => /Raids 3/.test(tabWords(d)), 15000);
check('what landed is drawn: the Raids tab counts 3, three rows', /Raids 3/.test(tabWords(d)) && host(d).querySelectorAll('.war-live [data-raid]').length === 3, tabWords(d));
check('Ticket progress was heard (bulk reports through ticket-progress)', w.__HARNESS_WAR__.emitted.filter((n) => n === 'ticket-progress').length === 3);

// ══════════════════════════════════════════════════════════════════════════
// B6:2 — the Raid Ticket (one planet): from Targets, the Dossier bar, ⌘K's opener
// ══════════════════════════════════════════════════════════════════════════
console.log('— Raid Ticket (B6:2)');
dom.window.close();
dom = await load('?fixture=war');
w = dom.window; d = w.document;
await until(() => host(d) && host(d).querySelector('tbody tr') && w.War.state.sims['2-8812'], 25000);
const tgtSim = w.War.state.sims['2-8812'];
check('Ticket.openers carry raid, raid_bulk, call_off, raid_call_off, posture', ['raid', 'raid_bulk', 'call_off', 'raid_call_off', 'posture'].every((k) => typeof w.Ticket.openers[k] === 'function'));
check('Raid and Call off are live verbs now', w.StructsVerbs.live('raid') && w.StructsVerbs.live('call_off'));
// The Dossier bar: Halcyon's Raid opens the same Ticket in main.
w.Command.openDossier('player', '1-3318');
const raidBtn = await until(() => d.querySelector('#dossier-pane .vbar [data-verb=raid]:not(.na)'), 15000);
check('Halcyon\'s Dossier: Raid is live on the player bar', !!raidBtn);
raidBtn.click();
const tk = await until(() => d.querySelector('#cmd-native-war .war-tk section[data-ticket=raid] dl.eff div'), 20000);
const T1 = d.querySelector('section[data-ticket=raid]');
check('the Ticket opens in War\'s main and the pane keeps Halcyon\'s Dossier', !!tk && w.Command.dossier && w.Command.dossier.id === '1-3318' && !d.querySelector('#dossier-pane section[data-ticket]'));
check('…H2 `Raid · 2-8812`, `as Vesk · 1-195`', words(T1.querySelector('h2')) === 'Raid · 2-8812' && /as Vesk · 1-195/.test(words(T1.querySelector('.pnl-h'))));
const leadB = T1.querySelector('[data-lead]');
check('Lead ▾ opens on the fullest online raider: Tollan-3, described `online · charge 5 of 5 · fleet 9-4219 at 2-5520`', /Tollan-3 ▾$/.test(words(leadB)) && words(d.getElementById(leadB.getAttribute('aria-describedby'))) === 'online · charge 5 of 5 · fleet 9-4219 at 2-5520', words(leadB));
const e1 = effOf(T1);
check('Effect (the app\'s rows): Window · Proof · Home · Odds · Net, then Signs; Lead only in its field', ['Window', 'Proof', 'Home', 'Odds', 'Net', 'Signs'].every((k) => e1.some((e) => e.indexOf(k + ':') === 0)) && !e1.some((e) => /^(Prize|Lead):/.test(e)), e1.join(' / '));
const pv1 = calls(w, 'mcp_ticket_preview').filter((c) => c.args.act === 'raid').pop();
check('the preview carries the SimRaid run as `sim` (no Prize row, no odds gap)', pv1 && pv1.args.args.sim && pv1.args.args.raider === '1-4219' && pv1.args.args.planet === '2-8812');
check('…the same seed and lead as Targets: the Ticket\'s n is Targets\' n', pv1 && pv1.args.args.sim.seed === '2-8812@2590718' && pv1.args.args.sim.lands_first === tgtSim.sim.lands_first && e1.some((e) => e === 'Odds: lands first in ' + tgtSim.sim.lands_first + ' of 20'), pv1 && pv1.args.args.sim.lands_first + ' vs ' + tgtSim.sim.lands_first);
check('Signs: `move 1 · raid proof 1 · 2 signatures`', e1.indexOf('Signs: move 1 · raid proof 1 · 2 signatures') >= 0);
const p1 = T1.querySelector('[data-plan]');
check('filled plan `Raid 2-8812 · Tollan-3 ⌘↵` (no Undo returns a raid)', p1.classList.contains('pri') && p1.getAttribute('data-key') === 'cmd-enter' && words(p1) === 'Raid 2-8812 · Tollan-3 Cmd Enter', words(p1));
check('Simulate 2-8812 › after Cancel', words(T1.querySelector('.btns').lastChild) === 'Simulate 2-8812 ›');
check('no Next ▾ (the app keeps no follow-up raider: a named gap)', !T1.querySelector('[data-next]'));
// The lead menu: a dark raider is listed, not pickable.
leadB.click();
const lm = leadB.parentNode.querySelector('[role=menu]');
const wren = lm && lm.querySelector('[data-key="1-4412"]');
check('Lead ▾ lists a dark raider as `dark · needs 0.4 kW`, aria-disabled', wren && wren.getAttribute('aria-disabled') === 'true' && /dark · needs 0\.4 kW/.test(words(wren)), wren && words(wren));
lm.querySelector('[data-key="1-4388"]').click();
await until(() => /Oriel-88/.test(words(T1.querySelector('[data-lead]'))) && calls(w, 'mcp_ticket_preview').filter((c) => c.args.act === 'raid').pop().args.args.raider === '1-4388', 15000);
check('picking Oriel-88 re-runs and re-previews with that raider', calls(w, 'mcp_ticket_preview').filter((c) => c.args.act === 'raid').pop().args.args.raider === '1-4388');
// Simulate › hands the raid to the Simulator window.
T1.querySelector('.btns').lastChild.click();
await until(() => w.__HARNESS_WAR__.sim_opens.length === 1, 5000);
const hand = JSON.parse(w.localStorage.getItem('structs.sim.raid') || 'null');
check('Simulate › opens the Simulator with the raid (planet, lead, the row\'s seed)', w.__HARNESS_WAR__.sim_opens.length === 1 && hand && hand.planet === '2-8812' && hand.raider === '1-4388' && hand.seed === '2-8812@2590718', JSON.stringify(hand));
// Keys: Enter is not this plan's key; ⌘↵ signs.
const p2 = T1.querySelector('[data-plan]');
keyOn(w, p2, 'Enter');
await sleep(120);
check('Enter signs nothing (a raid is ⌘↵)', calls(w, 'mcp_ticket_sign').length === 0);
keyOn(w, p2, 'Enter', { metaKey: true });
const r1 = await until(() => host(d).querySelector('.war-res p.res [role=status]'), 20000);
check('⌘↵ signs raid {raider, planet, sim}', calls(w, 'mcp_ticket_sign').length === 1 && calls(w, 'mcp_ticket_sign')[0].args.act === 'raid' && calls(w, 'mcp_ticket_sign')[0].args.args.raider === '1-4388');
check('result `✓ Sent Raid 2-8812 · Oriel-88 · block 2,591,354` (the app\'s words), no line inverse', r1 && words(r1) === '✓ Sent Raid 2-8812 · Oriel-88 · block 2,591,354' && !r1.parentNode.querySelector('button.lb'), words(r1));
await until(() => /Raids 1/.test(tabWords(d)) && host(d).querySelector('.war-live [data-raid="2-8812"]'), 15000);
check('Raids 1, and the row is there', /Raids 1/.test(tabWords(d)));

// ══════════════════════════════════════════════════════════════════════════
// B6:3 — Live raid and its readout; ▲ Call off from the row and the Dossier
// ══════════════════════════════════════════════════════════════════════════
console.log('— Raids (B6:3, 2b′)');
dom.window.close();
dom = await load('?fixture=war&live=1', '#/war/raids');
w = dom.window; d = w.document;
const lr = await until(() => host(d) && host(d).querySelector('.war-live [data-raid="2-8812"] .s2') && host(d).querySelector('.race .odds') && host(d).querySelector('.war-live [data-raid="2-8812"]'), 25000);
check('Raids 1 · Live · 1', /Raids 1/.test(tabWords(d)) && words(host(d).querySelector('.pnl-h h2')) === 'Live · 1', tabWords(d));
check('the row: `Raid · 2-8812 · Tollan-3` + Map › + ⋯', lr && /^Raid · 2-8812 · Tollan-3/.test(words(lr.querySelector('.who .t'))) && /Map ›/.test(words(lr.querySelector('.chips'))) && lr.querySelector('.door.more'));
const s2 = words(lr.querySelector('.s2'));
check('…its line is the readout\'s compact form: gate · lands first n of 20 · done ~381–383 · ~n ore expected (ore is ore)', /^window open · lands first \d+ of 20 · done ~381–383 · ~[\d,]+ ore expected$/.test(s2), s2);
const race = host(d).querySelector('.race');
check('readout: role=group named `Raid on 2-8812`', race.getAttribute('role') === 'group' && race.getAttribute('aria-label') === 'Raid on 2-8812');
check('…it leads with the gate: `Raid 2-8812 · window open · Halcyon\'s Command Ship offline · HP 2 of 6`', words(race.firstChild) === 'Raid 2-8812 · window open · Halcyon\'s Command Ship offline · HP 2 of 6', words(race.firstChild));
const clk = race.querySelector('.pr i[role=img]');
check('…the raid clock is an image (never a progressbar), `16 of 29 blocks`', clk && /^Raid clock 16 of 29 blocks; proof done between blocks 2,591,381 and 2,591,383$/.test(clk.getAttribute('aria-label')) && !race.querySelector('[role=progressbar]'), clk && clk.getAttribute('aria-label'));
check('…proof · difficulty 16 · done ~2,591,381–2,591,383 · in ~58–69 s', /proof · difficulty 16 · done ~2,591,381–2,591,383 · in ~58–69 s/.test(words(race.querySelector('.pr .segs')).replace(/(\S) (\S)/g, '$1 $2')) || /proofdifficulty 16done ~2,591,381–2,591,383in ~58–69 s/.test(words(race.querySelector('.pr .segs'))), words(race.querySelector('.pr .segs')));
check('…the threat: `Halcyon\'s Command Ship can reactivate · charge 5 of 5` (them)', race.querySelector('.arr .pill.them') && /Halcyon's Command Ship can reactivate/.test(words(race.querySelector('.arr'))) && /charge 5 of 5/.test(words(race.querySelector('.arr'))), words(race.querySelector('.arr')));
const odds = words(race.querySelector('.odds'));
const lrSim = w.WarSim.run(w.__HARNESS_FIXTURES__.mcp_raid_state({ planetId: '2-8812' }).snapshot, { prices: w.War.state.prices, hash_rate: 6.2e6 });
check('…odds `proof lands first in n of 20`, seeded `2-8812@2591354` (the Map\'s rule), the Map\'s n', odds === 'proof lands first in ' + lrSim.lands_first + ' of 20' && lrSim.seed === '2-8812@2591354', odds + ' vs ' + lrSim.lands_first + ' / ' + lrSim.seed);
check('…the hash rate is our raid task\'s (list_hash_tasks, H/ms × 1000)', w.War.state.rate['2-8812'] === 6.2e6);
const lev = race.querySelector('.lev [data-calloff]');
check('▲ Call off is a lever priced as a delta: `Net ~X → 0 α · keeps 3 Starfighters`', lev && lev.classList.contains('dz') && /^Net [~−][\d,]+ → 0 α · keeps 3 Starfighters$/.test(words(lev.parentNode.querySelector('.s2'))), lev && words(lev.parentNode.querySelector('.s2')));
check('…named for its raid and what it frees', lev && /^Call off raid 2-8812, frees Tollan-3/.test(lev.getAttribute('aria-label')));
// The row's ⋯: Hold · ── · ▲ Call off · frees Tollan-3
lr.querySelector('.door.more').click();
const rmenu = lr.querySelector('[role=menu]');
check('the row\'s ⋯ holds `Call off · frees Tollan-3` (▲)', rmenu && rmenu.querySelector('.dz[data-calloff]') && words(rmenu.querySelector('.dz')).indexOf('Call off · frees Tollan-3') === 0, rmenu && words(rmenu));
keyOn(w, rmenu, 'Escape');
// A click alone signs nothing; press and hold does.
lev.click();
await sleep(100);
check('a click on ▲ signs nothing', calls(w, 'mcp_ticket_sign').length === 0);
await holdPress(w, lev);
const cRes = await until(() => host(d).querySelector('.war-res p.res [role=status]'), 15000);
const cs = calls(w, 'mcp_ticket_sign');
check('press and hold signs raid_call_off {fleet: 9-4219}', cs.length === 1 && cs[0].args.act === 'raid_call_off' && cs[0].args.args.fleet === '9-4219', JSON.stringify(cs.map((c) => c.args)));
check('result `✓ Left Raid 2-8812 · fleet 9-4219 home · block 2,591,371` (the chain\'s word, never "called off"), nothing to undo', cRes && words(cRes) === '✓ Left Raid 2-8812 · fleet 9-4219 home · block 2,591,371' && !cRes.parentNode.querySelector('button'), words(cRes));
await until(() => !/Raids \d/.test(tabWords(d)), 10000);
check('…the raid leaves: Raids (no count)', /\|Raids\|/.test(tabWords(d)), tabWords(d));
check('Last raid on us: `THEM … raided 2-4410 · attacker left · 0 ore taken` + Record › (Incidents is the Record now)', /raided 2-4410 · attacker left · 0 ore taken/.test(words(host(d))) && /Record ›/.test(words(host(d))));

// The raid Dossier's ⋯ ▲ Call off (trusted: the Command window)
dom.window.close();
dom = await load('?fixture=war&live=1', '#/war/raids');
w = dom.window; d = w.document;
await until(() => host(d) && host(d).querySelector('.war-live [data-raid]'), 25000);
w.Command.openDossier('raid', '2-8812');
const dz = await until(() => d.querySelector('#dossier-pane .menu .dz[data-verb=call_off]'), 15000);
check('the raid Dossier (attacker): ⋯ ▲ Call off is live', dz && !dz.classList.contains('na') && dz.getAttribute('aria-disabled') !== 'true', dz && dz.outerHTML.slice(0, 120));
await holdPress(w, dz);
const dRes = await until(() => d.querySelector('#dossier-pane .tk-res p.res [role=status]'), 15000);
check('…press and hold signs raid_call_off for 2-8812; the result sits under the vitals', calls(w, 'mcp_ticket_sign').some((c) => c.args.act === 'raid_call_off' && c.args.args.planet === '2-8812') && dRes && /^✓ Left Raid 2-8812 · fleet 9-4219 home/.test(words(dRes)), dRes && words(dRes));

// ══════════════════════════════════════════════════════════════════════════
// B6:4 / 4r — Posture with the live raid behind; Rivals first
// ══════════════════════════════════════════════════════════════════════════
console.log('— Posture (B6:4, 4r)');
dom.window.close();
// r24 6D: with rooms on, #/war/posture lands on Military › Doctrine (T1,
// doctrine.test.mjs); B6's Posture view lives on in the old rail until Phase 7.
dom = await load('?fixture=war&live=1&rooms=0', '#/war/posture');
w = dom.window; d = w.document;
await until(() => host(d) && host(d).querySelector('[data-posture]') && host(d).querySelector('.war-orders [data-order]') && host(d).querySelector('.race'), 25000);
check('the live raid is its own strip: `Live raid · 2-8812` with its readout', /^Live raid · 2-8812/.test(words(host(d).querySelector('.pnl-h'))) && host(d).querySelector('.race .hd'));
const orders = [...host(d).querySelectorAll('.war-orders [data-order]')].map((r) => r.getAttribute('data-order'));
check('War orders: Raid · Response · Patrol · Defend', orders.join(',') === 'raid,response,patrol,defend', orders.join(','));
check('…Raid names its posture and state', /^Raid · Opportunist/.test(words(host(d).querySelector('[data-order=raid] .t'))) && words(host(d).querySelector('[data-order=raid] .pill.st')) === 'running');
host(d).querySelector('[data-posture]').click();
const pT = await until(() => d.querySelector('#dossier-pane section[data-ticket=posture] dl.eff div'), 15000);
const P = d.querySelector('#dossier-pane section[data-ticket=posture]');
check('the Posture Ticket opens in the pane (the Raid Order\'s Dossier), covering its vitals', !!pT && w.Command.dossier.kind === 'order' && w.Command.dossier.id === 'raid' && [...d.querySelectorAll('#dossier-pane > .vbar')].every((x) => x.classList.contains('hidden')));
check('…focus starts on Min score (a spinbutton described by its old value)', d.activeElement && d.activeElement.getAttribute('data-step') === 'min_score' && d.activeElement.getAttribute('role') === 'spinbutton');
check('…`Concurrent raids 2 · Cooldown 120 min` read beside the knobs; Rivals first unchecked', /Concurrent raids 2 · Cooldown 120 min/.test(words(P)) && P.querySelector('[data-rivals-first]').getAttribute('aria-checked') === 'false');
check('…Signs · none; the plan reads `No change` until a value differs', effOf(P).indexOf('Signs: none') >= 0 && words(P.querySelector('[data-plan]')) === 'No change', words(P.querySelector('[data-plan]')));
const pick = P.querySelector('[data-posture-pick]');
pick.click();
pick.parentNode.querySelector('[data-key=aggressive]').click();
await until(() => effOf(P).some((e) => e === 'Order picks: 19 → 27') && /25/.test(words(P.querySelector('[data-step=min_score]'))), 15000);
const pe = effOf(P);
check('Aggressive: Effect from the app (Order picks 19 → 27, Min ore, Min score 40 → 25, Give up after 60 → 90 min, Newly picked)', ['Order picks: 19 → 27', 'Min ore: 1,000 → 1', 'Min score: 40 → 25', 'Give up after: 60 → 90 min', 'Newly picked: Kestrin · Vell + 6 more'].every((x) => pe.indexOf(x) >= 0), pe.join(' / '));
check('…the steppers follow the preset and say `was 40` / `was 60`', words(P.querySelector('[data-step=min_score]')) === '25' && words(d.getElementById(P.querySelector('[data-step=min_score]').getAttribute('aria-describedby'))) === 'was 40' && words(d.getElementById(P.querySelector('[data-step=give_up_after_mins]').getAttribute('aria-describedby'))) === 'was 60');
check('…no invented rows (charged acts, ore, losses, Net, defence given up are the app\'s gaps)', !pe.some((e) => /^(Charged acts|Expected ore|Expected losses|Net|Defence given up):/.test(e)));
check('Gates in main names the newly picked', /Newly picked/.test(words(host(d).querySelector('.war-gates'))) && !host(d).querySelector('.war-gates').classList.contains('hidden'));
const save = P.querySelector('[data-plan]');
check('Save is plain without a Net (no keycap, no Enter): `Save Aggressive`', !save.classList.contains('pri') && !save.querySelector('.kbd') && words(save) === 'Save Aggressive', words(save));
P.querySelector('[data-rivals-first]').click();
await until(() => /Rivals first/.test(words(P.querySelector('[data-plan]'))), 15000);
const pe2 = effOf(P);
check('Rivals first (4r): `Rivals first off → on`, `First picks Halcyon, Ashby → Kestrin RIVAL, Quillon RIVAL`', pe2.indexOf('Rivals first: off → on') >= 0 && pe2.indexOf('First picks: Halcyon, Ashby → Kestrin RIVAL, Quillon RIVAL') >= 0, pe2.join(' / '));
const lastPv = calls(w, 'mcp_ticket_preview').filter((c) => c.args.act === 'posture').pop();
check('…the preview asks with {posture: aggressive, rivals_first: true}', lastPv.args.args.posture === 'aggressive' && lastPv.args.args.rivals_first === true);
P.querySelector('[data-plan]').click();
const pres = await until(() => d.querySelector('#dossier-pane .war-pres p.res [role=status]'), 15000);
check('Save signs posture; result `✓ Saved Aggressive · Rivals first` + Undo', calls(w, 'mcp_ticket_sign').some((c) => c.args.act === 'posture' && c.args.args.rivals_first === true) && pres && words(pres) === '✓ Saved Aggressive · Rivals first' && pres.parentNode.querySelector('[data-inverse=undo]'), pres && words(pres.parentNode));
pres.parentNode.querySelector('[data-inverse=undo]').click();
await until(() => calls(w, 'mcp_orders_revert').length === 1, 10000);
const ures = await until(() => /back to Opportunist/.test(words(d.querySelector('#dossier-pane .war-pres p.res'))) && d.querySelector('#dossier-pane .war-pres p.res'), 10000);
check('Undo reverts the Order\'s revision (mcp_orders_revert) and offers Redo', calls(w, 'mcp_orders_revert')[0].args.rev === 51 && ures && ures.querySelector('[data-inverse=redo]'), ures && words(ures));

// ══════════════════════════════════════════════════════════════════════════
// Lists — Rivals · Priority · Protected · Decoys · Patrol (§2 names)
// ══════════════════════════════════════════════════════════════════════════
console.log('— Lists');
dom.window.close();
dom = await load('?fixture=war', '#/war/lists');
w = dom.window; d = w.document;
await until(() => host(d) && host(d).querySelector('[data-list=patrol]'), 25000);
const cards = [...host(d).querySelectorAll('[data-list]')].map((c) => words(c.querySelector('h2')));
check('the lists, named §2\'s way, Rivals qualified with names (r24 M1:6), Yours with every owned guild (mcp_held_guilds)',
  cards.join('|') === 'Rivals 4 · 1 guild (Rekt Gang) · 3 players (Kestrin, Quillon, Kell)|Priority · 1|Protected · 1|Yours · 4|Allies · 0|Partners · 1|Decoys · 2|Patrol · 1', cards.join('|'));
check('…the one standing line: `Rivals 4 · … · Partners 1`', words(host(d).querySelector('[data-standing]')) === 'Rivals 4 · 1 guild (Rekt Gang) · 3 players (Kestrin, Quillon, Kell) · Partners 1', words(host(d).querySelector('[data-standing]')));
const gRow = host(d).querySelector('[data-list=rivals] .row[data-id="0-12"]');
check('a Rival guild row: Rekt Gang · 0-12, `Rival guild · Patrol hunts them first` (first, never only)', gRow && /^Rekt Gang · 0-12/.test(words(gRow.querySelector('.t'))) && words(gRow.querySelector('.s2')) === 'Rival guild · Patrol hunts them first' && !/only/i.test(words(gRow)), gRow && words(gRow));
const lumen = host(d).querySelector('[data-list=partners] .row[data-id="0-31"]');
check('a Partner row: 0-31, `since Nov 20 · never picked`, Partner pill; our own guild sits under Yours, not Allies', lumen && words(lumen.querySelector('.s2')) === 'since Nov 20 · never picked' && words(lumen.querySelector('.pill')) === 'Partner'
  && host(d).querySelector('[data-list=yours] .row[data-id="0-1"]') && !host(d).querySelector('[data-list=allies] .row'), lumen && words(lumen));
check('no retired words (Grudge, Never attack, Bait, Hunt)', !/Grudge|Never attack|\bBait\b|\bHunt\b/.test(words(host(d))));
const kRow = host(d).querySelector('[data-list=rivals] .row[data-id="1-2207"]');
check('a Rival row: Kestrin · 1-2207, `guild 0-12 · 3 attacks on us`, Rival pill', kRow && /^Kestrin · 1-2207/.test(words(kRow.querySelector('.t'))) && words(kRow.querySelector('.s2')) === 'guild 0-12 · 3 attacks on us' && kRow.querySelector('.pill.them.std'));
check('Decoys door to Armada ›', /Armada ›/.test(words(host(d).querySelector('[data-list=decoys] .pnl-h'))));
kRow.querySelector('button.lb').click();
const lres = await until(() => host(d).querySelector('.war-res p.res [role=status]'), 15000);
check('Remove writes combat_lists {remove, grudge}; `✓ Removed Kestrin from Rivals` + Undo', calls(w, 'mcp_config_set').some((c) => c.args.domain === 'combat_lists' && c.args.payload.action === 'remove' && c.args.payload.kind === 'grudge' && c.args.payload.id === '1-2207')
  && lres && words(lres) === '✓ Removed Kestrin from Rivals', lres && words(lres));
await until(() => /^Rivals 3 · 1 guild \(Rekt Gang\) · 2 players \(Quillon, Kell\)$/.test(words(host(d).querySelector('[data-list=rivals] h2'))), 10000);
host(d).querySelector('.war-res [data-inverse=undo]').click();
await until(() => /^Rivals 4 · 1 guild \(Rekt Gang\) · 3 players/.test(words(host(d).querySelector('[data-list=rivals] h2'))), 10000);
check('Undo puts Kestrin back (weight and guild kept)', calls(w, 'mcp_config_set').some((c) => c.args.payload && c.args.payload.action === 'add' && c.args.payload.id === '1-2207' && c.args.payload.weight === 1.5));
const pin = host(d).querySelector('[data-list=patrol] input');
pin.value = '0-21';
host(d).querySelector('[data-add=patrol]').click();
await until(() => /Patrol · 2/.test(words(host(d).querySelector('[data-list=patrol] h2'))), 10000);
// Partner (r24 B5): a guild id added to Partners writes {kind: partner}, the
// allied-guild veto with its own label.
const parIn = host(d).querySelector('[data-list=partners] input');
parIn.value = '0-44';
host(d).querySelector('[data-add=partners]').click();
await until(() => /Partners · 2/.test(words(host(d).querySelector('[data-list=partners] h2'))), 10000);
check('Partners adds a guild as {add, partner}', calls(w, 'mcp_config_set').some((c) => c.args.domain === 'combat_lists' && c.args.payload.kind === 'partner' && c.args.payload.action === 'add' && c.args.payload.id === '0-44'));
// A Rival guild (r24 B7) is set by its standing: {kind: guild, standing: rival}.
const rivIn = host(d).querySelector('[data-list=rivals] input');
rivIn.value = '0-55';
host(d).querySelector('[data-add=rivals]').click();
await until(() => /^Rivals 5 · 2 guilds \(Rekt Gang, 0-55\) · 3 players/.test(words(host(d).querySelector('[data-list=rivals] h2'))), 10000);
check('a guild id added to Rivals sets its standing to Rival (Patrol picks it first)', calls(w, 'mcp_config_set').some((c) => c.args.domain === 'combat_lists' && c.args.payload.kind === 'guild' && c.args.payload.standing === 'rival' && c.args.payload.id === '0-55'));
check('Patrol adds a guild through Raid\'s own config (hunt_guilds)', calls(w, 'mcp_config_set').some((c) => c.args.domain === 'loop' && c.args.payload.loop === 'raid' && c.args.payload.config.hunt_guilds.join() === '0-12,0-21'));

// ══════════════════════════════════════════════════════════════════════════
// Player words stay text
// ══════════════════════════════════════════════════════════════════════════
dom.window.close();
dom = await load('?fixture=war&hostile=1');
w = dom.window; d = w.document;
await until(() => host(d) && host(d).querySelector('tbody tr'), 25000);
host(d).querySelector('.strip [aria-label="Next page"]') && host(d).querySelector('.strip [aria-label="Next page"]').click();
await sleep(1500);
check('a hostile name is drawn as text (never markup)', !w.__PWN__ && !host(d).querySelector('img[src=x]'));
dom.window.close();
dom = await load('?fixture=war&hostile=1', '#/war/lists');
w = dom.window; d = w.document;
await until(() => host(d) && host(d).querySelector('[data-list=rivals] .row[data-id="0-12"]'), 25000);
await sleep(300);
check('a hostile Rival guild label is drawn as text (never markup)', !w.__PWN__ && !host(d).querySelector('img[src=x]') && /<img/.test(words(host(d).querySelector('[data-list=rivals] .row[data-id="0-12"]'))));

// ══════════════════════════════════════════════════════════════════════════
// B6:2a — the Simulator window's raid mode
// ══════════════════════════════════════════════════════════════════════════
console.log('— Simulator raid mode (B6:2a)');
const fixJs = readFileSync(resolve(repo, 'frontend', '_fixtures.js'), 'utf8');
const warJs = readFileSync(resolve(repo, 'frontend', '_fixtures_war.js'), 'utf8');
const shared = new Map();
shared.set('structs.sim.raid', JSON.stringify(Object.assign({}, hand, { raider: '1-4219', at_ms: Date.now() })));
const sdom = await JSDOM.fromFile(simPage, {
  url: pathToFileURL(simPage).href + '?fixture=war', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
  beforeParse(sw) {
    memStorage(sw, shared);
    sw.focus = () => {};
    sw.HTMLCanvasElement.prototype.getContext = () => ({ fillStyle: null, fillRect() {}, drawImage() {}, getImageData: () => ({ data: [] }), clearRect() {}, canvas: { width: 0, height: 0 } });
    sw.addEventListener('error', (e) => errors.push('sim: ' + String(e.message)));
    sw.eval(fixJs);
    sw.eval(warJs);
  },
});
const sw = sdom.window, sd = sw.document;
await until(() => sd.querySelector('#raid-screen [data-summary] .sim-raid-line') && /landed/.test(words(sd.querySelector('#raid-screen [data-summary] .sim-raid-line'))), 25000);
check('the window is `Simulator · Planet 2-8812` (title and mode)', sd.title === 'Simulator · Planet 2-8812' && /Simulator · Planet 2-8812/.test(words(sd.getElementById('sim-mode'))), sd.title);
check('…the hand-off was taken once (removed from storage)', !shared.has('structs.sim.raid'));
check('…H1 `Planet 2-8812`, `Halcyon · 1-3318 · as at block 2,591,340`, shield · ore · defenders', words(sd.querySelector('#raid-screen h1')) === 'Planet 2-8812' && /Halcyon · 1-3318 · as at block 2,591,340/.test(words(sd.querySelector('.sim-raid-head'))) && [...sd.querySelectorAll('.d-facts .d-fact')].map(words).join('|') === 'shield 37|3,900 ore|1 defender', words(sd.querySelector('.sim-raid-head')));
check('…the duel\'s setup is put away', sd.getElementById('setup-screen').classList.contains('hidden') && sd.getElementById('sim-go').classList.contains('hidden'));
const grid = sd.querySelector('.sim-raid-lanes[role=grid]');
check('lineup on the four bands (a row each, named), the owner left, our side right', grid && [...grid.querySelectorAll('[role=row][data-band]')].map((r) => r.getAttribute('data-band')).join() === 'space,air,land,water' && /^Lineup · Planet 2-8812; Tollan-3 charge 5 of 5; Halcyon charge 2 of 5$/.test(grid.getAttribute('aria-label')), grid && grid.getAttribute('aria-label'));
check('…Space holds Halcyon\'s offline Command Ship and Tollan-3\'s four hulls; Land the Extractor and Refinery', /Command Ship offline HP 6 of 6/.test(words(grid.querySelector('[data-band=space] .sim-raid-cell'))) && grid.querySelectorAll('[data-band=space] .sim-raid-cell.is-you .sim-raid-hull').length === 4 && grid.querySelectorAll('[data-band=land] .sim-raid-hull').length === 2);
const line = words(sd.querySelector('.sim-raid-line'));
check('summary: `n of 20 landed · ~ore expected · 3,900 a landing · … · Net ~α` (role=status)', /^\d+ of 20 landed · ~[\d,]+ ore expected · 3,900 a landing( · loses .*)? · Net [~−][\d,]+ α$/.test(line) && sd.querySelector('.sim-raid-line').getAttribute('role') === 'status', line);
check('…the same n the Targets row and the Raid Ticket print (same seed, same lead)', line.indexOf(tgtSim.sim.lands_first + ' of 20 landed') === 0, line + ' vs ' + tgtSim.sim.lands_first);
const runsT = sd.querySelector('table.sim-raid-runs');
check('Runs: Run · Result · Stopped by · Shots · Lost · Ore; 5 drawn, then `15 more ›`', runsT && [...runsT.querySelectorAll('th')].map(words).join('|') === 'Run|Result|Stopped by|Shots|Lost|Ore' && runsT.querySelectorAll('tbody tr').length === 5 && words(sd.querySelector('[data-more]')) === '15 more ›');
check('…a shut run names who stopped it in words (`Halcyon reactivated Command Ship`), never a bare id', [...runsT.querySelectorAll('tbody tr')].every((tr) => !/\b5-\d+\b/.test(words(tr.children[2]))));
sd.querySelector('[data-more]').click();
check('`15 more ›` shows all 20', sd.querySelectorAll('table.sim-raid-runs tbody tr').length === 20);
const waitB = sd.querySelector('[data-wait]');
waitB.click();
waitB.parentNode.querySelector('[data-key="20"]').click();
await sleep(50);
sd.querySelector('[data-simulate]').click();
await until(() => sd.querySelector('.sim-raid-prev'), 15000);
check('Wait ▾ +20 then Simulate: the new summary and `Previous · Tollan-3 lead · …`', /^Previous · Tollan-3 lead · \d+ of 20 landed/.test(words(sd.querySelector('.sim-raid-prev'))), words(sd.querySelector('.sim-raid-prev')));
sd.querySelector('[data-use]').click();
const use = JSON.parse(shared.get('structs.sim.raid.use') || 'null');
check('`Use this lineup ›` hands Lead and Wait back to the Ticket', use && use.planet === '2-8812' && use.raider === '1-4219' && use.wait === 20, JSON.stringify(use));
sdom.window.close();

// ══════════════════════════════════════════════════════════════════════════
// raidview: the end banner by seat; a raid-status rebuild keeps the structs
// ══════════════════════════════════════════════════════════════════════════
console.log('— raidview fixes');
async function loadRaid(qs) {
  const rdom = await JSDOM.fromFile(raidHarness, {
    url: pathToFileURL(raidHarness).href + '?label=raid-harness&' + qs, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(rw) { rw.HTMLCanvasElement.prototype.getContext = () => ({ fillStyle: null, fillRect() {}, drawImage() {}, getImageData: () => ({ data: [] }), clearRect() {}, canvas: { width: 0, height: 0 } }); },
  });
  const rw = rdom.window;
  await until(() => rw.RaidView && rw.RaidView._state.snapshot && rw.document.querySelector('#rv-map [id*="-struct-"]'), 15000);
  return rw;
}
for (const seat of ['commander', 'defender']) {
  const rw = await loadRaid('planet=2-8812&fixture=map' + (seat === 'defender' ? '' : ''));
  const cues = [];
  rw.StructsSound = { cue: (names) => cues.push(names[0]) };
  if (seat === 'defender') {
    // The same planet from the owner's chair: the install signs for Halcyon, not Tollan-3.
    rw.RaidView._state.controlled = { '1-3318': true };
  }
  const placed = () => rw.document.querySelectorAll('#rv-map [id*="-struct-"]').length;
  const before = placed();
  rw.RaidView._applyDelta({ category: 'raid_status', detail: { status: 'raidSuccessful', fleet_id: '9-4219' } });
  await sleep(50);
  if (seat === 'commander') check('a raid-status rebuild re-places every struct (the map no longer stands empty)', before > 0 && placed() === before, before + ' → ' + placed());
  await until(() => cues.length, 3000);
  check(seat + ': a landing reads ' + (seat === 'commander' ? 'VICTORY (we raided)' : 'DEFEAT (our planet)'), cues[0] === (seat === 'commander' ? 'banner.victory' : 'banner.defeat'), cues.join(','));
  rw.close();
}

// Net / Loss never read "−0 α": -0 and anything that rounds to 0 is 0.
console.log('— no negative zero');
dom = await load('?fixture=war');
w = dom.window;
await until(() => w.War && w.WarSim, 10000);
{
  const N = w.War.nums;
  check('approx (Net): −0 → 0, −0.4 → 0, 0.3 → 0, −20 → −20, 2,220 → ~2,220',
    [N.approx(-0), N.approx(-0.4), N.approx(0.3), N.approx(-20), N.approx(2220)].join('|') === '0|0|0|−20|~2,220', [N.approx(-0), N.approx(-0.4), N.approx(0.3), N.approx(-20), N.approx(2220)].join('|'));
  check('signed: −0 → 0, −0.4 → 0, −5 → −5', [N.signed(-0), N.signed(-0.4), N.signed(-5)].join('|') === '0|0|−5', [N.signed(-0), N.signed(-0.4), N.signed(-5)].join('|'));
  const lp = w.WarSim.lossParts({ lands_first: 3, of: 20, losses: [{ side: 'attacker', in: 3, count: 3, type: 'Starfighter', alpha: 0.2 }] });
  const host = w.document.createElement('div');
  lp.forEach((p) => host.appendChild(typeof p === 'string' ? w.document.createTextNode(p) : p));
  check('Loss column: a loss that rounds to nothing reads `0 α`, never `−0 α`', /· 0 α$/.test(fold(host.textContent)) && !/−0/.test(host.textContent), fold(host.textContent));
  const lp2 = w.WarSim.lossParts({ lands_first: 3, of: 20, losses: [{ side: 'attacker', in: 3, count: 3, type: 'Starfighter', alpha: 120 }] });
  const host2 = w.document.createElement('div');
  lp2.forEach((p) => host2.appendChild(typeof p === 'string' ? w.document.createTextNode(p) : p));
  check('…and a real loss still reads `−120 α`', /· −120 α$/.test(fold(host2.textContent)), fold(host2.textContent));
}
dom.window.close();

check('no page errors', errors.length === 0, errors.slice(0, 4).join(' | '));
process.exit(failures ? 1 : 0);
