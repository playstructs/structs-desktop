// Doctrine (r24 Phase 6D; board T1 frames 1–4, 4w): Military › Doctrine.
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/doctrine.test.mjs
//
// World: `?fixture=war&military=1&doctrine=1` (make_harness.sh, r24 6D): Vesk's
// doctrine v4 (AGENT 06:22), v1–v3 before it with Protect off, the Raider's
// counts over 14 d, Kestrin's Nov 18 raid on 2-4410 (simraid-nov18.fixture.json)
// and 16 more raids on us. `&member=1` is Pike's 4w; `&hostile=1` names
// Kestrin with markup.
//
// The plan's test line "`Guild rallies · not available yet`" is superseded by
// CANON r13 ("T1 drops the Guild rallies · not available yet rule"; "not
// available yet no longer appears on any board"): this suite checks that it is
// ABSENT, and that no "not available yet" appears at all.
import { JSDOM } from 'jsdom';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const harness = resolve(repo, 'frontend', '_harness_command.html');
if (!existsSync(harness)) { console.error('missing frontend/_harness_command.html — run: bash scripts/make_harness.sh'); process.exit(2); }
const read = (p) => readFileSync(resolve(repo, p), 'utf8');

let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ok ' : 'FAIL ') + name + (ok || detail == null ? '' : ' — ' + detail));
  if (!ok) failures++;
}
async function until(fn, ms = 15000) {
  const t0 = Date.now();
  for (;;) { let v = null; try { v = fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t0 > ms) return null; await new Promise((r) => setTimeout(r, 25)); }
}
const tick = (ms = 60) => new Promise((r) => setTimeout(r, ms));
const fold = (s) => String(s || '').replace(/[\s ]+/g, ' ').trim();
const words = (n) => fold(n && n.textContent);

function load(query) {
  return JSDOM.fromFile(harness, {
    url: pathToFileURL(harness).href + query, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) {
      const mem = new Map();
      Object.defineProperty(w, 'localStorage', { configurable: true, value: {
        getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); },
        removeItem: (k) => { mem.delete(k); }, clear: () => mem.clear(),
      } });
      w.focus = () => {};
    },
  });
}
const click = (el) => el.dispatchEvent(new el.ownerDocument.defaultView.MouseEvent('click', { bubbles: true, cancelable: true }));
const key = (el, k, o = {}) => el.dispatchEvent(new el.ownerDocument.defaultView.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, o)));
const root = (d) => d.querySelector('.dc-root');
async function room(query) {
  const dom = await load(query);
  const w = dom.window, d = w.document;
  const ok = await until(() => root(d) && (d.querySelector('.dc-grid') || d.querySelector('.dc-vt') || d.querySelector('.dc-review')));
  return { dom, w, d, ok };
}

/* ── T1:1 · the Raider's rules ──────────────────────────────────────────── */
console.log('— T1:1 the rules, by the loop that runs them');
{
  const { dom, w, d, ok } = await room('?fixture=war&military=1&doctrine=1#/war/doctrine');
  check('Military › Doctrine draws doctrine.js (not War\'s Posture stub)', !!ok && !!d.querySelector('.mil-pane[data-pane="doctrine"] .dc-root'));
  const tabs = [...d.querySelectorAll('#cmd-tabs [role="tab"], #cmd-tabs a, #cmd-tabs button')].map((t) => fold(t.textContent));
  check('Doctrine is Military\'s seventh tab', tabs.indexOf('Doctrine') === 6 || tabs.slice(-1)[0] === 'Doctrine', tabs.join(' | '));
  const r = root(d);
  check('the doctrine in force: Doctrine · v4 · 06:22 · AGENT', /Doctrine · v4/.test(words(r)) && /06:22 · AGENT/.test(words(r)));
  check('Doctrine is private, said once', (words(r).match(/Private · this doctrine and its replays stay on this machine/g) || []).length === 1);
  const lb = d.querySelector('[role="listbox"][aria-label="Behaviours and your planet"]');
  check('the behaviours listbox: Raiders · 142 players (selected), Productive, Decoy, your planet', !!lb && /Raiders · 142 players/.test(words(lb)) && /Productive · 236 players/.test(words(lb)) && /Decoy · 34 players/.test(words(lb)) && /Vesk · your planet/.test(words(lb)) && lb.querySelector('[aria-selected="true"]').getAttribute('data-beh') === 'raider');
  {
    // jsdom does no layout: ask the stylesheets. Unwrapped options ran out of the 300 px aside ("0 hu sent").
    const rule = (el, prop, val) => [...d.styleSheets].some((ss) => { try { return [...ss.cssRules].some((x) => x.style && x.style.getPropertyValue(prop) === val && x.selectorText && el.matches(x.selectorText)); } catch (e) { return false; } });
    const opt = lb && lb.querySelector('[data-beh="productive"]');
    const seen = [...d.styleSheets].flatMap((ss) => { try { return [...ss.cssRules].filter((x) => x.selectorText && /dc-beh/.test(x.selectorText)).map((x) => x.selectorText + '{' + x.style.cssText + '}'); } catch (e) { return []; } });
    check('…the list fills its aside and every option wraps', !!opt && rule(lb, 'width', '100%') && rule(opt, 'white-space', 'normal'), seen.join(' '));
  }
  check('…the Raiders say what they sent: 99 raids and 1 hunt (22 + 75 + 2, and Patrol\'s 1)', /99 raids and 1 hunt sent/.test(words(lb)));
  check('Never picked / Picked first read the lists (Rivals qualified)', /Yours 4 · Allies 0 · Partners 1 \(Lumen Accord\) · Protected 1/.test(words(r)) && /Rivals 3 · 1 guild \(Rekt Gang\) · 2 players \(Kestrin, Vell\)/.test(words(r)));
  const grid = d.querySelector('table.dc-grid');
  const rows = [...grid.querySelectorAll('tbody tr[data-rule]')];
  check('14 rules, each named Raider · n with its sentence', rows.length === 14 && rows.every((tr, i) => new RegExp('^Raider · ' + (i + 1) + ' ').test(words(tr.querySelector('th')))), rows.length);
  const heads = [...grid.querySelectorAll('tr.dc-og th')].map((th) => words(th).split(' ')[0]);
  check('grouped by the Order that runs them: Raid · Patrol · Defend · Response', heads.join() === 'Raid,Patrol,Defend,Response', heads.join());
  check('Patrol\'s head reads holding (the band\'s held switch)', /Patrol holding/.test(words(grid)));
  const row = (rule) => grid.querySelector('tr[data-rule="' + rule + '"]');
  check('Raider · 1 is standing law: 38 picks vetoed', /standing law · fixed/.test(words(row('raid.veto'))) && /38 picks vetoed/.test(words(row('raid.veto'))));
  check('Raider · 3 reads the floor in its sentence and setting: the pile is 1,000 ore · 22 raids · 41 waited', /the pile is 1,000 ore or more/.test(words(row('raid.open_window'))) && /22 raids/.test(words(row('raid.open_window'))) && /41 waited/.test(words(row('raid.open_window'))));
  check('Raider · 9: a move spends all its owner\'s charge (it needs 3)', /the move spends all its owner's charge \(it needs 3\)/.test(words(row('raid.cmd_move'))));
  check('Raider · 10: Rekt Gang first, then Bad Kids · empty while held · on Resume', /Rekt Gang first, then Bad Kids/.test(words(row('patrol.hunt'))) && /empty while held · on Resume: Rekt Gang, then Bad Kids/.test(words(row('patrol.hunt'))));
  check('…its three switches are labelled and disabled while Patrol holds (r24 D7 adds no other raids)', [...row('patrol.hunt').querySelectorAll('input[type="checkbox"]')].length === 3 && [...row('patrol.hunt').querySelectorAll('input')].every((x) => x.disabled) && /replicants only/.test(words(row('patrol.hunt'))) && /waive 24 h rest/.test(words(row('patrol.hunt'))) && /no other raids/.test(words(row('patrol.hunt'))));
  check('…no other raids is off until set, and the rule says nothing of it then', !row('patrol.hunt').querySelectorAll('input[type="checkbox"]')[2].checked && !/Raid sends no other raids/.test(words(row('patrol.hunt'))));
  check('Raider · 11: 612 guards set', /612 guards set/.test(words(row('defend.guard'))));
  check('Raider · 14: each shot spends all of its owner\'s charge', /each shot spends all of its owner's charge/.test(words(row('response.shoot'))));
  check('a 0 is a count (0 reactivated), an absent count is "no record"', /0 reactivated/.test(words(row('response.reactivate'))));
  const how = d.querySelector('[role="group"][aria-label="How Raid picks a target, in order"]');
  check('How Raid picks in its order: gates → score ≥ 40 → Patrol\'s guild (none while held) → Rivals → best score', !!how && /gates: vetoes, 24 h rest, 1,000-ore pile, one raid per planet, 120 min cooldown/.test(words(how)) && /Patrol's guild \(none while held\)/.test(words(how)) && how.querySelector('select[aria-label^="Minimum score, 40"]'));
  check('…the four weights, each a menu named with its value', ['ore, 1.0', 'open window, 1.0', 'weakness, 0.6', 'grudge, 0.6'].every((x) => how.querySelector('select[aria-label="Weight, ' + x + ' of 2, menu"]')));
  check('…Next picks Halcyon · Quillon · Ashby; Stopped Kestrin (resting) and Vell (under 40)', /Next picks 1 Halcyon · 2 Quillon · 3 Ashby/.test(words(how)) && /Kestrin · Rival · resting until 03:14 Dec 2/.test(words(how)) && /Vell · Rival · score 38, under 40/.test(words(how)));
  check('the hulls every Raider flies', /every one flies · Command Ship · Mobile Artillery ×2 · Frigate · High Altitude Interceptor · Battleship ×2/.test(words(r)));
  check('Captains in game words with the numbers in view', /Captains varied · .*temperature 0\.40 · mistakes 8%/.test(words(r)));
  check('no rule order arrows (the app has none)', !/[↑↓]/.test(words(grid)));
  check('CANON r13: no "Guild rallies" rule, and "not available yet" appears nowhere', !/Guild rallies/i.test(words(r)) && !/not available yet/i.test(words(d.body)));

  // A knob is a local write with Undo, through the Config write every Order uses.
  const H = w.__HARNESS_DOC__;
  const ms = how.querySelector('select[aria-label^="Minimum score"]');
  ms.value = '50';
  ms.dispatchEvent(new w.Event('change', { bubbles: true }));
  const line = await until(() => d.querySelector('.dc-res p.res'));
  const last = H.config[H.config.length - 1];
  check('a new floor writes Raid\'s config (min_score 50) through mcp_config_set', !!last && last.domain === 'loop' && last.payload.loop === 'raid' && last.payload.config.min_score === 50, JSON.stringify(last));
  check('…and says so with Undo: min score 40 → 50', !!line && /min score 40 → 50/.test(words(line)) && !!line.querySelector('[data-inverse="undo"]'));
  click(line.querySelector('[data-inverse="undo"]'));
  await until(() => H.config.length >= 2 && H.config[H.config.length - 1].payload.config.min_score === 40);
  check('…Undo writes the old floor back', H.config[H.config.length - 1].payload.config.min_score === 40);

  // The window: since v4 asks the decision log from the version's save.
  const calls = [];
  const T = w.__TAURI__.core, inv = T.invoke;
  T.invoke = function (c, a) { calls.push([c, a]); return inv.apply(this, arguments); };
  click(d.querySelector('[role="radiogroup"][aria-label="Counts over"] [data-window="since"]'));
  await until(() => calls.some((c) => c[0] === 'mcp_doctrine' && c[1] && c[1].window === 'since'));
  check('Counts over · since v4 reads the counts from the version\'s save', calls.some((c) => c[0] === 'mcp_doctrine' && c[1].window === 'since'));
  T.invoke = inv;
  dom.window.close();
}

/* ── T1:2 · the review of Nov 18 ─────────────────────────────────────────── */
console.log('\n— T1:2 Kestrin\'s Nov 18 raid, against doctrine v1, replayed');
{
  const { dom, w, d } = await room('?fixture=war&military=1&doctrine=1#/war/doctrine');
  w.Doctrine.pin({ planet: '2-4410', height: 2399208 });
  w.Doctrine.show('review');
  const did = await until(() => d.querySelector('.dc-did li[data-rule="p4"]'));
  const r = root(d);
  check('a pinned block inside the fight opens it at the arrival, 2,399,190', !!did && /\+ Rule from this moment · 2,399,190/.test(words(r)));
  check('the doctrine in force then: v1', /Doctrine v1 · in force then/.test(words(r)));
  const story = d.querySelector('.dc-story');
  check('THEM Kestrin raided your planet · Nov 18 · landed', /THEM Kestrin raided your planet · Nov 18 · 04:18/.test(words(story)) && /landed/.test(words(story)));
  check('…410 ore taken · his Battleship destroyed your Extractor at 208 · ~11 h 49 m of mining erased · ~42 min short of ripe', /410 ore taken · his Battleship destroyed your Extractor at 208 · ~11 h 49 m of mining erased · ~42 min short of ripe/.test(words(story)), words(story));
  const lanes = d.querySelector('table.dc-lanes');
  check('the lanes, block by block (190 196 202 208 228)', !!lanes && [...lanes.querySelectorAll('thead th')].map((t) => words(t)).slice(1).join() === '190,196,202,208,228');
  check('…no defence for 38 blocks under v1', /no defence · 38 blocks/.test(words(lanes)));
  const mom = d.querySelector('.dc-moment');
  check('the moment names what fired (Vesk · 1 and 2) and that nothing defended for 38 blocks (190–228)', /Vesk · 1 and 2 fired/.test(words(mom)) && /nothing defended your planet for 38 blocks \(190–228\)/.test(words(mom)));
  check('…under today\'s v4, with Protect off, it lands the same way', /under today's v4, with Protect off, it lands the same way/.test(words(mom)));
  const pg = d.querySelector('[role="group"][aria-label="Protect my own planet and fleet"]');
  check('Protect my own planet and fleet: off, with its one door, Turn on in Settings ›', !!pg && /Protect my own planet and fleet off/.test(words(pg)) && /Turn on in Settings ›/.test(words(pg)) && !pg.querySelector('[role="switch"]'));
  const cells = [...d.querySelectorAll('.dc-cell')].map(words);
  check('as lived · v1 · off: Extractor destroyed 208 · ~11 h 49 m erased · 410 ore taken', /As lived · v1 off Extractor destroyed 208 · ~11 h 49 m erased · 410 ore taken/.test(cells[0] || ''), cells[0]);
  check('Protect alone keeps the 410 ore; the Extractor still falls at 208 (CANON r12)', /^Protect · v1–v4 on window shuts · 410 ore kept · Extractor destroyed 208$/.test(cells[1] || ''), cells[1]);
  check('…a third cell only once a version holds a rule for it (the layout closes up)', cells.length === 2, cells.length);
  check('the cost of Protect is printed', /Cost of Protect: ends your raid on Marrow's planet/.test(words(r)));
  const li = (id) => words(d.querySelector('.dc-did li[data-rule="' + id + '"]'));
  check('Vesk · 1 fired (grudge) · Vesk · 2 fired (charge held)', /^Vesk · 1 .*fired 19[1-4] · Kestrin, a Rival from here/.test(li('p1')) && /fired 19[1-4] · charge held/.test(li('p2')));
  check('Vesk · 3 not matched: your Command Ship was online, away with your fleet', /not matched your Command Ship was online, away with your fleet/.test(li('p3')));
  check('Vesk · 4 Bring it home: didn\'t fire · Protect my own planet and fleet is off', /Bring it home didn't fire Protect my own planet and fleet is off/.test(li('p4')));
  check('Vesk · 5: v1 left your own hulls out; Defend didn\'t fire (Protect off)', /left your own hulls out/.test(li('p5')) && /Guard your own planet didn't fire Protect my own planet and fleet is off/.test(li('defend')));
  check('the decisive row is marked', d.querySelector('.dc-did li[data-rule="p4"]').classList.contains('sel'));

  /* ── T1:3 · + Rule from this moment ────────────────────────────────────── */
  console.log('\n— T1:3 + Rule from this moment (a local write, tested by replay)');
  click(d.querySelector('[data-plan="rule"]'));
  const tk = await until(() => d.querySelector('[data-ticket="doctrine_save"] [data-plan]') && d.querySelector('[data-ticket="doctrine_save"]'));
  check('the Ticket opens: Rule from this moment, as Vesk · 1-195', !!tk && /^Rule from this moment ?as Vesk · 1-195/.test(words(tk)));
  const conds = [...tk.querySelectorAll('[data-cond]')];
  check('When · from the record at 2,399,190: five recorded conditions, each a checkbox in names', conds.length === 5 && /When · from the record at 2,399,190/.test(words(tk)) && /recorded: Kestrin's fleet arrived · 2,399,190/.test(words(tk)));
  const thens = [...tk.querySelectorAll('[role="radiogroup"][aria-label="Then"] [role="radio"]')];
  check('Then · pick one: five options, the last not possible then (your Starfighter was away)', thens.length === 5 && thens[4].getAttribute('aria-disabled') === 'true' && /not possible then · your Starfighter was away with your fleet/.test(words(thens[4])));
  check('…Guard your Extractor with your Command Ship is chosen', thens[3].getAttribute('aria-checked') === 'true');
  check('…each option carries its result and its cost', thens.slice(0, 4).every((b) => /Extractor (kept|destroyed)/.test(words(b)) && /cost: ends your raid on Marrow's planet/.test(words(b))));
  check('…Bring your fleet home alone keeps the 410 ore (the recall shuts the window)', /410 ore kept/.test(words(thens[0])));
  const who = tk.querySelector('[role="radiogroup"][aria-label="Who acts"]');
  check('Who acts: Response · signs as you (needs Protect … on, off now · set in Settings) · You · a Needs-you row', !!who && /Response · signs as you/.test(words(who)) && /needs Protect my own planet and fleet on \(off now · set in Settings\)/.test(words(who)) && /You · a Needs-you row/.test(words(who)));
  const test = tk.querySelector('[role="region"][aria-label="Test"]');
  check('the Test replays Nov 18 under the proposed v5 with Protect on: Extractor kept · 0 h erased', !!test && /Test · Nov 18 replayed · v5 · Protect on/.test(words(test)) && /with this rule: Extractor kept/.test(words(test)) && /0 h erased/.test(words(test)));
  check('…and says what happened (Extractor destroyed 208)', /As it happened · Extractor destroyed 208/.test(words(test)));
  const eff = tk.querySelector('dl.eff');
  const dd = (label) => { const dt = [...eff.querySelectorAll('dt')].find((x) => words(x) === label); return dt ? words(dt.nextElementSibling) : null; };
  check('the save Ticket reads Signs · none now', /^none now/.test(dd('Signs') || ''), dd('Signs'));
  check('…when it fires: move 1 · guard 1 · 2 signatures', /when it fires: move 1 · guard 1 · 2 signatures/.test(dd('Signs') || ''));
  check('…Signs as Vesk · 1-195; Charge when it fires · the move is free', /Vesk · 1-195/.test(dd('Signs as') || '') && /the move is free/.test(dd('Charge') || ''));
  check('…Effect: 1 added, 1 retired, needs Protect … on (off now; it lives in Settings)', /1 added, 1 retired · needs Protect my own planet and fleet on \(off now; it lives in Settings\)/.test(dd('Effect') || ''));
  const plan = tk.querySelector('[data-plan]');
  check('the plan: Save doctrine v5 · 1 added · 1 retired, Enter saves', /^Save doctrine v5 · 1 added · 1 retired/.test(words(plan)) && plan.getAttribute('data-key') === 'enter' && /Enter/.test(words(plan)));
  check('the Ticket never edits Protect (its one home is Settings)', !tk.querySelector('[role="switch"]') && /Settings ›/.test(words(tk)));
  const H = w.__HARNESS_DOC__;
  key(plan, 'Enter');
  const res = await until(() => H.saved.length && d.querySelector('.dc-res p.res'));
  const saved = H.saved[0] || {};
  check('Enter saves: Guard the Extractor (Command Ship → Ore Extractor, Response, needs Protect), retiring Bring it home', saved.rule && saved.rule.name === 'Guard the Extractor' && saved.rule.then.kind === 'recall_guard' && saved.rule.then.guard === 'Command Ship' && saved.rule.then.ward === 'Ore Extractor' && saved.rule.loop === 'response' && saved.rule.needs_protect === true && saved.retire === 'Bring it home', JSON.stringify(saved));
  check('…its conditions are the record\'s (raid opens, fleet away, Command Ship in space, near ripe, a Rival)', saved.rule && saved.rule.when.map((c) => c.kind).join() === 'raid_opens,fleet_away,command_in,extractor_near_ripe,raider_rival');

  /* ── T1:4 · versions ───────────────────────────────────────────────────── */
  console.log('\n— T1:4 versions · the record under each · On us replayed');
  check('the result: Saved doctrine v5 · Guard the Extractor added · Bring it home retired · waits for Protect … (off), with Undo and the Settings door', !!res && /Saved doctrine v5 · Guard the Extractor added · Bring it home retired · waits for Protect my own planet and fleet \(off\)/.test(words(res)) && !!res.querySelector('[data-inverse="undo"]') && /Turn on in Settings/.test(words(res)) && res.querySelector('[role="status"]'));
  const vt = await until(() => d.querySelector('table.dc-vt'));
  const vrows = [...vt.querySelectorAll('tbody tr')];
  check('Versions · 5, newest first, v5 selected', /Versions · 5/.test(words(root(d))) && vrows.map((tr) => tr.getAttribute('data-v')).join() === '5,4,3,2,1' && vrows[0].classList.contains('sel'));
  check('v5: YOU · not lived yet; v4: AGENT, Patrol: Rekt Gang first, then Bad Kids · lived 51 min', /YOU/.test(words(vrows[0])) && /not lived yet/.test(words(vrows[0])) && /AGENT/.test(words(vrows[1])) && /Patrol: Rekt Gang first, then Bad Kids/.test(words(vrows[1])) && /51 min/.test(words(vrows[1])));
  check('every row records Protect\'s state', vrows.every((tr) => /Protect (on|off)/.test(words(tr))));
  check('v1\'s record: 6 of 11 by us · 1 of 2 on us · 410 ore · ~11 h 49 m lost to them', /6 of 11/.test(words(vrows[4])) && /1 of 2/.test(words(vrows[4])) && /410 ore · ~11 h 49 m/.test(words(vrows[4])));
  const ou = await until(() => d.querySelector('table.dc-ou'));
  const ouRow = (label) => { const th = [...ou.querySelectorAll('tbody th')].find((x) => words(x) === label); return th ? [...th.parentNode.querySelectorAll('td')].map(words) : []; };
  check('On us · replayed: as lived · Protect alone · v4 · v5 · Protect on (Settings)', !!ou && /as lived · Protect off/.test(words(ou)) && /Protect alone · v4/.test(words(ou)) && /v5 · Protect on \(Settings\)/.test(words(ou)));
  check('…raids on us that land: 1 of 17 → 0 of 17 → 0 of 17', ouRow('Raids on us that land').join() === '1 of 17,0 of 17,0 of 17', ouRow('Raids on us that land').join());
  check('…ore lost 410 → 0 → 0', ouRow('Ore lost').join() === '410,0,0', ouRow('Ore lost').join());
  check('…v5 keeps the Extractor (0 h); as lived ~11 h 49 m', ouRow('Mining hours erased')[0] === '~11 h 49 m' && ouRow('Mining hours erased')[2] === '0 h', ouRow('Mining hours erased').join());
  check('…replays that differ: 1 of 17 · Nov 18', /^1 of 17 · Nov 18$/.test(ouRow('Replays that differ')[2] || ''), ouRow('Replays that differ').join());
  check('…as lived names no hull count it was not given (no record, never 0)', ouRow('Their hulls destroyed')[0] === 'no record');

  // r24 D5 · By us, replayed (B6a): the lived sends beside each version's re-pick.
  console.log('\n— T1:4 By us · replayed');
  const bu = await until(() => d.querySelector('table.dc-bu'));
  const buRow = (label) => { const th = [...bu.querySelectorAll('tbody th')].find((x) => words(x).startsWith(label)); return th ? [...th.parentNode.querySelectorAll('td')].map(words) : []; };
  const buHead = words(d.querySelector('.dc-byus .pnl-h'));
  check('By us · replayed sits between Versions and On us', !!bu && d.querySelector('.dc-versions').nextElementSibling === d.querySelector('.dc-byus') && d.querySelector('.dc-byus').nextElementSibling === d.querySelector('.dc-onus'));
  check('…re-picked from the same days; v4 changed no Raider rule (same as v3)', /re-picked: each version chooses its own 4 sends from the same 4 d/.test(buHead) && /v4 changed no Raider rule \(same as v3\)/.test(buHead), buHead);
  check('…columns: lived, then the three newest distinct versions', [...bu.querySelectorAll('thead th')].map(words).slice(1).join(' | ') === 'lived | v1 · as shipped | v2 · Rivals first | v3 · Bad Kids hunted');
  check('…Sends: 3 raids · 1 hunt lived; v3 2 raids · 2 hunts', buRow('Sends')[0] === '3 raids · 1 hunt' && buRow('Sends')[3] === '2 raids · 2 hunts', buRow('Sends').join(' / '));
  check('…the lived record: 2 landed, 1 still out · 820 ore · 1 hull', buRow('Landed, of 4')[0] === '2 · 1 still out' && buRow('Ore taken')[0] === '820 ore' && buRow('Hulls lost')[0] === '1', buRow('Landed, of 4').join(' / '));
  check('…targets not in the lived 4: none · 0 · 1 · 2', buRow('Targets not in the lived 4').join() === 'none,0,1,2');
  check('…versions read `not replayed` until Replay all is pressed (never a made-up number)', buRow('Landed, of 4').slice(1).every((x) => x === 'not replayed') && buRow('Ore taken').slice(1).every((x) => x === 'not replayed'));
  click(d.querySelector('[data-act="byus-replay"]'));
  await until(() => d.querySelector('table.dc-bu') && !d.querySelector('[data-act="byus-replay"]') && !/Replaying/.test(words(d.querySelector('.dc-byus'))), 20000);
  const bu2 = d.querySelector('table.dc-bu');
  const bu2Row = (label) => { const th = [...bu2.querySelectorAll('tbody th')].find((x) => words(x).startsWith(label)); return th ? [...th.parentNode.querySelectorAll('td')].map(words) : []; };
  const land = bu2Row('Landed, of 4');
  check('Replay all: each version\'s landed is a number of its 4 (with its usual range when it has one)', land.slice(1).every((x) => /^\d( \(usually \d to \d\))?/.test(x)), land.join(' / '));
  check('…a pick that cannot be read is counted, not guessed: v2 says 1 not replayed', /1 not replayed/.test(land[2]) && !/not replayed/.test(land[1]), land.join(' / '));
  check('…ore and hulls are the replays\' own', bu2Row('Ore taken').slice(1).every((x) => /^[\d,]+ ore$/.test(x)) && bu2Row('Hulls lost').slice(1).every((x) => /^\d+$/.test(x)), bu2Row('Ore taken').join(' / '));
  check('…the newest two versions get a verdict', /^v3 lands (about as often as v2 \(their usual ranges overlap: too close to call\)|more often than v2|less often than v2)/.test(words(d.querySelector('.dc-verdict'))), words(d.querySelector('.dc-verdict')));

  // Undo the save.
  const before = H.undone.length;
  click(d.querySelector('.dc-res [data-inverse="undo"]'));
  await until(() => H.undone.length > before);
  check('Undo of the save undoes v5 (a local write)', H.undone.length === before + 1 && H.undone[before].v === 5);
  await until(() => d.querySelector('table.dc-vt tbody tr[data-v="6"]'));

  // Restore v4: a Ticket, a local write, with Undo; Protect untouched.
  const rb = await until(() => d.querySelector('[data-restore]'));
  check('Restore vN ▸ opens a Ticket', !!rb && /Opens Ticket/.test(rb.getAttribute('aria-label')));
  click(rb);
  const rt = await until(() => d.querySelector('[data-ticket="doctrine_restore"] [data-plan]'));
  const rtw = words(d.querySelector('[data-ticket="doctrine_restore"]'));
  check('…Signs none; Protect stays as it is (it lives in Settings)', !!rt && /Signs ?none/.test(rtw) && /stays as it is/.test(rtw), rtw);
  const n = H.restored.length;
  click(rt);
  await until(() => H.restored.length > n);
  check('…pressing it restores that version', H.restored.length === n + 1);
  dom.window.close();
}

/* ── T1:4w · a member's versions ─────────────────────────────────────────── */
console.log('\n— T1:4w Pike adopts War plan v3 (GUILD)');
{
  const { dom, w, d } = await room('?fixture=war&military=1&doctrine=1&member=1#/war/doctrine');
  w.Doctrine.show('versions');
  const vt = await until(() => d.querySelector('table.dc-vt'));
  const vrows = [...vt.querySelectorAll('tbody tr')];
  check('v5 · GUILD · adopted War plan v3 · 4 settings · from Vesk, rank 3', /GUILD/.test(words(vrows[0])) && /adopted War plan v3 · 4 settings/.test(words(vrows[0])) && /from Vesk, rank 3/.test(words(vrows[0])));
  check('v4 · Dec 1 00:12 · GUILD · adopted War plan v2', /Dec 1 00:12/.test(words(vrows[1])) && /GUILD/.test(words(vrows[1])) && /adopted War plan v2/.test(words(vrows[1])));
  const diff = d.querySelector('.dc-diff[aria-label="Changes, v4 to v5"]');
  check('the change v4 → v5 · 4 settings, word for word, Rival and Patrol\'s hunt one setting', !!diff && /v4 → v5 · 4 settings/.test(words(diff)) && diff.querySelectorAll('p').length === 4 && /Rekt Gang · Rival · Patrol hunts them first · their replicants/.test(words(diff)));
  check('…with the door to the War plan in Guild command', /War plan v3 in Guild command ›/.test(words(diff)));
  dom.window.close();
}

/* ── hostile names ───────────────────────────────────────────────────────── */
console.log('\n— a hostile name is text');
{
  const { dom, w, d } = await room('?fixture=war&military=1&doctrine=1&hostile=1#/war/doctrine');
  await tick(200);
  w.Doctrine.pin({ planet: '2-4410', height: 2399190 });
  w.Doctrine.show('review');
  await until(() => d.querySelector('.dc-did li'));
  const r = root(d);
  check('Kestrin\'s markup renders as text in the rules and the review', /<img src=x onerror=/.test(r.textContent) && !r.querySelector('img[src="x"]') && w.__pwnDoc === undefined);
  dom.window.close();
}

/* ── sources ─────────────────────────────────────────────────────────────── */
console.log('\n— sources');
{
  const src = read('frontend/doctrine.js');
  check('doctrine.js writes no innerHTML', !/innerHTML/.test(src));
  check('doctrine.css has no var(--x, fallback)', !/var\(--[a-z0-9-]+\s*,/.test(read('frontend/doctrine.css')));
  check('command.html loads doctrine.js before room-military.js', /doctrine\.js[\s\S]*room-military\.js/.test(read('frontend/command.html')));
  check('Doctrine never writes Protect (Settings is its one home)', !/mcp_protect_set/.test(src));
}

console.log(failures ? failures + ' failing check(s)' : 'all checks passed');
process.exit(failures ? 1 : 0);
