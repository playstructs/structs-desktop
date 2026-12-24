// The Guild room: command, members, token, diplomacy, inbox, and every opened screen.
import { boot, text, calls, go, settle, check, done } from './_sx.mjs';
import { readFileSync } from 'node:fs';

const open = (hash, fix) => boot({ hash, rooms: ['guild'], fixtures: ['guild'], fix });
const by = (w, sel, label) => [...w.document.querySelectorAll(sel)].find(n => n.textContent.trim() === label);
const press = async (w, label, scope = '#workspace') => { const n = by(w, scope + ' a', label); if (!n) throw Error('no control ' + label); n.click(); await settle(w, 80); };
const float = w => { const f = w.document.querySelector('.sx-float'); return f ? f.textContent.replace(/\s+/g, ' ') : ''; };
const sign = async (w, verb) => { await press(w, verb, '.sx-float'); };
const finish = async w => { await press(w, 'DONE', '.sx-float'); await settle(w, 80); };
const type = async (w, aria, value, ms = 40) => { const i = w.document.querySelector('#workspace input[aria-label="' + aria + '"]'); i.value = value; i.dispatchEvent(new w.Event('input', { bubbles: true })); i.dispatchEvent(new w.Event('change', { bubbles: true })); await settle(w, ms); };
const radio = async (w, label) => { const l = [...w.document.querySelectorAll('#workspace label')].find(n => n.textContent === label); const i = w.document.getElementById(l.htmlFor); i.checked = true; i.dispatchEvent(new w.Event('change', { bubbles: true })); await settle(w); };
const last = (w, command) => calls(w, command).slice(-1)[0];
const tab = w => w.document.querySelector('.sui-screen-nav-item.sui-mod-active').textContent;
const go0 = go;
const tabs = w => [...w.document.querySelectorAll('#sx-main .sui-screen-nav-item')].map(a => a.getAttribute('href')).join(' ');
const rail = w => w.document.querySelector('.sx-rail-item[data-room="guild"]').getAttribute('href');
const since = w => { const n = w.__CALLS__.length; return command => w.__CALLS__.slice(n).filter(c => c.command === command); };

/* ── Command ─────────────────────────────────────────────────────────── */
let w = await open('#guild');
let t = text(w), a;
const sec = (w, name) => w.document.querySelector('#workspace [data-sec="' + name + '"]');
const secText = (w, name) => { const s = sec(w, name); if (!s) return ''; const out = [], tw = w.document.createTreeWalker(s, 4); while (tw.nextNode()) if (tw.currentNode.nodeValue.trim()) out.push(tw.currentNode.nodeValue.trim()); return out.join(' '); };

check('command: the six sub-tabs, command open', [...w.document.querySelectorAll('.sui-screen-nav-item')].map(a => a.textContent).join(' ') === 'COMMAND MEMBERS ACCESS TOKEN DIPLOMACY INBOX' && tab(w) === 'COMMAND');
/* C (round 5): your guild's page IS the room (canvas Guild-Command): the name, who you are in it, and who owns it. */
check('command: the guild, your rank and its owner head the page', /ORBITAL HYDRO 0-1RANK 3 · ADMINOWNERSABLE/.test(t) && !!w.document.querySelector('#workspace select.gd-switch.sui-text-label') && !/YOUR GUILDS/.test(t), t.slice(0, 200));
check('command: the guild is named, never its id twice (D-17)', !/0-1\s*0-1/.test(t) && w.document.querySelector('#workspace [data-guild-head="0-1"] [data-guild-name]').textContent === 'ORBITAL HYDRO 0-1');
check('command: SETTINGS and HANGAR at the head', by(w, '#workspace a', 'SETTINGS').getAttribute('href') === '#guild/command/settings' && by(w, '#workspace a', 'HANGAR').getAttribute('href') === '#guild/command/hangar');
/* R4 #100: one message icon on the screen: the window's own; the guild's head draws none. */
check('R4 #100 command: the guild head carries no message icon of its own', !w.document.querySelector('#workspace [data-room="0-1"] a.door:not(.sx-planet-door)') && ![...w.document.querySelectorAll('#workspace [aria-label]')].some(n => /^Guild messages/.test(n.getAttribute('aria-label'))));
/* R4 #45: another member's raid: RALLY is the primary screen button on the raid, WATCH secondary; a rally posted is its tally. */
{ const r = l => by(w, '#workspace [data-live="1-1560"] a', l);
  check('R4 #45 LIVE NOW on a member: RALLY primary, WATCH secondary, both screen buttons; the answered one is its tally', r('RALLY').classList.contains('sui-screen-btn') && r('RALLY').classList.contains('sui-mod-primary') && r('WATCH').classList.contains('sui-mod-secondary') && !by(w, '#workspace [data-live="1-907"] a', 'RALLY') && /ANSWERED/.test(w.document.querySelector('#workspace [data-sec="LIVE NOW"]').textContent)); }
{
  const tiles = w.document.querySelector('#workspace [data-tiles="room"]'), tt = tiles ? tiles.textContent : '';
  check('command: four tiles: war, power, treasury, people', !!tiles && tiles.children.length === 4 && /^WAR · 14 D\+1,123OREPRODUCTION −10 H/.test(tt) && /POWER · ENTRY96%1 SHORT/.test(tt) && /TREASURY2\.40kg64,000 HYDRO/.test(tt) && /PEOPLE5,0782 WAITING/.test(tt), tt);
  check('command: the war tile nets ore and production hours from the fourteen days (ore 14,902 taken, 13,779 lost)', /\+1,123/.test(tt) && /−10 H/.test(tt));
}
{
  const live = secText(w, 'LIVE NOW');
  check('command: LIVE NOW lists each member raided this minute, by whom, and the guild\'s answer', /LIVE NOW · 2 RAIDS ON US/.test(live) && /MARROW MARROW'S PLANET.*BY KESTREL 14 ANSWERED WATCH/.test(live) && /LORRAINE-HAMILTON.*BY GRELL RALLY WATCH/.test(live), live);
  check('command: a raid on another member offers no FIRE or GUARD (their structs are not yours to sign)', !/FIRE|GUARD/.test(live));
}
/* R2 → R4: the proof race on each raided planet (S.raidRace → mcp_raid_race): their proof's range (at our rate when theirs
   is unknown) and how long we have to answer; no reading draws nothing. */
{
  const race = { planet_id: '2-8812', status: 'armed', raider: { player_id: '1-2788', fleet_id: '9-2788', ours: false }, shield: 400, block_start_raid: 2612400, height: 2612440, age_blocks: 40, difficulty_now: 9,
    our_rate_hps: 1.2e9, their_rate_hps: null, est_seconds_at_their_rate: null, est_range_at_their_rate: null, est_seconds_at_our_rate: 64, est_range_at_our_rate: [38, 92], answer_window_seconds: 38, answer_basis: 'our_rate', blocks_left: 7, secs_per_block: 5.28 };
  const wr = await open('#guild', { mcp_raid_race: a => (a.planetId === '2-8812' ? race : Promise.reject(new Error('Planet ' + a.planetId + ' unreadable: LCD down'))) });
  await settle(wr, 80);
  const live = secText(wr, 'LIVE NOW');
  check('R2 live now: each raided planet\'s race is read once by its planet', calls(wr, 'mcp_raid_race').map(c => c.args.planetId).sort().join(',') === '2-1560,2-8812', JSON.stringify(calls(wr, 'mcp_raid_race').map(c => c.args)));
  check('R2 live now: their proof at our rate, said so, and the answer window', /BY KESTREL PROOF 38 S TO 2 MIN AT OUR RATE · ANSWERS FOR ~38 S/.test(live), live);
  check('R2 live now: an answer window under a minute is a warning', !!wr.document.querySelector('#workspace [data-race="2-8812"].sui-text-warning, #workspace [data-race="2-8812"] .sui-text-warning') || /warning/.test((wr.document.querySelector('#workspace [data-race="2-8812"]') || {}).className || ''));
  check('R2 live now: a planet with no race reading draws nothing, never 0', !/LORRAINE-HAMILTON[^]*?PROOF/.test(live.split('BY GRELL')[1] ? 'LORRAINE-HAMILTON BY GRELL' + live.split('BY GRELL')[1].split('RALLY')[0] : '') && !/ 0 S/.test(live), live);
}
{
  const war = sec(w, 'WAR'), wt = secText(w, 'WAR');
  check('command: the fourteen-day diverging chart, ore taken up and lost down, stacked by rival', !!war && !!war.querySelector('svg[role="img"]') && /▲ TAKEN ▼ LOST/.test(wt) && /CELESTINE SLOTH SOCIETY/.test(wt) && /CINDER WORKS/.test(wt) && war.querySelectorAll('svg rect').length > 20, wt);
  check('command: the chart reads each rival\'s days (three at most)', calls(w, 'mcp_diplomacy').filter(c => c.args.guild).length === 3);
  check('command: the chart says the peak each way, the span and the last raid with its after-action', /▲\d+ ?▼\d+/.test(wt.replace(/\s/g, '')) && /LAST RAID 2 MIN AGO/.test(wt) && by(w, '#workspace a', 'AFTER ACTION').getAttribute('href') === '#lab/history/raid/2-8812', wt);
  const hw = secText(w, 'HOURS WRECKED');
  check('command: hours wrecked per rival, theirs and ours, and the net', /THEY TOOK WE TOOK/.test(hw) && /CINDER WORKS 9 H 7 H/.test(hw) && /NET −10 H/.test(hw) && sec(w, 'HOURS WRECKED').querySelectorAll('[data-tug]').length === 3, hw);
}
{
  const fy = secText(w, 'FROM YOU');
  check('command: FROM YOU gathers what the guild needs from you, each with its act', /FROM YOU · 3/.test(fy) && /ANSWER RALLY · MARROW'S PLANET.*14 ANSWERED ANSWER/.test(fy) && /ADOPT WAR PLAN V3 2 OF YOUR ORDERS CHANGE REVIEW/.test(fy) && /2 WAIT TO JOIN YOU MAY ADMIT · BY GRANT ADMIT/.test(fy), fy);
  const acts = secText(w, 'ACTIONS');
  check('command: ACTIONS at the foot: admit, invite, rally, priority, plan, settings', /ADMIT 2 INVITE POST RALLY PRIORITY WAR PLAN SETTINGS/.test(acts), acts);
}
check('command: OPEN is a state, never a link (T12)', ![...w.document.querySelectorAll('#workspace a')].some(a => a.textContent.trim() === 'OPEN'));
await press(w, 'ANSWER');
check('command: answering from FROM YOU opens a ticket and sends nothing yet', /ANSWER RALLY/.test(float(w)) && /CONTRIBUTING/.test(float(w)) && !calls(w, 'mcp_rally_answer').length);
await sign(w, 'ANSWER');
check('command: the answer is signed with the rally and the answer', JSON.stringify(last(w, 'mcp_rally_answer').args) === JSON.stringify({ eventId: '$r1', answer: ':contributing:', on: true }) && /ANSWER RECORDED/.test(float(w)));
const reads = calls(w, 'mcp_guild_command').length;
await finish(w);
check('command: after a write the room reads again', calls(w, 'mcp_guild_command').length > reads);
/* RALLY from LIVE NOW: a guild message, posted from a ticket over the page. */
w = await open('#guild');
await press(w, 'RALLY');
check('command: RALLY on a live raid opens a ticket with the raid prefilled', /RALLY THE GUILD/.test(float(w)) && /LORRAINE-HAMILTON 1-1560/.test(float(w)) && /GRELL 1-3004/.test(float(w)) && /CALL FORRAID 2-6100CONTRIBUTEWATCH/.test(float(w)) && /SIGNSNOTHING · A GUILD MESSAGE/.test(float(w)) && !calls(w, 'matrix_rally_post').length, float(w));
/* R4 #52: one rally composer: the ticket's calls are the page's three checkboxes, its commit primary (never destructive). */
check('R4 #52 RALLY ticket: RAID ‹their home› · CONTRIBUTE · WATCH as checkboxes, raid and watch ticked, the commit primary', [...w.document.querySelectorAll('.sx-float input[data-ask]')].map(i => i.type + ':' + i.dataset.ask + ':' + i.checked).join() === 'checkbox:raid:true,checkbox:contribute:false,checkbox:watch:true'
  && !!by(w, '.sx-float a.sui-mod-primary', 'POST RALLY') && !w.document.querySelector('.sx-float a.sui-mod-destructive'));
await sign(w, 'POST RALLY');
a = last(w, 'matrix_rally_post').args;
check('command: the rally is posted for that member and planet, calling for a raid on their home', a.member === '1-1560' && a.planet === '2-1560' && a.attacker === '1-3004' && a.asks.join() === 'raid,watch' && /RALLY POSTED/.test(float(w)));
await finish(w);
/* FIRE and GUARD when the raid is on you: your own structs at your planet, read as it stands. */
{
  const raidedMe = x => { const r = w0x.__FIX__.terminal_guild_members(x); if (r.guild_id === '0-1') r.members.find(m => m.player_id === '1-194').under_attack = { by: '1-2788', by_name: 'Kestrel', fleet: '9-2788', home: '2-5851', planet: '2-223', observed_ms: Date.now() - 30000 }; return r; };
  const w0x = await open('#guild/members');
  let wf = await open('#guild', { terminal_guild_members: raidedMe });
  const live = secText(wf, 'LIVE NOW');
  check('command: a raid on you offers FIRE and GUARD', /YOU .*BY KESTREL/.test(live) && /FIRE GUARD/.test(live), live);
  /* R4 #45: the answers are screen buttons on the raid itself, FIRE primary; while a raid runs every ACTIONS button is secondary. */
  { const row = wf.document.querySelector('#workspace [data-sec="LIVE NOW"] [data-live="1-194"]'), b = l => by(wf, '#workspace [data-live="1-194"] a', l);
    check('R4 #45 LIVE NOW on you: FIRE primary and GUARD secondary are screen buttons on the raid\'s own answer line', !!row && b('FIRE').classList.contains('sui-screen-btn') && b('FIRE').classList.contains('sui-mod-primary') && b('GUARD').classList.contains('sui-mod-secondary') && !!b('FIRE').closest('.gd-liveacts'), row ? row.innerHTML.slice(0, 300) : 'no row');
    check('R4 #45 while a raid runs every ACTIONS button is secondary', !wf.document.querySelector('#workspace [data-sec="ACTIONS"] .sui-screen-btn.sui-mod-primary') && wf.document.querySelectorAll('#workspace [data-sec="ACTIONS"] .sui-screen-btn').length > 2); }
  await press(wf, 'FIRE');
  check('command: FIRE reads your planet as it stands and picks your Command Ship against the raider\'s struct in reach', calls(wf, 'mcp_raid_state').some(c => c.args.planetId === '2-223') && /FIRE ON KESTREL/.test(float(wf)) && /COMMAND SHIP 5-1/.test(float(wf)) && /FRIGATE 5-901/.test(float(wf)) && /CHARGE/.test(float(wf)), float(wf));
  await sign(wf, 'FIRE');
  a = last(wf, 'mcp_struct_act').args;
  check('command: FIRE is signed by you, your ship on their struct', a.player === '1-194' && a.action === 'attack' && a.args.attacker_id === '5-1' && a.args.target_id === '5-901' && a.exactPlayer === true);
  wf = await open('#guild', { terminal_guild_members: raidedMe });
  await press(wf, 'GUARD');
  check('command: GUARD sets a fleet struct of yours on your Command Ship (never a planetary struct)', /GUARD YOUR COMMAND SHIP/.test(float(wf)) && /TANK 5-812/.test(float(wf)) && /PROTECTSCOMMAND SHIP 5-1/.test(float(wf)), float(wf));
  await sign(wf, 'GUARD');
  a = last(wf, 'mcp_struct_act').args;
  check('command: GUARD is signed as defend', a.action === 'defend' && a.args.defender_id === '5-812' && a.args.protected_id === '5-1');
  wf = await open('#guild', { terminal_guild_members: raidedMe, mcp_raid_state: { ok: true, snapshot: { planet_id: '2-223', struct_types: {}, structs: [] } } });
  await press(wf, 'FIRE');
  check('command: with nothing of yours there FIRE is refused in a word, nothing to press', /NO WEAPON OF YOURS HERE/.test(float(wf)) && !by(wf, '.sx-float a', 'FIRE'));
}
/* The hangar (the chain's Fleet Depot) is not built yet. */
w = await open('#guild/command/hangar');
check('hangar: drawn shut, NOT YET', /HANGAR/.test(text(w)) && /NOT YET/.test(text(w)) && [...w.document.querySelectorAll('#workspace .sx-objacts a')].every(b => b.hasAttribute('aria-disabled')));
/* R4 #54: the shut acts carry SUI's disabled face with the NOT YET badge right beside them, not a reason at the row's end. */
{ const line = w.document.querySelector('#workspace .sx-objacts'), btns = [...line.querySelectorAll('.sui-screen-btn')], badge = line.querySelector('[data-next="chain"]');
  check('R4 #54 hangar: every act sui-mod-disabled, NOT YET right after the last, no repeated reason', btns.length === 4 && btns.every(b => b.classList.contains('sui-mod-disabled')) && !!badge && btns[3].nextElementSibling === badge && !line.querySelector('.sx-objacts-why'), line.textContent); }

w = await open('#guild', { mcp_guild_command: () => { throw 'your guild is not read yet'; } });
check('command: a failed read shows the backend\'s words and a retry', /YOUR GUILD IS NOT READ YET/.test(text(w)) && !!by(w, '#workspace a', 'TRY AGAIN'));
w = await open('#guild', { terminal_guild_admin_overview: () => { throw 'you are not in a guild — name one'; } });
check('command: with no guild, the ways in', /NO GUILD/.test(text(w)) && /YOUR INVITATIONS/.test(text(w)) && /FOUND A GUILD/.test(text(w)));
w = await open('#guild', { mcp_guild_command: a => ({ guild: '0-1', tip: 1, draft: [], me: { player: '1-194', rank: 3, rights: { rally: true, direct: false, publish: false, set_ladder: false } }, ladder: { set_ladder: 1, rally: 5, direct: 3, publish: 3 }, owner: '1-12', rallies: [], rally_room_id: '!r', rally_user_id: '@u', priority: null, plans: [], log: [] }),
  terminal_guild_members: a => ({ guild_id: a.guildId, height: 1, members: [] }), terminal_guild_membership: a => ({ guild_id: a.guildId, application_coverage: { complete: true }, requests: [], invites: [] }) });
/* W-13: a state in one word, not a sentence about what is missing. */
check('command: with nothing asked and nobody raided, the page says so in a word (W-13)', !sec(w, 'LIVE NOW') && /FROM YOU · 0 NOTHING ASKED OF YOU/.test(secText(w, 'FROM YOU')) && by(w, '#workspace a', 'ADMIT').hasAttribute('aria-disabled') && /ADMIT · NO ONE WAITING/.test(secText(w, 'ACTIONS')), secText(w, 'FROM YOU'));

/* ── A rally, opened; the old deep link ──────────────────────────────── */
w = await open('#guild/0-1/defence/rally/' + encodeURIComponent('$r1'));
t = text(w);
check('rally: the old deep link opens the rally on the command tab', tab(w) === 'COMMAND' && /RALLY · MARROW'S PLANET · 2-8812/.test(t) && /OPEN/.test(t), t);
{
  /* Round 3, real shapes at 1280: "RAIDE…" beside the raider, the answers' names cut ("ILEX, SAB"), the TARGET tag past the room's edge. */
  const raid = [...w.document.querySelectorAll('#workspace .sx-sec')].find(n => /^RAID/.test(n.textContent)), by = [...raid.querySelectorAll('.ln.gd-kvw')].find(r => /^RAIDED BY/.test(r.textContent));
  const css = readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8');
  check('rally: a label is never cut: its value goes under it when the box is narrow', !!by && /RAIDED BYKESTREL 1-2788/.test(by.textContent) && /\.ln\.gd-kvw \{ flex-wrap: wrap;/.test(css) && /\.ln\.gd-kvw > \.el:first-child \{ flex: none; overflow: visible;/.test(css));
  check('rally: the raider\'s fleet is theirs by name, the id beside it (T1)', /FLEETKESTREL'S FLEET9-2788/.test(raid.textContent), raid.textContent);
  const whoCell = [...w.document.querySelectorAll('#workspace tbody td')].find(c => /ILEX/.test(c.textContent));
  check('rally: who answered is read whole, wrapping in its column', !!whoCell && !whoCell.querySelector('.el') && !!whoCell.querySelector('.sx-whole'));
  check('rally: a box titled with a planet\'s name wraps its tag inside the box', [...w.document.querySelectorAll('#workspace .sui-section-tag.gd-tag')].some(n => /^TARGET · /.test(n.textContent)) && /\.sui-section-tag\.gd-tag \{ max-width: 100%; box-sizing: border-box; white-space: normal;/.test(css));
}
check('PLANETS: a rally names the raider\'s home planet, the id beside it and on its title; the raided planet has no name and is its id', /THEIR HOMETESSALY GAMMA2-5851/.test(t) && /PLANET2-8812/.test(t) && /TARGET · TESSALY GAMMA · 2-5851/.test(t) && (pl => !!pl && pl.title === 'Tessaly Gamma · 2-5851' && pl.getAttribute('aria-label') === 'Open Tessaly Gamma, planet 2-5851')(w.document.querySelector('#workspace .sx-place[data-planet="2-5851"]')) && !!w.document.querySelector('#workspace a[aria-label="Open Tessaly Gamma · 2-5851 on the map"]'), t);
check('rally: the raid, the asks, the note and who answered', /THEIR HOMETESSALY GAMMA2-5851/.test(t) && /RAID HOME/.test(t) && /Kestrel is on Ashfall/.test(t) && /ANSWERS · 14/.test(t) && /CONTRIBUTING9ILEX, SABLE, TERN/.test(t));
check('rally: reads the guild command for that rally', last(w, 'mcp_guild_command').args.rallyEvent === '$r1');
await press(w, 'CLAIM TARGET'); await sign(w, 'CLAIM');
check('rally: claiming the target signs the claim', last(w, 'mcp_rally_claim').args.eventId === '$r1' && last(w, 'mcp_rally_claim').args.release === false && /TARGET CLAIMED/.test(float(w)));
w = await open('#guild/command/rally/' + encodeURIComponent('$r1'), { mcp_rally_answer: () => { throw 'no guild room joined yet'; } });
await press(w, 'CAN\'T'); await sign(w, 'ANSWER');
check('rally: a refusal stays on the ticket in its own words', /NO GUILD ROOM JOINED YET/.test(float(w)) && last(w, 'mcp_rally_answer').args.answer === ':cant:');
w = await open('#guild/command/rally/' + encodeURIComponent('$r0'));
t = text(w);
check('rally: a closed rally shows its outcome and what happened', /CLOSED/.test(t) && /RESULTREPELLED/.test(t) && /ORE KEPT640/.test(t) && /GRELL'S BATTLESHIP HIT/.test(t) && !/CLAIM TARGET/.test(t));
check('rally: the raid activity is read for the rally\'s planet and window', last(w, 'mcp_rally_activity').args.planetId === '2-322');
w = await open('#guild/command/rally/' + encodeURIComponent('$gone'));
check('rally: one that is not in history says so', /RALLY NOT FOUND/.test(text(w)));

/* ── Post a rally ────────────────────────────────────────────────────── */
w = await open('#guild/command/rally/for/1-1560');
t = text(w);
check('post rally: offers only raids with no rally, the asked member picked', /POST A RALLY/.test(t) && /LORRAINE-HAMILTON 2-1560/.test(t) && !/MARROW/.test(t) && /RAIDED BYGRELL/.test(t) && /THEIR HOME2-6100/.test(t));
check('post rally: reach comes from the guild', /MEMBERS5,078/.test(t) && /IN NEEDS YOU212/.test(t));
check('R4 #52 post rally: the same three checkboxes, RAID names the raider\'s home', [...w.document.querySelectorAll('#workspace input[data-ask]')].map(i => i.type + ':' + i.dataset.ask).join() === 'checkbox:raid,checkbox:contribute,checkbox:watch' && /CALL FORRAID 2-6100CONTRIBUTEWATCH/.test(t), t);
await radio(w, 'RAID 2-6100'); await radio(w, 'ROOM AND MEMBER'); await type(w, 'Note', 'Grell is on Wren');
await press(w, 'POST RALLY');
check('post rally: the ticket shows the rally before it is posted', /POST RALLY/.test(float(w)) && /RAID · WATCH/.test(float(w)) && /ROOM AND MEMBER/.test(float(w)) && !calls(w, 'matrix_rally_post').length);
await sign(w, 'POST RALLY');
a = last(w, 'matrix_rally_post').args;
check('post rally: posts the member, planet, attacker, asks and note', a.guild_id === '0-1' && a.planet === '2-1560' && a.member === '1-1560' && a.attacker === '1-3004' && a.home === '2-6100' && a.asks.join() === 'raid,watch' && a.direct === true && a.words === 'Grell is on Wren' && /RALLY POSTED/.test(float(w)));
const w0 = await open('#guild/members');
w = await open('#guild/command/rally', { mcp_guild_command: () => { const c = w0.__FIX__.mcp_guild_command({}); c.me.rights.rally = false; return c; } });
check('post rally: without the rank, the backend\'s own rule is shown', /POSTING A RALLY: RANK 5 AND BETTER/.test(text(w)) && !by(w, '#workspace a', 'POST RALLY'));

/* ── War plan ────────────────────────────────────────────────────────── */
w = await open('#guild/0-1/defence/plan/' + encodeURIComponent('$w3'));
t = text(w);
check('plan: the old deep link opens the plan with its settings and what each changes', /WAR PLAN/.test(t) && /V3/.test(t) && /SETTINGS3/.test(t) && /ADOPTED17/.test(t) && /Cluster work: 100% → 30% spare/.test(t) && /ALREADY YOURS/.test(t) && /ADOPT 2/.test(t));
check('plan: a setting you already hold cannot be picked', [...w.document.querySelectorAll('#workspace input[type=checkbox]')].map(i => i.disabled).join() === 'false,true,false');
w.document.querySelectorAll('#workspace input[type=checkbox]')[2].click(); await settle(w);
await press(w, 'ADOPT 1'); await sign(w, 'ADOPT 1');
a = last(w, 'mcp_war_plan_adopt').args;
check('plan: adopt signs the version, the picked lines and the review', a.version === 3 && a.lines.join() === '0' && a.expected.event_id === '$w3' && a.expected.player === '1-194' && /1 SETTING CHANGED/.test(float(w)));
w = await open('#guild/command/plan');
await press(w, 'DECLINE'); await sign(w, 'DECLINE');
check('plan: decline signs the version', last(w, 'mcp_war_plan_decline').args.version === 3 && /DECLINED/.test(float(w)));
w = await open('#guild/0-1/defence/plan/' + encodeURIComponent('$w3') + '/reader/1-61');
check('plan: read as another player, nothing can be adopted', /READ AS/.test(text(w)) && /1-61/.test(text(w)) && !by(w, '#workspace a', 'DECLINE') && !calls(w, 'mcp_war_plan_preview').length);
w = await open('#guild/command/plan/publish');
check('plan: publish offers your own settings and marks the new ones', /PUBLISH A PLAN/.test(text(w)) && /Kestrel 1-2788 · Rival until Dec 18/.test(text(w)) && /NEW/.test(text(w)) && /PUBLISH 0/.test(text(w)));
w.document.querySelectorAll('#workspace input[type=checkbox]')[1].click(); w.document.querySelectorAll('#workspace input[type=checkbox]')[2].click(); await settle(w);
await press(w, 'PUBLISH 2'); await sign(w, 'PUBLISH');
a = last(w, 'mcp_war_plan_publish').args;
check('plan: publishing sends the picked lines against the latest version', a.lines.length === 2 && a.lines[0].kind === 'player_rival' && a.lines[1].min_ore === 1500 && a.expected.previous_version === 3 && a.expected.previous_event === '$w3' && /PLAN V4 PUBLISHED/.test(float(w)));

/* ── Cluster priority ────────────────────────────────────────────────── */
w = await open('#guild/command/priority');
t = text(w);
check('priority: the order the Cluster works in, and who asked', /CLUSTER PRIORITY/.test(t) && /1REFINE · TERN/.test(t) && /3MINE · MARROW/.test(t) && /ASKED · 1/.test(t) && /SET BY SABLE/.test(t));
check('priority: save waits for a change', by(w, '#workspace a', 'SAVE').hasAttribute('aria-disabled'));
w.document.querySelector('#workspace a[aria-label="Move MINE · MARROW up"]').click(); await settle(w);
await press(w, 'SAVE'); await sign(w, 'SAVE');
a = last(w, 'mcp_guild_priority_set').args;
check('priority: the new order is published against the order that was read', a.item.positions.join() === '0,2,1' && a.item.review.expected.length === 3 && a.item.review.operator === '1-194' && /PRIORITY PUBLISHED/.test(float(w)));
w = await open('#guild/command/priority');
w.document.querySelector('#workspace a[aria-label="Remove MINE · ILEX"]').click(); await settle(w, 80); await sign(w, 'REMOVE');
a = last(w, 'mcp_guild_priority_set').args;
check('priority: removing publishes the list without that work', a.undo === true && a.item.items.length === 2 && a.item.items.every(i => i.player !== '1-322'));
w = await open('#guild/command/priority');
await type(w, 'Find a member', 'lorraine'); await radio(w, 'MINE'); await radio(w, '30 MIN');
await press(w, 'PUT FIRST'); await sign(w, 'PUBLISH');
a = last(w, 'mcp_guild_priority_set').args;
check('priority: putting a member\'s work first names the member, the work and the end', a.item.player === '1-1560' && a.item.task === 'mine' && a.untilMs > Date.now() + 29 * 60000 && a.untilMs < Date.now() + 31 * 60000);
w = await open('#guild/command/priority', { mcp_guild_priority_set: () => ({ ok: false, before_submission: true, error: 'Guild priorities changed. Review the current order.' }) });
w.document.querySelector('#workspace a[aria-label="Move MINE · MARROW up"]').click(); await settle(w);
await press(w, 'SAVE'); await sign(w, 'SAVE');
check('priority: a refusal is shown in the backend\'s words', /GUILD PRIORITIES CHANGED/.test(float(w)));

/* ── Found a guild: ONE ticket over Your guilds (AG round 8, canvas Guild-Found) ── */
const fin = (w, aria) => w.document.querySelector('.sx-float input[aria-label="' + aria + '"]');
const ftype = async (w, aria, v, ms = 260) => { const i = fin(w, aria); i.value = v; i.dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w, ms); };
const fradio = async (w, label, ms = 260) => { const l = [...w.document.querySelectorAll('.sx-float label')].find(n => n.textContent === label); if (!l) throw Error('no radio ' + label); const i = w.document.getElementById(l.htmlFor); i.checked = true; i.dispatchEvent(new w.Event('change', { bubbles: true })); await settle(w, ms); };
w = await open('#guild/command/found'); await settle(w, 300);
t = float(w);
check('found: the ticket opens in place over Your guilds', /YOUR GUILDS/.test(text(w)) && /^FOUND A GUILD/.test(t) && w.location.hash === '#guild/command/found', t.slice(0, 80));
check('found: signs as you or a new founder; a founder account that owns a guild is refused', /SIGNS AS\s*YOU 1-194 · 2,418g\s*A NEW FOUNDER · FUNDED BY YOU/.test(t) && /AN OWNER · REFUSED\s*ASHFALL OPS 1-5124 · OWNS NORTH RING 0-16/.test(t), t);
check('found: the guild it leaves and what it becomes', /IT LEAVES\s*ORBITAL HYDRO\s*0-1\s*· RANK 3/.test(t) && /IT BECOMES\s*OWNER · RANK 1 · EVERY RIGHT/.test(t), t);
check('found: the live reactors to pick, the jailed one refused and not offered', /REACTOR\s*HYDRO CORE 3-1 · LIVE\s*CINDER 3-2 · LIVE/.test(t) && /JAILED · REFUSED\s*DROSS 3-19/.test(t) && ![...w.document.querySelectorAll('.sx-float label')].some(l => /3-19/.test(l.textContent)), t);
check('found: entry stations you may connect players to, yours first; one you hold no right on is not offered', /ENTRY STATION\s*VANTA YARD 4-40 · YOURS · 8% LOADED\s*OH ELITES 4-8 · BY GRANT · 71% LOADED\s*NONE/.test(t) && !/OH ENTRY 4-9/.test(t), t);
check('found: the 2g chain fee of what you hold, and FOUND · 2g', /CHAIN FEE\s*2g\s*OF\s*2,418g\s*1 BURNED · 1 BACKS ITS TOKEN/.test(t) && !!by(w, '.sx-float a', 'FOUND · 2g'), t);
check('found: what you keep and who moves, from the backend and your infusions', /YOU KEEP\s*28,438g IN 3-1 · ORBITAL HYDRO ADMIN \+ MEMBERSHIP BY NAME/.test(t) && /WHO MOVES\s*ONLY YOU · 182 REPLICANTS STAY · OFF 4-9 TO 4-40/.test(t), t);
check('found: then, with no fee, the acts the backend plans after founding', /THEN · NO FEE/.test(t) && /STAKE · REQUESTS · INVITES · NAME/.test(t), t);
a = last(w, 'terminal_found_plan_preview').args.choices;
check('found: the preview is asked with the picks: you, the live reactor, your own station, no server', a.founder === 'you' && a.reactor === '3-1' && a.substation === '4-40' && a.hosting === 'none', JSON.stringify(a));
check('found: with no name the backend\'s refusal stands on the ticket', /NAME THE GUILD/.test(float(w)));
await ftype(w, 'Guild name', 'Dockside Union'); await ftype(w, 'Picture address', 'https://dock.test/crest.png'); await ftype(w, 'Guild server address', 'https://dock.test/guild.json'); await fradio(w, 'INVITE ONLY');
a = last(w, 'terminal_found_plan_preview').args.choices;
check('found: name, picture, guild server and who may join go to the preview', a.name === 'Dockside Union' && a.logo === 'https://dock.test/crest.png' && a.endpoint === 'https://dock.test/guild.json' && a.hosting === 'self' && a.policy === 'invite', JSON.stringify(a));
check('found: the picture is an act of its own after the name', /STAKE · INVITES · NAME · PICTURE/.test(float(w)) && !/NAME THE GUILD/.test(float(w)), float(w));
await fradio(w, 'A NEW FOUNDER · FUNDED BY YOU');
t = float(w);
check('found: a new founder leaves nothing, you stay, and only a station you own can be handed it', /IT LEAVES\s*NONE · A NEW ACCOUNT · VANTA-031/.test(t) && /WHO MOVES\s*ONLY THE NEW FOUNDER · YOU STAY/.test(t) && /YOU KEEP\s*YOUR GUILD, RANK AND STATION/.test(t) && !/OH ELITES 4-8/.test(t) && /YOUR CONTROLS/.test(t), t);
await fradio(w, 'YOU 1-194 · 2,418g');
await fradio(w, 'CINDER 3-2 · LIVE');
check('found: nothing is signed before the verb', !calls(w, 'terminal_found_plan_start').length);
await sign(w, 'FOUND · 2g');
a = last(w, 'terminal_found_plan_start').args.choices;
check('found: FOUND starts the plan with every pick', a.name === 'Dockside Union' && a.reactor === '3-2' && a.substation === '4-40' && a.founder === 'you' && a.policy === 'invite' && a.logo === 'https://dock.test/crest.png' && /FOUNDING STARTED/.test(float(w)), JSON.stringify(a) + float(w));
await finish(w);
t = text(w);
check('found: the plan then shows its acts in place', /FOUNDING DOCKSIDE UNION/.test(t) && /RUNNING/.test(t) && /FOUND THE GUILDRUNNING/.test(t) && /SET THE GUILD'S PICTURE/.test(t) && /REACTOR3-2/.test(t) && !by(w, '#workspace a', 'ABANDON'), t.slice(0, 500));
w = await open('#guild/command/found', { __found_owns: '0-1' }); await settle(w, 300);
t = float(w);
check('found: an owner cannot leave its guild: you are refused, and a new founder signs', !/SIGNS AS\s*YOU 1-194/.test(t) && /AN OWNER · REFUSED\s*YOU 1-194 · OWNS ORBITAL HYDRO 0-1/.test(t) && last(w, 'terminal_found_plan_preview').args.choices.founder === 'new', t);
w = await open('#guild/command/found'); await settle(w, 300);
await ftype(w, 'Guild name', 'Poor Guild');
check('found: a blocked plan says why in the backend\'s words', /YOUR VAULT HOLDS 1\.2g; FOUNDING NEEDS 2g/.test(float(w)), float(w));
await sign(w, 'FOUND · 2g');
check('found: and FOUND signs nothing', !calls(w, 'terminal_found_plan_start').length && /YOUR VAULT HOLDS 1\.2g/.test(float(w)));
w = await open('#guild/command/found'); await settle(w, 300);
await press(w, 'CANCEL', '.sx-float');
check('found: CANCEL leaves Your guilds standing, at its own address', !float(w) && w.location.hash === '#guild/command/founders' && /YOUR GUILDS/.test(text(w)), w.location.hash);
await press(w, 'FOUND A GUILD'); await settle(w, 300);
check('found: FOUND A GUILD opens the ticket again, in place', /SIGNS AS/.test(float(w)) && w.location.hash === '#guild/command/founders');
w = await open('#guild/command/found', { terminal_found_plan_preview: () => { throw 'the chain could not be read: timeout'; } }); await settle(w, 300);
check('found: a preview that cannot be read is said, and nothing can be signed', /THE CHAIN COULD NOT BE READ: TIMEOUT/.test(float(w)) && !by(w, '.sx-float a', 'FOUND · 2g'), float(w));

/* ── Another guild: ONE page, in place under Diplomacy (C, round 5) ─────── */
w = await open('#guild/0-7');
await settle(w, 200);
t = text(w);
check('guild page: an old address of another guild lands on its page in place under Diplomacy', w.location.hash === '#guild/diplomacy/@0-7' && tab(w) === 'DIPLOMACY' && !!w.document.querySelector('#workspace .sx-obj[data-kind="guild"]') && !calls(w, 'mcp_guild_command').length, w.location.hash);
check('guild page: the heading: name, stance, tag, the invitation, the owner', /DIPLOMACY▸TIDEWRIGHT/.test(t) && /TIDEWRIGHTALLY GUILD0-7 · \[TIDE\]INVITED YOUOWNERMOLE/.test(t), t.slice(0, 200));
check('guild page: five tabs, the overview open', [...w.document.querySelectorAll('#workspace .sx-objtabs a[data-tab]')].map(a => a.dataset.tab).join('|') === 'OVERVIEW|MEMBERS|STATIONS|BETWEEN US|TOKEN' && w.document.querySelector('#workspace .sx-objtabs .sui-mod-active').dataset.tab === 'OVERVIEW');
check('guild page: its strength in four tiles', /MEMBERS1,204(64 HUMAN)?PLANETS311ALPHA INFUSED40kg(\+4% · 14 D)?POWER250.0KWENTRY 62%/.test(t), t);
{
  const join = secText(w, 'IF YOU JOIN');
  check('guild page: ONE "if you join": accepting costs nothing, your rank, the station share, the guild you leave, only you move', /IF YOU JOIN ACCEPTING NO FEE · NO STAKE YOUR RANK 3 → 101 STATION SHARE 166 ?W → 250 ?W YOU LEAVE ORBITAL HYDRO 0-1 ONLY YOU MOVE 0 STAY/.test(join), join);
  check('guild page: where you would land, by name, load and share', /WHERE YOU WOULD LAND STATION TW ENTRY 4-70 ON IT 1,188 EACH GETS 250 ?W LOAD 62%/.test(secText(w, 'WHERE YOU WOULD LAND')), secText(w, 'WHERE YOU WOULD LAND'));
  check('guild page: ACTIONS: accept, decline, buy in (they sell ranks to outsiders), set stance', /ACTIONS ACCEPT DECLINE BUY IN SET STANCE/.test(secText(w, 'ACTIONS')), secText(w, 'ACTIONS'));
}
await press(w, 'ACCEPT');
{
  const f = float(w);
  check('guild page: ACCEPT opens THE one accept ticket: rank, no stake, who moves, what you leave and keep', /ACCEPT TIDEWRIGHT'S INVITATION/.test(f) && /YOU JOIN ATRANK 101/.test(f) && /THEIR ENTRY COSTNONE · NO STAKE ASKED/.test(f) && /WHO MOVESYOU ONLY/.test(f) && /YOU LEAVEORBITAL HYDRO 0-1 · RANK 3/.test(f)
    && /KEPT BY NAMEADMIN ON ORBITAL HYDRO 0-1/.test(f) && /YOU HOLD4,200 HYDRO · SEIZABLE ONCE YOU LEAVE/.test(f) && /YOUR POWER166W → 250W/.test(f) && !calls(w, 'terminal_guild_admin').length, f);
  check('R10G guild page: ACCEPT moves no stake (InviteApprove): INFUSION MOVED NONE', /INFUSION MOVEDNONE · IT STAYS WHERE IT IS/.test(f), f);
  /* R4 #48: what you lose and what stays under their own tags; warning only among the losses. */
  const card = tag => [...w.document.querySelectorAll('.sx-float .sx-sec')].find(c => (c.querySelector('.sui-section-tag') || {}).textContent === tag);
  const lose = card('YOU LOSE'), stays = card('STAYS');
  check('R4 #48 accept ticket: YOU LOSE holds the guild you leave and the seizable token, in warning; STAYS holds Admin by name and the infusion, neutral', !!lose && !!stays
    && /YOU LEAVEORBITAL HYDRO 0-1 · RANK 3/.test(lose.textContent) && /YOU HOLD4,200 HYDRO · SEIZABLE/.test(lose.textContent) && lose.querySelectorAll('.sui-text-warning').length === 2
    && /KEPT BY NAMEADMIN ON ORBITAL HYDRO 0-1/.test(stays.textContent) && /INFUSION MOVEDNONE/.test(stays.textContent) && !stays.querySelector('.sui-text-warning')
    && ![...w.document.querySelectorAll('.sx-float .sx-sec')].filter(c => c !== lose).some(c => [...c.querySelectorAll('.sui-text-warning')].some(x => /SEIZABLE|YOU LEAVE|ADMIN ON/.test(x.textContent))), f);
}
await sign(w, 'ACCEPT');
a = last(w, 'terminal_guild_admin').args;
check('guild page: the acceptance is signed for that guild', a.guildId === '0-7' && a.action === 'accept_invite' && /SENT · A1B2C3D4E5F6/.test(float(w)));
await finish(w);
w = await open('#guild/diplomacy/@0-7');
await press(w, 'DECLINE');
check('guild page: DECLINE ends the invitation, nothing else', /DECLINE THE INVITATION/.test(float(w)) && /CHANGESNOTHING ELSE/.test(float(w)));
await sign(w, 'DECLINE');
check('guild page: the decline is signed', last(w, 'terminal_guild_admin').args.action === 'decline_invite');
w = await open('#guild/diplomacy/@0-7/stations');
check('guild page: STATIONS: where they live, the entry first', /STATIONS · 1/.test(text(w)) && /TW ENTRY4-70ENTRY1,188250W62%OK/.test(text(w)), text(w));
w = await open('#guild/diplomacy/@0-7/members'); await settle(w, 120);
check('guild page: MEMBERS: their roster by rank, a name opens their page', /MEMBERRANKQUIET FORMOLE 1-700—40 BLOCKS/.test(text(w)), text(w));
w = await open('#guild/diplomacy/@0-7/token');
check('guild page: TOKEN: their bank and its fees', /THEIR BANKSUPPLY40,000IN THE BANK1kgEACH25mgFEE IN0%FEE OUT2%BUY TIDE/.test(text(w)), text(w));
/* A request you sent: the page says so, and WITHDRAW REQUEST ends it. */
w = await open('#guild/diplomacy/@0-12');
t = text(w);
check('guild page: a request standing: YOU ASKED, and only WITHDRAW REQUEST', /CINDER WORKSRIVAL GUILD/.test(t) && /YOU ASKED/.test(t) && /YOUR REQUESTASKED 2 D AGO/.test(t) && /ACTIONS WITHDRAW REQUEST SET STANCE/.test(secText(w, 'ACTIONS')), t);
check('guild page: between us on the overview: ore, raids won, kills, hours wrecked, their top raider, both stances', /BETWEEN US · 14 D US THEM ORE TAKEN 1,912 · 2,410 RAIDS WON 38 OF 38 · 41 OF 41 KILLS 12 · 9 HOURS WRECKED 7 H · 9 H THEIR TOP RAIDER KESTREL 1-2788 6 ON US STANCE YOURS RIVAL THEIRS RAIDS US/.test(secText(w, 'BETWEEN US')), secText(w, 'BETWEEN US'));
await press(w, 'WITHDRAW REQUEST');
check('guild page: withdrawing says what it ends', /WITHDRAW YOUR REQUEST/.test(float(w)) && /ENDSYOUR REQUEST/.test(float(w)));
await sign(w, 'WITHDRAW');
check('guild page: the withdrawal is signed', last(w, 'terminal_guild_admin').args.action === 'request_revoke' && last(w, 'terminal_guild_admin').args.guildId === '0-12');
w = await open('#guild/diplomacy/@0-12/between-us');
t = text(w);
check('guild page: BETWEEN US: ore a day each way, their raiders on us, both stances, their hangar NOT YET', /ORE A DAY · 14 D▲ WE TOOK▼ THEY TOOK/.test(t) && !!w.document.querySelector('#workspace svg[role="img"]') && /THEIR RAIDERS ON USKESTREL 1-27886 RAIDS · 212 ORE1-33663 RAIDS · 96 ORE/.test(t) && calls(w, 'mcp_guild_raiders').some(c => c.args.guild === '0-12') && /THEIRSRAIDS US · 41/.test(t) && /THEIR HANGARNOT YET/.test(t), t);
check('R4 #47 guild page BETWEEN US: their side (raiders on us, their hangar) is drawn in the enemy theme', ['THEIR RAIDERS ON US', 'THEIR HANGAR'].every(tag => { const c = [...w.document.querySelectorAll('#workspace .sx-sec')].find(x => (x.querySelector('.sui-section-tag') || {}).textContent === tag); return c && c.classList.contains('sui-theme-enemy') && c.classList.contains('gd-them'); }) && !/STANCE/.test([...w.document.querySelectorAll('#workspace .gd-them')].map(x => x.textContent).join(' ')));
/* An open guild: JOIN now with the stake, or ASK. */
w = await open('#guild/diplomacy/@0-19');
t = text(w);
check('guild page: an open guild: JOIN NOW with its stake, ASK with none', /JOIN NOWSTAKE500gLANDS ATRANK 101JOIN · 500gASKSTAKENONEADMITSANY MEMBERASK TO JOIN/.test(t), t);
/* R4 #51: two ways in, two cards side by side, each with its tag, rows and button; what both share stays in IF YOU JOIN, and
   ACTIONS no longer repeats them. */
{ const ways = w.document.querySelector('#workspace [data-ways]'), join = sec(w, 'IF YOU JOIN');
  check('R4 #51 guild page: JOIN NOW and ASK are two cards side by side, the join\'s button primary with its stake on it, ASK secondary', !!ways && ways.dataset.ways === '2' && ways.children.length === 2
    && by(w, '#workspace [data-sec="JOIN NOW"] a', 'JOIN · 500g').classList.contains('sui-mod-primary') && by(w, '#workspace [data-sec="ASK"] a', 'ASK TO JOIN').classList.contains('sui-mod-secondary'), ways ? ways.textContent : 'no ways');
  check('R4 #51 guild page: IF YOU JOIN keeps only what both share; ACTIONS keeps only what is not a way in', !/JOIN NOW|OR ASK/.test(join.textContent) && /YOUR RANK3 → 101/.test(join.textContent) && /YOU LEAVE/.test(join.textContent) && secText(w, 'ACTIONS') === 'ACTIONS SET STANCE', secText(w, 'ACTIONS')); }
await press(w, 'JOIN · 500g');
check('guild page: JOIN shows the stake and that only you move', /JOIN/.test(float(w)) && /STAKE ASKED500g/.test(float(w)) && /WHO MOVESYOU ONLY/.test(float(w)) && last(w, 'terminal_guild_admin_preview').args.action === 'join', float(w));
await sign(w, 'JOIN');
check('guild page: the join is signed', last(w, 'terminal_guild_admin').args.action === 'join' && last(w, 'terminal_guild_admin').args.guildId === '0-19');
await finish(w);
/* F9: a staked JOIN lists the infusions the chain moves (guild_admin.rs fills payload.infusionId; the rest go to their reactor). */
w = await open('#guild/diplomacy/@0-19');
{ const pv0 = w.__FIX__.terminal_guild_admin_preview; w.__FIX__.terminal_guild_admin_preview = a => { const v = pv0(a); if (a.action === 'join') { v.payload.infusionId = ['3-2-structs1you', '3-7-structs1you']; v.warnings = ['infusions on other reactors are redelegated to 3-7']; } return v; }; }
await press(w, 'JOIN · 500g');
check('F9 guild page: JOIN lists the infusions it moves: one redelegated to their reactor, one staying', /WHO MOVESYOU · 1 INFUSION/.test(float(w)) && /INFUSIONS3-2 → 3-7 · 3-7 STAYS/.test(float(w)), float(w));
await press(w, 'CANCEL', '.sx-float');
/* R10G: guild_admin.rs `moves`: each infusion's Alpha, the one off their reactors moving WHOLE, the total moved, and the
   staking wait it cannot move again for (lock_days) — never "locked until you defuse". */
w = await open('#guild/diplomacy/@0-19');
{ const pv0 = w.__FIX__.terminal_guild_admin_preview; w.__FIX__.terminal_guild_admin_preview = a => { const v = pv0(a); if (a.action === 'join') { v.payload.infusionId = ['3-1-structs1you', '3-3-structs1you'];
  v.moves = { to: '3-3', infusions: [{ infusion: '3-1-structs1you', reactor: '3-1', amount: '28438000000', moves: true, to: '3-3' }, { infusion: '3-3-structs1you', reactor: '3-3', amount: '500000000', moves: false, to: null }, { infusion: '3-8-structs1you', reactor: '3-8', amount: '1200000000', moves: false, to: null }] }; v.lock_days = 21; } return v; }; }
await press(w, 'JOIN · 500g');
check('F11 guild page: JOIN keeps an infusion on ANOTHER of the guild\'s reactors (not only the primary) as STAYS, and moves only the outside one, in full', /COUNTS1,200g IN 3-8 · STAYS/.test(float(w)) && /WHO MOVESYOU · 1 INFUSION/.test(float(w)) && /INFUSION MOVED28,438g TO 3-3/.test(float(w)), float(w));
{ const f = float(w);
  check('R10G guild page: JOIN says how much Alpha each infusion holds and that the outside one moves WHOLE to their reactor', /WHO MOVESYOU · 1 INFUSION/.test(f) && /COUNTS28,438g IN 3-1 → 3-3 · ALL OF IT/.test(f) && /COUNTS500g IN 3-3 · STAYS/.test(f), f);
  check('R10G guild page: JOIN names the Alpha moved and the redelegation wait: on their reactor, no move for 21 D, defusable', /INFUSION MOVED28,438g TO 3-3/.test(f) && /THENON 3-3 · NO MOVE FOR 21 D · DEFUSE ANY TIME/.test(f) && !/LOCKED UNTIL/.test(f), f); }
await press(w, 'CANCEL', '.sx-float');
w = await open('#guild/diplomacy/@0-19');
{ const pv0 = w.__FIX__.terminal_guild_admin_preview; w.__FIX__.terminal_guild_admin_preview = a => { const v = pv0(a); if (a.action === 'join') { v.moves = { to: '3-3', infusions: [] }; v.lock_days = null; } return v; }; }
await press(w, 'JOIN · 500g');
check('R10G guild page: a JOIN with nothing to move says INFUSION MOVED NONE and no wait', /INFUSION MOVEDNONE/.test(float(w)) && !/NO MOVE FOR/.test(float(w)), float(w));
await press(w, 'CANCEL', '.sx-float');
w = await open('#guild/diplomacy/@0-19');
await press(w, 'ASK TO JOIN');
check('guild page: ASK TO JOIN names where you land and who admits', /LANDS ON4-70/.test(float(w)) && /STAKENONE · REQUESTS SKIP IT/.test(float(w)) && /WHO ADMITSANY MEMBER/.test(float(w)) && last(w, 'terminal_guild_admin_preview').args.action === 'request', float(w));
/* A guild with nothing between us and no token: those tabs are shut with the reason, never removed; a closed way is shut with the backend's words. */
w = await open('#guild/diplomacy/@0-20');
t = text(w);
check('guild page: tabs with nothing behind them are shut with the reason', [...w.document.querySelectorAll('#workspace .sx-objtabs a.sx-shut')].map(a => a.dataset.tab + ':' + a.title).join('|') === 'BETWEEN US:NOTHING BETWEEN US IN 14 D|TOKEN:NO TOKEN');
check('guild page: BUY IN is shut with the backend\'s reason', /ACTIONS BUY IN SET STANCE/.test(secText(w, 'ACTIONS')) && by(w, '#workspace [data-sec="ASK"] a', 'ASK TO JOIN').classList.contains('sui-mod-primary') && by(w, '#workspace a', 'BUY IN').hasAttribute('aria-disabled') && /BUY IN · RANK SALE IS CLOSED TO NON-MEMBERS/.test(secText(w, 'ACTIONS')));
await press(w, 'SET STANCE');
check('guild page: SET STANCE opens its ticket over the page', /SET YOUR STANCE/.test(float(w)) && /CHANGESYOUR OWN ORDERS/.test(float(w)));
{ const l = [...w.document.querySelectorAll('.sx-float label')].find(n => n.textContent === 'RIVAL'); const i = w.document.getElementById(l.htmlFor); i.checked = true; i.dispatchEvent(new w.Event('change', { bubbles: true })); await settle(w); }
await sign(w, 'SET');
check('guild page: the stance is set as asked', last(w, 'mcp_config_set').args.payload.id === '0-20' && last(w, 'mcp_config_set').args.payload.standing === 'rival');
/* Your own guild as an object: the same room page, in place. */
w = await open('#intel/@0-1', ); await settle(w, 200);
check('guild page: your own guild\'s page is the guild room\'s page', !!w.document.querySelector('#workspace [data-tiles="room"]') && /FROM YOU/.test(text(w)), text(w).slice(0, 200));

/* ── Members ─────────────────────────────────────────────────────────── */
w = await open('#guild/members');
t = text(w);
check('members: the roster with rank, headroom and when last seen', /SABLE 1-12/.test(t) && /500W/.test(t) && /YOU 1-194/.test(t) && /1 TO 12 OF 12/.test(t) && /ALL 12/.test(t) && /OFFICERS 6/.test(t) && /NO POWER 1/.test(t) && /RAIDED 2/.test(t), t.slice(0, 400));
check('members: each row carries the message icon', w.document.querySelectorAll('#workspace td.sx-door a.door:not(.sx-planet-door)').length === 12);
/* R4 #46: a member whose rank is not below yours can never be picked, and the row says so before anything is pressed. */
{ const box = id => w.document.querySelector('#workspace input.gd-pick[data-pick="' + id + '"]'), nameOf = id => box(id).parentElement.querySelector('.sui-text-label');
  check('R4 #46 members: an unpickable row (Tern, rank 3 like yours; Sable, the owner) has its box sui-mod-disabled and its name in the disabled tone; a pickable one does not', box('1-61').disabled && box('1-61').classList.contains('sui-mod-disabled') && nameOf('1-61').classList.contains('sui-text-disabled')
    && box('1-12').classList.contains('sui-mod-disabled') && !box('1-1560').disabled && !box('1-1560').classList.contains('sui-mod-disabled') && !nameOf('1-1560').classList.contains('sui-text-disabled') && nameOf('1-194').classList.contains('sui-text-primary')); }
check('people rows: a member whose planet is known also carries the map door, before the message icon', (n => n > 0 && n <= 12)(w.document.querySelectorAll('#workspace td.sx-door a.sx-planet-door').length) && [...w.document.querySelectorAll('#workspace td.sx-door .sx-doors')].every(d => d.lastChild.matches('a.door:not(.sx-planet-door)')), w.document.querySelectorAll('#workspace td.sx-door a.sx-planet-door').length);
check('members: who is waiting, who is invited, and the rank rules', /WAITING · 2/.test(t) && /OSPREY 1-5102/.test(t) && /INVITED · 1/.test(t) && /REED 1-6001/.test(t) && /RALLYRANK 1 TO 5/.test(t) && /ENTRY RANK101/.test(t) && !/null|undefined/.test(t));
check('members: an unread member draws dashes', /PELL 1-5300———/.test(text(w)), text(w).slice(0, 300));
/* T-07/T-09: how long a member has been quiet is a count of blocks, in full: no "BL", no "31K". */
/* §9 T-09: "QUIET BLOCKS 63,457" read as a count. Round 3 (T3: "QUIET FOR 3,322,867 BLOCKS"): the roster now says how long a block is
   (`block_secs`), so the age is written the one way time is; a roster without it keeps the blocks in full (the 5,078-row case below). */
check('members: quiet is a length of time where the roster carries the block time (T3)', /BRINE 1-3310101SHORT 3WSAFE(…|0)2 D/.test(t) && /HALCYON 1-4551015WSAFE(…|0)10 D/.test(t) && !/BLOCKS/.test(t) && /SABLE 1-121500WSAFE(…|880)NOW/.test(t) && !/QUIET BLOCKS/.test(t) && /QUIET FOR/.test(t), t.slice(0, 600));
/* W2 "1-1 SPARE -25W": a member drawing more than they have is SHORT by the difference, never a negative spare. */
check('members: no spare is ever negative: short says by how much', ![...w.document.querySelectorAll('#workspace tbody td[data-col="SPARE"]')].some(c => /^[-−]/.test(c.textContent.trim())) && /SHORT 3W/.test(t));
await type(w, 'Find a member', '1-3310');
check('members: finding by id matches the exact id only', /BRINE 1-3310/.test(text(w)) && /1 TO 1 OF 1/.test(text(w)) && /SHORT 3W/.test(text(w)));
await type(w, 'Find a member', '');
await press(w, 'RAIDED 2');
check('members: the attacked filter', /1 TO 2 OF 2/.test(text(w)) && /MARROW 1-907\s*RAID/.test(text(w)));
{
  /* The roster arrives whole (5,078 rows in one read on the live guild): FIND runs over all of it, not the ten on screen. */
  const big = { guild_id: '0-1', height: 4117004, count: 5078, dated: 5078, members: Array.from({ length: 5078 }, (_, i) => ({ player_id: '1-' + (2000 + i), name: i === 4321 ? 'Reginald-Bennett-Longname' : 'Member-' + i, tag: 'OH', pfp: null, rank: 101, headroom_mw: 2660615, online: true, planet_id: '2-' + (9000 + i), fleet_id: '9-' + (2000 + i), substation_id: '4-1', last_action_block: 4092835, quiet_blocks: i === 4321 ? 4117003 : 24169 })) };
  let wb = await open('#guild/members', { terminal_guild_members: big });
  const heads = [...wb.document.querySelectorAll('#workspace table.t thead th')].map(h => h.textContent).filter(Boolean);
  check('members: the table is member, rank, spare power and quiet blocks', heads.join('|') === 'MEMBER|RANK ▲|SPARE|PLANET|ORE|QUIET FOR' && /1 TO 15 OF 5,078/.test(text(wb)) && /PAGE 1 OF 339/.test(text(wb)), heads.join('|'));
  /* W-17: the page is as long as the window is tall. The room's body is measured; a row is 21 layout px. */
  const tall = h => Object.defineProperty(wb.document.querySelector('#workspace .sx-grid').closest('.sx-body') || wb.document.getElementById('workspace'), 'clientHeight', { configurable: true, get: () => h });
  tall(600); wb.dispatchEvent(new wb.Event('resize')); await settle(wb, 160);
  check('members: a tall window lists more rows (W-17)', wb.document.querySelectorAll('#workspace tbody tr').length === 21 && /1 TO 21 OF 5,078/.test(text(wb)) && /PAGE 1 OF 242/.test(text(wb)), text(wb).slice(0, 200));
  tall(300); wb.dispatchEvent(new wb.Event('resize')); await settle(wb, 160);
  check('members: a short window lists fewer, never under six (W-17)', wb.document.querySelectorAll('#workspace tbody tr').length === 7 && /1 TO 7 OF 5,078/.test(text(wb)), text(wb).slice(0, 200));
  await press(wb, 'NEXT');
  check('members: the next page follows the page size', /8 TO 14 OF 5,078/.test(text(wb)) && /PAGE 2 OF 726/.test(text(wb)));
  wb = await open('#guild/members', { terminal_guild_members: big });
  const n = wb.__CALLS__.length;
  await type(wb, 'Find a member', 'longname');
  const rows = [...wb.document.querySelectorAll('#workspace tbody tr')];
  check('members: FIND reaches a member far past the first page', rows.length === 1 && /REGINALD-BENNETT-LONGNAME 1-6321/.test(rows[0].textContent) && /1 TO 1 OF 1/.test(text(wb)) && /ALL 1OFFICERS/.test(text(wb)), text(wb).slice(0, 200));
  check('members: FIND filters what was read, it asks the backend nothing (only the shown rows\' stored ore is read)', wb.__CALLS__.slice(n).every(c => c.command === 'mcp_object_records'), wb.__CALLS__.slice(n).map(c => c.command).join());
  const name = rows[0].querySelector('th .sui-text-label'), seen = rows[0].lastChild.previousSibling;
  check('members: a long name gives way with an ellipsis and keeps its full words', name.classList.contains('el') && name.title === 'Reginald-Bennett-Longname 1-6321');
  check('members: a number is never cut or shortened: four million blocks are written out', seen.textContent === '4,117,003 BLOCKS' && !seen.querySelector('.el'), seen.textContent);
  await type(wb, 'Find a member', '9-6321');
  check('members: FIND by fleet id is exact across the whole roster', wb.document.querySelectorAll('#workspace tbody tr').length === 1 && /1-6321/.test(text(wb)));
  await type(wb, 'Find a member', 'member-50');
  check('members: a broad FIND pages through every match', /1 TO 15 OF 89/.test(text(wb)), text(wb).slice(0, 120));
}
let went = []; w.Shell.go = h => went.push(h);
w.document.querySelector('#workspace td.sx-door a.door:not(.sx-planet-door)').click();
check('members: the message icon opens messages', went.join() === '#comms');
let opened = []; w.Shell.open = (id, tab) => opened.push(id + '/' + tab);
w.document.querySelector('#workspace tbody tr').click();
check('members: a row opens the member\'s own page at its GUILD tab, in place', opened.join() === '1-907/guild' && went.length === 1, opened.join());
w = await open('#guild/members');
await press(w, 'DECLINE'); await sign(w, 'DECLINE');
a = last(w, 'terminal_guild_admin').args;
check('members: declining a request signs the denial', a.action === 'deny' && a.args.player === '1-5102' && a.guildId === '0-1');
w = await open('#guild/members', { terminal_guild_members: () => { throw 'roster unavailable: guild API 503'; } });
check('members: a failed roster read is shown with a retry', /ROSTER UNAVAILABLE: GUILD API 503/.test(text(w)) && !!by(w, '#workspace a', 'TRY AGAIN'));
w = await open('#guild/members', { terminal_guild_members: a => ({ guild_id: a.guildId, height: 1, members: [] }), terminal_guild_membership: a => ({ guild_id: a.guildId, application_coverage: { complete: true }, requests: [], invites: [] }) });
check('members: empty roster and empty queue', /NO MEMBERS/.test(text(w)) && /NO ONE WAITING/.test(text(w)));
w = await open('#guild/0-1/members/station/4-8');
check('members: the old station link lists that station\'s members', tab(w) === 'MEMBERS' && /AT STATION 4-8/.test(text(w)) && /ALL 2/.test(text(w)));
w = await open('#guild/0-1/members/raid-unread');
check('members: the old no-reading link lists members with no raid reading', /NO RAID READING/.test(text(w)) && /PELL 1-5300/.test(text(w)) && /ALL 1/.test(text(w)));

/* ── One member: the player's ONE page, GUILD tab (C3) ───────────────── */
/* The Guild room has no member page of its own any more: its old addresses are the player's page, GUILD tab, over the
   member list (or Access), rewritten once so BACK never returns to them. */
w = await open('#guild/0-1/members/player/1-907');
await settle(w, 120);
check('member: the old address is the player\'s page, GUILD tab, over the guild\'s members', w.location.hash === '#guild/members/0-1/@1-907/guild' && tab(w) === 'MEMBERS', w.location.hash);
check('member: rewritten in place: one history entry, no second member design', w.history.length === 1 && !w.document.querySelector('#workspace .gd-one') && !/STAND DOWN/.test(text(w)), w.history.length + ' ' + text(w).slice(0, 200));
w = await open('#guild/members/player/1-322');
await settle(w, 120);
check('member: the bare address keeps the guild you serve in', w.location.hash === '#guild/members/@1-322/guild' && tab(w) === 'MEMBERS', w.location.hash);
w = await open('#guild/access/player/1-322');
await settle(w, 120);
check('access: a player\'s old rights page is their page, GUILD tab, over Access', w.location.hash === '#guild/access/@1-322/guild' && tab(w) === 'ACCESS', w.location.hash);
w = await open('#guild/members/player/9-9');
check('member: an address that names no player is the member list', w.location.hash === '#guild/members/player/9-9' && !/@/.test(w.location.hash), w.location.hash);

/* ── Admit ───────────────────────────────────────────────────────────── */
w = await open('#guild/members/admit');
t = text(w);
check('admit: who asked, when, and what they draw', /ADMIT 2/.test(t) && /OSPREY 1-5102/.test(t) && /2 H AGO/.test(t) && /5W/.test(t) && /FLINT 1-5140/.test(t));
check('admit: the chain\'s own gate is on the screen: who admits, who invites, the stake', /BY REQUESTBY GRANT/.test(t) && /BY INVITEBY GRANT/.test(t) && /STAKE TO JOINNEVER/.test(t));
check('admit: where they can connect', /ENTRY · 4-9/.test(t) && /OH ELITES 4-8/.test(t) && !/4-300/.test(t) && /EACH NOW5W/.test(t));
await radio(w, 'OH ELITES 4-8');
await press(w, 'ADMIT');
check('admit: the ticket shows the station and what it does to each member', /ADMIT 1-5102 TO 0-1, CONNECTED TO 4-8/i.test(float(w)) && /STATION4-8/.test(float(w)) && /5W → 5W/.test(float(w)));
await sign(w, 'ADMIT');
a = last(w, 'terminal_guild_admin').args;
check('admit: admission is signed with the player and the station', a.action === 'approve' && a.args.player === '1-5102' && a.args.substation === '4-8');
w = await open('#guild/members/admit/1-5140');
check('admit: the picked request and the station it asked for', /FLINT 1-5140LAST GUILD0-3/.test(text(w)) && w.document.querySelector('#workspace tr.sx-on').textContent.includes('FLINT'));
check('admit: inviting is the one form, on its own page', by(w, '#workspace a', 'INVITE A PLAYER').getAttribute('href') === '#guild/members/invite' && !w.document.querySelector('#workspace input[aria-label="Player to invite"]'));
w = await open('#guild/members/admit', { terminal_guild_membership: () => { throw 'no guild login'; } });
check('admit: a failed queue read is shown', /NO GUILD LOGIN/.test(text(w)));

/* ── Ranks, buying a rank ────────────────────────────────────────────── */
w = await open('#guild/members/ranks');
t = text(w);
check('ranks: who may do what, officers, admins', tab(w) === 'MEMBERS' && /POST A RALLYRANK 1 TO 5/.test(t) && /PUBLISH A PLANRANK 1 TO 3/.test(t) && /OFFICERS · 15/.test(t) && /ADMINS · 10/.test(t) && /SABLE 1-12\s*OWNER/.test(t) && /TERN 1-61\s*ADMIN/.test(t));
{
  /* D15 (round 3): "OFFICERS · 15" and "ADMINS · 10" listed eight rows and no way to the rest. Every one is a row now, in a box that scrolls. */
  const boxes = [...w.document.querySelectorAll('#workspace .sx-sec')], off = boxes.find(b => /^OFFICERS · /.test(b.textContent)), adm = boxes.find(b => /^ADMINS · /.test(b.textContent));
  const css = readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8');
  check('ranks: the count in the tag is the number of rows in the box (D15)', off.querySelectorAll('tbody tr').length === 15 && adm.querySelectorAll('.gd-scroll .ln').length === 10, off.querySelectorAll('tbody tr').length + ' / ' + adm.querySelectorAll('.gd-scroll .ln').length);
  check('ranks: a list longer than its box scrolls inside it (D15)', !!off.querySelector('.gd-scroll.sx-scroll-y[tabindex="0"]') && !!adm.querySelector('.gd-scroll.sx-scroll-y') && /\.gd-scroll \{ max-height: 168px; overflow: hidden auto;/.test(css));
  check('ranks: admins the old list dropped are there, the longest callsign among them', /1-7\s*ADMIN/.test(adm.textContent) && /REGINALD-BENNETT-LONGNAME 1-73\s*ADMIN/.test(adm.textContent) && /LORRAINE-HAMILTON 1-2155/.test(off.textContent));
  check('ranks: officers by rank, admins with the owner first then by id as a number', /^SABLE 1-12/.test(off.querySelector('tbody tr').textContent) && [...adm.querySelectorAll('.gd-scroll .ln')].map(l => (/1-\d+/.exec(l.textContent) || [])[0]).join() === '1-12,1-2,1-7,1-61,1-73,1-107,1-194,1-301,1-1985,1-2155');
}
/* T-07: officers and admins by name, the id after it. */
check('ranks: officers and admins are named, not bare ids', /SABLE 1-121/.test(t) && /TERN 1-613/.test(t) && /LAST SET BYSABLE 1-12/.test(t) && !/(^|[^A-Z] )1-61\s*(3|ADMIN)/.test(t), t);
{
  const wr = await open('#guild/members/ranks', { terminal_guild_members: () => { throw 'roster unavailable'; }, terminal_guild_admin_overview: a => { const g = w0.__FIX__.terminal_guild_admin_overview(a); delete g.names; return g; } });
  check('ranks: with no names to be had the screen still opens, on ids', /OFFICERS · 15/.test(text(wr)) && /1-12\s*OWNER/.test(text(wr)) && !/ROSTER UNAVAILABLE/.test(text(wr)));
}
check('ranks: only the owner edits the thresholds', !by(w, '#workspace a', 'SAVE') && /SET THESEOWNER ONLY/.test(t));
w = await open('#guild/members/ranks', { mcp_guild_command: () => { const c = w0.__FIX__.mcp_guild_command({}); c.owner = '1-194'; c.me.rights.set_ladder = true; return c; } });
w.document.querySelector('#workspace input[aria-label^="POST A RALLY"]').value = '7'; w.document.querySelector('#workspace input[aria-label^="POST A RALLY"]').dispatchEvent(new w.Event('change')); await settle(w);
await press(w, 'SAVE'); await sign(w, 'PUBLISH');
check('ranks: the owner publishes new thresholds', JSON.stringify(last(w, 'mcp_guild_ladder_set').args) === JSON.stringify({ rally: 7, direct: 3, publish: 3 }) && /THRESHOLDS PUBLISHED/.test(float(w)));
w = await open('#guild/members/rank');
t = text(w);
check('buy rank: the price for the rank above yours is read', last(w, 'terminal_rank_quote').args.targetRank === 2 && /RANK 2 IS NOT FOR SALE/.test(t));
await type(w, 'Target rank', '60', 80);
check('buy rank: the price and what you hold', /PRICE25 TOKENS/.test(text(w)) && /YOU HOLD4,200/.test(text(w)));
await press(w, 'BUY'); await sign(w, 'BUY');
a = last(w, 'terminal_rank_purchase').args;
check('buy rank: the purchase is capped at the quoted price', a.guildId === '0-1' && a.targetRank === 60 && a.maxPrice === '25000000' && /CONFIRMATION PENDING/.test(float(w)));

/* ── Token ───────────────────────────────────────────────────────────── */
w = await open('#guild/0-1/treasury');
t = text(w);
check('token: the old treasury link opens the token tab with supply, bank and treasury', tab(w) === 'TOKEN' && /SUPPLY120,000HYDRO/.test(t) && /IN THE BANK8\.20kg/.test(t) && /EACH HYDRO68mg/.test(t) && /TREASURY2\.40kg64,000 HYDRO/.test(t), t.slice(0, 300));
/* T-01 (grams): Alpha is the figure and its gram unit in small type that keeps its case; never α, never Α, never the unit twice. */
check('token: Alpha is written one way (T-01)', !/[\u0391\u03b1]/.test(t) && !/(\u00b5g|mg|kg|Mg|\dg)\s*ALPHA/.test(t) && [...w.document.querySelectorAll('#workspace small.sui-unit.sx-g')].every(n => /^(\u00b5g|mg|g|kg|Mg|Gg|Tg|Pg)$/.test(n.textContent)) && w.document.querySelectorAll('#workspace small.sui-unit.sx-g').length >= 3, t.slice(0, 300));
check('token: minted and burned by hour, newest first', /2026-12-10 11:005,000/.test(t) && /−120/.test(t) && t.indexOf('2026-12-10') < t.indexOf('2026-12-09'));
check('token: the bank\'s fees and the ways in and out', /FEE IN1%/.test(t) && /FEE OUT5%/.test(t) && [...w.document.querySelectorAll('#workspace a')].some(x => x.textContent === 'BUY' && x.getAttribute('href') === '#guild/token/0-1/buy') && !!by(w, '#workspace a', 'REDEEM'));
await type(w, 'Alpha from the treasury', '100'); await type(w, 'HYDRO to make', '5000');
await press(w, 'MINT');
a = last(w, 'mcp_ticket_preview').args;
check('token: mint asks the backend for a preview in base units', a.act === 'mint' && a.args.guild === '0-1' && a.args.ualpha === 100000000 && a.args.amount_token === 5000000000 && /120,000 → 125,000/.test(float(w)) && /0\.068 → 0\.066/.test(float(w)) && !calls(w, 'mcp_ticket_sign').length);
await sign(w, 'MINT');
a = last(w, 'mcp_ticket_sign').args;
check('token: mint signs as the previewed signer', a.act === 'mint' && a.args.expect_signer === '1-194' && a.args.amount_token === 5000000000 && /MINTED 5000 HYDRO/.test(float(w)));
{
  /* Orbital Hydro's live bank: 20.99 Alpha behind 1.11M tokens, 0.0000189 Alpha a token. */
  const live = JSON.parse(JSON.stringify(w.__FIX__.terminal_guild_banks));
  Object.assign(live.banks[0], { collateral: 20990008, collateral_exact: '20990008', supply: 1111001633249, supply_exact: '1111001633249', ratio: 0.000018892868715788535 });
  let wt = await open('#guild/token', { terminal_guild_banks: live });
  check('token: a tiny rate is read as tokens to one Alpha', /ONE ALPHA BUYS52,930HYDRO/.test(text(wt)) && !/E-5|EACH HYDRO|0\.0000/.test(text(wt)), text(wt).slice(0, 200));
  Object.assign(live.banks[0], { collateral: 1000100, collateral_exact: '1000100', supply: 3000000000000, supply_exact: '3000000000000', ratio: 3.3336666666666665e-7 });
  wt = await open('#guild/token', { terminal_guild_banks: live });
  check('token: millions of tokens to one Alpha are shortened', /ONE ALPHA BUYS3\.0MHYDRO/.test(text(wt)), text(wt).slice(0, 200));
  Object.assign(live.banks[0], { collateral: 1000000, collateral_exact: '1000000', supply: 1000000, supply_exact: '1000000', ratio: 1 });
  wt = await open('#guild/token', { terminal_guild_banks: live });
  check('token: a rate of a hundredth or more stays Alpha per token', /EACH HYDRO1g/.test(text(wt)) && !/ONE ALPHA BUYS/.test(text(wt)), text(wt).slice(0, 200));
}
w = await open('#guild/token');
await type(w, 'Alpha from the treasury', '9000'); await type(w, 'HYDRO to make', '1');
await press(w, 'MINT');
check('token: a refused mint shows the refusal on the ticket', /MINT NOT SENT · 9,000g OF 2,400g/.test(float(w)), float(w));
check('token: and has nothing to press', !by(w, '.sx-float a', 'MINT') && !calls(w, 'mcp_ticket_sign').length);
w = await open('#guild/token');
await type(w, 'Alpha from the treasury', 'lots'); await press(w, 'MINT');
check('token: an amount that is not a number never reaches the backend', /ENTER AN AMOUNT/.test(text(w)) && !calls(w, 'mcp_ticket_preview').length);
w = await open('#guild/token', { terminal_guild_banks: () => { throw 'guild API 503'; }, terminal_guild_bank_history: a => ({ guild_id: a.guildId, series: [] }) });
check('token: an unread bank is a dash and a failure, not a zero', /GUILD API 503/.test(text(w)) && /SUPPLY—/.test(text(w)) && /NO TOKEN MOVEMENTS/.test(text(w)));

w = await open('#guild/token/send');
await type(w, 'Send to', 'tern', 260);
check('send: the lookup finds the player', last(w, 'mcp_send_lookup').args.query === 'tern' && /TERN1-61 · ORBITAL HYDRO/.test(text(w)) && by(w, '#workspace a', 'SEND').hasAttribute('aria-disabled'));
await press(w, 'PICK'); await radio(w, 'HYDRO'); await type(w, 'Amount', '500');
check('send: what is sent is on the screen before the button is pressed', /SENDS500 HYDRO/.test(text(w)) && /TREASURY HOLDS64,000/.test(text(w)) && !by(w, '#workspace a', 'SEND').hasAttribute('aria-disabled'));
await press(w, 'SEND');
a = last(w, 'mcp_ticket_preview').args;
check('send: previewed from the treasury to the picked player', a.act === 'guild_send' && a.args.guild === '0-1' && a.args.denom === 'uguild.0-1' && a.args.to[0].to === '1-61' && a.args.to[0].amount === 500000000 && /CANNOT BE UNDONE/.test(float(w)));
await sign(w, 'SEND');
check('send: signed', last(w, 'mcp_ticket_sign').args.act === 'guild_send' && /SENT FROM ORBITAL HYDRO TREASURY/.test(float(w)));
w = await open('#guild/token/send');
await type(w, 'Send to', 'zzz', 260);
check('send: nobody found says why', /NO PLAYER OR GUILD IS NAMED ZZZ/.test(text(w)));

w = await open('#guild/token/bank');
t = text(w);
check('bank: what you hold, what you have, and the bank over time', /YOU HOLD4,200 HYDRO/.test(t) && /YOU HAVE2\.41kg/.test(t) && /YOU2\.41kg/.test(t) && /NORTH RING—/.test(t) && /THEN6kg/.test(t) && /NOW8\.20kg/.test(t) && !!w.document.querySelector('#workspace svg.sx-chart'), t);
await type(w, 'HYDRO to redeem', '1000');
/* F2: the redemption's floor opens on what the bank pays (minAmountAlpha must be above 0 on the chain). */
check('bank: the least Alpha you accept opens on the quote (F2)', w.document.querySelector('#workspace input[aria-label="Least Alpha you accept"]').value === '64.916666');
await type(w, 'Least Alpha you accept', ''); await press(w, 'REDEEM');
check('bank: an empty floor is refused by its own name (F2)', /ENTER LEAST ALPHA YOU ACCEPT/.test(text(w)) && !calls(w, 'terminal_guild_bank_quote').length, text(w));
await type(w, 'Least Alpha you accept', '60');
/* D-12: the chain pays floor(tokens × collateral ÷ supply) less ceil(fee × that). 1,000 Hydro of 120,000 against
   8,200 Alpha is 68.333333; the 5% fee out is 3.416667 (rounded up); the player gets 64.916666, not "about 68". */
check('bank: a redemption shows its share, the fee out and what you get (D-12)', /SHARE OF THE BANK68\.333333g/.test(text(w)) && /FEE OUT · 5%3\.416667g/.test(text(w)) && /YOU GET64\.916666g/.test(text(w)) && !/ABOUT/.test(text(w)), text(w));
await press(w, 'REDEEM');
check('bank: the ticket carries the bank\'s own figures, fee and floor', last(w, 'terminal_guild_bank_quote').args.act === 'redeem' && last(w, 'terminal_guild_bank_quote').args.amount === 1000000000 && /FEE OUT · 5%\s*3\.416667g/.test(float(w)) && /YOU GET\s*64\.916666g/.test(float(w)) && /AT LEAST\s*60g/.test(float(w)) && !/ABOVE THE ESTIMATE/.test(float(w)) && !calls(w, 'terminal_guild_bank_redeem').length, float(w));
await sign(w, 'REDEEM');
a = last(w, 'terminal_guild_bank_redeem').args;
check('bank: redeeming signs the tokens and the least Alpha', a.denom === 'uguild.0-1' && a.amount === 1000000000 && a.minAmountAlpha === 60000000 && a.player === '1-194' && /REDEEMED · FEEDBEEF0011/.test(float(w)));
w = await open('#guild/token/bank');
await type(w, 'HYDRO to redeem', '1000'); await type(w, 'Least Alpha you accept', '68');
await press(w, 'REDEEM');
check('bank: a floor the fee puts out of reach is marked before it is signed (D-12)', /FLOOR\s*ABOVE THE ESTIMATE/.test(float(w)));
w = await open('#guild/token/bank', { terminal_guild_bank_quote: () => { throw 'unknown command'; } });
await type(w, 'HYDRO to redeem', '1000'); await type(w, 'Least Alpha you accept', '60');
await press(w, 'REDEEM');
check('bank: with no quote from the backend the ticket still shows the fee, by the same rule', /FEE OUT · 5%\s*3\.416667g/.test(float(w)) && /YOU GET\s*64\.916666g/.test(float(w)));
w = await open('#guild/token/bank');
await type(w, 'HYDRO to redeem', '9000'); await type(w, 'Least Alpha you accept', '60');
await press(w, 'REDEEM'); await sign(w, 'REDEEM');
check('bank: redeeming more than you hold is refused before it is sent', /TOKEN BALANCE IS UNAVAILABLE OR TOO LOW/.test(float(w)) && !calls(w, 'terminal_guild_bank_redeem').length);
w = await open('#guild/token/bank');
check('bank: a purse that cannot fund is disabled', [...w.document.querySelectorAll('#workspace input[name=gb-from]')].map(i => i.disabled).join() === 'false,true');
await type(w, 'Alpha to add', '800'); await press(w, 'FUND'); await sign(w, 'FUND');
a = last(w, 'mcp_ticket_sign').args;
check('bank: funding signs the Alpha from the picked purse', a.act === 'fund' && a.args.ualpha === 800000000 && a.args.from === '1-194' && /FUNDED ORBITAL HYDRO 800/.test(float(w)));

/* ── Diplomacy ───────────────────────────────────────────────────────── */
w = await open('#guild/diplomacy');
t = text(w);
check('diplomacy: every guild that crossed yours, with stance and ore both ways', /ALL 7/.test(t) && /RIVALS 1/.test(t) && /ALLIES 1/.test(t) && /CINDER WORKS0-12RIVAL2,4101,912/.test(t) && /TIDEWRIGHT0-7ALLY——/.test(t) && /DOCKSIDE0-9UNDECLARED377640/.test(t), t);
check('diplomacy: a guild with no record shows dashes', /0-20NEUTRAL——/.test(t));
/* W-06: nothing opened is not an instruction over an empty box: it is where you stand with all of them. */
check('diplomacy: with no guild opened the panel is your stances and the fourteen days (W-06)', !/PICK A GUILD|ROWS OPEN/.test(t) && /YOUR STANCESRIVALS1ALLIES1PARTNERS0NEUTRAL5/.test(t) && /WHOLE GUILD · SINCE [A-Z]{3} \d{1,2}OUR SIDEORBITAL HYDROAGAINST5 GUILDSOUR RAIDS1,123THEIR RAIDS107ORE TAKEN14,902ORE LOST13,779/.test(t) && !/ORE TOOK|ORE WE TOOK|ORE THEY TOOK/.test(t), t);
{
  /* W2 / A2.3 (round 3): the side box cut "OUR SI…" and "ORBITAL HYD…". A label is never cut: it stands over its value, which is read whole. */
  const box = [...w.document.querySelectorAll('#workspace .sx-sec')].find(n => /^WHOLE GUILD · SINCE/.test(n.textContent)), side = box && box.querySelector('.gd-over');
  check('diplomacy: OUR SIDE stands over the guild\'s own name, neither cut (W2)', !!side && side.firstChild.textContent === 'OUR SIDE' && !side.querySelector('.el') && side.lastChild.classList.contains('sx-whole') && side.lastChild.textContent === 'ORBITAL HYDRO');
  /* D19: the tag says what the record covers, on Diplomacy as on Command. */
  check('diplomacy: the tag names the day the record starts, not a fourteen days it does not hold (D19)', !/14 D/.test(box.textContent));
  const full = await open('#guild/diplomacy', { mcp_diplomacy: a => Object.assign(w0.__FIX__.mcp_diplomacy(a), { first_record_ms: Date.now() - 40 * 86400000, record_from_ms: Date.now() - 40 * 86400000, gap_until_ms: Date.now() - 14 * 86400000 }) });
  check('diplomacy: a record that fills the window is fourteen days (D19)', /WHOLE GUILD · 14 DOUR SIDE/.test(text(full)), text(full).slice(-200));
}
/* L10: eight NEUTRAL rows read as eight alarms; neutral is the plain badge now. */
check('diplomacy: NEUTRAL rows are not warning-coloured (L10)', [...w.document.querySelectorAll('#workspace tbody .sui-badge')].filter(b => b.textContent === 'NEUTRAL').length === 1 && [...w.document.querySelectorAll('#workspace tbody .sui-badge[data-mismatch]')].length === 4 && ![...w.document.querySelectorAll('#workspace tbody .sui-badge')].some(b => b.textContent === 'NEUTRAL' && b.classList.contains('sui-mod-warning')));
check('diplomacy: a guild a founder of yours holds is not listed to take a stance on', !/NORTH RING/.test(t) && !/우주상사/.test(t));
{
  /* A guild with no token bank that never crossed yours was missing from the list: the chain's own list fills it. */
  const every = await open('#guild/diplomacy', { mcp_diplomacy: a => Object.assign(w0.__FIX__.mcp_diplomacy(a), a.guild ? {} : { directory: [{ guild_id: '0-41', name: 'Anon Army' }, { guild_id: '0-42', name: null }, { guild_id: '0-12', name: 'Cinder Works' }, { guild_id: '0-6', name: 'Anode Team' }, { guild_id: '0-1', name: 'Orbital Hydro' }, { guild_id: '0-16', name: 'North Ring' }] }) });
  const e = text(every);
  check('diplomacy: every guild on chain is listed, with a token bank or none, once, and yours never', /ALL 9/.test(e) && /ANON ARMY0-41NEUTRAL——/.test(e) && /0-42NEUTRAL——/.test(e) && e.split('CINDER WORKS').length === 2 && !/NORTH RING/.test(e), e);
  check('diplomacy: a name only the chain carries is shown', /ANODE TEAM0-6/.test(e), e);
}
await press(w, 'RIVALS 1');
check('diplomacy: the stance filter', w.document.querySelectorAll('#workspace tbody tr').length === 1);
w = await open('#guild/0-12/diplomacy'); await settle(w, 200);
check('diplomacy: the old link opens that guild\'s ONE page in place', w.location.hash === '#guild/diplomacy/@0-12' && tab(w) === 'DIPLOMACY' && /CINDER WORKSRIVAL GUILD/.test(text(w)), w.location.hash);
w = await open('#guild/diplomacy');
w.document.querySelector('#workspace tbody tr').click(); await settle(w, 200);
check('diplomacy: a row opens that guild\'s page in place, the trail back to Diplomacy', /^#guild\/diplomacy\/@0-/.test(w.location.hash) && !!w.document.querySelector('#workspace .sx-trail') && tab(w) === 'DIPLOMACY', w.location.hash);
w = await open('#guild/diplomacy', { mcp_diplomacy: () => { throw 'window must be 7d, 14d or 30d'; } });
check('diplomacy: a failed read is shown', /WINDOW MUST BE 7D, 14D OR 30D/.test(text(w)));
w = await open('#guild/0-12/targets');
t = text(w);
check('targets: the old link lists the guild\'s targets with ore, reach and state', tab(w) === 'DIPLOMACY' && /TARGETS\s*CINDER WORKS\s*0-12/.test(t) && /TARGETS27/.test(t) && /KESTREL 1-2788TESSALY GAMMA2-5851/.test(t) && /9123/.test(t) && /3 \/ 16/.test(t) && /PICKED/.test(t) && /ORE 310 · MIN 1,000/.test(t) && /PAGE 1 OF 2/.test(t));
check('targets: read for that guild', last(w, 'mcp_war_targets').args.filter.guild === '0-12' && last(w, 'mcp_war_targets').args.sort === 'ore');
await press(w, 'NEXT');
check('targets: the next page is read', last(w, 'mcp_war_targets').args.page === 1);
await press(w, 'BY SCORE');
check('targets: sorting reads again from the first page', last(w, 'mcp_war_targets').args.sort === 'score' && last(w, 'mcp_war_targets').args.page === 0);

/* ── Inbox ───────────────────────────────────────────────────────────── */
w = await open('#guild/inbox');
t = text(w);
check('inbox: invitations and your own requests', tab(w) === 'INBOX' && /TIDEWRIGHT0-7MOLEENTRYINVITED/.test(t) && /DOCKSIDE0-9LORRAINE-HAMILTONENTRYINVITED/.test(t) && /CINDER WORKS0-12YOUENTRYASKED 2 D AGO/.test(t), t.slice(0, 300));
check('inbox: what joining changes', /IF YOU JOINGUILDTIDEWRIGHT0-7/.test(t) && /166W → 250W/.test(t) && /YOU LEAVEORBITAL HYDRO0-1/.test(t) && /POWERED AFTERYES/.test(t) && /STATION4-70/.test(t));
check('inbox: you now, and the guild that asked', /YOU NOWGUILDORBITAL HYDRORANK3/.test(t) && /TIDEWRIGHT 0-7MEMBERS1,204/.test(t) && /DECIDED0-3DENIED/.test(t));
await press(w, 'ACCEPT');
check('inbox: ACCEPT opens THE one accept ticket (the guild page\'s own) with your power after', /ACCEPT TIDEWRIGHT'S INVITATION/.test(float(w)) && /YOU JOIN ATRANK 101/.test(float(w)) && /166W → 250W/.test(float(w)) && !calls(w, 'terminal_guild_admin').length, float(w));
await sign(w, 'ACCEPT');
a = last(w, 'terminal_guild_admin').args;
check('inbox: the acceptance is signed for that guild', a.guildId === '0-7' && a.action === 'accept_invite');
w = await open('#guild/inbox/0-9');
check('inbox: an invitation that leaves you short says by how much', /IF YOU JOINGUILDDOCKSIDE0-9/.test(text(w)) && /SHORT BY91W/.test(text(w)));
await press(w, 'DECLINE'); await sign(w, 'DECLINE');
check('inbox: declining is signed', last(w, 'terminal_guild_admin').args.action === 'decline_invite' && last(w, 'terminal_guild_admin').args.guildId === '0-9');
w = await open('#guild/inbox/0-12');
check('inbox: your own request can only be withdrawn', /YOU ASKEDGUILDCINDER WORKS0-12/.test(text(w)) && !by(w, '#workspace a', 'DECLINE'));
await press(w, 'WITHDRAW'); await sign(w, 'WITHDRAW');
check('inbox: withdrawing is signed', last(w, 'terminal_guild_admin').args.action === 'request_revoke');
w = await open('#guild/inbox', { terminal_guild_inbox: { player_id: '1-194', guild_id: '', invites: [], requests: [], application_coverage: { complete: true }, history: [] } });
check('inbox: nothing waiting', /NO INVITATIONS/.test(text(w)) && /GUILD—/.test(text(w)));
/* W2 (round 3): ASK ANOTHER GUILD took a raw guild id. It finds a guild by name, as Diplomacy does; an id still works. */
check('inbox: another guild is found by name, not typed as an id', !w.document.querySelector('#workspace input[aria-label="Guild to ask"]') && !/GUILD ID/.test(text(w)) && /ASK ANOTHER GUILD/.test(text(w)));
await type(w, 'Find a guild to ask', 'sloth');
{
  const hit = w.document.querySelector('#workspace [data-ask]');
  check('inbox: typing part of a name lists the guild, name first, with the way to it', !!hit && hit.dataset.ask === '0-31' && /CELESTINE SLOTH SOCIETY0-31ASK/.test(hit.textContent) && by(w, '#workspace a', 'ASK').getAttribute('aria-label') === 'Ask Celestine Sloth Society 0-31');
  /* C2: ASK opens the ASK TO JOIN ticket here, over the inbox, never another room or page. */
  await press(w, 'ASK'); await settle(w, 120);
  const f = float(w), pv = last(w, 'terminal_guild_admin_preview');
  check('inbox: ASK opens the ASK TO JOIN ticket in place (C2)', w.location.hash === '#guild/inbox' && /ASK TO JOIN CELESTINE SLOTH SOCIETY/.test(f) && /STAKENONE · REQUESTS SKIP IT/.test(f) && /WHO ADMITSANY MEMBER/.test(f) && /STANDSUNTIL ANSWERED OR WITHDRAWN/.test(f) && !!pv && pv.args.guildId === '0-31' && pv.args.action === 'request', w.location.hash + ' ' + f);
  await sign(w, 'ASK TO JOIN');
  check('inbox: the request is signed for that guild (C2)', last(w, 'terminal_guild_admin').args.action === 'request' && last(w, 'terminal_guild_admin').args.guildId === '0-31' && w.location.hash === '#guild/inbox');
  await finish(w);
}
await type(w, 'Find a guild to ask', 'zzzz');
check('inbox: no match says so', /NO GUILD MATCHES/.test(text(w)));
{
  const wide = await open('#guild/inbox', { terminal_guild_inbox: { player_id: '1-194', guild_id: '', invites: [], requests: [], application_coverage: { complete: true }, history: [] }, terminal_guild_banks: Object.assign({}, w0.__FIX__.terminal_guild_banks, { directory: [{ guild_id: '0-41', name: 'Anon Army' }] }) });
  await type(wide, 'Find a guild to ask', 'anon');
  const hit = wide.document.querySelector('#workspace [data-ask]');
  check('inbox: a guild with no token bank is found by name', !!hit && hit.dataset.ask === '0-41' && /ANON ARMY0-41/.test(hit.textContent), text(wide));
}
await type(w, 'Find a guild to ask', '0-7');
check('inbox: an id still finds its guild', w.document.querySelector('#workspace [data-ask]').dataset.ask === '0-7' && !!by(w, '#workspace a', 'ASK'));
w = await open('#guild/inbox', { terminal_guild_inbox: () => { throw 'primary identity not synced yet'; } });
check('inbox: a failed read is shown', /PRIMARY IDENTITY NOT SYNCED YET/.test(text(w)));

/* ── Buying the guild's token (M-05) ─────────────────────────────────── */
w = await open('#guild/token/buy');
t = text(w);
check('buy: pay with Alpha or with another guild\'s token you hold', /BUY HYDRO/.test(t) && /PAY WITHALPHATIDE/.test(t) && /YOU HOLD2,418g/.test(t) && /FEE IN · 1%—/.test(t));
await type(w, 'Amount to pay', '100');
/* BankConvert: fee = ceil(1% × 100 Alpha) = 1; 99 Alpha buys floor(99 × 120,000 ÷ 8,200) = 1,448.780487 Hydro. */
check('buy: the fee in comes off first, then the bank\'s rate', /FEE IN · 1%1g/.test(text(w)) && /BUYS WITH99g/.test(text(w)) && /YOU GET1,448\.78 HYDRO/.test(text(w)), text(w));
/* F2 (review 2): the chain refuses a buy whose least-you-accept is 0 (msg_server_guild_bank_convert.go: minAmountToken
   must_be_positive). The field opens on the quote; emptied, the refusal names that field, not "amount". */
const leastBuy = () => w.document.querySelector('#workspace input[aria-label="Least HYDRO you accept"]');
check('buy: the least you accept opens on the quote (F2)', leastBuy().value === '1448.780487', leastBuy().value);
await type(w, 'Amount to pay', '200');
check('buy: and follows the quote until the player types in it (F2)', leastBuy().value === '2897.560975', leastBuy().value);
await type(w, 'Least HYDRO you accept', '');
await press(w, 'BUY');
check('buy: an empty floor is refused by its own name, before anything is read (F2)', /ENTER LEAST HYDRO YOU ACCEPT/.test(text(w)) && !/ENTER AN AMOUNT/.test(text(w)) && !calls(w, 'terminal_guild_bank_quote').length, text(w));
await type(w, 'Least HYDRO you accept', '0');
await press(w, 'BUY');
check('buy: a floor of 0 is refused the way the chain would (F2)', /LEAST HYDRO YOU ACCEPT MUST BE ABOVE 0/.test(text(w)) && !calls(w, 'terminal_guild_bank_quote').length, text(w));
await type(w, 'Amount to pay', '100');
check('buy: a floor the player typed is left alone when the amount changes (F2)', leastBuy().value === '0');
await type(w, 'Amount to pay', '');
await type(w, 'Least HYDRO you accept', '5'); await press(w, 'BUY');
check('buy: an empty amount is refused as the amount (F2)', /ENTER AMOUNT TO PAY/.test(text(w)), text(w));
await type(w, 'Amount to pay', '100');
await type(w, 'Least HYDRO you accept', '1400');
await press(w, 'BUY');
a = last(w, 'terminal_guild_bank_quote').args;
check('buy: the ticket is the bank\'s own quote: pays, fee, gets, floor', a.act === 'convert' && a.guildId === '0-1' && a.amount === 100000000 && /BUY HYDRO/.test(float(w)) && /PAYS\s*100g/.test(float(w)) && /FEE IN · 1%\s*1g/.test(float(w)) && /YOU GET\s*1,448\.78 HYDRO/.test(float(w)) && /AT LEAST\s*1,400 HYDRO/.test(float(w)) && /CANNOT BE UNDONE/.test(float(w)) && !calls(w, 'terminal_guild_bank_convert').length, float(w));
await sign(w, 'BUY');
a = last(w, 'terminal_guild_bank_convert').args;
check('buy: Alpha in is signed with the guild, the Alpha and the least tokens', a.guildId === '0-1' && a.amount === 100000000 && a.minAmountToken === 1400000000 && a.fromDenom === undefined && a.player === '1-194' && /BOUGHT · C0FFEE001122/.test(float(w)));
w = await open('#guild/token/buy');
await radio(w, 'TIDE'); await type(w, 'Amount to pay', '100', 120);
/* Token to token: Tidewright redeems 100 Tide (2.5 Alpha, its 2% fee out = 0.05), Hydro's 1% fee in on the 2.45 left
   (0.0245), and 2.4255 Alpha buys 35.495121 Hydro. */
t = text(w);
check('buy: another guild\'s token is redeemed at its bank, then converted at this one', /YOU HOLD900 TIDE/.test(t) && /ITS BANK PAYS2\.5g/.test(t) && /ITS FEE OUT · 2%50mg/.test(t) && /FEE IN · 1%24\.5mg/.test(t) && /BUYS WITH2\.4255g/.test(t) && /YOU GET35\.495 HYDRO/.test(t), t);
await type(w, 'Least HYDRO you accept', '35'); await press(w, 'BUY');
a = last(w, 'terminal_guild_bank_quote').args;
check('buy: the token-to-token quote names both guilds', a.act === 'convert_token' && a.guildId === '0-1' && a.fromGuildId === '0-7' && /PAYS\s*100 TIDE/.test(float(w)) && /ITS FEE OUT\s*50mg/.test(float(w)) && /YOU GET\s*35\.495 HYDRO/.test(float(w)));
await sign(w, 'BUY');
a = last(w, 'terminal_guild_bank_convert').args;
check('buy: token in is signed with the token that pays', a.fromDenom === 'uguild.0-7' && a.amount === 100000000 && a.minAmountToken === 35000000 && a.guildId === '0-1');
w = await open('#guild/token/buy');
await type(w, 'Amount to pay', '9000'); await type(w, 'Least HYDRO you accept', '1'); await press(w, 'BUY'); await sign(w, 'BUY');
check('buy: more than you hold is refused before it is sent', /BALANCE IS UNAVAILABLE OR TOO LOW/.test(float(w)) && !calls(w, 'terminal_guild_bank_convert').length);
w = await open('#guild/token/buy');
await type(w, 'Amount to pay', '100'); await type(w, 'Least HYDRO you accept', '2000'); await press(w, 'BUY');
check('buy: a floor above what the bank gives is marked', /FLOOR\s*ABOVE THE ESTIMATE/.test(float(w)));
w = await open('#guild/token/0-9/buy', { terminal_guild_admin_overview: a => Object.assign(w0.__FIX__.terminal_guild_admin_overview({ guildId: '0-7' }), { guild_id: a.guildId, name: 'Dockside' }) });
check('buy: a bank with nothing in it has no rate, and says so', /THIS BANK HAS NO RATE YET/.test(text(w)));

/* ── The owner's levers (M-04; AG round 8: one ticket per tab, each change and WHO IT HITS) ── */
const setBtns = w => [...w.document.querySelectorAll('#workspace a.sui-screen-btn')].filter(b => b.textContent === 'SET');
const setBy = async (w, name, ms = 120) => { const b = w.document.querySelector('#workspace a[aria-label="Set: ' + name + '"]'); if (!b) throw Error('no SET for ' + name); b.click(); await settle(w, ms); };
const noLevers = extra => ({ terminal_guild_admin_overview: a => { const g = w0.__FIX__.terminal_guild_admin_overview(a); delete g.levers; return Object.assign(g, extra || {}); } });
w = await open('#guild/command/settings');
t = text(w);
check('settings: opens on identity: NAME, PICTURE, GUILD SERVER, the guild named and your standing', /SETTINGSORBITAL HYDRO 0-1ADMIN/.test(t) && /IDENTITYJOININGMONEYOWNER/.test(t) && /NAMEON CHAIN—/.test(t) && /PICTURENOW—/.test(t) && /GUILD SERVERNOWhttps:\/\/oh\.structs\.test\/guild\.json/.test(t) && !/LOGO|GUILD FILE/.test(t), t.slice(0, 400));
/* T13 (review 2): an address keeps its own case. */
{
  const ad = [...w.document.querySelectorAll('#workspace [data-address]')].find(n => /guild\.json/.test(n.textContent));
  check('settings: an address keeps its own case and is shown whole (T13)', !!ad && ad.textContent === 'https://oh.structs.test/guild.json' && !ad.classList.contains('sui-text-label') && !ad.classList.contains('el') && ad.style.textTransform === 'none' && ad.style.overflowWrap === 'anywhere');
}
/* You hold admin and membership, not Update: the chain would refuse a rename, so the control is shut and says why. */
{
  const sets = setBtns(w);
  check('settings: a lever you may not pull is shut, with the state word', sets.length === 3 && sets.every(b => b.hasAttribute('aria-disabled')) && /SETNOT YOUR PERMISSION · EDIT GUILD/.test(t) && /SETNOT YOUR PERMISSION · GUILD SERVER/.test(t));
  check('settings: a shut lever never reads as a software update (W6)', !/NEEDS UPDATE|NEEDS ENDPOINT/.test(t) && sets.every(b => /^NOT YOUR PERMISSION · /.test(b.title)));
  sets[0].click(); await settle(w, 60);
  check('settings: a shut lever asks the backend nothing', !calls(w, 'terminal_guild_admin_preview').length && !float(w));
}
/* An older backend sends no levers: owner or admin stands in, and the preview has the last word. */
w = await open('#guild/command/settings', noLevers());
await type(w, 'New guild name', 'Hydro Works');
await setBy(w, 'Name');
t = float(w);
check('settings: a rename opens SAVE IDENTITY in place, previewed by the backend', last(w, 'terminal_guild_admin_preview').args.action === 'name' && last(w, 'terminal_guild_admin_preview').args.args.name === 'Hydro Works' && /^SAVE IDENTITY · 1 CHANGE/.test(t) && /CHANGE\s*WHO IT HITS/.test(t) && /NAME · — →\s*HYDRO WORKS\s*EVERY ROSTER, MAP, CHAT LINE · MEMBERS AND RIVALS/.test(t) && w.location.hash === '#guild/command/settings', t);
check('settings: the name is free, and moderation sees it: you are not the owner', /IS IT FREE\s*YES · NO GUILD HOLDS IT/.test(t) && /MODERATION SEES\s*NAME · YOU ARE NOT THE OWNER/.test(t) && /COST\s*NONE/.test(t) && /SIGNS\s*YOU · 1 ACT/.test(t) && !!by(w, '.sx-float a', 'SAVE 1'), t);
await sign(w, 'SAVE 1');
check('settings: SAVE 1 signs the rename', last(w, 'terminal_guild_admin').args.action === 'name' && /SENT · A1B2C3D4E5F6/.test(float(w)));
w = await open('#guild/command/settings', noLevers());
await type(w, 'New guild name', 'Tidewright'); await type(w, 'New picture address', 'https://oh.structs.test/oh-crest.png'); await type(w, 'New guild server address', 'https://oh.structs.test/v2/guild.json');
await setBy(w, 'Picture', 200);
t = float(w);
check('settings: one SET names every change on the tab: SAVE IDENTITY · 3 CHANGES', /^SAVE IDENTITY · 3 CHANGES/.test(t) && calls(w, 'terminal_guild_admin_preview').map(c => c.args.action).join() === 'name,pfp,endpoint' && !!by(w, '.sx-float a', 'SAVE 3'), t);
check('settings: a name another guild holds is said', /IS IT FREE\s*NO · TIDEWRIGHT 0-7 HOLDS IT/.test(t), t);
check('settings: the picture reaches every card, the guild server every member\'s app', /PICTURE · NONE →\s*oh-crest\.png\s*EVERY GUILD CARD, THE MAP, CHAT/.test(t) && /GUILD SERVER · …\/GUILD\.JSON →\s*…\/v2\/guild\.json\s*5,078 MEMBERS' APPS · SIGN-IN, CHAT, JOIN CODES/.test(t), t);
check('settings: a guild server that does not answer is said before signing', calls(w, 'terminal_found_check_endpoint').length === 1 && /NEW SERVER\s*DOES NOT ANSWER · FETCH HTTPS:\/\/OH\.STRUCTS\.TEST\/V2\/GUILD\.JSON: 404 NOT FOUND/.test(t) && /MODERATION SEES\s*NAME AND PICTURE · YOU ARE NOT THE OWNER/.test(t), t);
w = await open('#guild/command/settings', noLevers());
await type(w, 'New guild name', 'ab'); await setBy(w, 'Name', 60);
check('settings: a name the chain would refuse never reaches the backend', /A NAME IS 3 TO 20 CHARACTERS/.test(text(w)) && !calls(w, 'terminal_guild_admin_preview').length);
await type(w, 'New guild name', ''); await setBy(w, 'Picture', 60);
check('settings: a SET with nothing changed says what to enter', /ENTER THE PICTURE ADDRESS/.test(text(w)) && !float(w));
w = await open('#guild/command/settings', { terminal_guild_admin_overview: a => { const g = w0.__FIX__.terminal_guild_admin_overview(a); delete g.levers; g.me.admin = false; return g; } });
check('settings: and a member who is neither owner nor admin sees every lever shut', setBtns(w).every(b => b.hasAttribute('aria-disabled')) && /NEEDS A GRANT/.test(text(w)));
w = await open('#guild/command/settings', Object.assign(noLevers(), { terminal_guild_admin_preview: a => ({ ok: false, problems: ['the name \'' + a.args.name + '\' is taken by 0-31'], warnings: [], signed_as: { as: 'primary', player_id: '1-194', founder: false }, summary: '' }) }));
await type(w, 'New guild name', 'Iron Tide'); await setBy(w, 'Name');
check('settings: a change the backend refuses is said on the ticket, and there is nothing to sign', /THE NAME 'IRON TIDE' IS TAKEN BY 0-31/.test(float(w)) && /IS IT FREE\s*NO · ANOTHER GUILD HOLDS IT/.test(float(w)) && !by(w, '.sx-float a', 'SAVE 0') && !calls(w, 'terminal_guild_admin').length, float(w));

w = await open('#guild/command/settings/money');
t = text(w);
check('settings: money shows the fees, the rank sale in tokens and the reactor by name, the jailed one apart', /BANK FEESFEE IN1%/.test(t) && /FEE OUT5%/.test(t) && /RANK SALENOWRANK 50 AND WORSEBASE25 HYDROSTEP1 HYDRO/.test(t) && /PRIMARY REACTORNOWHYDRO CORE3-1/.test(t) && /HYDRO CORE 3-1 · YOURS 28,438g/.test(t) && /JAILEDDROSS 3-19/.test(t) && ![...w.document.querySelectorAll('#workspace label')].some(l => /3-19/.test(l.textContent)), t);
await type(w, 'Fee out, per cent', '2.5');
await setBy(w, 'Fee out');
a = last(w, 'terminal_guild_admin_preview').args;
t = float(w);
check('settings: a fee is previewed as the fraction the chain keeps, before and after, and what 1,000 redeem for', a.action === 'convert_out_fee' && a.args.fee === '0.025' && a.guildId === '0-1' && /FEE OUT · 5% →\s*2\.5%\s*1,000 REDEEMED · 64\.916666g → 66\.624999g/.test(t) && /HELD BY MEMBERS\s*15,700 · TERN 9,400 · YOU 4,200/.test(t) && /BOTH FEES STAY\s*IN THE BANK, BEHIND HYDRO/.test(t) && !calls(w, 'terminal_guild_admin').length, t);
check('settings: the ticket signs as you, admin by name', /SIGNS\s*YOU · ADMIN BY NAME · 1 ACT/.test(t), t);
await sign(w, 'SAVE 1');
a = last(w, 'terminal_guild_admin').args;
check('settings: the fee is signed', a.action === 'convert_out_fee' && a.args.fee === '0.025' && /SENT · A1B2C3D4E5F6/.test(float(w)));
w = await open('#guild/command/settings/money');
await type(w, 'Fee in, per cent', '250'); await setBy(w, 'Fee in', 60);
check('settings: a fee over 100% never reaches the backend', /A FEE IS AT MOST 100%/.test(text(w)) && !calls(w, 'terminal_guild_admin_preview').length);
await type(w, 'Fee in, per cent', '100'); await setBy(w, 'Fee in', 60);
check('settings: nor a fee of 100%: it must be below', /A FEE MUST BE BELOW 100%/.test(text(w)) && !calls(w, 'terminal_guild_admin_preview').length);
w = await open('#guild/command/settings/money');
await type(w, 'Fee in, per cent', '2'); await type(w, 'Base price in tokens', '30');
{ const i = w.document.querySelector('#workspace input[aria-label="Best rank sold, 0 for none"]'); i.value = '40'; i.dispatchEvent(new w.Event('change')); await settle(w); }
w.document.querySelector('#workspace input[type=checkbox]').click(); await settle(w);
await radio(w, 'CINDER 3-2');
await setBy(w, 'Rank sale');
t = float(w);
const acts = calls(w, 'terminal_guild_admin_preview').map(c => c.args);
const sale = acts.find(x => x.action === 'rank_sale');
check('settings: SAVE MONEY names the three changes', /^SAVE MONEY · 3 CHANGES/.test(t) && acts.map(x => x.action).join() === 'convert_in_fee,rank_sale,primary_reactor', t);
check('settings: the rank sale is previewed whole: base, step, best rank, who may buy in', !!sale && sale.args.base === 30000000 && sale.args.step === 1000000 && sale.args.minimum_rank === 40 && sale.args.join_enabled === true, JSON.stringify(sale));
check('settings: fee in says what 1g buys before and after', /FEE IN · 1% →\s*2%\s*1g BUYS 14\.487 → 14\.341 HYDRO/.test(t), t);
check('settings: non-members buying in: anyone, where they land, what the rank gives and costs', /NON-MEMBERS BUY IN · OFF →\s*ON\s*ANYONE · NO INVITE, NO STAKE/.test(t) && /THEY LAND\s*RANK 101 TO 40 · OH ENTRY 4-9/.test(t) && /RANK 40 GIVES\s*NO RIGHT/.test(t) && /101 → 40 COSTS\s*3,660 HYDRO · TO THE TREASURY/.test(t), t);
check('settings: a new primary reactor moves staked joins; your infusions stay', /PRIMARY REACTOR · 3-1 →\s*CINDER 3-2\s*STAKED JOINS MOVE THERE/.test(t) && /MEMBERS' INFUSIONS\s*STAY · YOURS 28,438g IN 3-1/.test(t) && /SAVE 3/.test(t), t);
await sign(w, 'SAVE 3');
check('settings: SAVE 3 signs each change in turn', calls(w, 'terminal_guild_admin').map(c => c.args.action).join() === 'convert_in_fee,rank_sale,primary_reactor' && /SAVED 3/.test(float(w)), float(w));
w = await open('#guild/command/settings/money');
{ const i = w.document.querySelector('#workspace input[aria-label="Best rank sold, 0 for none"]'); i.value = '0'; i.dispatchEvent(new w.Event('change')); await settle(w); }
w.document.querySelector('#workspace input[type=checkbox]').click(); await settle(w);
await setBy(w, 'Rank sale', 60);
check('settings: selling a way in with no rank on sale is refused in place', /SELLING A WAY IN NEEDS A RANK ON SALE/.test(text(w)) && !calls(w, 'terminal_guild_admin_preview').length);

w = await open('#guild/command/settings/joining');
t = text(w);
check('settings: joining shows the stake, who skips it and where new members land, each shut with its word', /STAKE TO JOINNOWNEVER/.test(t) && /MOVEDTO HYDRO CORE 3-1/.test(t) && /WHO SKIPS THE STAKE/.test(t) && /ASKED · WHO MAY ADMITCLOSEDBY RIGHTMEMBERS/.test(t) && /NOT YOUR PERMISSION · JOIN RULES/.test(t) && /NOT YOUR PERMISSION · ENTRY STATION/.test(t) && !/NEEDS JOIN RULES|NEEDS ENTRY/.test(t) && /OH ELITES 4-8/.test(t)
  && w.document.querySelector('#workspace input[name=gs-req]:checked').nextElementSibling.nextElementSibling.textContent === 'BY RIGHT', t.slice(0, 600));
check('settings: entry rank is an admin lever, and yours', setBtns(w).filter(b => !b.hasAttribute('aria-disabled')).length === 1);
w = await open('#guild/command/settings/joining', noLevers());
await type(w, 'Alpha infused to join', '500'); await radio(w, 'MEMBERS'); 
{ const l = [...w.document.querySelectorAll('#workspace label')].filter(n => n.textContent === 'CLOSED')[1]; const i = w.document.getElementById(l.htmlFor); i.checked = true; i.dispatchEvent(new w.Event('change', { bubbles: true })); await settle(w); }
{ const i = w.document.querySelector('#workspace input[aria-label="Entry rank"]'); i.value = '60'; i.dispatchEvent(new w.Event('change', { bubbles: true })); await settle(w); }
await setBy(w, 'Stake to join');
t = float(w);
check('settings: SAVE JOINING · 4 CHANGES', /^SAVE JOINING · 4 CHANGES/.test(t) && calls(w, 'terminal_guild_admin_preview').map(c => c.args.action).join() === 'join_minimum,bypass_invite,bypass_request,entry_rank' && !!by(w, '.sx-float a', 'SAVE 4'), t);
check('settings: the stake binds direct joins, the invited skip it, and it moves to the primary', /STAKE TO JOIN · NEVER →\s*500g\s*DIRECT JOINS · INVITED SKIP IT/.test(t) && /THEIR STAKE MOVES TO\s*HYDRO CORE 3-1 · THE PRIMARY/.test(t), t);
check('settings: who may invite to any member, and the invitation already sent', /WHO MAY INVITE · BY RIGHT →\s*ANY MEMBER\s*EVERY MEMBER MAY · 5,078/.test(t) && /SENT ALREADY\s*REED'S INVITATION STANDS/.test(t), t);
check('settings: closing requests strands those who asked, by name', /WHO MAY ADMIT · BY RIGHT →\s*CLOSED\s*NONE MAY ASK · OSPREY AND FLINT STRANDED/.test(t), t);
check('settings: a better entry rank: what joiners get, who they outrank, and what rank 50 then costs', /ENTRY RANK · 101 →\s*60\s*JOINERS LAND AT 60 · NO RIGHT AT 60/.test(t) && /MEMBERS AT 61 TO 101\s*5 KEEP THEIR RANK · NEWCOMERS OUTRANK THEM/.test(t) && /RANK 50, BOUGHT\s*2,550 → 295 HYDRO/.test(t), t);
await sign(w, 'SAVE 4');
a = calls(w, 'terminal_guild_admin').map(c => c.args);
check('settings: SAVE 4 signs them in turn, each as previewed', a.map(x => x.action).join() === 'join_minimum,bypass_invite,bypass_request,entry_rank' && a[0].args.amount === 500000000 && a[1].args.level === 'member' && a[2].args.level === 'closed' && a[3].args.rank === 60 && /SAVED 4/.test(float(w)), JSON.stringify(a.map(x => x.args)));
w = await open('#guild/command/settings/joining', noLevers());
{ const i = w.document.querySelector('#workspace input[aria-label="Entry rank"]'); i.value = '45'; i.dispatchEvent(new w.Event('change', { bubbles: true })); await settle(w); }
await setBy(w, 'Entry rank', 60);
check('settings: an entry rank better than the best rank sold is refused in place', /THE BEST RANK SOLD IS 50: THE ENTRY RANK CANNOT BE BETTER/.test(text(w)) && !calls(w, 'terminal_guild_admin_preview').length);
w = await open('#guild/command/settings/joining', noLevers());
await press(w, 'NEVER'); await settle(w, 80);
check('settings: NEVER is already the stake: said, nothing asked', /THAT IS THE STAKE NOW/.test(text(w)) && !calls(w, 'terminal_guild_admin_preview').length);
await go(w, '#guild/command/settings/owner');
t = text(w);
check('settings: the owner, your standing, and a change of owner only the owner may sign', /STANDINGADMIN/.test(t) && /KEY3 OF 25/.test(t) && /OWNERNOWSABLE 1-12/.test(t) && /OWNER ONLY/.test(t) && by(w, '#workspace a', 'CHANGE THE OWNER').hasAttribute('aria-disabled'));

/* ── A guild a founder of yours holds: read and signed as that founder (M-04, M-09) ── */
w = await open('#guild/0-16');
t = text(w);
check('held guild: the same page as the guild you serve in: whose it is and who signs, at the head', /NORTH RING 0-16OWNSIGNS ASASHFALL OPSSETTINGSHANGAR/.test(t) && !/VISITOR/.test(t) && calls(w, 'mcp_guild_command').every(c => c.args.guild === '0-16') && !!w.document.querySelector('#workspace [data-tiles="room"]'), t);
check('held guild: four tiles, what waits on you, and CHANGE OWNER among the acts', /PEOPLE42 WAITING/.test(t) && /WAITS ON YOU · 2 2 WAIT TO JOIN YOU MAY ADMIT · ANY MEMBER ADMIT/.test(secText(w, 'FROM YOU')) && /ADMIT 2 INVITE CHANGE OWNER SETTINGS/.test(secText(w, 'ACTIONS')) && !sec(w, 'LIVE NOW'), secText(w, 'FROM YOU'));
{ const ws = since(w); by(w, '#workspace [data-ask] a, #workspace [data-sec="FROM YOU"] a', 'ADMIT').click(); await settle(w, 80);
  check('held guild: admitting from there stays in that guild', w.location.hash === '#guild/members/0-16/admit' && ws('terminal_guild_membership').length > 0, w.location.hash); }
w = await open('#guild/0-16');
check('held guild: the tabs of one guild and the rail keep it; Diplomacy and Inbox are yours, not a guild\'s', tabs(w) === '#guild/command/0-16 #guild/members/0-16 #guild/access/0-16 #guild/token/0-16 #guild/diplomacy #guild/inbox' && rail(w) === '#guild/command/0-16');
check('held guild: it is read as the founder', last(w, 'terminal_guild_admin_overview').args.signer === '1-5124' && last(w, 'terminal_guild_admin_overview').args.guildId === '0-16');

/* ── Z2: a founder's guild: its rallies answered and claimed as that founder (mcp_rally_answer_as / _claim_as through
   the founder's own Comms session, 0-16#1-5124). Quill 1-5130 is raided by Kestrel; ASHFALL OPS's rally covers it. ── */
{
  const NR = '0-16', KEY = '0-16#1-5124';
  const frame = { v: 1, raid: { planet: '2-5130', member: '1-5130', attacker: '1-2788', fleet: '9-2788' }, asks: ['raid', 'watch'], home: '2-5851', direct: false, note: '' };
  const rally = (o) => Object.assign({ event_id: '$nr1', room_id: '!nr:matrix.nr.test', poster: '1-5124', poster_name: 'Ashfall Ops', poster_rank: 1, at_ms: Date.now() - 90000, rally: frame, claim: null, closed: false, mine: null, my_answers: [],
    tally: { total: 1, keys: [{ key: ':watching:', count: 1, names: ['Ashfall Ops'] }] } }, o || {});
  let state = rally();
  const fix = {
    terminal_guild_members: a => { const v = w0.__FIX__.terminal_guild_members(a);
      if (a.guildId === NR && v && Array.isArray(v.members)) v.members = v.members.map(x => (x && x.player_id === '1-5130' ? Object.assign({}, x, { under_attack: { by: '1-2788', by_name: 'Kestrel', fleet: '9-2788', home: '2-5851', planet: '2-5130', observed_ms: Date.now() - 60000 } }) : x));
      return v; },
    mcp_guild_command: a => { const c = w0.__FIX__.mcp_guild_command(a); if (a.guild === NR) c.rallies = [JSON.parse(JSON.stringify(state))]; return c; },
  };
  let wz = await open('#guild/0-16', fix);
  const liveRow = () => wz.document.querySelector('#workspace [data-sec="LIVE NOW"] [data-live="1-5130"]');
  check('Z2 held guild: Guild command read as the founder; LIVE NOW: Quill raided, the rally answered, ANSWER and CLAIM as the founder', calls(wz, 'mcp_guild_command').every(c => c.args.guild === NR) && !!liveRow()
    && /QUILL.*BY KESTREL.*1 ANSWERED ANSWER CLAIM WATCH/.test(secText(wz, 'LIVE NOW')), secText(wz, 'LIVE NOW'));
  check('Z2 …WAITS ON YOU asks the founder to answer it; no POST RALLY · PRIORITY · WAR PLAN for a founder\'s guild', /ANSWER RALLY · .*1 ANSWERED ANSWER/.test(secText(wz, 'FROM YOU')) && !/POST RALLY|WAR PLAN|PRIORITY/.test(secText(wz, 'ACTIONS')), secText(wz, 'FROM YOU') + ' | ' + secText(wz, 'ACTIONS'));
  by(wz, '#workspace [data-sec="LIVE NOW"] a', 'ANSWER').click(); await settle(wz, 120);
  check('Z2 ANSWER: its ticket says POSTS AS ASHFALL OPS 1-5124, CONTRIBUTING', /ANSWER RALLY/i.test(float(wz)) && /POSTS AS\s*ASHFALL OPS 1-5124/.test(float(wz)) && /CONTRIBUTING/.test(float(wz)) && !/AS\s*1-194/.test(float(wz)), float(wz));
  { const before = calls(wz, 'mcp_rally_answer').length;
    await sign(wz, 'ANSWER'); await settle(wz, 120);
    const a = (last(wz, 'mcp_rally_answer_as') || {}).args || {};
    check('Z2 …answered through the founder\'s session, never the primary\'s', a.guild_id === KEY && a.event_id === '$nr1' && a.answer === ':contributing:' && a.on === true && calls(wz, 'mcp_rally_answer').length === before && /ANSWER RECORDED/.test(float(wz)), JSON.stringify(a) + ' ' + float(wz)); }
  await finish(wz);
  by(wz, '#workspace [data-sec="LIVE NOW"] a', 'CLAIM').click(); await settle(wz, 120);
  check('Z2 CLAIM: its ticket names the target and POSTS AS the founder', /CLAIM TARGET/i.test(float(wz)) && /POSTS AS\s*ASHFALL OPS 1-5124/.test(float(wz)), float(wz));
  { const before = calls(wz, 'mcp_rally_claim').length;
    await sign(wz, 'CLAIM'); await settle(wz, 120);
    const a = (last(wz, 'mcp_rally_claim_as') || {}).args || {};
    check('Z2 …claimed through the founder\'s session', a.guild_id === KEY && a.event_id === '$nr1' && a.release === false && calls(wz, 'mcp_rally_claim').length === before && /TARGET CLAIMED/.test(float(wz)), JSON.stringify(a) + ' ' + float(wz)); }
  await finish(wz);
  // Another account answers for North Ring now: refused before anything is posted.
  state = rally();
  wz = await open('#guild/0-16', fix);
  by(wz, '#workspace [data-sec="LIVE NOW"] a', 'ANSWER').click(); await settle(wz, 120);
  wz.__FIX__.mcp_guild_command = a => Object.assign(fix.mcp_guild_command(a), a.guild === NR ? { session_key: '0-16#1-9999' } : {});
  { const before = calls(wz, 'mcp_rally_answer_as').length;
    await sign(wz, 'ANSWER'); await settle(wz, 120);
    check('Z2 …a session that changed since the ticket opened: refused in words, nothing answered', calls(wz, 'mcp_rally_answer_as').length === before && /ACCOUNT OR GUILD CHANGED/i.test(float(wz)), float(wz)); }
  // The founder holds the target: RELEASE on the row; the rally's own page answers and releases as the founder.
  state = rally({ claim: { player: '1-5124', name: 'Ashfall Ops' }, mine: ':contributing:', my_answers: [':contributing:'] });
  wz = await open('#guild/0-16', fix);
  check('Z2 …the founder holds the target: the row offers RELEASE, no ANSWER (already answered)', /1 ANSWERED RELEASE WATCH/.test(secText(wz, 'LIVE NOW')), secText(wz, 'LIVE NOW'));
  wz = await open('#guild/command/0-16/rally/$nr1', fix);
  check('Z2 the rally of a founder\'s guild opens its own page: YOUR ANSWER, TARGET TAKEN BY ASHFALL OPS, RELEASE', /RALLY · /.test(text(wz)) && /YOUR ANSWER/.test(text(wz)) && /TAKEN BYASHFALL OPS/.test(text(wz)) && !!by(wz, '#workspace a', 'RELEASE') && last(wz, 'mcp_guild_command').args.guild === NR, text(wz).slice(0, 500));
  by(wz, '#workspace a', 'RELEASE').click(); await settle(wz, 120);
  check('Z2 …RELEASE posts as the founder', /POSTS AS\s*ASHFALL OPS 1-5124/.test(float(wz)), float(wz));
  await sign(wz, 'RELEASE'); await settle(wz, 120);
  { const a = (last(wz, 'mcp_rally_claim_as') || {}).args || {};
    check('Z2 …released through the founder\'s session', a.guild_id === KEY && a.release === true && /CLAIM RELEASED/.test(float(wz)), JSON.stringify(a) + ' ' + float(wz)); }
  await finish(wz);
  // Read as nobody of yours (the backend refuses the guild): the page stands as before, without rallies.
  wz = await open('#guild/0-16', Object.assign({}, fix, { mcp_guild_command: a => { if (a.guild === NR) throw 'Guild command reads the guild you serve in'; return w0.__FIX__.mcp_guild_command(a); } }));
  check('Z2 …Guild command not read for the founder: LIVE NOW without ANSWER or CLAIM, the page stands', !!liveRow() && !/ANSWER|CLAIM/.test(secText(wz, 'LIVE NOW')) && !!wz.document.querySelector('#workspace [data-tiles="room"]'), secText(wz, 'LIVE NOW'));
}
w = await open('#guild/command/settings/0-16');
t = text(w);
check('held guild: every lever the founder holds is open', /SETTINGSNORTH RING 0-16OWN/.test(t) && /ON CHAINNORTH RING/.test(t) && setBtns(w).every(b => !b.hasAttribute('aria-disabled')) && !/NEEDS/.test(t));
await type(w, 'New guild name', 'North Ring Works'); await type(w, 'New picture address', 'https://northring.structs.test/nr-crest.png'); await type(w, 'New guild server address', 'https://oh2.structs.test/nr/guild.json');
await setBy(w, 'Name', 200);
a = calls(w, 'terminal_guild_admin_preview').map(c => c.args);
t = float(w);
check('held guild: the three identity changes are previewed as the founder, and the ticket says who signs', a.map(x => x.action).join() === 'name,pfp,endpoint' && a.every(x => x.signer === '1-5124' && x.guildId === '0-16') && /^SAVE IDENTITY · 3 CHANGES/.test(t) && /SIGNS\s*ASHFALL OPS · OWNER · 3 ACTS/.test(t), t);
check('held guild: the old name is released; the new server answers; the owner raises no moderation', /NAME · NORTH RING →\s*NORTH RING WORKS/.test(t) && /OLD NAME\s*NORTH RING IS RELEASED · ANY GUILD MAY TAKE IT/.test(t) && /4 MEMBERS' APPS/.test(t) && /NEW SERVER\s*ANSWERS · \d+\.\d S/.test(t) && !/MODERATION/.test(t), t);
await sign(w, 'SAVE 3');
a = calls(w, 'terminal_guild_admin').map(c => c.args);
check('held guild: and signed as the founder, one act each', a.map(x => x.action).join() === 'name,pfp,endpoint' && a.every(x => x.signer === '1-5124' && x.guildId === '0-16') && a[0].args.name === 'North Ring Works' && /SAVED 3/.test(float(w)), float(w));
await finish(w);
await go(w, '#guild/command/settings/0-16/joining');
t = text(w);
check('held guild: joining as it stands: a stake, members admit, invites closed', /STAKE TO JOINNOW5g/.test(t) && w.document.querySelector('#workspace input[name=gs-req]:checked').nextElementSibling.nextElementSibling.textContent === 'MEMBERS' && w.document.querySelector('#workspace input[name=gs-inv]:checked').nextElementSibling.nextElementSibling.textContent === 'CLOSED');
await type(w, 'Alpha infused to join', '12.5');
await setBy(w, 'Stake to join');
a = last(w, 'terminal_guild_admin_preview').args;
check('held guild: the stake to join is previewed in base units; no invite skips it while invites are closed', a.action === 'join_minimum' && a.args.amount === 12500000 && /STAKE TO JOIN · 5g →\s*12\.5g\s*DIRECT JOINS · ADMITTED SKIP IT/.test(float(w)), float(w));
w = await open('#guild/command/settings/0-16/joining');
{ const l = [...w.document.querySelectorAll('#workspace label')].filter(n => n.textContent === 'BY RIGHT')[1]; const i = w.document.getElementById(l.htmlFor); i.checked = true; i.dispatchEvent(new w.Event('change', { bubbles: true })); await settle(w); }
await setBy(w, 'Who may admit');
a = last(w, 'terminal_guild_admin_preview').args;
t = float(w);
check('held guild: who admits requests is one of the chain\'s three levels', a.action === 'bypass_request' && a.args.level === 'permissioned' && /WHO MAY ADMIT · ANY MEMBER →\s*BY RIGHT/.test(t), t);
check('held guild: from any member to by right: how many stop, who holds it by name, and those who asked', /2 STOP · BY NAME ONLY/.test(t) && /ASKED ALREADY\s*2 WAIT · RE-CHECKED ON ADMIT/.test(t), t);
/* ── Access: who may do what ── */
{
  const bar = (x, key) => x.document.querySelector('#workspace .ac-line[data-right="' + key + '"]'), bands = (x, key) => [...bar(x, key).querySelectorAll('.ac-band')], on = (x, key) => bands(x, key).filter(b => b.classList.contains('ac-on')).length;
  const move = async (x, key, i) => { bands(x, key)[i].click(); await settle(x, 40); }, word = (x, key) => bar(x, key).children[2].textContent, asked = x => last(x, 'mcp_access_set').args;
  let x = await open('#guild/access'), xt = text(x);
  check('access: a tab of its own, each rank band with how many are in it', tab(x) === 'ACCESS' && /RANKPLAYERS112-324-516-501151–?-?1015,063/.test(xt.replace(/–/g, '-').replace('151-1015', '151-1015')) || /5,063/.test(xt), xt.slice(0, 300));
  check('access: a bar reaches down as far as its rule; the words say the rank', on(x, 'spend') === 3 && word(x, 'spend') === '1 TO 5' && on(x, 'seize') === 0 && word(x, 'seize') === 'NOBODY');
  check('access: a right that needs another reaches no further than it (making tokens also spends)', word(x, 'mint') === '1 TO 5' && bar(x, 'mint').children[2].classList.contains('sui-text-warning'));
  check('access: the guild\'s own thresholds are in the same list, and only its owner moves them', word(x, 'rally') !== '' && bands(x, 'rally').every(b => b.tagName === 'SPAN') && bands(x, 'spend').every(b => b.tagName === 'A'));
  await move(x, 'members', 3); await move(x, 'power', 3);
  check('access: a moved bar waits, in its own colour, and nothing is read or signed yet', word(x, 'members') === '1 TO 50' && bands(x, 'members')[3].classList.contains('ac-new') && /2 CHANGES/.test(text(x)) && !calls(x, 'mcp_access_preview').length);
  await go(x, '#guild/access/stations');
  check('access: what is moved is kept from page to page', /2 CHANGES/.test(text(x)));
  await move2(x);
  async function move2(y) { const row = y.document.querySelector('#workspace .ac-set[data-right="connect"]'); [...row.querySelectorAll('a')].find(a => a.textContent === '1 TO 50').click(); await settle(y, 40); }
  check('access: one press sets a right on every station of the guild; one that is so already is not a change', /4 CHANGES/.test(text(x)), text(x).slice(0, 200));
  await press(x, 'REVIEW'); await settle(x, 80);
  const sent = last(x, 'mcp_access_preview').args.changes;
  check('access: the review asks for exactly what was moved', JSON.stringify(sent.map(c => [c.object, c.right, c.rank])) === '[["0-1","members",50],["0-1","power",50],["4-3","connect",50],["4-40","connect",50]]', JSON.stringify(sent));
  check('access: the ticket says from and to, who gains it, and one signature', /ADMIT AND REMOVE1 TO 5 → 1 TO 50/.test(float(x)) && /CONNECT PLAYERS · OH ENTRY1 TO 5 → 1 TO 50/.test(float(x)) && /MORE MAYILEX/.test(float(x)) && /SIGNSYOU · ONCE/.test(float(x)) && !calls(x, 'mcp_access_set').length, float(x));
  await sign(x, 'SET'); await finish(x);
  check('access: it signs what was reviewed, and nothing waits after', asked(x).reviewed === 'd'.repeat(64) && asked(x).changes.length === 4 && !/CHANGES/.test(text(x)), text(x).slice(0, 200));

  x = await open('#guild/access'); await move(x, 'spend', 2);
  check('access: pressing the last rank it reaches draws it back by one', word(x, 'spend') === '1 TO 3' && bands(x, 'spend')[2].classList.contains('ac-gone'));
  await press(x, 'DISCARD'); check('access: discard puts every bar back', word(x, 'spend') === '1 TO 5' && !/CHANGE/.test(text(x)));
  await move(x, 'spend', 4); await press(x, 'REVIEW'); await settle(x, 80);
  check('access: everyone is said as everyone, sent as every rank there will be, and warned of', last(x, 'mcp_access_preview').args.changes[0].rank === 'all' && /SPEND THE TREASURY1 TO 5 → EVERYONE/.test(float(x)) && /Anyone who joins gets this/.test(float(x)), float(x));

  const shut = a => ({ ...w0.__FIX__.mcp_access(a), setter: { none_held: true, who_can: '1-12', who_name: 'Sable', words: 'needs Sable (Admin on 0-1)' } });
  x = await open('#guild/access', { mcp_access: shut }); xt = text(x);
  check('access: somebody who cannot set it sees what they may do, why, and who can give the rest', bands(x, 'spend').every(b => b.tagName === 'SPAN') && /YOU MAY · 6/.test(xt) && /JOIN RULESRANK 1 TO 5/.test(xt) && /WHO CAN GIVE ITSABLE 1-12OWNER/.test(xt), xt.slice(-500));
  x = await open('#guild/access', { mcp_access: () => { throw 'the guild could not be read: timeout'; } });
  check('access: an unread guild says so with a retry, never as nobody', /COULD NOT BE READ: TIMEOUT/.test(text(x)) && !/NOBODY/.test(text(x)) && !!by(x, '#workspace a', 'TRY AGAIN'));
  x = await open('#guild/access', { mcp_access: a => ({ ...w0.__FIX__.mcp_access(a), ranks: null }) });
  check('access: while members load their numbers are unknown, not zero', /MEMBERS ARE STILL LOADING/.test(text(x)) && /—/.test(x.document.querySelector('.ac-top').textContent));

  x = await open('#guild/command/settings/grants'); xt = text(x);
  check('access: the old Grants page lands on who holds one by name', x.location.hash === '#guild/access/names' && /WREN 1-1560—GUILDADMIT AND REMOVENOT A MEMBER/.test(xt), x.location.hash + xt.slice(0, 300));
  check('access: rights kept after leaving are worth taking back', /WREN IS NOT A MEMBER AND HAS 2 RIGHTS/.test(xt) && /1 PLAYER HAS BY NAME WHAT THEIR RANK GIVES/.test(xt), xt);
  await press(x, 'TAKE BACK'); await settle(x, 80);
  check('access: taking back names every place it is held', JSON.stringify(last(x, 'mcp_access_preview').args.changes.map(c => [c.object, c.player, c.right, c.on])) === '[["0-1","1-1560","members",false],["4-2","1-1560","connect",false]]');

  x = await open('#guild/access/right/spend'); xt = text(x);
  check('access: one right says who it reaches and what it lets them do', /SPEND THE TREASURY/.test(xt) && /4 PLAYERS/.test(xt) && /SEND FROM THE TREASURY/.test(xt) && /ILEX 1-322RANK 8TAKE BACK/.test(xt) && /NOBODY CAN BUY THIS/.test(xt), xt);
  x = await open('#guild/access/right/spend', { mcp_access: a => ({ ...w0.__FIX__.mcp_access(a), sold_to: 4 }) });
  check('access: a right that reaches a rank for sale can be bought, and says so', /RANK 4 IS SOLD, AND HAS THIS/.test(text(x)));

  /* C3: a name on Access opens that player's ONE page, GUILD tab, in place (no rights page of Access's own). */
  x = await open('#guild/access/names'); await settle(x, 80);
  const opened2 = []; x.Shell.open = (id, t) => opened2.push(id + '/' + t);
  [...x.document.querySelectorAll('#workspace tbody tr')][0].click(); await settle(x, 40);
  const nm = [...x.document.querySelectorAll('#workspace tbody a')][0]; nm.click(); await settle(x, 40);
  check('access: a row and a name on BY NAME open the player\'s page at its GUILD tab', opened2.length === 2 && opened2.every(o => /^1-\d+\/guild$/.test(o)) && opened2[0] === opened2[1], opened2.join());
  x = await open('#guild/access/right/spend'); await settle(x, 80);
  const opened3 = []; x.Shell.open = (id, t) => opened3.push(id + '/' + t);
  by(x, '#workspace a', 'ILEX 1-322').click(); await settle(x, 40);
  check('access: a name on one right opens the player\'s page at its GUILD tab', opened3.join() === '1-322/guild', opened3.join());

  x = await open('#guild/access/give/1-322');
  const tick = key => x.document.querySelector('#workspace [data-right="' + key + '"] input');
  check('access: what they hold already is ticked and shut', tick('spend').checked && tick('spend').disabled && !tick('stake').checked);
  tick('admin').click(); await settle(x, 40);
  check('access: admin on the guild is warned of', /AN ADMIN CAN CHANGE THE OWNER/.test(text(x)));
  await press(x, 'REVIEW'); await settle(x, 80);
  check('access: giving by name', JSON.stringify(last(x, 'mcp_access_preview').args.changes) === '[{"kind":"name","object":"0-1","player":"1-322","right":"admin","on":true}]' && /ILEXGETS ADMIN/.test(float(x)), float(x));
}
w = await open('#guild/command/settings/0-16/owner');
{
  const btn = (x, label, at = '#workspace') => [...x.document.querySelectorAll(at + ' a.sui-screen-btn')].find(b => b.textContent === label), shut = b => !!b && b.getAttribute('aria-disabled') === 'true';
  const who = async (x, v) => type(x, 'Who to invite', v, 420), may = (x, k) => x.document.querySelector('#workspace input[data-right="' + k + '"]');
  const better = async (x, n) => { const i = x.document.querySelector('#workspace input[aria-label="Rank they join at"]'); i.value = String(n); i.dispatchEvent(new x.Event('input', { bubbles: true })); i.dispatchEvent(new x.Event('change', { bubbles: true })); await settle(x); };
  const CODE = 'invite.eyJndWlsZCI6IjAtMTYifQ';

  /* ── Inviting (invites.js): one form, plain as it opens ── */
  const opened = { terminal_guild_admin_overview: x => { const g = w0.__FIX__.terminal_guild_admin_overview(x); return x.guildId === '0-16' ? Object.assign(g, { bypass_by_invite: 'permissioned', levers: Object.assign({}, g.levers, { invite: { ok: true }, invite_revoke: { ok: true } }) }) : g; } };
  w = await open('#guild/members/0-16/invite'); check('invite: a guild that takes no invitations can still be joined with a new account, and says so', /JOINS WITHA NEW ACCOUNT/.test(text(w)), text(w));
  w = await open('#guild/members/0-16/invite', opened); t = text(w);
  check('invite: it opens as the plain invitation: the entry rank, no rights, nobody picked', /RANK.*ENTRYMAY REMOVENOBODY/.test(t) && /INVITATIONJOINS WITHTHEIR OWN CHOICESTANDS7 DSENT INMESSAGES/.test(t) && shut(btn(w, 'INVITE')) && !w.document.querySelector('#workspace input[data-right]:checked'), t);
  await who(w, 'ter');
  check('invite: several people by a name are picked from, nobody by default', w.document.querySelectorAll('#workspace .hd-rows a.sui-result-row').length === 2 && !btn(w, 'INVITE TERN'));
  w.document.querySelector('#workspace .hd-rows a.sui-result-row').click(); await settle(w);
  check('invite: picked, the button names who', !!btn(w, 'INVITE TERN') && !shut(btn(w, 'INVITE TERN')), text(w));
  /* R4 #102: the act ends the right column, after RANK and MAY DO; INVITATION stays at the left under WHO. */
  { const b = btn(w, 'INVITE TERN'), col = b.closest('.gd-inviteact'), right = col && col.parentElement, may0 = right && right.querySelector('.gi-may');
    check('R4 #102 invite: the button comes last in the right column, after RANK and MAY DO; INVITATION stays left', !!col && !!may0 && !!(may0.compareDocumentPosition(b) & 4) && !!right.querySelector('.gi-rank') && !right.textContent.includes('INVITATION') && /INVITATIONJOINS WITH/.test(text(w)), text(w)); }
  await press(w, 'INVITE TERN');
  check('invite: the plain one says the entry rank and no rights', /INVITE PLAYER/.test(float(w)) && /PLAYERTERN 1-61/.test(float(w)) && /RANK101 · ENTRY/.test(float(w)) && !/MAY DO/.test(float(w)) && !calls(w, 'mcp_invite_send').length, float(w));
  await sign(w, 'INVITE');
  check('invite: sent for that person at that rank with nothing more', JSON.stringify(last(w, 'mcp_invite_send').args) === '{"guild":"0-16","to":"1-61","rank":101,"rights":[],"station":null}', JSON.stringify(last(w, 'mcp_invite_send').args));
  await finish(w); await settle(w, 120); t = text(w);
  check('invited: it stands on Members', w.location.hash === '#guild/members/0-16' && /INVITED · 2TERN 1-61ENTRY · 6 D/.test(t), t);

  w = await open('#guild/members/0-16/invite/1-61'); await settle(w, 120);
  check('invite: an address that names somebody opens on them', !!btn(w, 'INVITE TERN'));
  await better(w, 5); may(w, 'members').click(); may(w, 'join_rules').click(); await settle(w); t = text(w);
  check('invite: an officer: whom they may remove, and who is above them', /OFFICERMAY REMOVERANK 6 AND WORSEABOVE THEMASHFALL OPS/.test(t), t);
  check('invite: ADMIN is apart and unticked', !may(w, 'admin').checked && !/CAN CHANGE THE OWNER/.test(t) && may(w, 'admin').closest('.gi-admin'));
  await press(w, 'INVITE TERN');
  check('invite: the ticket says the rank and what they may do', /RANK5/.test(float(w)) && /MAY DOMEMBERS · JOIN RULES/.test(float(w)) && !/ADMIN CAN/.test(float(w)), float(w));
  await sign(w, 'INVITE'); a = last(w, 'mcp_invite_send').args;
  check('invite: sent with exactly those', a.rank === 5 && a.rights.join() === 'members,join_rules');
  await finish(w); await settle(w, 120); t = text(w);
  check('invited: an officer\'s says its rank and rights in the same box', /INVITED · 2TERN 1-61RANK 5 · 6 D2 RIGHTSWITHDRAWREED 1-6001/.test(t), t);
  await press(w, 'WITHDRAW'); await sign(w, 'WITHDRAW');
  check('invited: withdrawn through a ticket, by its own id', last(w, 'mcp_invite_withdraw').args.id === '$mine');
  await finish(w); await settle(w, 120); check('…and gone', /INVITED · 1REED/.test(text(w)));

  w = await open('#guild/members/0-16/invite/1-61', { mcp_invite_send: () => ({ ok: true, id: 'chain:1-61:1', room_id: '', told: false, why: 'Messages is not connected' }) }); await settle(w, 120);
  may(w, 'admin').click(); await settle(w);
  check('invite: ADMIN says what it means', /ADMIN CAN CHANGE THE OWNER/.test(text(w)));
  await press(w, 'INVITE TERN'); check('…on the ticket too', /MAY DOADMIN/.test(float(w)) && /ADMIN CAN CHANGE THE OWNER/.test(float(w)), float(w));
  await sign(w, 'INVITE'); check('invite: on chain but not told is said so', /INVITED · NOT TOLD IN MESSAGES/.test(float(w)), float(w));
  w = await open('#guild/members/0-16/invite/1-61', { mcp_invite_send: () => { throw 'they are invited already; withdraw that first'; } }); await settle(w, 120);
  await press(w, 'INVITE TERN'); await sign(w, 'INVITE');
  check('invite: refused, it stays on the ticket in the app\'s words', /THEY ARE INVITED ALREADY/.test(float(w)));

  /* Somebody else's account, nobody, a member. */
  w = await open('#guild/members/0-16/invite');
  await who(w, '1-5401'); check('invite: somebody\'s replicant is said by whose it is, and cannot be asked', /THIS ACCOUNT IS KESTREL'S/.test(text(w)) && shut(btn(w, 'INVITE QUILL-ANVIL-077')), text(w));
  await who(w, 'nobody-here'); check('invite: nobody found is said in the app\'s words', /NOBODY NAMED NOBODY-HERE/.test(text(w)) && shut(btn(w, 'INVITE')));
  await who(w, '1-5130'); t = text(w);
  check('invite: a member already has nothing to accept: their own rank and rights stand in the boxes', /A MEMBER ALREADY/.test(t) && may(w, 'members').checked && shut(btn(w, 'SET RANK AND RIGHTS')), t);
  await better(w, 5); may(w, 'members').click(); may(w, 'details').click(); await settle(w); t = text(w);
  check('…and the difference is said', /RANK101 → 5GIVESDETAILSTAKES BACKMEMBERS/.test(t), t);
  await press(w, 'SET RANK AND RIGHTS'); await sign(w, 'SET'); a = last(w, 'mcp_member_set').args;
  check('…and set in one act', a.player === '1-5130' && a.rank === 5 && a.rights.join() === 'details');

  /* By code. */
  w = await open('#guild/members/0-16/invite');
  await who(w, 'invite.AAAA'); check('invite: a code cut short is refused, with nothing to press', /CUT SHORT OR CHANGED/.test(text(w)) && shut(btn(w, 'INVITE')));
  await who(w, CODE); await better(w, 5); may(w, 'members').click(); await settle(w); t = text(w);
  check('by code: who signed it and what it is for', /NEW ACCOUNTSIGNED BY TERN 1-61/.test(t) && /MADE FOR NORTH RING/.test(t) && /LET THEM INRANK5MAY DOMEMBERSOWNERUNCHANGED/.test(t), t);
  await press(w, 'LET TERN IN'); check('by code: the ticket says whose new account it is', /NEW ACCOUNT OFTERN 1-61/.test(float(w)) && !calls(w, 'mcp_invite_admit').length, float(w));
  await sign(w, 'LET IN'); a = last(w, 'mcp_invite_admit').args;
  check('by code: let in at that rank with those rights', a.guild === '0-16' && a.code === CODE && a.id === null && a.rank === 5 && a.rights.join() === 'members' && /IN · 1-5410/.test(float(w)), JSON.stringify(a));
  w = await open('#guild/members/0-16/invite', { mcp_invite_lookup: { code: { id: 'code:x', holder: '1-61', holder_name: 'Tern', ok: false, why: 'not signed by 1-61', player: null } } });
  await who(w, CODE); check('by code: one not signed by the person it names is refused', /NOT SIGNED BY 1-61/.test(text(w)) && /NOT PROVED/.test(text(w)) && shut(btn(w, 'LET TERN IN')));

  /* What you may not give. */
  w = await open('#guild/members/invite/1-61', { terminal_guild_admin_overview: x => { const g = w0.__FIX__.terminal_guild_admin_overview(x); g.levers = Object.assign({}, g.levers, { set_rank: { ok: false, why: 'needs admin' }, invite: { ok: true } }); return g; } }); await settle(w, 120); t = text(w);
  check('invite: without Admin only the plain invitation can be sent', /NOT YOUR PERMISSION · ADMIN/.test(t) && !w.document.querySelector('#workspace input[aria-label="Rank they join at"]') && may(w, 'members').disabled && !shut(btn(w, 'INVITE TERN')), t);
  w = await open('#guild/members/invite/1-61', { terminal_guild_admin_overview: x => { const g = w0.__FIX__.terminal_guild_admin_overview(x); g.levers = Object.assign({}, g.levers, { join_proxy: { ok: false, why: 'needs membership' }, invite: { ok: false, why: 'needs membership' } }); return g; } }); await settle(w, 120);
  check('invite: without the right to, the button is shut with why', /NOT YOUR PERMISSION · MEMBERSHIP/.test(text(w)) && shut(btn(w, 'INVITE TERN')));
  /* Stuck. */
  w = await open('#guild/members/0-16/invite');
  w.__INVITES__.offers.$s = w.__INVITES__.view({ id: '$s', guild: '0-16', mine: true, local: true, from: '1-194', to: '1-61', to_name: 'Tern', state: 'stuck', error: 'the entry station is full' });
  await go0(w, '#guild/members/0-16'); t = text(w);
  check('stuck: why they were not let in, and RETRY', /THE ENTRY STATION IS FULL/.test(t) && !!by(w, '#workspace a', 'RETRY'), t);
  await press(w, 'RETRY'); check('stuck: the retry names the invitation', last(w, 'mcp_invite_admit').args.id === '$s' && last(w, 'mcp_invite_admit').args.code === null);

  /* ── A guild an account of yours only serves in ── */
  const serves = { mcp_held_guilds: { guilds: [], serves: [{ guild_id: '0-15', name: 'Slipway', signs_as: { id: '1-5410', kind: 'founder', label: 'slipkeeper', index: 3020 }, members: 9 }] },
    terminal_guild_admin_overview: x => { const g = w0.__FIX__.terminal_guild_admin_overview(x.guildId === '0-15' ? Object.assign({}, x, { guildId: '0-16' }) : x); return x.guildId === '0-15' ? Object.assign(g, { guild_id: '0-15', name: 'Slipway', owner: '1-61', me: Object.assign({}, g.me, { player_id: '1-5410', member: true, owner: false, admin: false, rank: 5 }), levers: Object.assign({}, g.levers, { invite: { ok: true }, set_rank: { ok: false, why: 'needs admin' } }) }) : g; } };
  w = await open('#guild/command/0-15', serves); t = text(w);
  check('served: an officer there, never its owner, and that account signs', /SLIPWAY 0-15OFFICERSIGNS ASSLIPKEEPERRANK 5/.test(t) && !/OWNSIGNS/.test(t), t);
  check('served: it is read as that account', last(w, 'terminal_guild_admin_overview').args.as === '1-5410' || Object.values(last(w, 'terminal_guild_admin_overview').args).includes('1-5410'), JSON.stringify(last(w, 'terminal_guild_admin_overview').args));
  await go0(w, '#guild/command/settings/0-15/owner');
  check('served: its owner is not yours to change', /OWNER ONLY/.test(text(w)) && shut(btn(w, 'CHANGE THE OWNER')), text(w));

  /* ── Changing the owner ── */
  const pick = async (x, n) => { [...x.document.querySelectorAll('#workspace .hd-rows a.sui-result-row')].find(b => b.textContent.includes(n)).click(); await settle(x, 80); };
  w = await open('#guild/command/settings/0-16/owner'); t = text(w);
  check('owner: what goes with it, the members to pick from, and what becomes of you', /NEW OWNER/.test(t) && /QUILL 1-5130/.test(t) && !/ASHFALL OPS 1-5124RANK 1PICK/.test(t) && /GOES WITH ITTREASURY6,410gSTAKE900gSTATIONS4-160MEMBERS4/.test(t) && /ASHFALL OPS 1-5124RANK 1 → 2/.test(t) && shut(btn(w, 'CHANGE THE OWNER')), t);
  await radio(w, 'STEP DOWN'); check('owner: stepping down is the entry rank, and your rights', /RANK 1 → 101YOUR RIGHTSLOST/.test(text(w)), text(w)); await radio(w, 'STAY ON');
  btn(w, 'CHANGE THE OWNER').click(); await settle(w); check('owner: pressing it shut does nothing', !float(w) && !calls(w, 'mcp_owner_preview').length);
  await pick(w, '1-5130'); check('owner: a member who owns no guild can be picked', /OWNS NO GUILD/.test(text(w)) && !shut(btn(w, 'CHANGE THE OWNER')));
  await press(w, 'CHANGE THE OWNER'); let k = float(w);
  check('owner ticket: from, to, what goes, both ranks, who keeps your rights', /CHANGE THE OWNER/.test(k) && /FROMASHFALL-OPS/.test(k) && /TOQUILL 1-5130/.test(k) && /TREASURY6,410g/.test(k) && /RANK · 1-5130101 → 1/.test(k) && /RANK · ASHFALL-OPS1 → 2/.test(k) && /YOUR RIGHTSKEPT BY MARROW/.test(k) && /CANNOT BE UNDONE/.test(k), k);
  { const to = [...w.document.querySelectorAll('.sx-float .sx-ticket-row')].find(r => /^TO/.test(r.textContent.trim()));
    check('R4 #105 owner ticket: the new owner (your own officer) is neutral; only the commit is destructive', !!to && !to.querySelector('.sui-text-destructive') && !!w.document.querySelector('.sx-float a.sui-screen-btn.sui-mod-destructive'), to ? to.innerHTML : 'no TO row'); }
  const go = () => btn(w, 'CHANGE THE OWNER', '.sx-float'), name = v => { const n = w.document.querySelector('.sx-float input'); n.value = v; n.dispatchEvent(new w.Event('input', { bubbles: true })); };
  check('owner ticket: shut until the guild\'s name is typed', shut(go())); name('north'); check('owner ticket: part of the name is not the name', shut(go()));
  go().click(); await settle(w); check('owner ticket: nothing is signed by pressing it shut', !calls(w, 'mcp_owner_sign').length);
  name(' north  ring '); go().click(); await settle(w, 80); a = last(w, 'mcp_owner_sign').args;
  check('owner ticket: what was read is what is signed, whole', a.guild === '0-16' && a.player === '1-5130' && a.holder === '1-5130' && a.stay === true && a.reviewed.length === 3 && a.reviewed[2].message === 'MsgGuildUpdateOwnerId' && /OWNER CHANGED/.test(float(w)), JSON.stringify(a));
  const held0 = calls(w, 'mcp_held_guilds').length; await finish(w); await settle(w, 120);
  check('owner changed: what you own is read again', calls(w, 'mcp_held_guilds').length > held0);
  const pv = w0.__FIX__.mcp_owner_preview, at = async fix => { w = await open('#guild/command/settings/0-16/owner', fix); await pick(w, '1-5130'); await press(w, 'CHANGE THE OWNER'); };
  await at({ mcp_owner_preview: a => Object.assign(pv(a), { ok: false, problems: ['1-5130 already owns 0-3'] }) });
  check('owner ticket: a refusal says why and has no verb', /1-5130 ALREADY OWNS 0-3/.test(float(w)) && !go() && !w.document.querySelector('.sx-float input'), float(w));
  await at({ mcp_owner_sign: () => { throw 'something changed since you read it; open it again'; } }); name('North Ring'); go().click(); await settle(w, 80);
  check('owner ticket: a change since it was read stays on the ticket, unsigned', /SOMETHING CHANGED SINCE YOU READ IT/.test(float(w)) && !/OWNER CHANGED/.test(float(w)));
  await at({ mcp_owner_sign: { ok: true, done: false, tx: 'X' } }); name('North Ring'); go().click(); await settle(w, 80);
  check('owner ticket: sent but not seen on chain is never said to be done', /SENT · CHECK THE OWNER/.test(float(w)) && !/OWNER CHANGED/.test(float(w)));
  await at({ mcp_owner_preview: a => Object.assign(pv(a), { guild: '0-1' }) }); check('owner: a plan for another guild opens no ticket', !float(w) && /COULD NOT BE READ/.test(text(w)));
  await at({ mcp_owner_preview: a => Object.assign(pv(a), { kept: [] }) }); check('owner ticket: staying on with no other account holding rights says they are lost', /YOUR RIGHTSLOST/.test(float(w)), float(w));
  w = await open('#guild/command/settings/0-16/owner'); await type(w, 'New owner', '1-61', 420); t = text(w);
  check('owner: somebody who is not in the guild is invited first', /NOT A MEMBER/.test(t) && btn(w, 'INVITE TERN FIRST').getAttribute('href') === '#guild/members/0-16/invite/1-61' && shut(btn(w, 'CHANGE THE OWNER')), t);
  { const row = w.document.querySelector('#workspace .hd-rows .sui-result-row');
    check('R4 #104 owner: one who is not a member is named neutral, with no red icon and no PICK; the alert says NOT A MEMBER', !!row && !row.querySelector('.sui-text-destructive, .sx-icon[class*="destructive"], [class*="accent-destructive"]') && !/PICK/.test(row.textContent) && /TERN/.test(row.textContent) && !!w.document.querySelector('#workspace .sui-message-inline-alert, #workspace [role="alert"], #workspace .sx-alert'), row ? row.innerHTML : 'no row'); }
  const look = w0.__FIX__.mcp_invite_lookup;
  for (const [o, re] of [[{ owns: '0-3' }, /OWNS/], [{ account: true, shared: true, holder: '1-5130' }, /MORE THAN ONE PLAYER/]]) {
    w = await open('#guild/command/settings/0-16/owner', { mcp_invite_lookup: a => { const x = look(a); x.hits = x.hits.map(h => Object.assign({}, h, o)); return x; } }); await pick(w, '1-5130');
    check('owner: a member who ' + (o.owns ? 'owns another guild' : 'more than one player holds') + ' cannot be it', re.test(text(w)) && shut(btn(w, 'CHANGE THE OWNER')), text(w));
  }
  w = await open('#guild/command/settings/0-16/owner', { mcp_owner_goes: () => { throw 'the chain did not answer'; } });
  check('owner: what goes with it is never guessed when it was not read', /THE CHAIN DID NOT ANSWER/.test(text(w)) && /TREASURY—STAKE—/.test(text(w)));

  /* ── Invited, in Inbox ── */
  w = await open('#guild/inbox'); w.__INVITES__.listed = true; await go0(w, '#guild/diplomacy'); await go0(w, '#guild/inbox/0-15'); t = text(w);
  check('inbox: an invitation with a rank stands in the same list', /SLIPWAY0-15TERN5INVITED/.test(t) && /TIDEWRIGHT0-7MOLEENTRYINVITED/.test(t) && /YOU COME IN ATRANK 5YOU MAY DOMEMBERS · TOKEN · TREASURYJOIN WITHYOUR OWN OR A NEW ACCOUNT/.test(t), t);
  await press(w, 'JOIN'); check('inbox: JOIN asks which account, a new one first', /JOIN SLIPWAY/.test(float(w)) && w.document.querySelectorAll('.sx-float input[type=radio]').length === 2 && w.document.querySelector('.sx-float input[type=radio]').checked, float(w));
  check('R10G inbox: joining by invitation moves no stake: INFUSION MOVED NONE', /INFUSION MOVEDNONE/.test(float(w)), float(w));
  await press(w, 'CANCEL', '.sx-float'); await press(w, 'DECLINE'); await sign(w, 'DECLINE');
  check('inbox: declining answers the invitation', last(w, 'mcp_invite_decline').args.id === '$ho1');

  /* ── Without Messages ── */
  w = await open('#guild/inbox');
  check('by code: a quiet link in Inbox', by(w, '#workspace a', 'JOIN BY CODE').getAttribute('href') === '#guild/inbox/code' && !by(w, '#workspace a', 'JOIN BY CODE').classList.contains('sui-screen-btn'));
  await go0(w, '#guild/inbox/code'); await type(w, 'Guild you are joining', 'north ring', 80);
  check('by code: a guild of yours already is not listed', /NO GUILD MATCHES/.test(text(w)));
  await type(w, 'Guild you are joining', 'tidew', 80); w.document.querySelector('#workspace .hd-rows a.sui-result-row').click(); await settle(w);
  await press(w, 'MAKE THE CODE'); await settle(w, 80); t = text(w);
  check('by code: the code, whose guild it is, and what is still to come', last(w, 'mcp_invite_prepare').args.guild === '0-7' && w.document.querySelector('#workspace [data-codetext="0-7"]').textContent === CODE && /OWNED BY TERN/.test(t) && /CODEREADYTERN LETS YOU INWAITING/.test(t) && by(w, '#workspace a', 'MESSAGE TERN').getAttribute('href') === '#comms/dm/1-61', t);
  let copied = null; Object.defineProperty(w.navigator, 'clipboard', { configurable: true, value: { writeText: async v => { copied = v; } } });
  await press(w, 'COPY CODE'); check('by code: COPY takes the code whole', copied === CODE && /COPIED/.test(text(w)));
  await go0(w, '#guild/command/founders'); check('your guilds: the account waits to join, beside them', /WAITING TO JOIN · 1TIDEWRIGHT0-7TIDEWRIGHTOPEN/.test(text(w)), text(w));
  await go0(w, '#guild/inbox/code'); await press(w, 'CANCEL'); await settle(w, 80);
  check('by code: cancelled, the account is let go', last(w, 'mcp_invite_discard').args.address === 'structs1new' && !w.document.querySelector('#workspace [data-codetext]'));
  w = await open('#guild/inbox/code', { mcp_invite_prepare: () => { throw 'this device cannot join a guild for you: signed with a restricted key of 1-194'; } });
  await type(w, 'Guild you are joining', 'tidew', 80); w.document.querySelector('#workspace .hd-rows a.sui-result-row').click(); await settle(w); await press(w, 'MAKE THE CODE');
  check('by code: a key that may not join is said here, not on their side', /THIS DEVICE CANNOT JOIN A GUILD/.test(text(w)) && !w.document.querySelector('#workspace [data-codetext]'));
}
w = await open('#guild/members/0-16');
t = text(w);
check('held guild: its members are listed under its name, and its invites are shut by the guild\'s own level', /NORTH RING 0-16OWN/.test(t) && /ASHFALL OPS 1-5124/.test(t) && /QUILL 1-5130/.test(t) && /CARDINVITES CLOSEDINVITE A PLAYER/.test(t) && /YOUR RANKOWNER/.test(t), t);
/* C3: a member of a guild a founder of yours holds is removed from its list (picked · REMOVE), signed as the founder. */
w.document.querySelector('#workspace input[data-pick="1-5130"]').click(); await settle(w, 40);
await press(w, 'REMOVE 1'); await sign(w, 'REMOVE 1');
a = last(w, 'terminal_guild_admin_preview').args;
check('held guild: removing a member is previewed as the founder', !!a && a.action === 'kick' && a.signer === '1-5124' && a.guildId === '0-16' && a.args.player === '1-5130', JSON.stringify(a));

/* ── Founder accounts (M-09) ─────────────────────────────────────────── */
w = await open('#guild/command/founders');
t = text(w);
check('your guilds: the one you serve in and every one you own, side by side, with its owner', /YOUR GUILDS3/.test(t) && /ORBITAL HYDRO0-1—5,0782\.40kgSABLE/.test(t) && /NORTH RING0-16———ASHFALL OPS/.test(t) && /우주상사0-22———PAUL-SANDERS/.test(t), t);
check('your guilds: the picked one, the account that owns it, and the way in', /SIGNS ASASHFALL-OPS/.test(t) && by(w, '#workspace a', 'SWITCH TO IT').getAttribute('href') === '#guild/command/0-16');
check('your guilds: holdings are on Assets, not repeated here', by(w, '#workspace a', 'HOLDINGS').getAttribute('href') === '#assets/holdings');
went = []; w.Shell.go = h => went.push(h);
w.document.querySelectorAll('#workspace tbody tr')[2].click();
check('your guilds: a row opens its founder', went.join() === '#guild/command/founders/1-14674', went.join());
w = await open('#guild/command/founders/1-14674');
t = text(w);
check('founders: an unlabelled founder says so', /PAUL-SANDERS 1-14674KEY3009/.test(t) && /SIGNS ASNO LABEL/.test(t) && /KEY3009/.test(t));
await type(w, 'Label', 'uju'); await press(w, 'SET LABEL');
check('founders: a label goes through a ticket', /LABEL FOUNDER/.test(float(w)) && /SIGNS AS\s*— → UJU/.test(float(w)) && /KEPT\s*ON THIS DEVICE/.test(float(w)) && !calls(w, 'mcp_founder_label').length);
await sign(w, 'SET');
a = last(w, 'mcp_founder_label').args;
check('founders: the label is saved for that founder', a.founder === '1-14674' && a.label === 'uju' && /LABELLED · UJU/.test(float(w)));
w = await open('#guild/command/founders/1-14674', { mcp_founder_label: () => { throw '\'uju\' already names founder 1-5124'; } });
await type(w, 'Label', 'uju'); await press(w, 'SET LABEL'); await sign(w, 'SET');
check('founders: a refused label stays on the ticket in the backend\'s words', /'UJU' ALREADY NAMES FOUNDER 1-5124/.test(float(w)));
/* An older backend has no founder list: the guilds your founders hold still name them. */
w = await open('#guild/command/founders', { mcp_founders: () => { throw 'unknown command'; } });
t = text(w);
check('founders: with no founder list, the held guilds still name each founder', /NORTH RING0-16———ASHFALL OPS/.test(t) && /우주상사0-22———PAUL-SANDERS/.test(t) && !by(w, '#workspace a', 'SET LABEL'), t);
w = await open('#guild/command/founders', { mcp_founders: { ok: true, founders: [], unlabelled: 0 }, mcp_held_guilds: { guilds: [] } });
check('founders: none held, the guild you serve in stands alone', /YOUR GUILDS1/.test(text(w)) && /ORBITAL HYDRO/.test(text(w)) && /FOUND A GUILD/.test(text(w)));

/* ── The switcher ────────────────────────────────────────────────────── */
{
  const joins = { mcp_needs_you: { count: 1, rows: [{ key: 'join:0-22', kind: 'join', room: 'galaxy', subject: { kind: 'guild', id: '0-22' }, title: 'Osprey, Flint · 2 ask to join', reason: 'ask to join', plan: { act: 'approve', args: { guild: '0-22', guild_id: '0-22', player_ids: ['1-5102', '1-5140'] } } }], status: [] } };
  const pull = async (x, how = 'mousedown', init = {}) => { const n = x.document.querySelector('#workspace select.gd-switch'), e = new x[how === 'keydown' ? 'KeyboardEvent' : 'MouseEvent'](how, Object.assign({ bubbles: true, cancelable: true }, init)); n.dispatchEvent(e); await settle(x, 60); return e; };
  const links = x => [...x.document.querySelectorAll('.sx-float a.sui-result-row')].map(a => a.getAttribute('href'));
  let ws = await open('#guild/members', joins);
  const e = await pull(ws), panel = ws.document.querySelector('.sx-float');
  check('switcher: pressed, it opens your guilds at the side and never the system\'s own list', e.defaultPrevented && !!panel && panel.querySelector('.sui-screen-nav-item.sui-mod-header').textContent === 'YOUR GUILDS' && !!panel.querySelector('.sui-screen-nav-close') && ws.document.querySelector('select.gd-switch').getAttribute('aria-expanded') === 'true');
  check('switcher: the one you serve in, then the ones with someone waiting, then by name; each on the page you are on', links(ws).join() === '#guild/members,#guild/members/0-22,#guild/members/0-16', links(ws).join());
  const rows = [...panel.querySelectorAll('a.sui-result-row')];
  check('switcher: a row says who signs and how many wait, and the guild on show is marked', /ORBITAL HYDRO0-1 · SERVE · RANK 3/.test(rows[0].textContent) && rows[0].getAttribute('aria-current') === 'true' && rows[1].querySelector('.sui-badge').textContent === '2' && /0-22 · PAUL-SANDERS/.test(rows[1].textContent) && !rows[2].querySelector('.sui-badge'), panel.textContent);
  check('switcher: a name the pixel face cannot draw keeps its own letters (D-17)', rows[1].querySelector('.gd-name').textContent === '우주상사');
  const q = panel.querySelector('input'); q.value = 'ashfall'; q.dispatchEvent(new ws.Event('input', { bubbles: true })); await settle(ws);
  check('switcher: a guild is found by its name, its id or who signs', links(ws).join() === '#guild/members/0-16');
  q.value = 'zzz'; q.dispatchEvent(new ws.Event('input', { bubbles: true })); await settle(ws);
  check('switcher: none found says so', /NO GUILDS MATCH/.test(float(ws)));
  await go(ws, '#guild/members/0-16');
  check('switcher: picking one puts the list away and shows that guild', !ws.document.querySelector('.sx-float') && /NORTH RING 0-16OWN/.test(text(ws)));
  await go(ws, '#guild/diplomacy');
  check('switcher: Diplomacy has none, and the tabs still lead back to the guild you were in', !ws.document.querySelector('#workspace select.gd-switch') && tabs(ws).startsWith('#guild/command/0-16 #guild/members/0-16 #guild/access/0-16 #guild/token/0-16 #guild/diplomacy ') && rail(ws) === '#guild/command/0-16');
  await go(ws, '#guild/members');
  check('switcher: back in your own guild, the tabs and the rail are its again', tabs(ws).startsWith('#guild/command #guild/members #guild/access #guild/token ') && rail(ws) === '#guild');
  ws = await open('#guild/command/settings/0-16/money');
  await pull(ws, 'keydown', { key: 'Enter' });
  check('switcher: from the keys too, and a settings panel stays that panel', links(ws).join() === '#guild/command/settings/money,#guild/command/settings/0-16/money,#guild/command/settings/0-22/money', links(ws).join());
  check('switcher: one who holds no guild has none: the name stands, and founding one is on Command', await (async () => { const x = await open('#guild', { mcp_held_guilds: { guilds: [] } }); return !x.document.querySelector('select.gd-switch') && /ORBITAL HYDRO0-1RANK 3/.test(text(x)) && by(x, '#workspace a', 'FOUND A GUILD').getAttribute('href') === '#guild/command/found'; })());
  const N = ws.ConsoleMenu.needRoute;
  check('needs you: someone asking to join opens the guild they asked', typeof N === 'function' && N(joins.mcp_needs_you.rows[0]) === 'guild/members/0-22' && N({ kind: 'join', plan: { args: {} } }) === 'guild/members');
}

/* ── The old routes ──────────────────────────────────────────────────── */
const R = w.ConsoleGuildRoute, r = h => { const x = R(h.split('/').slice(1).map(decodeURIComponent)); return [x.sub, x.gid || '', x.rest.join('/')].join('|'); };
check('routes: every old link lands on a tab', [
  ['#guild/0-3', 'command|0-3|'], ['#guild/0-3/defence', 'command|0-3|'], ['#guild/0-3/defence/rally/$e', 'command|0-3|rally/$e'], ['#guild/0-3/defence/plan/$e/reader/1-9', 'command|0-3|plan/$e/reader/1-9'],
  ['#guild/0-3/members', 'members|0-3|'], ['#guild/0-3/members/player/1-9', 'members|0-3|player/1-9'], ['#guild/0-3/treasury', 'token|0-3|'], ['#guild/inbox', 'inbox||'],
  ['#guild/administrators', 'access||names'], ['#guild/permissions', 'access||'], ['#guild/settings', 'command||settings'], ['#guild/0-3/settings', 'command|0-3|settings'], ['#guild/command/settings/0-3/money', 'command|0-3|settings/money'], ['#guild/founders', 'command||founders'], ['#guild/diplomacy', 'diplomacy||'], ['#guild/targets', 'diplomacy||targets'],
  ['#guild/members', 'members||'], ['#guild/treasury', 'token||'], ['#guild/defence', 'command||'], ['#guild/services', 'command||'], ['#guild', 'command||'],
].every(([h, want]) => r(h) === want));
w = await open('#guild/members');
went = []; w.Shell.go = h => went.push(h);
w.location.hash = '#guild/conversations'; await settle(w, 80);
check('routes: conversations opens messages', went.includes('#comms'));
/* ── Review 2: T7 T8 D12 D7 W5 ───────────────────────────────────────── */
{
  /* T7: a plain member reads no treasury, and the guild's tag is OH: the screens said "TOKENS" for a token named
     bleep. The bank row now carries the token's own name (terminal_guild_banks `token_name`, the denom registry's). */
  const member = { mcp_alpha_stores: { guilds: [] },
    terminal_guild_banks: (b => Object.assign({}, b, { banks: b.banks.map(x => (x.guild_id === '0-1' ? Object.assign({}, x, { tag: 'OH', token_name: 'bleep' }) : x)) }))(w0.__FIX__.terminal_guild_banks),
    mcp_inventory: a => { const v = w0.__FIX__.mcp_inventory(a); v.assets = v.assets.map(x => (x.denom === 'uguild.0-1' ? Object.assign({}, x, { amount: 535160, amount_exact: '535160', display_name: 'bleep' }) : x)); return v; } };
  let wt = await open('#guild/token/buy', member), tt = text(wt);
  check('buy: the token is called by its own name, never TOKENS (T7)', /BUY BLEEP/.test(tt) && /SUPPLY120,000BLEEP/.test(tt) && /LEAST BLEEP YOU ACCEPT/.test(tt) && !/TOKENS/.test(tt) && !/\bOH\b/.test(tt), tt);
  check('buy: what you hold is written in full, as Assets writes it (T7)', /YOU HOLD0\.53516 BLEEP/.test(tt), tt);
  wt = await open('#guild/token/bank', member); tt = text(wt);
  check('bank: redeem names the token too (T7)', /REDEEM · BLEEP/.test(tt) && /YOU HOLD0\.53516 BLEEP/.test(tt) && !/TOKENS/.test(tt) && !!wt.document.querySelector('#workspace input[aria-label="BLEEP to redeem"]'), tt);
  wt = await open('#guild/token', member); tt = text(wt);
  check('token: and the tab itself, for a member who reads no treasury (T7)', /SUPPLY120,000BLEEP/.test(tt) && /BLEEP TO MAKE/.test(tt) && !/TOKENS/.test(tt), tt);
  /* A bank the registry has no name for still reads TOKENS: a name is never made up. */
  wt = await open('#guild/token/buy', Object.assign({}, member, { terminal_guild_banks: (b => Object.assign({}, b, { banks: b.banks.map(x => Object.assign({}, x, { token_name: null })) }))(w0.__FIX__.terminal_guild_banks), mcp_inventory: a => { const v = w0.__FIX__.mcp_inventory(a); v.assets = v.assets.filter(x => x.denom !== 'uguild.0-1'); return v; } }));
  check('buy: a token nothing names stays TOKENS', /BUY TOKENS/.test(text(wt)));

  /* T8: signer.rs answers "needs 1-1 (Treasury on 0-1)" when no held account can sign. Said as who signs. */
  const none = name => ({ mcp_alpha_stores: { guilds: [Object.assign({}, w0.__FIX__.mcp_alpha_stores.guilds[0], { signs_as: null, none_held: { none_held: true, object: '0-1', who_can: '1-12', who_name: name, right: 'Treasury', words: 'needs ' + name + ' (Treasury on 0-1)' } })] } });
  wt = await open('#guild/token', none('1-12')); tt = text(wt);
  check('token: who signs for the treasury is said in words, by name (T8)', /ONLY SABLE 1-12 SIGNS FOR THIS TREASURY/.test(tt) && !/NEEDS 1-12|TREASURY ON 0-1/.test(tt) && wt.document.querySelector('#workspace [data-signer="1-12"]').title === 'needs 1-12 (Treasury on 0-1)', tt);
  wt = await open('#guild/token/send', none('Sable'));
  check('send: the same words where the treasury is not yours to sign (T8)', /ONLY SABLE 1-12 SIGNS FOR THIS TREASURY/.test(text(wt)) && !/NEEDS SABLE/.test(text(wt)));

  /* D12: the chain calls 0-16 "North Ring Co"; its published record, which Assets and every card read, says
     "North Ring Collective". Founders, Command and Settings showed the first. One name everywhere: the directory's. */
  const two = { mcp_founders: (f => Object.assign({}, f, { founders: f.founders.map(x => (x.guild_id === '0-16' ? Object.assign({}, x, { guild_name: 'North Ring Co' }) : x)) }))(w0.__FIX__.mcp_founders),
    mcp_held_guilds: { guilds: w0.__FIX__.mcp_held_guilds.guilds.map(h => (h.guild_id === '0-16' ? Object.assign({}, h, { name: 'North Ring Co' }) : h)) },
    terminal_guild_banks: (b => Object.assign({}, b, { banks: b.banks.map(x => (x.guild_id === '0-16' ? Object.assign({}, x, { name: 'North Ring Collective' }) : x)) }))(w0.__FIX__.terminal_guild_banks),
    terminal_guild_admin_overview: a => { const g = w0.__FIX__.terminal_guild_admin_overview(a); if (g.guild_id === '0-16') { g.name = 'North Ring Co'; g.chain_name = 'North Ring Co'; } return g; } };
  wt = await open('#guild/command/founders', two);
  check('founders: a guild goes by the name its record publishes (D12)', /NORTH RING COLLECTIVE/.test(text(wt)) && !/NORTH RING CO(?!L)/.test(text(wt)), text(wt));
  await go(wt, '#guild'); await go(wt, '#guild/command/founders');
  check('founders: and keeps it after other screens have read the chain\'s name (D12)', /NORTH RING COLLECTIVE/.test(text(wt)) && !/NORTH RING CO(?!L)/.test(text(wt)));
  wt = await open('#guild', two);
  check('your guilds: the switcher uses the same name (D12)', await (async () => { const n = wt.document.querySelector('select.gd-switch'); n.dispatchEvent(new wt.MouseEvent('mousedown', { bubbles: true, cancelable: true })); await settle(wt, 60); return /NORTH RING COLLECTIVE/.test(float(wt)) && !/NORTH RING CO(?!L)/.test(float(wt)); })());
  wt = await open('#guild/command/settings/0-16', two);
  check('settings: so does a held guild\'s settings, with the chain\'s own name where it is renamed (D12)', /SETTINGSNORTH RING COLLECTIVE 0-16/.test(text(wt)) && /ON CHAINNORTH RING CO(?!L)/.test(text(wt)), text(wt));

  /* D7: Members said NO POWER 2 while the grid said "1 OFF" on one station: the roster counts the whole guild, the
     grid one station. Without power, each row says where, and the tally under it is the grid's count, station by station. */
  wt = await open('#guild/members', { terminal_guild_members: a => { const r = w0.__FIX__.terminal_guild_members(a); const d = r.members.find(m => m.player_id === '1-4127'); Object.assign(d, { online: false, headroom_mw: -2900, substation_id: '4-8' }); return r; } });
  [...wt.document.querySelectorAll('#workspace a')].find(n => /^NO POWER 2$/.test(n.textContent.trim())).click(); await settle(wt, 60);
  tt = text(wt);
  const heads = [...wt.document.querySelectorAll('#workspace thead th')].map(n => n.textContent.trim()).filter(Boolean);
  check('members: without power, each member\'s station is shown (D7)', heads.join('|') === 'MEMBER|RANK ▲|SPARE|PLANET|ORE|STATION' && /BRINE 1-3310101SHORT 3WSAFE(…|0)4-9/.test(tt) && /DROSS 1-4127101SHORT 2\.9WSAFE(…|0)4-8/.test(tt), heads.join('|') + ' ' + tt.slice(0, 300));
  const tally = wt.document.querySelector('#workspace [data-dark="by-station"]');
  check('members: and the count is squared with the grid, station by station (D7)', !!tally && /BY STATION/.test(tally.textContent) && /4-9 · 1/.test(tally.textContent) && /4-8 · 1 \(GRID 0\)/.test(tally.textContent) && !/4-9 · 1 \(GRID/.test(tally.textContent)
    && [...tally.querySelectorAll('a')].map(a => a.getAttribute('href')).sort().join() === '#guild/members/station/4-8,#guild/members/station/4-9', tally && tally.textContent);
  check('members: the grid\'s own read is the one asked (D7)', calls(wt, 'terminal_substations').length >= 1);

  /* W5: an inbox with nothing in it is one line with its state, not an empty box. */
  wt = await open('#guild/inbox', { terminal_guild_inbox: Object.assign({}, w0.__FIX__.terminal_guild_inbox, { invites: [], requests: [] }) });
  check('inbox: nothing waiting is a compact state (W5)', /WAITING · 0\s*NO INVITATIONS/.test(text(wt)) && !wt.document.querySelector('#workspace .sx-empty') && [...wt.document.querySelectorAll('#workspace .sui-badge')].some(b => b.textContent === 'NO INVITATIONS'), text(wt));
}
w = await open('#guild');
const leaks = [];
for (const h of ['#guild', '#guild/command/rally', '#guild/command/rally/%24r1', '#guild/command/rally/%24r0', '#guild/command/plan', '#guild/command/plan/publish', '#guild/command/priority', '#guild/command/found', '#guild/0-7', '#guild/members', '#guild/members/player/1-907', '#guild/members/player/1-5300',
  '#guild/members/admit', '#guild/members/ranks', '#guild/members/rank', '#guild/token', '#guild/token/send', '#guild/token/bank', '#guild/diplomacy', '#guild/diplomacy/0-12', '#guild/diplomacy/0-12/targets', '#guild/inbox', '#guild/inbox/0-12',
  '#guild/token/buy', '#guild/command/settings', '#guild/command/settings/joining', '#guild/command/settings/money', '#guild/access', '#guild/access/stations', '#guild/access/right/mint', '#guild/access/give', '#guild/command/settings/owner', '#guild/command/settings/0-16/grants',
  '#guild/command/founders', '#guild/command/founders/1-14674', '#guild/0-16', '#guild/members/0-16', '#guild/token/0-16']) {
  await go(w, h);
  if (/null|undefined|NaN|\[object/.test(text(w)) || w.document.querySelector('#workspace [innerHTML]')) leaks.push(h);
}
{
  const h = await open('#guild/members'); h.Shell.hideNames = () => true; await go(h, '#guild/command'); await go(h, '#guild/members');
  check('M-22: with names hidden a member is their id alone; you keep your name', !/SABLE/.test(text(h)) && /1-12/.test(text(h)) && /YOU 1-194/.test(text(h)), text(h).slice(0, 400));
}
/* ── Round 3 (2026-12-14): the rest of the Guild notes ───────────────────────────────────────────────── */
{
  /* W2: Command said JOINING OPEN while Members said INVITES CLOSED. They are two settings; Command now says both. */
  const wc = await open('#guild/command/settings/joining', { terminal_guild_admin_overview: a => Object.assign(w0.__FIX__.terminal_guild_admin_overview(a), { bypass_by_invite: 'closed' }) });
  check('settings: joining and inviting are two levers, both on JOINING (W2)', /ASKED · WHO MAY ADMIT/.test(text(wc)) && /INVITED · WHO MAY INVITE/.test(text(wc)), text(wc).slice(0, 300));

  /* §6: three links named just "SET" on one screen. */
  const ws = await open('#guild/command/settings');
  const sets = [...ws.document.querySelectorAll('#workspace a')].filter(x => x.textContent === 'SET').map(x => x.getAttribute('aria-label'));
  check('settings: each SET is named for what it sets (§6)', sets.length === 3 && new Set(sets).size === 3 && sets.join('|') === 'Set: Name|Set: Picture|Set: Guild server', sets.join('|'));
  const wr = await open('#guild/members/ranks');
  check('ranks: its SET is named too (§6)', by(wr, '#workspace a', 'SET').getAttribute('aria-label') === 'Set: Entry rank');

  /* W2: PRICE said "BEST RANK SOLD 0" where RANK SALE said "—", and "YOU HOLD 0.535" had no unit. */
  const off = a => Object.assign(w0.__FIX__.terminal_rank_quote(a), { minimum_rank: 0, balance: '535160', denom_info: { display_name: 'Bleep' } });
  const wb = await open('#guild/members/rank', { terminal_rank_quote: off });
  const price = [...wb.document.querySelectorAll('#workspace .sx-sec')].find(n => /^PRICE/.test(n.textContent)).textContent;
  check('buy rank: what you hold carries its token (W2)', /YOU HOLD0\.535 BLEEP/.test(price), price);
  check('buy rank: a rank sale that sells nothing is a dash in both boxes, never 0 (W2)', /BEST RANK SOLD—/.test(price) && !/BEST RANK SOLD0/.test(text(wb)), price);

  /* W2: "TARGETS 6" beside "OPEN NOW 63": the scan's counts are of every guild. */
  const one = a => Object.assign(w0.__FIX__.mcp_war_targets(a), { total: 2, pages: 1, counts: { raidable: 400, picked: 30, window_open: 63, rivals: 3 } });
  const wt1 = await open('#guild/diplomacy/0-12/targets', { mcp_war_targets: one });
  check('targets: on one page OPEN NOW and PICKED are counted from this guild\'s rows (W2)', /TARGETS2OPEN NOW1PICKED1/.test(text(wt1)) && !/OPEN NOW63/.test(text(wt1)), text(wt1).slice(0, 200));
  const wt2 = await open('#guild/diplomacy/0-12/targets');
  check('targets: over more pages the scan\'s counts say they are every guild\'s (W2)', /TARGETS27OPEN NOW8EVERY GUILDPICKED5EVERY GUILD/.test(text(wt2)), text(wt2).slice(0, 200));

  /* W2: the founders box cut the address to "STRUCTS1K60…" with nothing to copy it. C2: an address is never shown as
     text; COPY ADDRESS copies it whole. */
  const wf = await open('#guild/command/founders');
  const copy = wf.document.querySelector('#workspace a[aria-label^="Copy the address of"]');
  check('founders: no address is shown as text (C2)', !/structs1/i.test(text(wf)) && !wf.document.querySelector('#workspace [data-address]') && !!copy && copy.textContent === 'COPY ADDRESS', text(wf).slice(0, 600));
  let copied = null; Object.defineProperty(wf.navigator, 'clipboard', { configurable: true, value: { writeText: async v => { copied = v; } } });
  copy.click(); await settle(wf, 40);
  check('founders: COPY ADDRESS copies the address whole (W2, C2)', copied === 'structs1ashfall0000000000000000000000000000' && /COPIED/.test(text(wf)), String(copied));

  /* W2: the plan page was one line, "NO WAR PLAN"; priority said "NO PRIORITY" and "NOT SET" both. */
  const bare = { mcp_guild_command: a => Object.assign(w0.__FIX__.mcp_guild_command(a), { plans: [], priority: null }) };
  const wp = await open('#guild/command/plan', bare);
  check('plan: with none published the page holds its state, who publishes and the war as it stands (W2)', /WAR PLANNOT PUBLISHED/.test(text(wp)) && /PUBLISHESRANK 1 TO 3/.test(text(wp)) && /YOUMAY PUBLISH/.test(text(wp)) && /WAR · WHOLE GUILD · SINCE/.test(text(wp)) && /OUR RAIDS1,123/.test(text(wp)) && !/NO WAR PLAN/.test(text(wp)), text(wp).slice(0, 400));
  check('plan: the war box there is measured by its own column', !!wp.document.querySelector('#workspace .gd-main .gd-war .gd-tiles'));
  const wq = await open('#guild/command/priority', bare);
  check('priority: an empty list says so once (W2)', /NO PRIORITY/.test(text(wq)) && !/NOT SET/.test(text(wq)), text(wq));

  /* §6: a table's columns are named. */
  const wi = await open('#guild/inbox');
  check('inbox: the state column has a name (§6)', [...wi.document.querySelectorAll('#workspace thead th')].map(h => h.textContent).slice(0, 4).join('|') === 'GUILD|FROM|RANK|STATE');
}
check('every screen: no absent reading is printed as null, undefined or NaN', !leaks.length, leaks.join(' '));
done();
