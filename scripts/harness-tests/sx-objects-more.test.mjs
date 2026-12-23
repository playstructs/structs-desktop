// ONE page per object (shell.js "A: object pages", kit.js trail/objTabs/objHead/objActs, dossier.js + objects.js):
// the @id route, Shell.open and the trail, the registry, the old addresses, and the acts of the player / planet /
// struct / fleet pages, each signing in place through its ticket. Fictional cast (scripts/console-fixtures/objects.js).
//
//   node scripts/harness-tests/sx-objects.test.mjs
// An act's button carries its charge after its verb (GUARD · 1): found by its verb.
import { boot, calls, settle, check, done, go } from './_sx.mjs';
import { $, extra, start, txt, page, trail, tabs, tab, acts, act, floats, tk, lit, press, pressIn, last, open, list, figs, typeIn } from './_objects.mjs';

let w = await start();
// ── Z: the removal refused by the keeper's rule, said in its words, nothing signed ──
{
  const z = await start();
  const pv0 = z.__FIX__.mcp_chain_act_preview;
  z.__FIX__.mcp_chain_act_preview = a => (a.act === 'member_remove' ? Object.assign(pv0(a), { ok: false, problems: ['removing needs a better rank than theirs: you are rank 4, they are rank 4'] }) : pv0(a));
  await open(z, '#lab/history/@1-4410/guild', 600);
  await press(z, act(z, 'REMOVE'), 400);
  check('Z REMOVE refused: the keeper\'s words (rank), no REMOVE to press, nothing signed', /YOU ARE RANK 4, THEY ARE RANK 4/.test(txt(tk(z))) && ![...tk(z).querySelectorAll('a')].some(a => a.textContent === 'REMOVE') && !calls(z, 'mcp_chain_act_sign').length && !calls(z, 'mcp_ticket_sign').length, txt(tk(z)));
}
// ── Z: RALLY in a founder account's guild, posted through that account's own session ──
{
  const z = await start();
  const members0 = z.__FIX__.terminal_guild_members;
  z.__FIX__.terminal_guild_members = a => { const v = members0(a);
    if (a.guildId === '0-16' && v && Array.isArray(v.members)) v.members = v.members.map(x => (x && x.player_id === '1-5130' ? Object.assign({}, x, { under_attack: { by: '1-88', by_name: 'Kestrel', fleet: '9-88', home: '2-8840', observed_ms: Date.now() - 60000 } }) : x));
    return v; };
  const sec = name => z.document.querySelector('#workspace [data-sec="' + name + '"]');
  await open(z, '#lab/history/@1-5130/guild', 700);
  check('Z FOUNDER: QUILL raided: UNDER ATTACK with RALLY (your founder may post a rally in North Ring)', !!sec('UNDER ATTACK') && [...sec('UNDER ATTACK').querySelectorAll('[role="button"]')].some(b => b.textContent === 'RALLY'), txt(sec('UNDER ATTACK')));
  await pressIn(z, sec('UNDER ATTACK'), 'RALLY', 400);
  check('Z …its ticket: POSTS AS ASHFALL OPS, the guild room, nothing signed on the chain', /RALLY THE GUILD/.test(txt(tk(z))) && /POSTS ASASHFALL OPS 1-5124/.test(txt(tk(z))) && /WHO HEARSGUILD ROOM · 2/.test(txt(tk(z))) && /SIGNSNOTHING · A GUILD MESSAGE/.test(txt(tk(z))), txt(tk(z)));
  await pressIn(z, tk(z), 'POST RALLY', 600);
  { const a = (last(z, 'matrix_rally_post') || {}).args || {};
    check('Z …posted through the founder\'s session (0-16#1-5124), for that raid', a.guild_id === '0-16#1-5124' && a.planet === '2-5130' && a.member === '1-5130' && a.attacker === '1-88' && a.fleet === '9-88' && JSON.stringify(a.asks) === '["raid","watch"]' && /RALLY POSTED/.test(txt(tk(z))), JSON.stringify(a) + ' ' + txt(tk(z))); }
  await pressIn(z, tk(z), 'DONE', 300);
  // The guild command answer moved on (another account): the post is refused before anything is sent.
  const cmd0 = z.__FIX__.mcp_guild_command;
  await pressIn(z, sec('UNDER ATTACK'), 'RALLY', 400);
  z.__FIX__.mcp_guild_command = a => Object.assign(cmd0(a), a.guild === '0-16' ? { session_key: '0-16#1-9999' } : {});
  const sent = calls(z, 'matrix_rally_post').length;
  await pressIn(z, tk(z), 'POST RALLY', 600);
  check('Z …a session that changed since the ticket opened: refused in words, nothing posted', calls(z, 'matrix_rally_post').length === sent && /ACCOUNT OR RALLY PERMISSION CHANGED/i.test(txt(tk(z))), txt(tk(z)));
  z.__FIX__.mcp_guild_command = cmd0;
  await pressIn(z, tk(z), 'CANCEL', 200);
}
// ── Z2: the rally that covers a raid, answered and its target claimed from the GUILD tab, as the account Guild command
//    reads as (your founder's own session in North Ring; you, in the guild you serve in) ──
{
  const z = await start(), NR = '0-16', KEY = '0-16#1-5124';
  const frame = { v: 1, raid: { planet: '2-5130', member: '1-5130', attacker: '1-88', fleet: '9-88' }, asks: ['raid', 'watch'], home: '2-8840', direct: false, note: '' };
  const covering = o => Object.assign({ event_id: '$nr1', room_id: '!nr:matrix.nr.test', poster: '1-5124', poster_name: 'Ashfall Ops', poster_rank: 1, at_ms: Date.now() - 90000, rally: frame, claim: null, closed: false, mine: null, my_answers: [], tally: { total: 3, keys: [] } }, o || {});
  let rallies = [covering()];
  const members0 = z.__FIX__.terminal_guild_members, cmd0 = z.__FIX__.mcp_guild_command;
  z.__FIX__.terminal_guild_members = a => { const v = members0(a);
    if (a.guildId === NR && v && Array.isArray(v.members)) v.members = v.members.map(x => (x && x.player_id === '1-5130' ? Object.assign({}, x, { under_attack: { by: '1-88', by_name: 'Kestrel', fleet: '9-88', home: '2-8840', observed_ms: Date.now() - 60000 } }) : x));
    return v; };
  z.__FIX__.mcp_guild_command = a => (a.guild === NR ? Object.assign(cmd0(a), { rallies: JSON.parse(JSON.stringify(rallies)) }) : cmd0(a));
  const sec = name => z.document.querySelector('#workspace [data-sec="' + name + '"]');
  const VERBS = ['WATCH', 'RALLY', 'ANSWER', 'CLAIM', 'RELEASE'], btns = () => [...sec('UNDER ATTACK').querySelectorAll('[role="button"], button')].map(b => b.textContent).filter(t => VERBS.includes(t));
  await open(z, '#lab/history/@1-5130/guild', 700);
  check('Z2 FOUNDER: Quill\'s raid has a rally: UNDER ATTACK says RALLY 3 ANSWERED · TARGET NO ONE YET; ANSWER and CLAIM, no second RALLY', /RALLY3 ANSWERED/.test(txt(sec('UNDER ATTACK'))) && /TARGETNO ONE YET/.test(txt(sec('UNDER ATTACK'))) && btns().join() === 'WATCH,ANSWER,CLAIM', txt(sec('UNDER ATTACK')) + ' ' + btns());
  await pressIn(z, sec('UNDER ATTACK'), 'ANSWER', 400);
  check('Z2 …ANSWER: its ticket: about Quill, raided by Kestrel, CONTRIBUTING, POSTS AS ASHFALL OPS 1-5124, nothing signed on the chain', /ANSWER THE RALLY/.test(txt(tk(z))) && /RAIDED BYKESTREL 1-88/.test(txt(tk(z))) && /ANSWERCONTRIBUTING/.test(txt(tk(z))) && /POSTS ASASHFALL OPS 1-5124/.test(txt(tk(z))) && /SIGNSNOTHING · A GUILD MESSAGE/.test(txt(tk(z))), txt(tk(z)));
  await pressIn(z, tk(z), 'ANSWER', 600);
  { const a = (last(z, 'mcp_rally_answer_as') || {}).args || {};
    check('Z2 …answered through the founder\'s session (0-16#1-5124), never the primary\'s', a.guild_id === KEY && a.event_id === '$nr1' && a.answer === ':contributing:' && a.on === true && !calls(z, 'mcp_rally_answer').length && /ANSWER RECORDED/.test(txt(tk(z))), JSON.stringify(a) + ' ' + txt(tk(z))); }
  rallies = [covering({ mine: ':contributing:', my_answers: [':contributing:'] })];
  await pressIn(z, tk(z), 'DONE', 600);
  check('Z2 …read again: YOUR ANSWER CONTRIBUTING; ANSWER gone, CLAIM stays', /YOUR ANSWERCONTRIBUTING/.test(txt(sec('UNDER ATTACK'))) && btns().join() === 'WATCH,CLAIM', txt(sec('UNDER ATTACK')) + ' ' + btns());
  await pressIn(z, sec('UNDER ATTACK'), 'CLAIM', 400);
  check('Z2 CLAIM: its ticket names their home and POSTS AS the founder', /CLAIM THE TARGET/.test(txt(tk(z))) && /TARGETKORRIN II/.test(txt(tk(z))) && /POSTS ASASHFALL OPS 1-5124/.test(txt(tk(z))), txt(tk(z)));
  await pressIn(z, tk(z), 'CLAIM', 600);
  { const a = (last(z, 'mcp_rally_claim_as') || {}).args || {};
    check('Z2 …claimed through the founder\'s session', a.guild_id === KEY && a.event_id === '$nr1' && a.release === false && !calls(z, 'mcp_rally_claim').length && /TARGET CLAIMED/.test(txt(tk(z))), JSON.stringify(a) + ' ' + txt(tk(z))); }
  rallies = [covering({ mine: ':contributing:', my_answers: [':contributing:'], claim: { player: '1-5124', name: 'Ashfall Ops' } })];
  await pressIn(z, tk(z), 'DONE', 600);
  check('Z2 …the target is the founder\'s: TARGET ASHFALL OPS · YOURS, RELEASE', /TARGETASHFALL OPS · YOURS/.test(txt(sec('UNDER ATTACK'))) && btns().join() === 'WATCH,RELEASE', txt(sec('UNDER ATTACK')) + ' ' + btns());
  // Another member holds it: no CLAIM.
  rallies = [covering({ claim: { player: '1-77', name: 'Pike' } })];
  await open(z, '#lab/history/@1-5130/overview', 400); await open(z, '#lab/history/@1-5130/guild', 700);
  check('Z2 …another member holds the target: TARGET PIKE, no CLAIM', /TARGETPIKE/.test(txt(sec('UNDER ATTACK'))) && btns().join() === 'WATCH,ANSWER', txt(sec('UNDER ATTACK')) + ' ' + btns());
  // The founder's session changed since the ticket opened: refused before anything is posted.
  rallies = [covering()];
  await open(z, '#lab/history/@1-5130/overview', 400); await open(z, '#lab/history/@1-5130/guild', 700);
  await pressIn(z, sec('UNDER ATTACK'), 'ANSWER', 400);
  const cmdNow = z.__FIX__.mcp_guild_command, sent = calls(z, 'mcp_rally_answer_as').length;
  z.__FIX__.mcp_guild_command = a => Object.assign(cmdNow(a), a.guild === NR ? { session_key: '0-16#1-9999' } : {});
  await pressIn(z, tk(z), 'ANSWER', 600);
  check('Z2 …a session that changed since the ticket opened: refused in words, nothing answered', calls(z, 'mcp_rally_answer_as').length === sent && /ACCOUNT OR GUILD CHANGED/i.test(txt(tk(z))), txt(tk(z)));
  z.__FIX__.mcp_guild_command = cmdNow;
  await pressIn(z, tk(z), 'CANCEL', 200);
}
// ── Z2: the guild you serve in: the covering rally answered as you (mcp_rally_answer), no POSTS AS ──
{
  const o = await start();
  const frame = { v: 1, raid: { planet: '2-5512', member: '1-4410', attacker: '1-88', fleet: '9-88' }, asks: ['watch'], home: '2-8840', direct: false, note: '' };
  const cmd0 = o.__FIX__.mcp_guild_command;
  o.__FIX__.mcp_guild_command = a => Object.assign(cmd0(a), { rallies: [{ event_id: '$oh1', room_id: '!oh:matrix.oh.test', poster: '1-12', poster_name: 'Sable', poster_rank: 1, at_ms: Date.now() - 60000, rally: frame, claim: null, closed: false, mine: null, my_answers: [], tally: { total: 12, keys: [] } }] });
  o.__FIX__.mcp_rally_answer = a => ({ ok: true, guild: '0-1', event_id: a.eventId, answer: a.answer });
  const sec = name => o.document.querySelector('#workspace [data-sec="' + name + '"]');
  await open(o, '#lab/history/@1-4410/guild', 700);
  check('Z2 OWN GUILD: Gannet\'s raid has a rally: RALLY 12 ANSWERED, ANSWER (no target asked, no CLAIM)', /RALLY12 ANSWERED/.test(txt(sec('UNDER ATTACK'))) && [...sec('UNDER ATTACK').querySelectorAll('[role="button"], button')].map(b => b.textContent).filter(t => ['WATCH', 'RALLY', 'ANSWER', 'CLAIM'].includes(t)).join() === 'WATCH,ANSWER', txt(sec('UNDER ATTACK')));
  await pressIn(o, sec('UNDER ATTACK'), 'ANSWER', 400);
  check('Z2 …its ticket has no POSTS AS (you speak as you)', /ANSWER THE RALLY/.test(txt(tk(o))) && !/POSTS AS/.test(txt(tk(o))), txt(tk(o)));
  await pressIn(o, tk(o), 'ANSWER', 600);
  { const a = (last(o, 'mcp_rally_answer') || {}).args || {};
    check('Z2 …answered as you through the guild you serve in (mcp_rally_answer)', a.eventId === '$oh1' && a.answer === ':contributing:' && a.on === true && !calls(o, 'mcp_rally_answer_as').length && /ANSWER RECORDED/.test(txt(tk(o))), JSON.stringify(a) + ' ' + txt(tk(o))); }
}
// ── Z: your devices drawn in place on your own IDENTITY tab (System's own screen and acts) ──
{
  const d = await boot({ hash: '#lab/history', rooms: ['war', 'sim', 'intel', 'system'], fixtures: ['shared', 'intel', 'objects'], extra });
  await open(d, '#lab/history/@1-194/identity', 600);
  const row = [...d.document.querySelectorAll('#workspace a')].find(a => a.textContent === 'OPEN' && /devices/i.test(a.getAttribute('aria-label') || ''));
  check('Z IDENTITY: DEVICES 2 PLAY AS YOU, OPEN draws them here (not a link to System)', !!row && !(row.getAttribute('href') || '').includes('#settings'), txt(page(d)).slice(0, 400));
  await press(d, row, 600);
  const devs = () => d.document.querySelector('#workspace [data-sec="DEVICES"]');
  check('Z …the devices list in place: each device, its rights, REMOVE · MAKE MAIN · EDIT, ADD A DEVICE; the address stays on the page', /DEVICES PLAY AS MERIDIAN|DEVICES PLAY AS YOU/.test(txt(devs())) && /THIS COMPUTER/.test(txt(devs())) && /PHONE/.test(txt(devs()))
    && /MAKE MAIN/.test(txt(devs())) && /ADD A DEVICE/.test(txt(devs())) && d.location.hash === '#lab/history/@1-194/identity' && !!calls(d, 'mcp_devices').length, txt(devs()).slice(0, 400));
  await pressIn(d, devs(), 'REMOVE', 500);
  check('Z …REMOVE on the phone: its ticket in place (System\'s own act)', /REMOVE A DEVICE/.test(txt(tk(d))) && last(d, 'mcp_chain_act_preview').args.act === 'address_revoke' && last(d, 'mcp_chain_act_preview').args.args.address === 'structs1phone0000000000000000000000000000', txt(tk(d)));
  await pressIn(d, tk(d), 'REMOVE', 500);
  check('Z …signed against its review, still on your page', JSON.stringify(last(d, 'mcp_chain_act_sign').args) === JSON.stringify({ act: 'address_revoke', args: { address: 'structs1phone0000000000000000000000000000' }, reviewed: d.__RK__('address_revoke') }) && d.location.hash === '#lab/history/@1-194/identity', JSON.stringify((last(d, 'mcp_chain_act_sign') || {}).args));
  await pressIn(d, tk(d), 'DONE', 500);
  check('Z …the list is read again after the act', calls(d, 'mcp_devices').length >= 2 && !!devs() && /PHONE/.test(txt(devs())));
  await pressIn(d, devs(), 'MAKE MAIN', 500);
  check('Z …MAKE MAIN: its ticket in place', last(d, 'mcp_chain_act_preview').args.act === 'primary_address' && /MAKE MAIN/.test(txt(tk(d))), txt(tk(d)));
  await pressIn(d, tk(d), 'CANCEL', 200);
  const add = [...devs().querySelectorAll('[role="button"]')].find(b => b.textContent === 'ADD A DEVICE');
  await press(d, add, 400);
  check('Z …ADD A DEVICE: a pairing code made here', /K7Q2-M9XD/.test(txt(devs())) && !!calls(d, 'mcp_device_code_create').length, txt(devs()).slice(-300));
  const close = [...d.document.querySelectorAll('#workspace a')].find(a => a.textContent === 'CLOSE' && /devices/i.test(a.getAttribute('aria-label') || ''));
  if (close) { const cancel = [...devs().querySelectorAll('a')].find(a => a.textContent === 'CANCEL'); if (cancel) { cancel.click(); await settle(d, 200); } }
  await press(d, close, 200);
  check('Z …CLOSE puts the list away', !d.document.querySelector('#workspace [data-sec="DEVICES"] .sui-data-card, #workspace [data-sec="DEVICES"] table'));
  await open(d, '#lab/history/@1-2917/identity', 500);
  check('Z a replicant\'s IDENTITY lists no devices (the devices play as you)', !/PLAY AS YOU/.test(txt(page(d))) && !(d.document.querySelector('#workspace [data-sec="DEVICES"]') || { children: [] }).children.length, txt(page(d)).slice(0, 300));
  // A failed read of the list says so in the backend's words, with a retry, in place.
  await open(d, '#lab/history/@1-194/identity', 500);
  const dev0 = d.__FIX__.mcp_devices;
  d.__FIX__.mcp_devices = () => { throw new Error('rpc error: devices unavailable'); };
  const again = [...d.document.querySelectorAll('#workspace a')].find(a => a.textContent === 'OPEN' && /devices/i.test(a.getAttribute('aria-label') || ''));
  await press(d, again, 500);
  check('Z …a list that cannot be read: the backend\'s words and a retry, on your page', /DEVICES UNAVAILABLE/i.test(txt(devs())) && /RETRY|TRY AGAIN/i.test(txt(devs())) && d.location.hash === '#lab/history/@1-194/identity', txt(devs()));
  d.__FIX__.mcp_devices = dev0;
}
// ── F9 (app round 9): FIRE's weapon choice and odds, the build preview's refusals, MOVE, POWER's draw ───────────
{
  const f = await start();
  const ftk = () => [...f.document.querySelectorAll('.sx-float')].at(-1) || null;
  const fpress = async (label, ms = 300) => { const b = [...f.document.querySelectorAll('#workspace .sx-dossier-acts .sui-screen-btn')].find(x => x.textContent.trim() === label || x.textContent.trim().startsWith(label + ' · ')); if (!b) throw Error('no ' + label); b.click(); await settle(f, ms); };
  const radio = (prefix, re) => { const i = [...ftk().querySelectorAll('input[type="radio"]')].find(x => x.name.startsWith(prefix) && re.test(x.parentElement.textContent)); i.checked = true; i.dispatchEvent(new f.Event('change')); };
  await go(f, '#lab/history/@5-2940'); await settle(f, 400);
  const pg = txt(f.document.querySelector('#workspace .sx-obj'));
  check('A3 a hull with two weapons (#79): ONE table under the readings, a row each: slot, weapon, shots, charge, reach, in reach; FIRE carries the charge', /WEAPONS · 2SLOTWEAPONSHOTSCHARGEREACHESIN REACHPRIMARYBOMBARDMENT1 TIMES 25LAND · WATER4SECONDARYMISSILE BATTERY1 TIMES 25SPACE1/.test(pg) && /ACTIONSGUARD · 1POWER OFFFIRE · 5SCRAP · 1/.test(pg) && !/CHARGE PER ACT/.test(pg), pg.slice(-500));
  await fpress('FIRE', 400);
  check('A3 FIRE: a weapon to choose; primary first, its targets, an armour-piercing hit through the Tank', /WEAPON1 · BOMBARDMENT · 52 · MISSILE BATTERY · 5IT DOESBOMBARDMENT · 2 DAMAGE · UNGUIDED · PIERCES ARMOUR/.test(txt(ftk())) && /TANK 5-79 · LAND · SURE · 3 → 1/.test(txt(ftk())), txt(ftk()));
  radio('weapon-', /MISSILE BATTERY/); await settle(f, 300);
  check('A3 …the secondary re-reads the shot for that weapon and lists what it reaches', calls(f, 'mcp_in_reach').at(-1).args.weapon === 'secondary' && /ORBITAL SHIELD GENERATOR 5-82 · SPACE · SURE · 6 → 4/.test(txt(ftk())) && !/TANK 5-79/.test(txt(ftk())) && /MISSILE BATTERY · 2 DAMAGE · GUIDED/.test(txt(ftk())), txt(ftk()));
  await pressIn(f, ftk(), 'FIRE', 300);
  check('A3 …and fires the weapon chosen', JSON.stringify(calls(f, 'mcp_struct_act').at(-1).args) === JSON.stringify({ player: '1-2917', action: 'attack', args: { player: '1-2917', attacker_id: '5-2940', target_id: '5-82', weapon: 'secondary' }, exactPlayer: true }), JSON.stringify(calls(f, 'mcp_struct_act').at(-1)));
  await pressIn(f, ftk(), 'DONE', 300);
  // Two weapons and a short battery: the mirror's refusal on the CHARGE row; FIRE answers it in those words and signs nothing.
  f.__CHARGE__ = 2;
  const sent = calls(f, 'mcp_struct_act').length;
  await fpress('FIRE', 400);
  check('A3 …short of charge: the refusal in the mirror\'s words on the ticket', /CHARGEATTACK 5-79 NOT SENT · CHARGE 2 OF 5 · BACK AT BLOCK 2,612,444/.test(txt(ftk())), txt(ftk()));
  await pressIn(f, ftk(), 'FIRE', 300);
  check('A3 …FIRE then says it and nothing is signed', calls(f, 'mcp_struct_act').length === sent && /NOT SENT · CHARGE 2 OF 5/.test(txt(ftk())), txt(ftk()));
  await pressIn(f, ftk(), 'CANCEL', 200);
  f.__CHARGE__ = 5;
  // The odds cannot be read: the ticket says so in the backend's words and still lists what the page sees in reach.
  const reach0 = f.__FIX__.mcp_in_reach;
  f.__FIX__.mcp_in_reach = () => { throw new Error('The galaxy is not read yet. Try again in a moment.'); };
  await go(f, '#lab/history/@5-2931'); await settle(f, 400);
  await fpress('FIRE', 400);
  check('A2 …odds unread: ODDS says why, no guessed health; the targets still listed', /ODDSNOT READ · THE GALAXY IS NOT READ YET/.test(txt(ftk())) && /ORE BUNKER 5-78 · LAND · 6/.test(txt(ftk())) && !/6 → 4/.test(txt(ftk())), txt(ftk()));
  await pressIn(f, ftk(), 'CANCEL', 200);
  f.__FIX__.mcp_in_reach = reach0;
  // MOVE: only the Command Ship's local gun changes reach; its guard's block is lost when it leaves their ambit.
  await go(f, '#lab/history/@5-1'); await settle(f, 400);
  await fpress('MOVE', 300);
  check('LOW MOVE: the Command Ship\'s gun then hits the new ambit only; the Battleship guarding it in space loses its block', /ITS GUN THEN HITSAIR ONLY/.test(txt(ftk())) && /BLOCKS LOSTBATTLESHIP 5-41/.test(txt(ftk())) && /CHARGE3 · HAVE 5 · EMPTIES/.test(txt(ftk())), txt(ftk()));
  await pressIn(f, ftk(), 'CANCEL', 200);
  check('LOW the POWER box: what it draws online is its PassiveDraw (the Behaviours catalogue), not a build figure', /POWERPOWERONDRAWS50WCHARGE4/.test(txt(f.document.querySelector('#workspace .sx-obj'))) && calls(f, 'mcp_profiles_get').length > 0, txt(f.document.querySelector('#workspace .sx-obj')).slice(0, 600));
  // A4: a build the chain refuses: its words on THE CHAIN row; BUILD answers them and signs nothing.
  await go(f, '#lab/history/@2-223/structs'); await settle(f, 500);
  f.__CHARGE__ = 0;
  await pressIn(f, f.document.querySelector('#workspace [data-empty="space-2"]'), 'BUILD', 400);
  check('A4 …refused: the chain\'s own words', /THE CHAINSTRUCT TYPE \(17\) REQUIRED CHARGE OF 1 FOR BUILD, BUT PLAYER \(1-194\) ONLY HAD 0/.test(txt(ftk())), txt(ftk()));
  const built = calls(f, 'mcp_struct_act').length;
  await pressIn(f, ftk(), 'BUILD', 300);
  check('A4 …BUILD signs nothing then', calls(f, 'mcp_struct_act').length === built && /ONLY HAD 0/.test(txt(ftk())));
  await pressIn(f, ftk(), 'CANCEL', 200);
  f.__CHARGE__ = 5;
  // Without the preview command, the rules mirror's charge check and what the page holds.
  const bp0 = f.__FIX__.mcp_build_preview;
  f.__FIX__.mcp_build_preview = () => { throw new Error('Command mcp_build_preview not found'); };
  await pressIn(f, f.document.querySelector('#workspace [data-empty="space-2"]'), 'BUILD', 400);
  check('A4 …no preview served: the mirror\'s check (mcp_ticket_preview build) and the charge the page holds', calls(f, 'mcp_ticket_preview').some(c => c.args.act === 'build' && c.args.args.struct_type === 'Orbital Shield Generator') && /CHARGE1 · HAVE 4 · EMPTIES/.test(txt(ftk())) && /THE CHAINNOT CHECKED/.test(txt(ftk())), txt(ftk()));
  await pressIn(f, ftk(), 'CANCEL', 200);
  f.__FIX__.mcp_build_preview = bp0;
}
// ── No markup from strings; no vendor names; no DOSSIER word on screen ──────────
{
  const fs = await import('node:fs');
  const src = ['frontend/console/objects.js', 'frontend/console/dossier.js'].map(f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8')).join('\n');
  check('no innerHTML / outerHTML / insertAdjacentHTML / document.write in the object pages', !/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(src));
  check('the word DOSSIER is on no page', ![...w.document.querySelectorAll('#workspace *')].some(n => n.children.length === 0 && /DOSSIER/.test(n.textContent)));
}

// ── R10G: EXPLORE's YOU ONLINE (PlanetExplore ReadinessCheck) and FIRE's line of reach (isReachable) ───────────────
{
  const recs = { '1-500': { Player: { id: '1-500', substationId: '4-9' }, gridAttributes: { capacity: '1000', load: '1500', structsLoad: '100' } }, '4-9': { gridAttributes: { connectionCapacity: '700' } },
    '1-501': { Player: { id: '1-501', substationId: '' }, gridAttributes: { capacity: '1000', load: '1500', structsLoad: '0' } } };
  const w = await start('#lab/history', { mcp_object_records: a => ({ records: (a.ids || []).map(id => (recs[id] ? { id, record: recs[id] } : { id, error: 'object not found', absent: true })) }) });
  await settle(w, 200);
  const O = w.ObjPages;
  const on = await O.onlineNow('1-500'), off = await O.onlineNow('1-501'), unread = await O.onlineNow('1-502');
  check('R10G onlineNow: load + structsLoad within capacity + the station share is online; past it, offline in the chain\'s words; unread is unread',
    on.online === true && off.online === false && off.words === 'player (1-501) is offline due to power' && unread.online === null, JSON.stringify([on, off, unread]));
  /* Breakwater-like reading: the owner 1-5 at home, the raider 1-7 first in line, 1-9 behind it. */
  const u = (id, owner, category, side, ambit = 'land') => ({ id, owner, category, side, ambit, built: true, destroyed: false, hidden: false });
  const snap = { owner: '1-5', raider_id: '1-7', structs: [u('5-1', '1-5', 'planet', 'defender'), u('5-2', '1-5', 'fleet', 'defender'), u('5-3', '1-7', 'fleet', 'attacker'), u('5-4', '1-9', 'fleet', 'attacker')] };
  const S_ = id => snap.structs.find(x => x.id === id);
  check('R10G inLine: the planet and its home fleet reach the first visiting fleet only', O.inLine(snap, S_('5-1'), S_('5-3')) && !O.inLine(snap, S_('5-1'), S_('5-4')) && O.inLine(snap, S_('5-2'), S_('5-3')) && !O.inLine(snap, S_('5-2'), S_('5-4')));
  check('R10G inLine: the first visitor reaches the whole planet; one further back no planet struct', O.inLine(snap, S_('5-3'), S_('5-1')) && O.inLine(snap, S_('5-3'), S_('5-2')) && !O.inLine(snap, S_('5-4'), S_('5-1')) && !O.inLine(snap, S_('5-4'), S_('5-2')));
}
// ── Round 4 (the canvas's fixes, ported): one page per object ────────────────
{
  const R4 = (() => { const base = { planet_id: '2-223' }; return base; })();
  const fixOf = w0 => w0.__FIX__;
  const r = await start();
  const F = fixOf(r), state0 = F.mcp_raid_state, rec0 = F.mcp_object_records, bp0 = F.mcp_build_preview;
  const dock = mut => a => { const v = state0(a); if (v && v.snapshot && v.snapshot.planet_id === '2-223') mut(v.snapshot); return v; };
  // #76: a rival raiding the planet a struct of yours stands on leads the page, under the heading, in the alarm tone.
  F.mcp_raid_state = dock(s => Object.assign(s, { raid_status: 'ongoing', raider_id: '1-88', raider_name: 'Kestrel', raiding_fleet: '9-88' }));
  await open(r, '#lab/history/@5-2', 400);
  const al = r.document.querySelector('#workspace [data-alert="raid"]');
  check('#76 STRUCT: KESTREL IS RAIDING DOCKSIDE leads the body as a destructive inline alert, WATCH beside it', !!al && /KESTREL IS RAIDING DOCKSIDE/.test(txt(al)) && !!al.querySelector('.sui-message-inline-alert.sui-mod-destructive') && /WATCH/.test(txt(al))
    && r.document.querySelector('#workspace .sx-dossier-body').firstElementChild.contains(al) && !/IS RAIDING/.test(txt(r.document.querySelector('#workspace .sx-dossier-acts'))), txt(page(r)).slice(0, 400));
  F.mcp_raid_state = state0;
  { const q = await start(); await open(q, '#lab/history/@5-2', 400);
    check('#76 …no raid, no alert', !q.document.querySelector('#workspace [data-alert="raid"]') && /ORE EXTRACTOR/.test(txt(page(q)))); }
  // #77: GUARD names the guard in its title and calls the pick PROTECTS.
  await open(r, '#lab/history/@5-1', 400);
  await press(r, act(r, 'GUARD'), 300);
  check('#77 GUARD: titled COMMAND SHIP 5-1 GUARDS; STANDS IN · NOW GUARDS · PROTECTS (the pick) · BLOCKS · COUNTERS · CHARGE; no row that reads as the target', /^COMMAND SHIP 5-1 GUARDSSTANDS INSPACENOW GUARDSNOTHINGPROTECTS/.test(txt(tk(r))) && /BLOCKS.*COUNTERS.*CHARGE1 · HAVE 5 · EMPTIES/.test(txt(tk(r))) && !/GUARD WHOM|PICKED/.test(txt(tk(r))), txt(tk(r)));
  await pressIn(r, tk(r), 'CANCEL', 200);
  // #80: CANCEL BUILD is the only cancel: STOPS on the row, KEEP BUILDING to put the ticket away.
  const seen = []; const t0 = r.Shell.ticket; r.Shell.ticket = o => { seen.push(o); return t0(o); };
  await open(r, '#lab/history/@5-212', 400);
  await press(r, act(r, 'CANCEL BUILD'), 300);
  check('#80 CANCEL THE BUILD: the row says what STOPS (the id held whole), the dismiss is KEEP BUILDING, the commit the only CANCEL BUILD', /^CANCEL THE BUILDSTOPSCRUISER 5-212FREESWATER SLOT 2THE PROOFSTOPS · ITS WORK IS LOST/.test(txt(tk(r))) && seen.at(-1).cancel === 'KEEP BUILDING' && seen.at(-1).verb === 'CANCEL BUILD'
    && !!tk(r).querySelector('.ds-id') && tk(r).querySelector('.ds-id').textContent === '5-212', txt(tk(r)));
  await press(r, [...tk(r).querySelectorAll('a')].find(a => /^(CANCEL|KEEP BUILDING)$/.test(a.textContent.trim())), 200);
  r.Shell.ticket = t0;
  // #81: your replicant's raid is drawn in the accent, not the alarm tone.
  await open(r, '#lab/history/@9-2917', 400);
  { const k = r.document.querySelector('#workspace .sx-dossier-loud');
    check('#81 FLEET · RAIDING of yours: the kind line in the accent (teal = you), never the alarm tone; the raid STATE likewise', !!k && /FLEET · RAIDING/.test(k.textContent) && k.dataset.tone === 'solid' && !k.classList.contains('sui-text-destructive') && !r.document.querySelector('#workspace [data-sec="RAID"] .sui-text-destructive'), k && k.outerHTML); }
  // #69: the raid's commit carries the plan in the opener's primary.
  await open(r, '#lab/history/@2-8840/move', 400);
  { const go = [...tk(r).querySelectorAll('a, button')].find(x => x.textContent.trim().startsWith('RAID'));
    check('#69 RAID commit: RAID · 124 ORE · NO CHARGE in the primary (a raid destroys nothing of ours)', !!go && go.textContent.trim() === 'RAID · 124 ORE · NO CHARGE' && go.classList.contains('sui-mod-primary') && !go.classList.contains('sui-mod-destructive'), go && go.className); }
  await pressIn(r, tk(r), 'CANCEL', 200);
  // #71: a build the chain refuses because the Command Ship is offline offers the fix, live, in BUILD's place.
  F.mcp_raid_state = dock(s => { s.structs.find(x => x.id === '5-1').online = false; });
  F.mcp_build_preview = a => Object.assign(bp0(a), { ok: false, command_online: false, refusals: [{ code: 'command_offline', words: 'command ship (5-1) is offline' }] });
  await open(r, '#lab/history/@2-223/structs', 400);
  await pressIn(r, $(r, '#workspace [data-empty="space-2"]'), 'BUILD', 400);
  { const go = [...tk(r).querySelectorAll('a, button')].find(x => /^POWER ON/.test(x.textContent.trim()));
    check('#71 BUILD refused for an offline Command Ship: the live primary commit is POWER ON 5-1 · 2 CHARGE (no dead BUILD); the Command Ship row is a warning', !!go && go.textContent.trim() === 'POWER ON 5-1 · 2 CHARGE' && go.classList.contains('sui-mod-primary') && !go.hasAttribute('aria-disabled')
      && /COMMAND SHIP5-1 · OFFLINE · NO BUILD STARTS/.test(txt(tk(r))) && !!tk(r).querySelector('.sx-ticket-value.sui-text-warning, .sx-ticket-value .sui-text-warning') && ![...tk(r).querySelectorAll('a, button')].some(x => x.textContent.trim() === 'BUILD'), txt(tk(r)));
    await press(r, go, 300);
    check('#71 …it signs the power-on of that Command Ship', JSON.stringify(last(r, 'mcp_struct_act').args) === JSON.stringify({ player: '1-194', action: 'activate', args: { player: '1-194', struct_id: '5-1' }, exactPlayer: true }), JSON.stringify(last(r, 'mcp_struct_act').args)); }
  await pressIn(r, tk(r), 'DONE', 300);
  F.mcp_raid_state = state0; F.mcp_build_preview = bp0;
  // #73 / #74: EXPLORE AWAY from a drained planet. Others' fleets sent away by id, held whole; your own comes along.
  F.mcp_raid_state = dock(s => { s.fleets = ['9-194', '9-2917', '9-104471']; });
  const recs = over => a => ({ source: 'Configured chain LCD', records: (a.ids || []).map(id => id === '2-223' ? { id, record: { Planet: { id, owner: '1-194', status: 'complete' }, gridAttributes: { ore: '0' } }, height: 2612440 }
    : id === '1-194' ? { id, record: { Player: { id, substationId: '4-12' }, gridAttributes: { capacity: '1000000', load: '600000', structsLoad: String(over ? 900000 : 100000) } }, height: 2612440 }
    : id === '4-12' ? { id, record: { Substation: { id }, gridAttributes: { connectionCapacity: '0' } }, height: 2612440 } : rec0({ ids: [id] }).records[0]) });
  F.mcp_object_records = recs(false);
  await open(r, '#lab/history/@2-223', 500);
  await press(r, act(r, 'EXPLORE AWAY'), 500);
  check('#73 EXPLORE AWAY: SENT AWAY names the others\' fleets by id, each id in a span that never wraps; your own fleet is not among them', /SENT AWAY2 FLEETS · 9-2917 · 9-104471/.test(txt(tk(r))) && [...tk(r).querySelectorAll('.ds-id')].map(x => x.textContent).join() === '9-2917,9-104471' && /YOU ONLINEYES/.test(txt(tk(r))), txt(tk(r)));
  await press(r, [...tk(r).querySelectorAll('a, button')].find(x => /^(CLOSE|CANCEL)$/.test(x.textContent.trim())), 200);
  F.mcp_object_records = recs(true);
  await open(r, '#lab/history/@2-223', 500);
  await press(r, act(r, 'EXPLORE AWAY'), 600);
  { const go = [...tk(r).querySelectorAll('a, button')].find(x => /^POWER OFF/.test(x.textContent.trim()));
    check('#74 EXPLORE AWAY while offline: the fix is the live primary commit with its computed plan (the smallest struct whose draw covers the 500 W over: POWER OFF ORE EXTRACTOR · 500W); YOU ONLINE NO in warning, never red', !!go && go.textContent.trim() === 'POWER OFF ORE EXTRACTOR · 500W' && go.classList.contains('sui-mod-primary')
      && /YOU ONLINENO · OFFLINE DUE TO POWER/.test(txt(tk(r))) && /OVER BY500W/.test(txt(tk(r))) && /POWER OFFORE EXTRACTOR 5-2/.test(txt(tk(r))) && /THENEXPLORE/.test(txt(tk(r))) && !tk(r).querySelector('.sx-ticket-value.sui-text-destructive, .sx-ticket-value .sui-text-destructive'), txt(tk(r)) + ' | ' + (go && go.textContent));
    await press(r, go, 300);
    check('#74 …it signs the power-off of that one struct', JSON.stringify(last(r, 'mcp_chain_act_sign').args.args) === JSON.stringify({ struct_ids: ['5-2'] }) && last(r, 'mcp_chain_act_sign').args.act === 'struct_power_off', JSON.stringify(last(r, 'mcp_chain_act_sign').args)); }
  F.mcp_object_records = rec0; F.mcp_raid_state = state0;
}
done();
