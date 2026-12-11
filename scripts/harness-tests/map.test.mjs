// The Map (P5-M; DESIGN §5e planet map, §8c race readout; boards B7, K0 18/20/24/27)
// against the raid harness's `?fixture=map` world: B7's Raid 2-8812 from P5-S's
// SimRaid fixture (scripts/harness-tests/simraid-b7.fixture.json) and B7:5's
// defender seat on 2-4410.
//
//   bash scripts/make_harness.sh
//   node scripts/harness-tests/map.test.mjs        (from the repo root; judge by exit code)
import { JSDOM } from 'jsdom';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync } from 'node:fs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const harness = resolve(repo, 'frontend', '_harness_raid.html');
const mapFix = resolve(repo, 'frontend', '_fixtures_map.js');
if (!existsSync(harness) || !existsSync(mapFix)) {
  console.error('missing frontend/_harness_raid.html or _fixtures_map.js — run: bash scripts/make_harness.sh');
  process.exit(2);
}

let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ok ' : 'FAIL ') + name + (ok || detail == null ? '' : ' — ' + detail));
  if (!ok) failures++;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 8000) {
  const t0 = Date.now();
  for (;;) { let v = null; try { v = fn(); } catch { v = null; } if (v) return v;
    if (Date.now() - t0 > ms) return null; await sleep(50); }
}
async function load(qs) {
  const dom = await JSDOM.fromFile(harness, {
    url: pathToFileURL(harness).href + '?label=raid-harness&' + qs,
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(window) {
      window.HTMLCanvasElement.prototype.getContext = () => ({
        fillStyle: null, fillRect() {}, drawImage() {}, getImageData: () => ({ data: [] }),
        clearRect() {}, canvas: { width: 0, height: 0 },
      });
    },
  });
  const w = dom.window;
  await until(() => w.RaidView && w.RaidView._state.snapshot);
  return w;
}
const text = (n) => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');
const race = (w) => w.document.getElementById('rv-race');
// Redesign D: the move sits in the bar under the board (#rv-move).
const move = (w) => w.document.getElementById('rv-move');
const both = (w) => text(race(w)) + ' ' + text(move(w));
const NB = ' ';
function apply(w, snap) {
  w.RaidView._applySnapshot({ generation: 1, snapshot: snap });
  w.RaidView._applyBlock({ height: snap.height });
}

// ── Commander, 2,591,370 (B7:1) ─────────────────────────────────────────────
{
  const w = await load('planet=2-8812&fixture=map');
  const d = w.document;
  const box = await until(() => { const b = race(w); return b && b.querySelector('.odds') && b; });
  check('the window is the Map: "Map · Planet ‹id›"', d.title === 'Map · Planet 2-8812', d.title);
  check('the readout shows during a raid', !!box && !box.classList.contains('hidden'));
  const cols = box ? Array.from(box.children).map((n) => n.className) : [];
  check('the readout is a scoreboard: you · the race · them', cols.join(',') === 'sb-l,sb-c,sb-r', cols.join(','));
  const kids = box && box.querySelector('.sb-c') ? Array.from(box.querySelector('.sb-c').children) : [];
  check('the race leads with the gate', kids[0] && kids[0].classList.contains('hd')
    && /^Raid 2-8812 · window open · Halcyon's Command Ship offline · HP 2 of 6$/.test(text(kids[0])), text(kids[0]));
  const pl = box.querySelector('.pl');
  check('the proof: difficulty at the clock\'s age against the live shield', /proof · difficulty 16\b/.test(text(pl)), text(pl));
  check('…and a done range, never a point or a percent', /done ~2,591,381–2,591,383 · in ~58–69 s/.test(text(pl)) && !/%/.test(text(box)), text(pl));
  const bar = box.querySelector('.pr');
  check('the raid clock is an image, never a progressbar', bar && bar.getAttribute('role') === 'img'
    && !box.querySelector('[role=progressbar]'));
  check('…named with its blocks and the done range', bar && bar.getAttribute('aria-label')
    === 'Raid clock 16 of 29 blocks; proof done between blocks 2,591,381 and 2,591,383', bar && bar.getAttribute('aria-label'));
  check('…and prints "16 of 29 blocks"', /16 of 29 blocks/.test(text(bar)));
  check('Net from the Simulator\'s runs, on the proof line', /Net ~2,340 α/.test(text(pl)), text(pl));
  const pill = box.querySelector('.pill');
  check('the threat names what races: his Command Ship can reactivate', pill && pill.classList.contains('them')
    && /Halcyon's Command Ship can reactivate · charge 5 of 5/.test(text(pill)), text(pill));
  const odds = box.querySelector('.odds');
  check('odds from SimRaid: proof lands first in 12 of 20', text(odds) === 'proof lands first in 12 of 20', text(odds));
  check('…the headline comes straight after the gate', kids[1] === odds);
  check('the lever is not in the scoreboard', !box.querySelector('.lev'));
  const mv = move(w);
  check('your move is the bar under the board, shown', mv && !mv.classList.contains('hidden')
    && mv.compareDocumentPosition(d.getElementById('rv-stage')) === w.Node.DOCUMENT_POSITION_PRECEDING);
  const lev = mv && mv.querySelector('.lev');
  const btn = lev && lev.querySelector('.sui-screen-btn');
  check('the lock is the filled lever (an SUI button)', btn && btn.classList.contains('sui-mod-primary'));
  check('…its plan names target, shooter, HP and the battery it empties',
    btn && text(btn).startsWith('Attack Command Ship 5-33138 · Starfighter 2, 5-40212 · HP 2' + NB + '→' + NB + '0 · charge Tollan-3 5' + NB + '→' + NB + '0'), text(btn));
  check('…priced right after it: locks the window, 12 → 20 of 20, Net',
    /locks the window · lands first 12 → 20 of 20 · Net ~2,340 → ~3,780 α/.test(text(lev)), text(lev));
  check('no Call off without a way to sign it from this window', !/Call off/.test(both(w)));
  const L = box.querySelector('.sb-l'), R = box.querySelector('.sb-r');
  const sideLines = (n) => Array.from(n.children).map(text).join(' / ');
  check('the sides name you and them once, with each battery', sideLines(L) === 'You · Tollan-3 / charge 5 of 5' && sideLines(R) === 'Them · Halcyon / charge 5 of 5', sideLines(L) + ' | ' + sideLines(R));

  // The grid
  const map = d.getElementById('rv-map');
  check('the map is one role=grid', map.getAttribute('role') === 'grid');
  check('…named with the owner\'s battery once', map.getAttribute('aria-label') === 'Map · Planet 2-8812; Tollan-3 charge 5 of 5; Halcyon charge 5 of 5',
    map.getAttribute('aria-label'));
  const rows = Array.from(map.querySelectorAll('[role=row]')).map((r) => r.getAttribute('aria-label'));
  check('four bands always, a row each, top to bottom', rows.join(',') === 'Space,Air,Land,Water', rows.join(','));
  const land = map.querySelector('.rv-amb.fold.land');
  check('a band the raid can\'t reach folds (Tollan-3 reaches space)', !!land && !!map.querySelector('.rv-amb.fold.water'));
  check('…one strip of its structs as text with HP', /Land/.test(text(land)) && /Extractor HP 6 of 6 · Refinery HP 6 of 6/.test(text(land)), text(land));
  const foldCells = land ? land.querySelectorAll('[role=gridcell]') : [];
  check('…each a gridcell named with the slot template', foldCells.length === 2
    && foldCells[0].getAttribute('aria-label') === 'Extractor, 5-33141, Halcyon\'s, Land, HP 6 of 6, guarded by Frigate', foldCells[0] && foldCells[0].getAttribute('aria-label'));
  check('…and the folded structs are not mounted on tiles', !d.getElementById(w.RaidView.domId('slot', '5-33141')));
  check('the space band keeps the game\'s tiles', !!map.querySelector('.rv-amb.space .rv-cell'));
  const slot = (id) => d.getElementById(w.RaidView.domId('slot', id));
  check('a slot\'s name is the one template', slot('5-33138').getAttribute('aria-label') === 'Command Ship, 5-33138, Halcyon\'s, Space, offline, HP 2 of 6',
    slot('5-33138').getAttribute('aria-label'));
  check('…"guards" for a guard', /Starfighter 1, 5-40211, yours, Space, HP 1 of 3, guards Command Ship/.test(slot('5-40211').getAttribute('aria-label')),
    slot('5-40211').getAttribute('aria-label'));
  check('…and the shooter says so', /Attack’s shooter$/.test(slot('5-40212').getAttribute('aria-label')), slot('5-40212').getAttribute('aria-label'));
  const fighter = slot('5-40213');
  fighter.focus();
  const power = (before, after) => w.RaidView._applyDelta({generation:w.RaidView._state.generation,
    category:'struct_status',detail:{struct_id:'5-40213',status_old:before,status:after}});
  power(7, 3);
  check('powering off updates the focused tile immediately', fighter.getAttribute('aria-label').includes('offline') && d.activeElement === fighter);
  power(3, 7);
  check('powering back on clears offline on the same tile', !fighter.getAttribute('aria-label').includes('offline') && d.activeElement === fighter);
  const foldedHP = health => w.RaidView._applyDelta({generation:w.RaidView._state.generation,
    category:'struct_health',detail:{struct_id:'5-33141',health}});
  foldedHP(4);
  check('a folded row reports the same streamed health in text and its accessible name',
    foldCells[0].textContent.includes('HP 4 of 6') && foldCells[0].getAttribute('aria-label').includes('HP 4 of 6'));
  foldedHP(6);
  const chips = Array.from(map.querySelectorAll('.rv-ord')).map((c) => c.textContent + '@' + c.title).sort();
  check('ordinal chips are slot + 1 with the id on hover', chips.join(' ') === '1@5-40211 2@5-40212 3@5-40213', chips.join(' '));
  check('…a Command Ship is never numbered', !slot('5-33138').querySelector('.rv-ord') && !slot('5-40210').querySelector('.rv-ord'));
  check('one mark for the lever\'s shooter: its chip filled', map.querySelectorAll('.rv-ord.shoot').length === 1
    && slot('5-40212').querySelector('.rv-ord.shoot'));
  const stops = map.querySelectorAll('[role=gridcell][tabindex="0"]');
  check('one tab stop on the grid', stops.length === 1, String(stops.length));
  const first = stops[0];
  first.focus();
  first.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  const moved = d.activeElement;
  check('→ moves within the band', moved !== first && moved.getAttribute('role') === 'gridcell' && moved.getAttribute('tabindex') === '0');
  moved.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  check('↓ moves to the next band in drawn order', d.activeElement.closest('[role=row]').getAttribute('aria-label') === 'Air'
    || d.activeElement.closest('[role=row]').getAttribute('aria-label') === 'Land', d.activeElement.closest('[role=row]').getAttribute('aria-label'));
  slot('5-40213').focus();
  slot('5-40213').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  check('Enter selects the slot for the toolbar', w.RaidView._state.selectedId === '5-40213'
    && slot('5-40213').getAttribute('aria-selected') === 'true');
  slot('5-40213').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  check('…one key, one effect: Enter again keeps it', w.RaidView._state.selectedId === '5-40213');
  check('…and only the selected slot is aria-selected', map.querySelectorAll('[aria-selected=true]').length === 1);
  slot('5-40213').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true }));
  await sleep(50);
  const dos = w.__HARNESS_CALLS__.filter((c) => c.cmd === 'mcp_dossier_window').pop();
  check('⇧↵ opens its Dossier', dos && dos.args.kind === 'struct' && dos.args.id === '5-40213');
  d.body.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true }));
  await sleep(50);
  const shot = w.__HARNESS_CALLS__.filter((c) => c.cmd === 'mcp_struct_act').pop();
  check('⌘↵ signs the filled lever: one shot', shot && shot.args.action === 'attack' && shot.args.player === '1-4219' && shot.args.exactPlayer === true
    && shot.args.args.attacker_id === '5-40212' && shot.args.args.target_id === '5-33138', JSON.stringify(shot && shot.args));

  // No invented numbers: without prices there is no Net and no lever.
  const ext = w.RaidMap._ext;
  const prices = ext.prices;
  ext.prices = null;
  w.RaidMap.render();
  check('without board prices: no Net and no lever', !/Net/.test(both(w)) && !w.document.querySelector('#rv-race .lev, #rv-move .lev'), both(w));
  check('…the odds stay (they need no price)', /12 of 20/.test(text(race(w).querySelector('.odds'))));
  ext.prices = prices;

  // 2,591,375 (B7:1b): the odds swing, said as a change.
  const M = w.__MAP_FIXTURE__;
  apply(w, M.snapshot('2591375'));
  const o375 = race(w).querySelector('.odds');
  check('375: the odds change is words, gold-edged: "3 of 20 · was 12"', o375.classList.contains('chg') && text(o375) === 'proof lands first in 3 of 20 · was 12', text(o375));
  check('375: difficulty 11, done ~2,591,381–2,591,383 in ~32–42 s', /difficulty 11 · done ~2,591,381–2,591,383 · in ~32–42 s/.test(text(race(w))), text(race(w).querySelector('.pl')));
  check('375: the change is announced politely', /3 of 20/.test(d.getElementById('rv-race-live').textContent)
    && d.getElementById('rv-race-live').getAttribute('aria-live') === 'polite');

  // 2,591,376 (B7:1c): locked.
  apply(w, M.snapshot('2591376'));
  check('376: the gate says window locked', /^Raid 2-8812 · window locked$/.test(text(race(w).querySelector('.hd'))), text(race(w).querySelector('.hd')));
  check('376: lands first in 20 of 20', /^lands first in 20 of 20/.test(text(race(w).querySelector('.odds'))), text(race(w).querySelector('.odds')));
  check('376: no lever on a locked window', !w.document.querySelector('#rv-race .lev, #rv-move .lev') && move(w).classList.contains('hidden'));

  // 2,591,382 (B7:1d): landed.
  const end = M.snapshot('2591376');
  Object.assign(end, { height: 2591382, raid_status: 'raidSuccessful', raiding_fleet: null, raider_id: null, raider_name: null, stored_ore: 0 });
  end.structs = end.structs.filter((s) => s.side !== 'attacker');
  apply(w, end);
  const eb = race(w);
  check('the end: a band, no bar', eb.classList.contains('end') && text(eb.querySelector('.band')) === 'Raid landed' && !eb.querySelector('.pr'), text(eb));
  // r24 6A (P1:1 = S2:4): the head names the block, raider and fleet; ore is ore (never
  // priced in α, CANON r6), the kill says what it means, focus lands on After action ›.
  check('…head names object, outcome, block, raider and fleet', text(eb.querySelector('.hd')) === 'Raid 2-8812 · landed · block 2,591,382 · Tollan-3 · fleet 9-4219 home · lost none', text(eb.querySelector('.hd')));
  const lines = Array.from(eb.querySelectorAll('.odds')).map(text);
  check('…the take as ore, his store emptied, his loss beside it (no α, no Net)', lines[0] === '3,900 ore taken · his store emptied · Halcyon −3,900' && !/α|Net/.test(text(eb)), lines[0]);
  check('…the kill is a headline: `he can\'t shut the window`', lines[1] === 'Halcyon\'s Command Ship destroyed · he can\'t shut the window · lost none', lines[1]);
  check('…`After action ›` closes the band; his own act has its own group', !!eb.querySelector('a.door[data-after="2-8812"]') && !!eb.querySelector('[role=group][aria-label="His own act"]'));
  check('…and the fold is the raid\'s: Land still folds at the end', !!d.querySelector('#rv-map .rv-amb.fold.land'));
}

// ── Spectator (B7:2) ────────────────────────────────────────────────────────
{
  const w = await load('planet=2-8812&fixture=map&seat=spectator');
  // r24 6C (S2:3, CANON r8–r10): a spectator sees no odds and no proof line,
  // only the raid clock (block_start_raid is public chain state).
  const box = await until(() => { const b = race(w); return b && b.querySelector('.rv-clock') && b; });
  check('spectator: neutral readout', box && box.classList.contains('ntr') && w.document.getElementById('rv-map').classList.contains('ntr'));
  check('…the same gate, and the raid clock where the odds were', /window open/.test(text(box.querySelector('.hd'))) && !box.querySelector('.odds')
    && /^raid clock · \d+ blocks$/.test(text(box.querySelector('.rv-clock'))), text(box && box.querySelector('.rv-clock')));
  check('…a plain threat pill', box.querySelector('.pill') && !box.querySelector('.pill.them'));
  check('…no Net and no lever', !/Net/.test(both(w)) && !w.document.querySelector('.lev') && move(w).classList.contains('hidden'));
  check('…no done range it cannot know (the raider\'s hash rate)', !/done/.test(text(box)) && !box.querySelector('.pr'));
  check('…ATK/DEF side words', /^Defender · Halcyon/.test(text(box.querySelector('.sb-l'))) && /^Attacker · Tollan-3/.test(text(box.querySelector('.sb-r'))));
  // Player words stay text.
  const s = w.__MAP_FIXTURE__.snapshot('2591370');
  s.owner_name = '<b id="x">Halcyon</b>';
  apply(w, s);
  check('player names are escaped', !w.document.getElementById('x') && /<b id="x">Halcyon<\/b>/.test(text(race(w))), text(race(w).querySelector('.hd')));
}

// ── Defender seat (B7:5) ────────────────────────────────────────────────────
{
  const w = await load('planet=2-4410&fixture=map&seat=defender');
  const box = await until(() => { const b = race(w); return b && b.querySelector('.odds') && b; });
  check('defender: "Raid on us" leads with the gate', /^Raid on us · shields up · your Command Ship online · on station$/.test(text(box.querySelector('.hd'))), text(box && box.querySelector('.hd')));
  check('…no proof line and no bar while shields are up', !box.querySelector('.pl') && !box.querySelector('.pr'));
  check('…the raid\'s odds in the defender\'s words', /^the raid lands in \d+ of 20$/.test(text(box.querySelector('.odds'))), text(box.querySelector('.odds')));
  const mvd = move(w);
  const btn = mvd.querySelector('.lev .sui-screen-btn');
  check('…the shot lever waits dim for charge (aria-disabled, never disabled)', btn && btn.classList.contains('sui-mod-disabled')
    && btn.getAttribute('aria-disabled') === 'true' && !btn.disabled);
  check('…its plan: Response\'s target, your Starfighter, the battery it will have', btn
    && text(btn) === 'Attack Command Ship 5-3185 · Starfighter 5-9040 · HP 4' + NB + '→' + NB + '2 · charge Vesk 3' + NB + '→' + NB + '0', text(btn));
  check('…the wait in time, and Response on auto', /at 2,591,404 · in ~16 s · or Response fires it by ~2,591,407/.test(text(mvd.querySelector('.lev'))), text(mvd.querySelector('.lev')));
  check('…an auto seat prints no waiting line', !/waiting/.test(both(w)));
  check('…the counter it draws, under the move', Array.from(mvd.querySelectorAll('.s2')).some((n) => text(n) === 'countered · Starfighter HP 3' + NB + '→' + NB + '1'));
  check('…no Call off for a defender', !/Call off/.test(both(w)));
  check('…Kestrin reaches space only: Land folds', !!w.document.querySelector('#rv-map .rv-amb.fold.land'));
  check('…the map names both batteries', w.document.getElementById('rv-map').getAttribute('aria-label') === 'Map · Planet 2-4410; Vesk charge 0 of 5; Kestrin charge 5 of 5',
    w.document.getElementById('rv-map').getAttribute('aria-label'));
  w.document.body.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true }));
  await sleep(50);
  check('…⌘↵ does not sign a dim lever', !w.__HARNESS_CALLS__.some((c) => c.cmd === 'mcp_struct_act'));
}

// ── Opens on the structs (redesign D) ────────────────────────────────────────
// jsdom has no layout, so the geometry is stubbed: a 300 px view over a
// 1,600 px board whose occupied cells sit at 900–1,000 px.
{
  const w = await load('planet=2-4410&fixture=map&seat=defender');
  const d = w.document;
  await until(() => d.querySelector('#rv-map [role=gridcell][data-sid]'));
  const sc = d.getElementById('rv-scroll');
  const fixed = (k, v) => Object.defineProperty(sc, k, { configurable: true, get: () => v });
  fixed('clientHeight', 300); fixed('clientWidth', 600); fixed('scrollHeight', 1600); fixed('scrollWidth', 600);
  let top = 0, left = 0;
  Object.defineProperty(sc, 'scrollTop', { configurable: true, get: () => top, set: (v) => { top = v; } });
  Object.defineProperty(sc, 'scrollLeft', { configurable: true, get: () => left, set: (v) => { left = v; } });
  sc.getBoundingClientRect = () => ({ top: 0, left: 0, bottom: 300, right: 600, width: 600, height: 300 });
  const cells = Array.from(d.querySelectorAll('#rv-map [role=gridcell][data-sid]')).filter((c) => !c.closest('.rv-fold'));
  // Rects move with the scroll, as real layout does.
  cells.forEach((c) => { c.getBoundingClientRect = () => ({ top: 900 - top, bottom: 1000 - top, left: 100 - left, right: 200 - left, width: 100, height: 100 }); });
  check('the occupied cells are known (not folded)', cells.length > 0, cells.length);
  w.RaidView._focusOnOpen();
  await sleep(60);   // its second pass settles on the next frame
  check('on open the view centres the occupied cells, not the board\'s sky', top === 800 && left === 0, top + ',' + left);
  top = 0;
  w.RaidView._applySnapshot({ generation: w.RaidView._state.generation, snapshot: w.RaidView._state.snapshot });
  await sleep(60);
  check('…once: a later snapshot leaves where you scrolled', top === 0, String(top));
}

// ── `+N` (a full cell) ──────────────────────────────────────────────────────
{
  const w = await load('planet=2-8812&fixture=map&more=1');
  const d = w.document;
  const more = await until(() => d.querySelector('#rv-map .rv-more'));
  check('+N: structs with no tile become one cell', more && text(more) === '+2' && more.getAttribute('role') === 'gridcell');
  check('…named with what it holds', more && /^2 more structs · Space attacker fleet: Starfighter 5, 5-40215; Starfighter 6, 5-40216$/.test(more.getAttribute('aria-label')), more && more.getAttribute('aria-label'));
  check('…no "no free tile" notice beside it', !/no free tile/.test(d.getElementById('rv-note').textContent));
  more.focus();
  more.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  const row = d.querySelector('#rv-map .rv-more-row');
  const extra = row.querySelector('[data-sid="5-40216"]');
  w.RaidView._applyDelta({generation:w.RaidView._state.generation,category:'struct_health',detail:{struct_id:'5-40216',health:1}});
  check('an expanded fleet tile keeps its health segments and name in sync',
    extra.querySelectorAll('.rv-seg.on').length === 1 && extra.getAttribute('aria-label').includes('HP 1 of 3'));
  check('Enter opens the cell in flow, after the band\'s rows', row && row.parentNode.classList.contains('space')
    && row.querySelectorAll('[role=gridcell]').length === 2);
  const opened = d.querySelector('#rv-map .rv-more');
  check('…the open cell reads ▴ and is expanded', text(opened) === '▴' && opened.getAttribute('aria-expanded') === 'true'
    && /^Hide 2: Starfighter 5, Starfighter 6$/.test(opened.getAttribute('aria-label')));
  check('…each hidden slot keeps pips, sprite and chip', row && row.querySelectorAll('.rv-seg').length === 6 && row.querySelectorAll('img').length === 2
    && Array.from(row.querySelectorAll('.rv-ord')).map((c) => c.textContent).join(',') === '5,6');
  d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check('Esc collapses it, focus back on +N', !d.querySelector('#rv-map .rv-more-row') && d.activeElement.classList.contains('rv-more'));
}

// Spectator can hand a selected Struct to either a fresh map or the current window.
{
  const w = await load('planet=2-8812&fixture=map&more=1#struct=5-40216');
  const d = w.document, view = w.RaidView;
  function focused(id) {
    return view._state.selectedId === id && d.activeElement.getAttribute('data-sid') === id
      && d.activeElement.getAttribute('aria-selected') === 'true';
  }
  check('opening a linked overflow unit expands its group and focuses its own cell', focused('5-40216'), [view._state.selectedId, d.activeElement.tagName, d.activeElement.getAttribute('data-sid'), d.querySelector('.rv-more')?.getAttribute('aria-expanded')].join('/'));
  check('the action bar belongs to the linked Starfighter',
    !!d.querySelector('[data-action][data-struct="5-40216"]'));
  view.showStruct('5-33141');
  check('an open map reveals a folded unit', focused('5-33141'));
  view.showStruct('5-33141');
  check('opening the same Struct twice keeps it selected', focused('5-33141'));
  view.showStruct('2-8812');
  check('a different kind of object leaves selection intact', focused('5-33141'));
  view.showStruct('5-999999');
  check('a departed Struct clears the old selection and explains why',
    !view._state.selectedId && text(d.getElementById('rv-note')).includes('5-999999 is no longer on this map'));
  w.close();
}

// ── No raid: no readout, the board as the game draws it ─────────────────────
{
  const w = await load('planet=2-1');
  await sleep(300);
  check('no raid: the readout stays hidden', race(w).classList.contains('hidden'));
  const rows = Array.from(w.document.querySelectorAll('#rv-map [role=row]')).map((r) => r.getAttribute('aria-label'));
  check('…and the four bands are still rows of one grid', rows.join(',') === 'Space,Air,Land,Water', rows.join(','));
  check('…nothing folds without a raid', !w.document.querySelector('#rv-map .fold'));
}

console.log(failures ? `\n${failures} failing check(s)` : '\nall checks passed');
process.exit(failures ? 1 : 0);
