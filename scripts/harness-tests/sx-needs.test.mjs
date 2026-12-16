// Needs you: the panel under the triangle.
import { boot, calls, settle, check, done } from './_sx.mjs';

const extra = ['frontend/console/dossier.js', 'frontend/console/needs.js'];
const start = (fix, fixtures = ['shared']) => boot({ hash: '#sim', rooms: ['sim'], fixtures, extra, fix });
const floats = w => [...w.document.querySelectorAll('.sx-float')];
const txt = n => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');
// An act by its words, or a need by the verb its row carries (the whole row is the link).
const press = async (w, root, label) => { const a = [...root.querySelectorAll('a')].find(x => x.textContent.trim() === label) || [...root.querySelectorAll('a.sx-row')].find(x => x.dataset.verb === label); if (!a) throw Error('no action ' + label + ' in: ' + txt(root)); a.click(); await settle(w, 60); };
const openIt = async w => { w.document.getElementById('sx-alerts').click(); await settle(w, 100); return floats(w)[0]; };

let w = await start();
check('the triangle counts the real rows', w.document.getElementById('sx-alerts').textContent.trim() === '3');
let p = await openIt(w), t = txt(p);
check('each need: a title, one line of detail, one act', /NEEDS YOU · 3/.test(t) && /RAID ON US · OYMOP MAJORKESTREL AT OYMOP MAJOR · SHIELD 40URGENTMAP2 MIN/.test(t) && /SUBSTATION · 4-7MIRA \+ 2 REPLICANTS HAVE NO POWER · STATION 4-7 · SHARE 1\.5KWFEED/.test(t) && /MIRA · 1-55ASKS TO JOIN ORBITAL HYDROREVIEW/.test(t), t);
{
  const rows = [...p.querySelectorAll('a.sx-row')], raid = rows[0], dark = rows[1];
  check('the row itself is the link: one control, named in full', rows.length === 4 && raid.getAttribute('role') === 'button' && !raid.querySelector('a') && /^Urgent, Raid on us · Oymop Major, Kestrel at Oymop Major · shield 40, Oymop Major · 2-223, waiting 2 MIN, MAP$/.test(raid.getAttribute('aria-label')) && raid.title === 'Oymop Major · 2-223', raid.getAttribute('aria-label'));
  check('severity is marked: urgent rows are set off from the rest', raid.classList.contains('sx-bad') && /URGENT/.test(raid.textContent) && dark.classList.contains('sx-warn') && !/URGENT/.test(dark.textContent));
  check('a row with no start time shows no age', !/MIN|\d S\b/.test(dark.textContent), dark.textContent);
  const one = { key: 'dark:4-1', kind: 'dark', room: 'industry', subject: { kind: 'substation', id: '4-1' }, title: 'Substation · 4-1', reason: 'share 7.38KW · 1-4384 dark', plan: { label: 'Feed 4-1', act: 'feed', args: { substation_id: '4-1' }, key: 'open' } };
  const w1 = await start({ mcp_needs_you: { count: 1, rows: [one], status: [] } }), p1 = await openIt(w1);
  check('a dark station says who has no power, and where', /1-4384 HAS NO POWER · STATION 4-1 · SHARE 7\.38KW/.test(txt(p1)), txt(p1));
  const d = floats(w1)[0];
  check('the panel is a named dialog and takes the focus', d.getAttribute('role') === 'dialog' && d.getAttribute('aria-label') === 'Needs you' && d.contains(w1.document.activeElement), String(w1.document.activeElement && w1.document.activeElement.tagName));
  check('…and it is announced', w1.document.getElementById('sx-live').getAttribute('aria-live') === 'polite' && /\S/.test(w1.document.getElementById('sx-live').textContent), w1.document.getElementById('sx-live').textContent);
  const hold = [...p.querySelectorAll('a')].find(a => a.textContent.trim() === 'HOLD ALL · STOPS 3'), all = [...p.querySelectorAll('a')].find(a => a.textContent.trim() === 'ALL EVENTS');
  check('HOLD ALL ORDERS stands apart from ALL EVENTS', !!hold && !!all && hold.parentElement !== all.parentElement && hold.parentElement.classList.contains('sx-set-apart') && hold.classList.contains('sui-screen-btn') && !/ACTING/.test(hold.parentElement.textContent), hold && hold.parentElement.textContent);
}
{
  /* People rows + M-22: a need that names a person ends with that person's doors, and hides the name on request. */
  const rows = [...p.querySelectorAll('a.sx-row')], join = rows.find(r => /MIRA/.test(r.textContent)), doors = join.parentElement.querySelector('.sx-doors');
  check('people rows: a need naming a player ends with their message door, outside the row link', !!doors && !join.contains(doors) && doors.querySelector('a.door').getAttribute('aria-label') === 'Message Mira' && !doors.querySelector('.sx-planet-door'), doors && doors.textContent);
  const wh = await start(); wh.Shell.hideNames = () => true;
  const ph = await openIt(wh), th = txt(ph);
  check('M-22: with names hidden the need shows the id, not the name', /1-55ASKS TO JOIN ORBITAL HYDROREVIEW/.test(th) && !/MIRA · 1-55/.test(th) && ph.querySelector('.sx-doors a.door').getAttribute('aria-label') === 'Message 1-55', th);
}
check('a status line is listed under the needs, not counted', /POWER92% USED · 1\.5KW FREEPOWER/.test(t), t);
check('running: orders, proofs, raids', /ORDERS2 RUNNING · 1 HELD · 1 OFF · 1 BLOCKED/.test(t) && /PROOFS6 RUNNING · 545 WAITING/.test(t) && /RAIDS1 OUT · 1 ON US/.test(t), t);
check('just now: the three newest lines, as sentences', /· Guild rally answered for Ashfall · 14 in/.test(p.textContent) && /· Raid raid proof at 64%/.test(p.textContent) && /· You raised the Harvest limit/.test(p.textContent) && !/mined 2-223/.test(p.textContent), p.textContent);
check('it re-reads the needs on open', calls(w, 'mcp_needs_you').length >= 2);
check('the feed is asked for the latest lines overall', calls(w, 'mcp_feed_lines').at(-1).args.limit === 12 && !calls(w, 'mcp_feed_lines').at(-1).args.subject);

await press(w, p, 'MAP');
check('a raid on us opens its planet on the map', calls(w, 'mcp_raid_view_open').at(-1)?.args.planetId === '2-223');
await press(w, p, 'FEED');
check('a dark substation goes to its place on the grid', w.location.hash === '#energy/stations/4-7' && !floats(w).length);
p = await openIt(w);
await press(w, p, 'REVIEW');
check('a join request goes to the members of the guild that was asked', w.location.hash === '#guild/members/0-1');
p = await openIt(w);
await press(w, p, 'POWER');
check('the power line goes to power', w.location.hash === '#energy/power');
p = await openIt(w);
await press(w, p, 'ALL EVENTS');
check('ALL EVENTS goes to history', w.location.hash === '#lab/history');

// hold all orders
p = await openIt(w);
await press(w, p, 'HOLD ALL · STOPS 3');
let ticket = floats(w).at(-1);
check('holding everything is a ticket that names the orders', /HOLD ALL ORDERS/.test(txt(ticket)) && /STOPS3 ORDERS/.test(txt(ticket)) && /HARVESTHOLDS/.test(txt(ticket)) && /BUILDHOLDS/.test(txt(ticket)) && /RAIDHOLDS/.test(txt(ticket)) && !/(SWEEP|PATROL)HOLDS/.test(txt(ticket)) && /KEEPS ITS STATE2 ORDERS · SWEEP · PATROL/.test(txt(ticket)) && /STILL RUNSACTS YOU PRESS · AGENT ACTS/.test(txt(ticket)) && calls(w, 'mcp_orders_hold').length === 0, txt(ticket));
await press(w, ticket, 'HOLD ALL'); await settle(w, 120);
check('each running order is held in turn', calls(w, 'mcp_orders_hold').map(c => c.args.scope.ids.join()).join(' ') === 'harvest build raid', JSON.stringify(calls(w, 'mcp_orders_hold')));
check('the ticket says what landed', /3 ORDERS HELD/.test(txt(floats(w).at(-1))), txt(floats(w).at(-1)));
await press(w, floats(w).at(-1), 'DONE'); await settle(w, 80);
t = txt(floats(w)[0]);
check('running is read again after the hold; nothing is left to hold', /ORDERS0 RUNNING · 4 HELD · 1 OFF/.test(t) && !/HOLD ALL ·/.test(t), t);

// a refusal part way
w = await start({ mcp_orders_hold: a => { if (a.scope.ids[0] === 'build') throw new Error('signer paused'); return { held: a.scope.ids, newly: a.scope.ids }; } });
p = await openIt(w);
await press(w, p, 'HOLD ALL · STOPS 3');
await press(w, floats(w).at(-1), 'HOLD ALL'); await settle(w, 120);
check('a refusal is shown with what was already held', /1 HELD, THEN: SIGNER PAUSED/.test(txt(floats(w).at(-1))), txt(floats(w).at(-1)));

// each running read is optional
w = await start({ mcp_orders_status: () => { throw new Error('down'); }, mcp_raids: () => { throw new Error('raid activity unavailable'); }, mcp_feed_lines: () => { throw new Error('down'); } });
p = await openIt(w); t = txt(p);
check('a failed read hides its own line only', /PROOFS6 RUNNING · 545 WAITING/.test(t) && !/ORDERS/.test(t) && !/RAIDS/.test(t) && !/JUST NOW/.test(t) && !/HOLD ALL ·/.test(t) && /NEEDS YOU · 3/.test(t), t);

// nothing, and a failure
w = await start({ mcp_needs_you: { count: 0, rows: [], status: [], scope: 'armada', in_scope: [], scopes: {} } });
p = await openIt(w);
check('nothing needs you', /NEEDS YOU · 0/.test(txt(p)) && /NOTHING NEEDS YOU/.test(txt(p)), txt(p));
let fail = true;
w = await start({ mcp_needs_you: () => { if (fail) throw new Error('Needs unavailable'); return { count: 0, rows: [], status: [] }; } });
p = await openIt(w);
check('a failed read is shown with a retry', /NEEDS UNAVAILABLE/.test(txt(p)) && /TRY AGAIN/.test(txt(p)), txt(p));
fail = false;
await press(w, p, 'TRY AGAIN');
check('and the retry reads again', /NOTHING NEEDS YOU/.test(txt(floats(w)[0])));

// the rows change while the panel is open
let rows = 1;
const one = { key: 'raid:2-400', kind: 'raid_advise', room: 'military', subject: { kind: 'raid', id: '2-400' }, title: 'Raid · 2-400', reason: 'Orrin · 120 ore', plan: { label: 'Raid 2-400', act: 'raid', args: { planet_id: '2-400' }, key: 'open' } };
const rally = { key: 'rally:$e', kind: 'rally', room: 'military', subject: { kind: 'planet', id: '2-8812' }, title: "Rally · Mira's 2-8812", reason: 'Orrin raiding · from Vesk', plan: { label: 'Answer', act: 'rally_answer', args: { planet: '2-8812' }, key: 'open' } };
w = await start({ mcp_needs_you: () => ({ count: rows, rows: rows === 1 ? [one] : [one, rally], status: [] }) });
p = await openIt(w);
check('an advised raid leads to raids', /RAID · 2-400ORRIN · 120 ORERAID/.test(txt(p)), txt(p));
rows = 2; w.__EMIT__('needs-you-changed', { count: 2 }); await settle(w, 80);
t = txt(floats(w)[0]);
check('the panel follows the backend while open', /NEEDS YOU · 2/.test(t) && /RALLY · MIRA'S 2-8812/.test(t) && /ANSWER/.test(t), t);

// the older sample shape (items + route) still draws and routes
w = await start({ mcp_needs_you: { count: 1, items: [{ room: 'armada', title: 'Raid has no Command Ship', detail: '16 raiders', route: 'armada/orders/raid' }] } }, []);
p = await openIt(w);
check('a row that names its own route goes there', /RAID HAS NO COMMAND SHIP16 RAIDERSFIX/.test(txt(p)), txt(p));
await press(w, p, 'FIX');
check('route followed', w.location.hash === '#armada/orders/raid');
// an agent's or a policy's question: the whole message and every choice, answered from the row
{
  const ask = { key: 'agent:d-1', kind: 'agent', room: 'system', subject: { kind: 'agent', id: 'd-1' }, title: 'Spend 40 Alpha?', reason: 'Rent 500 W from Sable',
    plan: { label: 'Answer', act: 'answer', args: { directive_id: 'd-1', title: 'Spend 40 Alpha?', message: 'Rent 500 W from Sable\nfor 1,000 blocks.', choices: [{ label: 'Approve', value: 'yes' }, { label: 'Not now', value: 'no' }] } } };
  let left = [ask];
  const answered = [];
  w = await start({ mcp_needs_you: () => ({ count: left.length, rows: left, status: [] }), mcp_ui_response: a => { answered.push(a.response); left = []; return null; } });
  p = await openIt(w);
  check('a question is a row with ANSWER', /SPEND 40 ALPHA\?RENT 500 W FROM SABLEANSWER/.test(txt(p)), txt(p));
  await press(w, p, 'ANSWER');
  let f = floats(w).pop();
  check('ANSWER shows the whole message and every choice', /Rent 500 W from Sable\nfor 1,000 blocks\./.test(f.textContent) && /APPROVE/.test(txt(f)) && /NOT NOW/.test(txt(f)) && /DISMISS/.test(txt(f)), txt(f));
  check('nothing is answered until a choice is pressed', answered.length === 0);
  await press(w, f, 'NOT NOW');
  check('a choice sends its value and closes', JSON.stringify(answered) === '[{"directive_id":"d-1","value":"no","cancelled":false}]' && !floats(w).some(x => /NOT NOW/.test(txt(x))), JSON.stringify(answered));

  left = [ask]; answered.length = 0;
  w = await start({ mcp_needs_you: () => ({ count: left.length, rows: left, status: [] }), mcp_ui_response: a => { answered.push(a.response); return null; } });
  p = await openIt(w); await press(w, p, 'ANSWER');
  await press(w, floats(w).pop(), 'DISMISS');
  check('DISMISS answers as cancelled', JSON.stringify(answered) === '[{"directive_id":"d-1","value":null,"cancelled":true}]', JSON.stringify(answered));

  w = await start({ mcp_needs_you: () => ({ count: 1, rows: [ask], status: [] }), mcp_ui_response: () => { throw new Error('That question has timed out'); } });
  p = await openIt(w); await press(w, p, 'ANSWER');
  f = floats(w).pop(); await press(w, f, 'APPROVE');
  check('a refused answer stays, in the app\'s words', /THAT QUESTION HAS TIMED OUT/.test(txt(floats(w).pop())));

  // The question arriving opens the panel by itself, once.
  w = await start({ mcp_needs_you: () => ({ count: 1, rows: [ask], status: [] }) });
  check('(nothing is open before the question arrives)', floats(w).length === 0);
  w.__EMIT__('mcp_ui_directive', { directive_id: 'd-1', mode: 'prompt', component: { kind: 'dialogue', title: 'Spend 40 Alpha?' } }); await settle(w, 120);
  check('a question arriving opens what needs you', floats(w).length === 1 && /SPEND 40 ALPHA\?/.test(txt(floats(w)[0])), String(floats(w).length));
  w.__EMIT__('mcp_ui_directive', { directive_id: 'd-1', mode: 'prompt', component: {} }); await settle(w, 120);
  check('the same question repeated does not close or stack it', floats(w).length === 1);
  w.__EMIT__('mcp_ui_directive', { directive_id: 'd-2', mode: 'notify', component: { kind: 'toast', title: 'done' } }); await settle(w, 120);
  check('a notice is a feed line, not a panel', floats(w).length === 1);
}

// ── Review round 2 (2026-12-12): W1 / X-05, W2, M2, T4 ──
{
  /* The real answer: the snapshot knows no name for a player outside the roster, so the row carries the id alone
     (plan.args.dark), its first sighting, and the station's share. The name comes from the cards the dossier uses. */
  const NOW = Date.now();
  const bolo = { key: 'dark:4-1', kind: 'dark', room: 'industry', subject: { kind: 'substation', id: '4-1', label: 'Substation · 4-1' }, title: 'Substation · 4-1', reason: '1-4384 has no power · station 4-1 · share 7.38KW', since_ms: NOW - 9 * 60000,
    plan: { label: 'Feed 4-1', act: 'feed', args: { substation_id: '4-1', need_share_mw: 7900000, add_mw: 2640040000, share_mw: 7380000, dark: [{ id: '1-4384', ours: false }] }, key: 'open' } };
  const cardOf = a => ({ refs: (a.ids || []).filter(id => id === '1-4384').map(id => ({ id, kind: 'player', title: 'BOLO', subtitle: '[OH] PID #1-4384' })) });
  const economy = { key: 'economy:harvest', room: 'industry', subject: { kind: 'player', id: '1-194' }, title: 'Harvest off', words: '66,152 ore unrefined · 2,472 players · Replicate off', door: { label: 'Harvest', kind: 'section', id: 'armada/orders/harvest' } };
  let w2 = await start({ mcp_needs_you: { count: 1, rows: [bolo], status: [economy] }, matrix_refs: cardOf });
  let p2 = await openIt(w2); await settle(w2, 80);
  let t2 = txt(p2), row = p2.querySelector('a.sx-row');
  check('W1: a player with no power is named (the id on the row\'s title and spoken name, not in its words)', /BOLONO POWER/.test(t2) && !/PLAYER 1-4384|BOLO 1-4384/.test(t2) && /1-4384/.test(row.title) && /1-4384/.test(row.getAttribute('aria-label')) && !/SUBSTATION · 4-1/.test(t2), t2);
  check('W1: what is wrong is state, and SHARE says whose: the station\'s, with what is needed', /NO POWER · NEEDS 7\.9KW · SHARE 7\.4KW FROM STATION 4-1/.test(t2), t2);
  check('W1: the row shows how long it has waited', /9 MIN/.test(row.textContent) && /waiting 9 MIN/.test(row.getAttribute('aria-label')), row.getAttribute('aria-label'));
  check('W1: the row ends with that player\'s doors', p2.querySelector('.sx-doors a.door').getAttribute('aria-label') === 'Message BOLO');
  check('W1: someone else\'s player with no power leads to the fix: ADD POWER', row.dataset.verb === 'ADD POWER');
  await press(w2, p2, 'ADD POWER');
  check('W1: the row lands on the fix: the station\'s allocate form, the watts needed and the player carried on the address', w2.location.hash === '#energy/allocations/new/4-1?need=7900&for=1-4384', w2.location.hash);
  check('D12: a status line is not a need: tagged STATUS · 1 and drawn quiet, so the count (1) is what the needs are', /NEEDS YOU · 1/.test(t2) && /STATUS · 1/.test(t2) && p2.querySelectorAll('a.sx-row.sx-warn, a.sx-row.sx-bad').length === 1 && p2.querySelector('a.sx-row[data-status]').classList.contains('sx-quiet'), t2);
  const N = w2.ConsoleMenu.needRoute;
  const withDark = dark => ({ kind: 'dark', room: 'industry', plan: { act: 'feed', args: { substation_id: '4-1', dark } } });
  check('W1: your own replicant opens on the roster; several players on the station\'s members; a sized Feed on the station', N(withDark([{ id: '1-271', ours: true }])) === 'armada/roster/1-271'
    && N(withDark([{ id: '1-4384', ours: false }, { id: '1-9', ours: false }])) === 'guild/members/station/4-1' && N(withDark([{ id: '1-271', ours: true }, { id: '1-272', ours: true }])) === 'energy/stations/4-1'
    && N({ kind: 'dark', plan: { args: { substation_id: '4-1', dark: [{ id: '1-271', ours: true }], sources: [{ from: '1-194', kw: 2 }] } } }) === 'energy/stations/4-1' && N({ kind: 'dark', plan: { args: { substation_id: '4-7' } } }) === 'energy/stations/4-7');
  w2 = await start({ mcp_needs_you: { count: 1, rows: [bolo], status: [economy] }, matrix_refs: () => { throw new Error('down'); } });
  p2 = await openIt(w2); await settle(w2, 80);
  check('W1: with no name to be had the id is said to be a player', /PLAYER 1-4384NO POWER/.test(txt(p2)), txt(p2));
  check('M2: ore held while Harvest is off is raised under the needs, with its stake', /HARVEST OFF66,152 ORE UNREFINED · 2,472 PLAYERS · REPLICATE OFFHARVEST/.test(txt(p2)), txt(p2));
  await press(w2, p2, 'HARVEST');
  check('M2: …and leads to the Harvest order', w2.location.hash === '#armada/orders/harvest', w2.location.hash);
  /* W2: the word for an Order's state is Armada's when Armada has exported one. */
  const w3 = await start();
  w3.Shell.orderState = o => [o.state === 'holding' ? 'PARKED' : o.state === 'blocked' ? 'BLOCKED' : 'RUNNING', 'default'];
  const p3 = await openIt(w3); await settle(w3, 60);
  check('W2: the panel uses the state word Armada exports (Shell.orderState) when there is one', /ORDERS2 RUNNING · 1 BLOCKED · 2 PARKED/.test(txt(p3)), txt(p3));
  check('T4: no figure stands without what it counts', !/ORDERS\d+ · /.test(txt(p3)) && !/PROOFS\d+ · /.test(txt(p3)));
}

// ── Round 3 (2026-12-14) ───────────────────────────────────────────────────────────────────────────────
{
  const NOW3 = Date.now();
  const feed = { lines: [{ t_ms: NOW3 - 20 * 60000, actor: 'ORDER', order: 'Defend', words: '1-1985: set 5-50753 → 5-50834 (additional counter mass)' }, { t_ms: NOW3 - 21 * 60000, actor: 'ORDER', order: 'Raid', words: '1-2155 recalled from 2-111085' }],
    names: { '1-1985': { name: 'Cheryl-Ashworth' }, '1-2155': { name: 'Graham-Edwards' }, '5-50753': { type: 'Tank' }, '5-50834': { type: 'Tank' }, '2-111085': { owner: '1-303', owner_name: 'Trendy' } } };
  const w5 = await start({ mcp_feed_lines: feed });
  const p5 = await openIt(w5); await settle(w5, 80);
  const rec = [...p5.querySelectorAll('[data-recent]')].map(n => n.textContent);
  check('R3 D12: events twenty minutes old are the LATEST with their age, never JUST NOW', /LATEST · 20 MIN AGO/.test(txt(p5)) && !/JUST NOW/.test(txt(p5)), txt(p5));
  check('R3 T1: the lines say who and what by name, in the label face (History\'s wording)', rec.length === 2 && /Defend CHERYL-ASHWORTH: set TANK 5-50753 → TANK 5-50834/.test(rec[0]) && /GRAHAM-EDWARDS recalled from TRENDY'S PLANET/.test(rec[1]) && p5.querySelector('[data-recent]').classList.contains('sui-text-label'), rec.join(' ‖ '));
  const w6 = await start({ mcp_feed_lines: { lines: [{ t_ms: NOW3 - 20000, actor: 'YOU', words: 'switched Order Harvest off' }], names: {} } });
  const p6 = await openIt(w6); await settle(w6, 80);
  check('R3 D12: a line from the last two minutes is JUST NOW', /JUST NOW/.test(txt(p6)) && !/LATEST/.test(txt(p6)));
  // the menu's "Hold all Orders": the panel opens with the keys on the act
  const w7 = await start({});
  w7.Shell.needs({ focus: 'hold' }); await settle(w7, 160);
  const at = w7.document.activeElement;
  check('R3 W10: asked for by name, the panel opens with the keys on HOLD ALL', !!at && /^HOLD ALL · STOPS \d+$/.test(at.textContent), at && at.textContent);
}

done();
