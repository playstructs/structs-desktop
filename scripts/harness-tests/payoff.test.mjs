// The raid's payoff (r24 Phase 6A, board P1 frames 1–4): the landing band's words,
// the After action card for a raid by us and for a raid on us, Harm · 14 d.
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/payoff.test.mjs
//
// The world is `?fixture=war&military=1&record=1` (make_harness.sh, _fixtures_record.js):
// raid 2-8812 ended at 382 (Tollan-3 on Halcyon, 3,900 ore, his Refinery offline at
// 375), Kestrin's Nov 18 raid on 2-4410, CANON's 14-day Harm. Hours use the boards'
// 5.9 s block. &contest=0 runs no contest; &hostile=1 names Halcyon with markup.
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
function load(query, hash, pending) {
  return JSDOM.fromFile(harness, {
    url: pathToFileURL(harness).href + query + hash, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) {
      const mem = new Map();
      // A raid window handed this raid over (Payoff.open from raidview-map.js).
      if (pending) mem.set('structs.payoff.after', JSON.stringify({ planet: pending, at_ms: 9e15 }));
      Object.defineProperty(w, 'localStorage', { configurable: true, value: { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear() } });
      w.focus = () => {};
      w.addEventListener('error', (e) => errors.push(String(e.message)));
    },
  });
}
const calls = (w, cmd) => (w.__HARNESS_CALLS__ || []).filter((c) => c.cmd === cmd);

// ══════════════════════════════════════════════════════════════════════════
console.log('— the words (pure; the landing band and the cards share them)');
let dom = await load('?fixture=war&military=1&record=1', '#/war/after', '2-8812');
let w = dom.window, d = w.document;
await until(() => w.Payoff, 5000);
const W = w.Payoff.words;
check('`3,900 ore taken · his store emptied` (ore is ore: never priced in α)', W.oreTaken(3900, true, 'his') === '3,900 ore taken · his store emptied');
check('`4,033 ore to refine · about 1 α a day at this hash`', W.queue(4033, 1) === '4,033 ore to refine · about 1 α a day at this hash', W.queue(4033, 1));
check('…no refinery read: the pace is absent, never invented', W.queue(4033, null) === '4,033 ore to refine' && W.pace(0) === null);
check('`~11 h of refining lost · he took his Refinery offline at 375` (6,710 blocks at 5.9 s)',
  W.ownAct({ kv: { blocks: 6710, block_ms: 5900, type: 'Ore Refinery', work: 'refining', at: 2591375, destroyed: false } }) === '~11 h of refining lost · he took his Refinery offline at 375');
check('hours wear `~`: 7,210 → `~11 h 49 m`, 6,570 → `~10 h 46 m`, 28 → `~2 min 45 s`',
  W.hours(7210, 5900) === '~11 h 49 m' && W.hours(6570, 5900) === '~10 h 46 m' && W.hours(28, 5900) === '~2 min 45 s', [W.hours(7210, 5900), W.hours(6570, 5900), W.hours(28, 5900)].join(' / '));
check('…clears in ~11 years at this hash (one figure, in years)', W.clears(4033, 1) === 'clears in ~11 years at this hash');

console.log('\n— P1:1–2 · the After action leads Military › Raids');
const host = () => d.getElementById('cmd-native-war');
const card = () => host() && host().querySelector('.p1-after');
await until(() => card(), 20000);
check('a raid window\'s `After action ›` lands on Military › Raids (`#/war/after` → raids), the card first', !!card() && host().getAttribute('data-tab') === 'raids' && /#\/war\/raids$/.test(w.location.hash), w.location.hash);
const head = words(card().querySelector('h2'));
check('the head: `After action · Raid 2-8812 · Tollan-3 → Halcyon · landed …`', /^After action · Raid 2-8812 · Tollan-3 → Halcyon · landed \d\d:\d\d$/.test(head), head);
const sec = (name) => card().querySelector('section[aria-labelledby]') && [...card().querySelectorAll('section.p1-sec')].find((s) => words(s.querySelector('h3')) === name);
const ore = words(sec('Ore taken'));
check('Ore taken: `3,900 ore taken · his store emptied · 2-8812 now 0`', ore.includes('3,900 ore taken · his store emptied · 2-8812 now 0'), ore);
check('…where it goes: Tollan-3\'s queue `133 before +3,900 · 4,033`, `4,033 ore to refine · about 1 α a day at this hash`',
  ore.includes('133 before +3,900 · 4,033') && ore.includes('4,033 ore to refine · about 1 α a day at this hash'), ore);
check('…`raidable: Tollan-3 now holds 4,033 ore` and the one lever, `Refining pace ›`', ore.includes('raidable: Tollan-3 now holds 4,033 ore') && /Refining pace/.test(ore));
const text = words(card());
check('ore is never priced in α: no `α` beside an ore figure, no Net', !/[\d,]+ ore[^·]*α/.test(text.replace('about 1 α a day at this hash', '').replace('1 ore → 1 α a proof', '')) && !/\bNet\b/.test(text) && !/3,900\s*α/.test(text));
const broke = words(sec('Broke · by our fire'));
check('Broke · by our fire holds the kill: `Command Ship · destroyed 376 he can\'t shut the window`', broke.includes('Command Ship · destroyed 376 he can\'t shut the window'), broke);
const own = card().querySelector('[role=group][aria-label="His own act"]');
check('His own act, its own group: `~11 h of refining lost · he took his Refinery offline at 375`',
  !!own && words(own).includes('~11 h of refining lost · he took his Refinery offline at 375'), own && words(own));
check('…never counted as hours by our fire: `0 h of his production by our fire`', broke.includes('0 h of his production by our fire') && !words(card().querySelector('.p1-broke')).includes('refining'));
const cost = words(sec('What it cost us'));
check('What it cost us: hulls lost none · Tollan-3\'s Frigate HP 3 → 1 · 1 raid proof 365–382', /Hulls lostnone/.test(cost) && /Tollan-3's Frigate HP 3 → 1/.test(cost) && /1 raid proof · 365–382/.test(cost), cost);
const contest = card().querySelector('[data-ctx="contest"]');
check('the contest line shows while a contest runs (data-ctx contest): `Orbital Hydro +300 · sector 44`', !!contest && words(contest) === 'Orbital Hydro +300 · sector 44', contest && words(contest));
check('…it reads mcp_contest and the tape, and the card reads viz_timeline / mcp_erasures for the planet',
  calls(w, 'viz_timeline').some((c) => c.args.planet === '2-8812') && calls(w, 'mcp_erasures').some((c) => c.args.planet === '2-8812') && calls(w, 'terminal_influence_tape').length > 0);

console.log('\n— P1:3 · the same card for a raid on us (Kestrin, Nov 18)');
const h3 = d.body.appendChild(d.createElement('div'));
await w.Payoff.after(h3, { planet: '2-4410', window: '30d' });
const on = h3.querySelector('.p1-after');
check('the side is ours: `After action · Raid on 2-4410 · Kestrin → you`, a `Record · ‹day›` pill', on && on.getAttribute('data-side') === 'on_us' && /^After action · Raid on 2-4410 · Kestrin → you/.test(words(on.querySelector('h2'))) && /^Record · /.test(words(on.querySelector('.pill'))), on && words(on.querySelector('h2')));
const onText = words(on);
check('Ore taken 410 and where it went: Kestrin\'s refining queue · Rekt Gang', /410 ore taken/.test(onText) && /Kestrin's refining queue · Rekt Gang/.test(onText), onText);
check('Mining hours erased: `Extractor · destroyed ~11 h 49 m of mining erased`, `ripe · ~42 min short`', /Extractor · destroyed ~11 h 49 m of mining erased/.test(onText) && /ripe · ~42 min short/.test(onText), onText);
check('What it cost Kestrin, and his standing: `Rival since ‹Nov 18› · set automatically when he first raided us`', /What it cost Kestrin/.test(onText) && /Rival since \w+ \d+ · set automatically when he first raided us/.test(onText), onText);

console.log('\n— P1:4 · Harm · 14 d (Military › Rivals & allies, the Record\'s door)');
w.Command.go('war', 'rivals');
const harm = () => d.getElementById('war-harm');
await until(() => harm() && harm().querySelector('.p1-harm-tbl'), 15000);
const ht = words(harm());
check('the ledger replaces `no record yet` in #war-harm (Payoff.harm, window 14d)', !!harm().querySelector('.p1-harm') && !/no record yet/.test(ht) && calls(w, 'mcp_harm').some((c) => c.args.window === '14d'));
check('`Raid takes ore; Patrol takes hours.`', ht.includes('Raid takes ore; Patrol takes hours.'));
check('totals in the war\'s units: Ore `4,040 taken · 410 lost`', ht.includes('Ore 4,040 taken · 410 lost'), ht);
check('…Hours by fire `~10 h 46 m by our fire · ~11 h 49 m by theirs`', ht.includes('Hours by fire ~10 h 46 m by our fire · ~11 h 49 m by theirs'), ht);
check('…Lost in raids `~11 h their own acts · Bad Kids`', ht.includes('Lost in raids ~11 h their own acts · Bad Kids'), ht);
check('…Structs destroyed `3 by our fire · 3 by theirs`', ht.includes('Structs destroyed 3 by our fire · 3 by theirs'), ht);
check('Our side of time taken: Pell\'s Extractor on 2-7731, `~10 h 46 m of mining erased`, 86% of a mine cycle',
  /Our side of time taken/.test(ht) && ht.includes('~10 h 46 m of mining erased') && /Vant-21's fire destroyed Pell's Extractor on 2-7731 · 86% of a mine cycle/.test(ht), ht);
const rows = [...harm().querySelectorAll('.p1-harm-tbl tbody tr')];
const row = (g) => rows.find((r) => r.getAttribute('data-guild') === g);
check('one row per guild: Bad Kids · Rekt Gang (Rival) · Lumen Accord (Partner, `never picked · no raids either way`)',
  rows.length === 3 && /Rival/.test(words(row('0-12'))) && /Partner never picked · no raids either way/.test(words(row('0-20'))), rows.map(words).join(' | '));
check('…a zero is words with no bar; a figure pairs ours (upper) with theirs (lower) on one scale',
  !row('0-20').querySelector('svg rect') && !!row('0-9').querySelector('svg rect.v-fy') && !!row('0-12').querySelector('svg rect.v-ft'));
check('…never α for ore: no cell of the ledger prices ore', !rows.some((r) => /α/.test(words(r))));
const ladder = [...harm().querySelectorAll('[data-win]')];
check('the window ladder 1h · 8h · 24h · 7d · 14d · 30d, 14d checked', ladder.map((b) => b.textContent).join(' ') === '1h 8h 24h 7d 14d 30d' && harm().querySelector('[data-win="14d"]').getAttribute('aria-checked') === 'true');
check('the contest column shows while a contest runs', !!harm().querySelector('th[data-ctx="contest"]'));
harm().querySelector('[data-win="7d"]').click();
await until(() => calls(w, 'mcp_harm').some((c) => c.args.window === '7d'), 3000);
check('a rung reads its own window (mcp_harm {window: 7d})', calls(w, 'mcp_harm').some((c) => c.args.window === '7d'));
dom.window.close();

console.log('\n— no contest; a hostile name; the gap');
dom = await load('?fixture=war&military=1&record=1&contest=0&hostile=1', '#/war/after', '2-8812');
w = dom.window; d = w.document;
await until(() => card(), 20000);
check('no contest: the card\'s contest line is absent and the layout closes up', !card().querySelector('[data-ctx="contest"]') && !/sector 44/.test(words(card())));
check('a hostile name is text: the markup shows as words, nothing runs', w.__PWN__ === undefined && !card().querySelector('img[src="x"]') && /<img src=x onerror=/.test(words(card())));
w.Command.go('war', 'rivals');
await until(() => d.getElementById('war-harm') && d.getElementById('war-harm').querySelector('.p1-harm-tbl'), 15000);
check('…and in the Harm ledger; no contest column', w.__PWN__ === undefined && !d.getElementById('war-harm').querySelector('img[src="x"]') && !d.getElementById('war-harm').querySelector('[data-ctx="contest"]'));
const gap = d.body.appendChild(d.createElement('div'));
w.__HARNESS_FIXTURES__.mcp_harm = { heard: false, guilds: [], first_ms: null };
await w.Payoff.harm(gap, { window: '30d' });
check('a window the rollup never wrote reads `no record yet`, never zeros', /no record yet/.test(words(gap)) && !/0 taken/.test(words(gap)));
dom.window.close();

console.log('\n— the landing band (raidview-map.js, P1:1 = S2:4)');
const rv = readFileSync(resolve(repo, 'frontend', 'raidview-map.js'), 'utf8');
const band = rv.slice(rv.indexOf('function endBand('), rv.indexOf('function lostOf('));
check('the band prices no ore in α (no `Net … α`) and says the haul in Payoff\'s words', !/'Net /.test(band) && !/'α'/.test(band) && /W\.oreTaken\(/.test(band) && /W\.queue\(/.test(band) && /W\.ownAct\(/.test(band));
check('…its one Next line, `raidable: …`, his own act in its own group, and focus lands once on `After action ›`',
  /'Next' \+ SEP/.test(band) && /raidable: /.test(band) && /'His own act'/.test(band) && /mem\.afterFocused/.test(band) && /After action /.test(band) && /PO\.open\(mem\.planet\)/.test(band) && /P\.landing\(mem\.planet, mem\.raider\)/.test(band));
check('payoff.js loads on demand in the raid window only (never in a framed card, whose commands are measured)',
  !/payoff\.js/.test(readFileSync(resolve(repo, 'frontend', 'raidview.html'), 'utf8')) && /sc\.src = 'payoff\.js'/.test(rv) && /hasAttribute\('data-embed'\)\) return;/.test(rv) && !/invoke\('mcp_(service_record|erasures)'/.test(rv));
const src = readFileSync(resolve(repo, 'frontend', 'payoff.js'), 'utf8');
check('payoff.js never writes markup (no innerHTML)', !/innerHTML/.test(src));
check('no page errors', errors.length === 0, errors.join(' | '));
console.log(failures ? '\n' + failures + ' FAILED' : '\nall passed');
process.exit(failures ? 1 : 0);
