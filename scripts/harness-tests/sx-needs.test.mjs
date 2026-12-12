// Needs you: the panel under the triangle.
import { boot, calls, settle, check, done } from './_sx.mjs';

const extra = ['frontend/console/dossier.js', 'frontend/console/needs.js'];
const start = (fix, fixtures = ['shared']) => boot({ hash: '#sim', rooms: ['sim'], fixtures, extra, fix });
const floats = w => [...w.document.querySelectorAll('.sx-float')];
const txt = n => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');
const press = async (w, root, label) => { const a = [...root.querySelectorAll('a')].find(x => x.textContent.trim() === label); if (!a) throw Error('no action ' + label + ' in: ' + txt(root)); a.click(); await settle(w, 60); };
const openIt = async w => { w.document.getElementById('sx-alerts').click(); await settle(w, 100); return floats(w)[0]; };

let w = await start();
check('the triangle counts the real rows', w.document.getElementById('sx-alerts').textContent.trim() === '3');
let p = await openIt(w), t = txt(p);
check('each need: a title, one line of detail, one act', /NEEDS YOU · 3/.test(t) && /RAID ON US · 2-223KESTREL AT 2-223 · SHIELD 40MAP/.test(t) && /SUBSTATION · 4-7SHARE 1\.5KW · MIRA \+ 2 REPLICANTS DARKFEED/.test(t) && /MIRA · 1-55ASKS TO JOIN ORBITAL HYDROREVIEW/.test(t), t);
check('a status line is listed under the needs, not counted', /POWER92% USED · 1\.5KW FREEPOWER/.test(t), t);
check('running: orders, proofs, raids', /ORDERS2 · 2 HELD · 1 BLOCKED/.test(t) && /PROOFS6 · 545 WAITING/.test(t) && /RAIDS1 OUT · 1 ON US/.test(t), t);
check('just now: the three newest lines, as sentences', /· Guild rally answered for Ashfall · 14 in/.test(p.textContent) && /· Raid raid proof at 64%/.test(p.textContent) && /· You raised the Harvest limit/.test(p.textContent) && !/mined 2-223/.test(p.textContent), p.textContent);
check('it re-reads the needs on open', calls(w, 'mcp_needs_you').length >= 2);
check('the feed is asked for the latest lines overall', calls(w, 'mcp_feed_lines').at(-1).args.limit === 12 && !calls(w, 'mcp_feed_lines').at(-1).args.subject);

await press(w, p, 'MAP');
check('a raid on us opens its planet on the map', calls(w, 'mcp_raid_view_open').at(-1)?.args.planetId === '2-223');
await press(w, p, 'FEED');
check('a dark substation goes to its place on the grid', w.location.hash === '#energy/grid/4-7' && !floats(w).length);
p = await openIt(w);
await press(w, p, 'REVIEW');
check('a join request goes to guild members', w.location.hash === '#guild/members');
p = await openIt(w);
await press(w, p, 'POWER');
check('the power line goes to power', w.location.hash === '#energy/power');
p = await openIt(w);
await press(w, p, 'ALL EVENTS');
check('ALL EVENTS goes to history', w.location.hash === '#lab/history');

// hold all orders
p = await openIt(w);
await press(w, p, 'HOLD ALL ORDERS');
let ticket = floats(w).at(-1);
check('holding everything is a ticket that names the orders', /HOLD ALL ORDERS/.test(txt(ticket)) && /ORDERS3/.test(txt(ticket)) && /HARVEST/.test(txt(ticket)) && /BUILD/.test(txt(ticket)) && /RAID/.test(txt(ticket)) && !/SWEEP|PATROL/.test(txt(ticket)) && calls(w, 'mcp_orders_hold').length === 0, txt(ticket));
await press(w, ticket, 'HOLD ALL'); await settle(w, 120);
check('each running order is held in turn', calls(w, 'mcp_orders_hold').map(c => c.args.scope.ids.join()).join(' ') === 'harvest build raid', JSON.stringify(calls(w, 'mcp_orders_hold')));
check('the ticket says what landed', /3 ORDERS HELD/.test(txt(floats(w).at(-1))), txt(floats(w).at(-1)));
await press(w, floats(w).at(-1), 'DONE'); await settle(w, 80);
t = txt(floats(w)[0]);
check('running is read again after the hold; nothing is left to hold', /ORDERS0 · 5 HELD/.test(t) && !/HOLD ALL ORDERS/.test(t), t);

// a refusal part way
w = await start({ mcp_orders_hold: a => { if (a.scope.ids[0] === 'build') throw new Error('signer paused'); return { held: a.scope.ids, newly: a.scope.ids }; } });
p = await openIt(w);
await press(w, p, 'HOLD ALL ORDERS');
await press(w, floats(w).at(-1), 'HOLD ALL'); await settle(w, 120);
check('a refusal is shown with what was already held', /1 HELD, THEN: SIGNER PAUSED/.test(txt(floats(w).at(-1))), txt(floats(w).at(-1)));

// each running read is optional
w = await start({ mcp_orders_status: () => { throw new Error('down'); }, mcp_raids: () => { throw new Error('raid activity unavailable'); }, mcp_feed_lines: () => { throw new Error('down'); } });
p = await openIt(w); t = txt(p);
check('a failed read hides its own line only', /PROOFS6 · 545 WAITING/.test(t) && !/ORDERS/.test(t) && !/RAIDS/.test(t) && !/JUST NOW/.test(t) && !/HOLD ALL ORDERS/.test(t) && /NEEDS YOU · 3/.test(t), t);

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
done();
