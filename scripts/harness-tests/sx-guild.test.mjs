// The Guild room: command, members, token, diplomacy, inbox, and every opened screen.
import { boot, text, calls, go, settle, check, done } from './_sx.mjs';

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
const since = w => { const n = w.__CALLS__.length; return command => w.__CALLS__.slice(n).filter(c => c.command === command); };

/* ── Command ─────────────────────────────────────────────────────────── */
let w = await open('#guild');
let t = text(w);
check('command: the five sub-tabs, command open', [...w.document.querySelectorAll('.sui-screen-nav-item')].map(a => a.textContent).join(' ') === 'COMMAND MEMBERS TOKEN DIPLOMACY INBOX' && tab(w) === 'COMMAND');
check('command: the guild, its size, your rank and how to join', /ORBITAL HYDRO 0-1/.test(t) && /MEMBERS5,078/.test(t) && /YOUR RANKRANK 3/.test(t) && /JOININGAPPLICATION/.test(t), t.slice(0, 300));
check('command: your guilds lists the one you serve and the one you own', /ORBITAL HYDRO\s*SERVE/.test(t) && /NORTH RING\s*OWN/.test(t) && /FOUND A GUILD/.test(t));
check('command: the open rally with who is raided, by whom, and how many answered', /RALLY · 2-8812/.test(t) && /MEMBERMARROW/.test(t) && /RAIDED BY1-2788/.test(t) && /ANSWERED\s*14/.test(t));
check('command: members under attack, the one with no rally offers one', /UNDER ATTACK · 2/.test(t) && /WREN\s*POST RALLY/.test(t) && /2-1560\s*GRELL/.test(t));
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
check('command: with no guild, the ways in', /YOU SERVE IN NO GUILD/.test(text(w)) && /YOUR INVITATIONS/.test(text(w)) && /FOUND A GUILD/.test(text(w)));
w = await open('#guild', { mcp_guild_command: a => ({ guild: '0-1', tip: 1, draft: [], me: { player: '1-194', rank: 3, rights: { rally: true, direct: false, publish: false, set_ladder: false } }, ladder: { set_ladder: 1, rally: 5, direct: 3, publish: 3 }, owner: '1-12', rallies: [], rally_room_id: '!r', rally_user_id: '@u', priority: null, plans: [], log: [] }),
  terminal_guild_members: a => ({ guild_id: a.guildId, height: 1, members: [] }) });
check('command: empty states for raids, plan and priority', /NO RAIDS ON MEMBERS/.test(text(w)) && /NO WAR PLAN/.test(text(w)) && /NOTHING SET FIRST/.test(text(w)) && !/RALLY ·/.test(text(w)));

/* ── A rally, opened; the old deep link ──────────────────────────────── */
w = await open('#guild/0-1/defence/rally/' + encodeURIComponent('$r1'));
t = text(w);
check('rally: the old deep link opens the rally on the command tab', tab(w) === 'COMMAND' && /RALLY · 2-8812/.test(t) && /OPEN/.test(t));
check('rally: the raid, the asks, the note and who answered', /THEIR HOME2-5851/.test(t) && /RAID HOME/.test(t) && /Kestrel is on Ashfall/.test(t) && /ANSWERS · 14/.test(t) && /CONTRIBUTING9ILEX, SABLE, TERN/.test(t));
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
check('rally: one that is not in history says so', /RALLY NOT IN RECENT GUILD HISTORY/.test(text(w)));

/* ── Post a rally ────────────────────────────────────────────────────── */
w = await open('#guild/command/rally/for/1-1560');
t = text(w);
check('post rally: offers only raids with no rally, the asked member picked', /POST A RALLY/.test(t) && /WREN 2-1560/.test(t) && !/MARROW/.test(t) && /RAIDED BYGRELL/.test(t) && /THEIR HOME2-6100/.test(t));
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
await type(w, 'Find a member', 'wren'); await radio(w, 'MINE'); await radio(w, '30 MIN');
await press(w, 'PUT FIRST'); await sign(w, 'PUBLISH');
a = last(w, 'mcp_guild_priority_set').args;
check('priority: putting a member\'s work first names the member, the work and the end', a.item.player === '1-1560' && a.item.task === 'mine' && a.untilMs > Date.now() + 29 * 60000 && a.untilMs < Date.now() + 31 * 60000);
w = await open('#guild/command/priority', { mcp_guild_priority_set: () => ({ ok: false, before_submission: true, error: 'Guild priorities changed. Review the current order.' }) });
w.document.querySelector('#workspace a[aria-label="Move MINE · MARROW up"]').click(); await settle(w);
await press(w, 'SAVE'); await sign(w, 'SAVE');
check('priority: a refusal is shown in the backend\'s words', /GUILD PRIORITIES CHANGED/.test(float(w)));

/* ── Found a guild ───────────────────────────────────────────────────── */
w = await open('#guild/command/found');
check('found: starts with nothing to sign', /FOUND A GUILD/.test(text(w)) && /NAME THE GUILD/.test(text(w)) && by(w, '#workspace a', 'FOUND').hasAttribute('aria-disabled') && /YOU SERVE IN ORBITAL HYDRO/.test(text(w)));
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
check('members: the roster with rank, headroom and when last seen', /SABLE 1-12/.test(t) && /500W/.test(t) && /YOU 1-194/.test(t) && /1–10 OF 12/.test(t) && /ALL 12/.test(t) && /OFFICERS 6/.test(t) && /NO POWER 1/.test(t) && /RAIDED 2/.test(t), t.slice(0, 400));
check('members: each row carries the message icon', w.document.querySelectorAll('#workspace td.sx-door a.door').length === 10);
check('members: who is waiting, who is invited, and the rank rules', /WAITING · 2/.test(t) && /OSPREY 1-5102/.test(t) && /INVITED · 1/.test(t) && /REED 1-6001/.test(t) && /RALLYRANK 1–5/.test(t) && /ENTRY RANK101/.test(t) && !/null|undefined/.test(t));
await press(w, 'NEXT');
check('members: the next page, and an unread member draws dashes', /11–12 OF 12/.test(text(w)) && /PELL 1-5300———/.test(text(w)), text(w).slice(0, 300));
await type(w, 'Find a member', '1-3310');
check('members: finding by id matches the exact id only', /BRINE 1-3310/.test(text(w)) && /1–1 OF 1/.test(text(w)) && /-3W/.test(text(w)));
await type(w, 'Find a member', '');
await press(w, 'RAIDED 2');
check('members: the attacked filter', /1–2 OF 2/.test(text(w)) && /MARROW 1-907\s*RAID/.test(text(w)));
{
  /* The roster arrives whole (5,078 rows in one read on the live guild): FIND runs over all of it, not the ten on screen. */
  const big = { guild_id: '0-1', height: 4117004, count: 5078, dated: 5078, members: Array.from({ length: 5078 }, (_, i) => ({ player_id: '1-' + (2000 + i), name: i === 4321 ? 'Reginald-Bennett-Longname' : 'Member-' + i, tag: 'OH', pfp: null, rank: 101, headroom_mw: 2660615, online: true, planet_id: '2-' + (9000 + i), fleet_id: '9-' + (2000 + i), substation_id: '4-1', last_action_block: 4092835, quiet_blocks: i === 4321 ? 4117003 : 24169 })) };
  const wb = await open('#guild/members', { terminal_guild_members: big });
  const heads = [...wb.document.querySelectorAll('#workspace table.t thead th')].map(h => h.textContent).filter(Boolean);
  check('members: the table is member, rank, spare power and seen', heads.join('|') === 'MEMBER|RANK|SPARE|SEEN' && /1–10 OF 5,078/.test(text(wb)), heads.join('|'));
  const n = wb.__CALLS__.length;
  await type(wb, 'Find a member', 'longname');
  const rows = [...wb.document.querySelectorAll('#workspace tbody tr')];
  check('members: FIND reaches a member far past the first page', rows.length === 1 && /REGINALD-BENNETT-LONGNAME 1-6321/.test(rows[0].textContent) && /1–1 OF 1/.test(text(wb)) && /ALL 1OFFICERS/.test(text(wb)), text(wb).slice(0, 200));
  check('members: FIND filters what was read, it asks the backend nothing', wb.__CALLS__.length === n);
  const name = rows[0].querySelector('th .sui-text-label'), seen = rows[0].lastChild.previousSibling;
  check('members: a long name gives way with an ellipsis and keeps its full words', name.classList.contains('el') && name.style.maxWidth === '216px' && name.title === 'Reginald-Bennett-Longname 1-6321');
  // SEEN holds at most seven characters ("4117K BL"): thousands of blocks are shortened, never the column cut.
  check('members: SEEN is short enough for its column at any age', seen.textContent === '4117K BL' && seen.textContent.length <= 8 && !seen.querySelector('.el'), seen.textContent);
  await type(wb, 'Find a member', '9-6321');
  check('members: FIND by fleet id is exact across the whole roster', wb.document.querySelectorAll('#workspace tbody tr').length === 1 && /1-6321/.test(text(wb)));
  await type(wb, 'Find a member', 'member-50');
  check('members: a broad FIND pages through every match', /1–10 OF 89/.test(text(wb)), text(wb).slice(0, 120));
}
let went = []; w.Shell.go = h => went.push(h);
w.document.querySelector('#workspace td.sx-door a.door').click();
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
check('members: empty roster and empty queue', /NO MEMBERS RETURNED/.test(text(w)) && /NO ONE IS WAITING/.test(text(w)));
w = await open('#guild/0-1/members/station/4-8');
check('members: the old station link lists that station\'s members', tab(w) === 'MEMBERS' && /AT STATION 4-8/.test(text(w)) && /ALL 2/.test(text(w)));
w = await open('#guild/0-1/members/raid-unread');
check('members: the old no-reading link lists members with no raid reading', /NO RAID READING/.test(text(w)) && /PELL 1-5300/.test(text(w)) && /ALL 1/.test(text(w)));

/* ── One member ──────────────────────────────────────────────────────── */
w = await open('#guild/0-1/members/player/1-907');
t = text(w);
check('member: the old deep link opens the member with power, home and the raid', tab(w) === 'MEMBERS' && /MARROW/.test(t) && /RANK50/.test(t) && /STATEPOWERED/.test(t) && /UNDER ATTACK/.test(t) && /RAIDED BYKESTREL 1-2788/.test(t) && /PLANET2-8812/.test(t));
went = []; const realMap = w.Shell.map; w.Shell.map = id => went.push(id);
w.document.querySelector('#workspace a[aria-label="Open 2-8812 on the map"]').click();
check('member: a planet opens on the map', went.join() === '2-8812');
w.Shell.map = realMap;
w.document.querySelector('#workspace button[aria-label="Less"]').click(); await settle(w);
await press(w, 'SET RANK');
check('member: a rank change shows before and after', /50 → 49/.test(float(w)) && /SET 1-907 TO RANK 49/i.test(float(w)));
await sign(w, 'SET RANK');
a = last(w, 'terminal_guild_admin').args;
check('member: the rank is signed', a.action === 'set_rank' && a.args.player === '1-907' && a.args.rank === 49);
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
check('admit: who asked, when, and what they draw', /ADMIT 2/.test(t) && /OSPREY 1-5102/.test(t) && /2H AGO/.test(t) && /5W/.test(t) && /FLINT 1-5140/.test(t));
check('admit: where they can connect', /ENTRY · 4-9/.test(t) && /OH ELITES 4-8/.test(t) && !/4-300/.test(t) && /EACH NOW5W/.test(t));
await radio(w, 'OH ELITES 4-8');
await press(w, 'ADMIT');
check('admit: the ticket shows the station and what it does to each member', /ADMIT 1-5102 TO 0-1, CONNECTED TO 4-8/i.test(float(w)) && /STATION4-8/.test(float(w)) && /5W → 5W/.test(float(w)));
await sign(w, 'ADMIT');
a = last(w, 'terminal_guild_admin').args;
check('admit: admission is signed with the player and the station', a.action === 'approve' && a.args.player === '1-5102' && a.args.substation === '4-8');
w = await open('#guild/members/admit/1-5140');
check('admit: the picked request and the station it asked for', /FLINT 1-5140LAST GUILD0-3/.test(text(w)) && w.document.querySelector('#workspace tr.sx-on').textContent.includes('FLINT'));
await type(w, 'Player to invite', '1-77'); await press(w, 'INVITE'); await sign(w, 'INVITE');
a = last(w, 'terminal_guild_admin').args;
check('admit: an invitation is signed for the typed player', a.action === 'invite' && a.args.player === '1-77' && a.args.substation === '4-8');
w = await open('#guild/members/admit', { terminal_guild_membership: () => { throw 'no guild login'; } });
check('admit: a failed queue read is shown', /NO GUILD LOGIN/.test(text(w)));

/* ── Ranks, buying a rank ────────────────────────────────────────────── */
w = await open('#guild/administrators');
t = text(w);
check('ranks: the old administrators link opens ranks: who may do what, officers, admins', tab(w) === 'MEMBERS' && /POST A RALLYRANK 1–5/.test(t) && /PUBLISH A PLANRANK 1–3/.test(t) && /OFFICERS · 3/.test(t) && /1-12\s*OWNER/.test(t) && /1-61\s*ADMIN/.test(t));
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
check('token: the old treasury link opens the token tab with supply, bank and treasury', tab(w) === 'TOKEN' && /SUPPLY120,000HYDRO/.test(t) && /IN THE BANK8\.2KαALPHA/.test(t) && /EACH TOKEN0\.068/.test(t) && /TREASURY2\.4Kα64,000 HYDRO/.test(t), t.slice(0, 300));
check('token: minted and burned by hour, newest first', /2026-12-10 11H5,000/.test(t) && /−120/.test(t) && t.indexOf('2026-12-10') < t.indexOf('2026-12-09'));
await type(w, 'Alpha from the treasury', '100'); await type(w, 'Tokens to make', '5000');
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
  check('token: a tiny rate is read as tokens to one Alpha', /PER ALPHA52,930HYDRO/.test(text(wt)) && !/E-5|EACH TOKEN|0\.0000/.test(text(wt)), text(wt).slice(0, 200));
  Object.assign(live.banks[0], { collateral: 1000100, collateral_exact: '1000100', supply: 3000000000000, supply_exact: '3000000000000', ratio: 3.3336666666666665e-7 });
  wt = await open('#guild/token', { terminal_guild_banks: live });
  check('token: millions of tokens to one Alpha are shortened', /PER ALPHA3\.0MHYDRO/.test(text(wt)), text(wt).slice(0, 200));
  Object.assign(live.banks[0], { collateral: 1000000, collateral_exact: '1000000', supply: 1000000, supply_exact: '1000000', ratio: 1 });
  wt = await open('#guild/token', { terminal_guild_banks: live });
  check('token: a rate of a hundredth or more stays Alpha per token', /EACH TOKEN1ALPHA/.test(text(wt)) && !/PER ALPHA/.test(text(wt)), text(wt).slice(0, 200));
}
w = await open('#guild/token');
await type(w, 'Alpha from the treasury', '9000'); await type(w, 'Tokens to make', '1');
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
check('send: the button names what is sent', !!by(w, '#workspace a', 'SEND 500 HYDRO') && /TREASURY HOLDS64,000/.test(text(w)));
await press(w, 'SEND 500 HYDRO');
a = last(w, 'mcp_ticket_preview').args;
check('send: previewed from the treasury to the picked player', a.act === 'guild_send' && a.args.guild === '0-1' && a.args.denom === 'uguild.0-1' && a.args.to[0].to === '1-61' && a.args.to[0].amount === 500000000 && /CANNOT BE UNDONE/.test(float(w)));
await sign(w, 'SEND');
check('send: signed', last(w, 'mcp_ticket_sign').args.act === 'guild_send' && /SENT FROM ORBITAL HYDRO TREASURY/.test(float(w)));
w = await open('#guild/token/send');
await type(w, 'Send to', 'zzz', 260);
check('send: nobody found says why', /NO PLAYER OR GUILD IS NAMED ZZZ/.test(text(w)));

w = await open('#guild/token/bank');
t = text(w);
check('bank: what you hold, what you have, and the bank over time', /YOU HOLD4,200/.test(t) && /YOU HAVE2\.42Kα/.test(t) && /YOU · 2\.42Kα/.test(t) && /THEN6Kα/.test(t) && /NOW8\.2Kα/.test(t) && !!w.document.querySelector('#workspace svg.sx-chart'));
await type(w, 'Tokens to redeem', '1000'); await type(w, 'Least Alpha you accept', '60');
check('bank: about what a redemption returns', /ABOUT68α/.test(text(w)));
await press(w, 'REDEEM'); await sign(w, 'REDEEM');
a = last(w, 'terminal_guild_bank_redeem').args;
check('bank: redeeming signs the tokens and the least Alpha', a.denom === 'uguild.0-1' && a.amount === 1000000000 && a.minAmountAlpha === 60000000 && a.player === '1-194' && /REDEEMED · FEEDBEEF0011/.test(float(w)));
w = await open('#guild/token/bank');
await type(w, 'Tokens to redeem', '9000'); await type(w, 'Least Alpha you accept', '60');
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
check('diplomacy: every guild that crossed yours, with stance and ore both ways', /ALL 4/.test(t) && /RIVALS 1/.test(t) && /ALLIES 1/.test(t) && /CINDER WORKSRIVAL2,4101,912/.test(t) && /TIDEWRIGHTALLY——/.test(t) && /DOCKSIDENEUTRAL377640/.test(t), t);
check('diplomacy: a guild with no record shows dashes', /0-20NEUTRAL——/.test(t));
await press(w, 'RIVALS 1');
check('diplomacy: the stance filter', w.document.querySelectorAll('#workspace tbody tr').length === 1);
w = await open('#guild/0-12/diplomacy');
t = text(w);
check('diplomacy: the old link opens that guild: raids, ore, work lost', tab(w) === 'DIPLOMACY' && /CINDER WORKS 0-12/.test(t) && /OUR RAIDS38THEIR RAIDS41/.test(t) && /OUR WORK LOST~9 H/.test(t) && /THEIRS~7 H/.test(t) && last(w, 'mcp_diplomacy').args.guild === '0-12');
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
check('targets: the old link lists the guild\'s targets with ore, reach and state', tab(w) === 'DIPLOMACY' && /TARGETS · 0-12/.test(t) && /TARGETS27/.test(t) && /KESTREL 1-27882-5851/.test(t) && /9123/.test(t) && /3 \/ 16/.test(t) && /PICKED/.test(t) && /ORE 310 · MIN 1,000/.test(t) && /PAGE 1 OF 2/.test(t));
check('targets: read for that guild', last(w, 'mcp_war_targets').args.filter.guild === '0-12' && last(w, 'mcp_war_targets').args.sort === 'ore');
await press(w, 'NEXT');
check('targets: the next page is read', last(w, 'mcp_war_targets').args.page === 1);
await press(w, 'BY SCORE');
check('targets: sorting reads again from the first page', last(w, 'mcp_war_targets').args.sort === 'score' && last(w, 'mcp_war_targets').args.page === 0);

/* ── Inbox ───────────────────────────────────────────────────────────── */
w = await open('#guild/inbox');
t = text(w);
check('inbox: invitations and your own requests', tab(w) === 'INBOX' && /TIDEWRIGHT1-700250WINVITED/.test(t) && /DOCKSIDE1-156050WINVITED/.test(t) && /CINDER WORKSYOU100WASKED 2D AGO/.test(t), t.slice(0, 300));
check('inbox: what joining changes', /IF YOU JOIN TIDEWRIGHT/.test(t) && /166W → 250W/.test(t) && /YOU LEAVEORBITAL HYDRO/.test(t) && /POWERED AFTERYES/.test(t) && /STATION4-70/.test(t));
check('inbox: you now, and the guild that asked', /YOU NOWGUILDORBITAL HYDRORANK3/.test(t) && /TIDEWRIGHT 0-7MEMBERS1,204/.test(t) && /DECIDED0-3DENIED/.test(t));
await press(w, 'JOIN TIDEWRIGHT');
check('inbox: joining shows the backend preview and your power after', /ACCEPT THE INVITATION TO 0-7/i.test(float(w)) && /166W → 250W/.test(float(w)) && !calls(w, 'terminal_guild_admin').length);
await sign(w, 'JOIN');
a = last(w, 'terminal_guild_admin').args;
check('inbox: the acceptance is signed for that guild', a.guildId === '0-7' && a.action === 'accept_invite');
w = await open('#guild/inbox/0-9');
check('inbox: an invitation that leaves you short says by how much', /IF YOU JOIN DOCKSIDE/.test(text(w)) && /SHORT BY91W/.test(text(w)));
await press(w, 'DECLINE'); await sign(w, 'DECLINE');
check('inbox: declining is signed', last(w, 'terminal_guild_admin').args.action === 'decline_invite' && last(w, 'terminal_guild_admin').args.guildId === '0-9');
w = await open('#guild/inbox/0-12');
check('inbox: your own request can only be withdrawn', /YOU ASKED CINDER WORKS/.test(text(w)) && !by(w, '#workspace a', 'DECLINE'));
await press(w, 'WITHDRAW'); await sign(w, 'WITHDRAW');
check('inbox: withdrawing is signed', last(w, 'terminal_guild_admin').args.action === 'request_revoke');
w = await open('#guild/inbox', { terminal_guild_inbox: { player_id: '1-194', guild_id: '', invites: [], requests: [], application_coverage: { complete: true }, history: [] } });
check('inbox: nothing waiting', /NO INVITATIONS OR REQUESTS/.test(text(w)) && /GUILDNONE/.test(text(w)));
went = []; w.Shell.go = h => went.push(h);
await type(w, 'Guild to ask', '0-7'); await press(w, 'ASK ANOTHER GUILD');
check('inbox: asking another guild opens that guild', went.join() === '#guild/0-7');
w = await open('#guild/inbox', { terminal_guild_inbox: () => { throw 'primary identity not synced yet'; } });
check('inbox: a failed read is shown', /PRIMARY IDENTITY NOT SYNCED YET/.test(text(w)));

/* ── The old routes ──────────────────────────────────────────────────── */
const R = w.ConsoleGuildRoute, r = h => { const x = R(h.split('/').slice(1).map(decodeURIComponent)); return [x.sub, x.gid || '', x.rest.join('/')].join('|'); };
check('routes: every old link lands on a tab', [
  ['#guild/0-3', 'command|0-3|'], ['#guild/0-3/defence', 'command|0-3|'], ['#guild/0-3/defence/rally/$e', 'command|0-3|rally/$e'], ['#guild/0-3/defence/plan/$e/reader/1-9', 'command|0-3|plan/$e/reader/1-9'],
  ['#guild/0-3/members', 'members|0-3|'], ['#guild/0-3/members/player/1-9', 'members|0-3|player/1-9'], ['#guild/0-3/treasury', 'token|0-3|'], ['#guild/inbox', 'inbox||'],
  ['#guild/administrators', 'members||ranks'], ['#guild/permissions', 'members||ranks'], ['#guild/settings', 'command||'], ['#guild/diplomacy', 'diplomacy||'], ['#guild/targets', 'diplomacy||targets'],
  ['#guild/members', 'members||'], ['#guild/treasury', 'token||'], ['#guild/defence', 'command||'], ['#guild/services', 'command||'], ['#guild', 'command||'],
].every(([h, want]) => r(h) === want));
w = await open('#guild/members');
went = []; w.Shell.go = h => went.push(h);
w.location.hash = '#guild/conversations'; await settle(w, 80);
check('routes: conversations opens messages', went.includes('#comms'));
w = await open('#guild');
const leaks = [];
for (const h of ['#guild', '#guild/command/rally', '#guild/command/rally/%24r1', '#guild/command/rally/%24r0', '#guild/command/plan', '#guild/command/plan/publish', '#guild/command/priority', '#guild/command/found', '#guild/0-7', '#guild/members', '#guild/members/player/1-907', '#guild/members/player/1-5300',
  '#guild/members/admit', '#guild/members/ranks', '#guild/members/rank', '#guild/token', '#guild/token/send', '#guild/token/bank', '#guild/diplomacy', '#guild/diplomacy/0-12', '#guild/diplomacy/0-12/targets', '#guild/inbox', '#guild/inbox/0-12']) {
  await go(w, h);
  if (/null|undefined|NaN|\[object/.test(text(w)) || w.document.querySelector('#workspace [innerHTML]')) leaks.push(h);
}
check('every screen: no absent reading is printed as null, undefined or NaN', !leaks.length, leaks.join(' '));
done();
