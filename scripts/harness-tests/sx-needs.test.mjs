// Needs you: the panel under the triangle.
import { boot, calls, settle, check, done } from './_sx.mjs';

const extra = ['frontend/console/comms.js', 'frontend/console/composer.js', 'frontend/console/comms-acts.js', 'frontend/console/dossier.js', 'frontend/console/needs.js'];
const start = (fix, fixtures = ['shared']) => boot({ hash: '#sim', rooms: ['sim'], fixtures, extra, fix });
const floats = w => [...w.document.querySelectorAll('.sx-float')];
const txt = n => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');
// An act by its words, or a need by the verb its row carries (the whole row is the link).
const press = async (w, root, label) => { const a = [...root.querySelectorAll('a')].find(x => x.textContent.trim() === label) || [...root.querySelectorAll('a[data-verb]')].find(x => x.dataset.verb === label); if (!a) throw Error('no action ' + label + ' in: ' + txt(root)); a.click(); await settle(w, 60); };
const openIt = async w => { w.document.getElementById('sx-alerts').click(); await settle(w, 100); return floats(w)[0]; };

let w = await start();
check('the triangle counts the real rows', w.document.getElementById('sx-alerts').textContent.trim() === '3');
let p = await openIt(w), t = txt(p);
check('each need: a title, one line of detail, one act; the raid on us first, whatever order they came in', /NEEDS YOU3RAID ON US · OYMOP MAJORKestrel at Oymop Major · shield 402 minMAPSUBSTATION · 4-7Mira \+ 2 replicants have no power · station 4-7 · share 1\.5KWFEEDMIRA · 1-55asks to join Orbital HydroTURN DOWNLET IN/.test(t), t);
{
  const rows = [...p.querySelectorAll('.nd-row:not([data-status])')], raid = rows[0], dark = rows[1], go = raid && raid.querySelector('a.sui-screen-btn');
  check('a row is not a link: its button is, named in full; the same row Command ▸ Now draws', rows.length === 3 && rows.every(r => r.tagName === 'DIV' && r.classList.contains('fr-need') && !!r.querySelector('a.fr-btn[data-verb]')), rows.length);
  /* #86: the urgent act is a real button inside its row (the panel's one primary), the row a box, never a link around it; URGENT and the age under it. */
  check('#86 the urgent need\'s act is the panel\'s one primary button, named in full', !!go && raid.querySelectorAll('a').length === 1 && go.classList.contains('sui-mod-primary') && p.querySelectorAll('.nd-row .sui-mod-primary').length === 1 && go.textContent === 'MAP' && /^Urgent, Raid on us · Oymop Major, Kestrel at Oymop Major · shield 40, Oymop Major · 2-223, waiting 2 min, MAP$/.test(go.getAttribute('aria-label')), go && go.getAttribute('aria-label'));
  check('severity is marked: an urgent need is red, the rest amber', raid.dataset.urgent === '1' && !!raid.querySelector('.sui-text-destructive') && !dark.dataset.urgent && !!dark.querySelector('.sui-text-warning'));
  check('a row with no start time shows no age', !/MIN|\d S\b/.test(dark.textContent), dark.textContent);
  const one = { key: 'dark:4-1', kind: 'dark', room: 'industry', subject: { kind: 'substation', id: '4-1' }, title: 'Substation · 4-1', reason: 'share 7.38KW · 1-4384 dark', plan: { label: 'Feed 4-1', act: 'feed', args: { substation_id: '4-1' }, key: 'open' } };
  const w1 = await start({ mcp_needs_you: { count: 1, rows: [one], status: [] } }), p1 = await openIt(w1);
  check('a dark station says who has no power, and where', /1-4384 has no power · station 4-1 · share 7\.38KW/.test(txt(p1)), txt(p1));
  const d = floats(w1)[0];
  check('the panel is a named dialog and takes the focus', d.getAttribute('role') === 'dialog' && d.getAttribute('aria-label') === 'Needs you' && d.contains(w1.document.activeElement), String(w1.document.activeElement && w1.document.activeElement.tagName));
  check('…and it is announced', w1.document.getElementById('sx-live').getAttribute('aria-live') === 'polite' && /\S/.test(w1.document.getElementById('sx-live').textContent), w1.document.getElementById('sx-live').textContent);
  const hold = [...p.querySelectorAll('a')].find(a => a.textContent.trim() === 'HOLD ALL · STOPS 3'), all = [...p.querySelectorAll('a')].find(a => a.textContent.trim() === 'ALL EVENTS');
  check('HOLD ALL ORDERS stands apart from ALL EVENTS', !!hold && !!all && hold.parentElement !== all.parentElement && hold.parentElement.classList.contains('sx-set-apart') && hold.classList.contains('sui-screen-btn') && !/ACTING/.test(hold.parentElement.textContent), hold && hold.parentElement.textContent);
}
{
  /* People rows + M-22: a need that names a person ends with that person's doors, and hides the name on request. */
  const rows = [...p.querySelectorAll('.nd-row')], join = rows.find(r => /MIRA/.test(r.textContent)), doors = join.querySelector('.sx-doors');
  check('people rows: a need naming a player ends with their message door, beside its buttons', !!doors && doors.querySelector('a.door').getAttribute('aria-label') === 'Message Mira' && !doors.querySelector('.sx-planet-door'), doors && doors.textContent);
  const wh = await start(); wh.Shell.hideNames = () => true;
  const ph = await openIt(wh), th = txt(ph);
  check('M-22: with names hidden the need shows the id, not the name', /1-55asks to join Orbital HydroTURN DOWNLET IN/.test(th) && !/MIRA · 1-55/.test(th) && ph.querySelector('.sx-doors a.door').getAttribute('aria-label') === 'Message 1-55', th);
}
check('a status line is listed under the needs, not counted', /POWER92% used · 1\.5KW freePOWER/.test(t), t);
check('running: orders, proofs, raids', /ORDERS2 RUNNING · 1 HELD · 1 OFF · 1 BLOCKED/.test(t) && /PROOFS6 RUNNING · 545 WAITING/.test(t) && /RAIDS1 OUT · 1 ON US/.test(t), t);
check('just now: the three newest lines, as sentences', /· Guild rally answered for Ashfall · 14 in/.test(p.textContent) && /· Raid raid proof at 64%/.test(p.textContent) && /· You raised the Harvest limit/.test(p.textContent) && !/mined 2-223/.test(p.textContent), p.textContent);
check('it re-reads the needs on open', calls(w, 'mcp_needs_you').length >= 2);
check('the feed is asked for the latest lines overall', calls(w, 'mcp_feed_lines').at(-1).args.limit === 12 && !calls(w, 'mcp_feed_lines').at(-1).args.subject);

await press(w, p, 'MAP');
check('a raid on us opens its planet on the map', calls(w, 'mcp_raid_view_open').at(-1)?.args.planetId === '2-223');
await press(w, p, 'FEED');
check('a dark substation goes to its place on the grid', w.location.hash === '#energy/stations/4-7' && !floats(w).length);
p = await openIt(w);
// E: a join request opens its LET IN ticket in place (the guild that was asked, the station it lands on).
w.__FIX__.terminal_guild_admin_preview = a => ({ ok: true, guild_id: a.guildId, action: a.action, target: a.args.player, signed_as: { player_id: '1-194' }, impact: { substation: '4-1', share_now_mw: 5000, share_after_mw: 4998 }, problems: [], warnings: [] });
await press(w, p, 'LET IN'); await settle(w, 120);
{
  const tk = floats(w).at(-1), pv = calls(w, 'terminal_guild_admin_preview').at(-1);
  check('E: LET IN opens its ticket over the panel, prefilled from the row', !!pv && pv.args.guildId === '0-1' && pv.args.action === 'approve' && pv.args.args.player === '1-55' && pv.args.args.substation === '4-1' && /LET MIRA IN/.test(txt(tk)) && /LANDS ON4-1/.test(txt(tk)) && /COSTSNOTHING/.test(txt(tk)) && w.location.hash !== '#guild/members/0-1', txt(tk));
  await press(w, tk, 'CANCEL'); await settle(w, 60);
}
p = floats(w)[0] || await openIt(w);
await press(w, p, 'TURN DOWN'); await settle(w, 120);
check('E: TURN DOWN beside it opens its ticket', calls(w, 'terminal_guild_admin_preview').at(-1).args.action === 'deny' && /TURN DOWN/.test(txt(floats(w).at(-1))), txt(floats(w).at(-1)));
await press(w, floats(w).at(-1), 'CANCEL'); await settle(w, 60);
for (const f of floats(w)) w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
await settle(w, 60);
p = floats(w)[0] || await openIt(w);
await press(w, p, 'POWER');
check('the power line goes to power', w.location.hash === '#energy/network');
p = await openIt(w);
await press(w, p, 'ALL EVENTS');
check('ALL EVENTS goes to history', w.location.hash === '#lab/history');

// hold all orders
p = await openIt(w);
await press(w, p, 'HOLD ALL · STOPS 3');
let ticket = floats(w).at(-1);
/* #89: HOLDS · 3 with the names in body text, two columns; no column of identical HOLDS; the verb carries the count. */
{ const names = ticket.querySelector('.sx-hold-names'), tags = [...ticket.querySelectorAll('.sui-section-tag')].map(x => x.textContent);
  check('#89 holding everything: HOLDS · 3, each Order by name in two columns, then what keeps its state and what still runs', ticket.getAttribute('aria-label') === 'Hold all Orders' && tags.join('|') === 'HOLDS · 3|KEEPS ITS STATE · 2|STILL RUNS' && !!names && names.style.gridTemplateColumns === 'repeat(2, minmax(0, 1fr))' && [...names.children].map(x => x.textContent).join('|') === 'HARVEST|BUILD|RAID' && ![...names.children].some(x => /sui-text-(warning|hint)/.test(x.className)) && !/HOLDS(HARVEST|BUILD|RAID)|(HARVEST|BUILD|RAID)HOLDS/.test(txt(ticket)) && !/(SWEEP|PATROL)\s*\|/.test([...names.children].map(x => x.textContent).join('|')) && /KEEPS ITS STATE · 2SWEEP · PATROL/.test(txt(ticket)) && /STILL RUNSACTS YOU PRESS · AGENT ACTS/.test(txt(ticket)) && calls(w, 'mcp_orders_hold').length === 0, txt(ticket)); }
await press(w, ticket, 'HOLD ALL · STOPS 3'); await settle(w, 120);
check('each running order is held in turn', calls(w, 'mcp_orders_hold').map(c => c.args.scope.ids.join()).join(' ') === 'harvest build raid', JSON.stringify(calls(w, 'mcp_orders_hold')));
check('the ticket says what landed', /3 ORDERS HELD/.test(txt(floats(w).at(-1))), txt(floats(w).at(-1)));
await press(w, floats(w).at(-1), 'DONE'); await settle(w, 80);
t = txt(floats(w)[0]);
check('running is read again after the hold; nothing is left to hold', /ORDERS0 RUNNING · 4 HELD · 1 OFF/.test(t) && !/HOLD ALL ·/.test(t), t);

// a refusal part way
w = await start({ mcp_orders_hold: a => { if (a.scope.ids[0] === 'build') throw new Error('signer paused'); return { held: a.scope.ids, newly: a.scope.ids }; } });
p = await openIt(w);
await press(w, p, 'HOLD ALL · STOPS 3');
await press(w, floats(w).at(-1), 'HOLD ALL · STOPS 3'); await settle(w, 120);
check('a refusal is shown with what was already held', /1 HELD, THEN: SIGNER PAUSED/.test(txt(floats(w).at(-1))), txt(floats(w).at(-1)));

// each running read is optional
w = await start({ mcp_orders_status: () => { throw new Error('down'); }, mcp_raids: () => { throw new Error('raid activity unavailable'); }, mcp_feed_lines: () => { throw new Error('down'); } });
p = await openIt(w); t = txt(p);
check('a failed read hides its own line only', /PROOFS6 RUNNING · 545 WAITING/.test(t) && !/ORDERS/.test(t) && !/RAIDS/.test(t) && !/JUST NOW/.test(t) && !/HOLD ALL ·/.test(t) && /NEEDS YOU3/.test(t), t);

// nothing, and a failure
w = await start({ mcp_needs_you: { count: 0, rows: [], status: [], scope: 'armada', in_scope: [], scopes: {} } });
p = await openIt(w);
check('nothing needs you', /NEEDS YOU/.test(txt(p)) && /NOTHING NEEDS YOU/.test(txt(p)), txt(p));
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
check('an advised raid leads to raids', /RAID · 2-400Orrin · 120 oreRAID/.test(txt(p)), txt(p));
rows = 2; w.__EMIT__('needs-you-changed', { count: 2 }); await settle(w, 80);
t = txt(floats(w)[0]);
check('the panel follows the backend while open', /NEEDS YOU2/.test(t) && /RALLY · MIRA'S 2-8812/.test(t) && /ANSWER/.test(t), t);

// the older sample shape (items + route) still draws and routes
w = await start({ mcp_needs_you: { count: 1, items: [{ room: 'armada', title: 'Raid has no Command Ship', detail: '16 raiders', route: 'armada/orders/raid' }] } }, []);
p = await openIt(w);
check('a row that names its own route goes there', /RAID HAS NO COMMAND SHIP16 raidersFIX/.test(txt(p)), txt(p));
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
  check('a question is a row with ANSWER', /SPEND 40 ALPHA\?Rent 500 W from SableANSWER/.test(txt(p)), txt(p));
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
  let t2 = txt(p2), row = p2.querySelector('.nd-row');
  check('W1: a player with no power is named (the id on the row\'s title and spoken name, not in its words)', /BOLOno power/.test(t2) && !/PLAYER 1-4384|BOLO 1-4384/.test(t2) && /1-4384/.test(row.title) && /1-4384/.test(row.querySelector('.fr-btn').getAttribute('aria-label')) && !/SUBSTATION · 4-1/.test(t2), t2);
  check('W1: what is wrong is state, and SHARE says whose: the station\'s, with what is needed', /no power · needs 7\.9KW · share 7\.4KW from station 4-1/.test(t2), t2);
  check('W1: the row shows how long it has waited', /9 min/.test(row.textContent) && /waiting 9 min/.test(row.querySelector('.fr-btn').getAttribute('aria-label')), row.querySelector('.fr-btn').getAttribute('aria-label'));
  check('W1: the row ends with that player\'s doors', p2.querySelector('.sx-doors a.door').getAttribute('aria-label') === 'Message BOLO');
  check('W1: someone else\'s player with no power leads to the fix: ADD POWER', row.dataset.verb === 'ADD POWER');
  await press(w2, p2, 'ADD POWER');
  await settle(w2, 120);
  {
    /* E: the fix opens in place — the allocation from your spare to the player's station, sized on what brings them back. */
    const tk = floats(w2).at(-1), pv = calls(w2, 'mcp_grid_preview').at(-1);
    check('W1/E: the row opens the ADD POWER ticket in place: from you, to the player\'s station, prefilled on what brings them back', w2.location.hash === '#sim' && /ADD POWER FOR BOLO/.test(txt(tk)) && /TOSTATION 4-1/.test(txt(tk)) && !!pv && pv.args.act === 'allocate' && pv.args.args.to === '4-1' && pv.args.args.power_mw === 2640040000 && pv.args.args.source === '1-194' && !!tk.querySelector('input').value, txt(tk) + ' ' + JSON.stringify(pv && pv.args));
    await press(w2, tk, 'CANCEL'); await settle(w2, 60);
  }
  check('D12: a status line is not a need: under its own STATUS and drawn quiet, so the count (1) is what the needs are', /NEEDS YOU1/.test(t2) && /STATUS1/.test(t2) && p2.querySelectorAll('.nd-row:not([data-status])').length === 1 && !!p2.querySelector('.nd-row[data-status] .sui-text-hint') && !p2.querySelector('.nd-row[data-status] .sui-text-warning'), t2);
  const N = w2.ConsoleMenu.needRoute;
  const withDark = dark => ({ kind: 'dark', room: 'industry', plan: { act: 'feed', args: { substation_id: '4-1', dark } } });
  check('W1: your own replicant opens on the roster; several players on the station\'s members; a sized Feed on the station', N(withDark([{ id: '1-271', ours: true }])) === 'armada/roster/1-271'
    && N(withDark([{ id: '1-4384', ours: false }, { id: '1-9', ours: false }])) === 'guild/members/station/4-1' && N(withDark([{ id: '1-271', ours: true }, { id: '1-272', ours: true }])) === 'energy/stations/4-1'
    && N({ kind: 'dark', plan: { args: { substation_id: '4-1', dark: [{ id: '1-271', ours: true }], sources: [{ from: '1-194', kw: 2 }] } } }) === 'energy/stations/4-1' && N({ kind: 'dark', plan: { args: { substation_id: '4-7' } } }) === 'energy/stations/4-7');
  w2 = await start({ mcp_needs_you: { count: 1, rows: [bolo], status: [economy] }, matrix_refs: () => { throw new Error('down'); } });
  p2 = await openIt(w2); await settle(w2, 80);
  check('W1: with no name to be had the id is said to be a player', /PLAYER 1-4384no power/.test(txt(p2)), txt(p2));
  check('M2: ore held while Harvest is off is raised under the needs, with its stake', /HARVEST OFF66,152 ore unrefined · 2,472 players · Replicate offHARVEST/.test(txt(p2)), txt(p2));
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

// ── E (app round 5): every row opens its prefilled ticket in place; the new kinds a loss or a deadline raises ──
{
  const NOW = Date.now();
  const row = (kind, title, reason, plan, more) => Object.assign({ key: kind + ':x', kind, room: 'military', subject: { kind: 'planet', id: '2-223' }, title, reason, plan: Object.assign({ key: 'open', charge: null }, plan), since_ms: NOW - 60000 }, more || {});
  const rows = [
    row('response', 'Frigate 5-901 · 2-8812', 'under attack at 2-8812 · Response on advise', { label: 'Attack Frigate 5-901 · Starfighter 5-44 · HP 3 → 1 · charge Meridian 4 → 0', act: 'attack', args: { player: 'primary', attacker_id: '5-44', target_id: '5-901', weapon: 'primary' }, charge: { owner: 'Meridian', from: 4, to: 0 }, key: 'cmd-enter' }),
    row('unguarded', 'Command Ship · 5-1', 'unguarded · Tank 5-812 offline', { label: 'Activate 5-812, then Guard', act: 'defend', args: { player: '1-194', defender_id: '5-812', protected_id: '5-1', activate: true } }),
    row('rent_ending', "Sable's rental ends", '500.0KW · ends in 41 min · 11-412', { label: 'Renew', act: 'renew', args: { agreement_id: '11-412', provider_id: '10-88', capacity_mw: 500000, blocks_left: 466 } }, { room: 'industry' }),
    row('went_off', '3 went off · 2-223', 'Ore Extractor 5-31 · Ore Refinery 5-32 · PDC 5-33', { label: 'Power on', act: 'power_on', args: { player: '1-194', planet_id: '2-223', struct_ids: ['5-31', '5-32', '5-33'] } }, { room: 'industry' }),
    row('cmd_ship_down', '2-223 is open', 'Command Ship 5-1 offline', { label: 'Activate', act: 'activate', args: { player: '1-194', struct_id: '5-1', planet_id: '2-223' } }),
    row('drained', '2-223 mined out', '0 left to mine · 412 stored', { label: 'Explore', act: 'explore', args: { player: '1-194', planet_id: '2-223' } }, { room: 'industry' }),
    row('chain_invite', 'Tidewright invites you', 'from Grimsby', { label: 'Accept', act: 'accept', args: { guild_id: '0-2', proposer: '1-77', substation_id: '4-9' } }, { room: 'galaxy', subject: { kind: 'guild', id: '0-2', label: 'Tidewright' } }),
    row('structs_lost', '4 structs lost', '2-223 · Rebuild losses off', { label: 'Rebuild', act: 'build', args: { player: '1-194', planet_id: '2-223', lost: [] } }),
    row('reactor_jailed', 'Reactor 3-12 jailed', '28.43kg infused · makes no power', { label: 'Move', act: 'migrate', args: { reactor_id: '3-12', player: '1-194' } }, { room: 'industry' }),
    row('over_power', 'Over your power limit', '168.0MW of 166.0MW · short 2.0MW', { label: 'Infuse', act: 'infuse', args: { player: '1-194', short_mw: 2e9 } }, { room: 'industry' }),
  ];
  const fix = {
    mcp_needs_you: { count: rows.length, rows, status: [] },
    mcp_ticket_preview: a => ({ act: a.act, charge: { need: a.act === 'attack' ? 3 : a.act === 'defend' ? 1 : 2, has: 4 }, effect: [] }),
    mcp_struct_act: a => ({ message: 'SENT ' + a.action }),
    terminal_agreement_terms: a => ({ id: a.agreementId, owner: '1-194', capacity: '500000', rate: '1', denom: 'ualpha', end_block: '2590000' }),
    terminal_extend_agreement: () => ({ state: 'confirmed' }),
    terminal_guild_admin_preview: a => ({ ok: true, guild_id: a.guildId, action: a.action, signed_as: { player_id: '1-194' }, impact: { substation_after: '4-9', share_now_mw: 1500000, share_after_mw: 7600000, online_after: true }, problems: [], warnings: [] }),
    terminal_guild_admin: a => ({ ok: true, tx: 'ABC' }),
  };
  const we = await start(fix);
  let pe = await openIt(we); await settle(we, 80);
  const te = txt(pe), verbs = [...pe.querySelectorAll('.nd-row[data-verb]')].map(r => r.dataset.verb);
  check('E: the new kinds are rows with their one verb, the urgent ones first', JSON.stringify(verbs) === JSON.stringify(['FIRE', 'ACTIVATE', 'MOVE', 'GUARD', 'RENEW', 'POWER ON', 'EXPLORE', 'ACCEPT', 'REBUILD', 'INFUSE']) && /TIDEWRIGHT INVITES YOU/.test(te) && /DECLINE/.test(te), JSON.stringify(verbs));
  const open = async verb => { const f = floats(we); if (!f.length || !f[0].querySelector('.nd-row[data-verb]')) pe = await openIt(we); else pe = f[0]; await press(we, pe, verb); await settle(we, 120); return floats(we).at(-1); };
  const sign = async (tk, verb) => { await press(we, tk, verb); await settle(we, 120); const done = floats(we).at(-1); const out = txt(done); if ([...done.querySelectorAll('a')].some(a => a.textContent.trim() === 'DONE')) await press(we, done, 'DONE'); else if ([...done.querySelectorAll('a')].some(a => a.textContent.trim() === 'CANCEL')) await press(we, done, 'CANCEL'); await settle(we, 60); return out; };
  let tk = await open('FIRE');
  check('E: FIRE opens the counter shot, prefilled from the plan: shooter, target, weapon, health, the charge it empties', /FIRE ON FRIGATE 5-901/.test(txt(tk)) && /SHOOTER5-44/.test(txt(tk)) && /ITS HEALTH3 → 1/.test(txt(tk)) && /CHARGE3 · HAVE 4 · EMPTIES/.test(txt(tk)) && we.location.hash === '#sim', txt(tk));
  let said = await sign(tk, 'FIRE');
  const fire = calls(we, 'mcp_struct_act').at(-1);
  check('E: …it signs StructAttack as the primary through the map\'s door', fire.args.action === 'attack' && fire.args.player === '1-194' && fire.args.exactPlayer === true && fire.args.args.attacker_id === '5-44' && fire.args.args.target_id === '5-901' && /SENT ATTACK/.test(said), JSON.stringify(fire.args) + said);
  tk = await open('GUARD');
  check('E: GUARD opens the guard ticket: the hull, what it protects, power on first', /GUARD COMMAND SHIP 5-1/.test(txt(tk)) && /GUARD5-812/.test(txt(tk)) && /FIRSTPOWER ON 5-812/.test(txt(tk)), txt(tk));
  await sign(tk, 'GUARD');
  const g = calls(we, 'mcp_struct_act').slice(-2).map(c => c.args.action + ':' + (c.args.args.struct_id || c.args.args.defender_id));
  check('E: …powering the guard on first, then setting it to guard', g.join() === 'activate:5-812,defend:5-812', g.join());
  tk = await open('RENEW');
  check('E: RENEW opens the renewal with blocks to add, the new end and the cost', /RENEW SABLE'S RENTAL/.test(txt(tk)) && /RENTAL11-412/.test(txt(tk)) && tk.querySelector('input').value === String(we.CommsActs.day()) && /COSTS[\d.,]+k?g/.test(txt(tk)) && txt(tk).includes('ENDS AFTERBLOCK ' + (2590000 + we.CommsActs.day()).toLocaleString('en-US')), txt(tk));
  await sign(tk, 'RENEW');
  check('E: …and signs AgreementDurationIncrease on the terms read', calls(we, 'terminal_extend_agreement').at(-1).args.endBlock === String(2590000 + we.CommsActs.day()), JSON.stringify(calls(we, 'terminal_extend_agreement').at(-1)));
  tk = await open('POWER ON');
  check('E: the after-loss picker lists what went off, all ticked', tk.querySelectorAll('input[type=checkbox]').length === 3 && [...tk.querySelectorAll('input[type=checkbox]')].every(i => i.checked) && /PICKED3 OF 3/.test(txt(tk)), txt(tk));
  const box = tk.querySelectorAll('input[type=checkbox]')[1]; box.checked = false; box.dispatchEvent(new we.Event('change'));
  const before = calls(we, 'mcp_struct_act').length;
  await sign(tk, 'POWER ON');
  const on = calls(we, 'mcp_struct_act').slice(before).map(c => c.args.action + ':' + c.args.args.struct_id);
  check('E: …POWER ON signs each one picked, in turn', on.join() === 'activate:5-31,activate:5-33', on.join());
  tk = await open('ACTIVATE');
  check('E: an open planet: ACTIVATE opens the power-on ticket for its Command Ship', /ACTIVATE COMMAND SHIP/.test(txt(tk)) && /POWER ONCOMMAND SHIP 5-1/.test(txt(tk)), txt(tk));
  await sign(tk, 'POWER ON');
  tk = await open('EXPLORE');
  check('E: a mined-out planet: EXPLORE opens its ticket', /EXPLORE/.test(txt(tk)) && /THERE0 LEFT TO MINE · 412 STORED/.test(txt(tk)), txt(tk));
  await sign(tk, 'EXPLORE');
  check('E: …and signs PlanetExplore', calls(we, 'mcp_struct_act').at(-1).args.action === 'explore');
  tk = await open('ACCEPT');
  check('E: an invitation made anywhere: ACCEPT opens the one accept ticket: station, share swap, no fee, only you', /JOIN TIDEWRIGHT/.test(txt(tk)) && /STATION4-9/.test(txt(tk)) && /FEENONE/.test(txt(tk)) && /WHO MOVESONLY YOU/.test(txt(tk)) && calls(we, 'terminal_guild_admin_preview').at(-1).args.action === 'accept_invite', txt(tk));
  await sign(tk, 'JOIN');
  check('E: …signing it accepts as you', calls(we, 'terminal_guild_admin').at(-1).args.action === 'accept_invite' && calls(we, 'terminal_guild_admin').at(-1).args.guildId === '0-2');
  pe = floats(we)[0] && floats(we)[0].querySelector('.nd-row[data-verb]') ? floats(we)[0] : await openIt(we);
  await press(we, pe, 'DECLINE'); await settle(we, 120);
  check('E: DECLINE beside it opens the decline ticket', calls(we, 'terminal_guild_admin_preview').at(-1).args.action === 'decline_invite' && /DECLINE INVITATION/.test(txt(floats(we).at(-1))));
  await press(we, floats(we).at(-1), 'CANCEL'); await settle(we, 60);
  pe = floats(we)[0] && floats(we)[0].querySelector('.nd-row[data-verb]') ? floats(we)[0] : await openIt(we);
  await press(we, pe, 'MOVE'); await settle(we, 60);
  check('E: a jailed reactor opens that reactor\'s page for its move ticket', we.location.hash === '#energy/network/@3-12/move', we.location.hash);
  pe = await openIt(we); await press(we, pe, 'REBUILD'); await settle(we, 60);
  check('E: structs lost (Rebuild off) opens the map of the planet, where the slots are built', calls(we, 'mcp_raid_view_open').at(-1)?.args.planetId === '2-223');
  /* A refusal from the mirror is shown in the ticket, with nothing to press. */
  we.__FIX__.mcp_ticket_preview = () => ({ refusal: { words: 'Charge 1 of 3: not ripe' } });
  pe = floats(we)[0] && floats(we)[0].querySelector('.nd-row[data-verb]') ? floats(we)[0] : await openIt(we);
  await press(we, pe, 'FIRE'); await settle(we, 120);
  tk = floats(we).at(-1);
  check('E: a refusal is shown in the backend\'s words, nothing to sign', /CHARGE 1 OF 3: NOT RIPE/.test(txt(tk)) && ![...tk.querySelectorAll('a')].some(a => a.textContent.trim() === 'FIRE'), txt(tk));
  const N = we.ConsoleMenu.needRoute;
  check('E: over the game each new kind has a screen: renew → the rental, accept → Join, ask → the allocate form', N(rows[2]) === 'energy/market/@11-412' && N(rows[6]) === 'guild/join/0-2' && N(rows[9]) === 'energy/capacity/infuse'
    && N({ kind: 'power_ask', plan: { args: { substation_id: '4-3', player_id: '1-1560' } } }) === 'energy/capacity/give/4-3?for=1-1560' && N(rows[5]) === 'lab/dossier/2-223', [N(rows[2]), N(rows[6]), N(rows[5])].join());
}

/* ── G1: a guild-mate's ask for power (Energy ▸ ASK THE GUILD, posted in the guild room) ── */
{
  const NOW = Date.now(), KEY = 'f'.repeat(64);
  const ask = { key: 'power-ask:1-5102', kind: 'power_ask', room: 'industry', subject: { kind: 'player', id: '1-5102', label: 'Larch' }, title: 'Larch asks for power', reason: 'needs 10KW · station 4-3', since_ms: NOW - 41 * 60000,
    plan: { label: 'Add power', act: 'feed_player', args: { player_id: '1-5102', substation_id: '4-3', need_mw: 10000000, ask_event: '$ask1', add_mw: 53911111112, short_mw: 20000 }, key: 'open' } };
  const fix = { mcp_needs_you: { count: 1, rows: [ask], status: [] }, mcp_grid_preview: () => ({ ok: true, review_key: KEY, problems: [], effect: { station: { share_mw: 5000, share_after_mw: 15000 } } }), mcp_grid_act: () => ({ ok: true }), mcp_power_ask_done: () => ({ ok: true, event_id: '$done1' }) };
  let wg = await start(fix), pg = await openIt(wg), tg = txt(pg), rowg = pg.querySelector('.nd-row');
  check('G1 needs: the ask is a need: who asks for power, what they need, how long it has waited, ADD POWER', /LARCH ASKS FOR POWER/.test(tg) && /needs 10KW · station 4-3/.test(tg) && /41 min/.test(rowg.textContent) && rowg.dataset.verb === 'ADD POWER', tg);
  await press(wg, pg, 'ADD POWER'); await settle(wg, 120);
  let tk = floats(wg).at(-1), pv = calls(wg, 'mcp_grid_preview').at(-1);
  check('G1 needs: ADD POWER opens in place: when it was asked, what for, to their station, sized on what lifts everyone there', wg.location.hash === '#sim' && /ADD POWER FOR LARCH/.test(txt(tk)) && /ASKEDASK THE GUILD · 41 MIN AGO/.test(txt(tk)) && /NEEDS10\.0KW · SHORT 20W/.test(txt(tk)) && /TOSTATION 4-3/.test(txt(tk)) && !!pv && pv.args.args.to === '4-3' && pv.args.args.power_mw === 53911111112, txt(tk));
  await press(wg, tk, 'ALLOCATE'); await settle(wg, 150);
  check('G1 needs: once signed, the ask is closed for everyone (the follow-up names it)', calls(wg, 'mcp_grid_act').length === 1 && calls(wg, 'mcp_power_ask_done').at(-1)?.args.eventId === '$ask1' && /POWER ADDED/.test(txt(tk)), JSON.stringify(calls(wg, 'mcp_power_ask_done')) + txt(tk));
  wg = await start({ ...fix, mcp_grid_act: () => { throw new Error('1-194 has 0W spare'); } }); pg = await openIt(wg);
  await press(wg, pg, 'ADD POWER'); await settle(wg, 120); tk = floats(wg).at(-1);
  await press(wg, tk, 'ALLOCATE'); await settle(wg, 150);
  check('G1 needs: refused, the backend\'s words stay on the ticket and the ask stays open', /1-194 HAS 0W SPARE/.test(txt(tk)) && !calls(wg, 'mcp_power_ask_done').length, txt(tk));
  /* A row from before the ask carried its event (none): power is added, nothing else is sent. */
  const bare = { ...ask, plan: { ...ask.plan, args: { player_id: '1-5102', substation_id: '4-3', need_mw: 10000000 } } };
  wg = await start({ ...fix, mcp_needs_you: { count: 1, rows: [bare], status: [] } }); pg = await openIt(wg);
  await press(wg, pg, 'ADD POWER'); await settle(wg, 120); tk = floats(wg).at(-1);
  check('G1 needs: with no station-wide figure the ticket starts on what they asked', calls(wg, 'mcp_grid_preview').at(-1)?.args.args.power_mw === 10000000);
  await press(wg, tk, 'ALLOCATE'); await settle(wg, 150);
  check('G1 needs: an ask with no event names nothing to close', calls(wg, 'mcp_grid_act').length === 1 && !calls(wg, 'mcp_power_ask_done').length);
}

done();
