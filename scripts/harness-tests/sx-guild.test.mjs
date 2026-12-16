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
let t = text(w);
check('command: the five sub-tabs, command open', [...w.document.querySelectorAll('.sui-screen-nav-item')].map(a => a.textContent).join(' ') === 'COMMAND MEMBERS TOKEN DIPLOMACY INBOX' && tab(w) === 'COMMAND');
check('command: the guild, its size, your rank and how to join', /ORBITAL HYDRO 0-1RANK 35,078 MEMBERS/.test(t) && /MEMBERS5,078/.test(t) && /YOUR RANKRANK 3/.test(t) && /JOININGAPPLICATION/.test(t), t.slice(0, 300));
check('command: your guild\'s name is the switcher, and no card lists your guilds again', !!w.document.querySelector('#workspace select.gd-switch.sui-text-label') && !/YOUR GUILDS/.test(t) && !/FOUND A GUILD/.test(t));
/* D-17: the chain holds no name for the guild; the header is still name first, id once. */
check('command: the guild is named, never its id twice (D-17)', !/0-1\s*0-1/.test(t) && w.document.querySelector('#workspace [data-guild-head="0-1"] [data-guild-name]').textContent === 'ORBITAL HYDRO 0-1');
/* ── Review 2 on Command: L9 W5 D3 T12 ── */
{
  const name = w.document.querySelector('#workspace [data-guild-name="0-1"]'), head = name.parentElement;
  /* L9: the name was a 196px card's title ("ORBITAL HYD…"). It now heads the window, in a row of its own, and is never elided. */
  check('command: your own guild\'s name heads the window, whole (L9)', !name.classList.contains('el') && head.dataset.guildHead === '0-1' && !head.closest('.sx-sec') && !head.closest('.sx-grid') && name.title === 'Orbital Hydro 0-1');
  const war = [...w.document.querySelectorAll('#workspace .sx-sec')].find(n => /^WAR · /.test(n.textContent)), wt = war ? war.textContent.replace(/\s+/g, ' ') : '';
  /* W5: the guild's war story is on Command: stance, raids both ways, the ore tally, the last raid, the guilds fought. */
  check('command: the war is on Command: stances, raids and ore both ways (W5)', !!war && /RIVALS 1ALLIES 1PARTNERS 0UNDECLARED 4DIPLOMACY/.test(wt) && /OUR RAIDS1,123/.test(wt) && /THEIR RAIDS107/.test(wt) && /ORE TAKEN14,902/.test(wt) && /ORE LOST13,779/.test(wt) && !/ORE WE TOOK|ORE THEY TOOK|ORE TOOK/.test(wt), wt);
  check('command: the last raid, who it was with and its after-action (W5)', /LAST RAID2 MIN AGOON US BYCINDER WORKS/.test(wt) && by(w, '#workspace a', 'AFTER ACTION').getAttribute('href') === '#lab/history/raid/2-8812', wt);
  check('command: the guilds fought as a front line: rivals first, then by ore that changed hands (W5)', /AGAINSTSTANCEORE LOSTORE TAKENCINDER WORKS0-12RIVAL2,4101,912CELESTINE SLOTH SOCIETY0-31UNDECLARED10,98712,345DOCKSIDE0-9UNDECLARED377640/.test(wt) && war.querySelectorAll('tbody tr').length === 5, wt);
  /* D3: mcp_diplomacy counts every member of your guilds (diplomacy.rs), so the panel says whose raids these are. */
  /* D19 (round 3): the record starts 12.7 days back, inside the fourteen asked for: the tag says the day it starts, not "14 D". */
  const since = new Date(Date.now() - 12.7 * 86400000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toUpperCase();
  check('command: the raid counts say whose they are and what they cover (D3, D19)', wt.startsWith('WAR · WHOLE GUILD · SINCE ' + since) && !/14 D/.test(wt), wt.slice(0, 60));
  {
    /* Fix first 4 (round 3): at 1280×800 and beside the Messages dock the war tiles stood in a 230 px middle column and broke
       one character to a line; the AGAINST table lost its columns. The war box now runs the main column's width. */
    const cmd = w.document.querySelector('#workspace .sx-grid.gd-cmd'), main = cmd && cmd.children[1], tiles = war.querySelector('.sx-grid.gd-tiles'), css = readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8');
    check('command: two columns, and the war box is in the main one, not a third (Fix first 4)', !!cmd && cmd.style.gridTemplateColumns === '216px minmax(0, 1fr)' && cmd.children.length === 2 && main.contains(war) && !w.document.querySelector('#workspace .gd-command'), cmd && cmd.style.gridTemplateColumns);
    check('command: the four tallies are tiles of their own grid, which folds two by two and never breaks a figure (Fix first 4)', !!tiles && tiles.children.length === 4 && [...tiles.children].every(b => b.classList.contains('sx-stat'))
      && /\.gd-cmd > \.col, \.gd-main \{ container: gd-main \/ inline-size; \}/.test(css) && /@container gd-main \(max-width: 560px\) \{ \.sx-grid\.gd-tiles \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\) !important; \} \}/.test(css)
      && /\.gd-tiles > \.bx\.sx-stat > \.sui-text-display \{ white-space: nowrap; overflow-wrap: normal;/.test(css));
    const table = war.querySelector('.gd-wartable'), heads = [...table.querySelectorAll('thead th')].map(h => h.textContent), long = [...table.querySelectorAll('tbody th')].find(c => /CELESTINE/.test(c.textContent));
    check('command: AGAINST keeps its four columns; the longest guild name is read whole, not cut (Fix first 4)', heads.join('|') === 'AGAINST|STANCE|ORE LOST|ORE TAKEN' && !!long && !long.querySelector('.el') && /\.gd-wartable \.t th\[scope="row"\] \{ white-space: normal;/.test(css) && /\.gd-wartable \.t thead th:not\(:first-child\), \.gd-wartable \.t td \{ width: 1% !important; \}/.test(css) && /@container sx-room \(max-width: 760px\) \{ \.gd-wartable \.t thead th \{ white-space: normal;/.test(css), heads.join('|'));
    const link = long.querySelector('a');
    check('command: a row\'s name opens that guild (Fix first 4)', link.getAttribute('href') === '#guild/0-31' && link.getAttribute('aria-label') === 'Guild Celestine Sloth Society 0-31' && !table.querySelector('tbody tr[role="button"]'), link.getAttribute('href'));
    const hangul = [...table.querySelectorAll('tbody th')].find(c => /별빛상사/.test(c.textContent)), bare = [...table.querySelectorAll('tbody tr')].find(r => /^0-6/.test(r.textContent));
    check('command: a name in Hangul keeps its own letters in the table; a guild with no name anywhere is its id once', !!hangul && !!hangul.querySelector('.gd-name') && !!bare && bare.querySelector('a').getAttribute('href') === '#guild/0-6' && !/0-60-6/.test(bare.textContent));
    /* PANEL_AB B1.4: every stance read NEUTRAL while thousands of ore changed hands. A stance the record does not bear out is marked, as state. */
    const marks = [...table.querySelectorAll('.sui-badge[data-mismatch]')];
    check('command: a neutral stance with raids exchanged is UNDECLARED, counted in the stances line; a rival is not marked (B1.4)', marks.length === 4 && marks.every(b => b.textContent === 'UNDECLARED' && b.classList.contains('sui-mod-warning')) && /OUR RAIDS 1,081 · THEIR RAIDS 62/.test(marks[0].title)
      && [...war.querySelectorAll('.sui-badge')].some(b => b.textContent === 'UNDECLARED 4') && !/SHOULD|CONSIDER|\bDECLARE\b/.test(wt));
    check('command: the war box has room for twelve guilds before it points at Diplomacy (W12)', !/ALL \d+ GUILDS FOUGHT/.test(wt));
  }
  /* L10: a neutral guild is drawn plain; only a rival is an alarm. */
  check('command: a neutral guild is not warning-coloured (L10)', [...war.querySelectorAll('.sui-badge')].filter(b => b.textContent === 'NEUTRAL').every(b => !b.classList.contains('sui-mod-warning')) && [...war.querySelectorAll('.sui-badge')].some(b => b.textContent === 'RIVAL' && b.classList.contains('sui-mod-destructive')));
  /* T12: OPEN is a state here (a rally's badge); no link or button on Command is called OPEN. */
  check('command: OPEN is a state, never a link (T12)', ![...w.document.querySelectorAll('#workspace a')].some(a => a.textContent.trim() === 'OPEN') && !!by(w, '#workspace a', 'SEE RALLY') && /TARGETUNCLAIMED/.test(t));
}
check('command: the open rally with who is raided, by whom, and how many answered', /RALLY · MARROW'S PLANET · 2-8812/.test(t) && /MEMBERMARROW/.test(t) && /RAIDED BYKESTREL 1-2788/.test(t) && /ANSWERED\s*14/.test(t));
check('command: members under attack, the one with no rally offers one', /UNDER ATTACK · 2/.test(t) && /LORRAINE-HAMILTON\s*POST RALLY/.test(t) && /LORRAINE-HAMILTON'S PLANET\s*BY\s*GRELL 1-3004/.test(t) && w.document.querySelector('#workspace .gd-raid[data-raid="1-1560"] .sx-place').title === 'Lorraine-Hamilton\'s planet · 2-1560', t);
{
  /* Round 3, real shapes: a raided member with the longest callsign. "LORRAINE-HAMILTON'S PLANET 2-1560" and the raider ran out of the box
     into WAR PLAN when they shared one line. A raid is three lines that each wrap. */
  const raid = w.document.querySelector('#workspace .gd-raid[data-raid="1-1560"]'), css = readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8');
  check('command: a raid is who and the rally, where, by whom, on lines of their own that wrap', !!raid && raid.children.length === 3 && raid.children[0].classList.contains('sx-wrap') && raid.children[1].classList.contains('gd-place') && raid.children[2].classList.contains('sx-wrap') && !raid.querySelector('.el'), raid && raid.textContent);
  check('command: a planet\'s name is read whole and wraps in its box', /\.gd-place \{ flex-wrap: wrap;[^}]*max-width: 100%;/.test(css) && /\.gd-place > \.sx-place > \.sui-text-label:first-child[^{]*\{ white-space: normal; overflow: visible;/.test(css) && /\.ln:has\(\.gd-place\) \{ flex-wrap: wrap;/.test(css));
}
check('command: the war plan, who set it and what is still to adopt', /WAR PLAN · V3/.test(t) && /SET BYSABLE/.test(t) && /ADOPTED17/.test(t) && /ADOPT 2/.test(t) && /leave players under 1,000 ore/.test(t));
check('command: cluster priority in order', /1 · REFINETERN/.test(t) && /2 · MINEILEX/.test(t));
check('command: the rally carries the message icon', !!w.document.querySelector('#workspace a.door[aria-label^="Rally messages"]'));
await press(w, 'ANSWER');
check('command: answering opens a ticket and sends nothing yet', /ANSWER RALLY/.test(float(w)) && /CONTRIBUTING/.test(float(w)) && !calls(w, 'mcp_rally_answer').length);
await sign(w, 'ANSWER');
check('command: the answer is signed with the rally and the answer', JSON.stringify(last(w, 'mcp_rally_answer').args) === JSON.stringify({ eventId: '$r1', answer: ':contributing:', on: true }) && /ANSWER RECORDED/.test(float(w)));
const reads = calls(w, 'mcp_guild_command').length;
await finish(w);
check('command: after a write the room reads again', calls(w, 'mcp_guild_command').length > reads);

w = await open('#guild', { mcp_guild_command: () => { throw 'your guild is not read yet'; } });
check('command: a failed read shows the backend\'s words and a retry', /YOUR GUILD IS NOT READ YET/.test(text(w)) && !!by(w, '#workspace a', 'TRY AGAIN'));
w = await open('#guild', { terminal_guild_admin_overview: () => { throw 'you are not in a guild — name one'; } });
check('command: with no guild, the ways in', /NO GUILD/.test(text(w)) && /YOUR INVITATIONS/.test(text(w)) && /FOUND A GUILD/.test(text(w)));
w = await open('#guild', { mcp_guild_command: a => ({ guild: '0-1', tip: 1, draft: [], me: { player: '1-194', rank: 3, rights: { rally: true, direct: false, publish: false, set_ladder: false } }, ladder: { set_ladder: 1, rally: 5, direct: 3, publish: 3 }, owner: '1-12', rallies: [], rally_room_id: '!r', rally_user_id: '@u', priority: null, plans: [], log: [] }),
  terminal_guild_members: a => ({ guild_id: a.guildId, height: 1, members: [] }) });
/* W-13: a state in one word, not a sentence about what is missing. */
check('command: with nothing set, each panel shows its state (W-13)', /UNDER ATTACK · 0\s*ALL CLEAR/.test(text(w)) && /WAR PLAN\s*NOT PUBLISHED/.test(text(w)) && /CLUSTER PRIORITY\s*NOT SET/.test(text(w)) && !/NO RAIDS ON MEMBERS|NO WAR PLAN|NOTHING SET FIRST/.test(text(w)) && !/RALLY ·/.test(text(w))
  && [...w.document.querySelectorAll('#workspace .sui-badge')].map(b => b.textContent).join('|').includes('ALL CLEAR'), text(w));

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
check('PLANETS: a rally names the raider\'s home planet, the id beside it and on its title; the raided planet has no name and is its id', /THEIR HOMETESSALY GAMMA2-5851/.test(t) && /PLANET2-8812/.test(t) && /TARGET · TESSALY GAMMA · 2-5851/.test(t) && (pl => !!pl && pl.title === 'Tessaly Gamma · 2-5851' && pl.getAttribute('aria-label') === 'Dossier of Tessaly Gamma, planet 2-5851')(w.document.querySelector('#workspace .sx-place[data-planet="2-5851"]')) && !!w.document.querySelector('#workspace a[aria-label="Open Tessaly Gamma · 2-5851 on the map"]'), t);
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
await radio(w, 'RAID THEIR HOME'); await radio(w, 'ROOM AND MEMBER'); await type(w, 'Note', 'Grell is on Wren');
await press(w, 'POST RALLY');
check('post rally: the ticket shows the rally before it is posted', /POST RALLY/.test(float(w)) && /RAID · WATCH/.test(float(w)) && /ROOM AND MEMBER/.test(float(w)) && !calls(w, 'matrix_rally_post').length);
await sign(w, 'POST RALLY');
let a = last(w, 'matrix_rally_post').args;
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

/* ── Found a guild ───────────────────────────────────────────────────── */
w = await open('#guild/command/found');
check('found: starts with nothing to sign', /FOUND A GUILD/.test(text(w)) && /NAME THE GUILD/.test(text(w)) && by(w, '#workspace a', 'FOUND').hasAttribute('aria-disabled') && /YOU SERVE IN\s*ORBITAL HYDRO\s*0-1/.test(text(w)));
await type(w, 'Guild name', 'Dockside Union', 260); await radio(w, 'INVITE ONLY'); await settle(w, 260);
t = text(w);
check('found: the plan is the backend\'s: acts, cost, power', /ACTS5/.test(t) && /COST21\.12α/.test(t) && /POWER HELD1\.0KW/.test(t) && /EACH OF 5180W/.test(t) && /NO GUILD SERVER NAMED/.test(t), t);
a = last(w, 'terminal_found_plan_preview').args.choices;
check('found: the preview is asked with the choices', a.name === 'Dockside Union' && a.policy === 'invite' && a.members === 5);
await press(w, 'FOUND');
check('found: founding goes through a ticket', /FOUND A GUILD/.test(float(w)) && /INVITE ONLY/.test(float(w)) && /21\.12α/.test(float(w)) && !calls(w, 'terminal_found_plan_start').length);
await sign(w, 'FOUND');
check('found: the plan starts with the choices', last(w, 'terminal_found_plan_start').args.choices.name === 'Dockside Union' && /FOUNDING STARTED/.test(float(w)));
await finish(w);
t = text(w);
check('found: a running plan shows its acts and cannot be abandoned', /FOUNDING DOCKSIDE UNION/.test(t) && /RUNNING/.test(t) && /STAKE ALPHA FOR POWER/.test(t) && /FOUND THE GUILDPENDING/.test(t) && !by(w, '#workspace a', 'ABANDON'));
w = await open('#guild/command/found');
await type(w, 'Guild name', 'Poor Guild', 260);
check('found: a blocked plan says why and cannot be founded', /YOUR VAULT HOLDS 1\.2α; FOUNDING NEEDS 21\.12α/.test(text(w)) && by(w, '#workspace a', 'FOUND').hasAttribute('aria-disabled'));

/* ── A guild you do not serve in ─────────────────────────────────────── */
w = await open('#guild/0-7');
t = text(w);
check('visitor: another guild opens with what it is and the ways in', tab(w) === 'COMMAND' && /TIDEWRIGHT 0-7/.test(t) && /VISITOR/.test(t) && /MEMBERS1,204/.test(t) && /ASK TO JOIN/.test(t) && /RANK SALE IS CLOSED TO NON-MEMBERS/.test(t) && !calls(w, 'mcp_guild_command').length);
check('visitor: what joining does to your power', /YOUR POWER166W → 250W/.test(t) && /STATION4-70/.test(t));
check('visitor: a closed way in is disabled', by(w, '#workspace a', 'BUY A RANK').hasAttribute('aria-disabled'));
await press(w, 'ASK TO JOIN');
check('visitor: asking to join shows the backend preview', /ASK TO JOIN 0-7/i.test(float(w)) && last(w, 'terminal_guild_admin_preview').args.action === 'request');
await sign(w, 'ASK TO JOIN');
a = last(w, 'terminal_guild_admin').args;
check('visitor: the request is signed for that guild', a.guildId === '0-7' && a.action === 'request' && /SENT · A1B2C3D4E5F6/.test(float(w)));

/* ── Members ─────────────────────────────────────────────────────────── */
w = await open('#guild/members');
t = text(w);
check('members: the roster with rank, headroom and when last seen', /SABLE 1-12/.test(t) && /500W/.test(t) && /YOU 1-194/.test(t) && /1–12 OF 12/.test(t) && /ALL 12/.test(t) && /OFFICERS 6/.test(t) && /NO POWER 1/.test(t) && /RAIDED 2/.test(t), t.slice(0, 400));
check('members: each row carries the message icon', w.document.querySelectorAll('#workspace td.sx-door a.door:not(.sx-planet-door)').length === 12);
check('people rows: a member whose planet is known also carries the map door, before the message icon', (n => n > 0 && n <= 12)(w.document.querySelectorAll('#workspace td.sx-door a.sx-planet-door').length) && [...w.document.querySelectorAll('#workspace td.sx-door .sx-doors')].every(d => d.lastChild.matches('a.door:not(.sx-planet-door)')), w.document.querySelectorAll('#workspace td.sx-door a.sx-planet-door').length);
check('members: who is waiting, who is invited, and the rank rules', /WAITING · 2/.test(t) && /OSPREY 1-5102/.test(t) && /INVITED · 1/.test(t) && /REED 1-6001/.test(t) && /RALLYRANK 1–5/.test(t) && /ENTRY RANK101/.test(t) && !/null|undefined/.test(t));
check('members: an unread member draws dashes', /PELL 1-5300———/.test(text(w)), text(w).slice(0, 300));
/* T-07/T-09: how long a member has been quiet is a count of blocks, in full: no "BL", no "31K". */
/* §9 T-09: "QUIET BLOCKS 63,457" read as a count. Round 3 (T3: "QUIET FOR 3,322,867 BLOCKS"): the roster now says how long a block is
   (`block_secs`), so the age is written the one way time is; a roster without it keeps the blocks in full (the 5,078-row case below). */
check('members: quiet is a length of time where the roster carries the block time (T3)', /BRINE 1-3310101SHORT 3W2 D/.test(t) && /HALCYON 1-4551015W10 D/.test(t) && !/BLOCKS/.test(t) && /SABLE 1-121500WNOW/.test(t) && !/QUIET BLOCKS/.test(t) && /QUIET FOR/.test(t), t.slice(0, 600));
/* W2 "1-1 SPARE -25W": a member drawing more than they have is SHORT by the difference, never a negative spare. */
check('members: no spare is ever negative: short says by how much', ![...w.document.querySelectorAll('#workspace tbody td[data-col="SPARE"]')].some(c => /^[-−]/.test(c.textContent.trim())) && /SHORT 3W/.test(t));
await type(w, 'Find a member', '1-3310');
check('members: finding by id matches the exact id only', /BRINE 1-3310/.test(text(w)) && /1–1 OF 1/.test(text(w)) && /SHORT 3W/.test(text(w)));
await type(w, 'Find a member', '');
await press(w, 'RAIDED 2');
check('members: the attacked filter', /1–2 OF 2/.test(text(w)) && /MARROW 1-907\s*RAID/.test(text(w)));
{
  /* The roster arrives whole (5,078 rows in one read on the live guild): FIND runs over all of it, not the ten on screen. */
  const big = { guild_id: '0-1', height: 4117004, count: 5078, dated: 5078, members: Array.from({ length: 5078 }, (_, i) => ({ player_id: '1-' + (2000 + i), name: i === 4321 ? 'Reginald-Bennett-Longname' : 'Member-' + i, tag: 'OH', pfp: null, rank: 101, headroom_mw: 2660615, online: true, planet_id: '2-' + (9000 + i), fleet_id: '9-' + (2000 + i), substation_id: '4-1', last_action_block: 4092835, quiet_blocks: i === 4321 ? 4117003 : 24169 })) };
  let wb = await open('#guild/members', { terminal_guild_members: big });
  const heads = [...wb.document.querySelectorAll('#workspace table.t thead th')].map(h => h.textContent).filter(Boolean);
  check('members: the table is member, rank, spare power and quiet blocks', heads.join('|') === 'MEMBER|RANK|SPARE|QUIET FOR' && /1–15 OF 5,078/.test(text(wb)) && /PAGE 1 OF 339/.test(text(wb)), heads.join('|'));
  /* W-17: the page is as long as the window is tall. The room's body is measured; a row is 21 layout px. */
  const tall = h => Object.defineProperty(wb.document.querySelector('#workspace .sx-grid').closest('.sx-body') || wb.document.getElementById('workspace'), 'clientHeight', { configurable: true, get: () => h });
  tall(600); wb.dispatchEvent(new wb.Event('resize')); await settle(wb, 160);
  check('members: a tall window lists more rows (W-17)', wb.document.querySelectorAll('#workspace tbody tr').length === 21 && /1–21 OF 5,078/.test(text(wb)) && /PAGE 1 OF 242/.test(text(wb)), text(wb).slice(0, 200));
  tall(300); wb.dispatchEvent(new wb.Event('resize')); await settle(wb, 160);
  check('members: a short window lists fewer, never under six (W-17)', wb.document.querySelectorAll('#workspace tbody tr').length === 7 && /1–7 OF 5,078/.test(text(wb)), text(wb).slice(0, 200));
  await press(wb, 'NEXT');
  check('members: the next page follows the page size', /8–14 OF 5,078/.test(text(wb)) && /PAGE 2 OF 726/.test(text(wb)));
  wb = await open('#guild/members', { terminal_guild_members: big });
  const n = wb.__CALLS__.length;
  await type(wb, 'Find a member', 'longname');
  const rows = [...wb.document.querySelectorAll('#workspace tbody tr')];
  check('members: FIND reaches a member far past the first page', rows.length === 1 && /REGINALD-BENNETT-LONGNAME 1-6321/.test(rows[0].textContent) && /1–1 OF 1/.test(text(wb)) && /ALL 1OFFICERS/.test(text(wb)), text(wb).slice(0, 200));
  check('members: FIND filters what was read, it asks the backend nothing', wb.__CALLS__.length === n);
  const name = rows[0].querySelector('th .sui-text-label'), seen = rows[0].lastChild.previousSibling;
  check('members: a long name gives way with an ellipsis and keeps its full words', name.classList.contains('el') && name.title === 'Reginald-Bennett-Longname 1-6321');
  check('members: a number is never cut or shortened: four million blocks are written out', seen.textContent === '4,117,003 BLOCKS' && !seen.querySelector('.el'), seen.textContent);
  await type(wb, 'Find a member', '9-6321');
  check('members: FIND by fleet id is exact across the whole roster', wb.document.querySelectorAll('#workspace tbody tr').length === 1 && /1-6321/.test(text(wb)));
  await type(wb, 'Find a member', 'member-50');
  check('members: a broad FIND pages through every match', /1–15 OF 89/.test(text(wb)), text(wb).slice(0, 120));
}
let went = []; w.Shell.go = h => went.push(h);
w.document.querySelector('#workspace td.sx-door a.door:not(.sx-planet-door)').click();
check('members: the message icon opens messages', went.join() === '#comms');
w.document.querySelector('#workspace tbody tr').click();
check('members: a row opens the member', went[1] === '#guild/members/player/1-907');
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

/* ── One member ──────────────────────────────────────────────────────── */
w = await open('#guild/0-1/members/player/1-907');
check('a member\'s page has the door to that member\'s awards', [...w.document.querySelectorAll('#workspace a')].some(a => a.textContent === 'AWARDS' && a.getAttribute('href') === '#lab/dossier/1-907/awards'));
t = text(w);
check('member: the old deep link opens the member with power, home and the raid', tab(w) === 'MEMBERS' && /MARROW/.test(t) && /RANK50/.test(t) && /STATEPOWERED/.test(t) && /UNDER ATTACK/.test(t) && /RAIDED BYKESTREL 1-2788/.test(t) && /PLANET2-8812/.test(t));
/* D-06: one word for a member's power, from one reading: the badge, the STATE row and the list's NO POWER filter agree. */
check('member: the power badge and the power state are the same word (D-06)', [...w.document.querySelectorAll('#workspace .sui-badge')].some(b => b.textContent === 'POWERED') && /QUIET FOR14 MIN/.test(t) && !/BLOCKS/.test(t) && !/LAST ACT|READ AT/.test(t), t);
{
  const wd = await open('#guild/members/player/1-3310');
  check('member: a member short of power says so in the badge and the state alike (D-06)', [...wd.document.querySelectorAll('#workspace .sui-badge')].some(b => b.textContent === 'SHORT OF POWER') && /STATESHORT OF POWER/.test(text(wd)) && !/NO POWER|OFFLINE/.test(text(wd)));
  const wu = await open('#guild/members/player/1-5300');
  check('member: a member with no power reading says not read, and wears no power badge', /STATENOT READ/.test(text(wu)) && ![...wu.document.querySelectorAll('#workspace .sui-badge')].some(b => /POWER/.test(b.textContent)));
}
went = []; const realMap = w.Shell.map; w.Shell.map = id => went.push(id);
w.document.querySelector('#workspace a[aria-label="Open Marrow\'s planet · 2-8812 on the map"]').click();
check('member: a planet opens on the map', went.join() === '2-8812');
w.Shell.map = realMap;
{
  /* Rank and rights are one act: SAVE opens when something differs, the ticket says the difference, and what was read is what is signed. */
  const may = (x, k) => x.document.querySelector('#workspace input[data-right="' + k + '"]'), btn = (x, l) => [...x.document.querySelectorAll('#workspace a.sui-screen-btn')].find(b => b.textContent === l), shut = b => b.getAttribute('aria-disabled') === 'true';
  check('member: SAVE is shut until something differs', shut(btn(w, 'SAVE')) && !btn(w, 'SET RANK'));
  w.document.querySelector('#workspace button[aria-label="Less"]').click(); await settle(w);
  check('member: whom that rank may remove is said as it is set', /MAY REMOVERANK 50 AND WORSE/.test(text(w)) && !shut(btn(w, 'SAVE')), text(w));
  may(w, 'members').click(); may(w, 'token').click(); await settle(w);
  check('member: making tokens moves the treasury, so TREASURY is ticked with TOKEN', may(w, 'token').checked && may(w, 'treasury').checked);
  may(w, 'treasury').click(); await settle(w);
  check('…and goes with it', !may(w, 'token').checked && !may(w, 'treasury').checked && may(w, 'members').checked);
  await press(w, 'SAVE');
  check('member: the ticket says the rank before and after and what is given', /RANK50 → 49/.test(float(w)) && /GIVESMEMBERS/.test(float(w)) && !/TAKES BACK/.test(float(w)), float(w));
  await sign(w, 'SAVE');
  a = last(w, 'mcp_member_set').args;
  check('member: signed whole, as it was read', a.guild === '0-1' && a.player === '1-907' && a.rank === 49 && a.rights.join() === 'members' && a.reviewed.length === 1 && a.reviewed[0].payload.guildRank === '49', JSON.stringify(a));
  w = await open('#guild/members/player/1-907', { mcp_member_set: () => { throw 'something changed since you read it; open it again'; } });
  may(w, 'admin').click(); await settle(w);
  check('member: ADMIN says what it means where it is ticked', /ADMIN CAN CHANGE THE OWNER/.test(text(w)));
  await press(w, 'SAVE'); check('…and again on the ticket', /ADMIN CAN CHANGE THE OWNER/.test(float(w)));
  await sign(w, 'SAVE');
  check('member: a change since it was read stays on the ticket, unsigned', /SOMETHING CHANGED SINCE YOU READ IT/.test(float(w)));
  w = await open('#guild/members/player/1-907');
  await press(w, 'STAND DOWN');
  a = last(w, 'mcp_member_preview').args;
  check('member: STAND DOWN is the entry rank and no rights', a.rank === 101 && a.rights.length === 0 && /RANK50 → 101/.test(float(w)));
  w = await open('#guild/members/player/1-907', { mcp_member_preview: () => { throw 'the chain did not answer'; } });
  check('member: rights that were not read are not shown as none, and cannot be saved over', /THE CHAIN DID NOT ANSWER/.test(text(w)) && !may(w, 'members') && !btn(w, 'SAVE') && !btn(w, 'STAND DOWN'), text(w));
  w = await open('#guild/members/player/1-907', { terminal_guild_admin_overview: x => { const g = w0.__FIX__.terminal_guild_admin_overview(x); g.levers = Object.assign({}, g.levers, { set_rank: { ok: false, why: 'needs admin' } }); return g; } });
  check('member: with no right to set it, the rank is read and nothing can be changed', /RANKNOW50.*RANK AND RIGHTSNOT YOUR PERMISSION · ADMIN/.test(text(w)) && !btn(w, 'SAVE') && !calls(w, 'mcp_member_preview').length, text(w));
}
w = await open('#guild/members/player/1-12');
check('member: the owner cannot be removed or re-granted', !by(w, '#workspace a', 'REMOVE') && !by(w, '#workspace a', 'MAKE ADMIN') && /OWNER/.test(text(w)));
w = await open('#guild/members/player/1-322');
await press(w, 'REMOVE'); await sign(w, 'REMOVE');
check('member: removing a member signs the removal', last(w, 'terminal_guild_admin').args.action === 'kick' && last(w, 'terminal_guild_admin').args.args.player === '1-322');
w = await open('#guild/members/player/1-322', { terminal_guild_admin_preview: a => ({ ok: false, problems: ['you hold no membership grant on this guild'], warnings: [], signed_as: { player_id: '1-194' }, guild_id: a.guildId, action: a.action, summary: 'Remove 1-322 from 0-1', target: '1-322', payload: {}, impact: null }) });
await press(w, 'REMOVE');
check('member: a refused preview is shown before anything is signed', /YOU HOLD NO MEMBERSHIP GRANT/.test(float(w)));
check('member: and a refused ticket has nothing to press', !by(w, '.sx-float a', 'REMOVE') && !!by(w, '.sx-float a', 'CLOSE') && !calls(w, 'terminal_guild_admin').length);
w = await open('#guild/members/player/1-9999');
check('member: a player who is not in the guild says so', /NOT IN THIS GUILD/.test(text(w)));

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
w = await open('#guild/administrators');
t = text(w);
check('ranks: the old administrators link opens ranks: who may do what, officers, admins', tab(w) === 'MEMBERS' && /POST A RALLYRANK 1–5/.test(t) && /PUBLISH A PLANRANK 1–3/.test(t) && /OFFICERS · 15/.test(t) && /ADMINS · 10/.test(t) && /SABLE 1-12\s*OWNER/.test(t) && /TERN 1-61\s*ADMIN/.test(t));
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
w = await open('#guild/permissions', { mcp_guild_command: () => { const c = w0.__FIX__.mcp_guild_command({}); c.owner = '1-194'; c.me.rights.set_ladder = true; return c; } });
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
check('token: the old treasury link opens the token tab with supply, bank and treasury', tab(w) === 'TOKEN' && /SUPPLY120,000HYDRO/.test(t) && /IN THE BANK8,200α/.test(t) && /EACH HYDRO0\.068α/.test(t) && /TREASURY2,400α64,000 HYDRO/.test(t), t.slice(0, 300));
/* T-01: Alpha is the figure and the small α, never a capital Α and never the unit twice. */
check('token: Alpha is written one way (T-01)', !/\u0391/.test(t) && !/α\s*ALPHA/.test(t) && [...w.document.querySelectorAll('#workspace .sx-a')].every(n => n.textContent === 'α' && n.getAttribute('aria-hidden') === 'true') && w.document.querySelectorAll('#workspace .sx-a').length >= 3);
check('token: minted and burned by hour, newest first', /2026-12-10 11:005,000/.test(t) && /−120/.test(t) && t.indexOf('2026-12-10') < t.indexOf('2026-12-09'));
check('token: the bank\'s fees and the ways in and out', /FEE IN1%/.test(t) && /FEE OUT5%/.test(t) && by(w, '#workspace a', 'BUY').getAttribute('href') === '#guild/token/0-1/buy' && !!by(w, '#workspace a', 'REDEEM'));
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
  check('token: a rate of a hundredth or more stays Alpha per token', /EACH HYDRO1α/.test(text(wt)) && !/ONE ALPHA BUYS/.test(text(wt)), text(wt).slice(0, 200));
}
w = await open('#guild/token');
await type(w, 'Alpha from the treasury', '9000'); await type(w, 'HYDRO to make', '1');
await press(w, 'MINT');
check('token: a refused mint shows the refusal on the ticket', /MINT NOT SENT · 9000α OF 2\.4Kα/.test(float(w)));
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
check('bank: what you hold, what you have, and the bank over time', /YOU HOLD4,200 HYDRO/.test(t) && /YOU HAVE2,418α/.test(t) && /YOU2,418α/.test(t) && /NORTH RING—/.test(t) && /THEN6,000α/.test(t) && /NOW8,200α/.test(t) && !!w.document.querySelector('#workspace svg.sx-chart'), t);
await type(w, 'HYDRO to redeem', '1000');
/* F2: the redemption's floor opens on what the bank pays (minAmountAlpha must be above 0 on the chain). */
check('bank: the least Alpha you accept opens on the quote (F2)', w.document.querySelector('#workspace input[aria-label="Least Alpha you accept"]').value === '64.916666');
await type(w, 'Least Alpha you accept', ''); await press(w, 'REDEEM');
check('bank: an empty floor is refused by its own name (F2)', /ENTER LEAST ALPHA YOU ACCEPT/.test(text(w)) && !calls(w, 'terminal_guild_bank_quote').length, text(w));
await type(w, 'Least Alpha you accept', '60');
/* D-12: the chain pays floor(tokens × collateral ÷ supply) less ceil(fee × that). 1,000 Hydro of 120,000 against
   8,200 Alpha is 68.333333; the 5% fee out is 3.416667 (rounded up); the player gets 64.916666, not "about 68". */
check('bank: a redemption shows its share, the fee out and what you get (D-12)', /SHARE OF THE BANK68\.333333α/.test(text(w)) && /FEE OUT · 5%3\.416667α/.test(text(w)) && /YOU GET64\.916666α/.test(text(w)) && !/ABOUT/.test(text(w)), text(w));
await press(w, 'REDEEM');
check('bank: the ticket carries the bank\'s own figures, fee and floor', last(w, 'terminal_guild_bank_quote').args.act === 'redeem' && last(w, 'terminal_guild_bank_quote').args.amount === 1000000000 && /FEE OUT · 5%\s*3\.416667α/.test(float(w)) && /YOU GET\s*64\.916666α/.test(float(w)) && /AT LEAST\s*60α/.test(float(w)) && !/ABOVE THE ESTIMATE/.test(float(w)) && !calls(w, 'terminal_guild_bank_redeem').length, float(w));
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
check('bank: with no quote from the backend the ticket still shows the fee, by the same rule', /FEE OUT · 5%\s*3\.416667α/.test(float(w)) && /YOU GET\s*64\.916666α/.test(float(w)));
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
w = await open('#guild/0-12/diplomacy');
t = text(w);
check('diplomacy: the old link opens that guild: raids, ore, work lost', tab(w) === 'DIPLOMACY' && /CINDER WORKS 0-12/.test(t) && /OUR RAIDS38THEIR RAIDS41/.test(t) && /OUR WORK LOST~9 H/.test(t) && /THEIR WORK LOST~7 H/.test(t) && /COUNTEDWHOLE GUILD · SINCE/.test(t) && last(w, 'mcp_diplomacy').args.guild === '0-12');
await radio(w, 'ALLY'); await press(w, 'SET STANCE');
check('diplomacy: a stance change shows before and after', /RIVAL → ALLY/.test(float(w)) && !calls(w, 'mcp_config_set').length);
await sign(w, 'SET');
a = last(w, 'mcp_config_set').args;
check('diplomacy: the stance is saved to the combat lists', a.domain === 'combat_lists' && a.payload.kind === 'guild' && a.payload.id === '0-12' && a.payload.standing === 'ally' && /STANCE SET · ALLY/.test(float(w)));
w = await open('#guild/diplomacy/0-12');
await press(w, 'SET STANCE');
check('diplomacy: setting the stance it already has signs nothing', /STANCE IS ALREADY RIVAL/.test(text(w)) && !float(w));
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
check('inbox: invitations and your own requests', tab(w) === 'INBOX' && /TIDEWRIGHT0-71-700ENTRYINVITED/.test(t) && /DOCKSIDE0-91-1560ENTRYINVITED/.test(t) && /CINDER WORKS0-12YOUENTRYASKED 2 D AGO/.test(t), t.slice(0, 300));
check('inbox: what joining changes', /IF YOU JOINGUILDTIDEWRIGHT0-7/.test(t) && /166W → 250W/.test(t) && /YOU LEAVEORBITAL HYDRO0-1/.test(t) && /POWERED AFTERYES/.test(t) && /STATION4-70/.test(t));
check('inbox: you now, and the guild that asked', /YOU NOWGUILDORBITAL HYDRORANK3/.test(t) && /TIDEWRIGHT 0-7MEMBERS1,204/.test(t) && /DECIDED0-3DENIED/.test(t));
await press(w, 'JOIN');
check('inbox: joining shows the backend preview and your power after', /ACCEPT THE INVITATION TO 0-7/i.test(float(w)) && /166W → 250W/.test(float(w)) && !calls(w, 'terminal_guild_admin').length);
await sign(w, 'JOIN');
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
  check('inbox: typing part of a name lists the guild, name first, with the way to it', !!hit && hit.dataset.ask === '0-31' && /CELESTINE SLOTH SOCIETY0-31ASK/.test(hit.textContent) && by(w, '#workspace a', 'ASK').getAttribute('href') === '#guild/0-31' && by(w, '#workspace a', 'ASK').getAttribute('aria-label') === 'Ask Celestine Sloth Society 0-31');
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
check('inbox: an id still finds its guild', w.document.querySelector('#workspace [data-ask]').dataset.ask === '0-7' && by(w, '#workspace a', 'ASK').getAttribute('href') === '#guild/0-7');
w = await open('#guild/inbox', { terminal_guild_inbox: () => { throw 'primary identity not synced yet'; } });
check('inbox: a failed read is shown', /PRIMARY IDENTITY NOT SYNCED YET/.test(text(w)));

/* ── Buying the guild's token (M-05) ─────────────────────────────────── */
w = await open('#guild/token/buy');
t = text(w);
check('buy: pay with Alpha or with another guild\'s token you hold', /BUY HYDRO/.test(t) && /PAY WITHALPHATIDE/.test(t) && /YOU HOLD2,418α/.test(t) && /FEE IN · 1%—/.test(t));
await type(w, 'Amount to pay', '100');
/* BankConvert: fee = ceil(1% × 100 Alpha) = 1; 99 Alpha buys floor(99 × 120,000 ÷ 8,200) = 1,448.780487 Hydro. */
check('buy: the fee in comes off first, then the bank\'s rate', /FEE IN · 1%1α/.test(text(w)) && /BUYS WITH99α/.test(text(w)) && /YOU GET1,448\.78 HYDRO/.test(text(w)), text(w));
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
check('buy: the ticket is the bank\'s own quote: pays, fee, gets, floor', a.act === 'convert' && a.guildId === '0-1' && a.amount === 100000000 && /BUY HYDRO/.test(float(w)) && /PAYS\s*100α/.test(float(w)) && /FEE IN · 1%\s*1α/.test(float(w)) && /YOU GET\s*1,448\.78 HYDRO/.test(float(w)) && /AT LEAST\s*1,400 HYDRO/.test(float(w)) && /CANNOT BE UNDONE/.test(float(w)) && !calls(w, 'terminal_guild_bank_convert').length, float(w));
await sign(w, 'BUY');
a = last(w, 'terminal_guild_bank_convert').args;
check('buy: Alpha in is signed with the guild, the Alpha and the least tokens', a.guildId === '0-1' && a.amount === 100000000 && a.minAmountToken === 1400000000 && a.fromDenom === undefined && a.player === '1-194' && /BOUGHT · C0FFEE001122/.test(float(w)));
w = await open('#guild/token/buy');
await radio(w, 'TIDE'); await type(w, 'Amount to pay', '100', 120);
/* Token to token: Tidewright redeems 100 Tide (2.5 Alpha, its 2% fee out = 0.05), Hydro's 1% fee in on the 2.45 left
   (0.0245), and 2.4255 Alpha buys 35.495121 Hydro. */
t = text(w);
check('buy: another guild\'s token is redeemed at its bank, then converted at this one', /YOU HOLD900 TIDE/.test(t) && /ITS BANK PAYS2\.5α/.test(t) && /ITS FEE OUT · 2%0\.05α/.test(t) && /FEE IN · 1%0\.0245α/.test(t) && /BUYS WITH2\.4255α/.test(t) && /YOU GET35\.495 HYDRO/.test(t), t);
await type(w, 'Least HYDRO you accept', '35'); await press(w, 'BUY');
a = last(w, 'terminal_guild_bank_quote').args;
check('buy: the token-to-token quote names both guilds', a.act === 'convert_token' && a.guildId === '0-1' && a.fromGuildId === '0-7' && /PAYS\s*100 TIDE/.test(float(w)) && /ITS FEE OUT\s*0\.05α/.test(float(w)) && /YOU GET\s*35\.495 HYDRO/.test(float(w)));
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

/* ── The owner's levers (M-04) ───────────────────────────────────────── */
w = await open('#guild/command/settings');
t = text(w);
check('settings: opens on identity, with the guild named and your standing', /SETTINGSORBITAL HYDRO 0-1ADMIN/.test(t) && /IDENTITYJOININGMONEYGRANTSOWNER/.test(t) && /NAMEON CHAIN—/.test(t) && /GUILD FILENOWhttps:\/\/oh\.structs\.test\/guild\.json/.test(t));
/* T13 (review 2): the guild file's address was set in the label face, which draws capitals: a path could not be read back. */
{
  const ad = [...w.document.querySelectorAll('#workspace [data-address]')].find(n => /guild\.json/.test(n.textContent));
  check('settings: an address keeps its own case and is shown whole (T13)', !!ad && ad.textContent === 'https://oh.structs.test/guild.json' && !ad.classList.contains('sui-text-label') && !ad.classList.contains('el') && ad.style.textTransform === 'none' && ad.style.overflowWrap === 'anywhere');
}
/* You hold admin and membership, not Update: the chain would refuse a rename, so the control is shut and says why. */
{
  const sets = [...w.document.querySelectorAll('#workspace a.sui-screen-btn')].filter(b => b.textContent === 'SET');
  check('settings: a lever you may not pull is shut, with the state word', sets.length === 3 && sets.every(b => b.hasAttribute('aria-disabled')) && /SETNOT YOUR PERMISSION · EDIT GUILD/.test(t) && /SETNOT YOUR PERMISSION · GUILD FILE/.test(t));
  /* W6: "NEEDS UPDATE" / "NEEDS ENDPOINT" are the chain's permission names and read as a software update. */
  check('settings: a shut lever never reads as a software update (W6)', !/NEEDS UPDATE|NEEDS ENDPOINT/.test(t) && sets.every(b => /^NOT YOUR PERMISSION · /.test(b.title)));
  sets[0].click(); await settle(w, 60);
  check('settings: a shut lever asks the backend nothing', !calls(w, 'terminal_guild_admin_preview').length && !float(w));
}
await go(w, '#guild/command/settings/money');
t = text(w);
check('settings: money shows the fees, the rank sale and the reactor as they stand', /BANK FEESFEE IN1%/.test(t) && /FEE OUT5%/.test(t) && /RANK SALENOWRANK 50 AND WORSEBASE25STEP1/.test(t) && /PRIMARY REACTORNOW3-1/.test(t));
await type(w, 'Fee out, per cent', '2.5');
[...w.document.querySelectorAll('#workspace a.sui-screen-btn')].filter(b => b.textContent === 'SET')[1].click(); await settle(w, 80);
a = last(w, 'terminal_guild_admin_preview').args;
check('settings: a fee is previewed as the fraction the chain keeps, and shown before and after', a.action === 'convert_out_fee' && a.args.fee === '0.025' && a.guildId === '0-1' && /FEE OUT\s*5% → 2\.5%/.test(float(w)) && /GUILD\s*ORBITAL HYDRO\s*0-1/.test(float(w)) && /AS\s*1-194/.test(float(w)) && !calls(w, 'terminal_guild_admin').length, float(w));
await sign(w, 'SET');
a = last(w, 'terminal_guild_admin').args;
check('settings: the fee is signed', a.action === 'convert_out_fee' && a.args.fee === '0.025' && /SENT · A1B2C3D4E5F6/.test(float(w)));
w = await open('#guild/command/settings/money');
await type(w, 'Fee in, per cent', '250');
[...w.document.querySelectorAll('#workspace a.sui-screen-btn')].filter(b => b.textContent === 'SET')[0].click(); await settle(w, 60);
check('settings: a fee over 100% never reaches the backend', /A FEE IS AT MOST 100%/.test(text(w)) && !calls(w, 'terminal_guild_admin_preview').length);
await type(w, 'Base price in tokens', '30'); w.document.querySelector('#workspace input[aria-label="Best rank sold, 0 for none"]').value = '40'; w.document.querySelector('#workspace input[aria-label="Best rank sold, 0 for none"]').dispatchEvent(new w.Event('change')); await settle(w);
[...w.document.querySelectorAll('#workspace a.sui-screen-btn')].filter(b => b.textContent === 'SET')[2].click(); await settle(w, 80);
a = last(w, 'terminal_guild_admin_preview').args;
check('settings: the rank sale is previewed whole: base, step, best rank, who may buy in', a.action === 'rank_sale' && a.args.base === 30000000 && a.args.step === 1000000 && a.args.minimum_rank === 40 && a.args.join_enabled === false && /BEST RANK SOLD\s*40/.test(float(w)));
await go(w, '#guild/command/settings/joining');
t = text(w);
check('settings: joining shows the stake, the two levels and where new members land, each shut with its word', /STAKE TO JOINNOWNEVER/.test(t) && /WHO ADMITS · REQUESTSCLOSEDBY GRANTANY MEMBER/.test(t) && /NOT YOUR PERMISSION · JOIN RULES/.test(t) && /NOT YOUR PERMISSION · ENTRY STATION/.test(t) && !/NEEDS JOIN RULES|NEEDS ENTRY/.test(t) && /OH ELITES 4-8/.test(t)
  && w.document.querySelector('#workspace input[name=gs-req]:checked').nextElementSibling.nextElementSibling.textContent === 'BY GRANT');
{
  const rank = [...w.document.querySelectorAll('#workspace a.sui-screen-btn')].filter(b => b.textContent === 'SET' && !b.hasAttribute('aria-disabled'));
  check('settings: entry rank is an admin lever, and yours', rank.length === 1);
}
await go(w, '#guild/command/settings/owner');
t = text(w);
check('settings: the owner, your standing, and a change of owner only the owner may sign', /STANDINGADMIN/.test(t) && /KEY3 OF 25/.test(t) && /OWNERNOWSABLE 1-12/.test(t) && /OWNER ONLY/.test(t) && by(w, '#workspace a', 'CHANGE THE OWNER').hasAttribute('aria-disabled'));
/* An older backend sends no levers: owner or admin stands in, and the preview has the last word. */
w = await open('#guild/command/settings', { terminal_guild_admin_overview: a => { const g = w0.__FIX__.terminal_guild_admin_overview(a); delete g.levers; return g; } });
await type(w, 'New guild name', 'Hydro Works');
[...w.document.querySelectorAll('#workspace a.sui-screen-btn')].filter(b => b.textContent === 'SET')[0].click(); await settle(w, 80);
check('settings: with no lever answer the act goes to the backend\'s preview', last(w, 'terminal_guild_admin_preview').args.action === 'name' && last(w, 'terminal_guild_admin_preview').args.args.name === 'Hydro Works' && /NAME\s*— → HYDRO WORKS/.test(float(w)));
w = await open('#guild/command/settings', { terminal_guild_admin_overview: a => { const g = w0.__FIX__.terminal_guild_admin_overview(a); delete g.levers; g.me.admin = false; return g; } });
check('settings: and a member who is neither owner nor admin sees every lever shut', [...w.document.querySelectorAll('#workspace a.sui-screen-btn')].filter(b => b.textContent === 'SET').every(b => b.hasAttribute('aria-disabled')) && /NEEDS A GRANT/.test(text(w)));

/* ── A guild a founder of yours holds: read and signed as that founder (M-04, M-09) ── */
w = await open('#guild/0-16');
t = text(w);
check('held guild: its own Command: whose it is and who signs, at the head', /NORTH RING 0-16OWNSIGNS ASASHFALL OPSSETTINGSRECORD/.test(t) && !/VISITOR/.test(t) && !calls(w, 'mcp_guild_command').length, t);
check('held guild: members, power, who asks to join, raids, token and every setting', /MEMBERS4NO POWER0TREASURY/.test(t) && /ASK TO JOIN · 2OSPREY 1-5102/.test(t) && /UNDER ATTACK · 0ALL CLEAR/.test(t) && /POWERCAPACITY400WNR ENTRY4-160/.test(t) && /SETTINGSIDENTITY/.test(t) && by(w, '#workspace a', 'CHANGE').getAttribute('href') === '#guild/command/settings/0-16/owner', t);
check('held guild: admitting from there stays in that guild', by(w, '#workspace a', 'ADMIT').getAttribute('href') === '#guild/members/0-16/admit/1-5102');
check('held guild: the tabs of one guild and the rail keep it; Diplomacy and Inbox are yours, not a guild\'s', tabs(w) === '#guild/command/0-16 #guild/members/0-16 #guild/token/0-16 #guild/diplomacy #guild/inbox' && rail(w) === '#guild/command/0-16');
check('held guild: it is read as the founder', last(w, 'terminal_guild_admin_overview').args.signer === '1-5124' && last(w, 'terminal_guild_admin_overview').args.guildId === '0-16');
w = await open('#guild/command/settings/0-16');
t = text(w);
check('held guild: every lever the founder holds is open', /SETTINGSNORTH RING 0-16OWN/.test(t) && /ON CHAINNORTH RING/.test(t) && [...w.document.querySelectorAll('#workspace a.sui-screen-btn')].filter(b => b.textContent === 'SET').every(b => !b.hasAttribute('aria-disabled')) && !/NEEDS/.test(t));
await type(w, 'New guild name', 'North Ring Works');
[...w.document.querySelectorAll('#workspace a.sui-screen-btn')].filter(b => b.textContent === 'SET')[0].click(); await settle(w, 80);
a = last(w, 'terminal_guild_admin_preview').args;
check('held guild: a rename is previewed as the founder, and the ticket says who signs', a.action === 'name' && a.args.name === 'North Ring Works' && a.signer === '1-5124' && a.guildId === '0-16' && /AS\s*ASHFALL-OPS 1-5124/.test(float(w)) && /NAME\s*NORTH RING → NORTH RING WORKS/.test(float(w)), float(w));
await sign(w, 'SET');
a = last(w, 'terminal_guild_admin').args;
check('held guild: and signed as the founder', a.action === 'name' && a.signer === '1-5124' && a.guildId === '0-16' && /SENT · A1B2C3D4E5F6/.test(float(w)));
await finish(w);
await go(w, '#guild/command/settings/0-16/joining');
t = text(w);
check('held guild: joining as it stands: a stake, members admit, invites closed', /STAKE TO JOINNOW5α/.test(t) && w.document.querySelector('#workspace input[name=gs-req]:checked').nextElementSibling.nextElementSibling.textContent === 'ANY MEMBER' && w.document.querySelector('#workspace input[name=gs-inv]:checked').nextElementSibling.nextElementSibling.textContent === 'CLOSED');
await type(w, 'Alpha infused to join', '12.5');
[...w.document.querySelectorAll('#workspace a.sui-screen-btn')].filter(b => b.textContent === 'SET')[0].click(); await settle(w, 80);
a = last(w, 'terminal_guild_admin_preview').args;
check('held guild: the stake to join is previewed in base units', a.action === 'join_minimum' && a.args.amount === 12500000 && /STAKE TO JOIN\s*12\.5α/.test(float(w)));
w = await open('#guild/command/settings/0-16/joining');
await radio(w, 'BY GRANT');
[...w.document.querySelectorAll('#workspace a.sui-screen-btn')].filter(b => b.textContent === 'SET')[3].click(); await settle(w, 80);
a = last(w, 'terminal_guild_admin_preview').args;
check('held guild: who admits requests is one of the chain\'s three levels', a.action === 'bypass_request' && a.args.level === 'permissioned' && /BY REQUEST\s*ANY MEMBER → BY GRANT/.test(float(w)));
w = await open('#guild/command/settings/0-16/grants');
t = text(w);
check('held guild: who holds what on the guild, by player and by rank', /HELD BY PLAYERS · 2/.test(t) && /ASHFALL OPS 1-5124OWNER/.test(t) && /QUILL 1-5130MEMBERSHIP/.test(t) && /HELD BY RANK · 1RANK 1–5TOKEN MINT/.test(t));
{
  /* W8: the owner holds eleven permissions. The list is whole and wraps; it is not one line cut with an ellipsis. */
  const own = w.document.querySelector('#workspace [data-holder="1-5124"] [data-holds]');
  check('grants: a long permission list wraps, none of it cut (W8)', own.dataset.holds === '10' && !own.classList.contains('el') && own.style.whiteSpace === 'normal' && /UPDATE|EDIT GUILD/.test(own.textContent) && /NAMES$/.test(own.textContent), own.textContent);
  /* W8: fourteen holders, named. The overview's `names` now carries every holder the app knows a name for
     (guild_admin.rs read `name`; a snapshot row keeps it as `username`), and the roster names the rest. */
  const many = Array.from({ length: 14 }, (_, i) => ({ player_id: '1-' + (9000 + i), bits: '512', labels: ['membership', 'token mint', 'token burn', 'endpoint', 'join rules', 'entry substation'], admin: false, owner: false }));
  const wg = await open('#guild/command/settings/grants', { terminal_guild_admin_overview: a => { const g = w0.__FIX__.terminal_guild_admin_overview(a); g.grants = many; g.names = Object.fromEntries(many.slice(0, 13).map((x, i) => [x.player_id, 'Holder-' + i])); return g; } });
  const rows = [...wg.document.querySelectorAll('#workspace [data-holder]')];
  check('grants: every holder is listed, by name with the id beside it (W8)', rows.length === 14 && rows.slice(0, 13).every((r, i) => r.querySelector('a').textContent === 'HOLDER-' + i + ' 1-' + (9000 + i)) && !/MORE/.test(text(wg)), rows.map(r => r.querySelector('a').textContent).join('|'));
  check('grants: a holder nobody has a name for stays reachable by id (W8)', rows[13].querySelector('a').textContent === '1-9013');
}
await type(w, 'Player', '1-5130');
[...w.document.querySelectorAll('#workspace label')].find(l => l.textContent === 'TOKEN MINT').previousElementSibling.previousElementSibling.click(); await settle(w);
await press(w, 'GRANT');
a = last(w, 'terminal_guild_admin_preview').args;
check('held guild: a grant names the player and the permissions', a.action === 'grant' && a.args.player === '1-5130' && a.args.permissions.join() === 'token mint' && /PERMISSIONS\s*TOKEN MINT/.test(float(w)) && /PLAYER\s*1-5130/.test(float(w)));
w = await open('#guild/command/settings/0-16/grants');
await radio(w, 'TO A RANK AND BETTER');
[...w.document.querySelectorAll('#workspace label')].find(l => l.textContent === 'ADMIN').previousElementSibling.previousElementSibling.click(); await settle(w);
await press(w, 'GRANT');
check('held guild: admin is never granted to a rank', /ADMIN IS GRANTED TO A PLAYER, NEVER TO A RANK/.test(text(w)) && !calls(w, 'terminal_guild_admin_preview').length);
[...w.document.querySelectorAll('#workspace label')].find(l => l.textContent === 'ADMIN').previousElementSibling.previousElementSibling.click();
[...w.document.querySelectorAll('#workspace label')].find(l => l.textContent === 'MEMBERSHIP').previousElementSibling.previousElementSibling.click(); await settle(w);
await press(w, 'GRANT');
a = last(w, 'terminal_guild_admin_preview').args;
check('held guild: a rank grant names the rank and the permissions', a.action === 'rank_permission' && a.args.rank === 101 && a.args.permissions.join() === 'membership' && /TO\s*RANK 1–101/.test(float(w)));
w = await open('#guild/command/settings/0-16/grants');
await press(w, 'TAKE BACK');
a = last(w, 'terminal_guild_admin_preview').args;
check('held guild: a rank grant is taken back from the list', a.action === 'rank_permission_revoke' && a.args.permissions.join() === 'token mint' && /FROM\s*EVERY RANK/.test(float(w)));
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
  check('served: an officer there, never its owner, and that account signs', /SLIPWAY 0-15OFFICERSIGNS ASSLIPKEEPER/.test(t) && /YOUR RANK5/.test(t) && !/OWNSIGNS/.test(t), t);
  check('served: it is read as that account', last(w, 'terminal_guild_admin_overview').args.as === '1-5410' || Object.values(last(w, 'terminal_guild_admin_overview').args).includes('1-5410'), JSON.stringify(last(w, 'terminal_guild_admin_overview').args));
  await go0(w, '#guild/command/settings/0-15/owner');
  check('served: its owner is not yours to change', /OWNER ONLY/.test(text(w)) && shut(btn(w, 'CHANGE THE OWNER')), text(w));

  /* ── Changing the owner ── */
  const pick = async (x, n) => { [...x.document.querySelectorAll('#workspace .hd-rows a.sui-result-row')].find(b => b.textContent.includes(n)).click(); await settle(x, 80); };
  w = await open('#guild/command/settings/0-16/owner'); t = text(w);
  check('owner: what goes with it, the members to pick from, and what becomes of you', /NEW OWNER/.test(t) && /QUILL 1-5130/.test(t) && !/ASHFALL OPS 1-5124RANK 1PICK/.test(t) && /GOES WITH ITTREASURY6,410αSTAKE900αSTATIONS4-160MEMBERS4/.test(t) && /ASHFALL OPS 1-5124RANK 1 → 2/.test(t) && shut(btn(w, 'CHANGE THE OWNER')), t);
  await radio(w, 'STEP DOWN'); check('owner: stepping down is the entry rank, and your rights', /RANK 1 → 101YOUR RIGHTSLOST/.test(text(w)), text(w)); await radio(w, 'STAY ON');
  btn(w, 'CHANGE THE OWNER').click(); await settle(w); check('owner: pressing it shut does nothing', !float(w) && !calls(w, 'mcp_owner_preview').length);
  await pick(w, '1-5130'); check('owner: a member who owns no guild can be picked', /OWNS NO GUILD/.test(text(w)) && !shut(btn(w, 'CHANGE THE OWNER')));
  await press(w, 'CHANGE THE OWNER'); let k = float(w);
  check('owner ticket: from, to, what goes, both ranks, who keeps your rights', /CHANGE THE OWNER/.test(k) && /FROMASHFALL-OPS/.test(k) && /TOQUILL 1-5130/.test(k) && /TREASURY6,410α/.test(k) && /RANK · 1-5130101 → 1/.test(k) && /RANK · ASHFALL-OPS1 → 2/.test(k) && /YOUR RIGHTSKEPT BY MARROW/.test(k) && /CANNOT BE UNDONE/.test(k), k);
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
  const look = w0.__FIX__.mcp_invite_lookup;
  for (const [o, re] of [[{ owns: '0-3' }, /OWNS/], [{ account: true, shared: true, holder: '1-5130' }, /MORE THAN ONE PLAYER/]]) {
    w = await open('#guild/command/settings/0-16/owner', { mcp_invite_lookup: a => { const x = look(a); x.hits = x.hits.map(h => Object.assign({}, h, o)); return x; } }); await pick(w, '1-5130');
    check('owner: a member who ' + (o.owns ? 'owns another guild' : 'more than one player holds') + ' cannot be it', re.test(text(w)) && shut(btn(w, 'CHANGE THE OWNER')), text(w));
  }
  w = await open('#guild/command/settings/0-16/owner', { mcp_owner_goes: () => { throw 'the chain did not answer'; } });
  check('owner: what goes with it is never guessed when it was not read', /THE CHAIN DID NOT ANSWER/.test(text(w)) && /TREASURY—STAKE—/.test(text(w)));

  /* ── Invited, in Inbox ── */
  w = await open('#guild/inbox'); w.__INVITES__.listed = true; await go0(w, '#guild/diplomacy'); await go0(w, '#guild/inbox/0-15'); t = text(w);
  check('inbox: an invitation with a rank stands in the same list', /SLIPWAY0-15TERN5INVITED/.test(t) && /TIDEWRIGHT0-71-700ENTRYINVITED/.test(t) && /YOU COME IN ATRANK 5YOU MAY DOMEMBERS · TOKEN · TREASURYJOIN WITHYOUR OWN OR A NEW ACCOUNT/.test(t), t);
  await press(w, 'JOIN'); check('inbox: JOIN asks which account, a new one first', /JOIN SLIPWAY/.test(float(w)) && w.document.querySelectorAll('.sx-float input[type=radio]').length === 2 && w.document.querySelector('.sx-float input[type=radio]').checked, float(w));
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
w = await open('#guild/members/0-16/player/1-5130');
await press(w, 'REMOVE');
a = last(w, 'terminal_guild_admin_preview').args;
check('held guild: removing a member is previewed as the founder', a.action === 'kick' && a.signer === '1-5124' && a.guildId === '0-16');

/* ── Founder accounts (M-09) ─────────────────────────────────────────── */
w = await open('#guild/command/founders');
t = text(w);
check('your guilds: the one you serve in and every one you own, side by side, with its owner', /YOUR GUILDS3/.test(t) && /ORBITAL HYDRO0-1—5,0782,400αSABLE/.test(t) && /NORTH RING0-16———ASHFALL OPS/.test(t) && /우주상사0-22———PAUL-SANDERS/.test(t), t);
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
  check('switcher: Diplomacy has none, and the tabs still lead back to the guild you were in', !ws.document.querySelector('#workspace select.gd-switch') && tabs(ws).startsWith('#guild/command/0-16 #guild/members/0-16 #guild/token/0-16 #guild/diplomacy ') && rail(ws) === '#guild/command/0-16');
  await go(ws, '#guild/members');
  check('switcher: back in your own guild, the tabs and the rail are its again', tabs(ws).startsWith('#guild/command #guild/members #guild/token ') && rail(ws) === '#guild');
  ws = await open('#guild/command/settings/0-16/money');
  await pull(ws, 'keydown', { key: 'Enter' });
  check('switcher: from the keys too, and a settings panel stays that panel', links(ws).join() === '#guild/command/settings/money,#guild/command/settings/0-16/money,#guild/command/settings/0-22/money', links(ws).join());
  check('switcher: one who holds no guild has none: the name stands, and founding one is on Command', await (async () => { const x = await open('#guild', { mcp_held_guilds: { guilds: [] } }); return !x.document.querySelector('select.gd-switch') && /ORBITAL HYDRO0-1RANK 3/.test(text(x)) && /YOUR GUILDSORBITAL HYDRO\s*SERVEFOUND A GUILD/.test(text(x)); })());
  const N = ws.ConsoleMenu.needRoute;
  check('needs you: someone asking to join opens the guild they asked', typeof N === 'function' && N(joins.mcp_needs_you.rows[0]) === 'guild/members/0-22' && N({ kind: 'join', plan: { args: {} } }) === 'guild/members');
}

/* ── The old routes ──────────────────────────────────────────────────── */
const R = w.ConsoleGuildRoute, r = h => { const x = R(h.split('/').slice(1).map(decodeURIComponent)); return [x.sub, x.gid || '', x.rest.join('/')].join('|'); };
check('routes: every old link lands on a tab', [
  ['#guild/0-3', 'command|0-3|'], ['#guild/0-3/defence', 'command|0-3|'], ['#guild/0-3/defence/rally/$e', 'command|0-3|rally/$e'], ['#guild/0-3/defence/plan/$e/reader/1-9', 'command|0-3|plan/$e/reader/1-9'],
  ['#guild/0-3/members', 'members|0-3|'], ['#guild/0-3/members/player/1-9', 'members|0-3|player/1-9'], ['#guild/0-3/treasury', 'token|0-3|'], ['#guild/inbox', 'inbox||'],
  ['#guild/administrators', 'members||ranks'], ['#guild/permissions', 'members||ranks'], ['#guild/settings', 'command||settings'], ['#guild/0-3/settings', 'command|0-3|settings'], ['#guild/command/settings/0-3/money', 'command|0-3|settings/money'], ['#guild/founders', 'command||founders'], ['#guild/diplomacy', 'diplomacy||'], ['#guild/targets', 'diplomacy||targets'],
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
  check('members: without power, each member\'s station is shown (D7)', heads.join('|') === 'MEMBER|RANK|SPARE|STATION' && /BRINE 1-3310101SHORT 3W4-9/.test(tt) && /DROSS 1-4127101SHORT 2\.9W4-8/.test(tt), heads.join('|') + ' ' + tt.slice(0, 300));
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
  '#guild/token/buy', '#guild/command/settings', '#guild/command/settings/joining', '#guild/command/settings/money', '#guild/command/settings/grants', '#guild/command/settings/owner', '#guild/command/settings/0-16/grants',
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
  const wc = await open('#guild/command', { terminal_guild_admin_overview: a => Object.assign(w0.__FIX__.terminal_guild_admin_overview(a), { bypass_by_invite: 'closed' }) });
  check('command: joining and inviting are both stated (W2)', /JOINING[A-Z ]+INVITESCLOSEDENTRY RANK/.test(text(wc)), text(wc).slice(0, 300));
  /* W2: a member's page. The DO box was a loose stack, and "NOT YOUR PERMISSION · ADMIN" stood under each shut act. */
  const none = a => Object.assign(w0.__FIX__.terminal_guild_admin_overview(a), { levers: Object.fromEntries(Object.keys(w0.__FIX__.terminal_guild_admin_overview(a).levers).map(k => [k, { ok: false, why: 'needs admin' }])) });
  const wm = await open('#guild/members/player/1-322', { terminal_guild_admin_overview: none });
  const dob = [...wm.document.querySelectorAll('#workspace .sx-sec')].find(n => /^DO/.test(n.textContent)), ways = dob.querySelector('.sx-grid.gd-do');
  check('member: the ways out stand two to a line, each named for whom (W2, §6)', !!ways && ways.style.gridTemplateColumns === 'repeat(2, minmax(0, 1fr))' && [...ways.querySelectorAll('a')].map(x => x.textContent).slice(0, 4).join() === 'MESSAGE,DOSSIER,SEND,AWARDS' && /^Send to /.test(by(wm, '#workspace a', 'SEND').getAttribute('aria-label')), ways && ways.textContent);
  const shut = [...dob.querySelectorAll('.sx-shut')];
  check('member: acts you may not take share one reason, said once (W2)', shut.length === 1 && shut[0].textContent === 'RANK AND RIGHTS · REMOVENOT YOUR PERMISSION · ADMIN' && (dob.textContent.match(/NOT YOUR PERMISSION/g) || []).length === 1, shut.map(x => x.textContent).join(' | '));
  /* T1: a member's planet and fleet by whose they are. */
  check('member: the planet and the fleet are named for their owner, the id beside (T1)', /PLANETARDENT MINOR2-322/.test(text(wm)) && /FLEETILEX'S FLEET9-322/.test(text(wm)) && by(wm, '#workspace a', 'ILEX\'S FLEET').title === 'Ilex\'s fleet · 9-322', text(wm));
  const short = await open('#guild/members/player/1-3310');
  check('member: a member drawing more than they have is SHORT BY, never a negative spare (W2)', /SHORT BY3W/.test(text(short)) && !/SPARE-/.test(text(short)), text(short));

  /* W2: grants sorted as text (1-1, 1-10, 1-107, 1-2). The owner, the admins, then by id as a number; all in a box that scrolls. */
  const wg = await open('#guild/command/settings/grants');
  const ids = [...wg.document.querySelectorAll('#workspace [data-holder]')].map(n => n.dataset.holder);
  check('grants: holders are the owner, the admins, then everyone by id as a number (W2)', ids.join() === '1-12,1-2,1-7,1-61,1-73,1-107,1-194,1-301,1-1985,1-2155,1-1,1-9,1-10', ids.join());
  check('grants: the list scrolls in its box instead of running under the fold (W2)', !!wg.document.querySelector('#workspace .gd-scroll.sx-scroll-y [data-holder]') && wg.document.querySelector('#workspace .gd-scroll').dataset.rows === '13');

  /* §6: three links named just "SET" on one screen. */
  const ws = await open('#guild/command/settings');
  const sets = [...ws.document.querySelectorAll('#workspace a')].filter(x => x.textContent === 'SET').map(x => x.getAttribute('aria-label'));
  check('settings: each SET is named for what it sets (§6)', sets.length === 3 && new Set(sets).size === 3 && sets.join('|') === 'Set: Rename the guild|Set: Set the logo|Set: Set the guild file', sets.join('|'));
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

  /* W2: the founders box cut the address to "STRUCTS1K60…" with nothing to copy it. */
  const wf = await open('#guild/command/founders');
  const addr = wf.document.querySelector('#workspace [data-address]'), copy = wf.document.querySelector('#workspace a[aria-label^="Copy the address of"]');
  let copied = null; Object.defineProperty(wf.navigator, 'clipboard', { configurable: true, value: { writeText: async v => { copied = v; } } });
  copy.click(); await settle(wf, 40);
  check('founders: the address is whole, in its own case, with a control that copies it (W2)', addr.textContent === 'structs1ashfall0000000000000000000000000000' && !addr.classList.contains('el') && addr.style.textTransform === 'none' && addr.style.overflowWrap === 'anywhere' && copied === addr.textContent && /COPIED/.test(text(wf)), addr.textContent + ' ' + copied);

  /* W2: the plan page was one line, "NO WAR PLAN"; priority said "NO PRIORITY" and "NOT SET" both. */
  const bare = { mcp_guild_command: a => Object.assign(w0.__FIX__.mcp_guild_command(a), { plans: [], priority: null }) };
  const wp = await open('#guild/command/plan', bare);
  check('plan: with none published the page holds its state, who publishes and the war as it stands (W2)', /WAR PLANNOT PUBLISHED/.test(text(wp)) && /PUBLISHESRANK 1–3/.test(text(wp)) && /YOUMAY PUBLISH/.test(text(wp)) && /WAR · WHOLE GUILD · SINCE/.test(text(wp)) && /OUR RAIDS1,123/.test(text(wp)) && !/NO WAR PLAN/.test(text(wp)), text(wp).slice(0, 400));
  check('plan: the war box there is measured by its own column', !!wp.document.querySelector('#workspace .gd-main .gd-war .gd-tiles'));
  const wq = await open('#guild/command/priority', bare);
  check('priority: an empty list says so once (W2)', /NO PRIORITY/.test(text(wq)) && !/NOT SET/.test(text(wq)), text(wq));

  /* §6: a table's columns are named. */
  const wi = await open('#guild/inbox');
  check('inbox: the state column has a name (§6)', [...wi.document.querySelectorAll('#workspace thead th')].map(h => h.textContent).slice(0, 4).join('|') === 'GUILD|FROM|RANK|STATE');
}
check('every screen: no absent reading is printed as null, undefined or NaN', !leaks.length, leaks.join(' '));
done();
