// System, the machine room (r24 board Y1; Phase 5Y): Health · Signing · Settings,
// the System band, the verdict as Rust says it.
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/system.test.mjs
//
// World: `?fixture=system` (07:13, block 2,591,340) under the 5Y overlay: relay 2
// degraded since 02:30, Stopped 04:02:10–04:02:50, the three faults and Damage
// control's three fixes, CANON's 14 Orders (Patrol held 06:31, Replicate blocked by
// power), the signing queue (3), the last hour's 55 signatures, the agent's five
// acts, Protect off (Vesk's fixture), Show accounts off.
import { JSDOM } from 'jsdom';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';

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
const spaced = (n) => { if (!n) return ''; const out = []; (function walk(x) { if (x.nodeType === 3) { if (x.data.trim()) out.push(x.data.trim()); return; } x.childNodes.forEach(walk); })(n); return fold(out.join(' ')); };

function memStorage(w, seed) {
  const mem = new Map(Object.entries(seed || {}));
  Object.defineProperty(w, 'localStorage', { configurable: true, value: {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); },
    removeItem: (k) => { mem.delete(k); }, clear: () => mem.clear(),
  } });
}
function load(query, seed) {
  return JSDOM.fromFile(harness, {
    url: pathToFileURL(harness).href + query, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) {
      memStorage(w, seed);
      w.focus = () => {};
      const desc = Object.getOwnPropertyDescriptor(w.HTMLIFrameElement.prototype, 'src');
      Object.defineProperty(w.HTMLIFrameElement.prototype, 'src', {
        configurable: true, get: desc.get,
        set(v) { desc.set.call(this, v); const fw = this.contentWindow; if (fw) { memStorage(fw); fw.focus = () => {}; } },
      });
    },
  });
}
const key = (el, k, o = {}) => el.dispatchEvent(new el.ownerDocument.defaultView.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, o)));

// ══════════════════════════════════════════════════════════════════════════
console.log('— the pure parts: Rust\'s verdict laid out, the day on one clock');
let dom = await load('?fixture=system#/system/health');
let w = dom.window, d = w.document;
await until(() => w.SystemSection && w.__HARNESS_Y1__);
const SS = w.SystemSection;
const src = readFileSync(resolve(repo, 'frontend', 'system.js'), 'utf8');
check('no JS verdict: no `function health(`', !/function health\(/.test(src));
check('no verdict word is decided in system.js', !/['"]degraded['"]/.test(src) && !/\.degraded\b/.test(src));
const ST = w.__HARNESS_SYSTEM__.status;
let m = SS.model(ST);
check('every part is a row (12), Y1\'s names in order', m.parts.map((p) => p.name).join(' · ') === 'Clock · Relay 1 · Relay 2 · Sensor feed · Snapshot · Signer · Signer link · Work · Cluster · Comms · Agent · Command build', m.parts.map((p) => p.name).join(' · '));
check('the verdict is Rust\'s', m.verdict === 'degraded' && m.word === 'Degraded' && m.words === 'relay 2' && m.ok_of === '11 of 12 OK');
check('signer link OK', m.link === 'signer link OK', m.link);
check('a sick part reads `degraded since 02:30`', m.parts.find((p) => p.key === 'relay2').value === 'degraded since 02:30', m.parts.find((p) => p.key === 'relay2').value);
const stopped = JSON.parse(JSON.stringify(ST));
stopped.verdict = 'stopped'; stopped.word = 'Stopped'; stopped.words = 'signer link';
Object.assign(stopped.parts.find((p) => p.key === 'link'), { state: 'stopped', word: 'Stopped', words: ['silent 2 min'] });
check('the signer link hint turns with its part', SS.model(stopped).link === 'signer link stopped');
check('an empty status draws nothing invented', SS.model(null).parts.length === 0 && SS.model(null).ok_of === '');
check('a change is said politely: worse', SS.said(ST, stopped) === 'System stopped: signer link.');
check('…and back', SS.said(stopped, ST) === 'System back to degraded: relay 2.');
check('…and no change says nothing', SS.said(ST, ST) === null);

const viz = await w.__HARNESS_FIXTURES__.viz_health({ window: '24h' });
const orders = w.__HARNESS_FIXTURES__.mcp_orders_status().orders;
const hm = SS.healthModel(viz, { orders, pulse: w.__HARNESS_FIXTURES__.viz_pulse, status: ST });
const hh = (t) => { const x = new w.Date(t); return String(x.getHours()).padStart(2, '0') + ':' + String(x.getMinutes()).padStart(2, '0'); };
check('Verdict lane: OK, then Degraded from 02:30 to now', hm.verdict.map((s) => s.verdict).join(' ') === 'ok degraded' && hh(hm.verdict[1].from_ms) === '02:30' && hm.verdict[1].to_ms === hm.now_ms, hm.verdict.map((s) => s.verdict + '@' + hh(s.from_ms)).join(' '));
check('…Stopped is a mark at 04:02, under a minute, not a bar', hm.stopped.length === 1 && hh(hm.stopped[0].from_ms) === '04:02' && hm.stopped[0].under_minute === true);
check('…said in one sentence', hm.verdictWords === 'Verdict: OK until 02:30, then Degraded, relay 2, to now; Stopped at 04:02 for under a minute.', hm.verdictWords);
check('14 Loop-run lanes in band order', hm.lanes.map((l) => l.name).join(' · ') === 'Harvest · Build · Infuse · Sweep · Replicate · Cluster work · Cluster sign · Defend · Response · Raid · Patrol · Rebuild losses · Delegation · Damage control', hm.lanes.map((l) => l.name).join(' · '));
check('…by room: Industry 7 · Military 5 · System 2', hm.groups.map((g) => g.word + ' ' + g.lanes.length).join(' · ') === 'Industry 7 · Military 5 · System 2');
check('…each ends on its last-hour signatures (Harvest 38 · Build 8 · Defend 4 · Raid 4 · Rebuild losses 1)', hm.lanes.map((l) => l.value).join(',') === '38,8,0,0,0,7 proofs,0,4,0,4,0,1,0,0', hm.lanes.map((l) => l.value).join(','));
check('…the hour is 55 signed, 1 refused', hm.hour.signed === 55 && hm.hour.refused === 1, JSON.stringify(hm.hour));
check('Proofs 644 = mine 214 + refine 188 + build 236 + raid 6', hm.proofTotal === 644 && hm.proofs.map((p) => p.total).join(',') === '214,188,236,6');
check('Faults · fixes 3', hm.faults.length === 3 && hm.fixes.length === 3 && hm.faultWords === '3 fixed', hm.faultWords);
check('Damage control\'s lane marks its three fixes', hm.lanes.find((l) => l.id === 'damage_control').tmarks.length === 3);
check('the next wave ~11:33, 54 rigs, inside 4 h 40 m', hm.next && hh(hm.next.eta_ms) === '11:33' && hm.next.rigs === 54 && hm.forecast_ms === 280 * 60e3);
check('without Orders the 14 lanes still stand, by name', SS.healthModel(viz, {}).lanes.length === 14);
check('no viz, no chart (nothing invented)', SS.healthModel(null, {}) === null);
const noSigs = SS.healthModel(Object.assign({}, viz, { signatures: undefined }), { orders });
check('without a signature read a lane ends on nothing, never 0', noSigs.lanes.find((l) => l.id === 'harvest').value === null);

// ══════════════════════════════════════════════════════════════════════════
console.log('— the room: head, System band, tabs');
const host = () => d.getElementById('cmd-native-system');
await until(() => host() && host().querySelector('[data-sys="health-chart"]') && host().querySelector('[data-order="damage_control"]'));
let h = host();
const tabs = () => [...d.querySelectorAll('#cmd-tabs [role="tab"]')].map((b) => words(b) + (b.getAttribute('aria-selected') === 'true' ? '*' : ''));
check('System has its own three tabs', tabs().join(' · ') === 'Health* · Signing · Settings', tabs().join(' · '));
// Y1: head, then the System band, then the tabs (the room's lead, above #cmd-tabs).
const lead = () => d.getElementById('cmd-lead');
check('Y1\'s order: head, band, then the tabs (the room\'s lead sits above the tab row)', !!lead() && lead().nextElementSibling === d.getElementById('cmd-tabs')
  && [...lead().children].map((n) => n.getAttribute('data-sys')).join(',') === 'head,band' && !h.querySelector('[data-sys="head"]') && !h.querySelector('[data-sys="band"]'));
check('H1 System', words(lead().querySelector('[data-sys="head"] h1')) === 'System');
const pill = () => lead().querySelector('[data-sys="head"] .pill[data-verdict]');
check('the pill is the verdict: Degraded · relay 2', words(pill()) === 'Degraded · relay 2' && pill().classList.contains('warn'));
check('the hint reads `11 of 12 OK · signer link OK`', words(lead().querySelector('[data-sys="head"] .hint')) === '11 of 12 OK · signer link OK');
const band = lead().querySelector('[data-sys="band"]');
check('the System band is a region named System Orders', band.getAttribute('role') === 'region' && band.getAttribute('aria-label') === 'System Orders');
check('…holding its two Orders, M1\'s row', [...band.querySelectorAll('[data-order]')].map((r) => r.getAttribute('data-order')).join(',') === 'delegation,damage_control');
check('…switches named by the Order alone', band.querySelector('[data-order="delegation"] [role="switch"]').getAttribute('aria-label') === 'Delegation');
check('…Damage control\'s last fix', /last 04:12 sensor feed silent 90 s · reconnected/.test(spaced(band.querySelector('[data-order="damage_control"]'))), spaced(band.querySelector('[data-order="damage_control"]')));

// ══════════════════════════════════════════════════════════════════════════
console.log('— Health (Y1 1)');
check('Health reads mcp_status and viz_health 24h', w.__HARNESS_CALLS__.some((c) => c.cmd === 'mcp_status') && w.__HARNESS_CALLS__.some((c) => c.cmd === 'viz_health' && c.args.window === '24h'));
const parts = h.querySelector('[data-sys="parts"]');
check('list "Parts, 11 of 12 OK"', parts.getAttribute('role') === 'list' && parts.getAttribute('aria-label') === 'Parts, 11 of 12 OK');
check('…twelve items', parts.querySelectorAll('[role="listitem"]').length === 12);
const r2 = parts.querySelector('[data-part="relay2"]');
check('a sick item "Relay 2, degraded since 02:30", amber', r2.classList.contains('warn') && r2.getAttribute('aria-label') === 'Relay 2, degraded since 02:30', r2.getAttribute('aria-label'));
check('a healthy part has no state word', ![...parts.querySelectorAll('[data-part]')].filter((x) => !x.classList.contains('warn')).some((x) => x.querySelector('.pill')));
check('Work: GPU · 12.4 MH/s', words(parts.querySelector('[data-part="work"] .s2')) === 'GPU · 12.4 MH/s');
const chart = h.querySelector('[data-sys="health-chart"]');
const svg = chart.querySelector('svg');
check('the chart is one img with a sentence per lane', svg.getAttribute('role') === 'img' && /^Health, 24 hours to 07:13 and the next 4 hours 40 minutes\. Verdict: OK until 02:30, then Degraded, relay 2, to now; Stopped at 04:02 for under a minute\./.test(svg.getAttribute('aria-label')), svg.getAttribute('aria-label').slice(0, 200));
const vmark = (v) => [...svg.querySelectorAll('rect[data-verdict="' + v + '"]')].map((r) => r.getAttribute('data-from'));
check('Verdict lane mark: Degraded from 02:30', vmark('degraded').join(',') === '02:30', vmark('degraded').join(','));
check('Verdict lane mark: Stopped at 04:02 (under a minute: a mark, not a bar)', vmark('stopped').join(',') === '04:02' && svg.querySelector('rect[data-verdict="stopped"]').getAttribute('width') === '2');
check('…its readout gutter names now: Degraded · relay 2', [...chart.querySelectorAll('.v-lab')].some((l) => words(l) === 'Degraded · relay 2' && l.classList.contains('warn')));
const laneNames = [...chart.querySelectorAll('[data-lane]')].map(words);
check('14 Loop-run lanes in band order', laneNames.join(' · ') === hm.lanes.map((l) => l.name).join(' · ') && laneNames.length === 14, laneNames.join(' · '));
check('…under Industry · Military · System', [...chart.querySelectorAll('.v-lab.lbl-s')].map(words).join(' · ') === 'Industry · Military · System');
const lv = (id) => words(chart.querySelector('[data-lane-value="' + id + '"]'));
const ls = (id) => words(chart.querySelector('[data-lane-state="' + id + '"]'));
check('lane ends: Harvest 38, Build 8, Raid 4, Rebuild losses 1', lv('harvest') === '38' && lv('build') === '8' && lv('raid') === '4' && lv('rebuild_losses') === '1');
check('a 0 is drawn quiet (hint)', chart.querySelector('[data-lane-value="response"]').classList.contains('hint') && !chart.querySelector('[data-lane-value="harvest"]').classList.contains('hint'));
check('Cluster work ends on its 7 proofs, never 0', lv('cluster_work') === '7 proofs');
check('Patrol `holding since 06:31`, Replicate `blocked by power`', ls('patrol') === 'holding since 06:31' && ls('replicate') === 'blocked by power');
check('Faults · fixes 3: three fault marks, three fix ticks, `3 fixed`', svg.querySelectorAll('rect[data-fault]').length === 3 && svg.querySelectorAll('rect[data-fix]').length === 3 && words(chart.querySelector('[data-sys="faults"]')) === '3 fixed');
check('the faults sit at 02:30, 04:02, 04:12', [...svg.querySelectorAll('rect[data-fault]')].map((r) => r.getAttribute('data-fault')).join(',') === '02:30,04:02,04:12');
check('Proofs · 644 and its four tasks', [...chart.querySelectorAll('.v-lab')].map(words).filter((x) => /^(Proofs|Mine|Refine|Build \d|Raid \d)/.test(x)).join(' · ') === 'Proofs · 644 · Mine 214 · Refine 188 · Build 236 · Raid 6');
check('next ~11:33 · 54', [...chart.querySelectorAll('.v-lab')].some((l) => words(l) === 'next ~11:33 · 54'));
check('55 last hour · 1 refused', [...chart.querySelectorAll('.v-lab')].map(words).filter((x) => /^\d+ (last hour|refused)$/.test(x)).join(' · ') === '55 last hour · 1 refused');
check('the ramp: list "Proofs per 10-minute bin"', !!h.querySelector('.v-lg[aria-label="Proofs per 10-minute bin"]'));
check('the window ladder (24h checked)', h.querySelector('[data-card="health"] [role="radiogroup"][aria-label="Window"] [aria-checked="true"]').textContent === '24h');
// The readout row under the axis: Now by default; arrows step bins.
const ro = h.querySelector('[data-card="health"] .v-tip[role="status"]');
check('the readout row says now: 07:13 · Last hour 55 signed · 1 refused', /^now 07:13 Last hour 55 signed 1 refused$/.test(spaced(ro)), spaced(ro));
check('the chart is one stop, described by the readout', chart.tabIndex === 0 && chart.getAttribute('aria-describedby') === ro.id);
const bins = viz.bins.length;
const i0402 = viz.bins.findIndex((t) => hh(t) === '04:00');
for (let i = 0; i < bins - 1 - i0402; i++) key(chart, 'ArrowLeft');
check('← to 04:02: Stopped under a minute, after: Degraded · relay 2', /^04:00 Stopped under a minute after: Degraded · relay 2 signer link down/.test(spaced(ro.querySelector('.v-tipv'))), spaced(ro.querySelector('.v-tipv')));
check('…and Damage control\'s restart in the feed-line grammar', /ORDER Damage control restarted signer link/.test(spaced(ro.querySelector('.fl'))), spaced(ro.querySelector('.fl')));
key(chart, 'n');
check('N jumps to now', /^now 07:13/.test(spaced(ro)));
// ⋯: Show as table · Copy systems log
const more = h.querySelector('[data-card="health"] .door.more');
check('⋯ is named "Health, more"', more.getAttribute('aria-label') === 'Health, more');
more.click();
await tick();
const items = [...h.querySelectorAll('[role="menuitem"]')].map(words);
check('⋯ holds Show as table · Copy systems log', items.join(' · ') === 'Show as table · Copy systems log', items.join(' · '));
[...h.querySelectorAll('[role="menuitem"]')].find((b) => words(b) === 'Show as table').click();
await tick();
const table = h.querySelector('[data-sys="health-table"]');
check('Show as table: one row per bin, markers as a column', !table.hidden && table.querySelectorAll('tbody tr').length === bins && chart.parentNode.hidden === true);
const row0402 = [...table.querySelectorAll('tbody tr')].find((tr) => tr.children[0].textContent === '04:00');
check('…the 04:00 row reads Stopped with its fault and fix', row0402 && row0402.children[1].textContent === 'Stopped' && /fault 04:02/.test(row0402.children[6].textContent) && /fixed 04:02/.test(row0402.children[6].textContent), row0402 && spaced(row0402));
h.querySelector('[data-card="health"] .door.more').click();
await tick();
[...host().querySelectorAll('[role="menuitem"]')].find((b) => words(b) === 'Copy systems log').click();
await until(() => w.__HARNESS_SYSTEM__.exports === 1 && host().querySelector('.sys-res [role="status"]'));
check('Copy systems log exports once, with its result line', /Copied systems log · 23\.4 MB/.test(words(host().querySelector('.sys-res'))));
// StatusChanged: the verdict moves when Rust says so, and is said politely.
w.__HARNESS_EMIT__('status-changed', stopped);
await until(() => /Stopped/.test(words(pill())));
check('status-changed redraws the verdict', words(pill()) === 'Stopped · signer link');
const live = lead().querySelector('[data-sys="head"] [aria-live="polite"]');
check('a polite live region says it once: `System stopped: signer link.`', !!live && words(live) === 'System stopped: signer link.', words(live));
w.__HARNESS_EMIT__('status-changed', ST);
await until(() => /Degraded/.test(words(pill())));
check('…and when it ends: `System back to degraded: relay 2.`', words(lead().querySelector('[data-sys="head"] [aria-live="polite"]')) === 'System back to degraded: relay 2.');
// The window ladder reads the asked window.
host().querySelector('[data-card="health"] [data-rung="8h"]').click();
await until(() => w.__HARNESS_CALLS__.some((c) => c.cmd === 'viz_health' && c.args.window === '8h') && /^Health, 8 hours/.test(host().querySelector('[data-sys="health-chart"] svg').getAttribute('aria-label')));
check('8h reads viz_health {window: 8h} and keeps the 14 lanes', host().querySelectorAll('[data-sys="health-chart"] [data-lane]').length === 14 && w.localStorage.getItem('structs.system.window') === '8h');
host().querySelector('[data-card="health"] [data-rung="24h"]').click();
await until(() => /^Health, 24 hours/.test(host().querySelector('[data-sys="health-chart"] svg').getAttribute('aria-label')));

// ══════════════════════════════════════════════════════════════════════════
console.log('— Signing (Y1 2; moved from ledger.js)');
w.location.hash = '#/ledger/signing';
await until(() => /#\/system\/signing$/.test(w.location.hash) && host() && host().getAttribute('data-tab') === 'signing' && host().querySelector('[data-card="results"] .fl'));
check('the old `ledger/signing` door lands on System › Signing', /#\/system\/signing$/.test(w.location.hash) && tabs().join(' · ') === 'Health · Signing* · Settings', tabs().join(' · '));
let q = host().querySelector('[data-card="queue"]');
check('Queue · 3', words(q.querySelector('h2')) === 'Queue · 3');
check('…no Signs as column while Show accounts is off', [...q.querySelectorAll('thead th')].map(words).slice(0, 4).join('|') === '#|Plan|Actor|State', [...q.querySelectorAll('thead th')].map(words).join('|'));
let qr = [...q.querySelectorAll('tbody tr')];
check('the in-flight row signs, with no controls', /signing/.test(words(qr[0])) && !qr[0].querySelector('button'));
check('actors are their Orders', words(qr[0].children[2]) === 'ORDER Harvest' && words(qr[2].children[2]) === 'ORDER Build');
check('reorder buttons are named', !!q.querySelector('[aria-label="Move Explore a new planet for Ivo-61 down"]'));
check('no stop control in the tab (Hold ▾ is the strip\'s)', !/Pause signer|Stand down|Hold all/.test(words(host().querySelector('[data-card="queue"]'))));
q.querySelector('[aria-label="Move Extractor on Tamsin-30 up"]').click();
await until(() => w.__HARNESS_Y1__.mutates.length === 1);
check('↑ is mcp_tx_mutate move_up', JSON.stringify(w.__HARNESS_Y1__.mutates[0]) === JSON.stringify({ op: 'move_up', id: 'tx-3' }));
await until(() => /Extractor/.test(words(host().querySelectorAll('[data-card="queue"] tbody tr')[1])));
check('the next read shows the new order', /Extractor/.test(words(host().querySelectorAll('[data-card="queue"] tbody tr')[1])));
let res = host().querySelector('[data-card="results"]');
check('Results with its hour', /^Results 06:13–07:13 · now/.test(spaced(res.querySelector('.pnl-h'))), spaced(res.querySelector('.pnl-h')));
const by = () => [...host().querySelectorAll('[data-card="results"] [role="radiogroup"][aria-label="By"] [role="radio"]')].map(spaced);
check('By: All 55 · You 0 · Agent 0 · Order 55', by().join(' · ') === 'All 55 · You 0 · Agent 0 · Order 55', by().join(' · '));
const chips = () => [...host().querySelectorAll('[data-card="results"] [data-pick]')].map(spaced);
check('Order chips: Harvest 38 · Build 8 · Defend 4 · Raid 4 · Rebuild losses 1', chips().join(' · ') === 'Harvest 38 · Build 8 · Defend 4 · Raid 4 · Rebuild losses 1', chips().join(' · '));
check('a refusal and the agent\'s acts are not results', !/not sent|PING|quota/.test(words(res.querySelector('.feed'))));
const lh = host().querySelector('[data-card="lasthour"]');
const bars = [...lh.querySelectorAll('[data-bar]')].map((b) => words(b) + ' ' + words(b.nextSibling));
check('Last hour draws the same tally as bars, then Agent, You, Refused', bars.join(' · ') === 'Harvest 38 · Build 8 · Defend 4 · Raid 4 · Rebuild losses 1 · Agent 0 · You 0 · Refused 1', bars.join(' · '));
check('…as an img with a sentence', /Order 55, Harvest 38, Build 8, Defend 4, Raid 4, Rebuild losses 1; Agent 0; You 0; 55 signed; refused 1\./.test(lh.querySelector('svg').getAttribute('aria-label')));
key(host().querySelector('[data-by="ALL"]'), 'ArrowRight');
key(host().querySelector('[data-by="YOU"]'), 'ArrowRight');
await tick();
check('By Agent (arrows move the radio; remembered)', w.localStorage.getItem('structs.ledger.by') === 'AGENT');
res = host().querySelector('[data-card="results"]');
check('By Agent says what it did before what it signed: Agent · 5 acts · 0 signed', words(res.querySelector('[data-sys="agent-acts"] .sec')) === 'Agent · 5 acts · 0 signed', words(res.querySelector('[data-sys="agent-acts"]')));
check('…Sent to others · 1 (the Ping) and Settings changed · 4', words(res.querySelector('[data-sys="agent-sent"]')) === 'Sent to others · 1' && words(res.querySelector('[data-sys="agent-changed"]')) === 'Settings changed · 4');
check('…the Order toggles are disabled while By is Agent', [...res.querySelectorAll('[data-pick]')].every((b) => b.getAttribute('aria-disabled') === 'true'));
host().querySelector('[data-by="ALL"]').click();
await tick();
host().querySelector('[data-pick="Build"]').click();
await tick();
check('an Order toggle filters to that Order', host().querySelector('[data-by="ORDER"]').getAttribute('aria-checked') === 'true' && /Build/.test(words(host().querySelector('[data-card="results"] .fl'))));
// Hold ▾ › Stand down: what still signs, and Signing 3 → 2 (Y1 2b).
await w.Orders.hold('stand_down');
await until(() => host().querySelector('[data-card="orders"]') && words(host().querySelector('[data-card="queue"] h2')) === 'Queue · 2');
check('after Stand down the queue reads 2 (Build\'s retry left it)', words(host().querySelector('[data-card="queue"] h2')) === 'Queue · 2' && !/Extractor/.test(words(host().querySelector('[data-card="queue"]'))));
const ob = host().querySelector('[data-card="orders"]');
check('Orders · 14 by state: holding · 6 · running · 7 · blocked by power · 1', words(ob.querySelector('h2')) === 'Orders · 14' && [...ob.querySelectorAll('dt')].map(words).join(' · ') === 'holding · 6 · running · 7 · blocked by power · 1', [...ob.querySelectorAll('dt')].map(words).join(' · '));
check('…Military Defend · Response · Raid · Patrol · Rebuild losses, Patrol stays held', /Military Defend · Response · Raid · Patrol · Rebuild losses \(held by you 06:31, stays held\)/.test(spaced(ob)), spaced(ob));
check('…Running names System\'s two', /System Delegation · Damage control/.test(spaced(ob)));
check('…blocked by power: Industry Replicate', /blocked by power · 1 Industry Replicate/.test(spaced(ob)), spaced(ob));
await w.Orders.resume(['defend', 'response', 'raid', 'rebuild_losses', 'build']);
await until(() => !host().querySelector('[data-card="orders"]'));
check('Resume: the list by state leaves with the stand-down', !host().querySelector('[data-card="orders"]'));

// ══════════════════════════════════════════════════════════════════════════
console.log('— Settings (Y1 3)');
w.location.hash = '#/system/settings';
await until(() => host() && host().getAttribute('data-tab') === 'settings' && host().querySelector('[data-set="protect"] [role="switch"]:not([aria-disabled])') && /GPU/.test(words(host().querySelector('[data-set="engine"]'))));
const set = () => host().querySelector('[data-sys="settings"]');
{
  const original=w.__TAURI__.core.invoke; let rejectOpen, attempts=0;
  w.__TAURI__.core.invoke=(name,args)=>name==='desktop_account_open'?(attempts++,new Promise((_,reject)=>{rejectOpen=reject;})):original(name,args);
  const open=host().querySelector('[data-open-game-account]');open.click();open.click();
  check('game account launch suppresses repeat requests', attempts===1 && open.disabled);
  rejectOpen('unavailable');await tick();
  check('game account launch failure is retryable', /Could not open/.test(words(host().querySelector('.sys-game-account [role=status]'))) && !open.disabled);
  w.__TAURI__.core.invoke=(name,args)=>name==='desktop_account_open'?Promise.resolve({requested:true}):original(name,args);
  open.click();await tick();
  check('game account launch directs the player to the game window', /Continue in the game window/.test(words(host().querySelector('.sys-game-account [role=status]'))));
  w.__TAURI__.core.invoke=original;
}
check('H2 Settings · 9, this machine', spaced(host().querySelector('[data-card="settings"] .pnl-h')) === 'Settings · 9 this machine');
check('list "Settings, 9" of 9 rows', set().getAttribute('aria-label') === 'Settings, 9' && set().querySelectorAll('[role="listitem"]').length === 9);
const titles = [...set().querySelectorAll('[data-set] .who .t')].map(words);
check('the nine rows in Y1\'s order', titles.join(' · ') === 'Engine · Access · Notifications · Policies · Doctrine · Protect my own planet and fleet · Prices · Input · Show accounts', titles.join(' · '));
const val = (k) => words(set().querySelector('[data-set="' + k + '"] .s2'));
check('Engine: GPU · 12.4 MH/s · 2 proofs at once · start at difficulty 5 · auto-tune on', val('engine') === 'GPU · 12.4 MH/s · 2 proofs at once · start at difficulty 5 · auto-tune on', val('engine'));
check('Access: web board off · agent …', /^web board off · agent last call 07:13$/.test(val('access')), val('access'));
check('Notifications: 16 routes · Needs you from 6', val('notifications') === '16 routes · Needs you from 6', val('notifications'));
check('Policies: one word each', val('policies') === 'Agent cards on · Agent posts as you on · Command opens itself off', val('policies'));
check('Doctrine reads Military\'s Doctrine only: Raid calls off after 45 min · Patrol: holding', val('doctrine') === 'Raid calls off after 45 min · Patrol: holding', val('doctrine'));
check('Prices: Starfighter 300 α (never ore)', val('prices') === 'Starfighter 300 α', val('prices'));
check('Input: ▲ acts (revoke, remove): press and hold 1 s', val('input') === '▲ acts (revoke, remove): press and hold 1 s');
check('Show accounts: off · signers named in Tickets', val('accounts') === 'off · signers named in Tickets');
// Protect: the switch's one home; off describes itself by its visible line.
const prow = () => set().querySelector('[data-set="protect"]');
const psw = () => prow().querySelector('[role="switch"]');
check('Protect off is drawn off (Vesk\'s fixture)', psw().getAttribute('aria-checked') === 'false' && !psw().classList.contains('on'));
check('Protect off describes itself by its visible line', val('protect') === 'Off. On: a raid on your planet brings your fleet home (ending any raid of yours), and Defend guards your Command Ship.', val('protect'));
check('…the switch is named, and described by that line', psw().getAttribute('aria-label') === 'Protect my own planet and fleet' && d.getElementById(psw().getAttribute('aria-describedby')) === prow().querySelector('.s2'));
check('…no explainer beside it (one line, one switch)', prow().querySelectorAll('p, .hint').length === 0);
// Focus order runs forward: every row's control after its words, rows top to bottom.
const stops = [...set().querySelectorAll('button, a, [tabindex="0"]')].filter((n) => !n.closest('[aria-disabled="true"]'));
const stopNames = stops.map((n) => n.getAttribute('aria-label') || words(n));
check('focus order runs forward', stopNames.join(' → ') === 'Edit Engine → Edit Access → Edit Notifications → Edit Policies → Open Military, Doctrine → Protect my own planet and fleet → Edit Prices → Edit Input → Show accounts', stopNames.join(' → '));
check('…and the DOM puts each switch after its line', [...set().querySelectorAll('[role="switch"]')].every((t) => t.previousElementSibling && t.previousElementSibling.classList.contains('who')));
psw().click();
await until(() => w.__HARNESS_Y1__.protect.length === 1 && psw().getAttribute('aria-checked') === 'true');
check('flipping it writes mcp_protect_set {protect_own: true}', JSON.stringify(w.__HARNESS_Y1__.protect[0]) === JSON.stringify({ protect_own: true }));
check('…on reads `On: …`', /^On: a raid on your planet brings your fleet home/.test(val('protect')));
check('…one result line with Undo', /Protect my own planet and fleet on/.test(words(host().querySelector('[data-card="settings"] .sys-res'))) && !!host().querySelector('[data-card="settings"] .sys-res [data-inverse="undo"]'));
check('…focus lands on the result line, which holds Undo', d.activeElement === host().querySelector('[data-card="settings"] .sys-res .res'));
host().querySelector('[data-card="settings"] .sys-res [data-inverse="undo"]').click();
await until(() => w.__HARNESS_Y1__.protect.length === 2 && psw().getAttribute('aria-checked') === 'false');
check('Undo turns it back off', JSON.stringify(w.__HARNESS_Y1__.protect[1]) === JSON.stringify({ protect_own: false }));
check('nothing in this file pre-sets Protect off', !/protect_own:\s*false/.test(src));
// Engine: Edit ▸ opens its Ticket beside the list.
const editE = () => set().querySelector('[data-edit="engine"]');
editE().click();
const tk = () => host().querySelector('[data-sys="ticket-col"] [data-setting="engine"]');
await until(() => tk() && tk().querySelector('[data-plan]'));
check('Edit Engine opens the Ticket beside the list (its right column)', !!tk() && !set().contains(tk()));
check('…the row stays selected, Edit aria-expanded', set().querySelector('[data-set="engine"]').classList.contains('sel') && editE().getAttribute('aria-expanded') === 'true');
check('…its header names this machine, not a signer', /^Engine this machine/.test(spaced(tk().querySelector('.pnl-h'))), spaced(tk().querySelector('.pnl-h')));
check('…fields: Hashing · Engine · Start at difficulty · Proofs at once · Auto-tune', [...tk().querySelectorAll('.fld > label')].map(words).join(' · ') === 'Hashing · Engine · Start at difficulty · Proofs at once' && /Auto-tune from solve history/.test(words(tk())));
check('…Engine is a radiogroup on Auto', tk().querySelector('[role="radiogroup"] [aria-checked="true"]').getAttribute('data-value') === 'auto');
check('…Proofs at once has focus', d.activeElement === tk().querySelector('[data-field="max_concurrent"]'));
key(tk().querySelector('[data-field="max_concurrent"]'), 'ArrowUp');
await until(() => /Proofs at once/.test(words(tk().querySelector('.eff'))));
check('Proofs at once 2 → 3 (described "was 2")', words(tk().querySelector('[data-field="max_concurrent"]')) === '3' && /was 2/.test(words(tk())));
check('Effect: Proofs at once 2 → 3 · Each proof 6.2 → 4.1 MH/s of 12.4 MH/s · Signs none', spaced(tk().querySelector('.eff')) === 'Proofs at once 2 → 3 Each proof 6.2 → 4.1 MH/s of 12.4 MH/s Signs none', spaced(tk().querySelector('.eff')));
check('the plan: Save Engine · 3 proofs at once', /^Save Engine 3 proofs at once/.test(spaced(tk().querySelector('[data-plan]'))), spaced(tk().querySelector('[data-plan]')));
tk().querySelector('[data-plan]').click();
await until(() => w.__HARNESS_Y1__.cfg.length === 1 && /Engine · 3 proofs at once/.test(words(host().querySelector('[data-card="settings"] .sys-res'))));
check('Save writes mcp_config_set {domain: hash, payload: {max_concurrent: 3}}', JSON.stringify(w.__HARNESS_Y1__.cfg[0]) === JSON.stringify({ domain: 'hash', payload: { max_concurrent: 3 } }));
check('…✓ Engine · 3 proofs at once · Undo', !!host().querySelector('[data-card="settings"] .sys-res [data-inverse="undo"]'));
await until(() => /3 proofs at once/.test(val('engine')));
check('…the row reads its new value; the Ticket closed', /3 proofs at once/.test(val('engine')) && !tk());
host().querySelector('[data-card="settings"] .sys-res [data-inverse="undo"]').click();
await until(() => w.__HARNESS_Y1__.cfg.length === 2);
check('Undo writes the old value back', JSON.stringify(w.__HARNESS_Y1__.cfg[1]) === JSON.stringify({ domain: 'hash', payload: { max_concurrent: 2 } }));
// Esc closes a Ticket and returns focus to Edit.
editE().click();
await until(() => tk() && tk().querySelector('[data-plan]'));
key(tk().querySelector('[data-field="max_concurrent"]'), 'Escape');
await until(() => !tk());
check('Esc closes the Ticket and returns focus to Edit Engine', !tk() && d.activeElement === editE() && editE().getAttribute('aria-expanded') === 'false');
// Access: the web board, a native Ticket.
set().querySelector('[data-edit="access"]').click();
const atk = () => host().querySelector('[data-sys="ticket-col"] [data-setting="access"]');
await until(() => atk() && atk().querySelector('[data-plan]'));
atk().querySelector('[role="switch"]').click();
await until(() => /Web board off → on/.test(spaced(atk().querySelector('.eff'))));
check('Access: Web board off → on, Signs none', /Web board off → on/.test(spaced(atk().querySelector('.eff'))) && /Signs none/.test(spaced(atk().querySelector('.eff'))), spaced(atk().querySelector('.eff')));
atk().querySelector('[data-plan]').click();
await until(() => w.__HARNESS_Y1__.cfg.length === 3);
check('…Save writes {domain: web_board, payload: {enabled: true}}', JSON.stringify(w.__HARNESS_Y1__.cfg[2]) === JSON.stringify({ domain: 'web_board', payload: { enabled: true } }));
await until(() => /web board on/.test(val('access')));
check('…the row reads web board on', /^web board on/.test(val('access')));
// Notifications, Prices, Input open beside the list too.
set().querySelector('[data-edit="notifications"]').click();
await until(() => host().querySelector('[data-sys="ticket-col"] [data-ticket="notifications"] table[role="grid"]'));
check('Notifications: its Ticket is the routing table, beside', !!host().querySelector('[data-sys="ticket-col"] [data-ticket="notifications"] tr[data-row="raid_on_us"]'));
set().querySelector('[data-edit="input"]').click();
await until(() => host().querySelector('[data-sys="ticket-col"] [data-hold-mode]'));
const modes = [...host().querySelectorAll('[data-hold-mode]')];
check('Input: Press and hold 1 s | Press, then confirm', modes.map(words).join(' | ') === 'Press and hold 1 s | Press, then confirm');
modes[1].click();
await until(() => w.localStorage.getItem('structs.input.hold') === 'confirm');
check('choosing Press, then confirm is kept; Ticket.inputMode follows', w.Ticket.inputMode() === 'confirm' && /press, then confirm/.test(val('input')));
host().querySelector('[data-card="settings"] .sys-res [data-inverse="undo"]').click();
await tick();
check('Undo returns to Press and hold 1 s', w.localStorage.getItem('structs.input.hold') == null);
set().querySelector('[data-edit="prices"]').click();
await until(() => host().querySelector('[data-sys="ticket-col"] [data-item="struct:3"]'));
const pr = (it) => host().querySelector('[data-sys="ticket-col"] [data-item="' + it + '"]');
pr('struct:3').querySelector('input').value = '350';
pr('struct:3').querySelector('button').click();
await until(() => w.__HARNESS_SYSTEM__.prices.length === 1 && /Starfighter priced 350 α/.test(words(host().querySelector('[data-card="settings"] .sys-res'))));
check('Prices: Set signs nothing (mcp_board_prices_set {item, alpha})', JSON.stringify(w.__HARNESS_SYSTEM__.prices[0]) === JSON.stringify({ item: 'struct:3', alpha: 350 }) && val('prices') === 'Starfighter 350 α');
// Show accounts: every row names its signer.
set().querySelector('[data-switch="accounts"]').click();
await until(() => w.__HARNESS_Y1__.prefs.length === 1 && /^on · every row names its signer$/.test(val('accounts')));
check('Show accounts writes mcp_ui_prefs_set {show_accounts: true}', JSON.stringify(w.__HARNESS_Y1__.prefs[0]) === JSON.stringify({ show_accounts: true }));
// Doctrine is a door to Military's Doctrine, never a second editor.
check('Doctrine has a door, no Edit', !!set().querySelector('[data-set="doctrine"] a.door') && !set().querySelector('[data-set="doctrine"] [data-edit]'));
w.location.hash = '#/system/signing';
await until(() => host().getAttribute('data-tab') === 'signing' && host().querySelector('[data-card="queue"] thead'));
q = host().querySelector('[data-card="queue"]');
check('with Show accounts on the queue gains Signs as', [...q.querySelectorAll('thead th')].map(words).slice(0, 5).join('|') === '#|Plan|Actor|Signs as|State');
qr = [...q.querySelectorAll('tbody tr')];
check('…a replicant reads ‹name› · replicant, never its index', words(qr[0].children[3]) === 'Marek-9 · replicant', words(qr[0].children[3]));

// ══════════════════════════════════════════════════════════════════════════
console.log('— doors into the room');
w.location.hash = '#/system/notifications';
await until(() => /#\/system\/settings$/.test(w.location.hash) && host().querySelector('[data-sys="ticket-col"] [data-ticket="notifications"]') && tabs().join(' · ') === 'Health · Signing · Settings*');
check('`system/notifications` opens Settings with the routing table beside', /#\/system\/settings$/.test(w.location.hash) && tabs().join(' · ') === 'Health · Signing · Settings*', w.location.hash + ' ' + tabs().join(' · '));
w.location.hash = '#/system/engine';
await until(() => /#\/system\/settings$/.test(w.location.hash) && host().querySelector('[data-setting="engine"]'));
check('`system/engine` opens the Engine Ticket', !!host().querySelector('[data-setting="engine"]'));
key(host().querySelector('[data-setting="engine"] [data-field="max_concurrent"]'), 'Escape');
w.location.hash = '#/system/health';
await until(() => host().getAttribute('data-tab') === 'health');
// The feed's `order:protect` subject: Protect's versions ride the Orders' revisions.
w.Command.openDossier('order', 'protect');
await until(() => /#\/system\/settings$/.test(w.location.hash) && host().getAttribute('data-tab') === 'settings' && d.activeElement && d.activeElement.getAttribute('data-switch') === 'protect');
check('the feed\'s `order:protect` door opens the Protect row, its switch focused', d.activeElement && d.activeElement.getAttribute('data-switch') === 'protect', d.activeElement && d.activeElement.outerHTML.slice(0, 80));
check('…and no Order Dossier opens for it', !d.getElementById('dossier-pane') || d.getElementById('dossier-pane').classList.contains('hidden'));
const fl = w.FeedLine.node({ id: 'p1', t_ms: Date.now(), actor: 'YOU', words: 'Protect off · from Settings', subject: { kind: 'order', id: 'protect', label: 'Protect' } }, { doc: d });
d.body.appendChild(fl);
w.location.hash = '#/system/health';
await until(() => host().getAttribute('data-tab') === 'health');
fl.querySelector('a.ref[data-kind="order"]').click();
await until(() => host().getAttribute('data-tab') === 'settings');
check('…from a feed line\'s own link too', host().getAttribute('data-tab') === 'settings');
w.Command.openDossier('order', 'raid');
await tick(60);
check('other Orders still open their Dossier', d.getElementById('dossier-pane').getAttribute('data-id') === 'raid');
w.close();

// ══════════════════════════════════════════════════════════════════════════
console.log('— escaping: a hostile name is text');
dom = await load('?fixture=system&hostile=1#/system/health', { 'structs.ui.accounts': '1' });
w = dom.window; d = w.document;
await until(() => d.getElementById('cmd-native-system') && d.getElementById('cmd-native-system').querySelector('[data-part="relay1"]'));
check('a hostile part word is text', /<img src=x/.test(words(d.getElementById('cmd-native-system').querySelector('[data-part="relay1"]'))));
await w.__HARNESS_FIXTURES__.mcp_ui_prefs_set({ show_accounts: true });
w.location.hash = '#/system/signing';
await until(() => d.getElementById('cmd-native-system').querySelector('[data-card="queue"] tbody tr:nth-child(2) td:nth-child(4)'));
await tick(100);
const q2 = d.getElementById('cmd-native-system').querySelector('[data-card="queue"]');
check('a hostile queued plan is text', /<img src=x onerror/.test(words(q2.querySelector('tbody tr:nth-child(2) td:nth-child(2)'))));
check('a hostile replicant name is text in Signs as', /<img src=x onerror="window.__PWN__=1"> · replicant/.test(words(q2.querySelector('tbody tr:nth-child(2) td:nth-child(4)'))), words(q2.querySelector('tbody tr:nth-child(2)')));
check('no img element was made from it', !q2.querySelector('img'));
check('no markup from the app ran', !w.__PWN__);
w.close();

// ══════════════════════════════════════════════════════════════════════════
console.log('— lint');
for (const f of ['system.js']) {
  const s = readFileSync(resolve(repo, 'frontend', f), 'utf8');
  check(f + ': no innerHTML / insertAdjacentHTML', !/innerHTML|insertAdjacentHTML/.test(s));
  check(f + ': no var() fallback', !/var\(--[a-z0-9-]+\s*,/.test(s));
  check(f + ': no xs icon', !/icon-xs|sui-icon-xs/.test(s));
  check(f + ': no px and no hex', !/\d+px\b/.test(s) && !/#[0-9a-fA-F]{3,6}\b/.test(s));
}
// r24 Phase 7: the History door is gone; `ledger/signing` reaches Signing by command.js MOVED alone.
check('ledger.js is retired', !existsSync(resolve(repo, 'frontend', 'ledger.js')));
check('…and no page loads it', !/ledger\.js/.test(readFileSync(resolve(repo, 'frontend', 'command.html'), 'utf8')));

console.log(failures ? `\n${failures} FAILED` : '\nall ok');
process.exit(failures ? 1 : 0);
