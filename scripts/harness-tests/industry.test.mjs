// Industry — the room (r24 Phase 5I; board I1 frames 1–7; CANON).
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/industry.test.mjs
//
// The world is `?fixture=power&industry=1` (scripts/make_harness.sh, r24 5I): the
// Power world plus CANON's Orders by room, viz_flow's day, viz_pulse's raster and
// Harvest's logged waves, viz_wall by substation and by behaviour, the roster and
// the guild purses (mcp_alpha_stores), and the guild_send Ticket (C1).
import { JSDOM } from 'jsdom';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync } from 'node:fs';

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
const tick = (ms = 40) => new Promise((r) => setTimeout(r, ms));
const fold = (s) => String(s || '').replace(/[\s ]+/g, ' ').trim();
const words = (n) => fold(n && n.textContent);
/* A label as it reads: a <br> is a line break (a space), grid cells apart. */
const said = (n) => { if (!n) return ''; const c = n.cloneNode(true); c.querySelectorAll('br').forEach((b) => b.replaceWith(' ')); c.querySelectorAll('.v-sp3 > *').forEach((x) => x.append(' ')); return fold(c.textContent); };
function memStorage(w) {
  const mem = new Map();
  Object.defineProperty(w, 'localStorage', { configurable: true, value: {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); },
    removeItem: (k) => { mem.delete(k); }, clear: () => mem.clear(),
  } });
}
const errors = [];
function load(query, o = {}) {
  return JSDOM.fromFile(harness, {
    url: pathToFileURL(harness).href + query, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) {
      memStorage(w);
      w.focus = () => {};
      w.addEventListener('error', (e) => errors.push(String(e.message)));
      // Before Command boots (capture on the window runs ahead of the document's listeners).
      w.addEventListener('DOMContentLoaded', () => {
        if (o.rtl) w.document.documentElement.setAttribute('dir', 'rtl');
        if (o.z2) w.document.documentElement.classList.add('z2');
      }, true);
      const desc = Object.getOwnPropertyDescriptor(w.HTMLIFrameElement.prototype, 'src');
      Object.defineProperty(w.HTMLIFrameElement.prototype, 'src', { configurable: true, get: desc.get, set(v) { desc.set.call(this, v); const fw = this.contentWindow; if (fw) { memStorage(fw); fw.focus = () => {}; } } });
    },
  });
}
const keyOn = (w, el, k, o = {}) => el.dispatchEvent(new w.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, o)));
const effOf = (root) => [...root.querySelectorAll('dl.eff > div')].map((x) => words(x.querySelector('dt')) + ': ' + words(x.querySelector('dd')));
const W = '?fixture=power&industry=1';

// ══════════════════════════════════════════════════════════════════════════
// The room: its band over its tabs (I1, every frame)
// ══════════════════════════════════════════════════════════════════════════
console.log('— the room (I1:1)');
let dom = await load(W + '#/power/flow');
let w = dom.window, d = w.document;
const host = () => d.getElementById('cmd-native-power');
const band = () => d.getElementById('ind-band');
await until(() => host() && host().querySelector('[data-card="flow"] [data-flow="ore-in"]') && band() && band().querySelector('[data-order="cluster_sign"]'), 20000);
const tabWords = () => [...d.querySelectorAll('#cmd-tabs [role="tab"]')].map((t) => t.firstChild.textContent).join(' · ');
check('Industry is one room: tabs Overview · Flow · Harvest · Alpha · Power · Market · Workforce, no parts row', tabWords() === 'Overview · Flow · Harvest · Alpha · Power · Market · Workforce' && !d.getElementById('cmd-parts'), tabWords());
check('…the window reads `Command · Energy`; the rail has Energy on; the tablist is named Energy',
  d.title === 'Command · Energy' && d.querySelector('#cmd-rail a.on').getAttribute('data-room') === 'industry' && d.querySelector('#cmd-tabs [role="tablist"]').getAttribute('aria-label') === 'Energy', d.title);
check('the Orders band sits over the tabs, in the room\'s lead (Orders.band, room industry)', band().parentNode.matches('details.energy-orders') && !band().parentNode.open && band().parentNode.parentNode === d.getElementById('cmd-lead') && d.getElementById('cmd-lead').nextElementSibling === d.getElementById('cmd-tabs') && band().getAttribute('data-room') === 'industry');
const bandRows = () => [...band().querySelectorAll('[data-order]')];
check('…the room\'s seven Orders in band order', bandRows().map((r) => r.getAttribute('data-order')).join(',') === 'harvest,build,infuse,sweep,replicate,cluster_work,cluster_sign', bandRows().map((r) => r.getAttribute('data-order')).join(','));
const row = (id) => band().querySelector('[data-order="' + id + '"]');
check('Infuse under its reserve: pill `idle`, its wait `waits: 42 α under reserve`, counted as running (never `blocked by nothing to infuse`)',
  words(row('infuse').querySelector('.pill.st')) === 'idle' && words(row('infuse').querySelector('.s2')) === 'waits: 42 α under reserve'
    && row('infuse').getAttribute('data-state') === 'running' && !row('infuse').querySelector('.pill.warn') && !/blocked/.test(words(row('infuse'))) && row('infuse').querySelector('.s2 .cur'), words(row('infuse')));
check('Sweep with nothing to send: `idle` · `waits: no replicant holds 5 α`', words(row('sweep').querySelector('.pill.st')) === 'idle' && words(row('sweep').querySelector('.s2')) === 'waits: no replicant holds 5 α', words(row('sweep')));
check('Replicate `blocked by power` (amber); the rest running', words(row('replicate').querySelector('.pill.st')) === 'blocked by power' && row('replicate').querySelector('.pill.warn')
  && ['harvest', 'build', 'cluster_work', 'cluster_sign'].every((k) => words(row(k).querySelector('.pill.st')) === 'running'));
check('both idle Orders count among the strip\'s `Industry 6 running · 1 blocked by power`', w.Orders.counts('industry').running === 6 && w.Orders.counts('industry').blocked === 1, JSON.stringify(w.Orders.counts('industry')));

// ── Flow (I1:1) ──
console.log('— Flow (I1:1)');
const flow = () => host().querySelector('[data-card="flow"]');
const lab = (k) => said(flow().querySelector('[data-flow="' + k + '"]'));
check('the head: `Flow · Armada · 24 h`, the window ladder 1h · 8h · 24h · 7d · 30d (24h on), Table',
  words(flow().querySelector('.pnl-h h2')) === 'Flow · Armada · 24 h' && [...flow().querySelectorAll('[role="radio"]')].map(words).join(' ') === '1h 8h 24h 7d 30d'
    && flow().querySelector('[role="radio"][aria-checked="true"]').getAttribute('data-rung') === '24h' && !!flow().querySelector('.pnl-h button.lb[aria-pressed]'), words(flow().querySelector('.pnl-h')));
check('the bands carry CANON: ore 2,134 in', lab('ore-in') === '2,134 ore', lab('ore-in'));
check('…α 188 refined (~8/h)', lab('refined') === '188α ~8/h', lab('refined'));
check('…160 swept (~7/h)', lab('swept') === '160α ~7/h', lab('swept'));
check('…Keep · Infuse · Send out over 112 · 6 · 42 α', lab('sinks') === 'Keep · Infuse · Send out 112 · 6α · 42α', lab('sinks'));
check('…6 infused, 42 out, kept +112', lab('infused') === 'Infused · 6α' && lab('paid') === 'Paid out · 42α' && lab('kept') === 'Kept · +112α', [lab('infused'), lab('paid'), lab('kept')].join(' / '));
check('…mined 214 (~9/h), taken in raids 1,920 in 6 landings; 1,920 to refine on raiders and +26 today on Productive; 28 still on replicants',
  lab('mined') === 'Mined · 214 ore ~9/h' && lab('taken') === 'Taken in raids 1,920 ore 6 landings' && lab('raiders') === '1,920 ore to refine on raiders · raidable' && lab('productive') === '+26 ore today on Productive' && lab('held') === 'On replicants · 28α',
  [lab('mined'), lab('taken'), lab('raiders'), lab('productive'), lab('held')].join(' / '));
const svg = flow().querySelector('[data-chart="flow"] svg.v-svg');
check('the flow is the kit\'s: rects only on one scale (1 px = 20), one post, ×10 after it (1 px = 2 α)',
  svg && [...svg.querySelectorAll('*')].every((n) => /^(rect|defs|pattern)$/.test(n.tagName)) && flow().querySelector('[data-chart="flow"]').getAttribute('data-scale') === '20'
    && flow().querySelector('[data-chart="flow"]').getAttribute('data-post') === '2' && /×10 after the post/.test(words(flow())));
check('nothing red when nothing was lost (0 ore lost: no leak band; its words in the foot)', !svg.querySelector('rect.v-ft') && /0 ore lost to raids/.test(words(flow().querySelector('[data-part="flow-foot"]'))));
check('the svg is named in words (every amount, in reading order)', /ore in 2,134/.test(svg.getAttribute('aria-label')) && /Alpha net \+140/.test(svg.getAttribute('aria-label')), svg.getAttribute('aria-label'));
check('the readout row under the axis: `24 h to 07:13 · now` · Taken in raids · 1,920 ore in 6 landings · 1,920 ore to refine on raiders · raidable · Workforce ›',
  [...flow().querySelectorAll('.v-tip .v-tipv > *')].map(words).join(' | ') === '24 h to 07:13 · now | Taken in raids | 1,920 ore in 6 landings | 1,920 ore to refine on raiders · raidable | Workforce ›',
  [...flow().querySelectorAll('.v-tip .v-tipv > *')].map(words).join(' | '));
check('Power now, numbers first: `Vesk 18.4 kW · 92% used · 1.5 kW free` and `North Ring 4-7 · 6 dark · needs +8 kW in` (a readout, never a band)',
  words(flow().querySelector('[data-power="me"]')) === 'Vesk 18.4KW · 92% used · 1.5KW free' && words(flow().querySelector('[data-power="dark"]')) === 'North Ring 4-7 · 6 dark · needs +8KW in',
  words(flow().querySelector('[data-part="power-now"]')));
check('the foot: `Ore net +1,946 · α net +140 · 0 ore lost to raids`', words(flow().querySelector('.v-sum')) === 'Ore net +1,946 · Alpha net +140α · 0 ore lost to raids', words(flow().querySelector('.v-sum')));
const feedB = () => flow().querySelector('[data-plan="feed"]');
check('the one Feed plan: `Feed North Ring +82.6 kW · 86 α from you ▸` (the Dockside leg needs Corvane: never in the plan)',
  feedB() && feedB().classList.contains('pri') && [...feedB().querySelectorAll('.pl')].map(words).join(' · ') === 'Feed North Ring +82.56KW · 86α from you ▸' && !/Dockside/.test(words(feedB())),
  feedB() && [...feedB().querySelectorAll('.pl')].map(words).join(' · '));
flow().querySelector('.pnl-h button.lb[aria-pressed]').click();
check('Table swaps the bands for the same amounts as rows', flow().querySelector('table.v-table') && !flow().querySelector('table.v-table').hidden && flow().querySelector('[data-chart="flow"]').parentNode.hidden
  && /Refined188 α/.test(words(flow().querySelector('table.v-table')).replace(/ /g, '').replace('188α', '188 α')), words(flow().querySelector('table.v-table')).slice(0, 120));
flow().querySelector('.pnl-h button.lb[aria-pressed]').click();
feedB().click();
await until(() => host().querySelector('.pw-tk section[data-ticket="feed"] [data-plan]'), 5000);
check('Feed ▸ opens the Feed Ticket in the room (`Feed · North Ring · 4-7`)', words(host().querySelector('.pw-tk section[data-ticket="feed"] h2')) === 'Feed · North Ring · 4-7');
keyOn(w, host().querySelector('.pw-tk section[data-ticket="feed"]'), 'Escape');
await tick();
check('no page errors (Flow)', errors.length === 0, errors.join(' | '));

// ── Harvest (I1:2) ──
console.log('— Harvest (I1:2)');
w.location.hash = '#/power/harvest';
const hb = () => host().querySelector('[data-card="heartbeat"]');
await until(() => hb() && hb().querySelector('[data-next]'), 8000);
check('the tab is Harvest (aria-selected) and its panel names itself', d.querySelector('#cmd-tabs [data-tab="harvest"]').getAttribute('aria-selected') === 'true' && host().querySelector('[role="tabpanel"]').getAttribute('aria-label') === 'Harvest');
check('Harvest compares wave details in a semantic table', !!hb().querySelector('[data-part=waves] table thead') && hb().querySelectorAll('[data-part=waves] tbody tr').length === 4);
const waves = [...hb().querySelectorAll('[data-wave] .val')].map(words);
check('the heartbeat\'s waves, from Harvest\'s log (wave_log): 54 · 53 · 54 · 53', waves.join(' · ') === '54 · 53 · 54 · 53', waves.join(' · '));
check('…each at its clock time: 10:33 · 17:32 · 23:03 · 06:02', [...hb().querySelectorAll('[data-wave] .u')].map(words).join(' · ') === '10:33 · 17:32 · 23:03 · 06:02');
check('next wave `2,593,984 · ~11:33` (the forecast), 54 rigs', /^next wave 2,593,984 · ~11:33 · in ~4 h \d+ m$/.test(words(hb().querySelector('[data-next]'))) && /54 rigs/.test(words(hb().querySelector('[data-part="next"]'))), words(hb().querySelector('[data-part="next"]')));
const rsvg = hb().querySelector('[data-chart="raster"] svg');
check('the raster: four rows Mine · Refine · Build · Raid, rects only, the next wave hatched ahead of now', rsvg && [...rsvg.querySelectorAll('*')].every((n) => /^(rect|defs|pattern)$/.test(n.tagName)) && /Mine 214, Refine 188, Build 236, Raid 6 proofs/.test(rsvg.getAttribute('aria-label')), rsvg && rsvg.getAttribute('aria-label'));
check('the one heartbeat legend: 0 · 1–4 · 5–9 · 10–19 · 20+ · forecast · no frames', [...hb().querySelectorAll('.v-lg [role="listitem"]')].map(words).join(' · ') === '0 · 1–4 · 5–9 · 10–19 · 20+ · forecast · no frames');

// ── Power (I1:4) ──
console.log('— Power (I1:4)');
w.location.hash = '#/power/power';
const wall = () => host().querySelector('[data-card="wall"]');
await until(() => wall() && wall().querySelector('[data-substation="4-7"] svg'), 8000);
const nr = () => wall().querySelector('[data-substation="4-7"]');
check('the wall from viz_wall: North Ring · 4-7 `40 kW in · 36 usable · 24 connections · share 1.5 kW · cap 2.5 kW · 6 dark · needs +8 kW in` + Feed ▸',
  [...nr().querySelectorAll('.vit > *')].map(words).join(' · ') === '40KW in · 36KW usable · 24 connections · share 1.5KW · cap 2.5KW · 6 dark · needs +8KW in' && nr().querySelector('[data-act="feed"]'),
  [...nr().querySelectorAll('.vit > *')].map(words).join(' · '));
check('…Dockside · 4-9 with no dark and no Feed ▸', /^Dockside · 4-9/.test(words(wall().querySelector('[data-substation="4-9"] .ref'))) && !wall().querySelector('[data-substation="4-9"] [data-act="feed"]'));
check('one cell per connection in scope (24 + 12), 6 dark cells drawn amber; the readout row names the first dark one',
  /36 connections in scope/.test(words(wall().querySelector('h2'))) && [...wall().querySelectorAll('.v-tip .v-tipv > *')].map(words).join(' | ') === 'Fenwick · 1-208 | dark | needs 1.8KW | share 1.5KW | North Ring · connection 2 of 24',
  [...wall().querySelectorAll('.v-tip .v-tipv > *')].map(words).join(' | '));
check('your card leads with capacity (`16.9 of 18.4 kW`, draw 92%), then the substations\' Feed rows', /16\.9KW of 18\.4KW/.test(words(host())) && host().querySelector('[data-substation="4-7"].warn [data-act="feed"]'));
dom.window.close();

// Fleet scale: 3,039 connections on one substation keep the wall 12 × 12, the bars and the gauge inside the chart.
console.log('— Power at fleet scale');
dom = await load(W + '&fleetwall=1#/power/power');
w = dom.window; d = w.document;
await until(() => host() && host().querySelector('[data-card="wall"] [data-substation="4-7"] svg'), 20000);
{
  const row = host().querySelector('[data-card="wall"] [data-substation="4-7"]');
  const s1 = row.querySelector('svg');
  const vb = (s1.getAttribute('viewBox') || '').split(/\s+/).map(Number);
  const out = [...s1.querySelectorAll('rect')].filter((r) => +r.getAttribute('x') + +r.getAttribute('width') > vb[2] + 1 || +r.getAttribute('y') + +r.getAttribute('height') > vb[3] + 1);
  check('…22 connections per cell, said beside the counts', /3,039 connections · .* · 22 per cell/.test([...row.querySelectorAll('.vit > *')].map(words).join(' · ')), [...row.querySelectorAll('.vit > *')].map(words).join(' · '));
  check('…the chart stays under 90 px tall and every mark inside it', vb[3] <= 90 && out.length === 0, vb.join(' ') + ' · outside: ' + out.length);
  check('…the dark connections still read: the readout names connection 1,501 of 3,039', /connection 1,501 of 3,039/.test(words(host().querySelector('[data-card="wall"] .v-tip'))), words(host().querySelector('[data-card="wall"] .v-tip')));
}
{
  const small = host().querySelector('[data-card="wall"] [data-substation="4-9"] svg');
  const bars = small ? [...small.querySelectorAll('rect')].filter((r) => r.getAttribute('y') === '6' && +r.getAttribute('width') >= 1) : [];
  check('…a 92 kW substation on the 41.6 MW scale still draws its in bar (one pixel at least)', bars.length >= 1, small ? small.innerHTML.slice(0, 200) : 'no svg');
}
{
  // v0.23: a substation's maximum of 0 is "no cap", never an invented 2.5 kW.
  const P = w.Power;
  const z0 = P.sizingOf({ substation: { id: '4-1', name: '4-1', share_mw: 7.38e6, cap_mw: 0, connections: 5078 }, needed: { dark: { count: 1 } } });
  const z1 = P.sizingOf({ substation: { id: '4-7', name: 'North Ring', share_mw: 1.5e6, cap_mw: 2.5e6, connections: 24 }, needed: { dark: { count: 1 } } });
  check('…a substation with no maximum reads no cap; a set one reads its own (2.5 kW)', z0 && z0.substation.cap_kw === null && z1 && z1.substation.cap_kw === 2.5, JSON.stringify([z0 && z0.substation, z1 && z1.substation]));
}
check('no page errors (fleet scale)', errors.length === 0, errors.join(' | '));
dom.window.close();

// RTL: the Power tab mirrored (I1:4rtl).
console.log('— Power, right to left (I1:4rtl)');
dom = await load(W + '#/power/power', { rtl: true });
w = dom.window; d = w.document;
await until(() => host() && host().querySelector('[data-card="wall"] [data-substation="4-7"] svg'), 20000);
{
  const s1 = host().querySelector('[data-card="wall"] [data-substation="4-7"] svg');
  const tf = w.getComputedStyle(s1).transform;
  check('the chart marks mirror in RTL (`.v-dir` → scaleX(-1)): bars grow from the right, the first connection is the right-most cell', /\bv-dir\b/.test(s1.getAttribute('class')) && /scaleX\(-1\)|matrix\(-1/.test(tf), tf);
  check('…numbers and kW keep their own order inside <bdi>', [...host().querySelectorAll('[data-substation="4-7"] .vit bdi')].length >= 5);
  check('…the words are DOM, in the page\'s direction (the readout row is not mirrored)', !/\bv-dir\b/.test(host().querySelector('[data-card="wall"] .v-tip').className) && d.documentElement.getAttribute('dir') === 'rtl');
  check('…the plan and the counts are frame 4\'s, word for word', /6 dark · needs \+8KW in/.test(words(host().querySelector('[data-card="wall"] [data-substation="4-7"]'))) && !!host().querySelector('[data-substation="4-7"] [data-act="feed"]'));
}
check('no page errors (RTL)', errors.length === 0, errors.join(' | '));
dom.window.close();

// 200%: the Flow re-lays out one stage per row (I1:1z, WCAG 1.4.10).
console.log('— Flow at 200% (I1:1z)');
dom = await load(W + '#/power/flow', { z2: true });
w = dom.window; d = w.document;
await until(() => host() && host().querySelector('[data-card="flow"] [data-chart="flow-rows"]'), 20000);
{
  const list = host().querySelector('[data-chart="flow-rows"]');
  const stages = [...list.querySelectorAll(':scope > [role="listitem"]')];
  check('the stages re-lay out vertically, one per row (a list of 4): Mine + raid · Refine · Sweep · Keep · Infuse · Send out',
    host().querySelector('.v-flowbox').getAttribute('data-layout') === 'rows' && list.getAttribute('role') === 'list' && stages.map((s) => s.getAttribute('data-stage')).join(',') === 'mine,refine,sweep,sinks', stages.map((s) => s.getAttribute('data-stage')).join(','));
  check('…each row its verb and amount: 2,134 ore · 188 α ~8/h · 160 α ~7/h · 160 α', stages.map((s) => words(s.firstChild)).join(' | ') === 'Mine + raid 2,134 ore | Refine 188α ~8/h | Sweep 160α ~7/h | Keep · Infuse · Send out 160α', stages.map((s) => words(s.firstChild)).join(' | '));
  check('…its words under the bar, and the bars are aria-hidden', /1,920 ore to refine on raiders/.test(words(stages[1])) && /kept \+112α · infused 6α · paid out 42α/.test(words(stages[3])) && stages.every((s) => !s.querySelector('svg') || s.querySelector('.v-ch').getAttribute('aria-hidden') === 'true'), words(stages[3]));
  check('…the post between the ore rows and the α rows is a separator named by its words', /×10 after the post/.test(words(list.querySelector('[role="separator"]'))), words(list.querySelector('[role="separator"]')));
  check('…no wide chart at 200% (nothing scrolls sideways)', !host().querySelector('[data-chart="flow"]'));
}
dom.window.close();

// ── Alpha and the Send from a guild treasury (I1:3, I1:7; C1) ──
console.log('— Alpha · Send from a treasury (I1:3, I1:7)');
dom = await load(W + '#/power/alpha');
w = dom.window; d = w.document;
const stores = () => host().querySelector('[data-card="stores"]');
await until(() => stores() && stores().querySelector('[data-store="guild:0-1"]'), 20000);
check('Alpha stores use a full-width semantic comparison table', stores().querySelectorAll('.energy-stores-table tbody tr').length === 6);
const storeRows = () => [...stores().querySelectorAll('[data-store]')].map((r) => words(r.querySelector('.t')) + ' | ' + words(r.querySelector('.s2')) + ' | ' + words(r.querySelector('.chip')));
check('Stores · 6, yours first: Vesk 4,820 · On replicants 28 · Lantern 250 · Ashfall 40 · Tidewright 0, then Orbital Hydro\'s treasury 2,400 (Corvane\'s guild · Treasury · sends)',
  words(stores().querySelector('h2')) === 'Stores · 6' && storeRows().join(' / ') === 'Vesk · 1-195 | you | 4,820 α / On replicants | 412 Replicants | 28 α / Lantern · 0-17 | owner | 250 α / Ashfall · 0-18 | owner | 40 α / Tidewright · 0-16 | owner | 0 α / Orbital Hydro treasury · 0-1 | Corvane’s guild · rank 3 · Treasury · sends | 2,400 α',
  storeRows().join(' / '));
check('…the treasury is drawn hollow (it is the guild\'s, never added to yours)', stores().querySelector('[data-store="guild:0-1"]').classList.contains('hollow'));
check('In and out: In 188 refined · Moved 160 to Vesk · Out 48 (6 infused + 42 paid out) · Net +140',
  [...host().querySelectorAll('[data-part="inout"] dd')].map(words).join(' | ') === '188 α · refined | 160 α · to Vesk | 48 α · 6 infused + 42 paid out | +140 α · Armada', [...host().querySelectorAll('[data-part="inout"] dd')].map(words).join(' | '));
stores().querySelector('[data-store="guild:0-1"] [data-act="send"]').click();
const tk = () => host().querySelector('.ind-tk section[data-ticket]');
await until(() => tk() && tk().querySelector('.fld .pick'), 8000);
check('Send ▸ from the treasury opens the Send Ticket with From fixed to it: `Orbital Hydro treasury · 0-1 ▾`', words(tk().querySelector('.fld .pick')) === 'Orbital Hydro treasury · 0-1 ▾', words(tk().querySelector('.fld .pick')));
{
  const h = w.Industry.state.send;
  h.setTo({ player: '1-311', name: 'Orrin' });
  const amt = tk().querySelector('input.snd-amt');
  amt.value = '40';
  amt.dispatchEvent(new w.Event('input', { bubbles: true }));
  await until(() => /Signs as/.test(words(tk())) && /2,360/.test(words(tk())), 5000);
}
check('the act is `guild_send`, previewed with the guild and the row', tk().getAttribute('data-ticket') === 'guild_send'
  && w.__HARNESS_INDUSTRY__.previews.some((p) => p.act === 'guild_send' && p.args.guild === '0-1' && p.args.to[0].player === '1-311' && p.args.to[0].amount === 40000000 && !('from' in p.args)), JSON.stringify(w.__HARNESS_INDUSTRY__.previews.slice(-1)));
check('Effect `Orbital Hydro treasury: 2,400 → 2,360 α` · `Orrin · 1-311: +40 α`; Signs as `Vesk · 1-195 · Treasury · Orbital Hydro rank 3` (the app\'s words); Signs `send 1 · 1 signature`',
  effOf(tk()).join(' | ') === 'Orbital Hydro treasury: 2,400 → 2,360 α | Orrin · 1-311: +40 α | Signs as: Vesk · 1-195 · Treasury · Orbital Hydro rank 3 | Signs: send 1 · 1 signature', effOf(tk()).join(' | '));
const plan = () => tk().querySelector('[data-plan="guild_send"]');
check('the plan: `Send 40 α to Orrin · 1-311 from Orbital Hydro treasury Cmd Enter` (no Undo returns a Send)',
  plan() && plan().classList.contains('pri') && [...plan().querySelectorAll('.pl')].map(words).join(' · ') === 'Send 40 α to Orrin · 1-311 from Orbital Hydro treasury Cmd Enter', plan() && words(plan()));
tk().querySelector('.fld .pick').click();
await tick();
const fromItems = [...tk().querySelectorAll('.menu [role="menuitemradio"]')].map(words);
check('From lists every purse you can spend: your vault, your replicants, then each guild treasury by right',
  fromItems[0] === 'Vesk · 1-195' && fromItems.filter((x) => /^R-\d+ · /.test(x)).length >= 1 && ['Lantern treasury · 0-17', 'Ashfall treasury · 0-18', 'Tidewright treasury · 0-16', 'Orbital Hydro treasury · 0-1'].every((x) => fromItems.indexOf(x) >= 0), fromItems.join(' / '));
keyOn(w, tk().querySelector('.menu [role="menuitemradio"]'), 'Escape');
keyOn(w, plan(), 'Enter', { metaKey: true });
await until(() => w.__HARNESS_INDUSTRY__.signs.length === 1, 5000);
{
  const sg = w.__HARNESS_INDUSTRY__.signs[0];
  check('⌘↵ signs `guild_send` on 0-1 for 40 α to Orrin, held to the signer the Ticket showed (expect_signer 1-195)',
    sg && sg.act === 'guild_send' && sg.args.guild === '0-1' && sg.args.to[0].player === '1-311' && sg.args.to[0].amount === 40000000 && sg.args.expect_signer === '1-195', JSON.stringify(sg));
}
check('no page errors (Alpha)', errors.length === 0, errors.join(' | '));
dom.window.close();

// A treasury nobody you hold can spend from: dim with its reason (C1 / C5).
console.log('— a treasury you hold no right on');
dom = await load(W + '&dimtreasury=1#/power/alpha');
w = dom.window; d = w.document;
await until(() => stores() && stores().querySelector('[data-store="guild:0-1"]'), 20000);
{
  const r = stores().querySelector('[data-store="guild:0-1"]');
  const b = r.querySelector('[data-act="send"]');
  check('its Send ▸ is dim (aria-disabled) and says why: `needs Corvane (Treasury on 0-1)`', b.getAttribute('aria-disabled') === 'true' && words(r.querySelector('[data-why]')) === 'needs Corvane (Treasury on 0-1)' && !/Treasury · sends/.test(words(r)), words(r));
  b.click();
  await tick(100);
  check('…pressing it opens nothing', !host().querySelector('.ind-tk section[data-ticket]'));
  stores().querySelector('[data-store="me"] [data-act="send"]').click();
  await until(() => tk() && tk().querySelector('.fld .pick'), 8000);
  tk().querySelector('.fld .pick').click();
  await tick();
  const it = tk().querySelector('.menu [data-value="guild:0-1"]');
  check('…in the Send Ticket\'s From menu the treasury stays, dim, with its reason', it && it.getAttribute('aria-disabled') === 'true' && /needs Corvane \(Treasury on 0-1\)/.test(words(it)) && it.getAttribute('aria-describedby'), it && words(it));
  it.click();
  await tick();
  check('…and cannot be picked', words(tk().querySelector('.fld .pick')) === 'Vesk · 1-195 ▾', words(tk().querySelector('.fld .pick')));
}
dom.window.close();

// ── Market and Workforce (I1:5, I1:6) ──
console.log('— Market · Workforce (I1:5, I1:6)');
dom = await load(W + '#/power/market');
w = dom.window; d = w.document;
await until(() => host() && host().querySelector('[data-card="market"] [data-offer="10-4"]'), 20000);
check('Market is power.js\'s: Ridgeline · 10-4 Rent ▸ · Vantage · 10-11 Rent ▸', !!host().querySelector('[data-offer="10-4"] [data-act="rent"]') && !!host().querySelector('[data-offer="10-11"] [data-act="rent"]'));
w.location.hash = '#/power/replicate';
await until(() => host().querySelector('[data-card="workforce"] [data-group="raider"]') && host().querySelector('[data-card="replicate"] .apl [data-apl="plan"]'), 8000);
const grp = (k) => words(host().querySelector('[data-group="' + k + '"] .rowx'));
check('Workforce: producers by behaviour from viz_wall: Productive 236 · 4 dark · 26 ore held · Raider 142 · 1,920 ore held · Decoy 34', grp('productive') === 'Productive 236 4 dark 26 ore held' && grp('raider') === 'Raider 142 1,920 ore held' && grp('decoy') === 'Decoy 34', [grp('productive'), grp('raider'), grp('decoy')].join(' / '));
const rplan = host().querySelector('[data-card="replicate"] [data-apl="plan"]');
check('Replicate (the appliance, mounted in the room): blocked by power, room 0 · 41 waiting, its plan the one Feed `Feed North Ring +82.6 kW · 86 α from you`',
  /room 0/.test(words(host().querySelector('[data-card="replicate"]'))) && /41 waiting/.test(words(host().querySelector('[data-card="replicate"]'))) && /^Feed North Ring \+82\.56KW ?·? ?86α from you/.test(words(rplan)) && !/Dockside/.test(words(rplan)),
  words(rplan));
check('the Power tab carries its Needs-you share as a badge when it has one (I1: `Power 1`)', (() => { const by = w.StructsNeeds.bySection().power || 0; const b = d.querySelector('#cmd-tabs [data-tab="power"] .badge'); return by ? b && b.textContent === String(by) : !b; })());
check('no page errors (Market, Workforce)', errors.length === 0, errors.join(' | '));
dom.window.close();

// ── Hostile names reach the page as text ──
console.log('— hostile names');
dom = await load(W + '&hostile=1#/power/alpha');
w = dom.window; d = w.document;
await until(() => stores() && stores().querySelector('[data-store="guild:0-18"]'), 20000);
check('a guild name with markup is a store\'s text, never an element', !w.__PWN__ && !stores().querySelector('img[src="x"]') && /<img src=x/.test(words(stores().querySelector('[data-store="guild:0-18"] .t'))));
stores().querySelector('[data-store="me"] [data-act="send"]').click();
await until(() => tk() && tk().querySelector('.fld .pick'), 8000);
tk().querySelector('.fld .pick').click();
await tick();
check('…a replicant\'s and a guild\'s markup names in From are text', !w.__PWN__ && !tk().querySelector('.menu img') && /<img src=x/.test(words(tk().querySelector('.menu'))));
w.location.hash = '#/power/power';
await until(() => host().querySelector('[data-card="wall"] [data-substation="4-7"] svg'), 8000);
check('…and nothing in the Power tab became markup', !w.__PWN__ && !host().querySelector('[data-card="wall"] img[src="x"]'));
dom.window.close();

// ── r24 Phase 7: the old rail is gone; History's Balances lands on Alpha ──
console.log('— the retired rail');
dom = await load('?fixture=power&industry=1&rooms=0#/ledger/balances');
w = dom.window; d = w.document;
await until(() => d.getElementById('ind-band') && /#\/power\/alpha$/.test(w.location.hash), 20000);
check('?rooms=0 is ignored: the room draws with its band, and #/ledger/balances lands on Alpha', !!d.getElementById('ind-band') && /#\/power\/alpha$/.test(w.location.hash)
  && [...d.querySelectorAll('#cmd-tabs [role="tab"]')].map(words).join(' · ') === 'Overview · Flow · Harvest · Alpha · Power · Market · Workforce', w.location.hash);
dom.window.close();

// Missing balances must not look like a complete Armada total.
dom = await load('?fixture=power&industry=1#/power/alpha');
w = dom.window; d = w.document;
await until(() => host().querySelector('[data-store=replicants]'));
{
  const invoke = w.__TAURI__.core.invoke;
  w.__TAURI__.core.invoke = async (name, args) => {
    const value = await invoke(name, args);
    if (name !== 'mcp_roster') return value;
    const copy = JSON.parse(JSON.stringify(value));
    const rep = copy.rows.find(r => r.role !== 'primary');
    if (rep) rep.alpha_ualpha = null;
    return copy;
  };
  await w.Industry.render(host(), 'alpha');
  check('partial Replicant balances are labeled as a known subtotal', /1 of 412 balances not read; known subtotal/.test(words(host().querySelector('[data-store=replicants]'))));
  host().querySelector('[data-store=replicants] a').click();
  check('Replicant balance inspection opens the exact Armada view', !!await until(() => /#\/war\/force$/.test(w.location.hash) && w.MilitaryRoom.state.forceView === 'replicants'));
}
dom.window.close();

console.log(failures ? failures + ' failing check(s)' : 'all checks passed');
process.exit(failures ? 1 : 0);
