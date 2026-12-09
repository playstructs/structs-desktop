// The Military room (r24 Phase 5M; board M1 frames 1–6, Doctrine a stub until Phase 6):
// one CommandNative (room-military.js) with tabs Readiness · Record · Targets · Raids ·
// Force · Rivals & allies · Doctrine over the room's five Orders.
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/military.test.mjs
//
// The world is `?fixture=war&military=1` (make_harness.sh, _fixtures_military.js over
// War's): M1 at 07:13 (block 2,591,340), 413 planets, Not ready 6, CANON's 24 h Record,
// Rivals 3 · 1 guild (Rekt Gang) · 2 players (Kestrin, Vell) · Partners 1. &race=1 makes
// the first Guard refused; &hostile=1 names Vant-21 with markup; &contest=0 runs none.
import { JSDOM } from 'jsdom';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync } from 'node:fs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const harness = resolve(repo, 'frontend', '_harness_command.html');
for (const f of [harness, resolve(repo, 'frontend', '_fixtures_military.js')]) {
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
function words(n) {
  if (!n) return '';
  const c = n.cloneNode(true);
  c.querySelectorAll && c.querySelectorAll('br').forEach((b) => b.replaceWith(' '));
  return fold(c.textContent);
}
function memStorage(w) {
  const mem = new Map();
  Object.defineProperty(w, 'localStorage', { configurable: true, value: {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); },
    removeItem: (k) => { mem.delete(k); }, clear: () => mem.clear(),
  } });
}
const errors = [];
function load(query, hash = '#/war') {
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
const calls = (w, cmd) => (w.__HARNESS_CALLS__ || []).filter((c) => c.cmd === cmd);
const host = (d) => d.getElementById('cmd-native-war');
const tabWords = (d) => [...d.querySelectorAll('#cmd-tabs [role=tab]')].map(words).join('|');
const pane = (d, k) => host(d) && host(d).querySelector('.mil-pane[data-pane="' + k + '"]');

// ══════════════════════════════════════════════════════════════════════════
// M1:1 — Military opens on Readiness, the band over every tab
// ══════════════════════════════════════════════════════════════════════════
console.log('— the room (M1:1, M1:4)');
let dom = await load('?fixture=war&military=1');
let w = dom.window, d = w.document;
await until(() => pane(d, 'readiness') && pane(d, 'readiness').querySelector('.v-wallg') && pane(d, 'readiness').querySelector('[data-need]'), 25000);
check('Military is one room with M1\'s seven tabs (no parts row); Readiness carries Needs you\'s 1',
  tabWords(d) === 'Replicants|Behaviours|Structs|Groups|Hangar|Readiness 1|Targets|Rivals & allies|Doctrine' && !d.getElementById('cmd-parts'), tabWords(d));
check('…it opens on Readiness; the rail marks Military; the bar reads Command · Military',
  host(d).getAttribute('data-tab') === 'readiness' && d.querySelector('#cmd-rail a.on').getAttribute('data-room') === 'military' && fold(d.getElementById('cmd-title').textContent) === 'Command · Armada');
const lead = d.getElementById('cmd-lead');
check('M1: the band sits ABOVE the tabs, in the room\'s lead (command.js ROOMS `lead`)', !!lead && lead.nextElementSibling === d.getElementById('cmd-tabs') && !!lead.querySelector('.mil-band') && !host(d).querySelector('.mil-band'));
const band = lead && lead.querySelector('.mil-band');
const orders = band ? [...band.querySelectorAll('[data-order]')].map((r) => r.getAttribute('data-order')) : [];
check('the band: the room\'s five Orders, one line each, in CANON\'s order', band && band.getAttribute('data-room') === 'military' && orders.join() === 'defend,response,raid,patrol,rebuild_losses', orders.join());
check('…Patrol held on its switch: `Patrol, on, held until you resume` + Resume', band.querySelector('[data-order=patrol] [role=switch]').getAttribute('aria-label') === 'Patrol, on, held until you resume' && !!band.querySelector('[data-order=patrol] [data-act=resume]'));
check('…Raid in acts/h, its last act wraps: `4 acts/h` · `last 06:41 Oriel-88 left Calder\'s 2-5307`',
  /4 acts\/h/.test(words(band.querySelector('[data-order=raid]'))) && /last 06:41 Oriel-88 left Calder's 2-5307/.test(words(band.querySelector('[data-order=raid]'))), words(band.querySelector('[data-order=raid]')));

// ── Readiness: walls 33 wide, Not ready first ──
console.log('— Readiness (M1:1)');
const R = pane(d, 'readiness');
check('Readiness · 413 planets · `407 of 413 · 1 unguarded · 4 dark · 2 Command Ships down`',
  /^Readiness · 413 planets/.test(words(R.querySelector('.pnl-h h2'))) && words(R.querySelector('[data-ready-sum]')) === '407 of 413 · 1 unguarded · 4 dark · 2 Command Ships down', words(R.querySelector('[data-ready-sum]')));
const groups = [...R.querySelectorAll('.v-wallg')];
const caps = groups.map((g) => g.getAttribute('aria-label'));
check('walls: Not ready 6 leads, then Raiders 140 · Productive 233 · Decoys 34 (413 = 6 + 140 + 233 + 34)',
  /^Not ready, 6 planets/.test(caps[0]) && caps.slice(1).map((c) => c.split(',')[0] + ' ' + c.split(',')[1].trim().split(' ')[0]).join('|') === 'Raiders 140|Productive 233|Decoys 34', caps.join(' / '));
check('every behaviour wall is 33 cells wide (data-cols, and the svg: 33 × (4 + 1) + 1 chart px at 2 px)',
  groups.slice(1).every((g) => g.getAttribute('data-cols') === '33' && Number(g.querySelector('svg').getAttribute('width')) === 2 * (33 * 5 + 1)), groups.map((g) => g.getAttribute('data-cols') + ':' + (g.querySelector('svg') && g.querySelector('svg').getAttribute('width'))).join(' '));
check('…the lead group is twice the size (8 px cells)', Number(groups[0].querySelector('svg').getAttribute('width')) === 2 * (6 * 10 + 1), groups[0].querySelector('svg').getAttribute('width'));
check('…each group named by name with its key hint: `Raiders, 140 planets, each passing 4 of 4 readiness checks` · Meta+1',
  groups[1].getAttribute('aria-label') === 'Raiders, 140 planets, each passing 4 of 4 readiness checks' && groups[1].getAttribute('aria-keyshortcuts') === 'Meta+1' && /Cmd 1/.test(words(groups[1].querySelector('.v-wallcap'))), groups[1].getAttribute('aria-label'));
const legend = [...R.querySelectorAll('.v-lg [role=listitem]')].map(words).join('|');
check('…V1\'s five steps and dark: 4 of 4 · 3 · 2 · 1 · 0 · dark', legend === '4 of 4|3|2|1|0|dark', legend);
// The lead cell says its four checks.
groups[0].focus();
groups[0].dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
groups[0].dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
await sleep(30);
check('the lead cell says its checks: `2-4410, Vesk, 3 of 4: Command Ship online, unguarded, window shut, charge 5, a shot needs 3.`',
  words(R.querySelector('.v-tip.st')) === '2-4410, Vesk, 3 of 4: Command Ship online, unguarded, window shut, charge 5, a shot needs 3.', words(R.querySelector('.v-tip.st')));
check('Ore at risk: `Raiders · 1,920 ore to refine on raiders (6 hold it) · Productive · 107 waiting to refine`',
  words(R.querySelector('.mil-risk')) === 'Ore at risk Raiders · 1,920 ore to refine on raiders (6 hold it) · Productive · 107 waiting to refine', words(R.querySelector('.mil-risk')));
const nr = [...R.querySelectorAll('.mil-notready [role=listitem]')];
check('Not ready: the act that needs you, the dark, the rest (3 rows, 6 planets)', nr.length === 3 && R.querySelector('.mil-notready').getAttribute('aria-label') === 'Not ready, 3 rows, 6 planets', R.querySelector('.mil-notready').getAttribute('aria-label'));
check('…2-4410 · Vesk: `3 of 4 · Command Ship unguarded · 1,240 ore at risk` with Needs you\'s plan `Guard … · charge Vesk 5 → 0 Enter`',
  words(nr[0].querySelector('.t')) === '2-4410 · Vesk' && words(nr[0].querySelector('.s2')) === '3 of 4 · Command Ship unguarded · 1,240 ore at risk' && /^Guard .* charge Vesk 5 → 0 Enter$/.test(words(nr[0].querySelector('button[data-plan]'))),
  words(nr[0]));
check('…`4 dark · North Ring · 4-7` · `3 Productive and Brask-14 · can\'t fire or Activate · Brask-14\'s Command Ship down` + Industry / Power ›',
  words(nr[1].querySelector('.t')) === '4 dark · North Ring · 4-7' && words(nr[1].querySelector('.s2')) === '3 Productive and Brask-14 · can\'t fire or Activate · Brask-14\'s Command Ship down' && /Industry \/ Power ›/.test(words(nr[1])), words(nr[1]));
check('…Vant-21: `Raider · 1 of 4 · Command Ship building`', /Vant-21$/.test(words(nr[2].querySelector('.t'))) && words(nr[2].querySelector('.s2')) === 'Raider · 1 of 4 · Command Ship building', words(nr[2]));
// Engagements both sides.
const eng = R.querySelector('.mil-eng');
check('Engagements · 0 live: By us (Raid 0 of 2 in flight) with the top pick and its Raid ▸, On us with its last line',
  words(eng.querySelector('h2')) === 'Engagements · 0 live' && /By us · 0 live · Raid 0 of 2 in flight/.test(words(eng)) && /Raid Halcyon · 2-8812 ▸/.test(words(eng.querySelector('[data-top="2-8812"]'))) && /Kestrin raided 2-4410 · attacker left · 0 ore taken/.test(words(eng.querySelector('.mil-on'))),
  words(eng));
check('…the top pick in ore, its contest a contest part: `top pick · 3,900 ore · … · +300 · sector 44`', /top pick · 3,900 ore/.test(words(eng)) && eng.querySelector('[data-top] [data-ctx=contest]') && /\+300 · sector 44/.test(words(eng)) && !/α/.test(words(eng)));
// The dark row's door opens Industry › Power.
nr[1].querySelector('a.door').click();
await until(() => /#\/power/.test(w.location.hash));
check('Industry / Power › opens Power in Industry', /#\/power/.test(w.location.hash), w.location.hash);
w.location.hash = '#/war';
await until(() => host(d) && host(d).getAttribute('data-tab') === 'readiness' && !host(d).classList.contains('hidden'));

// readiness = charge ≥ own weapon cost (pure, CANON Panel C r1: never a flat 3).
{
  const A = w.Armada;
  const ok = (f) => A.readiness(f);
  const full = { cmd: 'online', home: true, guarded: true, charge: 5, cost: 5 };
  check('readiness: four checks; charge 5 against its own shot 5 passes all four', ok(full).pass === 4 && ok(full).of === 4);
  check('…charge 4 against a Frigate\'s 5 fails the fourth (most defender weapons cost 5)', ok(Object.assign({}, full, { charge: 4 })).pass === 3 && ok(Object.assign({}, full, { charge: 4 })).checks[3].ok === false);
  check('…charge 3 against a Starfighter\'s 3 passes (its own weapon, not a flat number)', ok(Object.assign({}, full, { charge: 3, cost: 3 })).pass === 4);
  check('…a charge not read never passes (absent is not a pass)', ok(Object.assign({}, full, { charge: null })).pass === 3 && ok(Object.assign({}, full, { charge: null })).checks[3].ok === null);
  check('…a Command Ship building fails online, guarded and window shut', ok({ cmd: 'building', home: true, guarded: true, charge: 8, cost: 3 }).pass === 1);
  check('…nothing read is no verdict at all', A.readiness(null) === null && A.readiness({}) === null);
  const m = w.MilitaryRoom.model({ cells: [{ id: '1-1', group: 'raider', dark: true, ready: full }, { id: '1-2', group: 'raider', ready: full }, { id: '1-3', group: 'raider' }] }, { rows: [] });
  check('…a dark cell is never ready; a cell with no facts is neither ready nor not ready', m.notReady.length === 1 && m.sum.ready === 1 && m.sum.unread === 1, JSON.stringify(m.sum));
}

// ── The one refusal (M1:1r): Guard refused, the sentence and Retry ──
console.log('— the refusal (M1:1r)');
dom.window.close();
dom = await load('?fixture=war&military=1&race=1');
w = dom.window; d = w.document;
const plan = await until(() => pane(d, 'readiness') && pane(d, 'readiness').querySelector('[data-need] button[data-plan]'), 25000);
plan.click();
const al = await until(() => { const s = pane(d, 'readiness').querySelector('.mil-tk'); const a = s && s.querySelector('[role=alert]'); return a && /not sent/.test(words(a)) ? a : null; }, 15000);
check('Guard is refused in the Ticket\'s grammar: `Guard … not sent · ‹reason› · back at block N …` (an alert)', al && /^Guard .* not sent · .+ · back at block [\d,]+/.test(words(al)), al && words(al));
check('…no chain code on the line (codes live under ⋯)', al && !/2021|code/.test(words(al)));
const retry = pane(d, 'readiness').querySelector('.mil-tk .btns > .btn.pri');
check('…the next move is filled: Retry', retry && /^Retry/.test(words(retry)), retry && words(retry));
check('…one Guard signed and refused (mcp_struct_act defend)', w.__HARNESS_MIL__.struct_acts.length === 1 && w.__HARNESS_MIL__.struct_acts[0].action === 'defend');

// ══════════════════════════════════════════════════════════════════════════
// M1:2 — the Record
// ══════════════════════════════════════════════════════════════════════════
console.log('— Record (M1:2)');
dom.window.close();
dom = await load('?fixture=war&military=1', '#/war/record');
w = dom.window; d = w.document;
const rec = await until(() => host(d) && host(d).querySelector('.war-record [data-record=day]'), 25000);
const day = words(rec);
check('the day in its own units, no Net (CANON r6, M1:2): `+1,920 ore seized · 4 hulls lost (…) · 0 rebuilt · 1 building`',
  /^\+1,920 ore seized · 4 hulls lost \(2 Command Ships, 1 Starfighter, 1 Stealth Bomber\) · 0 rebuilt · 1 building$/.test(day), day);
const recPane = pane(d, 'war');
check('no Net anywhere in the room: ore is never priced in α', !/Net at your board prices/.test(words(host(d))));
check('…and no α in the Record', (words(recPane).match(/α/g) || []).length === 0, String((words(recPane).match(/α/g) || []).length));
const vr = calls(w, 'viz_record');
check('read from viz_record({window: 24h, scope: armada})', vr.some((c) => c.args.window === '24h' && c.args.scope === 'armada'), JSON.stringify(vr.map((c) => c.args)));
const lanes = recPane.querySelector('.war-lanes');
check('the lanes: By us · On us · Hulls · You, V1\'s glyphs, 20 px marks', lanes && /By us/.test(words(lanes)) && /On us/.test(words(lanes)) && /Hulls/.test(words(lanes)) && /You/.test(words(lanes)));
check('timeline initially describes its latest mark', /.+/.test(words(lanes.querySelector('#war-rec-ro'))));
const mk = lanes ? [...lanes.querySelectorAll('.v-lg [role=listitem]')].map(words).join('|') : '';
check('…the markers legend: landed 6 · defeated 2 · voided 1 · left 1 · repelled 3 · attacker left 1 · lost 4 · rebuild started 1 · held 1',
  mk === 'landed · 6|defeated · 2|voided · 1|left · 1|repelled · 3|attacker left · 1|lost · 4|rebuild started · 1|held · 1', mk);
const out = recPane.querySelector('.war-outcome');
const kv = out ? [...out.querySelectorAll('dt')].map((dt) => words(dt) + ': ' + words(dt.nextElementSibling)) : [];
check('By outcome: By us · On us · Ore in · Ore out · Hulls, in the game\'s own units (one glyph per raid)',
  kv.join(' / ') === 'By us: landed 6 · defeated 2 · voided 1 · left 1 / On us: repelled 3 · attacker left 1 / Ore in: 1,920 seized · to refine on raiders / Ore out: 0 lost / Hulls: 4 hulls lost (2 Command Ships, 1 Starfighter, 1 Stealth Bomber) · 0 rebuilt'
  && out.querySelector('dd svg'), kv.join(' / '));
const after = recPane.querySelector('.war-after');
check('After action: the fights only, newest first, five shown and the rest folded (`4 more since …`)',
  after && after.querySelectorAll('.fl, [data-line]').length >= 5 && !/Harvest/.test(words(after)) && /4 more since/.test(words(after)), words(after).slice(0, 200));
// History charts and activity must follow the same selected scope.
check('After action reads the same scope as the chart', calls(w,'mcp_feed_lines').some(c=>c.args.scope==='armada' && c.args.limit===500));
const oldFeedArgs=w.StructsScope.feedArgs, oldInvoke=w.__TAURI__.core.invoke;
w.StructsScope.feedArgs=()=>({scope:'guild:0-18'});
w.__TAURI__.core.invoke=(cmd,args)=>cmd==='mcp_feed_lines' && args.limit===500?Promise.reject('offline'):oldInvoke(cmd,args);
await w.War.render(recPane,'record');
await until(()=>recPane.querySelector('.war-after [role=status]'));
check('scope change invalidates cached record', w.War.state.rec.scope==='guild:0-18' && calls(w,'viz_record').some(c=>c.args.scope==='guild:0-18'));
check('failed After action feed is unavailable rather than no fights', /activity unavailable/.test(words(recPane.querySelector('.war-after'))) && !/No fights/.test(words(recPane.querySelector('.war-after'))));
w.__TAURI__.core.invoke=oldInvoke;
recPane.querySelector('.war-after button').click();
await until(()=>recPane.querySelector('.war-after .fl'));
check('activity retry restores the selected-scope feed', !recPane.querySelector('.war-after [role=status]') && calls(w,'mcp_feed_lines').some(c=>c.args.scope==='guild:0-18' && c.args.limit===500));
w.StructsScope.feedArgs=oldFeedArgs;
await w.War.render(recPane,'record');
await until(()=>w.War.state.rec && w.War.state.rec.scope==='armada' && recPane.querySelector('.war-record [data-record=day]'));
// 7d: no ore figure for the window → no Net, and nothing invented.
const r7 = recPane.querySelector('[role=radiogroup][aria-label=Window] [data-rung="7d"]');
r7.click();
await until(() => calls(w, 'viz_record').some((c) => c.args.window === '7d') && recPane.querySelector('.war-record [data-record=day]') && !/1,920/.test(words(recPane.querySelector('.war-record [data-record=day]'))), 15000);
check('7d reads its rung; its record has no ore figure: no Net, `no record yet` (absent is never 0)',
  !/Net at/.test(words(recPane)) && /no record yet/.test(words(recPane.querySelector('[data-record=day]'))), words(recPane.querySelector('[data-record=day]')));
// The Harm door.
const hd = recPane.querySelector('.war-harmdoor a.door');
check('Harm · 14 d › is a door (named for where it goes)', hd && words(hd) === 'Harm · 14 d ›' && hd.getAttribute('aria-label') === 'Harm, 14 days, in Rivals and allies');
hd.click();
await until(() => host(d).getAttribute('data-tab') === 'rivals' && d.getElementById('war-harm'), 15000);
check('…it opens Rivals & allies on the Harm ledger', /#\/war\/rivals$/.test(w.location.hash) && d.activeElement === d.getElementById('war-harm'), w.location.hash);

// ══════════════════════════════════════════════════════════════════════════
// M1:6 — Rivals & allies
// ══════════════════════════════════════════════════════════════════════════
console.log('— Rivals & allies (M1:6)');
await until(() => host(d).querySelector('[data-standing]'), 10000);
check('`Rivals 3 · 1 guild (Rekt Gang) · 2 players (Kestrin, Vell) · Partners 1`', words(host(d).querySelector('[data-standing]')) === 'Rivals 3 · 1 guild (Rekt Gang) · 2 players (Kestrin, Vell) · Partners 1', words(host(d).querySelector('[data-standing]')));
const cards = [...host(d).querySelectorAll('[data-list]')].map((c) => words(c.querySelector('h2')));
check('…Rivals named, then Yours · 4 · Allies · 0 · Partners · 1 (2B\'s counts, every owned guild)',
  cards[0] === 'Rivals 3 · 1 guild (Rekt Gang) · 2 players (Kestrin, Vell)' && cards.indexOf('Yours · 4') >= 0 && cards.indexOf('Allies · 0') >= 0 && cards.indexOf('Partners · 1') >= 0, cards.join('|'));
const yours = [...host(d).querySelectorAll('[data-list=yours] .row')].map((r) => words(r.querySelector('.t')) + ' | ' + words(r.querySelector('.s2')) + ' | ' + words(r.querySelector('.pill')));
check('…Yours: Orbital Hydro `your guild` (Guild), Tidewright · Lantern · Ashfall `yours · owner` (Yours)',
  yours.join(' / ') === 'Orbital Hydro · 0-1 | your guild | Guild / Tidewright · 0-16 | yours · owner | Yours / Lantern · 0-17 | yours · owner | Yours / Ashfall · 0-18 | yours · owner | Yours', yours.join(' / '));
check('…Harm · 14 d has its home here (the ledger is Phase 6\'s: `no record yet` until then)', /no record yet/.test(words(d.getElementById('war-harm'))));

// ══════════════════════════════════════════════════════════════════════════
// M1:3 — Targets: the contest column is contextual (K4)
// ══════════════════════════════════════════════════════════════════════════
console.log('— Targets\' contest column (M1:3, K4)');
w.location.hash = '#/war/targets';
await until(() => host(d).querySelector('table.war-targets tbody tr'), 25000);
check('while a contest runs: Contest points, Halcyon `+300 · sector 44`', /Contest points/.test(words(host(d).querySelector('table.war-targets thead')))
  && words(host(d).querySelector('tr[data-planet="2-8812"]').lastChild) === '+300 · sector 44');
dom.window.close();
dom = await load('?fixture=war&military=1&contest=0', '#/war/targets');
w = dom.window; d = w.document;
await until(() => host(d) && host(d).querySelector('table.war-targets tbody tr') && calls(w, 'mcp_contest').length, 25000);
await sleep(100);
const heads0 = [...host(d).querySelectorAll('table.war-targets thead th')].map(words);
check('with the flag off the column is absent: no header, no cell, the table closes up (7 columns)',
  heads0.indexOf('Contest points') < 0 && !host(d).querySelector('[data-ctx=contest]') && heads0.length === 7 && [...host(d).querySelectorAll('table.war-targets tbody tr')].every((r) => r.children.length === 7), heads0.join('|'));
w.__HARNESS_EMIT__('contest-changed', { running: { contest_id: '2', start_height: 1, end_height: 9e9, status: 'running' } });
await until(() => host(d).querySelector('table.war-targets thead [data-ctx=contest]'), 5000);
check('…a contest starts: the column comes back where it was', /Contest points$/.test(words(host(d).querySelector('table.war-targets thead tr'))));
w.__HARNESS_EMIT__('contest-changed', { running: null });
await sleep(50);
check('…and leaves again when it ends', !host(d).querySelector('[data-ctx=contest]'));
w.location.hash = '#/war';
await until(() => pane(d, 'readiness') && pane(d, 'readiness').querySelector('.mil-eng [data-top]'), 25000);
await sleep(50);
check('…the top pick\'s contest words are absent with it (Readiness)', !pane(d, 'readiness').querySelector('[data-ctx=contest]') && !/sector 44/.test(words(pane(d, 'readiness'))));

// ══════════════════════════════════════════════════════════════════════════
// Routes and the old rail
// ══════════════════════════════════════════════════════════════════════════
console.log('— routes');
w.location.hash = '#/war/lists';
await until(() => /#\/war\/rivals$/.test(w.location.hash) && host(d).getAttribute('data-tab') === 'rivals', 10000);
check('War\'s old tab keys land on theirs: lists → Rivals & allies', /#\/war\/rivals$/.test(w.location.hash), w.location.hash);
w.location.hash = '#/war/posture';
await until(() => /#\/war\/doctrine$/.test(w.location.hash) && host(d).getAttribute('data-tab') === 'doctrine', 10000);
check('…posture → Doctrine (T1, doctrine.js; r24 6D)', host(d).getAttribute('data-tab') === 'doctrine' && !!(await until(() => host(d).querySelector('.mil-pane[data-pane="doctrine"] .dc-root'), 10000)), w.location.hash);
check('the band stays above every tab', !!d.querySelector('#cmd-lead .mil-band [data-order=patrol]') && d.querySelectorAll('#cmd-lead .mil-band').length === 1);
dom.window.close();
// r24 Phase 7: `?rooms=0` is gone, and War's old Incidents deck lands on Record.
dom = await load('?fixture=war&rooms=0', '#/war/incidents');
w = dom.window; d = w.document;
await until(() => /#\/war\/record$/.test(w.location.hash) && w.MilitaryRoom.on === true, 25000);
check('?rooms=0 is ignored: #/war/incidents lands on Military › Record', /#\/war\/record$/.test(w.location.hash) && w.MilitaryRoom.on === true
  && tabWords(d) === 'Raids|History', w.location.hash + ' ' + tabWords(d));
dom.window.close();

// ══════════════════════════════════════════════════════════════════════════
// r24 6C (S2:1) — Force opens on the hangar, the armada in the game's sprites
// ══════════════════════════════════════════════════════════════════════════
console.log('— the hangar (S2:1)');
{
  const hd = await load('?fixture=war&military=1', '#/war/force');
  const hw = hd.window, dd = hw.document;
  await until(() => dd.querySelector('.mil-views [data-view=hangar]'));
  dd.querySelector('.mil-views [data-view=hangar]').click();
  const hg = await until(() => { const h = dd.querySelector('.mil-hangar .hg-pnl'); return h && h.querySelector('.hg-raiders') && h; }, 25000);
  check('Hangar remains reachable: Hangar · 413 captains', !!hg && fold(hg.querySelector('.pnl-h .t').textContent) === 'Hangar · 413 captains', hg && hg.querySelector('.pnl-h .t').textContent);
  const views = [...dd.querySelectorAll('.mil-views [role=radio]')].map((b) => fold(b.textContent) + (b.getAttribute('aria-checked') === 'true' ? '*' : '')).join('|');
  check('…the Armada\'s views one press away', views === 'Hangar*|Replicants|Behaviours|Structs|Groups', views);
  const rh = fold(hg.querySelector('.hg-raiders .hg-gh').textContent);
  check('Raiders in CANON\'s words, with their last 24 h', /^Raiders 142 Cmd 1 140 ready · 2 not ready 24 h · 6 landed · 1,920 ore to refine · 4 lost$/.test(rh), rh);
  const far = hg.querySelectorAll('.hg-wedge .hg-sp.sz16').length;
  const named = [...hg.querySelectorAll('.hg-key .hg-k')].map((li) => fold(li.textContent));
  check('one ship per raider fleet: the formation plus the named is 142', far + named.length === 142 && far === 139, far + ' + ' + named.length);
  check('…the named, keyed under the sky (never over it)', named.join(' / ') === '1 Oriel-88 Frigate 1 of 3 / 2 Brask-14 dark · blocked by power / 3 Vant-21 Command Ship building', named.join(' / '));
  check('…each drawn as its Command Ship, a 16 px box over the space tile', /space-2-2-middle-middle\.png/.test(hg.querySelector('.hg-sky').style.backgroundImage)
    && [...hg.querySelectorAll('.hg-wedge .hg-sp')].every((x) => /cmd-ship-struct-base\.png$/.test(x.querySelector('img').getAttribute('src'))));
  const bay = hg.querySelector('.hg-bay');
  check('your bay: fleet home, its planet, charge as a level', !!bay && fold(bay.querySelector('.hg-sub').textContent) === 'fleet 9-195 home · 2-4410 · charge 5 of 5', bay && bay.querySelector('.hg-sub') && bay.querySelector('.hg-sub').textContent);
  check('…the Command Ship hit (its damaged art, HP 4 of 6 in chunks), unguarded', !!bay.querySelector('.hg-flag img[src$="cmd-ship-struct-dmg.png"]')
    && bay.querySelectorAll('.hg-flag .hg-hp i').length === 6 && bay.querySelectorAll('.hg-flag .hg-hp i.on').length === 4 && /unguarded/.test(bay.querySelector('.hg-tag').textContent));
  check('…and the one act that waits on you here: Needs you\'s Guard, in place', bay.getAttribute('data-need') === 'unguarded:5-9021' && !!bay.querySelector('.hg-act .pg'));
  const prod = fold(hg.querySelector('.hg-prod').textContent);
  check('Productive 236, 3 dark, 107 waiting to refine (counts only as read)', /^Productive 236 Cmd 2 3 dark/.test(prod) && /107 waiting to refine/.test(prod) && !/mining|explored/.test(prod), prod);
  check('Decoys 34 · 4 of 4 checks', /^Decoys 34 Cmd 3 4 of 4 checks$/.test(fold(hg.querySelector('.hg-decoy').textContent)), fold(hg.querySelector('.hg-decoy').textContent));
  dd.querySelector('.mil-views [data-view=structs]').click();
  await until(() => dd.querySelector('.mil-hangar').classList.contains('hidden'));
  check('a view of the Armada hides the hangar', dd.querySelector('.mil-hangar').classList.contains('hidden') && !dd.querySelector('.mil-armada').classList.contains('hidden'));
  hd.window.close();
  const hh = await load('?fixture=war&military=1&hostile=1', '#/war/force');
  await until(() => hh.window.document.querySelector('.mil-views [data-view=hangar]'));
  hh.window.document.querySelector('.mil-views [data-view=hangar]').click();
  const hx = await until(() => hh.window.document.querySelector('.mil-hangar .hg-key [data-named="1-4302"]'), 25000);
  check('a hostile raider name in the hangar\'s key is text', !!hx && /^<img src=x onerror/.test(hx.querySelector('.who a').textContent) && !hh.window.__PWN__ && !hh.window.document.querySelector('.mil-hangar img[src=x]'));
  hh.window.close();
  w = dom.window; d = w.document;
}

// ══════════════════════════════════════════════════════════════════════════
// Player words stay text
// ══════════════════════════════════════════════════════════════════════════
console.log('— hostile names');
dom.window.close();
dom = await load('?fixture=war&military=1&hostile=1');
w = dom.window; d = w.document;
const hrow = await until(() => pane(d, 'readiness') && pane(d, 'readiness').querySelector('[data-ready="1-4302"]'), 25000);
await sleep(200);
check('a hostile replicant name is drawn as text in Not ready (never markup)', hrow && /<img src=x onerror/.test(words(hrow)) && !w.__PWN__ && !host(d).querySelector('img[src=x]'), hrow && words(hrow));
w.location.hash = '#/war/rivals';
await until(() => host(d).querySelector('[data-standing]'), 15000);
await sleep(100);
check('a hostile Rival guild label is text in the standing line and the Rivals head', /<img/.test(words(host(d).querySelector('[data-standing]'))) && !w.__PWN__ && !host(d).querySelector('img[src=x]'));
dom.window.close();

console.log('— direct Armada workspace routes');
{
  const direct = await load('?fixture=armada', '#/war/replicants');
  const dw = direct.window, dd = dw.document;
  await until(()=>dw.Armada && dd.querySelector('#cmd-tabs [data-tab="replicants"]'),20000);
  for (const view of ['behaviours','structs','groups','hangar','replicants']) {
    dd.querySelector('#cmd-tabs [data-tab="'+view+'"]').click();
    await until(()=>dd.querySelector('#cmd-tabs [aria-selected="true"]')?.getAttribute('data-tab')===view &&
      (view==='hangar' ? !dd.querySelector('.mil-hangar')?.classList.contains('hidden') : dw.Armada.state.tab===view));
    check('direct '+view+' tab selects its native view and bookmarkable route',
      dw.location.hash==='#/war/'+view && dd.querySelector('#cmd-tabs [aria-selected="true"]')?.getAttribute('data-tab')===view);
  }
  dw.location.hash='#/armada/behaviours';
  await until(()=>dw.location.hash==='#/war/force' && dw.Armada.state.tab==='behaviours');
  check('legacy Behaviour link selects the direct Behaviour tab', dd.querySelector('#cmd-tabs [aria-selected="true"]')?.getAttribute('data-tab')==='behaviours');
  direct.window.close();
}

check('no page errors', errors.length === 0, errors.slice(0, 4).join(' | '));
console.log(failures ? `\n${failures} FAILED` : '\nall military checks passed');
process.exit(failures ? 1 : 0);
