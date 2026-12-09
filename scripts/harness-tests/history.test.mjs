// Characters and history (r24 Phase 6A, board H1 frames 1–4 and 4r): Now's Log by
// watch, a rival's page, a replicant's service record, a guild's week.
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/history.test.mjs
//
// The world is `?fixture=sitrep&record=1` (make_harness.sh, _fixtures_record.js):
// 07:13 Dec 1, you left 22:40; the night's 29 lines (19 in view), Kestrin's and
// Oriel-88's 14 days, Orbital Hydro's week. &contest=0 runs no contest; &rally=1
// adds 4r's rally line; &hostile=1 names Halcyon and Grell with markup.
import { JSDOM } from 'jsdom';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const harness = resolve(repo, 'frontend', '_harness_command.html');
for (const f of [harness, resolve(repo, 'frontend', '_fixtures_record.js')]) {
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
const words = (n) => (n ? fold(n.textContent) : '');
const errors = [];
function load(query, hash) {
  return JSDOM.fromFile(harness, {
    url: pathToFileURL(harness).href + query + hash, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) {
      const mem = new Map();
      Object.defineProperty(w, 'localStorage', { configurable: true, value: { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear() } });
      w.focus = () => {};
      w.addEventListener('error', (e) => errors.push(String(e.message)));
    },
  });
}
const calls = (w, cmd) => (w.__HARNESS_CALLS__ || []).filter((c) => c.cmd === cmd);

// ══════════════════════════════════════════════════════════════════════════
console.log('— H1:1 · the Log by watch');
let dom = await load('?fixture=sitrep&record=1', '#/sitrep/stream');
let w = dom.window, d = w.document;
const card = () => d.querySelector('.hist-logcard');
await until(() => card() && card().querySelectorAll('.hist-watch').length === 3, 20000);
const watches = () => [...card().querySelectorAll('.hist-watch')];
check('three watches, newest first, headed by clock times only (the naval name its title)',
  watches().map((g) => words(g.querySelector('h3'))).join(' | ') === '04:00–07:13 | 00:00–04:00 | 22:40–00:00'
  && watches().map((g) => g.querySelector('h3').title).join(',') === 'Morning watch,Middle watch,First watch',
  watches().map((g) => words(g.querySelector('h3')) + '/' + g.querySelector('h3').title).join(' | '));
const tallies = watches().map((g) => words(g.querySelector('.hist-tally')));
check('CANON\'s heads: `by us 2 · 2 hulls lost · 53 mined`', tallies[0] === 'by us 2 · 2 hulls lost · 53 mined', tallies[0]);
check('…`by us 1 landed · on us 2 · 0 ore lost · 62 refined`', tallies[1] === 'by us 1 landed · on us 2 · 0 ore lost · 62 refined', tallies[1]);
check('…`by us 1 defeated · 1 Command Ship lost · 54 mined`', tallies[2] === 'by us 1 defeated · 1 Command Ship lost · 54 mined', tallies[2]);
check('…each tally on the head\'s row (one string seen and spoken)', watches().every((g) => g.querySelector('.hist-wh .hist-tally')));
const kept = () => watches().map((g) => g.querySelectorAll(':scope > .feed > .fl').length);
check('19 lines in view (12 · 6 · 1); the machine folds into `7 more` · `2 more` · `1 more` at each watch\'s end',
  kept().join(',') === '12,6,1' && watches().map((g) => words(g.querySelector('.hist-more'))).join(',') === '7 more,2 more,1 more', kept().join(',') + ' / ' + watches().map((g) => words(g.querySelector('.hist-more'))).join(','));
check('…folded: Harvest, Infuse, the rebuild, North Ring, Damage control (no Order but Raid and Patrol in view)',
  watches().every((g) => [...g.querySelectorAll(':scope > .feed > .fl[data-actor="ORDER"]')].every((n) => /^(Raid|Patrol)\b/.test(fold(n.querySelector('.fl-w').textContent).replace(/^ORDER /, '')))));
const moreB = watches()[0].querySelector('.hist-more');
check('…a fold is a line button with aria-expanded, named by its watch', moreB.getAttribute('aria-expanded') === 'false' && moreB.getAttribute('aria-label') === 'Show 7 more lines, 04:00–07:13');
moreB.click();
await until(() => watches()[0].querySelectorAll(':scope > .feed > .fl').length === 19, 3000);
check('…opening it shows the watch\'s 19 lines in order, and it reads Hide', watches()[0].querySelectorAll(':scope > .feed > .fl').length === 19 && watches()[0].querySelector('.hist-more').getAttribute('aria-expanded') === 'true');
watches()[0].querySelector('.hist-more').click();
await sleep(50);
check('the head: `Log · since 22:40`, newest first, one polite status `Log, since 22:40, 29 lines`',
  words(card().querySelector('h2')) === 'Log · since 22:40' && card().querySelector('[role=status]').textContent === 'Log, since 22:40, 29 lines', words(card().querySelector('h2')) + ' / ' + card().querySelector('[role=status]').textContent);
check('…the window ends on `22:40 · you left`', words(card().querySelector('.hist-left')) === '22:40 · you left');
const chips = () => [...card().querySelectorAll('.hist-names [data-name]')];
check('Names · 21: the cast, most lines first, ties newest first (Halcyon 3 · Fenwick 3 · Rekt Gang 3 · Kestrin 3 · Orrin 2)',
  words(card().querySelector('.hist-names .lbl-s')) === 'Names · 21' && chips().slice(0, 5).map(words).join(' · ') === 'Halcyon 3 · Fenwick 3 · Rekt Gang 3 · Kestrin 3 · Orrin 2',
  words(card().querySelector('.hist-names .lbl-s')) + ' / ' + chips().slice(0, 5).map(words).join(' · '));
check('…six chips, then `15 more`; a chip is named by its lines (`Kestrin, 3 lines`)', chips().length === 6 && /^15 more$/.test(words(card().querySelector('.hist-names .lb')))
  && card().querySelector('[data-name="1-2207"]').getAttribute('aria-label') === 'Kestrin, 3 lines');
const sb = () => [...card().querySelectorAll('.fl')].find((n) => /Sector Blitz/.test(n.textContent));
check('the 02:50 Sector Blitz line shows while a contest runs (data-ctx contest)', !!sb() && sb().getAttribute('data-ctx') === 'contest');

console.log('\n— H1:2 · press Kestrin, then 14d: a rival\'s page');
card().querySelector('[data-name="1-2207"]').click();
await until(() => card().querySelector('.hist-aside .hist-vsyou'), 5000);
check('the Log narrows to his lines; the window stays (3 since 22:40), the chip pressed, Clear beside it',
  card().querySelector('[role=status]').textContent === 'Log, Kestrin, since 22:40, 3 lines' && card().querySelector('[data-name="1-2207"]').getAttribute('aria-pressed') === 'true' && !!card().querySelector('[data-clear]'),
  card().querySelector('[role=status]').textContent);
card().querySelector('[data-win="14d"]').click();
await until(() => /14 days, 5 lines/.test(card().querySelector('[role=status]').textContent) && card().querySelector('.hist-aside .hist-vsyou'), 5000);
check('14d: `Log, Kestrin, 14 days, 5 lines`', card().querySelector('[role=status]').textContent === 'Log, Kestrin, 14 days, 5 lines', card().querySelector('[role=status]').textContent);
const aside = () => card().querySelector('.hist-aside');
check('vitals say which count is which: `vs you · 2 raids on 2-4410 · 03:10` and `vs the armada · 3 raids · 14 d`',
  words(aside().querySelector('.hist-vsyou')) === 'vs you · 2 raids on 2-4410 · 03:10' && words(aside().querySelector('.hist-vsarmada')) === 'vs the armada · 3 raids · 14 d',
  words(aside().querySelector('.hist-vsyou')) + ' / ' + words(aside().querySelector('.hist-vsarmada')));
check('…his stored ore and the Rival pill (the app\'s grudge)', /310 ore/.test(words(aside().querySelector('.hist-vitals'))) && words(aside().querySelector('.pill')) === 'Rival');
const asideText = words(aside());
check('Between us · armada · 14 d: raids 3 on us · 0 by us, 410 ore and ~11 h 49 m of mining from us, his 1 destroyed · ours 1 hit, Rival · auto since',
  /Raids3 on us · 0 by us/.test(asideText) && /From us410 ore · ~11 h 49 m of mining/.test(asideText) && /Hullshis 1 destroyed · ours 1 hit/.test(asideText) && /StandingRival · auto since/.test(asideText), asideText);
check('Rekt Gang · 14 d: On us 4 · Kestrin 3 · Vell 1; By us 2 · Kade-17, Oriel-88',
  /Rekt Gang · 14 d/.test(asideText) && /On us4 · Kestrin 3 · Vell 1/.test(asideText) && /By us2 · Kade-17, Oriel-88/.test(asideText), asideText);
check('Target is dim under its reasons: resting to his rest\'s end · `310 ore, below your 1,000 floor`',
  /^Target: resting to \w+ \d+ 03:14 · 310 ore, below your 1,000 floor$/.test(words(aside().querySelector('.hist-reason'))) && aside().querySelector('.hist-target .btn').getAttribute('aria-disabled') === 'true',
  words(aside().querySelector('.hist-reason')));
const beganLine = card().querySelector('.fl.hist-began');
check('the oldest raid reads `where it began`, with its door `Review against doctrine ›`', !!beganLine && /where it began/.test(beganLine.textContent) && /Review against doctrine/.test(beganLine.textContent));

console.log('\n— H1:3 · Oriel-88\'s service record');
const ori = [...card().querySelectorAll('.fl a, .fl button')].find((a) => /Oriel-88/.test(a.textContent));
if (ori) ori.click(); else w.StructsHistory.filter('1-4390', 'player', 'Oriel-88');
await until(() => card().querySelector('.hist-aside .hist-hulls'), 5000);
check('service record reads its own 14-day activity regardless of Log range', calls(w,'mcp_feed_lines').some(c=>c.args && c.args.subject && c.args.subject.id==='1-4390' && c.args.limit===1000));
const svc = words(aside());
check('pressing Oriel-88 on a line moves the filter and the record to it: `Log, Oriel-88, 14 days, 5 lines`', card().querySelector('[role=status]').textContent === 'Log, Oriel-88, 14 days, 5 lines', card().querySelector('[role=status]').textContent);
check('Service · 14 d: `Raids 4 · 2 landed, 1 voided, 1 left`', /Raids4 · 2 landed, 1 voided, 1 left/.test(svc), svc);
check('…`Ore taken 800 · to its refining queue` (no refined figure claimed)', /Ore taken800 · to its refining queue/.test(svc) && !/refined/.test(svc));
const R = w.__HARNESS_RECORD__, dw = (t) => { const x = new Date(t); return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][x.getMonth()] + ' ' + x.getDate(); };
check('…`Callsign Oriel-88 since ‹born› · never renamed` (born 19 days before, Nov 12 on the board)', svc.includes('CallsignOriel-88 since ' + dw(R.D(19, 9, 0)) + ' · never renamed'), svc);
check('…its hulls now (Frigate 5-43904 · HP 1 of 3), the lost two dim, and the weakest named with its unit',
  /Frigate5-43904 · HP 1 of 3/.test(svc) && /lostStarfighter, Stealth Bomber/.test(svc) && /weakest Frigate · HP 1 of 3/.test(svc) && /2 hulls lost · 06:40/.test(svc), svc);
check('…its planet raided once (Kestrin, Nov 27, repelled)', /raided 1 time/.test(svc));
card().querySelector('[data-clear]').click();
await until(() => !card().querySelector('.hist-aside'), 3000);
check('Clear drops the filter and keeps the window (14d)', !card().querySelector('.hist-aside') && card().querySelector('[data-win="14d"]').getAttribute('aria-checked') === 'true');

console.log('\n— H1:4 · Orbital Hydro\'s week');
const host = d.body.appendChild(d.createElement('div'));
await w.StructsHistory.chronicle(host, '0-1');
const tally = words(host.querySelector('.hist-chron-tally'));
check('the tally: `by us 56 · 32 landed · on us 10 · 0 ore lost · +4 members` and, while a contest runs, `Sector Blitz 0 → 1,000, second`',
  /^by us 56 · 32 landed · on us 10 · 0 ore lost · \+4 members · Sector Blitz 0 → 1,000, second$/.test(tally), tally);
check('…eight day columns in the chart (Nov 24 partial … Dec 1 partial), one Table with 8 rows', host.querySelectorAll('.v-table tbody tr').length === 8);
check('…the contest lane and words carry data-ctx contest', !!host.querySelector('.hist-chron-tally [data-ctx="contest"]') && !!host.querySelector('.hist-daily [data-ctx="contest"]'));
const chronLines = [...host.querySelectorAll('.hist-chron-lines .fl')].map((n) => fold(n.querySelector('.fl-w').textContent));
check('the week\'s turning points under it: joins, raids both ways, the hunt\'s erased hours, the War plan (no Harvest)',
  chronLines.some((t) => /Ysolde 1-3398 joined/.test(t)) && chronLines.some((t) => /~10 h 46 m of mining erased/.test(t)) && chronLines.some((t) => /published War plan v2/.test(t)) && !chronLines.some((t) => /mine proofs/.test(t)), chronLines.join(' | '));
check('daily comparison exposes numbers and explains estimates', host.querySelectorAll('.hist-daily tbody tr').length===5 && /Member estimates/.test(words(host.querySelector('.hist-daily-note'))));
const tableButton=host.querySelector('.pnl-h button'); tableButton.click();
check('Table switches to the accessible numerical view', tableButton.getAttribute('aria-pressed')==='true' && host.querySelector('.hist-daily-scroll').hidden);
tableButton.click();
const historyInvoke=w.__TAURI__.core.invoke;
w.__TAURI__.core.invoke=(name,args)=>['mcp_chronicle','mcp_feed_lines','terminal_influence_tape'].includes(name)?Promise.reject('offline'):historyInvoke(name,args);
await w.StructsHistory.chronicle(host,'0-1');
check('failed reads identify missing sources without claiming no events', /Daily metrics, Event history, Contest history unavailable/.test(words(host.querySelector('.hist-read-error'))) && !/No turning points/.test(words(host)));
check('missing gains do not reconstruct a constant points history', [...host.querySelectorAll('.hist-daily [data-ctx="contest"] td')].every(td=>words(td)==='Not observed'));
w.__TAURI__.core.invoke=historyInvoke;
host.querySelector('.hist-read-error button').click();
await until(()=>!host.querySelector('.hist-read-error') && host.querySelector('.hist-daily'));
check('retry restores the daily comparison', !host.querySelector('.hist-read-error') && host.querySelectorAll('.hist-daily tbody tr').length===5);
const recordHost=d.body.appendChild(d.createElement('div'));
const recordInvoke=w.__TAURI__.core.invoke;
w.__TAURI__.core.invoke=(name,args)=>['mcp_service_record','mcp_feed_lines'].includes(name)?Promise.reject('offline'):recordInvoke(name,args);
await w.StructsHistory.service(recordHost,'1-999999');
check('failed service record retains exact player and marks activity unavailable', recordHost.getAttribute('data-record-player')==='1-999999' && /Service details, Player activity unavailable/.test(words(recordHost)) && /RaidsUnavailable/.test(words(recordHost)));
check('unknown planet has no empty Map destination', ![...recordHost.querySelectorAll('a')].some(a=>words(a)==='Map'));
check('failed service details do not claim an empty hull list', /Hull data unavailable/.test(words(recordHost)) && !/no hulls read/.test(words(recordHost)));
w.__TAURI__.core.invoke=recordInvoke;
recordHost.querySelector('.hist-read-error button').click();
await until(()=>!recordHost.querySelector('.hist-read-error'));
check('record retry clears the unavailable notice', !recordHost.querySelector('.hist-read-error'));
let releaseOldRecord;
w.__TAURI__.core.invoke=(name,args)=>name==='mcp_service_record'?new Promise(resolve=>{releaseOldRecord=resolve;}):recordInvoke(name,args);
const oldRecord=w.StructsHistory.service(recordHost,'1-999999');
await w.StructsHistory.rival(recordHost,'1-2207');
const newerName=words(recordHost.querySelector('h2'));
releaseOldRecord({registry:{name:'Old record'}});await oldRecord;
check('late service read cannot replace a newer rival record', recordHost.getAttribute('data-record-player')==='1-2207' && words(recordHost.querySelector('h2'))===newerName);
w.__TAURI__.core.invoke=recordInvoke;
const gp = d.body.appendChild(d.createElement('div'));
let drew = false;
w.StructsHistory.guildPage(gp, '0-1', (h) => { drew = true; h.appendChild(d.createElement('p')).textContent = 'overview'; });
check('a guild\'s page carries Overview · Chronicle (tablist), opening on Overview', [...gp.querySelectorAll('[role=tab]')].map(words).join(' · ') === 'Overview · Chronicle' && drew);
dom.window.close();

console.log('\n— 4r · the rally line; no contest; hostile names');
dom = await load('?fixture=sitrep&record=1&rally=1&contest=0&hostile=1', '#/sitrep/stream');
w = dom.window; d = w.document;
await until(() => card() && card().querySelectorAll('.hist-watch').length === 3, 20000);
const first = card().querySelector('.hist-watch .fl');
check('4r: the rally is one GUILD line at the top, folding its five acts (`Show 5 lines`, `Comms ›`)',
  first && first.getAttribute('data-actor') === 'GUILD' && /^Rally · Grell on Mirelle's 2-6377 · repelled · she kept 640 ore · Pike took 880 from Grell's 2-5851 · 0 hulls lost$/.test(fold(first.querySelector('.fl-w').textContent).replace(/^GUILD /, '').replace(/<b onclick="window.__PWN__=2">Grell<\/b>/g, 'Grell'))
  && /Show 5 lines/.test(first.textContent) && /Comms/.test(first.textContent), first && fold(first.textContent));
check('no contest: the 02:50 Sector Blitz line is absent and nothing is left in its place', ![...card().querySelectorAll('.fl')].some((n) => /Sector Blitz/.test(n.textContent)));
check('hostile names render as text: no injected element runs', w.__PWN__ === undefined && !card().querySelector('img[src="x"]') && !card().querySelector('b[onclick]') && /<img src=x onerror=/.test(card().textContent));
const host2 = d.body.appendChild(d.createElement('div'));
await w.StructsHistory.chronicle(host2, '0-1');
check('…and the chronicle drops its contest words and lane with no contest', !/Sector Blitz/.test(words(host2.querySelector('.hist-chron-tally'))) && !host2.querySelector('.hist-daily [data-ctx="contest"]'));

console.log('\n— pure parts');
const FL = w.FeedLine;
check('FeedLine.watchHead names a shared outcome, and leaves out what it has none of', FL.watchHead([{ actor: 'ORDER', order: 'Raid', words: 'X at 2-1 · landed · 10 ore' }]) === 'by us 1 landed' && FL.watchHead([]) === '');
check('…keptInLog: people and raids stay; Harvest folds; a contest REGISTRY line stays', FL.keptInLog({ actor: 'GUILD' }) && !FL.keptInLog({ actor: 'ORDER', order: 'Harvest' }) && FL.keptInLog({ actor: 'REGISTRY', words: 'Sector Blitz · x' }) && !FL.keptInLog({ actor: 'REGISTRY', words: 'relay 2 slow' }));
check('names never match by substring: a 1-220 filter does not take 1-2207\'s lines', w.StructsHistory.model(w.__HARNESS_RECORD__.lines, { from: 0, name: '1-220' }).count === 0);
const src = readFileSync(resolve(repo, 'frontend', 'history.js'), 'utf8');
check('history.js never writes markup (no innerHTML) and is never `window.History`', !/innerHTML/.test(src) && !/window\.History\b/.test(src));
check('no page errors', errors.length === 0, errors.join(' | '));
dom.window.close();
console.log(failures ? '\n' + failures + ' FAILED' : '\nall passed');
process.exit(failures ? 1 : 0);
