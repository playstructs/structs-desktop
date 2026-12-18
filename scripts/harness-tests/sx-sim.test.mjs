// Sim: challenges read from Messages, your record, new battle, challenge a player.
import { boot, text, calls, go, settle, check, done } from './_sx.mjs';

const extra = ['frontend/console/dossier.js', 'frontend/console/needs.js'];
const start = (hash, fix) => boot({ hash, rooms: ['sim'], fixtures: ['shared', 'sim'], extra, fix });
const floats = w => [...w.document.querySelectorAll('.sx-float')];
const txt = n => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');
const ws = w => w.document.getElementById('workspace');
const press = async (w, root, label) => { const a = [...root.querySelectorAll('a')].find(x => x.textContent.trim() === label); if (!a) throw Error('no action ' + label + ' in: ' + txt(root)); a.click(); await settle(w, 80); };
const byLabel = (w, label) => [...ws(w).querySelectorAll('a')].find(x => x.textContent.trim() === label);
const rowOf = (w, re) => [...ws(w).querySelectorAll('tbody tr')].find(tr => re.test(txt(tr)));

let w = await start('#sim');
const v0plan = a => w.__FIX__.mcp_siege_plan(a);
await settle(w, 80);
let t = text(w);
check('the area has the two tabs its menu line promises; doctrine is not offered without a backend', [...w.document.querySelectorAll('.sui-screen-nav-item')].map(a => a.textContent).join() === 'CHALLENGES,RECORD');
check('open challenges come from the conversations', /OPEN 3/.test(t) && /FINISHED 2/.test(t) && /KESTREL/.test(t) && /TERN/.test(t) && /YOU →OPS/.test(t) && !/STALE/.test(t), t);
check('a live invite for you can be accepted', /KESTRELASHFALL8 V 8LIVE · 6 S1 MINACCEPT/.test(txt(rowOf(w, /ASHFALL/))), txt(rowOf(w, /ASHFALL/)));
check('a challenge you have not run can be played', /TERNMIRROR6 V 6DIFFICULT1 HPLAY/.test(txt(rowOf(w, /MIRROR/))), txt(rowOf(w, /MIRROR/)));
check('one you sent shows its age, written the one way', /MARROW6 V 6DIFFICULT2 HSENT/.test(txt(rowOf(w, /MARROW/))), txt(rowOf(w, /MARROW/)));
check('the battles are found with one search, and no conversation is opened to find them', calls(w, 'matrix_search').length === 1 && calls(w, 'matrix_timeline').length === 0
  && JSON.stringify(calls(w, 'matrix_search')[0].args) === JSON.stringify({ guildId: '0-1', roomId: null, query: 'structs.app', nextBatch: null, expectedActor: '@you:oh.test' }), JSON.stringify(calls(w, 'matrix_search')));
check('only the listed battles have their thread read, once each', calls(w, 'matrix_sim_thread').map(c => c.args.eventId).sort().join() === '$ended,$live,$marrow,$mirror,$wren', calls(w, 'matrix_sim_thread').map(c => c.args.eventId).join());
check('a whole reading says nothing about where it was read from', !/READ FROM/.test(t) && !/CONVERSATIONS/.test(t) && /READ AGAIN/.test(t), t);
check('the list takes the width of the area', !ws(w).querySelector('table').closest('.sx-grid') && [...ws(w).querySelector('table').querySelectorAll('thead th')].map(h => h.textContent).join() === 'WITH,BATTLE,FLEETS,RULES,AGE,STATE,');
{
  /* Round 3 (B2, P13, W12): the landing leads with what exists. Under the open challenges: your record in four figures and the last battles. */
  const tiles = ws(w).querySelector('[data-record]'), lately = ws(w).querySelector('[data-lately]');
  check('the landing shows your record and the last battles under the open ones', !!tiles && /WON1LOST2DRAWN0BATTLES3WITH YOUR RESULT/.test(txt(tiles)) && !!lately && /^LAST BATTLES · 2/.test(txt(lately)) && lately.querySelectorAll('tbody tr').length === 2 && /WREN/.test(txt(lately)) && /DROSS/.test(txt(lately)), txt(tiles) + ' | ' + txt(lately));
  check('…each a row to its own page, with the way to the record', [...lately.querySelectorAll('a')].some(a => a.getAttribute('href') === '#sim/record') && lately.querySelector('tbody tr').getAttribute('role') === 'button');
}

{
  const reads = () => w.__CALLS__.filter(c => /^matrix_(search|sim_thread|timeline|rooms)$/.test(c.command)).length, n = reads();
  await go(w, '#sim/challenges/finished'); await settle(w, 80);
  await go(w, '#sim'); await settle(w, 80);
  check('changing the filter reads nothing again', reads() === n && /OPEN 3/.test(text(w)), String(reads() - n));
  w.__EMIT__('matrix::timeline', { guild_id: '0-1', room_id: '!ops:oh.test', messages: [{ event_id: '$new', sim: { kind: 'challenge', battle: 'BNew' } }] });
  await go(w, '#sim/challenges/finished'); await settle(w, 80);
  check('a battle message arriving makes the list read again', calls(w, 'matrix_search').length === 2);
  await go(w, '#sim'); await settle(w, 80);
}
await press(w, ws(w), 'NEW BATTLE');
check('NEW BATTLE opens the simulator', calls(w, 'simulator_open').length === 1);
await press(w, rowOf(w, /MIRROR/), 'PLAY');
check('PLAY opens the challenge in the simulator, re-read first', JSON.stringify(calls(w, 'sim_challenge_open').at(-1)?.args) === JSON.stringify({ guildId: '0-1', roomId: '!dm-tern:oh.test', eventId: '$mirror', battle: 'BMirror' }), JSON.stringify(calls(w, 'sim_challenge_open')));
await press(w, rowOf(w, /ASHFALL/), 'ACCEPT');
check('accepting a live battle is a ticket', /JOIN THE BATTLE/.test(txt(floats(w).at(-1))) && /FROMKESTREL/.test(txt(floats(w).at(-1))) && calls(w, 'sim_live_join_open').length === 0, txt(floats(w).at(-1)));
await press(w, floats(w).at(-1), 'JOIN');
const j = calls(w, 'sim_live_join_open').at(-1)?.args;
check('joining seats you as the guest in its match', j && j.role === 'guest' && j.matchRoom === '!m1:oh.test' && j.blockMs === 6000 && j.host === '@kestrel:oh.test' && j.eventId === '$live', JSON.stringify(j));

await go(w, '#sim/challenges/finished'); await settle(w, 80);
{
  const th = calls(w, 'matrix_sim_thread').map(c => c.args.eventId);
  check('after an act the list is read again; a live battle that ended is not', calls(w, 'matrix_search').length === 3 && calls(w, 'matrix_timeline').length === 0 && th.filter(e => e === '$ended').length === 1, th.join());
  await press(w, ws(w), 'READ AGAIN');
  check('READ AGAIN searches again', calls(w, 'matrix_search').length === 4);
}
t = text(w);
check('finished: won, and a live battle you lost', /SABLEWREN4 V 4DIFFICULT24 HWON/.test(t) && /KESTRELDROSS8 V 8LIVE · 6 S1 DLOST/.test(t) && !/MIRROR/.test(t), t);

// one battle opened
rowOf(w, /WREN/).click(); await settle(w, 100);
t = text(w);
check('a row opens its battle', /^#sim\/challenges\/battle\/0-1\//.test(w.location.hash), w.location.hash);
check('the battle: who, where, fleets, the best runs', /WREN/.test(t) && /SIMULATION/.test(t) && /FROMSABLE/.test(t) && /INOPS/.test(t) && /FLEETS4 V 4/.test(t) && /BEST RUNS · 2/.test(t) && /1YOUVICTORY2:411 OF 4/.test(t) && /2SABLEDEFEAT4:104 OF 4/.test(t), t);
await press(w, ws(w), 'PLAY');
check('and can be played again from there', calls(w, 'sim_challenge_open').at(-1)?.args.eventId === '$wren');
await go(w, '#sim/challenges/battle/0-1/' + encodeURIComponent('!dm-tern:oh.test') + '/' + encodeURIComponent('$mirror')); await settle(w, 80);
t = text(w);
check('the talk in its thread is text, never markup', /TALK · 1/.test(t) && /No Command Ship rush this time\. <b>bold<\/b>/.test(ws(w).textContent) && !ws(w).querySelector('b'), t);
/* R4: SAVE AS BEHAVIOUR: the battle's fleet becomes a Behaviour's fleet, through the ticket; Armada's own save stores it. */
{
  const saved = [];
  w.__FIX__.mcp_config_set = a => { if (a.domain !== 'profile') throw new Error('unknown domain'); saved.push(a.payload); return { ok: true }; };
  await press(w, ws(w), 'SAVE AS BEHAVIOUR'); await settle(w, 120);
  const tk = floats(w).at(-1);
  check('R4 SAVE AS BEHAVIOUR: a ticket: the name, the battle\'s fleet, the planet rows kept, where it is blind, ready', /SAVE AS BEHAVIOUR/.test(txt(tk)) && /FLEET1 COMMAND SHIP · LAND, 3 STARFIGHTER · SPACE, 2 SUBMERSIBLE · WATER/.test(txt(tk)) && /PLANETORE REFINERY/.test(txt(tk)) && /BLIND INAIR/.test(txt(tk)) && /NOWREADY TO SAVE/.test(txt(tk))
    && calls(w, 'mcp_behaviour_from_layout').some(c => c.args.battle === 'BMirror' && c.args.base === 'raider' && c.args.id === 'mirror') && !saved.length, txt(tk));
  const f = tk.querySelector('input[aria-label="Behaviour name"]'); f.value = 'Mirror Wall'; f.dispatchEvent(new w.Event('input')); await settle(w, 400);
  await press(w, tk, 'SAVE'); await settle(w, 150);
  check('R4 …SAVE stores it as a new Behaviour, named as typed, through Armada\'s save', saved.length === 1 && saved[0].action === 'save' && saved[0].id === 'mirror-wall' && saved[0].profile.label === 'Mirror Wall' && saved[0].profile.loadout[1].type_name === 'Starfighter', JSON.stringify(saved));
  const done_ = [...floats(w).at(-1).querySelectorAll('a')].find(a => a.textContent.trim() === 'DONE'); if (done_) { done_.click(); await settle(w, 80); }
  check('R4 …and the page says so, with the way to Behaviours', /SAVED · MIRROR WALL/.test(text(w)) && !!byLabel(w, 'BEHAVIOURS'), text(w));
  w.__FIX__.mcp_behaviour_from_layout = () => { throw new Error('That battle code cannot be read.'); };
  await press(w, ws(w), 'SAVE AS BEHAVIOUR'); await settle(w, 120);
  check('R4 …a fleet the backend refuses is said in its words, in the ticket', /THAT BATTLE CODE CANNOT BE READ/.test(txt(floats(w).at(-1))), txt(floats(w).at(-1)));
  const cancel = [...floats(w).at(-1).querySelectorAll('a')].find(a => a.textContent.trim() === 'CANCEL'); if (cancel) { cancel.click(); await settle(w, 80); }
}
await go(w, '#sim/challenges/battle/0-1/' + encodeURIComponent('!ops:oh.test') + '/' + encodeURIComponent('$gone')); await settle(w, 80);
check('a battle that is gone says so, with a retry', /THAT CHALLENGE IS GONE/.test(text(w)) && /TRY AGAIN/.test(text(w)), text(w));

// challenge a player
await go(w, '#sim'); await settle(w, 60);
await press(w, ws(w), 'CHALLENGE');
await settle(w, 200);
check('CHALLENGE opens the player picker', w.location.hash === '#sim/challenges/new' && ws(w).querySelector('input').placeholder === 'NAME OR PLAYER ID', text(w));
/* W12 (review 2): the picker opened blank, its hint printed twice. With nothing typed it lists who your last battles were with. */
{
  const rec = ws(w).querySelector('[data-recents]');
  check('the picker opens on your recent opponents, one click each (W12)', !!rec && rec.dataset.recents === '1' && /RECENT OPPONENTIDLAST BATTLEAGE/.test(txt(rec)) && /TERN1-77MIRROR1 HCHALLENGE/.test(txt(rec)), txt(ws(w)));
  check('the hint is printed once, in the field (W12)', (text(w).match(/NAME OR PLAYER ID/g) || []).length === 0);
  const n = calls(w, 'matrix_search').length;
  await press(w, rec, 'CHALLENGE');
  check('a recent opponent is challenged in one click (W12)', calls(w, 'sim_address_open').at(-1)?.args.playerId === '1-77' && /SIMULATOR OPENED FOR 1-77/.test(text(w)));
  check('the recents come from the reading the list already made', calls(w, 'matrix_search').length === n);
}
const field = ws(w).querySelector('input');
field.value = 'tern'; field.dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w, 300);
/* T3: the GUILD column was a raw id ("0-8"); it is the guild's name, the id on its title. */
check('a name is searched, and the guild is named (T3)', calls(w, 'mcp_player_search').at(-1)?.args.query === 'tern' && /TERN1-77ORBITAL HYDROCHALLENGE/.test(text(w)) && [...ws(w).querySelectorAll('td .el')].some(n => n.title === 'Orbital Hydro 0-1'), text(w));
await press(w, ws(w), 'CHALLENGE');
check('the simulator opens addressed to that player', calls(w, 'sim_address_open').at(-1)?.args.playerId === '1-77' && /SIMULATOR OPENED FOR 1-77/.test(text(w)), text(w));
field.value = 'zzz'; field.dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w, 300);
check('nobody found', /NO PLAYER FOUND/.test(text(w)));
field.value = 'kes'; field.dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w, 300);
check('a guild the directory does not list stays its id (T3)', /KESTREL1-880-9CHALLENGE/.test(text(w)) && /SABLE1-1204TIDEWRIGHTCHALLENGE/.test(text(w)), text(w));

// refusals and other states
w = await start('#sim/challenges/new/kes', { sim_address_open: () => { throw new Error('that is not a player'); } });
await settle(w, 100);
check('the picker can be opened on a name', /KESTREL1-88/.test(text(w)), text(w));
await press(w, rowOf(w, /KESTREL/), 'CHALLENGE');
check('a refusal to open is shown', /THAT IS NOT A PLAYER/.test(text(w)), text(w));

w = await start('#sim', { matrix_status: { networks: [{ guild_id: '0-1', logged_in: false, user_id: null }] } });
await settle(w, 60);
check('signed out of messages: says so, and battles can still be started', /MESSAGES IS SIGNED OUT/.test(text(w)) && /SIGN IN/.test(text(w)) && /NEW BATTLE/.test(text(w)) && calls(w, 'matrix_rooms').length === 0, text(w));

w = await start('#sim', { matrix_timeline: a => ({ room: {}, messages: [], seen: null }) });
await settle(w, 60);
check('no challenges anywhere', /NO OPEN CHALLENGES/.test(text(w)) && /OPEN 0/.test(text(w)), text(w));
await go(w, '#sim/record'); await settle(w, 80);
check('and no record', /NO BATTLES PLAYED/.test(text(w)), text(w));

w = await start('#sim', { matrix_status: () => { throw new Error('Comms unavailable'); } });
await settle(w, 60);
check('a failed read is shown with a retry', /COMMS UNAVAILABLE/.test(text(w)) && /TRY AGAIN/.test(text(w)), text(w));

w = await start('#sim', { matrix_search: () => { throw new Error('search is off on this server'); } });
await settle(w, 80);
check('a server that cannot search: the conversations are read instead, machine and match rooms left out', calls(w, 'matrix_timeline').map(c => c.args.roomId).sort().join() === '!dm-tern:oh.test,!ops:oh.test' && /OPEN 3/.test(text(w)) && /FINISHED 2/.test(text(w)), text(w));

w = await start('#sim', { matrix_search: a => ({ actor: a.expectedActor, query: a.query, next_batch: null, hits: [{ room_id: '!work:oh.test', room_name: 'Work bus', message: { event_id: '$x', sender: '@bot:oh.test', sender_name: 'Bot', body: 'https://structs.app/sim/BX', kind: 'text', self: false, ts: Date.now(), sim: { v: 1, kind: 'challenge', battle: 'BX', name: 'Machine', difficulty: 'easy', block_ms: 2000, units: [1, 1] } } }] }) });
await settle(w, 80);
check('a battle found in a machine room is not listed', /NO OPEN CHALLENGES/.test(text(w)) && !/MACHINE/.test(text(w)) && calls(w, 'matrix_sim_thread').length === 0, text(w));

w = await start('#sim', { matrix_search: () => { throw new Error('search is off on this server'); }, matrix_timeline: a => { if (a.roomId === '!ops:oh.test') throw new Error('room gone'); return { room: {}, messages: [], seen: null }; }, simulator_open: () => { throw new Error('window could not open'); } });
await settle(w, 60);
check('a conversation that cannot be read is counted, not hidden', /1 CONVERSATION NOT READ/.test(text(w)), text(w));
await press(w, ws(w), 'NEW BATTLE');
check('a simulator that will not open says why', /WINDOW COULD NOT OPEN/.test(text(w)), text(w));

w = await start('#sim', { sim_challenge_open: () => { throw new Error('simulator busy'); } });
await settle(w, 80);
await press(w, rowOf(w, /MIRROR/), 'PLAY');
check('a refused play is shown', /SIMULATOR BUSY/.test(text(w)), text(w));

// W-11 · X-19: stale challenges, the opponent's dossier, the record
{
  const HS = 'oh.test', day = 86400000, NOW = Date.now(), ME = '@you:oh.test';
  const sim = (name, more) => Object.assign({ v: 1, kind: 'challenge', battle: 'B' + name, name, difficulty: 'difficult', block_ms: 6000, units: [9, 9], link: 'https://structs.app/sim/B' + name }, more);
  const m = (id, sender, name, self, ago, s, pid) => ({ event_id: id, sender, sender_name: name, player_id: pid, body: name + ' — ' + s.link, kind: 'text', self, admin: false, ts: NOW - ago, sim: s });
  const B = {
    '$old': { room: '!dm-reactin:oh.test', m: m('$old', ME, 'You', true, 64 * day, sim('Spearpoint')), ladder: [] },
    '$oldin': { room: '!ops:oh.test', m: m('$oldin', '@1-88:' + HS, 'Kestrel', false, 30 * day, sim('Relic'), '1-88'), ladder: [] },
    '$fresh': { room: '!ops:oh.test', m: m('$fresh', ME, 'You', true, 2 * day, sim('Lantern')), ladder: [] },
    '$answered': { room: '!dm-reactin:oh.test', m: m('$answered', ME, 'You', true, 40 * day, sim('Gauntlet')), ladder: [{ rank: 1, sender: '@1-195:' + HS, name: 'Reactin', player_id: '1-195', ts: NOW - 39 * day, event_id: '$ra', outcome: { verdict: 'Victory', time: '01:10', lost: 2, fielded: 9 } }] },
    '$won': { room: '!ops:oh.test', m: m('$won', '@1-88:' + HS, 'Kestrel', false, 3 * day, sim('Harrow'), '1-88'), ladder: [{ rank: 1, sender: ME, name: 'You', player_id: '1-194', ts: NOW - 2 * day, event_id: '$rw', outcome: { verdict: 'Victory', time: '00:32', lost: 0, fielded: 9 } }] },
  };
  const fix = {
    matrix_rooms: a => ({ guild_id: a.guildId, rooms: [{ room_id: '!dm-reactin:oh.test', name: 'Reactin', joined: true, encrypted: false, superseded: false, system: false, sim_match: false, player_id: '1-195', section: 'direct' }, { room_id: '!ops:oh.test', name: 'Ops', joined: true, encrypted: false, superseded: false, system: false, sim_match: false, player_id: null, section: 'local' }] }),
    matrix_search: a => ({ actor: a.expectedActor, query: a.query, next_batch: null, hits: Object.values(B).map(b => ({ room_id: b.room, room_name: '', message: JSON.parse(JSON.stringify(b.m)) })) }),
    matrix_sim_thread: a => { const b = B[a.eventId]; return JSON.parse(JSON.stringify({ guild_id: a.guildId, room_id: a.roomId, room_name: b.room === '!ops:oh.test' ? 'Ops' : 'Reactin', event_id: a.eventId, me: ME, author: { sender: b.m.sender, name: b.m.sender_name, player_id: b.m.player_id || null, self: b.m.self }, ts: b.m.ts, frame: b.m.sim, ladder: b.ladder, reply_count: 0, replies: [], live: null })); },
  };
  w = await start('#sim', fix); await settle(w, 100);
  t = text(w);
  const chips = () => [...ws(w).querySelectorAll('.sx-chip')].map(c => c.textContent).join('|');
  check('a challenge with no answer after a week is STALE, not OPEN', chips() === 'OPEN 1|STALE 2|FINISHED 2' && /LANTERN/.test(t) && !/SPEARPOINT/.test(t) && !/RELIC/.test(t), chips() + ' ' + t);
  await go(w, '#sim/challenges/stale'); await settle(w, 80);
  t = text(w);
  check('stale ones are still listed, with their age and why', /YOU →REACTINSPEARPOINT9 V 9DIFFICULT64 DNO ANSWER/.test(t) && /KESTRELRELIC9 V 9DIFFICULT30 DNOT PLAYED/.test(t), t);
  const seen = []; w.Shell.dossier = id => seen.push(id);
  rowOf(w, /SPEARPOINT/).querySelector('a[data-dossier]').click(); await settle(w, 40);
  rowOf(w, /RELIC/).querySelector('a[data-dossier]').click(); await settle(w, 40);
  check('people rows: a challenge from a known player ends with their message door', !!rowOf(w, /SPEARPOINT/).querySelector('td.sx-door a.door[aria-label^="Message "]') && !!rowOf(w, /RELIC/).querySelector('td.sx-door a.door[aria-label^="Message "]'));
  check('the opponent\'s name opens their dossier (and not the battle)', seen.join() === '1-195,1-88' && w.location.hash === '#sim/challenges/stale', seen.join() + ' ' + w.location.hash);
  rowOf(w, /RELIC/).click(); await settle(w, 100);
  check('a stale one can still be opened and played', /^#sim\/challenges\/battle\//.test(w.location.hash) && [...ws(w).querySelectorAll('a')].some(a => a.textContent.trim() === 'PLAY'));
  await go(w, '#sim/challenges/finished'); await settle(w, 80);
  t = text(w);
  check('one you sent that was answered is finished, with their result', /YOU →REACTINGAUNTLET9 V 9DIFFICULT40 DREACTIN · VICTORY/.test(t) && /KESTRELHARROW9 V 9DIFFICULT3 DWON/.test(t), t);
  { const answered = rowOf(w, /GAUNTLET/).cells[5], mine = rowOf(w, /HARROW/).querySelector('.sui-badge');
    check('#83: their run on one you sent is not a result of yours: hint text, never your teal; a result of yours is the badge', !!answered.querySelector('.sui-text-hint') && !answered.querySelector('.sui-text-primary, .sui-badge') && !!mine && mine.textContent === 'WON' && mine.classList.contains('sui-mod-solid'), answered.outerHTML.slice(0, 200)); }
  rowOf(w, /GAUNTLET/).click(); await settle(w, 100);
  check('a finished battle opens with its runs', /BEST RUNS · 1/.test(text(w)) && /REACTINVICTORY01:102 OF 9/.test(text(w)), text(w));
  ws(w).querySelector('tbody a[data-dossier]').click(); await settle(w, 40);
  check('a name on the ladder opens a dossier too', seen.at(-1) === '1-195');
  const reads = calls(w, 'matrix_search').length;
  await go(w, '#sim/record'); await settle(w, 100);
  t = text(w);
  check('RECORD is its own tab, read from what Challenges already read', [...w.document.querySelectorAll('.sui-screen-nav-item')].find(a => a.getAttribute('aria-current') === 'page').textContent === 'RECORD' && calls(w, 'matrix_search').length === reads);
  check('the record: the tally, and each battle with its result', /WON1/.test(t) && /LOST0/.test(t) && /BATTLES1/.test(t) && /HARROWKESTREL9 V 9WON00:320 OF 92 D/.test(t), t);
  { const b = ws(w).querySelector('tbody .sui-badge');
    check('#84: the record draws a result with the same badge as Challenges (WON solid)', !!b && b.textContent === 'WON' && b.classList.contains('sui-mod-solid'), b && b.outerHTML); }
  ws(w).querySelector('tbody tr').click(); await settle(w, 100);
  check('a record row opens its battle', /battle\/0-1\/.*%24won$/.test(w.location.hash), w.location.hash);
}
{
  w = await start('#sim/record'); await settle(w, 100);
  t = text(w);
  check('the record counts your best result per battle', /WON1/.test(t) && /LOST2/.test(t) && /DRAWN0/.test(t) && /BATTLES3/.test(t) && /WRENSABLE4 V 4WON2:411 OF 4/.test(t) && /DROSSKESTREL8 V 8LOST/.test(t) && /OSSUARY/.test(t), t);
  { const bs = [...ws(w).querySelectorAll('tbody .sui-badge')];
    check('#84: every record row\'s result is a badge: LOST and FORFEIT red, WON solid', bs.length === 3 && bs.every(b => b.classList.contains(b.textContent === 'WON' ? 'sui-mod-solid' : b.textContent === 'DRAW' ? 'sui-mod-default' : 'sui-mod-destructive')), bs.map(b => b.textContent + ':' + b.className).join()); }
}

/* ── Review 2: D13 · W12 ─────────────────────────────────────────────────── */
{
  /* D13: "7 finished challenges, 4 battles on record". FINISHED is every challenge that is over (won, lost, ended
     between others, expired, cancelled, answered); RECORD is the battles you have a result in. Both are right, and
     each now says which it is. */
  let v = await start('#sim/challenges/finished'); await settle(v, 120);
  const split = ws(v).querySelector('[data-split]'), tv = text(v);
  const finished = Number((/FINISHED (\d+)/.exec(tv) || [])[1]);
  check('finished says how many of its battles carry your result (D13)', !!split && split.dataset.split === '2/' + finished && /YOUR RESULT 2/.test(txt(split)) && /NO RESULT OF YOURS 0/.test(txt(split)) && [...split.querySelectorAll('a')].some(a => a.getAttribute('href') === '#sim/record'), tv);
  await go(v, '#sim/record'); await settle(v, 120);
  const rv = text(v), battles = Number((/BATTLES\s*(\d+)/.exec(rv) || [])[1]);
  check('the record says its count is battles with your result (D13)', /BATTLES\s*\d+\s*WITH YOUR RESULT/.test(rv) && battles >= 2, rv);
  check('LOST is the result; ships that went down are SHIPS LOST (D13)', [...ws(v).querySelectorAll('thead th')].map(h => h.textContent).filter(Boolean).join() === 'BATTLE,AGAINST,FLEETS,RESULT,TIME,SHIPS LOST,WHEN');
  /* A finished list with battles that are not yours: an invite that ended between two other players. */
  v = await start('#sim/challenges/finished', { matrix_sim_thread: a => { const t = w.__FIX__.matrix_sim_thread(a); if (a.eventId === '$ended') { t.live.guest = '@sable:oh.test'; t.live.guest_name = 'Sable'; } return t; } });
  await settle(v, 120);
  check('a battle that ended between others is finished, and not counted as yours (D13)', /YOUR RESULT 1/.test(text(v)) && /NO RESULT OF YOURS 1/.test(text(v)), text(v));

  /* W12: "TEST IN SIM" on a raid's after-action page landed on the challenge list with nothing carried over. */
  /* Round 3 (W2): the simulator opened by itself on arrival, before the button was pressed. Arriving shows the raid; the press opens it. */
  v = await start('#sim/raid/2-8812/1-4219'); await settle(v, 120);
  check('a raid link shows the raid and opens nothing by itself (W2)', calls(v, 'simulator_open').length === 0 && !v.localStorage.getItem('structs.sim.raid') && /TEST A RAID/.test(text(v)) && /PLANET2-8812/.test(text(v)) && /RAIDER1-4219/.test(text(v)) && !/OPENING THE SIMULATOR|SIMULATOR OPENED/.test(text(v)), text(v));
  await press(v, ws(v), 'OPEN IN THE SIMULATOR');
  let note = JSON.parse(v.localStorage.getItem('structs.sim.raid') || 'null');
  check('OPEN IN THE SIMULATOR hands the raid over: planet and raider (W12)', calls(v, 'simulator_open').length === 1 && note && note.planet === '2-8812' && note.raider === '1-4219' && Math.abs(note.at_ms - Date.now()) < 5000 && /SIMULATOR OPENED ON 2-8812/.test(text(v)), text(v));
  await go(v, '#sim/record'); await go(v, '#sim/raid/2-8812/1-4219'); await settle(v, 80);
  check('coming back to it does not open the simulator again; the button does (W12)', calls(v, 'simulator_open').length === 1);
  await press(v, ws(v), 'OPEN IN THE SIMULATOR');
  check('…and OPEN IN THE SIMULATOR hands the raid over again', calls(v, 'simulator_open').length === 2);
  v = await start('#sim/raid/2-8812'); await settle(v, 80);
  await press(v, ws(v), 'OPEN IN THE SIMULATOR');
  note = JSON.parse(v.localStorage.getItem('structs.sim.raid'));
  check('with no raider named the simulator picks the lead (W12)', note.planet === '2-8812' && !('raider' in note) && /RAIDERYOUR PICK/.test(text(v)));
  check('PLANETS: an unnamed planet is its id', /PLANET2-8812RAIDER/.test(text(v)), text(v));
  v = await start('#sim/raid/2-223'); await settle(v, 120);
  await press(v, ws(v), 'OPEN IN THE SIMULATOR');
  {
    const pl = v.document.querySelector('#workspace .sx-place[data-planet="2-223"]');
    check('PLANETS: the raid test names its planet, the id beside it; the simulator is still handed the id', !!pl && pl.textContent === 'OYMOP MAJOR2-223' && pl.title === 'Oymop Major · 2-223' && JSON.parse(v.localStorage.getItem('structs.sim.raid')).planet === '2-223' && /SIMULATOR OPENED ON OYMOP MAJOR/.test(text(v)), text(v));
  }
  /* T1: the raider by name where a search knows them; the id stays on the title. */
  v = await start('#sim/raid/2-8812/1-77'); await settle(v, 120);
  check('the raider is named where a name is known (T1)', /RAIDERTERN/.test(text(v)) && [...ws(v).querySelectorAll('a')].find(a => a.textContent === 'TERN').title === '1-77', text(v));
  v = await start('#sim/raid/9-1'); await settle(v, 60);
  check('a raid link that names no planet opens nothing', /NO SUCH PLANET/.test(text(v)) && !calls(v, 'simulator_open').length && !v.localStorage.getItem('structs.sim.raid'));
  v = await start('#sim/raid/2-8812', { simulator_open: () => { throw 'the simulator window could not be opened'; } }); await settle(v, 80);
  await press(v, ws(v), 'OPEN IN THE SIMULATOR');
  check('a simulator that will not open says so and leaves no note behind', /THE SIMULATOR WINDOW COULD NOT BE OPENED/.test(text(v)) && !v.localStorage.getItem('structs.sim.raid'));
  /* (F) Their side as last read, and RAID FOR REAL: THE raid ticket (Armada's) over this page. */
  v = await boot({ hash: '#sim/raid/2-223/1-9001', rooms: ['sim', 'armada'], fixtures: ['shared', 'sim', 'armada'], extra }); await settle(v, 150);
  { const side = ws(v).querySelector('[data-theirs]');
    check('THEIR SIDE: where their fleet is, the ore stored, the shield, the planet structs, from the planet\'s own reading', !!side && ['THEIR SIDE', 'FLEET', 'COMMAND SHIP OFFLINE', 'ORE STORED', '120', 'SHIELD', '620', 'PLANET STRUCTS'].every(x => side.textContent.includes(x)), txt(side)); }
  [...ws(v).querySelectorAll('a, button')].find(x => x.textContent.trim() === 'RAID FOR REAL').click(); await settle(v, 150);
  check('RAID FOR REAL opens THE raid ticket here, previewed for the named lead; nothing is signed yet', floats(v).length === 1 && /^RAID OYMOP MAJOR/.test(txt(floats(v)[0])) && floats(v)[0].querySelector('select[aria-label="Lead"]').value === '1-9001'
    && JSON.stringify(calls(v, 'mcp_ticket_preview').at(-1).args) === '{"act":"raid","args":{"planet":"2-223","raider":"1-9001"}}' && !calls(v, 'mcp_ticket_sign').length && /^#sim\/raid/.test(v.location.hash), txt(floats(v)[0]));
  /* AS: TEST A SIEGE (#sim/siege/<planet>/<raider>): their side as read, the siege's shots in order, PLAY AGAIN, RAID FOR REAL. */
  v = await boot({ hash: '#sim/siege/2-8851/1-9001', rooms: ['sim', 'armada'], fixtures: ['shared', 'sim', 'armada'], extra }); await settle(v, 150);
  { const side = ws(v).querySelector('[data-theirs]'), sh = ws(v).querySelector('[data-shots]');
    check('AS: the siege test reads the siege plan for that planet and raider', calls(v, 'mcp_siege_plan').some(c => c.args.planetId === '2-8851' && c.args.lead === '1-9001') && /TEST A SIEGE/.test(text(v)) && /RAIDER1-9001· FROM 2-9001/.test(text(v)), text(v));
    check('…THEIR SIDE as read: their Command Ship, who blocks, what only counters, ore, shield, their rebuild', !!side && /THEIR SIDEAS READ 40 S AGOCMD SHIPHOME · LAND · 6\/6BLOCKTANK 5-2219 · 5-2231COUNTERS ONLYPURSUIT FTR · AIRORE STORED610SHIELD88REBUILD~2 TO 4 MIN/.test(txt(side)), txt(side));
    check('…the siege shot by shot: when, who took it (soaked), what was left', !!sh && /BATTLESHIP AT THEIR CMD SHIP0 COUNTERS A SHOT/.test(txt(sh)) && /0:12TANK 5-2219 · SOAKEDDESTROYED0:42TANK 5-2231 · SOAKED3 → 1/.test(txt(sh)) && /2:42CMD SHIPDESTROYEDCMD SHIP DESTROYED AT 2:42THEN PROOF 45 TO 100 S/.test(txt(sh)), txt(sh));
    check('…nothing opens by itself', calls(v, 'simulator_open').length === 0); }
  [...ws(v).querySelectorAll('a, button')].find(x => x.textContent.trim() === 'PLAY AGAIN').click(); await settle(v, 120);
  check('PLAY AGAIN opens the simulator\'s raid mode on that planet and raider', calls(v, 'simulator_open').length === 1 && JSON.parse(v.localStorage.getItem('structs.sim.raid')).planet === '2-8851');
  [...ws(v).querySelectorAll('a, button')].find(x => x.textContent.trim() === 'RAID FOR REAL').click(); await settle(v, 200);
  check('RAID FOR REAL opens THE siege ticket here for the named lead, from the simulator; nothing signed', floats(v).length === 1 && /^RAID 2-8851 · SIEGE/.test(txt(floats(v)[0])) && floats(v)[0].querySelector('select[aria-label="Lead"]').value === '1-9001'
    && /FROM THE SIMULATOR/.test(txt(floats(v)[0])) && !calls(v, 'mcp_ticket_sign').length, txt(floats(v)[0]));
  v = await boot({ hash: '#sim/siege/2-8851', rooms: ['sim'], fixtures: ['shared', 'sim'], extra, fix: { mcp_siege_plan: () => { throw new Error('The galaxy is not read yet. Try again in a moment.'); } } }); await settle(v, 120);
  check('a siege plan that cannot be read says so in its words, both boxes', (text(v).match(/THE GALAXY IS NOT READ YET/g) || []).length === 2 && /RAIDERYOUR PICK/.test(text(v)), text(v));
  v = await boot({ hash: '#sim/siege/2-8851/1-9001', rooms: ['sim'], fixtures: ['shared', 'sim'], extra, fix: { mcp_siege_plan: a => Object.assign(v0plan(a), { reaches: false, shooter: null, shots: [] }) } }); await settle(v, 120);
  check('a raider that reaches nothing: NOTHING OF YOURS REACHES LAND', /NOTHING OF YOURS REACHES LAND/.test(text(v)), text(v));
  v = await boot({ hash: '#sim/siege/2-8851/1-9001', rooms: ['sim'], fixtures: ['shared', 'sim'], extra, fix: { mcp_siege_plan: a => Object.assign(v0plan(a), { attacker_dies_at_shot: 4 }) } }); await settle(v, 120);
  { const body = ws(v).querySelector('[data-shots] .sui-data-card-body');
    check('#85: what changes the plan is the alert at the top of THE SIEGE (our trouble: warning), not a line under the table', !!body && body.firstChild.classList.contains('sui-message-inline-alert') && body.firstChild.classList.contains('sui-mod-warning') && /YOUR BATTLESHIP DIES ON SHOT 4/.test(txt(body.firstChild)), body && txt(body)); }
  v = await start('#sim/siege/9-1'); await settle(v, 60);
  check('a siege link that names no planet opens nothing', /NO SUCH PLANET/.test(text(v)) && !calls(v, 'mcp_siege_plan').length);
  /* The after-action page's own link is plain "#sim": the raid it was showing is carried over from it. */
  v = await start('#sim/record'); await settle(v, 60);
  await go(v, '#lab/history/raid/2-5851'); await go(v, '#sim'); await settle(v, 120);
  check('TEST IN SIM from a raid\'s after-action page carries the raid over (W12)', v.location.hash === '#sim/raid/2-5851' && calls(v, 'simulator_open').length === 0 && /PLANET/.test(text(v)) && !!byLabel(v, 'OPEN IN THE SIMULATOR'), v.location.hash);
  await go(v, '#sim'); await settle(v, 120);
  check('opening Sim itself afterwards is the challenge list', v.location.hash === '#sim' && /OPEN \d/.test(text(v)), v.location.hash + ' ' + text(v).slice(0, 80));
}
/* ── Round 3 (2026-12-14): D16 · stale · forfeit · the landing · names ───── */
{
  const HS = 'oh.test', day = 86400000, NOW = Date.now(), ME = '@you:oh.test';
  const sim = (name, more) => Object.assign({ v: 1, kind: 'challenge', battle: 'B' + name, name, difficulty: 'difficult', block_ms: 6000, units: [9, 9], link: 'https://structs.app/sim/B' + name }, more);
  const m = (id, sender, name, self, ago, s, pid) => ({ event_id: id, sender, sender_name: name, player_id: pid, body: name + ' — ' + s.link, kind: 'text', self, admin: false, ts: NOW - ago, sim: s });
  const run = (verdict, time, lost, more) => ({ rank: 1, sender: ME, name: 'You', player_id: '1-194', ts: NOW - 2 * day, event_id: '$r' + verdict, outcome: Object.assign({ winner: verdict === 'Victory' ? 'player' : 'computer', verdict, forfeit: verdict === 'Forfeit', stalemate: null, time, lost, fielded: 9 }, more) });
  const B = {
    '$old': { room: '!dm-reactin:oh.test', m: m('$old', ME, 'You', true, 67 * day, sim('Spearpoint')), ladder: [] },
    '$oldin': { room: '!ops:oh.test', m: m('$oldin', '@1-88:' + HS, 'Kestrel', false, 30 * day, sim('Relic'), '1-88'), ladder: [] },
    /* The live account's riddle: a loss in eleven seconds with no ship lost is a forfeit. */
    '$ff': { room: '!ops:oh.test', m: m('$ff', '@1-2155:' + HS, 'Lorraine-Hamilton', false, 5 * day, sim('Longwatch'), '1-2155'), ladder: [run('Forfeit', '00:11', 0)] },
    '$won': { room: '!ops:oh.test', m: m('$won', '@1-88:' + HS, 'Kestrel', false, 3 * day, sim('Harrow'), '1-88'), ladder: [run('Victory', '00:32', 0)] },
    /* D16's trap: a live invite of yours that expired, whose thread still carries a run of yours. Its row reads EXPIRED. */
    '$exp': { room: '!ops:oh.test', m: m('$exp', ME, 'You', true, 20 * day, sim('Ember', { kind: 'invite', match: '!m9:oh.test' })), ladder: [run('Victory', '01:00', 1)] },
  };
  const fix = {
    matrix_rooms: a => ({ guild_id: a.guildId, rooms: [{ room_id: '!dm-reactin:oh.test', name: 'Reactin', joined: true, encrypted: false, superseded: false, system: false, sim_match: false, player_id: '1-195', section: 'direct' }, { room_id: '!ops:oh.test', name: 'Ops', joined: true, encrypted: false, superseded: false, system: false, sim_match: false, player_id: null, section: 'local' }] }),
    matrix_search: a => ({ actor: a.expectedActor, query: a.query, next_batch: null, hits: Object.values(B).map(b => ({ room_id: b.room, room_name: '', message: JSON.parse(JSON.stringify(b.m)) })) }),
    matrix_sim_thread: a => { const b = B[a.eventId]; return JSON.parse(JSON.stringify({ guild_id: a.guildId, room_id: a.roomId, room_name: b.room === '!ops:oh.test' ? 'Ops' : 'Reactin', event_id: a.eventId, me: ME, author: { sender: b.m.sender, name: b.m.sender_name, player_id: b.m.player_id || null, self: b.m.self }, ts: b.m.ts, frame: b.m.sim, ladder: b.ladder, reply_count: 0, replies: [], live: null })); },
  };
  let v = await start('#sim', fix); await settle(v, 120);
  const chips = () => [...ws(v).querySelectorAll('.sx-chip')].map(c => c.textContent).join('|');
  /* B2 / P13: Sim opened on "NO OPEN CHALLENGES" over an empty sheet with FINISHED a click away. */
  {
    const lately = ws(v).querySelector('[data-lately]'), tiles = ws(v).querySelector('[data-record]');
    check('with nothing open the landing leads with what exists: the record and the last battles', chips() === 'OPEN 0|STALE 2|FINISHED 3' && /NO OPEN CHALLENGES/.test(text(v)) && !!tiles && /WON1LOST11 BY FORFEITDRAWN0BATTLES2/.test(txt(tiles).replace(/WITH YOUR RESULT/, ''))
      && !!lately && /^LAST BATTLES · 3/.test(txt(lately)) && lately.querySelectorAll('tbody tr').length === 3, chips() + ' ' + text(v));
    check('…the state is one line with the way to the stale ones, not an empty page', ![...ws(v).querySelectorAll('.sx-empty, [data-empty]')].length && [...ws(v).querySelectorAll('a')].some(a => a.getAttribute('href') === '#sim/challenges/stale' && /STALE 2/.test(a.textContent)));
    const long = [...lately.querySelectorAll('tbody tr')].find(r => /LORRAINE-HAMILTON/.test(r.textContent));
    check('the longest callsign gives way with its whole name on the title', !!long && long.querySelector('a.el').title === 'LORRAINE-HAMILTON');
  }
  /* D16: "YOUR RESULT 5" over four rows with a result. The count and the rows read one answer. */
  await go(v, '#sim/challenges/finished'); await settle(v, 100);
  {
    const split = ws(v).querySelector('[data-split]'), rows = [...ws(v).querySelectorAll('tbody tr')], withResult = rows.filter(r => /(WON|LOST|FORFEIT|DRAW)$/.test(txt(r))).length;
    check('D16: YOUR RESULT is the number of rows that show a result of yours', split.dataset.split === '2/3' && /YOUR RESULT 2/.test(txt(split)) && /NO RESULT OF YOURS 1/.test(txt(split)) && withResult === 2 && rows.some(r => /EMBER.*EXPIRED$/.test(txt(r))), txt(split) + ' ' + rows.map(txt).join(' | '));
    await go(v, '#sim/record'); await settle(v, 100);
    check('D16: and the record counts the same battles', /BATTLES2WITH YOUR RESULT/.test(text(v)) && !/EMBER/.test(text(v)), text(v));
    /* W2: "LOST · 00:11 · SHIPS LOST 0 OF 9". */
    check('a loss by forfeit says FORFEIT, and the tally says how many were', /LONGWATCHLORRAINE-HAMILTON9 V 9FORFEIT00:110 OF 9/.test(text(v)) && /LOST11 BY FORFEIT/.test(text(v)) && !/LOST00:11/.test(text(v)), text(v));
    await go(v, '#sim/challenges/finished'); await settle(v, 100);
    check('…in the finished list too', /LONGWATCH9 V 9DIFFICULT5 DFORFEIT/.test(text(v)), text(v));
  }
  /* W2: a 67-day-old NO ANSWER challenge with no way to clear it. */
  await go(v, '#sim/challenges/stale'); await settle(v, 100);
  check('a stale challenge carries CLEAR, named for the battle', /SPEARPOINT9 V 9DIFFICULT67 DNO ANSWERCLEAR/.test(text(v)) && rowOf(v, /SPEARPOINT/).querySelector('a[aria-label="Clear SPEARPOINT from this list"]') && !!byLabel(v, 'CLEAR ALL 2'), text(v));
  rowOf(v, /SPEARPOINT/).querySelector('a[aria-label^="Clear "]').click(); await settle(v, 120);
  check('CLEAR puts it away: the list and the count lose it, nothing is sent', chips() === 'OPEN 0|STALE 1|FINISHED 3' && !/SPEARPOINT/.test(text(v)) && /RELIC/.test(text(v)) && v.location.hash === '#sim/challenges/stale' && JSON.parse(v.localStorage.getItem('structs.sim.cleared')).join() === '$old'
    && !v.__CALLS__.some(c => /redact|matrix_send|matrix_edit/.test(c.command)), chips() + ' ' + text(v));
  {
    /* It stays cleared the next time the list is read. */
    const again = await start('#sim/challenges/stale', fix); again.localStorage.setItem('structs.sim.cleared', JSON.stringify(['$old', '$oldin']));
    await go(again, '#sim'); await settle(again, 120);
    check('cleared ones stay cleared on the next reading', [...ws(again).querySelectorAll('.sx-chip')].map(c => c.textContent).join('|') === 'OPEN 0|FINISHED 3', [...ws(again).querySelectorAll('.sx-chip')].map(c => c.textContent).join('|'));
  }
  /* T1: guild ids in the picker. A search row that carries its guild's name says it, the id on the title. */
  v = await start('#sim/challenges/new', { mcp_player_search: () => ({ results: [{ player_id: '1-303', username: 'Trendy', guild_id: '0-9', guild_name: 'Rekt Gang', pfp: null, planet_id: '2-95905', fleet_id: '9-303' }, { player_id: '1-4384', username: 'Bolo', guild_id: '0-44', pfp: null, planet_id: null, fleet_id: null }] }) });
  ws(v).querySelector('input').value = 'tr'; ws(v).querySelector('input').dispatchEvent(new v.Event('input', { bubbles: true })); await settle(v, 400);
  check('the picker names a guild from the search row itself; one nobody names stays its id (T1)', /TRENDY1-303REKT GANGCHALLENGE/.test(text(v)) && [...ws(v).querySelectorAll('td .el')].some(n => n.title === 'Rekt Gang 0-9' && n.dataset.guild === '0-9') && /BOLO1-43840-44CHALLENGE/.test(text(v)), text(v));
  check('each CHALLENGE says whom, and the last column is named (§6)', byLabel(v, 'CHALLENGE').getAttribute('aria-label') === 'Challenge TRENDY' && [...ws(v).querySelectorAll('thead th')].map(h => h.textContent).slice(0, 4).join('|') === 'PLAYER|ID|GUILD|DO');
}
done();
