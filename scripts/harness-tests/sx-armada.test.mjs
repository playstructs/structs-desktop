// Armada: Orders, Roster, Replicate, Behaviours, Raids on sample data.
// Run from the repo root: node scripts/harness-tests/sx-armada.test.mjs
import { randomUUID } from 'node:crypto';
import { boot, text, calls, go, settle, check, done } from './_sx.mjs';

async function open(hash, fix = {}) {
  const w = await boot({ hash, rooms: ['armada'], fixtures: ['armada'], fix });
  if (!w.crypto.randomUUID) Object.defineProperty(w.crypto, 'randomUUID', { value: randomUUID });
  await settle(w, 60);
  return w;
}
const all = (w, sel, root) => [...(root || w.document).querySelectorAll(sel)];
const ws = w => w.document.getElementById('workspace');
/* A control by its exact words: in the room, or in the open ticket. */
const ctl = (w, words, root) => all(w, 'a, button, [role=button]', root || ws(w)).find(n => n.textContent.trim() === words);
const float = w => w.document.querySelector('.sx-float');
const ftext = w => (float(w) ? float(w).textContent.replace(/\s+/g, ' ') : '');
async function press(w, words, root) {
  const n = ctl(w, words, root);
  if (!n) throw new Error('no control "' + words + '" in: ' + (root ? root.textContent : text(w)).slice(0, 400));
  n.click(); await settle(w, 60);
}
/* Press the ticket's verb, then DONE. Returns what the ticket said. */
async function sign(w, verb) {
  await press(w, verb, float(w));
  const said = ftext(w);
  const d = ctl(w, 'DONE', float(w));
  if (d) { d.click(); await settle(w, 80); }
  return said;
}
const fld = (w, label) => all(w, 'input', ws(w)).find(n => n.getAttribute('aria-label') === label);
const last = (w, command) => calls(w, command).slice(-1)[0];
function setStep(w, label, value) {
  const i = all(w, 'input[type=number]', ws(w)).find(n => n.getAttribute('aria-label') === label);
  i.value = String(value); i.dispatchEvent(new w.Event('change', { bubbles: true }));
}
const box = (w, label) => all(w, 'label', ws(w)).find(l => l.textContent === label).parentElement.querySelector('input');

/* ── Orders ───────────────────────────────────────────────────────────── */
let w = await open('#armada');
check('the sub-tabs are the five of the design', all(w, '.sui-screen-nav-item').map(a => a.textContent).join(' ') === 'ORDERS ROSTER REPLICATE BEHAVIOURS RAIDS');
check('T4: orders are grouped by room, every count named by its state (the first is RUNNING, as needs-you says it)', /INDUSTRY5 RUNNING · 1 HELD · 1 OFF/.test(text(w)) && /MILITARY4 RUNNING · 1 BLOCKED/.test(text(w)) && /SYSTEM2 RUNNINGDELEGATION/.test(text(w)), text(w).slice(0, 200));
check('W2, D-03: each state is drawn by its one word: running, held (a hold), off (the switch), blocked', /INFUSEHELD/.test(text(w)) && /CO-SIGNOFF/.test(text(w)) && /RAIDBLOCKED/.test(text(w)) && /HARVESTRUNNING/.test(text(w)) && !/HOLDING/.test(text(w)));
{ /* W2: the words needs-you reads are the room's own, exported; the order book's counts agree with them. */
  const A = w.ConsoleArmada, st = w.__FIX__.mcp_orders_status();
  check('W2: the shell hands needs-you the same function', w.Shell.orderState === A.orderState && w.Shell.orderWords === A.orderWords);
  check('W2: the room exports the state word, the tally and the one line of counts', A.orderState(st.orders.find(o => o.id === 'infuse'))[0] === 'HELD' && A.orderState(st.orders.find(o => o.id === 'cluster_sign'))[0] === 'OFF'
    && JSON.stringify(A.orderTally(st.orders)) === '{"running":11,"waiting":0,"held":1,"off":1,"blocked":1}' && A.orderWords(st.orders) === '11 RUNNING · 1 HELD · 1 OFF · 1 BLOCKED', A.orderWords(st.orders));
  check('W2: the order book counts held and off apart, and they are the tally\'s', st.counts.held === A.orderTally(st.orders).held && st.counts.off === A.orderTally(st.orders).off && st.counts.holding === st.counts.held + st.counts.off && st.orders.every(o => (o.word || '').toUpperCase() === (A.orderState(o)[0] === 'WAITING' ? 'BLOCKED' : A.orderState(o)[0])), JSON.stringify(st.counts));
  /* The live account in the review: four Orders with their switch off and no hold, one blocked. */
  const live = ['harvest', 'infuse', 'replicate', 'patrol'].map(id => ({ id, state: 'holding', on: false })).concat([{ id: 'raid', state: 'blocked', blocked_detail: '400 targets · 354 too little ore · 46 under score 35' }], Array.from({ length: 9 }, (_, i) => ({ id: 'o' + i, state: 'running', on: true })));
  check('W2: four switched-off Orders are 4 OFF, never 4 HELD', A.orderWords(live) === '9 RUNNING · 4 OFF · 1 BLOCKED', A.orderWords(live)); }
check('the selected order shows its real readings', /COVERS8 REPLICANTS/.test(text(w)) && /LIMIT40 ACTS\/H/.test(text(w)) && /THIS HOUR31 ACTS/.test(text(w)));
/* D-03: one state word per order. The row, the card under it and the opened order all say the same word. */
{ const card = n => ws(w).querySelector('[data-card=' + n + ']');
  for (const id of ['harvest', 'infuse', 'cluster_sign', 'raid']) {
    all(w, '[data-order=' + id + ']')[0].click(); await settle(w);
    const rowWord = all(w, '[data-order=' + id + '] .sui-badge')[0].textContent, cardWords = all(w, '.sui-badge', card(id)).map(b => b.textContent);
    check('D-03 ' + id + ': the card says the row\'s state word, once, and no ON/OFF of its own', cardWords.length === 1 && cardWords[0] === rowWord && !/\bON\b/.test(card(id).textContent.replace(/ ON 2-\d+/, '')), rowWord + ' / ' + card(id).textContent);
  }
  all(w, '[data-order=harvest]')[0].click(); await settle(w); }
check('T10, D-19: a blocked Raid says why, whole, in targets and causes (no engine words, no identifier, no quotes)', text(w).includes('RAID · 400 TARGETS · 353 TOO LITTLE ORE · 47 UNDER SCORE 35') && !/MIN_SCORE|_|DISPATCHABLE|GATES|SCORED/.test(text(w)) && !!ws(w).querySelector('.sui-message-inline-alert.ar-wrap.sui-mod-destructive'));
check('W-03: each button says how many orders it stops', !!ctl(w, 'STAND DOWN · STOPS 6') && !!ctl(w, 'HOLD ALL · STOPS 12'), text(w).slice(-200));
{ /* The ambient preview: pointing at a button marks the rows it would stop; leaving puts their state back. */
  const b = ctl(w, 'STAND DOWN · STOPS 6'), words = () => all(w, '[data-order] .sui-badge').map(x => x.textContent);
  const before = words();
  b.dispatchEvent(new w.Event('mouseenter'));
  check('W-03: stand down previews the six that spend charge', words().filter(x => x === 'STOPS').length === 6 && all(w, '[data-order=build] .sui-badge')[0].textContent === 'STOPS' && all(w, '[data-order=harvest] .sui-badge')[0].textContent === 'RUNNING');
  b.dispatchEvent(new w.Event('mouseleave'));
  check('W-03: and the states come back', words().join() === before.join());
  const h = ctl(w, 'HOLD ALL · STOPS 12'); h.dispatchEvent(new w.Event('focus'));
  check('W-03: hold all previews every order that is on', words().filter(x => x === 'STOPS').length === 12 && all(w, '[data-order=infuse] .sui-badge')[0].textContent === 'HELD');
  h.dispatchEvent(new w.Event('blur')); }
check('T4: an Order has one name on every screen: its row says it in full (a long one takes a second line; ar-order-row)', all(w, '[data-order=damage_control]')[0].firstChild.textContent === 'DAMAGE CONTROL' && all(w, '[data-order=rebuild_losses]')[0].firstChild.textContent === 'REBUILD LOSSES' && all(w, '[data-order=rebuild_losses]')[0].classList.contains('ar-order-row')
  && all(w, '[data-order=rebuild_losses]')[0].getAttribute('aria-label') === 'Rebuild losses, RUNNING' && !all(w, '[data-order]').some(r => /CTRL|…/.test(r.textContent)));
all(w, '[data-order=rebuild_losses]')[0].click(); await settle(w);
check('the picked order is titled in full', /REBUILD LOSSESCOVERS/.test(text(w)), text(w).slice(0, 400));
all(w, '[data-order=sweep]')[0].click(); await settle(w);
check('picking an order shows it without a new read', /SWEEPCOVERSALL 14 → YOU/.test(text(w)) && calls(w, 'mcp_orders_status').length === 1);
all(w, '[data-order=harvest]')[0].click(); await settle(w);
await press(w, 'HOLD HARVEST');
check('hold opens a ticket and sends nothing yet', /HOLD HARVEST/.test(ftext(w)) && calls(w, 'mcp_orders_hold').length === 0);
let said = await sign(w, 'HOLD');
check('hold signs once for that order', calls(w, 'mcp_orders_hold').length === 1 && JSON.stringify(last(w, 'mcp_orders_hold').args) === '{"scope":{"ids":["harvest"]}}', JSON.stringify(last(w, 'mcp_orders_hold')));
check('the ticket reports what was dropped', /HELD · 2 QUEUED ACTS DROPPED/.test(said), said);
check('after the hold the room re-reads and shows it', /HARVESTHELD/.test(text(w)) && !!ctl(w, 'RESUME HARVEST'));
await press(w, 'RESUME HARVEST'); await sign(w, 'RESUME');
check('resume names the order', JSON.stringify(last(w, 'mcp_orders_resume').args) === '{"ids":["harvest"]}' && /HARVESTRUNNING/.test(text(w)));
await press(w, 'HOLD ALL · STOPS 12');
check('M-17: the hold-all ticket names every order it stops and the queued acts it drops', /STOPS12 ORDERS/.test(ftext(w)) && /HARVESTHOLDS · 8 REPLICANTS/.test(ftext(w)) && /RAIDHOLDS · 4 RAIDERS · AUTO/.test(ftext(w)) && /QUEUED ACTS DROPPED3/.test(ftext(w)), ftext(w));
await sign(w, 'HOLD ALL');
check('hold all goes through the ticket with scope all', last(w, 'mcp_orders_hold').args.scope === 'all' && !/[1-9]\d* RUNNING|[A-Z]RUNNING/.test(text(w).split('HARVESTCOVERS')[0]) && /INDUSTRY0 RUNNING · 7 HELD/.test(text(w)) && ctl(w, 'HOLD ALL · STOPS 0').hasAttribute('aria-disabled'), text(w).slice(0, 300));
await press(w, 'RESUME ALL'); await sign(w, 'RESUME ALL');
check('resume all resumes every held order', JSON.stringify(last(w, 'mcp_orders_resume').args) === '{}' && /INFUSERUNNING/.test(text(w)));
w.__EMIT__('orders-changed', { reason: 'config' }); await settle(w, 60);
check('an orders-changed event re-reads', calls(w, 'mcp_orders_status').length >= 6);

w = await open('#armada', { mcp_orders_status: { orders: [], counts: {}, held: [] } });
check('no orders: the empty state', /NO ORDERS YET/.test(text(w)));
w = await open('#armada', { mcp_orders_status: () => { throw new Error('Order book offline'); } });
check('orders unread: the failure in its own words, with a retry', /ORDER BOOK OFFLINE/.test(text(w)) && !!ctl(w, 'TRY AGAIN'));
w.__FIX__.mcp_orders_status = { orders: [{ id: 'harvest', name: 'Harvest', room: 'industry', state: 'running', on: true, budget: { used: 1, limit: null, unit: 'acts/h' } }], held: [] };
await press(w, 'TRY AGAIN');
check('the retry reads again', /HARVESTRUNNING/.test(text(w)) && /LIMITNO LIMIT/.test(text(w)));

/* N-03, D-09: a block that clears itself is a wait in a quiet tone; a ceiling of 0 is no ceiling. */
{ const live = (id, name, room, x) => Object.assign({ id, name, room, group: room, scope: '', state: 'running', on: true, spends_charge: false, budget: { used: 0, limit: null, unit: 'acts/h' }, set_by: { actor: 'YOU', at_ms: 0 } }, x);
  const orders = [live('sweep', 'Sweep', 'industry', { state: 'blocked', blocked_by: 'roster balances are', blocked_detail: 'roster balances are from before launch — waiting for the first live roster sweep', scope: '2672 replicants → you' }),
    live('replicate', 'Replicate', 'industry', { state: 'holding', on: false, scope: '3038 of 0 ceiling' }), live('harvest', 'Harvest', 'industry', { state: 'holding', on: false, scope: '3038 replicants' })];
  const n = await open('#armada', { mcp_orders_status: { orders, held: [], counts: {}, signing: { queued: 0 } } });
  const badge = all(n, '[data-order=sweep] .sui-badge')[0], alert = ws(n).querySelector('.sui-message-inline-alert');
  check('N-03: waiting for the first roster sweep is WAITING, not a red BLOCKED', badge.textContent === 'WAITING' && badge.classList.contains('sui-mod-default') && !/BLOCKED/.test(text(n)), text(n).slice(0, 300));
  check('N-03: its line is a status in the quiet tone, whole', alert.classList.contains('sui-mod-default') && alert.getAttribute('role') === 'status' && /SWEEP · ROSTER BALANCES ARE FROM BEFORE LAUNCH · WAITING FOR THE FIRST LIVE ROSTER SWEEP/.test(alert.textContent) && !ws(n).querySelector('.sui-message-inline-alert.sui-mod-destructive'));
  all(n, '[data-order=replicate]')[0].click(); await settle(n);
  check('D-09: "3038 of 0 ceiling" reads as no ceiling', /COVERS3,038 · NO CEILING/.test(text(n)) && !/OF 0 CEILING/.test(text(n)), text(n));
  all(n, '[data-order=harvest]')[0].click(); await settle(n);
  check('D-03: an order switched off says OFF on its row and on its card, and what it covers is not a state', all(n, '[data-order=harvest] .sui-badge')[0].textContent === 'OFF' && /HARVESTCOVERS3,038 REPLICANTS.*OFFREVISIONS/.test(text(n)), text(n));
  await go(n, '#armada/orders/harvest');
  check('D-03: the opened order says the same word', /ORDERSHARVESTOFF/.test(text(n)) && /COVERS3,038REPLICANTS/.test(text(n)) && !/RUNS ON/.test(text(n)), text(n).slice(0, 300));
  await go(n, '#armada/orders/sweep');
  check('N-03: the opened order waits too', /ORDERSSWEEPWAITING/.test(text(n)) && !ws(n).querySelector('.sui-message-inline-alert.sui-mod-destructive')); }

/* An order, opened. */
w = await open('#armada/orders/harvest');
check('harvest opened: head, stats', /ORDERSHARVESTRUNNING/.test(text(w)) && /THIS HOUR31 ACTSOF 40 ACTS\/H/.test(text(w)) && /SET BYYOU/.test(text(w)));
check('P7: harvest lists whose cycle is open by the cycle\'s own word (never MINING: the reading says nothing of a proof at work), ripest first', /VANTA-0222-9022MINE READY39NOW/.test(text(w)) && /GILLIAN-LINDQVISTSON2-9044REFINE OPEN38IN 15 S/.test(text(w)) && /1–6 OF 6WITH A CYCLE OPEN/.test(text(w)) && !/MINING|REFINING|AT WORK/.test(text(w)), text(w));
check('T2: what an act did and what a revision changed are log lines in the label face (capitals by the kit, whole, never the reading face in lower case)', all(w, '[data-log]', ws(w)).length >= 3 && all(w, '[data-log]', ws(w)).every(n => n.classList.contains('sui-text-label') && n.classList.contains('ar-val')) && !all(w, '.sx-read', ws(w)).length, all(w, '[data-log]', ws(w)).map(n => n.textContent).join(' | ').slice(0, 300));
check('M-21: the order\'s newest change sits beside it with its undo', /LAST CHANGE.*YOULIMIT 30 TO 40UNDO/i.test(text(w)) && last(w, 'mcp_orders_history').args.order === 'harvest', text(w));
check('its acts come from the feed, nested ones too', /VANTA-018 REFINED ORE ON 2-9018/i.test(text(w)) && /VANTA-020 BEGAN MINE ON 2-9020/i.test(text(w)) && last(w, 'mcp_feed_lines').args.actor === 'ORDER Harvest');
check('the last hour is the order\'s own row', /LAST HOURSIGNED31REFUSED1WON4 MINES · 2 REFINES/.test(text(w)));
setStep(w, 'Signing limit, acts per hour', 55);
await press(w, 'SAVE LIMIT');
let set = last(w, 'mcp_config_set');
check('saving the limit writes the order, what was read and the new limit', set.args.domain === 'order_limit' && JSON.stringify(set.args.payload) === '{"order":"harvest","expected":40,"limit":55}', JSON.stringify(set));
check('and the room re-reads it', /OF 55 ACTS\/H/.test(text(w)));
box(w, 'EXPLORE WHEN DRAINED').click(); setStep(w, 'START AT DIFFICULTY', 9);
await press(w, 'SAVE');
set = last(w, 'mcp_config_set');
check('saving settings writes the whole loop with the two changes', set.args.domain === 'loop' && set.args.payload.loop === 'harvest' && set.args.payload.config.auto_explore === true && set.args.payload.config.difficulty_threshold === 9 && set.args.payload.config.refine === true, JSON.stringify(set));
w.__FIX__.mcp_config_set = () => { throw new Error('Transaction limit changed. Refresh Orders.'); };
setStep(w, 'Signing limit, acts per hour', 60); await press(w, 'SAVE LIMIT');
check('a refused save is shown and the button comes back', /TRANSACTION LIMIT CHANGED\. REFRESH ORDERS\./.test(text(w)) && !ctl(w, 'SAVE LIMIT').hasAttribute('aria-disabled'));
await go(w, '#armada/orders/nope');
check('an unknown order says so', /NO SUCH ORDER/.test(text(w)));

w = await open('#armada/orders/raid');
check('raid opened: blocked, with what it runs under', /RAIDBLOCKED/.test(text(w)) && /TARGETS2 PICKED/.test(text(w)) && /POSTUREOPPORTUNIST/.test(text(w)) && /PROTECT MY OWNON/.test(text(w)) && /LIMIT20 ACTS\/H/.test(text(w)), text(w));
check('raiders without a Command Ship are counted, with the way to rebuild', /NO COMMAND SHIP2 · REBUILD LOSSES/.test(text(w)) && last(w, 'mcp_armada_structs').args.filter.hull_group.view === 'command_ships');
check('W-12, W3: the last raid we finished names who it was against, ends in the kit\'s words, and opens its after-action report', /LAST RAIDPLANETKORRIN II2-8840BYVANTA-002AGAINSTCINDER YARDGUILDCWRESULTRAIDER WONORE TAKEN912/.test(text(w)) && ctl(w, 'CINDER YARD').title === 'CINDER YARD · 1-4409' && ctl(w, 'AFTER ACTION').getAttribute('href') === '#lab/history/raid/2-8840' && ctl(w, 'RAIDS').getAttribute('href') === '#armada/raids', text(w));
check('raid links to targets and doctrine', ctl(w, 'TARGETS').getAttribute('href') === '#armada/orders/targets' && ctl(w, 'DOCTRINE').getAttribute('href') === '#armada/orders/doctrine');

{
  /* The Sweep order's own SWEEP NOW keeps the rule of Assets ▸ Sweep: shut with nothing over the line, and says so. */
  const dry = await open('#armada/orders/sweep', { mcp_mass_action: a => ({ mode: a.request.mode, entries: [], skipped: [{ player_id: '1-9021', name: 'Vanta-021', reason: 'low charge' }], total_alpha: 0, to_owner_id: '1-194', roster_age_ms: 4200 }) });
  check('sweep order: with nothing over the line SWEEP NOW is shut and says NOTHING TO SWEEP', !ctl(dry, 'SWEEP NOW') && ctl(dry, 'NOTHING TO SWEEP')?.getAttribute('aria-disabled') === 'true' && calls(dry, 'mcp_mass_action').every(c => c.args.request.mode === 'dry_run'), text(dry).slice(0, 200));
  ctl(dry, 'NOTHING TO SWEEP').click(); await settle(dry, 60);
  check('sweep order: the shut button opens no ticket', !float(dry));
  const unread = await open('#armada/orders/sweep', { mcp_mass_action: () => { throw new Error('roster not read yet'); } });
  check('sweep order: a plan that could not be read leaves SWEEP NOW shut', ctl(unread, 'SWEEP NOW')?.getAttribute('aria-disabled') === 'true');
}
w = await open('#armada/sweep');
check('the old sweep route opens the Sweep order', /ORDERSSWEEPRUNNING/.test(text(w)));
check('sweep order: with a plan over the line SWEEP NOW is open', !ctl(w, 'SWEEP NOW').hasAttribute('aria-disabled'));
await press(w, 'SWEEP NOW');
check('sweep reads a plan first and signs nothing', last(w, 'mcp_mass_action').args.request.mode === 'dry_run' && /FROM2 REPLICANTS/.test(ftext(w)) && /SKIPPED1/.test(ftext(w)), ftext(w));
check('the plan keeps what settings say', JSON.stringify(last(w, 'mcp_mass_action').args.request.args) === '{"keep_reserve":2,"min_send":5,"min_charge":8,"include_bait":false}');
said = await sign(w, 'SWEEP NOW');
const ex = calls(w, 'mcp_mass_action').map(c => c.args.request).filter(r => r.mode === 'execute').at(-1) || {};
check('the ticket signs exactly the plan it showed', ex.mode === 'execute' && ex.plan.length === 2 && ex.plan[0].player_id === '1-9001' && /SWEEP ACCEPTED · 2 SENDS/.test(said), said);

w = await open('#armada/orders/standdown');
check('stand down lists what stops and what keeps its state', /STOPS · 6BUILDSTOPS/.test(text(w)) && /KEEPS ITS STATE · 8HARVESTSTAYSINFUSEHELD/.test(text(w)));
await press(w, 'STAND DOWN'); said = await sign(w, 'STAND DOWN');
check('stand down signs the stand_down scope through the ticket', last(w, 'mcp_orders_hold').args.scope === 'stand_down' && /6 STOOD DOWN/.test(said));
check('afterwards nothing is left to stop', /STOPS · 0NOTHING TO STOP/.test(text(w)) && ctl(w, 'STAND DOWN').hasAttribute('aria-disabled'));

w = await open('#armada/orders/revisions');
check('revisions list every order\'s changes', /HARVESTLIMIT 30 → 40YOU/i.test(text(w)) && /RAIDRIVALS FIRST ONAGENT/i.test(text(w)) && /1–4 OF 4/.test(text(w)));
check('W-10: the selected revision shows the change whole', /SIGNING LIMIT · PER HOUR30 → 40/.test(text(w)) && !/…/.test(text(w)));
await press(w, 'AGENT');
check('the filter narrows to the agent\'s', /1–1 OF 1/.test(text(w)) && !/HARVESTLIMIT/.test(text(w)));
await press(w, 'ALL'); await press(w, 'RESTORE');
check('restore shows the change going back', /40 → 30/.test(ftext(w)));
check('M-17: the restore ticket says what the order covers and may spend; Alpha and power are unpriced, said with a dash', /COVERS8 REPLICANTS/.test(ftext(w)) && /LIMIT40 ACTS\/H/.test(ftext(w)) && /SPENDS CHARGENO/.test(ftext(w)) && /ALPHA—POWER—/.test(ftext(w)), ftext(w));
said = await sign(w, 'RESTORE');
check('restore reverts that revision', JSON.stringify(last(w, 'mcp_orders_revert').args) === '{"rev":12}' && /REVISION 13 WRITTEN/.test(said) && /UNDID LIMIT 30 → 40/i.test(text(w)), said);
await go(w, '#armada/orders/revisions/sweep');
check('revisions of one order', /REVISIONS · SWEEP/.test(text(w)) && last(w, 'mcp_orders_history').args.order === 'sweep' && !!ctl(w, 'REDO'));
w = await open('#armada/orders/revisions', { mcp_orders_history: { revisions: [] } });
check('no revisions: the empty state', /NO REVISIONS YET/.test(text(w)));

w = await open('#armada/orders/targets');
check('targets: Raid\'s picks with ore, score, shield, window and reach', /KORRIN IICINDER YARDCINDER WORKS91281400OPEN4 OF 4PICKED/.test(text(w)) && /PICKED 2OPEN 2ALL 3/.test(text(w)) && calls(w, 'mcp_war_targets')[0].args.filter === 'picked');
check('M-14: the scan\'s own gates are on the screen', /MINIMUM SCORE 40MINIMUM ORE 100SCANNED 2 MIN AGO/.test(text(w)), text(w));
check('M-14: no net column when the scan carries no net figure', !/NET/.test(text(w).split('PLANETOWNER')[1].split('KORRIN II')[0]));
check('M1: a target\'s guild is its name, the id on its title; no agent note is on the page', ctl(w, 'CINDER WORKS').title === 'CINDER WORKS · 0-12' && !/0-12/.test(text(w)) && !/SIMRAID|PASS THEM BACK/.test(text(w)) && calls(w, 'matrix_refs').every(c => c.args.ids.length <= 8), text(w));
check('F7: the selected row is Raid\'s best pick, so there is one lit RAID button and no second act for the same planet', !ctl(w, 'RAID BEST · KORRIN II') && ctl(w, 'RAID KORRIN II').classList.contains('sui-mod-primary') && calls(w, 'mcp_war_targets').some(c => JSON.stringify(c.args) === '{"filter":"picked","page":0,"page_size":1,"sort":"net"}'));
all(w, 'tbody tr', ws(w))[1].click(); await settle(w);
check('M-14, F7: on another row, raid best names the scan\'s first pick beside it; a picked row stays the lit one', !!ctl(w, 'RAID BEST · KORRIN II') && ctl(w, 'RAID BEST · KORRIN II').classList.contains('sui-mod-secondary') && ctl(w, 'RAID 2-8851').classList.contains('sui-mod-primary'));
await press(w, 'RAID BEST · KORRIN II');
check('M-14: raid best is previewed and waits on the ticket', JSON.stringify(last(w, 'mcp_ticket_preview').args) === '{"act":"raid","args":{"planet":"2-8840","raider":"1-9001"}}' && /RAID KORRIN II/.test(ftext(w)) && /TARGETKORRIN II · 2-8840/.test(ftext(w)) && /ORE THERE912/.test(ftext(w)) && !calls(w, 'mcp_ticket_sign').length, ftext(w));
check('M1: the raid ticket names the owner and the guild, ids kept beside the names; a picked target carries no warning', /OWNERCINDER YARD · 1-4409GUILDCINDER WORKS · 0-12/.test(ftext(w)) && !/RAID ORDER/.test(ftext(w)), ftext(w));
await press(w, 'CANCEL', float(w));
all(w, 'tbody tr', ws(w))[0].click(); await settle(w);
check('a target row ends with its doors: the map of that planet and the message icon', all(w, 'td.sx-door .door:not(.sx-planet-door)', ws(w)).length === 2 && all(w, 'td.sx-door .sx-planet-door', ws(w)).length === 2 && all(w, 'td.sx-door .sx-doors', ws(w)).every(d => d.firstChild.classList.contains('sx-planet-door')));
{ /* §6: a target row is a table row (its cells keep their column headings); its control is the planet in its first cell. */
  const tr = all(w, 'tbody tr', ws(w))[0], cell = tr.querySelector('th .ar-pickcell');
  check('§6: target rows carry no role=button; the first cell holds the row\'s own button, pressed on the picked row', all(w, 'tbody tr', ws(w)).every(r => !r.hasAttribute('role') && !r.hasAttribute('tabindex')) && cell.getAttribute('role') === 'button' && cell.getAttribute('aria-pressed') === 'true' && cell.getAttribute('aria-label') === 'Target Korrin II · 2-8840' && tr.getAttribute('aria-current') === 'true' && ws(w).querySelector('.ar-list') !== null);
  all(w, 'tbody tr', ws(w))[1].querySelector('th .ar-pickcell').click(); await settle(w);
  check('§6: the cell\'s button picks its row', all(w, 'tbody tr', ws(w))[1].classList.contains('sx-on') && !!ctl(w, 'RAID 2-8851'));
  all(w, 'tbody tr', ws(w))[0].click(); await settle(w); }
all(w, 'td.sx-door .sx-planet-door', ws(w))[0].click(); await settle(w);
check('a planet opens its map from the door at its row\'s end', JSON.stringify(last(w, 'mcp_raid_view_open').args) === '{"planetId":"2-8840"}');
await press(w, 'CINDER YARD');
check('an owner opens the dossier', w.location.hash === '#lab/dossier/1-4409');
await go(w, '#armada/orders/targets');
await press(w, 'RAID KORRIN II');
check('a raid is previewed for the lead replicant before anything is signed', JSON.stringify(last(w, 'mcp_ticket_preview').args) === '{"act":"raid","args":{"planet":"2-8840","raider":"1-9001"}}' && calls(w, 'mcp_ticket_sign').length === 0 && /SHIELD400 · READY IN 6 MIN/.test(ftext(w)), ftext(w));
said = await sign(w, 'RAID KORRIN II');
check('the ticket signs that raid', JSON.stringify(last(w, 'mcp_ticket_sign').args) === '{"act":"raid","args":{"planet":"2-8840","raider":"1-9001"}}' && /RAID ON KORRIN II SENT/.test(said), said);
await press(w, 'ALL 3');
all(w, 'tbody tr', ws(w))[2].click(); await settle(w);
check('M-14: a target that is not picked says why in its row, never SKIP', /SCORE 31 UNDER 40/.test(all(w, 'tbody tr', ws(w))[2].textContent) && !/SKIP/.test(text(w)), text(w));
check('F7: a row Raid did not pick is not the lit act: its RAID is the quiet button and the best pick is the lit one', ctl(w, 'RAID 2-7102').classList.contains('sui-mod-secondary') && ctl(w, 'RAID BEST · KORRIN II').classList.contains('sui-mod-primary'));
await press(w, 'RAID 2-7102');
check('a refused raid is shown and never reaches the ticket', /RAID 2-7102 NOT SENT · NO RAIDER REACHES WATER/.test(text(w)) && !float(w) && calls(w, 'mcp_ticket_sign').length === 1);
w = await open('#armada/raid/2-5555/1-9003/0');
check('the old raid-review route lands on targets with that planet and lead', /2-5555/.test(text(w)) && /NOT SCANNED/.test(text(w)) && !!ctl(w, 'RAID 2-5555') && all(w, 'input[aria-label="Lead replicant"]')[0].value === '1-9003');
w = await open('#armada/orders/targets', { mcp_war_targets: { rows: [], total: 0, counts: { raidable: 0, picked: 0, window_open: 0 }, gaps: [{ key: 'targets', why: 'Raid has not scored a scan yet' }] } });
check('no targets: the scan\'s own reason', /RAID HAS NOT SCORED A SCAN YET/.test(text(w)));
{ /* The running app's scan (war.rs mcp_war_targets): 400 targets, none picked, 60 windows open. The Console passes no
     simulations, so the answer always carries the note meant for a caller that does (gaps: odds). */
  const NOTE = 'lands first n of 20, Expected ore, Loss and Net come from SimRaid runs (pass them back as sims)';
  const row = (planet, score, x) => Object.assign({ defenders: 10, gate: { blocked_by: 'score ' + Math.round(score) + ' · min 35', picked: false }, guild: '0-5', name: '1-2897', planet, player: '1-2897', reach: { ambit: 'land', of: 28, raiders: 28 }, score, shield: 275, standing: null, stored_ore: 132, window: { kind: 'siege', open: false, words: 'shut · siege' }, sim_seed: planet + '@0' }, x);
  const scan = (rows, counts) => a => ({ at_block: 4124762, counts: counts || { picked: 0, raidable: 400, rivals: 59, window_open: 60 }, gaps: [{ key: 'odds', why: NOTE }], min_ore: 2, min_score: 35, page: 0, page_size: a.page_size, pages: 134, protected_not_listed: 0, rivals_first: true, sim_seed_rule: '‹planet›@‹block_start_raid›',
    rows: a.filter === 'picked' ? [] : a.filter === 'open' ? rows.filter(r => r.window.open) : rows, scanned_at_ms: Date.now() - 60000, sort: a.sort, total: a.filter === 'picked' ? 0 : a.filter === 'open' ? 60 : 400 });
  const open1 = { kind: 'destroyed', open: true, words: 'Command Ship destroyed' };
  /* Fix-first 10: 2-95412 belongs to a member of the player's own guild (0-1); the chain lets it be raided, the lists decide. */
  const live = [row('2-95412', 12, { window: open1, stored_ore: 1, guild: '0-1', name: 'Bolo', player: '1-4384', gate: { blocked_by: 'ore 1 · min 2', picked: false } }), row('2-111136', 30.4, { window: open1 }), row('2-111218', 30.3)];
  const n = await open('#armada/orders/targets', { mcp_war_targets: scan(live) });
  check('fix-first 7: with nothing picked the screen opens on the open windows, says NONE PICKED, and prints no note for agents', /NONE PICKEDMINIMUM SCORE 35/.test(text(n)) && all(n, 'tbody tr', ws(n)).length === 2 && !/SIMRAID|PASS THEM BACK|SIMS\)/.test(text(n))
    && JSON.stringify(calls(n, 'mcp_war_targets').slice(0, 2).map(c => c.args.filter)) === '["picked","open"]', text(n));
  check('fix-first 7: the lit filter is the one shown', all(n, '.sx-chip[aria-current=true]', ws(n)).map(c => c.textContent).join() === 'OPEN 60');
  check('fix-first 10: a member of your own guild is marked YOUR GUILD in the colour of what is yours, the guild\'s name and id on its title', all(n, 'tbody tr', ws(n))[0].dataset.own === '1' && ctl(n, 'YOUR GUILD').title === 'ORBITAL HYDRO · 0-1' && !!ctl(n, 'YOUR GUILD').querySelector('.sui-text-primary') && !ctl(n, 'YOUR GUILD').querySelector('.sui-text-destructive, .sui-text-warning') && !all(n, 'tbody tr', ws(n))[1].dataset.own, all(n, 'tbody tr', ws(n))[0].innerHTML.slice(0, 600));
  check('F7: the selected row is under the minimum ore: its RAID is the quiet button, and there is no RAID BEST with nothing picked', /ORE 1 · MIN 2/.test(all(n, 'tbody tr', ws(n))[0].textContent) && ctl(n, 'RAID 2-95412').classList.contains('sui-mod-secondary') && !all(n, 'a, button', ws(n)).some(b => /RAID BEST/.test(b.textContent)) && !ws(n).querySelector('.sui-screen-btn.sui-mod-primary'), text(n));
  await press(n, 'RAID 2-95412');
  check('F7, fix-first 10: the ticket for that row says Raid did not pick it and why, and that it is your guild', /RAID ORDERNOT PICKED · ORE 1 · MIN 2/.test(ftext(n)) && /GUILDYOUR GUILD · ORBITAL HYDRO/.test(ftext(n)) && /OWNERBOLO · 1-4384/.test(ftext(n)), ftext(n));
  await press(n, 'CANCEL', float(n));
  await press(n, 'PICKED 0');
  check('fix-first 7: PICKED, when pressed, is a clear state and still no agent note', /NONE PICKED/.test(text(n)) && !all(n, 'tbody tr', ws(n)).length && !/SIMRAID|PASS THEM BACK/.test(text(n)) && last(n, 'mcp_war_targets').args.filter !== 'open', text(n));
  await press(n, 'ALL 400');
  check('M-14: on live data every row says its own gate (score 30 · min 35), the minimum is lit', /SCORE 30 · MIN 35/.test(all(n, 'tbody tr', ws(n))[1].textContent) && !/SKIP/.test(text(n)) && /MINIMUM SCORE 35/.test(text(n))
    && all(n, '.sui-text-warning', ws(n)).some(l => l.textContent === 'MINIMUM SCORE 35'), text(n));
  const none = await open('#armada/orders/targets', { mcp_war_targets: scan([], { picked: 0, raidable: 0, rivals: 0, window_open: 0 }) });
  check('fix-first 7: a scan with no targets at all says NONE PICKED, never the note', /NONE PICKED/.test(text(none)) && !/SIMRAID/.test(text(none)) && calls(none, 'mcp_war_targets').filter(c => c.args.page_size > 1).length === 1, text(none));
  const m = await open('#armada/orders/targets', { mcp_war_targets: scan([row('2-111136', 30.4, { net_alpha: 2220, expected_ore: 2340 }), row('2-111218', 30.3)]) });
  await press(m, 'ALL 400');
  check('M-14: a net figure the scan carries is its own column in Alpha', /SCORENETSHIELD/.test(text(m)) && /2,220α/.test(all(m, 'tbody tr', ws(m))[0].textContent) && all(m, 'tbody tr', ws(m))[1].querySelectorAll('td')[4].textContent === '—', text(m)); }

w = await open('#armada/orders/doctrine');
check('doctrine: the version in force and reach by ambit', /DOCTRINEVERSION 7/.test(text(w)) && /SPACE4 OF 41REACH/.test(text(w)) && /WATER0 OF 41BLIND/.test(text(w)) && /NO RAIDER REACHES WATER/.test(text(w)));
check('the rules are the real switches', box(w, 'PROTECT MY OWN').checked && box(w, 'RIVALS FIRST').checked && !box(w, 'HUNT ONLY').checked && box(w, 'REPLICANTS ONLY').checked);
await press(w, 'SAVE VERSION 8');
check('saving nothing says so', /NOTHING CHANGED/.test(text(w)) && !float(w));
box(w, 'PROTECT MY OWN').click(); box(w, 'HUNT ONLY').click(); box(w, 'AGGRESSIVE').click();
await press(w, 'SAVE VERSION 8');
check('the ticket lists each change', /PROTECT MY OWNOFF/.test(ftext(w)) && /POSTUREOPPORTUNIST → AGGRESSIVE/.test(ftext(w)) && /HUNT ONLYOFF → ON/.test(ftext(w)), ftext(w));
await sign(w, 'SAVE');
set = last(w, 'mcp_config_set');
check('doctrine saves protection and the raid loop, with the posture\'s own thresholds', JSON.stringify(last(w, 'mcp_protect_set').args) === '{"protect_own":false}' && set.args.payload.loop === 'raid' && set.args.payload.config.posture === 'aggressive' && set.args.payload.config.min_ore === 25 && set.args.payload.config.hunt_only === true, JSON.stringify(set));
check('and re-reads', !box(w, 'PROTECT MY OWN').checked && box(w, 'AGGRESSIVE').checked);
await go(w, '#armada/orders/doctrine/versions');
check('older versions are listed', /7.*AGENTRIVALS FIRST ON/i.test(text(w)) && /6.*YOUPOSTURE CAUTIOUS → OPPORTUNIST/i.test(text(w)) && /IN FORCE/.test(text(w)));
all(w, 'tbody tr', ws(w))[1].click(); await settle(w);
await press(w, 'RESTORE VERSION 6'); said = await sign(w, 'RESTORE');
check('restoring a version goes through the ticket', JSON.stringify(last(w, 'mcp_doctrine_restore').args) === '{"v":6}' && /VERSION 8 IN FORCE/.test(said));

/* ── Roster ───────────────────────────────────────────────────────────── */
w = await open('#armada/roster');
check('D-05, T-06: the roster counts each behaviour by its own name (DECOY) and who is in trouble, in its own words', /ALL 14PRODUCTIVE 8RAIDER 4DECOY 2IN TROUBLE 5/.test(text(w)) && !/NEEDS YOU|BAIT/.test(text(w)), text(w).slice(0, 200));
check('M-16: a row is the real reading: behaviour, planet, alpha, ore, structs, health, power, state', /VANTA-018PRODUCTIVE2-90186α3613 OF 31WMINE OPEN/.test(text(w)) && /VANTA-021PRODUCTIVE2-9021——0—UNREAD/.test(text(w)) && /VANTA-003RAIDER2-90034\.5α3711 LOST5WIDLE/.test(text(w)), text(w));
check('M-16: health is a bar from the replicant\'s own structs; one with none read is a dash', all(w, 'tbody tr', ws(w))[5].querySelector('.sx-health .sui-progress-bar').getAttribute('aria-label') === 'Health 2 of 3, damaged' && all(w, 'tbody tr', ws(w))[5].querySelector('.sx-health').title === 'DAMAGED · 1 DAMAGED'
  && all(w, 'tbody tr', ws(w))[5].querySelector('.sx-health').textContent === '2 OF 3' && !ws(w).querySelector('.ar-hp')
  && JSON.stringify(last(w, 'mcp_armada_structs').args.filter.hull_group).includes('"view":"owners"') && last(w, 'mcp_armada_structs').args.filter.hull_group.owners.length === 14);
check('M-16: the totals of everything that matches sit under the rows', /TOTAL · 14108\.1α48273 HURT27W/.test(ws(w).querySelector('tfoot').textContent), ws(w).querySelector('tfoot').textContent);
check('T-01: every Alpha amount is the kit\'s one form', all(w, 'tbody tr', ws(w))[0].querySelectorAll('.sx-alpha').length === 1 && all(w, '.sx-alpha', ws(w)).every(n => /^[\d.,KMB]+α$/.test(n.textContent) || n.textContent === '—') && !/Α|ALPHA\d|\dALPHA/.test(text(w).replace('PLANETALPHAORE', '')));
{ /* M-16: headings sort; pressing again turns the order round. */
  const th = k => ws(w).querySelector('th[data-sort=' + k + ']'), first = () => all(w, 'tbody tr', ws(w))[0].textContent;
  th('ore').click(); await settle(w);
  check('M-16: ORE sorts most first', /VANTA-161/.test(first()) && th('ore').getAttribute('aria-sort') === 'descending' && !!th('ore').querySelector('.icon-caret-down'), first());
  th('ore').click(); await settle(w);
  check('M-16: again sorts least first; the unread row stays last', /VANTA-020|VANTA-160/.test(first()) && th('ore').getAttribute('aria-sort') === 'ascending' && /VANTA-021/.test(all(w, 'tbody tr', ws(w))[13].textContent), first());
  th('health').click(); await settle(w);
  check('M-16: STRUCTS sorts by health, the worst hurt first', all(w, 'tbody tr th', ws(w)).slice(0, 4).map(c => c.textContent).join() === 'VANTA-003,VANTA-017,VANTA-019,VANTA-018' && th('health').getAttribute('aria-sort') === 'ascending', all(w, 'tbody tr th', ws(w)).slice(0, 4).map(c => c.textContent).join());
  th('name').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await settle(w);
  check('M-16: a heading sorts from the keyboard', /GILLIAN/.test(first()) && th('name').getAttribute('aria-sort') === 'ascending');
  await press(w, 'IN TROUBLE 5');
  check('M-16: in trouble narrows to the unread, the lost, the damaged and the planetless', /1–5 OF 5/.test(text(w)) && ['VANTA-003', 'VANTA-017', 'VANTA-019', 'VANTA-021', 'VANTA-045'].every(n => text(w).includes(n)), text(w));
  w.location.hash = '#armada/roster/1-194/all/x'; await settle(w, 60);
  await press(w, 'IN TROUBLE 5');
  check('M-16: unsorted, the worst comes first: unread, lost, damaged, no planet', all(w, 'tbody tr th', ws(w)).map(c => c.textContent).join() === 'VANTA-021,VANTA-003,VANTA-017,VANTA-019,VANTA-045', all(w, 'tbody tr th', ws(w)).map(c => c.textContent).join());
  await press(w, 'ALL 14');
  await press(w, '50');
  check('M-16: the page size is the player\'s', ws(w).querySelector('.ar-foot [aria-current=true]').textContent === '50' && /1–14 OF 14/.test(text(w)));
  await press(w, 'FIT'); }
{ /* An app that does not serve the totals yet leaves those columns as dashes. */
  const old = await open('#armada/roster'); old.__ARMADA__.noOwnerTotals = true;
  await go(old, '#armada/roster/1-9001'); await go(old, '#armada/roster');
  check('M-16: no struct totals from the app: dashes, never zeroes', /VANTA-018PRODUCTIVE2-90186α36—1WMINE OPEN/.test(text(old)) && /TOTAL · 14108\.1α482—27W/.test(text(old)) && !/IN TROUBLE 5/.test(text(old)) && /IN TROUBLE 2/.test(text(old)), text(old)); }
check('the battery follows the game\'s five levels', all(w, 'tbody tr', ws(w))[0].querySelectorAll('.sui-battery-chunk.sui-mod-filled').length === 5 && all(w, 'tbody tr', ws(w))[2].querySelectorAll('.sui-battery-chunk.sui-mod-filled').length === 1);
check('a page is what the room shows: every row of it carries the message icon', /1–14 OF 14/.test(text(w)) && all(w, 'td.sx-door .door:not(.sx-planet-door)', ws(w)).length === 14);
check('people rows: a roster row ends with the map of that replicant\'s planet (absent with no planet) and the message door', all(w, 'td.sx-door .sx-planet-door', ws(w)).length === 13 && all(w, 'td.sx-door .sx-planet-door[data-planet="2-9001"]', ws(w)).length === 1 && /^Map of Vanta-001/.test(all(w, 'td.sx-door .sx-planet-door[data-planet="2-9001"]', ws(w))[0].getAttribute('aria-label')), all(w, 'td.sx-door .sx-planet-door', ws(w)).length);
check('a row is one line: the small checkbox, the portrait, the callsign', all(w, 'tbody tr', ws(w)).every(tr => { const c = tr.querySelector('th .ar-who'); return c && c.children.length === 3 && c.children[0].matches('.sui-checkbox-container.ar-pick') && c.children[1].matches('.pp') && c.children[1].style.width === '18px' && c.querySelector('label').textContent === ''; }));
check('a twenty-letter callsign is whole', /GILLIAN-LINDQVISTSONPRODUCTIVE/.test(text(w)));
check('each checkbox names its replicant', all(w, 'input[data-id="1-9044"]')[0].getAttribute('aria-label') === 'Select Gillian-Lindqvistson');
{ /* A short room pages; only that page is built. A portrait is drawn from the row's own attributes. */
  const seen = [];
  w.StructsPfp = { fillPortrait: (node, json) => { seen.push(json); node.append(w.document.createElement('i')); } };
  Object.defineProperty(w.HTMLElement.prototype, 'clientHeight', { configurable: true, get() { return 352; } });
  await go(w, '#armada/roster/1-9001'); await go(w, '#armada/roster');
  check('it pages', /1–12 OF 14/.test(text(w)) && !!ctl(w, 'NEXT') && all(w, 'tbody tr', ws(w)).length === 12);
  check('the portrait is the replicant\'s own', seen.includes('{"head":3,"neck":6,"body":10,"arms":12,"background":2}') && !all(w, 'tbody tr', ws(w)).find(tr => /GILLIAN/.test(tr.textContent)).querySelector('.pp.sx-icon') && all(w, 'tbody .pp.sx-icon', ws(w)).length === 11);
  await press(w, 'SELECT ALL 14');
  check('select all takes every match, not the page; the page shows it', !!ctl(w, 'SET BEHAVIOUR · 14') && all(w, 'tbody tr.sx-on', ws(w)).length === 12 && all(w, 'tbody input:checked', ws(w)).length === 12);
  await press(w, 'NEXT');
  check('the selection holds across pages', /13–14 OF 14/.test(text(w)) && all(w, 'tbody tr.sx-on', ws(w)).length === 2);
  check('M-16: what is selected is a chip in view on every page', !!ctl(w, '14 SELECTED · CLEAR') && !ctl(w, 'SELECT ALL 14'));
  await press(w, '14 SELECTED · CLEAR');
  check('and clears', !ctl(w, 'SET BEHAVIOUR · 14') && !all(w, 'tbody tr.sx-on', ws(w)).length && !!ctl(w, 'SELECT ALL 14'));
  delete w.HTMLElement.prototype.clientHeight; delete w.StructsPfp;
  await go(w, '#armada/roster/1-9001'); await go(w, '#armada/roster');
}
{ /* The real roster is thousands long. */
  const big = await open('#armada/roster', { mcp_roster: () => ({ rows: [{ index: null, player_id: '1-194', name: 'You', role: 'primary' }].concat(Array.from({ length: 3038 }, (_, i) => ({ index: i + 1, player_id: '1-' + (20000 + i), name: 'Row-' + i, role: i % 9 ? 'productive' : 'bait', planet_id: '2-' + (20000 + i), fleet_id: '9-' + (20000 + i), alpha_ualpha: 1e6, ore: 1, load: 1, capacity: 2, structs_load: 1, charge: 3, pfp_attrs: null, err: null }))) }) });
  check('3,038 replicants: one page of rows is built', /1–15 OF 3,038/.test(text(big)) && all(big, 'tbody tr', ws(big)).length === 15, text(big).slice(0, 200));
  check('M-16: and the totals are of all 3,038', /TOTAL · 3,0383,038α3,038/.test(big.document.querySelector('tfoot').textContent), big.document.querySelector('tfoot').textContent);
  await press(big, '100');
  check('M-16: a hundred to a page', /1–100 OF 3,038/.test(text(big)) && all(big, 'tbody tr', ws(big)).length === 100);
}
const find = all(w, 'input[aria-label="Find a replicant"]')[0];
find.value = 'vanta-16'; find.dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w);
check('find narrows by callsign', /1–2 OF 2/.test(text(w)) && /VANTA-160DECOY/.test(text(w)));
check('§4: an unnamed planet of one of ours is its id in the roster (the row says whose it is), "<callsign>\'s planet" on its title; a named one is its name', all(w, 'tbody tr', ws(w)).every(tr => !/'S PLANET/i.test(tr.textContent)) && !!ws(w).querySelector('.ar-place[data-planet="2-9160"]'), text(w).slice(0, 300));
ws(w).querySelector('.ar-place[data-planet="2-9160"]').click(); await settle(w);
check('a planet in the roster opens its map', JSON.stringify(last(w, 'mcp_raid_view_open').args) === '{"planetId":"2-9160"}');
all(w, 'input[data-id="1-9160"]')[0].click(); all(w, 'input[data-id="1-9161"]')[0].click(); await settle(w);
check('selecting offers set behaviour for that many', !!ctl(w, 'SET BEHAVIOUR · 2') && all(w, 'tbody tr.sx-on', ws(w)).length === 2 && w.location.hash === '#armada/roster');
await press(w, 'SET BEHAVIOUR · 2');
check('set behaviour for many: who is selected and what they become', w.location.hash === '#armada/roster/retune' && /2 SELECTEDDECOY2/.test(text(w)) && /BECOMEPRODUCTIVERAIDERDECOYNIGHT RAIDER/.test(text(w)));
check('D13: nothing is picked on arrival: no behaviour is ticked, nothing is previewed, and the act is shut', !all(w, 'input[type=radio]', ws(w)).some(i => i.checked) && !calls(w, 'mcp_behaviour_preview').length && /WHAT CHANGESNO BEHAVIOUR PICKED/.test(text(w)) && ws(w).querySelector('[data-act=set-behaviour]').getAttribute('aria-disabled') === 'true', text(w));
box(w, 'DECOY').click(); await settle(w);
check('D13: picking the behaviour they all hold already changes nothing: it says so and the act stays shut', /BEHAVIOURS UNCHANGED/.test(text(w)) && !calls(w, 'mcp_behaviour_preview').length && ws(w).querySelector('[data-act=set-behaviour]').getAttribute('aria-disabled') === 'true', text(w));
box(w, 'PRODUCTIVE').click(); await settle(w);
check('what changes is the backend\'s preview for those ids', JSON.stringify(last(w, 'mcp_behaviour_preview').args) === '{"ids":["1-9160","1-9161"],"behaviour":"productive"}' && /RAIDERS4 TO 6/.test(text(w)) && /NEEDS2 COMMAND SHIPS/.test(text(w)) && !ws(w).querySelector('[data-act=set-behaviour]').hasAttribute('aria-disabled'), text(w));
box(w, 'RAIDER').click(); await settle(w);
check('M-17: the preview prices what it can: the draw now, the whole build\'s draw from the catalogue, the Alpha on them; the Alpha cost is a dash', /DRAW NOW0WWHOLE BUILD610WALPHA ON THEM40\.5αALPHA COST—/.test(text(w)), text(w));
check('choosing another behaviour previews again', last(w, 'mcp_behaviour_preview').args.behaviour === 'raider');
check('T4: the act has one name, SET BEHAVIOUR, on the link that leads here, the heading, the button and the ticket (never RETUNE)', !/RETUNE/.test(text(w)) && !!ctl(w, 'SET BEHAVIOUR · 2'));
await press(w, 'SET BEHAVIOUR · 2');
check('set behaviour waits on the ticket', /BECOMERAIDER/.test(ftext(w)) && !/RETUNE/.test(ftext(w)) && !calls(w, 'mcp_config_set').length);
check('M-17, W-10: the ticket carries the preview and the knock-on, every value whole', /RAIDERS4 TO 6/.test(ftext(w)) && /NEEDS2 COMMAND SHIPS/.test(ftext(w)) && /DRAW NOW0WWHOLE BUILD610WALPHA ON THEM40\.5αALPHA COST—/.test(ftext(w)) && !/…/.test(ftext(w)) && all(w, '.sx-ticket-value', float(w)).length >= 5, ftext(w));
said = await sign(w, 'SET BEHAVIOUR · 2');
const assigns = calls(w, 'mcp_config_set').map(c => c.args);
check('each replicant is assigned once', assigns.length === 2 && assigns.every(a => a.domain === 'profile' && a.payload.action === 'assign' && a.payload.id === 'raider') && assigns.map(a => a.payload.player).join() === '1-9160,1-9161' && /2 SET TO RAIDER/.test(said), JSON.stringify(assigns));
check('afterwards the selection is spent', /NO REPLICANTS SELECTED/.test(text(w)));
await go(w, '#armada/roster');
check('and the roster re-reads the new behaviour', /RAIDER 6/.test(text(w)));
{ const f = all(w, 'input[aria-label="Find a replicant"]')[0]; f.value = ''; f.dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w); }
all(w, 'input[data-id="1-9001"]')[0].click(); all(w, 'input[data-id="1-9002"]')[0].click(); await settle(w);
all(w, 'tbody tr', ws(w))[3].click(); await settle(w);
check('a row opens its replicant', w.location.hash === '#armada/roster/1-9017');
check('W-01: its own behaviour is set on a route of its own', ctl(w, 'SET BEHAVIOUR').getAttribute('href') === '#armada/roster/retune/1-9017');
await press(w, 'SET BEHAVIOUR');
box(w, 'PRODUCTIVE').click(); await settle(w);
check('W-01: set behaviour from a replicant is for that one, not for the ticks', /VANTA-017RAIDER1/.test(text(w)) && JSON.stringify(last(w, 'mcp_behaviour_preview').args.ids) === '["1-9017"]' && !!ctl(w, 'SET BEHAVIOUR · 1') && ctl(w, 'CANCEL').getAttribute('href') === '#armada/roster/1-9017', text(w));
await go(w, '#armada/roster');
check('W-01: opening a replicant selected nothing: the two ticks are still two, and it is not one of them', !!ctl(w, '2 SELECTED · CLEAR') && !!ctl(w, 'SET BEHAVIOUR · 2') && !all(w, 'input[data-id="1-9017"]')[0].checked && all(w, 'tbody input:checked', ws(w)).length === 2, text(w).slice(-200));

w = await open('#armada/roster/1-9017');
check('a replicant\'s page has the door to that replicant\'s awards', [...w.document.querySelectorAll('#workspace a')].some(a => a.textContent === 'AWARDS' && a.getAttribute('href') === '#lab/dossier/1-9017/awards'));
check('one replicant: who, where, power, alpha', /ROSTERVANTA-017/.test(text(w)) && /PLANETILMAR REACH2-9017FLEET9-9017DRAW5WOWN6WSTATION4-7SHARE5\.0KWOWN \+ SHARE5\.0KW/.test(text(w)) && /ALPHA5\.9α/.test(text(w)), text(w));
check('its structs with ambit and state', /COMMAND SHIPSPACE0 OF 6DESTROYED/.test(text(w)) && /TANKLAND3 OF 4OFFLINE/.test(text(w)) && [...ws(w).querySelectorAll('td .sx-health')].map(h => h.dataset.state).join() === 'destroyed,damaged,full,damaged' && JSON.stringify(last(w, 'mcp_armada_structs').args.filter.hull_group.owners) === '["1-9017"]');
check('L-07, T1: its last acts are in the Console\'s voice: its callsign and the other player\'s name for their ids, DECOY, no quotes or arrows', /COMMAND SHIP DESTROYED BY KESTREL\./i.test(text(w)) && /RAIDER VANTA-017 DISPATCHED TO KORRIN II \(CINDER YARD\) · 273 ORE, STOPPED AT ORE TO DECOY/i.test(text(w)) && !/1-9017|1-4409/.test(text(w).split('LAST ACTS')[1]) && [...w.document.querySelectorAll('#workspace [title]')].some(n => n.title === 'Korrin II · 2-8840') && !/→|'|\bBAIT\b/.test(text(w).split('LAST ACTS')[1]) && last(w, 'mcp_feed_lines').args.subject.id === '1-9017', text(w).split('LAST ACTS')[1]);
check('previous and next walk the roster', ctl(w, 'PREVIOUS').getAttribute('href') === '#armada/roster/1-9003' && ctl(w, 'NEXT').getAttribute('href') === '#armada/roster/1-9018');
await press(w, 'RECALL FLEET');
check('a fleet already home is not moved', /FLEET IS HOME · 2-9017/.test(text(w)) && !float(w));
await press(w, 'DOSSIER');
check('dossier opens the object', w.location.hash === '#lab/dossier/1-9017');
await go(w, '#armada/roster/1-9002');
await press(w, 'RECALL FLEET');
check('D-04: a replicant on a station\'s share shows its draw, the station and the share (never a draw "of 0W")', /DRAW5WSTATION4-7SHARE5\.0KW/.test(text(w)) && !/OF0W|POWER5WOF/.test(text(w)) && ctl(w, '4-7').getAttribute('href') === '#energy/stations/4-7' && JSON.stringify(last(w, 'mcp_player_detail').args) === '{"player":"1-9002"}', text(w));
check('recall shows where the fleet is and where home is', /AT2-8851/.test(ftext(w)) && /HOME2-9002/.test(ftext(w)) && !calls(w, 'terminal_fleet_move').length);
await sign(w, 'RECALL');
check('recall moves that fleet home', JSON.stringify(last(w, 'terminal_fleet_move').args) === '{"player":"1-9002","destination":"2-9002"}');
await go(w, '#armada/roster/1-9045');
check('M-03: a replicant with no planet offers EXPLORE', !!ctl(w, 'EXPLORE') && /NO PLANET/.test(text(w)));
await press(w, 'EXPLORE');
check('M-03: the ticket names the player and what changes; nothing is signed yet', /PLAYERVANTA-045 · 1-9045PLANET NOWNONEBECOMESA NEW PLANET/.test(ftext(w)) && !calls(w, 'terminal_player_explore').length, ftext(w));
check('M-03: signing explores for that player alone', /EXPLORE SUBMITTED FOR 1-9045/.test(await sign(w, 'EXPLORE')) && JSON.stringify(last(w, 'terminal_player_explore').args) === '{"player":"1-9045"}');
await go(w, '#armada/roster/1-9002');
check('M-03: a replicant with a planet has no EXPLORE', !ctl(w, 'EXPLORE'));
await go(w, '#armada/roster/1-9021');
check('an unread replicant shows the read failure and no invented numbers', /NOT READ · PLAYER 1-9021: READ TIMED OUT/.test(text(w)) && /DRAW—/.test(text(w)) && /VANTA-021UNREAD/.test(text(w)) && !/NEEDS YOU/.test(text(w)));
await go(w, '#armada/roster/1-9003');
check('D-04: a station whose share was not read is named, with a dash for the share', /DRAW5WSTATION4-9SHARE—/.test(text(w)), text(w));
{
  /* §9 D-04 on the live shape: 1.9KW of its own and a 7.4KW share, drawing 7.9KW: online, and read against both. */
  const rows = w.__FIX__.mcp_roster().rows.map(r => (r.player_id === '1-9017' ? { ...r, capacity: 1900000, load: 0, structs_load: 7900000 } : r));
  const roster = w.__FIX__.mcp_roster();
  const own = await open('#armada/roster/1-9017', { mcp_roster: () => ({ ...roster, rows }) });
  const capRead = calls(own, 'mcp_player_detail').length;
  const row = k => all(own, '.ln', ws(own)).find(n => n.firstChild && n.firstChild.textContent === k);
  check('§9 D-04: a replicant with capacity of its own reads its draw against own + share, never "OF" its own alone', capRead > 0 && /DRAW7\.9KWOWN1\.9KWSTATION4-7SHARE5\.0KWOWN \+ SHARE6\.9KW/.test(text(own)) && !/DRAW7\.9KWOF/.test(text(own)), text(own));
  check('§9 D-04: a draw over own + share is flagged on both readings', row('DRAW').lastChild.classList.contains('sui-text-warning') && row('OWN + SHARE').lastChild.classList.contains('sui-text-warning'), row('DRAW').outerHTML);
  const ok = await open('#armada/roster/1-9017');
  const okRow = all(ok, '.ln', ws(ok)).find(n => n.firstChild && n.firstChild.textContent === 'DRAW');
  check('§9 D-04: a draw within own + share is not flagged', !!okRow && !okRow.querySelector('.sui-text-warning'), okRow && okRow.outerHTML);
}
await go(w, '#armada/roster/1-7777');
check('a stranger is not a replicant', /NOT ONE OF YOUR REPLICANTS/.test(text(w)));
await go(w, '#armada/roster/1-194/raider/charge');
check('a deck route opens the roster on that behaviour, sorted', /1–4 OF 4/.test(text(w)) && /^.*CALLSIGN.*?VANTA-001.*VANTA-017.*VANTA-002.*VANTA-003/.test(text(w)), text(w));
await go(w, '#armada/station/4-7/affected');
check('old roster-family routes still land on the roster', /CALLSIGNBEHAVIOUR/.test(text(w)));

w = await open('#armada/roster', { mcp_roster: { rows: [{ player_id: '1-194', role: 'primary', name: 'You' }] } });
check('no replicants: the empty state and the way to make one', /NO REPLICANTS YET/.test(text(w)) && ctl(w, 'REPLICATE').getAttribute('href') === '#armada/replicate');
w = await open('#armada/roster', { mcp_roster: () => { throw new Error('Roster cache locked'); } });
check('roster unread: failure with retry', /ROSTER CACHE LOCKED/.test(text(w)) && !!ctl(w, 'TRY AGAIN'));
w = await open('#armada/roster');
w.__ARMADA__.rows[1].name = '<img src=x onerror="window.__pwn=1">';
await go(w, '#armada/roster/1-9001'); await go(w, '#armada/roster');
check('a hostile callsign stays text', !ws(w).querySelector('img') && !w.__pwn && /<IMG SRC=X/.test(text(w)));

/* ── Replicate ────────────────────────────────────────────────────────── */
w = await open('#armada/replicate');
check('replicate: replicants against the ceiling, this round and what binds it, the station\'s power limit, power each', /REPLICANTS14OF 20 CEILINGTHIS ROUND2 MOREBOUND BY POWERPOWER FOR2 MOREON STATION 4-7POWER EACH5\.0KWFLOOR 4\.0KW/.test(text(w)), text(w));
check('M-18: the gates are state: by itself, the queue, hashing (the ceiling and power are the tiles over them)', /REPLICATINGBY ITSELFONQUEUED3HASHING2 OF 4 BUSY/.test(text(w)) && ws(w).querySelector('[data-state]').dataset.state === 'open', text(w));
{ /* W9: every figure is on the screen once. (The button's own words name the limit it is bound by.) */
  const page = text(w).replace(/REPLICATE \d+ · [A-Z ]+ \d+$/, ''), times = k => page.split(k).length - 1;
  check('W9: by itself, queued, power for, power each, the floor and the ceiling are each printed once', ['BY ITSELF', 'QUEUED', 'POWER FOR', 'POWER EACH', 'FLOOR', 'OF 20 CEILING', 'EACH AFTER QUEUE'].every(k => times(k) === 1) && !/EACH NOW/.test(page), ['BY ITSELF', 'QUEUED', 'POWER FOR', 'POWER EACH', 'FLOOR', 'CEILING'].map(k => k + ' ' + times(k)).join(' · '));
  check('W9: with a ceiling the button changes it; D8: the power limit names the station it is read from', !!ctl(w, 'CHANGE CEILING') && !ctl(w, 'RAISE CEILING') && /POWER FOR2 MOREON STATION 4-7/.test(text(w)) && !/ROOM/.test(text(w))); }
check('D-20: the button carries the limit that binds this round', !!ctl(w, 'REPLICATE 2 · POWER FOR 2'));
{ /* The running app's answer: a round takes five, the substation has power for thousands. */
  const real = await open('#armada/replicate', { terminal_replication: () => ({ births_24h: 0, config: { ceiling: 0, dry_run: false, enabled: false, interval_secs: 300, max_per_round: 5, min_share_mw: 4000000, weights: {} }, enabled: false,
    energy: { after_queue_mw: null, connection_capacity_mw: 7375615, connection_count: 5078, connection_max_mw: 0, min_share_mw: 4000000, queue: 0, substation_id: '4-1', supportable_more: 4285 },
    held: { n: 0, reason: null }, incubating: [], last_request: null, max_per_round: 5, next_round_ms: null, order_held: false, queue: 0, replicants: 3038, room: 1, room_now: 5, room_reason: null, running: false, snapshots: [{ id: 'productive', n: 2671, weight: 60 }] }) });
  check('the round limit and the power limit are named apart; D8: the power limit is the station\'s', /THIS ROUND5 MOREROUND LIMIT/.test(text(real)) && /POWER FOR4,285MORE · ON STATION 4-1/.test(text(real)) && !/ROOM/.test(text(real)), text(real));
  check('D-20: with power for thousands, the round is what binds, and the button says so', !!ctl(real, 'REPLICATE 5 · THIS ROUND 5'), text(real).slice(-120));
  check('D-09, W9: no ceiling is said once (NO CEILING), and the button sets one: there is nothing to raise', /REPLICANTS3,038NO CEILING/.test(text(real)) && !/OF 0|CEILINGNONE|RAISE CEILING/.test(text(real)) && text(real).split('CEILING').length - 1 === 2 && ctl(real, 'SET CEILING').getAttribute('href') === '#armada/replicate/ceiling', text(real));
  const gate = k => all(real, '[data-state] .col', ws(real)).find(c => c.firstChild.textContent === k).lastChild, tile = k => all(real, '[data-limits] .sx-stat', ws(real)).find(c => c.firstChild.textContent === k);
  check('M-18: nothing is being born and the screen says why, as state: by itself OFF with nothing queued; the ceiling, power and hashing are not the cause', ws(real).querySelector('[data-state]').dataset.state === 'stopped' && ws(real).querySelector('[data-state]').dataset.why === 'BY ITSELF,QUEUED' && /NOT REPLICATINGBY ITSELFOFFQUEUED0HASHING/.test(text(real))
    && gate('BY ITSELF').classList.contains('sui-text-warning') && gate('QUEUED').classList.contains('sui-text-warning') && !tile('REPLICANTS').querySelector('.sui-text-warning') && !tile('POWER FOR').querySelector('.sui-text-warning'), text(real));
  check('M12: Replicate that is off (not held) has its own switch here, and no RESUME', !!ctl(real, 'TURN ON') && ctl(real, 'TURN ON').classList.contains('sui-mod-primary') && !ctl(real, 'RESUME'));
  check('D-08: one behaviour holding everything stands at quota', /PRODUCTIVE2,671 · 100%100%AT QUOTA/.test(text(real)), text(real));
}
{ /* D-08 on the live mix: weights 25 / 60 / 15 / 1 / 1. */
  const mix = await open('#armada/replicate', { terminal_replication: () => ({ births_24h: 0, config: { ceiling: 3038, dry_run: false, enabled: true, interval_secs: 300, max_per_round: 5, min_share_mw: 4000000, weights: {} }, enabled: true,
    energy: { after_queue_mw: null, connection_capacity_mw: 7375615, connection_count: 5078, connection_max_mw: 0, min_share_mw: 4000000, queue: 0, substation_id: '4-1', supportable_more: 0 },
    hashing: { cpu_1m: 0.9, max_concurrent: 12, pending: 40, running: 12, saturated: true, workers: 4 }, held: { n: 3, reason: 'ceiling' }, incubating: [], max_per_round: 5, next_round_ms: null, order_held: false, queue: 3, replicants: 3038, room: 0, room_now: 0, room_reason: 'ceiling', running: false,
    snapshots: [{ id: 'bait', n: 324, weight: 25 }, { id: 'productive', n: 2671, weight: 60 }, { id: 'raider', n: 28, weight: 15 }, { id: 'carrion', n: 0, weight: 1 }, { id: 'droidsh-lean-v1', n: 1, weight: 1 }] }) });
  const rows = all(mix, 'tbody tr', ws(mix)).map(tr => all(mix, 'th, td', tr).map(c => c.textContent));
  check('D-08: shares are whole percents that sum to 100', rows.reduce((n, r) => n + parseInt(r[2], 10), 0) === 100 && rows.map(r => r[2]).join() === '24%,59%,15%,1%,1%', rows.map(r => r[2]).join());
  check('D-08: PRODUCTIVE at 88% of the roster against a 59% share is OVER, not at quota', rows[1].join('|') === 'PRODUCTIVE|2,671 · 88%|59%|OVER 892' && rows[0].join('|') === 'DECOY|324 · 11%|24%|UNDER 417' && rows[2][3] === 'UNDER 417' && !rows.some(r => r[3] === 'AT QUOTA'), JSON.stringify(rows));
  check('T-06: a behaviour is called by its profile\'s own name, or its id when the profile is not there', rows[0][0] === 'DECOY' && rows[3][0] === 'CARRION', rows.map(r => r[0]).join());
  check('M-18: every gate that stops births is lit: the ceiling, power, hashing', /NOT REPLICATING/.test(text(mix)) && mix.document.querySelector('[data-state]').dataset.why === 'CEILING,POWER FOR,HASHING' && all(mix, '[data-state] .col', ws(mix)).find(c => c.firstChild.textContent === 'HASHING').lastChild.classList.contains('sui-text-warning')
    && ['REPLICANTS', 'POWER FOR'].every(k => all(mix, '[data-limits] .sx-stat', ws(mix)).find(c => c.firstChild.textContent === k).querySelector('.sui-text-warning'))
    && /REPLICANTS3,038OF 3,038 CEILING/.test(text(mix)) && /POWER FOR0 MOREON STATION 4-1/.test(text(mix)) && /HASHINGFULL/.test(text(mix)) && !!ctl(mix, 'REPLICATE 1 · CEILING 0'), text(mix));
}
check('quotas by behaviour: now, its part of the roster, its share, where it stands', /PRODUCTIVE8 · 57%60%AT QUOTA/.test(text(w)) && /DECOY2 · 14%10%OVER 1/.test(text(w)) && /NIGHT RAIDER0 · 0%OFF—/.test(text(w)), text(w));
check('who is incubating, the queue and what waits (T-03: one way to write time)', /IN PROGRESS · 1VANTA-183 · RAIDER2 MIN/.test(text(w)) && /QUEUED3/.test(text(w)) && /WAITING2 · POWER/.test(text(w)) && /NEXT ROUND42 S/.test(text(w)) && /BORN · 24 H6/.test(text(w)) && !/0:42|24H/.test(text(w)), text(w));
check('power each now, its floor, and each after the queue', /POWER EACH5\.0KWFLOOR 4\.0KW/.test(text(w)) && /EACH AFTER QUEUE4\.2KW/.test(text(w)));
await press(w, 'REPLICATE 2 · POWER FOR 2');
check('replicate waits on the ticket', /BIRTHS2/.test(ftext(w)) && !calls(w, 'mcp_queue_replication').length);
check('M-17: the ticket prices the births in power; no reading prices them in Alpha', /POWER FOR2ALREADY QUEUED3POWER EACH5\.0KWEACH AFTER QUEUE4\.2KWPOWER FOR2 MOREALPHA—/.test(ftext(w)), ftext(w));
said = await sign(w, 'REPLICATE 2');
let req = last(w, 'mcp_queue_replication').args.request;
check('replicate queues that many for the acting player', req.operator === '1-194' && req.count === 2 && req.dry_run === false && /^[0-9a-f-]{36}$/.test(req.request_id) && /2 QUEUED/.test(said), JSON.stringify(req));
check('and the queue is read again', /QUEUED5/.test(text(w)));
await press(w, 'HOLD'); await sign(w, 'HOLD');
check('holding Replicate from here holds that order', JSON.stringify(last(w, 'mcp_orders_hold').args) === '{"scope":{"ids":["replicate"]}}' && /REPLICATE IS HELD/.test(text(w)) && ctl(w, 'REPLICATE 2 · POWER FOR 2').hasAttribute('aria-disabled') && !!ctl(w, 'RESUME') && /NOT REPLICATINGORDERHELD/.test(text(w)));
w = await open('#armada/replicate', { mcp_queue_replication: () => { throw new Error('The Replicate Order is held. Resume it before adding births.'); } });
setStep(w, 'How many to replicate', 7);
check('the count is the player\'s', !!ctl(w, 'REPLICATE 7 · POWER FOR 2'));
await press(w, 'REPLICATE 7 · POWER FOR 2'); await press(w, 'REPLICATE 7', float(w));
check('a refusal stays on the ticket in the backend\'s words', /THE REPLICATE ORDER IS HELD\. RESUME IT BEFORE ADDING BIRTHS\./.test(ftext(w)) && !ctl(w, 'DONE', float(w)));
{ /* M12: the switch. Replicate off with no hold on it (the review's account) is turned on here, through the ticket. */
  const r = await open('#armada/replicate');
  r.__ARMADA__.replication.config.enabled = false; r.__ARMADA__.replication.enabled = false;
  Object.assign(r.__ARMADA__.orders.find(o => o.id === 'replicate'), { on: false, state: 'holding' });
  await go(r, '#armada/roster'); await go(r, '#armada/replicate');
  check('M12: off, the screen says so and offers TURN ON beside the ceiling', /BY ITSELFOFF/.test(text(r)) && !!ctl(r, 'TURN ON') && !ctl(r, 'HOLD') && !ctl(r, 'RESUME'), text(r).slice(-200));
  await press(r, 'TURN ON');
  check('M12: the ticket says what turns on and under which limits; nothing is written yet', /TURN REPLICATE ON/.test(ftext(r)) && /BY ITSELFOFF → ON/.test(ftext(r)) && /CEILING20/.test(ftext(r)) && /EACH ROUNDUP TO 5/.test(ftext(r)) && /A ROUND EVERY5 MIN/.test(ftext(r)) && /POWER FOR2 MORE · STATION 4-7/.test(ftext(r)) && !calls(r, 'mcp_config_set').length, ftext(r));
  const said2 = await sign(r, 'TURN ON'), set = last(r, 'mcp_config_set').args;
  check('M12: signing writes the loop\'s whole config with the switch alone changed', set.domain === 'loop' && set.payload.loop === 'replicate' && JSON.stringify(set.payload.config) === '{"ceiling":20,"max_per_round":5,"interval_secs":300,"min_share_mw":4000000,"enabled":true,"dry_run":false,"weights":{}}' && /REPLICATE BY ITSELF ON/.test(said2), JSON.stringify(set));
  check('M12: and the screen re-reads it on, with the way to turn it off', /BY ITSELFON/.test(text(r)) && !!ctl(r, 'TURN OFF') && ctl(r, 'TURN OFF').classList.contains('sui-mod-secondary'), text(r).slice(-200));
  await press(r, 'HOLD'); await sign(r, 'HOLD');
  check('M12: a held Replicate is resumed, not switched', !ctl(r, 'TURN ON') && !ctl(r, 'TURN OFF') && !!ctl(r, 'RESUME')); }
w = await open('#armada/replication/queue');
check('the old replication route is the same screen', /REPLICANTS14OF 20 CEILING/.test(text(w)) && w.document.querySelector('.sui-screen-nav-item.sui-mod-active').textContent === 'REPLICATE');
w = await open('#armada/replicate', { terminal_replication: () => { throw new Error('Device unavailable'); } });
check('replication unread: failure with retry', /DEVICE UNAVAILABLE/.test(text(w)) && !!ctl(w, 'TRY AGAIN'));

w = await open('#armada/replicate/ceiling');
check('ceiling: now, replicants, what it takes', /NOW20REPLICANTS14/.test(text(w)) && /MORE REPLICANTS6/.test(text(w)) && /POWER FOR2 MORE/.test(text(w)) && /POWER RUNS OUT AT 16/.test(text(w)));
check('nothing to save until it changes', ctl(w, 'RAISE TO 20').hasAttribute('aria-disabled'));
setStep(w, 'New ceiling', 24);
check('the new ceiling re-counts', /MORE REPLICANTS10/.test(text(w)) && /ROUNDS2/.test(text(w)));
await press(w, 'RAISE TO 24'); await sign(w, 'SET 24');
set = last(w, 'mcp_config_set');
check('raising writes the four limits against what was read', set.args.domain === 'replication_limits' && set.args.payload.operator === '1-194' && JSON.stringify(set.args.payload.expected) === '{"ceiling":20,"max_per_round":5,"interval_secs":300,"min_share_mw":4000000}' && set.args.payload.limits.ceiling === 24 && set.args.payload.limits.max_per_round === 5, JSON.stringify(set));
check('and the ceiling is read again', /NOW24/.test(text(w)));

/* ── Behaviours ───────────────────────────────────────────────────────── */
w = await open('#armada/behaviours');
const sect = (w, tag) => all(w, '.sx-sec', ws(w)).find(n => n.firstChild.textContent.startsWith(tag));
check('behaviours: yours and the built-ins, each with how many run it', /YOURSNIGHT RAIDER0BUILT-INPRODUCTIVE8RAIDER4DECOY2ALL14NEW BEHAVIOUR/.test(ws(w).querySelector('[data-list=behaviours]').textContent), ws(w).querySelector('[data-list=behaviours]').textContent);
check('the heading names the behaviour and says what it is', /PRODUCTIVEBUILT-IN · 8 REPLICANTS/.test(ws(w).querySelector('[data-acts=behaviour]').textContent));
check('L-01: every build is named whole, under where it goes', /BUILDS · 3/.test(sect(w, 'BUILDS').textContent) && /FLEET.*COMMAND SHIP×1PLANET.*ORE EXTRACTOR×1ORE REFINERY×1/.test(sect(w, 'BUILDS').textContent) && !/…/.test(text(w)), sect(w, 'BUILDS').textContent);
check('each ambit says how many of its slots are taken', ws(w).querySelector('[data-slots=planet]').textContent === 'PLANET0/40/42/40/4', ws(w).querySelector('[data-slots=planet]').textContent);
check('a built-in is read, not edited: no switches, no fields but its replicate weight', !all(w, 'input[type=checkbox]', ws(w)).length && all(w, 'input', ws(w)).map(i => i.getAttribute('aria-label')).join() === 'Replicate weight' && !all(w, 'a', ws(w)).some(x => /^(One more|One fewer|Remove) /.test(x.getAttribute('aria-label') || '')) && /RAIDOFFREFINEON/.test(sect(w, 'DOES').textContent) && !ctl(w, 'REVERT') && !ctl(w, 'ADD A STRUCT'), all(w, 'input', ws(w)).map(i => i.getAttribute('aria-label')).join());
check('it is changed by taking a copy', ctl(w, 'COPY TO EDIT').getAttribute('href') === '#armada/behaviours/productive/copy' && ctl(w, 'SAVE TO 8').hidden);
setStep(w, 'Replicate weight', 9); await settle(w);
check('T6: its replicate weight is the one thing saved to it, and the button says so: SAVE WEIGHT, never SAVE TO 8 (the eight are not changed)', /CHANGED · 1/.test(text(w)) && !ctl(w, 'SAVE TO 8') && !ctl(w, 'SAVE WEIGHT').hidden && !ctl(w, 'SAVE WEIGHT').hasAttribute('aria-disabled'));
await press(w, 'COPY TO EDIT');
check('M-19: the copy is titled as one, with a name to give and everything open to change', /NEW BEHAVIOURCOPY OF PRODUCTIVE/.test(text(w)) && !!fld(w, 'New behaviour name') && !fld(w, 'New behaviour id') && !fld(w, 'Replicate weight') && all(w, 'input[type=checkbox]', ws(w)).length === 5 && ctl(w, 'CANCEL').getAttribute('href') === '#armada/behaviours/productive' && !ctl(w, 'NEW BEHAVIOUR'));
await press(w, 'SAVE AS NEW');
check('M-19: it needs its name', /A NEW BEHAVIOUR NEEDS A NAME/.test(text(w)) && !float(w));
{ const f = fld(w, 'New behaviour name'); f.value = 'Miner Raider!'; f.dispatchEvent(new w.Event('input', { bubbles: true })); }
box(w, 'RAID').click(); await settle(w);
/* Builds: add by ambit, count, remove; the chain's limits hold. */
await press(w, 'ADD A STRUCT');
const adder = (w, label) => all(w, '.ar-beh-add', ws(w)).find(x => x.getAttribute('aria-label') === label);
const named = (w, label) => all(w, 'a', ws(w)).find(x => x.getAttribute('aria-label') === label);
const build = (w, k) => ws(w).querySelector('[data-build="' + k + '"]');
check('what can be added is listed by where it goes, with the ambits it can take', /FLEETCOMMAND SHIPINTERCEPTORSTARFIGHTERSUBMERSIBLETANKPLANETORE EXTRACTORORE REFINERY/.test(sect(w, 'BUILDS').textContent) && !!adder(w, 'Add TANK, land') && !adder(w, 'Add TANK, space'), sect(w, 'BUILDS').textContent);
check('a struct there is one of cannot be added twice', adder(w, 'Add COMMAND SHIP, air').hasAttribute('aria-disabled') && adder(w, 'Add ORE EXTRACTOR, water').hasAttribute('aria-disabled'));
adder(w, 'Add TANK, land').click(); await settle(w); adder(w, 'Add TANK, land').click(); await settle(w);
check('adding puts it in the builds and counts its slots', /BUILDS · 5/.test(sect(w, 'BUILDS').textContent) && /TANK×2MORELESS/.test(build(w, 'fleet|land|Tank').textContent) && ws(w).querySelector('[data-slots=fleet]').textContent === 'FLEET1/40/42/40/4', ws(w).querySelector('[data-slots=fleet]').textContent);
for (let i = 0; i < 5; i++) { named(w, 'One more TANK, land').click(); await settle(w); }
check('an ambit never takes more than its slots', /TANK×4/.test(build(w, 'fleet|land|Tank').textContent) && named(w, 'One more TANK, land').hasAttribute('aria-disabled') && adder(w, 'Add TANK, land').hasAttribute('aria-disabled'), build(w, 'fleet|land|Tank').textContent);
check('one of a kind takes no more', named(w, 'One more COMMAND SHIP, space').hasAttribute('aria-disabled') && !!named(w, 'Remove COMMAND SHIP, space'));
for (let i = 0; i < 2; i++) { named(w, 'One fewer TANK, land').click(); await settle(w); }
named(w, 'Remove ORE REFINERY, land').click(); await settle(w);
check('a build is removed', !build(w, 'planet|land|Ore Refinery') && /TANK×2/.test(build(w, 'fleet|land|Tank').textContent) && /BUILDS · 4/.test(sect(w, 'BUILDS').textContent));
await press(w, 'SAVE AS NEW');
check('M-19: the ticket names the new behaviour, what it copies and every change', /BEHAVIOURMINER RAIDER!COPY OFPRODUCTIVEREPLICANTS0RAIDOFF → ON/.test(ftext(w)) && /TANK · LAND— → ×2/.test(ftext(w)) && /ORE REFINERY · LAND×1 → —/.test(ftext(w)), ftext(w));
await sign(w, 'SAVE COPY');
set = last(w, 'mcp_config_set');
check('the copy is saved as a new behaviour, its id made from its name', set.args.payload.action === 'save' && set.args.payload.id === 'miner-raider' && set.args.payload.profile.label === 'Miner Raider!' && set.args.payload.profile.capabilities.raids === true && set.args.payload.profile.loadout.length === 3
  && set.args.payload.profile.loadout.some(b => b.type_name === 'Tank' && b.ambit === 'land' && b.target === 'fleet' && b.want === 2) && w.__ARMADA__.profiles.find(p => p.id === 'productive').loadout.length === 3, JSON.stringify(set.args.payload).slice(0, 300));
check('and it is opened, in the list under yours', w.location.hash === '#armada/behaviours/miner-raider' && /YOURSNIGHT RAIDER0MINER RAIDER!0BUILT-IN/.test(ws(w).querySelector('[data-list=behaviours]').textContent) && /MINER RAIDER!YOURS · 0 REPLICANTS/.test(text(w)), w.location.hash + text(w).slice(0, 200));
await go(w, '#armada/behaviour/night-raider');
check('the old behaviour route opens that behaviour, open to change', /NIGHT RAIDERYOURS · 0 REPLICANTS/.test(text(w)) && fld(w, 'Variation').value === '1.5' && fld(w, 'Mistakes, percent').value === '5' && /SUBMERSIBLE×2MORELESS/.test(build(w, 'fleet|water|Submersible').textContent) && fld(w, 'Behaviour name').value === 'Night Raider' && !!ctl(w, 'REVERT') && !ctl(w, 'COPY TO EDIT') && ctl(w, 'NEW BEHAVIOUR').getAttribute('href') === '#armada/behaviours/night-raider/copy');
{ const v = sect(w, 'VARIANCE'), t = v.textContent;
  check('variation and mistakes are each shown once: a field with its bar', t.split('VARIATION').length === 2 && t.split('MISTAKES').length === 2 && all(w, '.sui-progress-bar', v).length === 2 && all(w, 'input', v).length === 4
    && all(w, '.sui-progress-bar', v).map(b => b.getAttribute('aria-label')).join() === '30%,5%', t + all(w, '.sui-progress-bar', v).map(b => b.getAttribute('aria-label')).join()); }
setStep(w, 'Mistakes, percent', 12); setStep(w, 'Replicate weight', 4); named(w, 'One more, Guards on the blocker').click(); named(w, 'One more, Guards on the blocker').click(); box(w, 'SWEEP').click();
{ const f = fld(w, 'Behaviour name'); f.value = 'Night Owl'; f.dispatchEvent(new w.Event('input', { bubbles: true })); }
await settle(w);
check('five changes are counted', /CHANGED · 5/.test(text(w)) && fld(w, 'Mistakes, percent').value === '12' && all(w, '.sui-progress-bar', ws(w)).some(b => b.getAttribute('aria-label') === '12%'), text(w).slice(0, 200));
await press(w, 'SAVE TO 0');
check('the ticket lists them', /NAMENIGHT RAIDER → NIGHT OWL/.test(ftext(w)) && /SWEEPON → OFF/.test(ftext(w)) && /MISTAKES %5 → 12/.test(ftext(w)) && /GUARDS · BLOCKER\d+ → 3/.test(ftext(w)) && /REPLICATE WEIGHT0 → 4/.test(ftext(w)), ftext(w));
await sign(w, 'SAVE TO 0');
const writes = calls(w, 'mcp_config_set').slice(-2).map(c => c.args.payload);
check('the behaviour and its replicate weight are both written', writes[0].action === 'save' && writes[0].id === 'night-raider' && writes[0].profile.label === 'Night Owl' && writes[0].profile.temperament.mistake_rate === 0.12 && writes[0].profile.defence.guards_on_blocker === 3 && writes[0].profile.capabilities.sweeps_alpha === false && writes[1].action === 'weight' && writes[1].weight === 4, JSON.stringify(writes).slice(0, 300));
check('and read again', fld(w, 'Mistakes, percent').value === '12' && ctl(w, 'SAVE TO 0').hasAttribute('aria-disabled') && /NIGHT OWLYOURS/.test(text(w)));
{ const take = () => all(w, 'a', ws(w)).find(x => /^(Remove|One fewer) /.test(x.getAttribute('aria-label') || '')); let guard = 0; while (take() && guard++ < 20) { take().click(); await settle(w); } }
await press(w, 'SAVE TO 0');
check('a behaviour that builds nothing is not saved', /A BEHAVIOUR BUILDS AT LEAST ONE STRUCT/.test(text(w)) && !float(w));
await go(w, '#armada/behaviours/none-such');
check('an unknown behaviour says so', /NO SUCH BEHAVIOUR/.test(text(w)));
w = await open('#armada/behaviours');
setStep(w, 'Replicate weight', 9);
w.__FIX__.mcp_config_set = () => { throw new Error('profile weight: disk full'); };
await press(w, 'SAVE WEIGHT'); check('T6: the weight\'s ticket says the replicants are unchanged', /REPLICANTS NOW8 · UNCHANGED/.test(ftext(w)) && /REPLICATE WEIGHT6 → 9/.test(ftext(w)), ftext(w)); await press(w, 'SAVE WEIGHT', float(w));
check('a refused behaviour save stays on the ticket', /PROFILE WEIGHT: DISK FULL/.test(ftext(w)));

/* ── Raids ────────────────────────────────────────────────────────────── */
w = await open('#armada/raids');
check('M1: raids on us and by us, strangers left out; the raider is named, with their guild\'s tag, the id on the title', /ON US · 1OYMOP MAJORKESTRELKST/.test(text(w).replace('PLANETRAIDERSHIELDSINCESTATE', '')) && ctl(w, 'KESTREL').title === 'KESTREL · 1-88' && /BY US · 1/.test(text(w)) && !/2-3000/.test(text(w)), text(w));
check('our raid names its replicant and whether the proof is being worked', /2-8851VANTA-002WORKING/.test(text(w)));
check('T4: a raid\'s state is the kit\'s words on every screen (RAID UNDER WAY, never the chain\'s ONGOING)', /RAID UNDER WAY/.test(text(w)) && !/ONGOING/.test(text(w)));
check('the day\'s tally is counted from finished raids', /24 HOURS · YOU AND YOUR REPLICANTSWON1LOST1ORE TAKEN912ORE LOST212/.test(text(w)));
// Planets by name (owner 2026-12-12): the NAME is the text, the id stays on the title and the accessible name (beside it where there is room); an unnamed planet is its id.
{
  const pl = [...w.document.querySelectorAll('.sx-place[data-planet="2-223"]')], row = pl.find(n => n.closest('td, th')), kv = pl.find(n => !n.closest('td, th'));
  check('PLANETS: a raid row says the planet by its name, the id on its title and in its accessible name; it still opens the map', !!row && row.textContent === 'OYMOP MAJOR' && row.title === 'Oymop Major · 2-223' && row.getAttribute('aria-label') === 'Oymop Major, planet 2-223' && row.closest('.ar-pickcell').getAttribute('aria-label') === 'Raid on Oymop Major · 2-223', row && row.outerHTML);
  check('PLANETS: with room (the selected raid\'s card) the id sits beside the name in the hint tone', !!kv && kv.textContent === 'OYMOP MAJOR2-223' && !!kv.querySelector('.sx-place-id.sui-text-hint') && /OYMOP MAJOR · 2-223/.test(text(w)), kv && kv.outerHTML);
  const bare = w.document.querySelector('.sx-place[data-planet="2-8851"]');
  check('PLANETS: a planet with no name is its id, as before', !!bare && bare.textContent === '2-8851' && bare.dataset.named === '', bare && bare.outerHTML);
  check('PLANETS: the names were read once, in one batch, from mcp_planet_names', calls(w, 'mcp_planet_names').length >= 1 && calls(w, 'mcp_planet_names').every(c => Array.isArray(c.args.ids) && c.args.ids.every(i => /^2-\d+$/.test(i))), JSON.stringify(calls(w, 'mcp_planet_names').map(c => c.args)).slice(0, 300));
}
check('the selected raid is read from the planet', /PLANETOYMOP MAJOR2-223OWNERYOUBYKESTRELKSTSTATERAID UNDER WAYSHIELD620ORE120DEFENDERS2ATTACKERS1/.test(text(w)) && JSON.stringify(last(w, 'mcp_raid_state').args) === '{"planetId":"2-223"}');
check('raid rows carry the map door and the message icon', all(w, 'td.sx-door .door:not(.sx-planet-door)', ws(w)).length >= 2 && all(w, 'td.sx-door .sx-planet-door', ws(w)).length >= 2);
{ /* W-12, M-13: our finished raids, newest first, each with who it was against and its planet's map. */
  const fin = all(w, '.sx-sec', ws(w)).find(n => /^FINISHED/.test(n.firstChild.textContent)), rows = all(w, 'tbody tr', fin).map(tr => all(w, 'th, td', tr).map(c => c.textContent));
  check('W-12, M1: finished raids are listed with result, planet, which of ours, the opponent by name with their guild, and the ore taken', /^FINISHED · 3/.test(fin.textContent) && rows.map(r => r.slice(1, 6).join('|')).join(' / ') === 'RAIDER WON|KORRIN II|VANTA-002|CINDER YARDCW|912 / DEFENDER WON|2-7102|VANTA-001|DOCKSIDE|0 / RAIDER WON|2-9019|VANTA-019|KESTRELKST|212' && !/1-4409|1-5120|1-88\b/.test(fin.textContent) && all(w, 'td.sx-door .sx-planet-door', fin).length === 3 && all(w, 'td.sx-door [aria-label^="Message "]', fin).length === 3, JSON.stringify(rows));
  check('D3: the finished count says whose raids it counts, among how many the reading names, and since when', /FINISHED · 3YOU AND YOUR REPLICANTS · AMONG THE GALAXY\'S NEWEST 6 RAIDS · SINCE [A-Z]{3} \d+ENDED/.test(fin.textContent), fin.textContent.slice(0, 160));
  check('T6: ore taken in a raid is ORE TAKEN, the one phrase', all(w, 'th', fin).some(h => h.textContent === 'ORE TAKEN') && !/ORE TOOK|ORE WE TOOK/.test(text(w)));
  check('L2: every finished row carries its date, today\'s too', rows.every(r => /^[A-Z]{3} \d{1,2} \d\d:\d\d$/.test(r[0])), rows.map(r => r[0]).join());
  check('M-13: a live raid\'s card opens with who raids whom', ws(w).querySelector('[data-headline]').textContent === 'KESTREL RAIDS YOU');
  { /* W3: a finished raid is not restated in a side panel. Its row opens the after-action report (Intel ▸ History),
       the list keeps the whole room, and nothing is cut to make way. */
    const first = all(w, 'tbody tr', fin)[0], link = first.querySelector('th a');
    check('W3: the newest finished raid on a planet opens its after-action report from its own row', link.getAttribute('href') === '#lab/history/raid/2-8840' && /^After action, Korrin II · 2-8840, /.test(link.getAttribute('aria-label')) && all(w, 'tbody tr', fin).every(tr => !tr.hasAttribute('role')));
    first.click(); await settle(w);
    check('W3: pressing a finished row opens no side panel: the live raid\'s card is the only one', ws(w).querySelectorAll('[data-side]').length === 1 && ws(w).querySelector('[data-headline]').textContent === 'KESTREL RAIDS YOU');
    check('W3: the side panel has a close of its own, and closing gives the list the room', !!ctl(w, 'CLOSE') && ctl(w, 'CLOSE').getAttribute('aria-label') === 'Close OYMOP MAJOR · 2-223');
    await press(w, 'CLOSE');
    check('W3: closed, there is no panel and no two-column squeeze', !ws(w).querySelector('[data-side]') && !ws(w).querySelector('.sx-grid[data-cols=own]') && /FINISHED · 3/.test(text(w)));
    all(w, 'tbody tr', ws(w))[0].querySelector('.ar-pickcell').click(); await settle(w);
    check('§6: a live raid\'s row is picked by the button in its first cell', ws(w).querySelectorAll('[data-side]').length === 1); }
  await press(w, 'CINDER YARD', fin);
  check('W-12: the opponent opens their dossier', w.location.hash === '#lab/dossier/1-4409');
  await go(w, '#armada/raids/planet/2-8840');
  check('W-12, W3: the address of a finished raid lands on its row, lit, with no side panel', ws(w).querySelector('tbody tr.sx-on th a').getAttribute('href') === '#lab/history/raid/2-8840' && !ws(w).querySelector('[data-side]'), text(w));
  { /* A raid on us that took nothing: DEFENDED, never the Orders' word HELD. An opponent the cards do not know stays an id. */
    const d = await open('#armada/raids', { mcp_raids: { raids: [{ planet_id: '2-9019', fleet_id: '9-77', status: 'attackerDefeated', updated_ms: Date.now() - 7200e3, seized_ore: 0, defender: '1-9019', attacker: '1-7777', our_side: 'defender', live: false, stale: false }], unidentified: 0 } });
    check('M1, T4: a raid we held off ends in the kit\'s words (DEFENDER WON); an unknown raider stays an id that opens their dossier', /DEFENDER WON2-9019VANTA-0191-77770/.test(text(d)) && !/\bHELD\b/.test(text(d)), text(d)); }
  await go(w, '#armada/raids'); }
await press(w, 'WATCH ON THE MAP');
check('watch opens the map on that planet', JSON.stringify(last(w, 'mcp_raid_view_open').args) === '{"planetId":"2-223"}');
all(w, 'tbody tr', ws(w))[1].click(); await settle(w);
check('picking our raid reads its planet and offers to call it off', /OWNERCINDER DEEP/.test(text(w)) && !!ctl(w, 'CALL OFF'));
await press(w, 'CALL OFF');
check('call off is previewed first', JSON.stringify(last(w, 'mcp_ticket_preview').args) === '{"act":"raid_call_off","args":{"fleet":"9-9002"}}' && /RETURNS TO2-9002/.test(ftext(w)) && !calls(w, 'mcp_ticket_sign').length);
said = await sign(w, 'CALL OFF');
check('call off signs for that fleet', JSON.stringify(last(w, 'mcp_ticket_sign').args) === '{"act":"raid_call_off","args":{"fleet":"9-9002"}}' && /FLEET 9-9002 RETURNING HOME/.test(said));
check('and the raid is gone on the re-read', /BY US · 0NO RAID OUT/.test(text(w)));
w = await open('#spectator/planet/2-8851');
check('the old spectator route lands on raids with that planet', w.document.querySelector('.sui-screen-nav-item.sui-mod-active').textContent === 'RAIDS' && /OWNERCINDER DEEP/.test(text(w)));
await go(w, '#spectator/planet/2-4444');
check('a planet with no reading says so and still opens on the map', /NO STATE FOR 2-4444/.test(text(w)) && !!ctl(w, 'WATCH ON THE MAP'));
await go(w, '#spectator/fleet/9-9002');
check('a fleet route selects that fleet\'s raid', /OWNERCINDER DEEP/.test(text(w)) && !!ctl(w, 'CALL OFF'));
check('raids the answer left unnamed days ago are not a line here', w.__ARMADA__.raids.filter(r => !r.attacker && !r.defender).length === 2 && !/NOT NAMED|NOT READ/.test(text(w)));
w = await open('#armada/raids', { mcp_raids: { raids: [{ planet_id: '2-6100', fleet_id: '9-6100', status: 'attackerDefeated', updated_ms: Date.now() - 3600e3, seized_ore: 0, defender: null, attacker: null, our_side: 'none', live: false, stale: false }], unidentified: 1 } });
check('one that ended inside the day is counted beside the tally, with the way to History', /ORE LOST01 NOT READHISTORY/.test(text(w)) && ctl(w, 'HISTORY').getAttribute('href') === '#lab/history', text(w));
w = await open('#armada/raids', { mcp_raids: { raids: [], unidentified: 0 } });
check('W-12: no raids is one line with the way to targets, not three empty boxes', /NO ONE IS RAIDING US · NO RAID OUTTARGETS24 HOURS · YOU AND YOUR REPLICANTSWON0LOST0ORE TAKEN0ORE LOST0$/.test(text(w)) && !/NOTHING TO WATCH|ON US|BY US|FINISHED/.test(text(w)) && all(w, '.sx-sec', ws(w)).length === 1 && ctl(w, 'TARGETS').getAttribute('href') === '#armada/orders/targets', text(w));
w = await open('#armada/raids', { mcp_raids: () => { throw new Error('raid activity unavailable: guild API 502'); } });
check('raids unread: failure with retry', /RAID ACTIVITY UNAVAILABLE: GUILD API 502/.test(text(w)) && !!ctl(w, 'TRY AGAIN'));
w = await open('#armada/raids', { mcp_raid_view_open: () => { throw new Error("'2-223' is not a planet id"); } });
await press(w, 'WATCH ON THE MAP');
check('a map that will not open says why', /'2-223' IS NOT A PLANET ID/.test(text(w)));

/* ── Round 2 (REVIEW_2.md) ────────────────────────────────────────────── */
{ /* M6: Defend says whether the player's own Command Ship is covered. It is through PROTECT MY OWN alone (auto_defend.rs). */
  const d = await open('#armada/orders/defend');
  const card = () => d.document.querySelector('[data-card=defend-own]').textContent;
  check('M6: Defend running with Protect on covers your Command Ship; planet structs are not Defend\'s', /YOURSPROTECT MY OWNONCOMMAND SHIPCOVEREDPLANET STRUCTSNOT COVEREDPLANETOYMOP MAJOR2-223DOCTRINE/.test(card()) && ctl(d, 'DOCTRINE', d.document.querySelector('[data-card=defend-own]')).getAttribute('href') === '#armada/orders/doctrine', card());
  d.__ARMADA__.protect = false;
  await go(d, '#armada/orders'); await go(d, '#armada/orders/defend');
  check('M6: with Protect off the Command Ship is NOT COVERED, in the warning tone', /PROTECT MY OWNOFFCOMMAND SHIPNOT COVERED/.test(card()) && !/COMMAND SHIPCOVERED/.test(card()) && !!d.document.querySelector('[data-card=defend-own] .sui-text-warning'), card());
  d.__ARMADA__.protect = true; Object.assign(d.__ARMADA__.orders.find(o => o.id === 'defend'), { state: 'holding', on: false, hold: { at_ms: Date.now(), by: 'YOU', scope: 'ids', was_on: true } });
  await go(d, '#armada/orders'); await go(d, '#armada/orders/defend');
  check('M6: a held Defend covers nothing, and says which state stops it', /PROTECT MY OWNONCOMMAND SHIPNOT COVERED · DEFEND HELD/.test(card()), card()); }
{ /* Fix-first 8: a replicant with more structs than one page of the answer (armada.rs page_of, 25 a page). */
  const r = await open('#armada/roster');
  r.__ARMADA__.manyStructs = Array.from({ length: 28 }, (_, i) => (i % 3 ? 'Starfighter' : 'Interceptor'));
  await go(r, '#armada/roster/1-9001');
  const rows = () => all(r, 'tbody tr', ws(r)).filter(tr => tr.cells.length === 4 && /ONLINE|OFFLINE|DESTROYED/.test(tr.textContent));
  check('fix-first 8: the first page shows every struct the answer sent, and says how many there are', rows().length === 25 && /1–25 OF 28/.test(text(r)) && !!ctl(r, 'NEXT', ws(r).querySelector('.sx-grid.ar-rep').children[1]) && last(r, 'mcp_armada_structs').args.page === 0, text(r).slice(0, 300));
  const pagerNext = all(r, 'a', ws(r)).filter(x => x.textContent === 'NEXT').pop();
  pagerNext.click(); await settle(r, 60);
  check('fix-first 8: NEXT reads the rest: all 28 can be seen', rows().length === 3 && /26–28 OF 28/.test(text(r)) && last(r, 'mcp_armada_structs').args.page === 1 && w.location.hash !== '#armada/roster/1-9002' && r.location.hash === '#armada/roster/1-9001' && all(r, 'a', ws(r)).some(x => x.textContent === 'PREVIOUS'), text(r));
  await go(r, '#armada/roster/1-9017');
  check('fix-first 8: a replicant whose structs fit one page has no pager', !/\d–\d+ OF 4|PREVIOUS|NEXT/.test(text(r).split('LAST ACTS')[0].split('COMMAND SHIP')[1] || ''), text(r)); }
{ /* M13: IN TROUBLE says why on every row. */
  const r = await open('#armada/roster');
  await press(r, 'IN TROUBLE 5');
  const heads = all(r, 'thead th', ws(r)).map(h => h.textContent), why = Object.fromEntries(all(r, 'tbody tr', ws(r)).map(tr => [tr.cells[0].textContent, tr.cells[heads.indexOf('WHY')].textContent]));
  check('M13: the last column is WHY, and each troubled replicant says its own', heads.includes('WHY') && !heads.includes('STATE') && why['VANTA-021'] === 'NOT READ' && why['VANTA-003'] === '1 LOST' && why['VANTA-017'] === '1 LOST · 2 DAMAGED' && why['VANTA-019'] === '1 DAMAGED' && why['VANTA-045'] === 'NO PLANET' && !/MINING|REFINING|IDLE/.test(Object.values(why).join()), JSON.stringify(why));
  await press(r, 'ALL 14');
  check('M13: out of that filter the column is STATE again', all(r, 'thead th', ws(r)).some(h => h.textContent === 'STATE') && !all(r, 'thead th', ws(r)).some(h => h.textContent === 'WHY')); }
{ /* L3: a window too narrow for every column. The table says which left and gives them back on request. */
  const r = await open('#armada/roster');
  const P = r.HTMLElement.prototype;
  Object.defineProperty(P, 'scrollWidth', { configurable: true, get() { return this.classList.contains('ar-roster') ? (this.classList.contains('ar-all') ? 880 : 600 + 60 * this.querySelectorAll('thead th').length) : 0; } });
  Object.defineProperty(P, 'clientWidth', { configurable: true, get() { return this.classList.contains('ar-roster') ? 1000 : 0; } });
  r.dispatchEvent(new r.Event('resize')); await settle(r, 120);
  const heads = () => all(r, 'thead th', ws(r)).map(h => h.textContent).filter(Boolean);
  check('L3: columns that leave a narrow window are named, never dropped silently', heads().join() === 'CALLSIGN,BEHAVIOUR,ALPHA,STRUCTS,STATE' && ws(r).querySelector('[data-cols=hidden]').textContent === 'NOT SHOWN · PLANET · POWER · CHARGE · ORESHOW ALL COLUMNS', heads().join() + ' / ' + (ws(r).querySelector('[data-cols]') || {}).textContent);
  await press(r, 'SHOW ALL COLUMNS');
  await settle(r, 120);
  check('L3: SHOW ALL COLUMNS brings back PLANET, ORE, POWER and CHARGE; the table then scrolls sideways', heads().join() === 'CALLSIGN,BEHAVIOUR,PLANET,ALPHA,ORE,STRUCTS,POWER,CHARGE,STATE' && ws(r).querySelector('.ar-roster').classList.contains('ar-all') && ws(r).querySelector('.ar-roster').classList.contains('sx-scroll-x') && ws(r).querySelector('[data-cols=all]').textContent === 'ALL COLUMNSFIT THE WINDOW', heads().join());
  {
    const cells = [...ws(r).querySelectorAll('.ar-roster td[data-col="PLANET"]')], named = cells.map(c => c.querySelector('.sx-place')).find(n => n && n.dataset.planet === '2-9017'), bare = cells.map(c => c.querySelector('.sx-place')).find(n => n && n.dataset.named === '');
    check('PLANETS: the roster\'s PLANET column says the name alone (the column is tight), the id on its title; an unnamed planet is its id', !!named && named.textContent === 'ILMAR REACH' && named.title === 'Ilmar Reach · 2-9017' && !named.querySelector('.sx-place-id') && !!bare && /^2-\d+$/.test(bare.textContent), named ? named.outerHTML : cells.slice(0, 3).map(c => c.textContent).join('|'));
  }
  check('L3: the stylesheet gives that table a width it can be read at', /\.ar-roster\.ar-all \.t \{ min-width: \d+px; \}/.test((await import('node:fs')).readFileSync('frontend/console/kit.css', 'utf8')));
  await press(r, 'FIT THE WINDOW'); await settle(r, 120);
  check('L3: FIT THE WINDOW goes back to what fits', heads().length === 5 && !!ws(r).querySelector('[data-cols=hidden]'));
  delete P.scrollWidth; delete P.clientWidth; }
{ /* W10, L13: Behaviours. */
  const b = await open('#armada/behaviours/night-raider');
  const acts = ws(b).querySelector('[data-acts=behaviour]'), first = ws(b).querySelector('.sx-sec');
  check('W10: SAVE sits in the heading, before the boxes, so it is in view at any height', !!acts && !!(acts.compareDocumentPosition(first) & 4) && all(b, 'a', acts).some(x => /^SAVE/.test(x.textContent)) && all(b, 'a', acts).some(x => x.textContent === 'REVERT'), ws(b).textContent.slice(0, 200));
  const v = ws(b).querySelector('[data-reading=variation]');
  check('L13: the variation line carries the profile\'s word for it and its field; the bar\'s two ends are written (0, the most)', v.firstChild.textContent === 'VARIATION · LOOSE' && v.querySelector('input').getAttribute('aria-label') === 'Variation' && v.querySelector('input').value === '1.5'
    && all(b, '[data-scale]', ws(b)).map(x => x.textContent).join() === '0MOST 5,0MOST 100' && !!v.parentElement.querySelector('.sui-progress-bar'), v.parentElement.textContent);
  check('the boxes are tagged for what they hold', all(b, '.sx-sec', ws(b)).map(x => x.firstChild.textContent.split(' ·')[0]).join() === 'DOES,DEFENCE,BUILDS,VARIANCE,REPLICATE', all(b, '.sx-sec', ws(b)).map(x => x.firstChild.textContent).join()); }
{ /* D14: one source for which behaviour a replicant counts under: the roster's, exported for Power. */
  const r = await open('#armada/roster'), A = r.ConsoleArmada, arm = await r.ConsoleServices.armada();
  r.__ARMADA__.assigned['1-9018'] = 'night-raider';
  const again = await r.ConsoleServices.armada();
  check('D14: a replicant assigned a profile of its own counts under that profile, not under its role', A.behaviourOf(arm.rows.find(x => x.player_id === '1-9018')) === 'productive' && A.behaviourOf(again.rows.find(x => x.player_id === '1-9018')) === 'night-raider' && again.rows.filter(x => A.behaviourOf(x) === 'productive').length === 7 && A.behaviourLabel(again.profiles, 'bait') === 'DECOY'); }

/* ── Round 3 (2026-12-14): the live account's shapes ───────────────────────
   __ARMADA_LIVE__ lays the longest real values over the sample world (22 struct types, callsigns like
   LORRAINE-HAMILTON, planets named after their owner, a behaviour of your own whose readiness is the longest the app
   writes, 14 founders, raids against players the cards do not know, order logs as the loops write them). jsdom has
   no layout: these checks hold the STRUCTURE that keeps each of them whole (a label and its reading stacked or
   wrapping; a control group that moves as one; a box that scrolls inside itself; no cut text), and kit.css's ar-
   rules that make it so. */
async function live(hash) {
  const n = await open('#settings');
  n.__ARMADA_LIVE__();
  await go(n, hash); await settle(n, 120);
  return n;
}
const css = readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8');
const rule = sel => { const i = css.lastIndexOf('\n' + sel + ' {'); return i < 0 ? '' : css.slice(i, css.indexOf('}', i)); };
{ /* Fix first 1: Behaviours on real data. */
  const b = await live('#armada/behaviours/droidsh-lean-v1'), sec = tag => all(b, '.sx-sec', ws(b)).find(n => n.firstChild.textContent.startsWith(tag));
  const ready = ws(b).querySelector('[data-reading=readiness]');
  check('FF1: READINESS is over its reading, never beside it: the label a line of its own, the longest reading whole and wrapping', ready.classList.contains('col') && ready.children.length === 2 && ready.firstChild.textContent === 'READINESS' && !ready.firstChild.classList.contains('ar-val')
    && ready.lastChild.textContent === 'BLIND · NO ANSWER IN WATER, LAND, AIR, SPACE' && ready.lastChild.classList.contains('ar-val') && !/…/.test(ready.textContent), ready.outerHTML);
  check('FF1: a reading read whole breaks between words and its line lets it down instead of squeezing it (kit.css)', /overflow-wrap: break-word/.test(rule('.ar-val')) && /flex-wrap: wrap/.test(rule('.ln:has(> .ar-val)')) && /max-width: 100%/.test(rule('.ln > .ar-val')));
  const row = ws(b).querySelector('[data-build="fleet|air|High Altitude Interceptor"]'), ctlBox = row.querySelector('.ar-beh-ctl');
  check('FF1: a build is its name (whole, it wraps) and ONE group of controls that moves as one: ×n, MORE, REMOVE (and its place in the order) are never split across rows', row.classList.contains('ar-beh-build') && row.children.length === 2 && row.firstChild.textContent === 'HIGH ALTITUDE INTERCEPTOR' && row.firstChild.querySelector('.ar-val') !== null
    && ctlBox.textContent === '×1MOREREMOVE' && all(b, 'a', ctlBox).map(a => a.getAttribute('aria-label')).join('|') === 'One more HIGH ALTITUDE INTERCEPTOR, air|Remove HIGH ALTITUDE INTERCEPTOR, air|Build earlier, HIGH ALTITUDE INTERCEPTOR, air', row.outerHTML.slice(0, 600));
  check('FF1: the group of controls keeps to one line and is never broken (kit.css)', /white-space: nowrap/.test(rule('.ar-beh-ctl')) && /flex: none/.test(rule('.ar-beh-build > .ar-beh-ctl')) && /flex-wrap: wrap/.test(rule('.ar-beh-build')));
  check('FF1: the guards carry the same one group', ws(b).querySelector('[data-guard=guards_on_blocker] .ar-beh-ctl').textContent === '1MORELESS' && ws(b).querySelector('[data-guard=guards_on_blocker] .ar-beh-build').firstChild.textContent === 'GUARDS · BLOCKER');
  const before = all(b, '[data-acts=behaviour] a, [data-acts=behaviour] input', ws(b)).length;
  await press(b, 'ADD A STRUCT');
  const types = ws(b).querySelector('.ar-beh-types');
  check('FF1: ADD A STRUCT lists all 22 types in a box of its own that scrolls inside itself (the page does not grow by 22 rows; NAME, REVERT and SAVE stay where they are)', !!types && all(b, '.ar-beh-build', types).length === 22 && /22 TYPES/.test(sec('BUILDS').textContent) && types.classList.contains('sx-scroll-y') && /max-height: 150px/.test(rule('.ar-beh-types')) && /overflow: hidden auto/.test(rule('.ar-beh-types'))
    && all(b, '[data-acts=behaviour] a, [data-acts=behaviour] input', ws(b)).length === before && /position: sticky/.test(rule('.ar-beh-head')), types && types.textContent.slice(0, 200));
  check('FF1: the longest type names are whole in the list, each with the ambits it can take', /PLANETARY DEFENSE CANNON/.test(types.textContent) && /HIGH ALTITUDE INTERCEPTOR/.test(types.textContent) && /CONTINENTAL POWER PLANT/.test(types.textContent) && !/…/.test(types.textContent) && all(b, '.ar-beh-add', types).some(x => x.getAttribute('aria-label') === 'Add PLANETARY DEFENSE CANNON, water'));
  all(b, '.ar-beh-add', types).find(x => x.getAttribute('aria-label') === 'Add WORLD ENGINE, land').click(); await settle(b);
  check('FF1: adding from the list keeps the list open and counts the build', !!ws(b).querySelector('.ar-beh-types') && /BUILDS · 9/.test(sec('BUILDS').textContent) && !!ws(b).querySelector('[data-build="planet|land|World Engine"]'));
  check('FF1 (1280×800): the page\'s three columns give VARIANCE the width its steppers need, and in a narrow room the list goes over the page instead of beside it (kit.css)', /minmax\(212px, 1fr\)/.test(ws(b).querySelector('.ar-beh-body').style.gridTemplateColumns) && /@container sx-room \(max-width: 820px\) \{\s*\.sx-grid\.ar-beh \{ grid-template-columns: minmax\(0, 1fr\) !important; \}/.test(css) && ws(b).querySelector('.sx-grid.ar-beh') !== null && ws(b).querySelector('.ar-beh-list') !== null);
  /* M6: the order of the builds. */
  const order = () => all(b, '[data-build^="fleet|"]', ws(b)).map(r => r.dataset.build.split('|')[2]).join();
  check('M6: the first build of its list has nowhere earlier to go', order() === 'Command Ship,High Altitude Interceptor,Stealth Bomber' && all(b, 'a', ws(b)).find(x => x.getAttribute('aria-label') === 'Build earlier, COMMAND SHIP, space').hasAttribute('aria-disabled'));
  all(b, 'a', ws(b)).find(x => x.getAttribute('aria-label') === 'Build earlier, STEALTH BOMBER, air').click(); await settle(b);
  check('M6: a build moves one step earlier, and the order is a change of its own', order() === 'Command Ship,Stealth Bomber,High Altitude Interceptor' && /CHANGED · 2/.test(text(b)));
  await press(b, 'SAVE TO 1');
  check('M6: the ticket says the new order', /BUILD ORDER/.test(ftext(b)) && /WORLD ENGINE · LAND— → ×1/.test(ftext(b)), ftext(b));
  await press(b, 'CANCEL', float(b));
  /* D5: every replicant is in the list. */
  const list = ws(b).querySelector('[data-list=behaviours]');
  check('D5: the Behaviours list accounts for the founders (a line of their own that opens them in the roster) and sums to the roster', /NO BEHAVIOURFOUNDER14ALL28/.test(list.textContent) && list.querySelector('[data-outside=FOUNDER]').getAttribute('href') === '#armada/roster/by/founder' && list.querySelector('[data-total]').dataset.total === '28'
    && [...list.querySelectorAll('a .bx')].reduce((n, r) => n + Number(r.lastChild.textContent), 0) === 28, list.textContent);
  /* M6: delete, assign. */
  const del = ws(b).querySelector('[data-act=delete]');
  check('M6: a behaviour a replicant still holds is not deleted: DELETE is shut, and the way to move them is beside it', del.getAttribute('aria-disabled') === 'true' && del.title === '1 REPLICANT HOLDS IT' && ctl(b, 'HELD BY 1 · MOVE THEM').getAttribute('href') === '#armada/roster/by/droidsh-lean-v1');
  del.click(); await settle(b);
  check('M6: a shut DELETE opens nothing', !float(b) && !calls(b, 'mcp_config_set').length);
  await press(b, 'ASSIGN REPLICANTS');
  check('M6: ASSIGN REPLICANTS opens the roster, which says where the ticks will go', b.location.hash === '#armada/roster' && !!ctl(b, 'TO LEAN FACTORY · CANCEL') && /TICK REPLICANTS/.test(text(b)));
  all(b, 'input[data-id="1-9018"]')[0].click(); await settle(b);
  await press(b, 'SET BEHAVIOUR · 1');
  check('M6: and Set behaviour arrives with that behaviour picked (the player chose it) and the act open', box(b, 'LEAN FACTORY').checked && !ws(b).querySelector('[data-act=set-behaviour]').hasAttribute('aria-disabled') && last(b, 'mcp_behaviour_preview').args.behaviour === 'droidsh-lean-v1', text(b));
  b.__ARMADA__.assigned = {};
  await go(b, '#armada/behaviours/droidsh-lean-v1');
  check('M6: with no one on it, DELETE is open, in the destructive tone', !ws(b).querySelector('[data-act=delete]').hasAttribute('aria-disabled') && ws(b).querySelector('[data-act=delete]').classList.contains('sui-mod-destructive') && /YOURS · 0 REPLICANTS/.test(text(b)));
  await press(b, 'DELETE');
  check('M6: delete waits on a ticket that says what goes and that it does not come back', /DELETE BEHAVIOUR/.test(ftext(b)) && /BEHAVIOURLEAN FACTORYREPLICANTS0/.test(ftext(b)) && /COMES BACKNO/.test(ftext(b)) && !calls(b, 'mcp_config_set').length && float(b).querySelector('.sui-screen-btn.sui-mod-destructive').textContent === 'DELETE LEAN FACTORY', ftext(b));
  await sign(b, 'DELETE LEAN FACTORY');
  check('M6: delete writes the profile\'s delete once and leaves for the list, where it is gone', JSON.stringify(calls(b, 'mcp_config_set').map(c => [c.args.domain, c.args.payload.action, c.args.payload.id])) === '[["profile","delete","droidsh-lean-v1"]]' && b.location.hash === '#armada/behaviours' && !/LEAN FACTORY/.test(text(b)), b.location.hash + text(b).slice(0, 200));
  const refuse = await live('#armada/behaviours/droidsh-lean-v1');
  let err = ''; try { await refuse.ConsoleServices.deleteProfile({ id: 'droidsh-lean-v1' }, '1-194'); } catch (e) { err = e.message; }
  check('M6: the service refuses a delete while a replicant still holds the behaviour, and a built-in, whatever the screen showed', /1 replicant still holds this Behaviour/.test(err) && !calls(refuse, 'mcp_config_set').length && await refuse.ConsoleServices.deleteProfile({ id: 'bait' }, '1-194').then(() => false, e => /built-in/i.test(e.message)));
  /* A built-in, read only. */
  const g = await live('#armada/behaviours/bait');
  check('FF1: a built-in\'s readings are label and reading that stack when the box is narrow (never a label cut or drawn down the box)', all(g, '.sx-sec', ws(g)).find(n => n.firstChild.textContent === 'DOES').querySelectorAll('.ar-kv').length === 5 && /white-space: normal/.test(rule('.ar-kv > .ar-k')) && /flex-wrap: wrap/.test(rule('.ln.ar-kv')) && !ws(g).querySelector('[data-act=delete]') && !!ctl(g, 'ASSIGN REPLICANTS'));
}
{ /* Fix first 3: Defend ▸ YOURS. */
  const d = await live('#armada/orders/defend'), card = ws(d).querySelector('[data-card=defend-own]');
  check('FF3: every reading in YOURS is a label and a reading that wrap inside the box: the planet named after its owner whole, its id beside or under it; DOCTRINE at the box\'s left edge', all(d, '.ar-kv', card).length === 4 && /PROTECT MY OWNOFFCOMMAND SHIPNOT COVEREDPLANET STRUCTSNOT COVEREDPLANETMARKLIFER'S PLANET2-22300DOCTRINE/.test(card.textContent)
    && card.querySelector('.ar-place').firstChild.textContent === "MARKLIFER'S PLANET" && !/…/.test(card.textContent) && ctl(d, 'DOCTRINE', card).parentElement.firstChild === ctl(d, 'DOCTRINE', card) && /overflow: visible/.test(rule('.sx-place.ar-place > .sui-text-label:first-child')) && /max-width: 100%/.test(rule('.ar-kv > .ar-v')), card.textContent);
  /* T1, T2, W6: the log. */
  const logRows = () => all(d, 'tbody tr', ws(d)).map(tr => tr.lastChild.textContent);
  check('T1, T2: an order\'s log names who and what (the callsign, the struct\'s type), in the Console\'s words, in the label face; the line as written is its title', /^Cheryl-Ashworth: set TANK 5-50753 to TANK 5-50834 \(additional counter mass\)$/i.test(logRows()[0]) && !/1-9017/.test(logRows().join()) && ws(d).querySelector('tbody [data-log]').classList.contains('sui-text-label') && !ws(d).querySelector('tbody .sx-read')
    && /^1-9017: set 5-50753 → 5-50834/.test(ws(d).querySelector('tbody [data-log]').title), logRows()[0]);
  check('W6: the log pages: 1–10 OF 100 with NEXT', /1–10 OF 100/.test(text(d)) && !!ctl(d, 'NEXT') && !ctl(d, 'PREVIOUS'));
  await press(d, 'NEXT');
  check('W6: and back', /11–20 OF 100/.test(text(d)) && !!ctl(d, 'PREVIOUS'));
  for (let i = 0; i < 8; i++) await press(d, 'NEXT');
  check('W6: on the last page of the hundred read, OLDER reads the hundred before it', /91–100 OF 100/.test(text(d)) && !ctl(d, 'NEXT') && !!ctl(d, 'OLDER'));
  await press(d, 'OLDER');
  const older = last(d, 'mcp_feed_lines').args;
  check('W6: OLDER asks the feed for this Order\'s lines before the oldest shown, and NEWEST comes back', older.actor === 'ORDER Defend' && older.limit === 100 && Number.isFinite(older.until_ms) && /1–10 OF 100/.test(text(d)) && !!ctl(d, 'NEWEST'), JSON.stringify(older));
  /* W6: SETTINGS and SAVE. */
  const cols = ws(d).querySelector('.sx-grid.ar-order'), set = cols.querySelector('.ar-order-set'), settings = all(d, '.sx-sec', set).find(n => n.firstChild.textContent === 'SETTINGS'), limits = all(d, '.sx-sec', set).find(n => n.firstChild.textContent === 'LIMITS');
  check('W6: settings and limits have a column of their own (third of three; it keeps its column in a narrow room), and SAVE is the first thing in each card', cols.children.length === 3 && cols.lastChild === set && settings.querySelector('.sui-data-card-body > .col').firstElementChild.textContent === 'SAVE' && limits.querySelector('.sui-data-card-body > .col').firstElementChild.textContent === 'SAVE LIMIT'
    && /\.sx-grid\.ar-order > \.ar-order-set \{ grid-column: 2; grid-row: 1 \/ span 2; \}/.test(css), set.textContent.slice(0, 200));
  /* D14 */
  const c = await live('#armada/orders/cluster_sign'), lim = all(c, '.sx-sec', ws(c)).find(n => n.firstChild.textContent === 'LIMITS');
  check('D14: the Order\'s own cap and the signing limit are two readings, each named: "0 SIGNS OF 240 SIGNS/H" is ITS OWN LIMIT, NO LIMIT is the signing limit', /THIS HOUR0 SIGNSOF 240 SIGNS\/H/.test(text(c)) && /ITS OWN LIMIT240 SIGNS\/HSIGNING LIMIT · PER HOUR/.test(lim.textContent) && box(c, 'NO LIMIT').checked && /SIGNED THIS HOUR0/.test(lim.textContent) && !/ACTS PER HOUR/.test(lim.textContent), lim.textContent);
  const h = await open('#armada/orders/harvest'), hl = all(h, '.sx-sec', ws(h)).find(n => n.firstChild.textContent === 'LIMITS');
  check('D14: an Order whose only cap is the signing limit shows that one alone', !hl.querySelector('[data-own]') && /SIGNING LIMIT · PER HOUR/.test(hl.textContent));
  /* T2 */
  const hv = await live('#armada/orders/harvest');
  check('T2: "started 353 mine/refine tasks" is said in the Console\'s words', /STARTED 353 MINES AND REFINES/i.test(text(hv)) && !/mine\/refine|tasks/i.test(text(hv)), text(hv).slice(0, 400));
  const r = await live('#armada/orders/raid');
  check('T1: the Raid log names the replicant and the planet by its owner ("1-2155 recalled from 2-111085")', /GRAHAM-EDWARDS RECALLED FROM TRENDY'S PLANET/i.test(text(r)) && /DISPATCHED TO TRENDY'S PLANET \(TRENDY\)/i.test(text(r)) && !/1-9001 recalled|2-111085\b(?! )/.test(all(r, 'tbody', ws(r)).map(t => t.textContent).join()), all(r, 'tbody', ws(r)).map(t => t.textContent).join());
  check('T1, W3: LAST RAID names the other side from the raided planet\'s own record when no card knows them, and opens the after-action report', /LAST RAIDPLANETTRENDY'S PLANET2-111085BYGRAHAM-EDWARDSAGAINSTTRENDYRESULTRAIDER WITHDREW/.test(text(r)) && ctl(r, 'AFTER ACTION').getAttribute('href') === '#lab/history/raid/2-111085', text(r));
  check('PANEL C: a posture whose thresholds were set by hand says so', /POSTUREOPPORTUNIST(?! · OWN)/.test(text(r)) && await (async () => { r.__ARMADA__.loops.raid.min_ore = 2; await go(r, '#armada/orders'); await go(r, '#armada/orders/raid'); return /POSTUREOPPORTUNIST · OWN THRESHOLDS/.test(text(r)); })(), text(r));
  /* 1280×800: the Orders header. */
  const o = await live('#armada/orders'), mil = ws(o).querySelector('[data-group=military]');
  check('§4 (1280×800): a group\'s count wraps under its title instead of printing over the next group\'s', mil.lastChild.classList.contains('ar-val') && mil.lastChild.textContent === '4 RUNNING · 1 BLOCKED' && /flex-wrap: wrap/.test(rule('.ln:has(> .ar-val)')));
  check('W12: the room under the list is the picked Order\'s log', !!ws(o).querySelector('[data-log=harvest]') && /HARVEST · ACTS/.test(text(o)), text(o).slice(-200));
  const hold = ctl(o, 'HOLD ALL · STOPS 12'), badges = () => all(o, '[data-order] .sui-badge').map(x => x.textContent);
  const was = badges().join();
  hold.dispatchEvent(new o.Event('focus')); const shown = badges().filter(x => x === 'STOPS').length; hold.dispatchEvent(new o.Event('blur'));
  hold.click(); await settle(o); await press(o, 'CANCEL', float(o)); hold.dispatchEvent(new o.Event('focus'));
  check('P1-6: the focus a cancelled ticket hands back is not a preview: the rows say their own states, not STOPS', shown === 12 && badges().join() === was, badges().join());
}
{ /* Roster. */
  const r = await live('#armada/roster'), chips = () => all(r, '[data-chips] .sx-chip', ws(r)).map(c => c.textContent);
  const nums = chips().filter(c => !/^ALL|^IN TROUBLE/.test(c)).map(c => Number(c.split(' ').pop()));
  check('D5: a chip for every behaviour the roster holds (your own too), each whole, and they sum to ALL', chips()[0] === 'ALL 28' && chips().includes('LEAN FACTORY 1') && chips().includes('FOUNDER 14') && nums.reduce((a, b) => a + b, 0) === 28 && !chips().some(c => /…/.test(c)), chips().join(' | '));
  check('§6: each chip is named by its words', all(r, '[data-chips] .sx-chip', ws(r)).every(c => c.getAttribute('aria-label') === c.textContent.trim()));
  check('P7: STATE is the chain\'s cycle (MINE OPEN, REFINE READY…), never MINING while nothing is being proved; when it will be ready is on its title', !/MINING|REFINING/.test(text(r)) && all(r, 'tbody .sui-badge', ws(r)).some(x => x.textContent === 'MINE OPEN' && /^READY IN /.test(x.title)) && all(r, 'tbody .sui-badge', ws(r)).some(x => x.textContent === 'MINE READY'));
  await press(r, 'LEAN FACTORY 1');
  check('W11: the filter is in the address', r.location.hash === '#armada/roster/by/droidsh-lean-v1' && /1–1 OF 1/.test(text(r)) && /MARILYN-FENWICK/.test(text(r)));
  await press(r, 'IN TROUBLE 5');
  check('W11: in trouble too', r.location.hash === '#armada/roster/by/trouble');
  await go(r, '#armada/roster/by/founder');
  check('W11: and an address with a filter opens on it', /1–14 OF 14/.test(text(r)) && all(r, '[data-chips] .sx-chip[aria-current=true]', ws(r)).map(c => c.textContent).join() === 'FOUNDER 14');
  await press(r, 'ALL 28');
  check('W11: ALL clears it from the address', r.location.hash === '#armada/roster');
  all(r, 'input[data-id="1-9018"]')[0].click(); all(r, 'input[data-id="1-9019"]')[0].click(); await settle(r);
  const sel = ws(r).querySelector('[data-selection]'), act = ctl(r, 'SET BEHAVIOUR · 2');
  check('W11: the bulk act is a button beside the selection chip, first in the foot (never a link in the corner)', act.classList.contains('sui-screen-btn') && act.classList.contains('sui-mod-primary') && act.parentElement === sel && sel.firstChild.textContent === '2 SELECTED · CLEAR' && sel.parentElement.classList.contains('ar-foot') && sel.parentElement.firstChild === sel);
  await go(r, '#armada/behaviours'); await go(r, '#armada/roster');
  check('W11: the selection holds while the player stays in Armada', !!ctl(r, '2 SELECTED · CLEAR'));
  await go(r, '#settings'); await go(r, '#armada/roster');
  check('W11: and is let go when they leave the area', !ctl(r, '2 SELECTED · CLEAR') && !all(r, 'tbody input:checked', ws(r)).length);
  /* §4: a replicant's page. */
  const p = await live('#armada/roster/1-9019'), now = all(p, '.sx-sec', ws(p)).find(n => n.firstChild.textContent === 'NOW');
  check('§4: the NOW box keeps PLANET whole and the planet\'s name whole ("P… GRAH… 2-80042"): label and reading wrap, the id beside or under the name', now.querySelectorAll('.ar-kv').length >= 6 && now.querySelector('.ar-kv').firstChild.textContent === 'PLANET' && now.querySelector('.ar-place').firstChild.textContent === "LORRAINE-HAMILTON'S PLANET" && now.querySelector('.sx-place-id').textContent === '2-9019' && !/…/.test(now.textContent), now.textContent);
  check('W1: its acts sit beside its structs (third column; under them in a narrow room), not below the fold', ws(p).querySelector('.sx-grid.ar-rep').lastChild.classList.contains('ar-rep-acts') && /\.sx-grid\.ar-rep > \.ar-rep-acts \{ grid-column: 2; \}/.test(css));
  const q = await live('#armada/roster/1-9018');
  check('W1: a line the log holds three times within a minute is said once, in the same words every log uses', all(q, '.ar-rep-acts [data-log]', ws(q)).length === 1 && /BEVERLY-MWANGI TO BEHAVIOUR DECOY/i.test(ws(q).querySelector('.ar-rep-acts').textContent), ws(q).querySelector('.ar-rep-acts').textContent);
  /* D13: the draw. */
  await go(q, '#armada/roster/retune/1-9018');
  box(q, 'DECOY').click(); await settle(q);
  check('D13: DRAW NOW is the roster\'s own DRAW for that replicant (the player and its structs: 4.6KW), and the whole build is priced on the same footing (its structs and the player\'s own 25 W)', /DRAW NOW4\.6KW/.test(text(q)) && /WHOLE BUILD75W/.test(text(q)), text(q));
}
{ /* Replicate. */
  const r = await live('#armada/replicate');
  check('FF8: POWER FOR is the station\'s room before its share falls under what the heaviest of yours needs (1,041, not 4,275), named by its station; POWER EACH says the share and the need it is sized at', /POWER FOR1,041MORE · ON STATION 4-1/.test(text(r)) && /POWER EACH7\.4KWHEAVIEST NEEDS 6\.1KW/.test(text(r)) && !/FLOOR 4\.0KW/.test(text(r)), text(r).slice(0, 300));
  const plain = await open('#armada/replicate');
  check('FF8: where the configured floor is the larger, it is the floor that is named', /POWER EACH5\.0KWFLOOR 4\.0KW/.test(text(plain)), text(plain).slice(0, 300));
  const q = all(r, '.sx-sec', ws(r)).find(n => n.firstChild.textContent === 'QUOTAS'), rows = all(r, 'tbody tr', q).map(tr => all(r, 'th, td', tr).map(c => c.textContent));
  check('D5: the quota rows account for the founders and sum to REPLICANTS', rows.some(x => x[0] === 'FOUNDER' && x[1] === '14' && x[2] === 'NOT REPLICATED') && rows.reduce((n, x) => n + Number(x[1].split(' ')[0].replace(/,/g, '')), 0) === 28 && /REPLICANTS28/.test(text(r)) && q.querySelector('[data-split]').dataset.split === '28' && /TOTAL28$/.test(q.textContent), JSON.stringify(rows));
  check('W1: births asked for by hand are said as such', /LAST PRESS5 · BY HAND/.test(text(r)));
}
{ /* Targets. */
  const t = await live('#armada/orders/targets'), rows = () => all(t, 'tbody tr', ws(t));
  check('T1: a target is its planet by name (its owner\'s when it has none) and its owner by name, from the planet\'s own record when the scan and the cards have none; ids stay on titles', rows()[0].querySelector('.ar-place').firstChild.textContent === "KILGORE-CRABLA'S PLANET" && ctl(t, 'KILGORE-CRABLA').title === 'KILGORE-CRABLA · 1-15129' && !/2-95396|1-15129/.test(rows()[0].textContent), rows()[0].textContent);
  check('§4: the longest names in the list are whole (they wrap in their cells)', /SERGEANT-LONGNAME-OF-THE-GUILD'S PLANET/.test(rows()[1].textContent) && !/…/.test(rows()[1].textContent) && /white-space: normal/.test(rule('.sx-place.ar-place > .sui-text-label:first-child')));
  check('W5: a page of targets is what the pane holds, not ten; it pages', calls(t, 'mcp_war_targets').filter(c => c.args.page_size > 1).every(c => c.args.page_size !== 10) && rows().length === calls(t, 'mcp_war_targets').filter(c => c.args.page_size > 1).pop().args.page_size && rows().length < 68 && /1–\d+ OF 68/.test(text(t)) && !!ctl(t, 'NEXT'), text(t).slice(-200));
  check('§6: on the picked row links are drawn in the body colour (4.8:1 on the highlight, where the accent is 3.0:1)', /color: var\(--text-body\)/.test(rule('.ar-list tr.sx-on .sui-text-accent, .ar-list tr.sx-on a > .sui-text-label')) && rows()[0].classList.contains('sx-on') && !!ws(t).querySelector('.ar-list'));
  check('W8 (rule not confirmed, nothing changed): a row Raid did not pick keeps the quiet RAID button and says its gate; a guild-mate is marked YOUR GUILD', /ORE 1 · MIN 2/.test(rows()[0].textContent) && all(t, 'a.sui-screen-btn', ws(t)).filter(x => /^RAID /.test(x.textContent)).every(x => x.classList.contains('sui-mod-secondary')) && /YOUR GUILD/.test(rows()[1].textContent) && rows()[1].dataset.own === '1');
  check('§4: the lead\'s field holds a twenty-letter callsign', all(t, 'input[aria-label="Lead replicant"]')[0].closest('label').style.width === '190px');
}
{ /* Raids. */
  const r = await live('#armada/raids'), fin = all(r, '.sx-sec', ws(r)).find(n => /^FINISHED/.test(n.firstChild.textContent)), rows = () => all(r, 'tbody tr', fin).map(tr => all(r, 'th, td', tr).map(c => c.textContent));
  check('W5: the headline is the shortest window that has raids of ours, labelled: with none in the day it is the week, never four zeros', ws(r).querySelector('[data-tally]').dataset.tally === '7 DAYS' && /7 DAYS · YOU AND YOUR REPLICANTSWON1LOST\d+ORE TAKEN273ORE LOST273/.test(text(r)) && !/24 HOURS/.test(text(r)), text(r).slice(0, 300));
  check('T1: the other side is named (TRENDY from the raided planet\'s record), planets by their names; a raider nothing knows stays an id', rows()[0].slice(1, 5).join('|') === "RAIDER WITHDREW|TRENDY'S PLANET|GRAHAM-EDWARDS|TRENDY" && rows()[1].slice(1, 5).join('|') === "RAIDER WON|LORRAINE-HAMILTON'S PLANET|LORRAINE-HAMILTON|1-14720" && !/…/.test(fin.textContent), JSON.stringify(rows().slice(0, 2)));
  check('W5: a page of finished raids is what the pane holds (not six), with the rest a NEXT away', rows().length > 6 && rows().length < 36 && /1–\d+ OF 36/.test(fin.textContent) && !!ctl(r, 'NEXT', fin), fin.textContent.slice(-80));
  check('W3: no finished raid opens a side panel: ORE TAKEN keeps its column and the table the whole room', !ws(r).querySelector('[data-side]') && all(r, 'thead th', fin).map(h => h.textContent).filter(Boolean).join() === 'ENDED,RESULT,PLANET,OURS,AGAINST,ORE TAKEN' && rows()[0][0] !== '' && fin.querySelector('tbody tr th a').getAttribute('href') === '#lab/history/raid/2-111085', all(r, 'thead th', fin).map(h => h.textContent).join() + ' ' + (fin.querySelector('tbody tr th a') || {}).href);
  check('W3: an older raid on a planet whose newest raid is another row is not a way to that report', (() => { const trs = all(r, 'tbody tr', fin), seen = new Set(); return trs.every(tr => { const a = tr.querySelector('th a'), id = tr.querySelector('.ar-place').dataset.planet, first = !seen.has(id); seen.add(id); return first === !!a; }); })());
}

/* The rules: no markup from strings, no vendor words, the owner's vocabulary. */
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../../frontend/console/room-armada.js', import.meta.url), 'utf8');
check('no markup from strings', !/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(src));
check('the vocabulary holds', !/vplayer|virtual player|\bbot\b|\bcrew\b|\bhive\b|ledger|\bpay\b|transfer/i.test(src.replace(/mcp_[a-z_]+|hunt_bots_only/g, '')));
check('no colours of its own', !/#[0-9a-f]{3,6}\b|rgb\(/i.test(src.replace(/'#[a-z/]+[^']*'/g, '')));
done();
