// The Console's frame and Command ▸ Now: the shared live state, the rail's readings, the groups, the keys, the needs and
// their acts, and every state a read can be in. Run from the repo root.
import { boot, check, done, settle, go, calls, text } from './_sx.mjs';
import { readFileSync } from 'node:fs';

const ALL = ['command', 'armada', 'energy', 'guild', 'work', 'intel', 'sim', 'system'];
const NEEDS = ['frontend/console/dossier.js', 'frontend/console/needs.js'];
// The sample file (console-fixtures/command.js) reads its size and case from the window.
const at = async (n, kind = '') => { const w = await boot({ hash: '#command', rooms: ALL, fixtures: ['shared', 'command'], extra: NEEDS, pre: 'window.__CMD_N__ = ' + n + '; window.__CMD_CASE__ = ' + JSON.stringify(kind) + ';' }); await settle(w, 120); return w; };
const key = async (w, k, on) => { (on || w.document.activeElement || w.document.body).dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); await settle(w, 80); };
const $ = (w, s) => w.document.querySelector(s), $$ = (w, s) => [...w.document.querySelectorAll(s)];
const say = n => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');

/* ── The arithmetic ── */
{
  const w = await at(3), P = w.ConsoleLive.pure, R = (id, x) => Object.assign({ player_id: id, role: 'vplayer', behaviour: 'raider', planet_id: '2-' + id.split('-')[1], ore: 1, alpha_ualpha: 5, planet_ore: 2 }, x);
  const s = P.sum([R('1-1', { role: 'primary', ore: 10, dark: false }), R('1-2', { dark: true, sector: 44 }), R('1-3', { err: 'timed out', ore: 900 }), R('1-4', { planet_id: null, dark: false }), R('1-5', { planet_ore: 0, dark: false })]);
  check('a row the sweep could not read is unread and adds nothing', s.unread === 1 && s.ore === 13, JSON.stringify([s.unread, s.ore]));
  check('you are not one of your replicants', s.n === 4 && s.me.player_id === '1-1');
  check('dark, dry and homeless are counted', s.dark === 1 && s.dry === 1 && s.noPlanet === 1);
  check('an app that does not say who is dark is not "none dark"', P.sum([R('1-2')]).dark === null);
  check('…nor is one row in twenty that says it', P.sum(Array.from({ length: 20 }, (x, i) => R('1-' + (i + 2), i ? {} : { dark: false }))).dark === null);
  check('only the lit are at work', s.work === 1 && P.sum([R('1-2')]).work === null, String(s.work));
  const slow = { raids: [{ planet_id: '2-7', live: true, our_side: 'defender', attacker: '1-88' }, { planet_id: '2-11', live: true, our_side: 'attacker' }] };
  check('a raid on us that a newer read of the needs no longer has is over', P.fights({ rows: [] }, null, slow, [], { needs: 2, raids: 1 }).map(f => f.planet).join() === '2-11' && P.fights({ rows: [] }, null, slow, [], { needs: 1, raids: 2 }).length === 2);
  const team = P.fights({ rows: [], raided: ['2-7', '2-30', 'x'] }, null, slow, [R('1-30', { planet_id: '2-30', ore: 9 })], { needs: 2, raids: 1 });
  check('a raid on a replicant stands while the app names its planet, though it is no need', team.filter(f => f.us && !f.need).map(f => f.planet).sort().join() === '2-30,2-7' && team.find(f => f.planet === '2-30').mine === '1-30' && team.find(f => f.planet === '2-7').theirs === '1-88', JSON.stringify(team));
  check('…until the chain finds no raider there', !P.fights({ rows: [], raided: ['2-7'] }, null, slow, [], { needs: 2, raids: 1, empty: new Set(['2-7']) }).some(f => f.us));
  check('…and so is one where the chain finds no raider', P.fights({ rows: [] }, null, slow, [], { needs: 1, raids: 2, empty: new Set(['2-11']) }).map(f => f.planet).join() === '2-7');
  check('ore nobody has read is not zero', P.sum([R('1-2', { ore: null })]).ore === null);
  const f = P.fights({ rows: [{ kind: 'raid_on_us', plan: { args: { planet_id: '2-7' } } }] }, { expeditions: [{ target_planet: '2-9', raider_player: '1-2', left_home: true, hashing: true }, { target_planet: '2-7', raider_player: '1-2' }], targets: [{ planet_id: '2-9', stored_ore: 40 }] },
    { raids: [{ planet_id: '2-7', live: true, our_side: 'defender', attacker: '1-88' }, { planet_id: '2-90', live: true, our_side: 'none' }, { planet_id: '2-11', live: true, stale: true, our_side: 'attacker' }] }, [R('1-7'), R('1-2')]);
  check('one row a planet, the raid on us first, other people\'s raids and stale ones left out', f.map(x => x.planet).join() === '2-7,2-9', JSON.stringify(f.map(x => x.planet)));
  check('…with who raids us and whose planet it is', f[0].us && f[0].theirs === '1-88' && f[0].mine === '1-7' && f[1].state === 'proof' && f[1].ore === 40);
  check('a planet id is matched whole', P.fights({ rows: [{ kind: 'raid_on_us', plan: { args: { planet_id: '2-1' } } }] }, null, null, [R('1-19'), R('1-1')])[0].mine === '1-1');
  const race = { at: 1000, v: { status: 'armed', answer_window_seconds: 100, age_blocks: 10, secs_per_block: 5 } };
  check('a raid\'s clock runs down from when it was read', P.clock({ us: true }, race, 41000).left === 60 && P.clock({ us: true }, race, 111000).over === true && P.clock({ us: true }, race, 999000) === null);
  check('no clock before the shield is open, and none that is not known', P.clock({ us: true }, { at: 0, v: { status: 'arriving', answer_window_seconds: 9 } }, 0) === null && P.clock({ us: false }, race, 0) === null);
  const run = (d, visited) => P.run(R('1-2', { day: d && { mine: d, refine: [0, 6, 'no_ore'], visited: !!visited } }), 'mine');
  check('a run part-way that is not proven today is at risk, and held up when nothing can prove it', run([2, 3, 'todo']).risk && !run([2, 3, 'todo']).stuck && run([2, 3, 'dark']).stuck && run([2, 3, 'todo'], true).stuck && !run([0, 3, 'dark']).risk && !run([2, 3, 'done']).risk);
  check('…and an app that does not send the day says nothing of it', run(null) === null && P.run(R('1-2', { err: 'x', day: { mine: [1, 3, 'todo'] } }), 'mine') === null);
  check('a step nobody has read is not zero', run([null, 3, 'unread']).at === null && run([null, 3, 'unread']).left === false && run([null, null, 'unread']).unread === true && run([0, 3, 'ore_unknown']).unread === true && run([1, 3, 'todo']).unread === false);
  const D = (o, c) => ({ day: Object.assign({ day: 1, ends_ms: 36000e3, hashing: true, rate_hps: 6e6, today: {}, before: [], count: Object.assign({ mine: [10, 2, 28], refine: [5, 0, 15], unread: 0, ends: [4, 2], held: [0, 1], needs_secs: 4500, by_limit: false, miss: { steps: [0, 0], runs: 0 } }, c) }, o) });
  const y = P.day(D(), 0, 1000e3);
  check('the day: what is left, when the last should land, when it ends', y.mines === 40 && y.refines === 20 && y.todo === 45 && y.left === 35000 && y.finish === 4500e3 && y.miss === 0 && y.stuck === 1 && y.risk === 7 && y.held[1] === 1 && y.ending[0] === 4, JSON.stringify(y));
  check('…tomorrow is every run again at the same speed', y.next === 6000);
  check('…and how many will not fit', (d => d.miss === 9 && d.missing[0] === 6 && d.lose === 2)(P.day(D({}, { needs_secs: 45000, miss: { steps: [6, 3], runs: 2 } }), 0, 0)) && P.day(D({ hashing: false }, { needs_secs: 45000, miss: { steps: [6, 3], runs: 2 } }), 0, 0).miss === 0);
  check('…and whether too many are unread for a total to mean much', P.day(D({}, { unread: 200 }), 0, 0).partial === true && P.day(D({}, { unread: 1 }), 0, 0).partial === false);
  check('no finish is said while hashing is paused, or before a speed is known', P.day(D({ hashing: false }), 0, 0).finish === null && P.day(D({}, { needs_secs: null }), 0, 0).finish === null);
  check('a day not read is not a day of nothing', P.day({ rows: [] }, 0, 0) === null && P.day(D({ count: null }), 0, 0).todo === null);
  const dates = P.dates({ subjects: [{ events: [{ in_secs: 60, what: 'build', object: '5-1', after_mw: 5 }] }, { events: [{ in_secs: 60, what: 'build', object: '5-1', after_mw: -5 }, { in_secs: 99999999, what: 'build', object: '5-2' }] }] }, 24);
  check('a figure of three whole digits says one more, and the feed counts as one says it', w.ConsoleFrame.brief('271.49 kg') === '271.5 kg' && w.ConsoleFrame.brief('4.27 kg') === '4.27 kg' && w.ConsoleFrame.plural('38 build completion(s) started · 1 build(s) initiated') === '38 build completions started · 1 build initiated', w.ConsoleFrame.plural('38 build completion(s) started · 1 build(s) initiated'));
  check('a power date is said once, and as short when anyone it touches is', dates.length === 1 && dates[0].short === true);
  const S = w.ConsoleFrame.pure.scaleOf;
  check('the frame is drawn at whole and half steps', S(1920, 1080, 'medium') === 1.5 && S(1440, 900, 'medium') === 1.5 && S(1280, 720, 'medium') === 1.5 && S(3440, 1440, 'medium') === 2 && S(3840, 2160, 'medium') === 3);
  check('…a larger text size never leaves less than a screen', 1280 / S(1280, 720, 'xlarge') >= 719 && 720 / S(1280, 720, 'xlarge') >= 419);
  const C = w.ConsoleCommand.pure, one = C.spotOf('2-9001', 44, 700, 330, false);
  check('a planet keeps its place', JSON.stringify(one) === JSON.stringify(C.spotOf('2-9001', 44, 700, 330, false)) && one[0] < 350);
  const cards = C.place([{ x: 300, y: 150, us: true, small: false, text: 'A' }, { x: 305, y: 152, small: false, text: 'B' }, { x: 310, y: 160, small: true, text: 'CC CC' }], 700, 330, [[0, 0, 120, 40]]);
  const over = (a, b) => a.l < b.l + b.w && b.l < a.l + a.w && a.t < b.t + b.h && b.t < a.t + a.h;
  check('cards of fights close together do not cover each other', !over(cards[0], cards[1]) && !over(cards[1], cards[2]) && !over(cards[0], cards[2]) && cards.every(c => c.l >= 0 && c.t >= 0 && c.l + c.w <= 700 && c.t + c.h <= 330));
  w.close();
}

/* ── The frame ── */
{
  const w = await at(60);
  const rail = $$(w, '.sx-rail-item');
  check('eight rooms, Command first, each with its key', rail.map(a => a.dataset.room + a.dataset.key).join() === 'commandQ,armadaW,energyE,guildR,clusterT,labY,simU,settingsI', rail.map(a => a.dataset.room + a.dataset.key).join());
  check('the Console opens on Command', $(w, '.sx-rail-item[aria-current]').dataset.room === 'command' && w.document.title === 'Structs · Command · Now');
  check('the rail says one thing a room, in words', say(rail[0]).endsWith('1 raid on us') && /dark$|replicants$/.test(say(rail[1])) && /Short in/.test(say(rail[2])), rail.map(say).join(' | '));
  check('…and says it aloud', /^Command, 1 raid on us$/.test(rail[0].getAttribute('aria-label')));
  check('acts waiting to be signed are under the clock', /3 to sign/.test(say($(w, '#fr-clock'))));
  const g = $$(w, '.fr-g');
  check('six groups, the biggest behaviours first', g.length === 6 && say(g[0]).includes('Productive') && g.some(x => /In the dark/.test(say(x))), g.map(say).join(' | '));
  check('the group that is being raided says so', g.some(x => /1 raided/.test(say(x)) && x.querySelector('.sui-mod-active-offense')) );
  await key(w, '1', w.document.body);
  check('1 picks the first group and says how many', $$(w, '.fr-g')[0].getAttribute('aria-pressed') === 'true' && /FIELD/.test(say($(w, '#fr-now'))));
  await key(w, 'Escape', w.document.body);
  check('Escape lets it go', !$(w, '.fr-g[aria-pressed="true"]'));
  await key(w, '2', w.document.body);
  check('a raid on us keeps its clock and the first key beside the group picked', /\d:\d\d.*RAID ON US.*A.*FIELD.*S.*CHANGE.*D/.test(say($(w, '#fr-now'))), say($(w, '#fr-now')));
  await key(w, 'D', w.document.body);
  check('CHANGE on a group opens what the group holds', !!$(w, '.sx-float') && /BY BEHAVIOUR/.test(say($(w, '.sx-float'))));
  await key(w, 'w', w.document.body);
  check('no key changes room behind a float', w.location.hash === '#command');
  [...$$(w, '.sx-float a')].find(a => /MINED OUT/.test(a.textContent)).click(); await settle(w, 120);
  check('a group keeps what it was given', /Mined out/.test(say($$(w, '.fr-g')[1])) && JSON.parse(w.localStorage.getItem('structs.console.groups.1-194'))[1] === ':dry');
  await key(w, 'Escape', w.document.body);
  await key(w, 'w', w.document.body);
  check('W opens Armada in the same frame', w.location.hash.startsWith('#armada') && !!$(w, '#sx-main.fr-bare') && !!$(w, '.ar-main'));
  await key(w, 'e', w.document.body); check('E opens Energy in the same frame', w.location.hash.startsWith('#energy') && !!$(w, '#sx-main.fr-bare') && $$(w, '.sui-screen-nav-item').length === 4); await key(w, 'w', w.document.body);
  check('away from Command the bar says what needs you, with its act', /RAID ON US/.test(say($(w, '#fr-now'))) && /MAP/.test(say($(w, '#fr-now [data-fr="v0"]'))));
  const f = w.document.createElement('input'); $(w, '#workspace').append(f); f.focus(); await key(w, 'q', f);
  check('a letter typed in a field is a letter', w.location.hash.startsWith('#armada')); f.remove();
  const signed = w.__CALLS__.filter(c => /sign|act_|_set$|send|hold/.test(c.command));
  check('no key signed anything', !signed.length, signed.map(c => c.command).join());
  for (const [k, room] of [['e', 'energy'], ['r', 'guild'], ['t', 'cluster'], ['y', 'lab'], ['u', 'sim'], ['i', 'settings'], ['q', 'command']]) { await key(w, k, w.document.body); check(k.toUpperCase() + ' opens ' + room, w.location.hash.startsWith('#' + room) && text(w).length > 0, w.location.hash); }
  w.close();
}

/* ── Now ── */
{
  const w = await at(60);
  const first = say($(w, '.cm-first')), rows = $$(w, '.cm-row');
  check('the raid on you is first, with its clock', /RAID ON US/.test(first) && /3:3\d/.test(first) && !/2-\d/.test(first), first);
  check('its act is the needs panel\'s own, on A; the rest on S D F', $(w, '.cm-first [data-verb-key="A"]') && rows.slice(0, 3).map(r => (r.querySelector('[data-verb-key]') || { dataset: {} }).dataset.verbKey).join() === 'S,D,F');
  check('a way out is never drawn as a loss', !$(w, '.cm-needs .sui-mod-destructive'));
  check('the ones there is no room for are counted', /2 MORE/.test(say($(w, '.cm-more'))));
  check('each fight stands on the map with who it is against', $$(w, '.cm-card').length === 3 && /Kestrel/.test(say($(w, '.cm-us'))), $$(w, '.cm-card').map(say).join(' | '));
  check('the line reads what is mined, waiting, refined, held and powered', $$(w, '.cm-spot').length === 5 && /^Mining\s?\d+ of \d+\s?(All done by \d\d:\d\d|\d+ steps? left)/.test(say($$(w, '.cm-spot')[0])) && /MW/.test(say($$(w, '.cm-spot')[4])), $$(w, '.cm-spot').map(say).join(' | '));
  check('the day ahead names the power dates', /Rental ends, Marrow/.test(say($(w, '.cm-marks'))) && /Day ends \d\d:\d\d/.test(say($(w, '.cm-marks'))) && /^\d+ STEPS LEFT · DONE BY \d\d:\d\d/.test(say($(w, '.cm-said'))));
  const page = $(w, '.cm'), before = calls(w, 'mcp_roster').length;
  w.__EMIT__('needs-you-changed', {}); await settle(w, 420);
  check('a change is drawn in place, and reads only what changed', $(w, '.cm') === page && calls(w, 'mcp_roster').length === before);
  const b = $(w, '.cm-first [data-verb-key="A"]'); let went = null; const real = w.Shell.map; w.Shell.map = id => { went = id; };
  await key(w, 'a', w.document.body); w.Shell.map = real;
  check('A does the first act', !!b && (went || calls(w, 'open_raid_window').length || calls(w, 'desktop_open_map').length || calls(w, 'open_map_window').length), String(went));
  await go(w, '#settings'); const n = w.ConsolePaint.count(); await go(w, '#command'); await go(w, '#armada'); await go(w, '#energy'); await go(w, '#energy/capacity'); await go(w, '#energy/stations'); await go(w, '#energy/market'); await go(w, '#settings');
  check('leaving takes its canvases and clocks along', w.ConsolePaint.count() === n && n === 0, String(w.ConsolePaint.count()));
  w.close();
}

/* ── What the first review found ── */
{
  const w = await at(60), L = w.ConsoleLive;
  // Two presses before the ticket is there.
  await key(w, 'd', w.document.body); await key(w, 'd', w.document.body); await settle(w, 300);
  check('the same act pressed twice opens one ticket', $$(w, '.sx-float').length <= 1, String($$(w, '.sx-float').length));
  await key(w, 'Escape', w.document.body); await settle(w, 700);
  // The bar's clock goes on after a repaint that changes nothing.
  await go(w, '#armada'); const left = () => say($(w, '#fr-now .fr-left')), a = left(); await L.poke('feed'); await settle(w, 2300);
  check('the bar\'s clock runs on after a repaint', a && left() && left() !== a, a + ' then ' + left());
  // A group picked: the letters are the group's.
  await go(w, '#command'); await key(w, '1', w.document.body);
  check('while a group is picked the room\'s letters are put away, the raid\'s own kept', w.document.documentElement.dataset.picked === '2');
  await key(w, 'f', w.document.body); check('…and do nothing', w.location.hash.startsWith('#command') && !$(w, '.sx-float'), w.location.hash);
  await key(w, 'Escape', w.document.body);
  await key(w, '5', w.document.body); await key(w, '5', w.document.body); await settle(w, 150);
  check('a state\'s roster is that state\'s', /^#armada\/field\/by\/dark$/.test(w.location.hash) && /\d+In the dark/i.test(text(w)), w.location.hash + ' ' + say($$(w, '.fr-g')[4]));
  const lit = w.__FIX__.mcp_roster; w.__FIX__.mcp_roster = x => { const v = lit(x); for (const q of v.rows) delete q.dark; return v; };
  await go(w, '#armada/orders'); await L.poke('roster'); await go(w, '#armada/field/by/dark'); await settle(w, 150);
  check('…and is not "0" when nobody said who is dark', /^—In the dark/i.test(say($(w, '.ar-id'))) && /Dark—/.test(text(w))); w.__FIX__.mcp_roster = lit;
  // The raid ends: the rail, the map and the line let go of it.
  const real = w.__FIX__.mcp_needs_you; w.__FIX__.mcp_needs_you = x => { const v = real(x); v.rows = v.rows.filter(q => q.kind !== 'raid_on_us'); return v; };
  await key(w, 'Escape', w.document.body); await go(w, '#command'); await L.poke('needs'); await settle(w, 200);
  check('a raid that is over is let go of everywhere', !/raid on us/i.test(say($$(w, '.sx-rail-item')[0])) && !$(w, '.cm-us') && !/being raided/.test(text(w)), say($$(w, '.sx-rail-item')[0]));
  // Reads that stop answering, hours later.
  for (const c of ['mcp_needs_you', 'mcp_roster', 'terminal_replication', 'mcp_orders_status', 'mcp_power_outlook']) w.__FIX__[c] = () => { throw new Error('gone'); };
  for (const c of ['needs', 'roster', 'repl', 'orders', 'power']) { L.state[c].at -= 3 * 3.6e6; if (c === 'roster') L.state[c].v.refreshed_at_ms -= 3 * 3.6e6; await L.poke(c); }
  await settle(w, 200);
  check('what is old says so, whichever read it is', /Last read 3 ?h/i.test(say($(w, '.cm-first'))) && /Read 3 ?h/i.test(say($$(w, '.cm-spot')[0])) && /Read 3 ?h/i.test(say($$(w, '.cm-spot')[4])) && !/to sign/.test(say($(w, '#fr-clock'))),
    say($(w, '.cm-first')) + ' | ' + $$(w, '.cm-spot').map(say).join(' | ') + ' | ' + say($(w, '#fr-clock')));
  w.close();
}
{
  const w = await at(0); w.__FIX__.mcp_roster = () => ({ rows: [], refreshed_at_ms: 0 }); await w.ConsoleLive.poke('roster'); await settle(w, 120);
  check('a roster nobody swept yet is being read, not empty', /READING THE MAP/.test(text(w)) && !/NO PLANET YET|No replicants/.test(w.document.body.textContent)); w.close();
}
{
  const has = f => { try { readFileSync(new URL('../../frontend/img/structs/' + f, import.meta.url)); return true; } catch (e) { return false; } };
  const w = await at(3), src = $$(w, '.cm-art img').map(i => i.getAttribute('src').replace(/^.*img\/structs\//, ''));
  check('every sprite on the line is one the game ships', src.length === 8 && src.every(has), src.join()); w.close();
}

/* ── Every state a read can be in ── */
{
  let w = await at(60, 'failed');
  check('a roster that did not answer says so, with a way to ask again', /DID NOT ANSWER/.test(say($(w, '.cm-note'))) && /TRY AGAIN/.test(say($(w, '.cm-note'))));
  check('…and nothing is given as zero', $$(w, '.cm-spot').every(x => /—/.test(say(x)) && !/\b0\b/.test(say(x))) && !/ALL QUIET/.test(text(w)), $$(w, '.cm-spot').map(say).join(' | '));
  check('…nor said to be on its way', !/READING/.test(text(w)), text(w)); w.close();
  w = await at(60, 'slow'); check('a read under way says so', /READING THE MAP/.test(text(w)) && !/ALL QUIET/.test(text(w))); w.close();
  w = await at(60, 'stale'); check('an old roster says how old', /Last read 25 min ago/i.test(say($(w, '.cm-note'))), say($(w, '.cm-note'))); w.close();
  w = await at(60, 'quiet'); check('quiet is quiet, and points at ore', /ALL QUIET/.test(text(w)) && /SEE IT/.test(text(w)) && !$$(w, '.cm-card').length && say($$(w, '.sx-rail-item')[0]).endsWith('All quiet')); w.close();
  w = await at(0); check('a new player: one planet, no replicants, its own steps', /No replicants/.test(say($$(w, '.sx-rail-item')[1])) && /^Mining\s?\d of 1/.test(say($$(w, '.cm-spot')[0])) && $(w, '.cm-sec')); w.close();
  w = await at(300, 'nosector'); check('an app that knows no sectors draws one field', text(w).length > 0 && !/undefined|NaN|null/.test(text(w))); w.close();
  w = await at(4, 'markup');
  check('a name is only ever text', !w.document.querySelector('img[src="x"]') && /<IMG/i.test(text(w)) && !/undefined|NaN/.test(text(w))); w.close();
}

/* ── The rest of the app keeps the plain frame ── */
{
  const read = f => readFileSync(new URL('../../frontend/console/' + f, import.meta.url), 'utf8');
  check('only the Console loads the frame', ['messages.html', 'map-window.html', 'menu.html'].every(f => !/rooms\//.test(read(f))) && /rooms\/frame\.js/.test(read('index.html')));
  const css = read('rooms/frame.css') + read('rooms/command.js') + read('rooms/frame.js');
  check('no colour of its own', !/#[0-9a-f]{3,8}\b(?!["'\w-])/i.test(css.replace(/#(sx|fr|workspace|armada|energy|assets|cluster|command|lab|guild)[\w/-]*/g, '')) && !/rgba?\(/.test(css) && !/var\([^)]*,/.test(css));
  const names = [...new Set([...css.matchAll(/var\((--[\w-]+)\)/g)].map(m => m[1]))], sui = readFileSync(new URL('../../frontend/css/sui/sui.css', import.meta.url), 'utf8');
  const missing = names.filter(n => !sui.includes(n + ':')); check('every token it uses is SUI\'s', !missing.length, missing.join());
}
{
  const w = await at(24), f = w.ConsoleFrame.pure.fold, now = Date.now(), line = (min, words, order = 'defend', actor = 'ORDER') => ({ t_ms: now - min * 60000, words, order, actor });
  const out = f([line(1, '3 posts set · 0 moved'), line(2, 'Bolo joined', null, 'YOU'), line(5, '2 posts set · 1 moved'), line(9, '0 raids sent', 'raid'), line(80, '4 posts set · 0 moved')]);
  check('an Order that counts every scan is one line for the half hour, added up', out.length === 3 && out[0].words === '5 posts set · 1 moved', JSON.stringify(out.map(x => x.words)));
  check('…a count of nothing is not news, and an older half hour keeps its own line', !out.some(x => /raids/.test(x.words)) && out[2].words === '4 posts set', JSON.stringify(out.map(x => x.words)));
  check('…and the line it was given is not changed', out[1].words === 'Bolo joined');
  const say = l => f(l).map(x => w.ConsoleFrame.plural(x.words)).join(' | ');
  check('…and an open plural is closed once, by the sum', say([line(1, 'started 12 step(s)', 'harvest'), line(3, 'started 1 step(s)', 'harvest')]) === 'started 13 steps' && say([line(1, 'started 1 step(s)', 'harvest')]) === 'started 1 step', say([line(1, 'started 12 step(s)', 'harvest'), line(3, 'started 1 step(s)', 'harvest')]));
  w.close();
}
{
  const orders = by => ({ mcp_orders_status: () => ({ orders: [{ id: 'raid', kind: 'raid', state: 'blocked', blocked_by: by, enabled: true }] }) });
  for (const [by, stuck] of [['targets', false], ['power', true]]) {
    const w = await boot({ hash: '#command', rooms: ALL, fixtures: ['shared', 'command'], extra: NEEDS, fix: orders(by), pre: 'window.__CMD_N__ = 24;' }); await settle(w, 300);
    check('an Order waiting on ' + by + (stuck ? ' is stuck' : ' has nothing to do, and is not called stuck'), /1 Order stuck/i.test(w.document.body.textContent) === stuck);
    w.close();
  }
}
for (const running of [null, { id: 'x' }]) {
  const w = await boot({ hash: '#command', rooms: ALL, fixtures: ['shared', 'command'], extra: NEEDS, fix: { mcp_contest: () => ({ running }) }, pre: 'window.__CMD_N__ = 24;' }); await settle(w, 300);
  const x = $(w, '.cm-blitz'); check(running ? 'while a Sector Blitz runs, the map opens it' : 'with none running, the map says nothing of it', !!x === !!running);
  if (x) { x.click(); await settle(w, 200); check('…and it lands on the standings', w.location.hash === '#lab/stats/contest', w.location.hash); }
  w.close();
}
done();
