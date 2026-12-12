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
check('orders are grouped by room with their counts', /INDUSTRY5 · 2/.test(text(w)) && /MILITARY4 · 0 · 1|MILITARY4 · 1/.test(text(w)) && /SYSTEM2/.test(text(w)), text(w).slice(0, 200));
check('each state is drawn: running, holding, off, blocked', /INFUSEHOLDING/.test(text(w)) && /CO-SIGNOFF/.test(text(w)) && /RAIDBLOCKED/.test(text(w)) && /HARVESTRUNNING/.test(text(w)));
check('the selected order shows its real readings', /ON8 REPLICANTS/.test(text(w)) && /LIMIT40 ACTS\/H/.test(text(w)) && /THIS HOUR31 ACTS/.test(text(w)));
check('a blocked order says why, in the backend\'s words, all of them', text(w).includes("RAID · 400 SCORED, NONE DISPATCHABLE — 353 STOPPED AT 'ORE', 47 PASSED THE GATES BUT SCORED UNDER MIN_SCORE 35") && !!ws(w).querySelector('.sui-message-inline-alert.ar-wrap'));
check('long order names fit their rows; the full name is kept for the opened order', all(w, '[data-order=damage_control]')[0].firstChild.textContent === 'DAMAGE CTRL' && all(w, '[data-order=rebuild_losses]')[0].firstChild.textContent === 'REBUILD'
  && all(w, '[data-order=rebuild_losses]')[0].getAttribute('aria-label') === 'Rebuild losses, RUNNING' && all(w, '[data-order]').every(r => r.firstChild.textContent.length <= 11));
all(w, '[data-order=rebuild_losses]')[0].click(); await settle(w);
check('the picked order is titled in full', /REBUILD LOSSESON/.test(text(w)), text(w).slice(0, 400));
all(w, '[data-order=sweep]')[0].click(); await settle(w);
check('picking an order shows it without a new read', /SWEEPON ALL 14 → YOU|ONALL 14 → YOU/.test(text(w)) && calls(w, 'mcp_orders_status').length === 1);
all(w, '[data-order=harvest]')[0].click(); await settle(w);
await press(w, 'HOLD HARVEST');
check('hold opens a ticket and sends nothing yet', /HOLD HARVEST/.test(ftext(w)) && calls(w, 'mcp_orders_hold').length === 0);
let said = await sign(w, 'HOLD');
check('hold signs once for that order', calls(w, 'mcp_orders_hold').length === 1 && JSON.stringify(last(w, 'mcp_orders_hold').args) === '{"scope":{"ids":["harvest"]}}', JSON.stringify(last(w, 'mcp_orders_hold')));
check('the ticket reports what was dropped', /HELD · 2 QUEUED ACTS DROPPED/.test(said), said);
check('after the hold the room re-reads and shows it', /HARVESTHOLDING/.test(text(w)) && !!ctl(w, 'RESUME HARVEST'));
await press(w, 'RESUME HARVEST'); await sign(w, 'RESUME');
check('resume names the order', JSON.stringify(last(w, 'mcp_orders_resume').args) === '{"ids":["harvest"]}' && /HARVESTRUNNING/.test(text(w)));
await press(w, 'HOLD ALL'); await sign(w, 'HOLD ALL');
check('hold all goes through the ticket with scope all', last(w, 'mcp_orders_hold').args.scope === 'all' && !/RUNNING/.test(text(w).split('HARVESTON')[0]), text(w).slice(0, 300));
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

/* An order, opened. */
w = await open('#armada/orders/harvest');
check('harvest opened: head, stats', /ORDERSHARVESTRUNNING/.test(text(w)) && /THIS HOUR31 ACTSOF 40 ACTS\/H/.test(text(w)) && /SET BYYOU/.test(text(w)));
check('harvest lists who mines and refines, ripest first', /VANTA-0222-9022MINING39NOW/.test(text(w)) && /GILLIAN-LINDQVISTSON2-9044REFINING380:15/.test(text(w)) && /1–6 OF 6/.test(text(w)), text(w));
check('its acts come from the feed, nested ones too', /VANTA-018 REFINED ORE ON 2-9018/.test(text(w)) && /VANTA-020 BEGAN MINE ON 2-9020/.test(text(w)) && last(w, 'mcp_feed_lines').args.actor === 'ORDER Harvest');
check('the last hour is the order\'s own row', /LAST HOURSIGNED31REFUSED1WON4 MINES · 2 REFINES/.test(text(w)));
setStep(w, 'Acts per hour', 55);
await press(w, 'SAVE LIMIT');
let set = last(w, 'mcp_config_set');
check('saving the limit writes the order, what was read and the new limit', set.args.domain === 'order_limit' && JSON.stringify(set.args.payload) === '{"order":"harvest","expected":40,"limit":55}', JSON.stringify(set));
check('and the room re-reads it', /OF 55 ACTS\/H/.test(text(w)));
box(w, 'EXPLORE WHEN DRAINED').click(); setStep(w, 'START AT DIFFICULTY', 9);
await press(w, 'SAVE');
set = last(w, 'mcp_config_set');
check('saving settings writes the whole loop with the two changes', set.args.domain === 'loop' && set.args.payload.loop === 'harvest' && set.args.payload.config.auto_explore === true && set.args.payload.config.difficulty_threshold === 9 && set.args.payload.config.refine === true, JSON.stringify(set));
w.__FIX__.mcp_config_set = () => { throw new Error('Transaction limit changed. Refresh Orders.'); };
setStep(w, 'Acts per hour', 60); await press(w, 'SAVE LIMIT');
check('a refused save is shown and the button comes back', /TRANSACTION LIMIT CHANGED\. REFRESH ORDERS\./.test(text(w)) && !ctl(w, 'SAVE LIMIT').hasAttribute('aria-disabled'));
await go(w, '#armada/orders/nope');
check('an unknown order says so', /NO SUCH ORDER/.test(text(w)));

w = await open('#armada/orders/raid');
check('raid opened: blocked, with what it runs under', /RAIDBLOCKED/.test(text(w)) && /TARGETS2 PICKED/.test(text(w)) && /POSTUREOPPORTUNIST/.test(text(w)) && /PROTECT MY OWNON/.test(text(w)) && /LIMIT20 ACTS\/H/.test(text(w)), text(w));
check('raiders without a Command Ship are counted, with the way to rebuild', /NO CMD SHIP2 · REBUILD/.test(text(w)) && last(w, 'mcp_armada_structs').args.filter.hull_group.view === 'command_ships');
check('the last raid we finished', /LAST RAIDPLANET2-8840RESULTWONORE912/.test(text(w)));
check('raid links to targets and doctrine', ctl(w, 'TARGETS').getAttribute('href') === '#armada/orders/targets' && ctl(w, 'DOCTRINE').getAttribute('href') === '#armada/orders/doctrine');

w = await open('#armada/sweep');
check('the old sweep route opens the Sweep order', /ORDERSSWEEPRUNNING/.test(text(w)));
await press(w, 'SWEEP NOW');
check('sweep reads a plan first and signs nothing', last(w, 'mcp_mass_action').args.request.mode === 'dry_run' && /FROM2 REPLICANTS/.test(ftext(w)) && /SKIPPED1/.test(ftext(w)), ftext(w));
check('the plan keeps what settings say', JSON.stringify(last(w, 'mcp_mass_action').args.request.args) === '{"keep_reserve":2,"min_send":5,"min_charge":8,"include_bait":false}');
said = await sign(w, 'SWEEP NOW');
const ex = last(w, 'mcp_mass_action').args.request;
check('the ticket signs exactly the plan it showed', ex.mode === 'execute' && ex.plan.length === 2 && ex.plan[0].player_id === '1-9001' && /SWEEP ACCEPTED · 2 SENDS/.test(said), said);

w = await open('#armada/orders/standdown');
check('stand down lists what stops and what keeps its state', /STOPS · 6BUILDSTOPS/.test(text(w)) && /KEEPS ITS STATE · 8HARVESTSTAYSINFUSEHOLDING/.test(text(w)));
await press(w, 'STAND DOWN'); said = await sign(w, 'STAND DOWN');
check('stand down signs the stand_down scope through the ticket', last(w, 'mcp_orders_hold').args.scope === 'stand_down' && /6 STOOD DOWN/.test(said));
check('afterwards nothing is left to stop', /STOPS · 0NOTHING TO STOP/.test(text(w)) && ctl(w, 'STAND DOWN').hasAttribute('aria-disabled'));

w = await open('#armada/orders/revisions');
check('revisions list every order\'s changes', /HARVESTLIMIT 30 → 40YOU/.test(text(w)) && /RAIDRIVALS FIRST ONAGENT/.test(text(w)) && /1–4 OF 4/.test(text(w)));
check('the selected revision shows the change', /MAX TX PER HO…30 → 40/.test(text(w)));
await press(w, 'AGENT');
check('the filter narrows to the agent\'s', /1–1 OF 1/.test(text(w)) && !/HARVESTLIMIT/.test(text(w)));
await press(w, 'ALL'); await press(w, 'RESTORE');
check('restore shows the change going back', /40 → 30/.test(ftext(w)));
said = await sign(w, 'RESTORE');
check('restore reverts that revision', JSON.stringify(last(w, 'mcp_orders_revert').args) === '{"rev":12}' && /REVISION 13 WRITTEN/.test(said) && /UNDID LIMIT 30 → 40/.test(text(w)), said);
await go(w, '#armada/orders/revisions/sweep');
check('revisions of one order', /REVISIONS · SWEEP/.test(text(w)) && last(w, 'mcp_orders_history').args.order === 'sweep' && !!ctl(w, 'REDO'));
w = await open('#armada/orders/revisions', { mcp_orders_history: { revisions: [] } });
check('no revisions: the empty state', /NO REVISIONS YET/.test(text(w)));

w = await open('#armada/orders/targets');
check('targets: Raid\'s picks with ore, shield, window and reach', /2-8840CINDER YARD0-12912400OPEN4 OF 4PICKED/.test(text(w)) && /PICKED 2OPEN 2ALL 3/.test(text(w)) && last(w, 'mcp_war_targets').args.filter === 'picked');
check('a target row carries the message icon', all(w, 'td.sx-door .door', ws(w)).length === 2);
await press(w, '2-8840');
check('a planet opens its map', JSON.stringify(last(w, 'mcp_raid_view_open').args) === '{"planetId":"2-8840"}');
await press(w, 'CINDER YARD');
check('an owner opens the dossier', w.location.hash === '#lab/lookup/object/1-4409');
await go(w, '#armada/orders/targets');
await press(w, 'RAID 2-8840');
check('a raid is previewed for the lead replicant before anything is signed', JSON.stringify(last(w, 'mcp_ticket_preview').args) === '{"act":"raid","args":{"planet":"2-8840","raider":"1-9001"}}' && calls(w, 'mcp_ticket_sign').length === 0 && /SHIELD400 · READY IN 6 MIN/.test(ftext(w)), ftext(w));
said = await sign(w, 'RAID 2-8840');
check('the ticket signs that raid', JSON.stringify(last(w, 'mcp_ticket_sign').args) === '{"act":"raid","args":{"planet":"2-8840","raider":"1-9001"}}' && /RAID ON 2-8840 SENT/.test(said), said);
await press(w, 'ALL 3');
all(w, 'tbody tr', ws(w))[2].click(); await settle(w);
check('a skipped target says why', /SCORE 31 UNDER 40/.test(text(w)));
await press(w, 'RAID 2-7102');
check('a refused raid is shown and never reaches the ticket', /RAID 2-7102 NOT SENT · NO RAIDER REACHES WATER/.test(text(w)) && !float(w) && calls(w, 'mcp_ticket_sign').length === 1);
w = await open('#armada/raid/2-5555/1-9003/0');
check('the old raid-review route lands on targets with that planet and lead', /2-5555/.test(text(w)) && /NOT SCANNED/.test(text(w)) && !!ctl(w, 'RAID 2-5555') && all(w, 'input[aria-label="Lead replicant"]')[0].value === '1-9003');
w = await open('#armada/orders/targets', { mcp_war_targets: { rows: [], total: 0, counts: { raidable: 0, picked: 0, window_open: 0 }, gaps: [{ key: 'targets', why: 'Raid has not scored a scan yet' }] } });
check('no targets: the scan\'s own reason', /RAID HAS NOT SCORED A SCAN YET/.test(text(w)));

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
check('older versions are listed', /7.*AGENTRIVALS FIRST ON/.test(text(w)) && /6.*YOUPOSTURE CAUTIOUS → OPPORTUNIST/.test(text(w)) && /IN FORCE/.test(text(w)));
all(w, 'tbody tr', ws(w))[1].click(); await settle(w);
await press(w, 'RESTORE VERSION 6'); said = await sign(w, 'RESTORE');
check('restoring a version goes through the ticket', JSON.stringify(last(w, 'mcp_doctrine_restore').args) === '{"v":6}' && /VERSION 8 IN FORCE/.test(said));

/* ── Roster ───────────────────────────────────────────────────────────── */
w = await open('#armada/roster');
check('the roster counts each behaviour and what needs you', /ALL 14PRODUCTIVE 8RAIDER 4BAIT 2NEEDS YOU 2/.test(text(w)));
check('a row is the real reading: behaviour, planet, alpha, power, state', /VANTA-018PRODUCTIVE2-90186α1WMINING/.test(text(w)) && /VANTA-021PRODUCTIVE2-9021——UNREAD/.test(text(w)), text(w));
check('the battery follows the game\'s five levels', all(w, 'tbody tr', ws(w))[0].querySelectorAll('.sui-battery-chunk.sui-mod-filled').length === 5 && all(w, 'tbody tr', ws(w))[2].querySelectorAll('.sui-battery-chunk.sui-mod-filled').length === 1);
check('a page is what the room shows: every row of it carries the message icon', /1–14 OF 14/.test(text(w)) && all(w, 'td.sx-door .door', ws(w)).length === 14);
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
  await press(w, 'CLEAR 14');
  check('and clears', !ctl(w, 'SET BEHAVIOUR · 14') && !all(w, 'tbody tr.sx-on', ws(w)).length);
  delete w.HTMLElement.prototype.clientHeight; delete w.StructsPfp;
  await go(w, '#armada/roster/1-9001'); await go(w, '#armada/roster');
}
{ /* The real roster is thousands long. */
  const big = await open('#armada/roster', { mcp_roster: () => ({ rows: [{ index: null, player_id: '1-194', name: 'You', role: 'primary' }].concat(Array.from({ length: 3038 }, (_, i) => ({ index: i + 1, player_id: '1-' + (20000 + i), name: 'Row-' + i, role: i % 9 ? 'productive' : 'bait', planet_id: '2-' + (20000 + i), fleet_id: '9-' + (20000 + i), alpha_ualpha: 1e6, ore: 1, load: 1, capacity: 2, structs_load: 1, charge: 3, pfp_attrs: null, err: null }))) }) });
  check('3,038 replicants: one page of rows is built', /1–15 OF 3038/.test(text(big)) && all(big, 'tbody tr', ws(big)).length === 15, text(big).slice(0, 200));
}
await press(w, 'NEEDS YOU 2');
check('needs you narrows to the unread and the planetless', /VANTA-021/.test(text(w)) && /VANTA-045PRODUCTIVE—/.test(text(w)) && /1–2 OF 2/.test(text(w)));
await press(w, 'ALL 14');
const find = all(w, 'input[aria-label="Find a replicant"]')[0];
find.value = 'vanta-16'; find.dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w);
check('find narrows by callsign', /1–2 OF 2/.test(text(w)) && /VANTA-160BAIT/.test(text(w)));
await press(w, '2-9160');
check('a planet in the roster opens its map', JSON.stringify(last(w, 'mcp_raid_view_open').args) === '{"planetId":"2-9160"}');
all(w, 'input[data-id="1-9160"]')[0].click(); all(w, 'input[data-id="1-9161"]')[0].click(); await settle(w);
check('selecting offers set behaviour for that many', !!ctl(w, 'SET BEHAVIOUR · 2') && all(w, 'tbody tr.sx-on', ws(w)).length === 2 && w.location.hash === '#armada/roster');
await press(w, 'SET BEHAVIOUR · 2');
check('set behaviour for many: who is selected and what they become', w.location.hash === '#armada/roster/retune' && /2 SELECTEDBAIT2/.test(text(w)) && /BECOMEPRODUCTIVERAIDERBAITNIGHT RAIDER/.test(text(w)));
check('what changes is the backend\'s preview for those ids', JSON.stringify(last(w, 'mcp_behaviour_preview').args) === '{"ids":["1-9160","1-9161"],"behaviour":"productive"}' && /RAIDERS4 → 6/.test(text(w)) && /NEEDS2 COMMAND SHIPS/.test(text(w)), text(w));
box(w, 'RAIDER').click(); await settle(w);
check('choosing another behaviour previews again', last(w, 'mcp_behaviour_preview').args.behaviour === 'raider');
await press(w, 'RETUNE 2');
check('retune waits on the ticket', /BECOMERAIDER/.test(ftext(w)) && !calls(w, 'mcp_config_set').length);
said = await sign(w, 'RETUNE 2');
const assigns = calls(w, 'mcp_config_set').map(c => c.args);
check('each replicant is assigned once', assigns.length === 2 && assigns.every(a => a.domain === 'profile' && a.payload.action === 'assign' && a.payload.id === 'raider') && assigns.map(a => a.payload.player).join() === '1-9160,1-9161' && /2 RETUNED/.test(said), JSON.stringify(assigns));
check('afterwards the selection is spent', /NO REPLICANTS SELECTED/.test(text(w)));
await go(w, '#armada/roster');
check('and the roster re-reads the new behaviour', /RAIDER 6/.test(text(w)));
{ const f = all(w, 'input[aria-label="Find a replicant"]')[0]; f.value = ''; f.dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w); }
all(w, 'tbody tr', ws(w))[3].click(); await settle(w);
check('a row opens its replicant', w.location.hash === '#armada/roster/1-9017');

w = await open('#armada/roster/1-9017');
check('one replicant: who, where, power, alpha', /ROSTERVANTA-017/.test(text(w)) && /PLANET2-9017FLEET9-9017POWER5WOF6W/.test(text(w)) && /ALPHA5\.9α/.test(text(w)), text(w));
check('its structs with ambit and state', /COMMAND SHIPSPACEDESTROYED/.test(text(w)) && /TANKLANDOFFLINE/.test(text(w)) && JSON.stringify(last(w, 'mcp_armada_structs').args.filter.hull_group.owners) === '["1-9017"]');
check('its last acts', /Command Ship destroyed by Kestrel\./.test(text(w)) && last(w, 'mcp_feed_lines').args.subject.id === '1-9017');
check('previous and next walk the roster', ctl(w, 'PREVIOUS').getAttribute('href') === '#armada/roster/1-9003' && ctl(w, 'NEXT').getAttribute('href') === '#armada/roster/1-9018');
await press(w, 'RECALL FLEET');
check('a fleet already home is not moved', /FLEET IS HOME · 2-9017/.test(text(w)) && !float(w));
await press(w, 'DOSSIER');
check('dossier opens the object', w.location.hash === '#lab/lookup/object/1-9017');
await go(w, '#armada/roster/1-9002');
await press(w, 'RECALL FLEET');
check('recall shows where the fleet is and where home is', /AT2-8851/.test(ftext(w)) && /HOME2-9002/.test(ftext(w)) && !calls(w, 'terminal_fleet_move').length);
await sign(w, 'RECALL');
check('recall moves that fleet home', JSON.stringify(last(w, 'terminal_fleet_move').args) === '{"player":"1-9002","destination":"2-9002"}');
await go(w, '#armada/roster/1-9021');
check('an unread replicant shows the read failure and no invented numbers', /NOT READ · PLAYER 1-9021: READ TIMED OUT/.test(text(w)) && /POWER—OF—/.test(text(w)) && /NEEDS YOU/.test(text(w)));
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
check('replicate: replicants, ceiling, room and what binds it', /REPLICANTS14CEILING20THIS ROUND2 MOREBOUND BY ENERGYPOWER EACH5\.0KW/.test(text(w)), text(w));
{ /* The running app's answer: a round takes five, the substation has power for thousands. */
  const real = await open('#armada/replicate', { terminal_replication: () => ({ births_24h: 0, config: { ceiling: 0, dry_run: false, enabled: false, interval_secs: 300, max_per_round: 5, min_share_mw: 4000000, weights: {} }, enabled: false,
    energy: { after_queue_mw: null, connection_capacity_mw: 7375615, connection_count: 5078, connection_max_mw: 0, min_share_mw: 4000000, queue: 0, substation_id: '4-1', supportable_more: 4285 },
    held: { n: 0, reason: null }, incubating: [], last_request: null, max_per_round: 5, next_round_ms: null, order_held: false, queue: 0, replicants: 3038, room: 1, room_now: 5, room_reason: null, running: false, snapshots: [{ id: 'productive', n: 2671, weight: 60 }] }) });
  check('the round limit and the power limit are named apart', /THIS ROUND5 MOREROUND LIMIT/.test(text(real)) && /POWER FOR4,285 MORE/.test(text(real)) && !/ROOM NOW|ROOM FOR/.test(text(real)), text(real));
}
check('quotas by behaviour', /PRODUCTIVE860%AT QUOTA/.test(text(w)) && /NIGHT RAIDER0OFF/.test(text(w)));
check('who is incubating, the queue and what waits', /IN PROGRESS · 1VANTA-183 · RAIDER/.test(text(w)) && /QUEUED3WAITING2 · ENERGY/.test(text(w)) && /NEXT ROUND0:42/.test(text(w)));
check('power each now and after the queue', /EACH NOW5\.0KWAFTER QUEUE4\.2KWFLOOR4\.0KWPOWER FOR2 MORE/.test(text(w)));
await press(w, 'REPLICATE 2');
check('replicate waits on the ticket', /BIRTHS2/.test(ftext(w)) && !calls(w, 'mcp_queue_replication').length);
said = await sign(w, 'REPLICATE 2');
let req = last(w, 'mcp_queue_replication').args.request;
check('replicate queues that many for the acting player', req.operator === '1-194' && req.count === 2 && req.dry_run === false && /^[0-9a-f-]{36}$/.test(req.request_id) && /2 QUEUED/.test(said), JSON.stringify(req));
check('and the queue is read again', /QUEUED5/.test(text(w)));
await press(w, 'HOLD'); await sign(w, 'HOLD');
check('holding Replicate from here holds that order', JSON.stringify(last(w, 'mcp_orders_hold').args) === '{"scope":{"ids":["replicate"]}}' && /REPLICATE IS HELD/.test(text(w)) && ctl(w, 'REPLICATE 2').hasAttribute('aria-disabled') && !!ctl(w, 'RESUME'));
w = await open('#armada/replicate', { mcp_queue_replication: () => { throw new Error('The Replicate Order is held. Resume it before adding births.'); } });
setStep(w, 'How many to replicate', 7);
check('the count is the player\'s', !!ctl(w, 'REPLICATE 7'));
await press(w, 'REPLICATE 7'); await press(w, 'REPLICATE 7', float(w));
check('a refusal stays on the ticket in the backend\'s words', /THE REPLICATE ORDER IS HELD\. RESUME IT BEFORE ADDING BIRTHS\./.test(ftext(w)) && !ctl(w, 'DONE', float(w)));
w = await open('#armada/replication/queue');
check('the old replication route is the same screen', /REPLICANTS14CEILING20/.test(text(w)) && w.document.querySelector('.sui-screen-nav-item.sui-mod-active').textContent === 'REPLICATE');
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
check('behaviours: each profile with how many run it', /PROFILESPRODUCTIVE8RAIDER4BAIT2NIGHT RAIDER0/.test(text(w)) && /PRODUCTIVE · 8/.test(text(w)));
check('what it does and builds', !box(w, 'RAID').checked && box(w, 'REFINE').checked && /BUILDS · 3ORE EXTRACTOR×1/.test(text(w)));
check('nothing to save until it changes', ctl(w, 'SAVE TO 8').hasAttribute('aria-disabled'));
box(w, 'RAID').click(); await settle(w);
check('a change is counted; a built-in saves as a copy', /CHANGED · 1/.test(text(w)) && !!ctl(w, 'SAVE AS COPY'));
await press(w, 'SAVE AS COPY');
check('a copy needs its id', /A BUILT-IN SAVES AS A COPY · NAME ITS ID/.test(text(w)) && !float(w));
const idf = all(w, 'input[aria-label="New behaviour id"]')[0];
idf.value = 'miner-raider'; idf.dispatchEvent(new w.Event('input', { bubbles: true }));
await press(w, 'SAVE AS COPY'); await sign(w, 'SAVE COPY');
set = last(w, 'mcp_config_set');
check('the copy is saved as a new behaviour', set.args.payload.action === 'save' && set.args.payload.id === 'miner-raider' && set.args.payload.profile.capabilities.raids === true && set.args.payload.profile.loadout.length === 3, JSON.stringify(set.args.payload).slice(0, 200));
check('and appears in the list', /PRODUCTIVE C…0/.test(text(w)) && w.__ARMADA__.profiles.some(p => p.id === 'miner-raider'));
await go(w, '#armada/behaviour/night-raider');
check('the old behaviour route opens that behaviour', /NIGHT RAIDER · 0/.test(text(w)) && fld(w, 'Variation').value === '1.5' && fld(w, 'Mistakes, percent').value === '5' && /SUBMERSIBLE×2/.test(text(w)));
{ const v = all(w, '.sx-sec', ws(w)).find(n => n.firstChild.textContent === 'VARIANCE'), t = v.textContent;
  check('variation and mistakes are each shown once: a field with its bar', t.split('VARIATION').length === 2 && t.split('MISTAKES').length === 2 && all(w, '.sui-progress-bar', v).length === 2 && all(w, 'input', v).length === 4
    && all(w, '.sui-progress-bar', v).map(b => b.getAttribute('aria-label')).join() === '30%,5%', t + all(w, '.sui-progress-bar', v).map(b => b.getAttribute('aria-label')).join()); }
setStep(w, 'Mistakes, percent', 12); setStep(w, 'Replicate weight', 4); box(w, 'SWEEP').click(); await settle(w);
check('three changes are counted', /CHANGED · 3/.test(text(w)) && fld(w, 'Mistakes, percent').value === '12' && all(w, '.sui-progress-bar', ws(w)).some(b => b.getAttribute('aria-label') === '12%'));
await press(w, 'SAVE TO 0');
check('the ticket lists them', /SWEEPON → OFF/.test(ftext(w)) && /MISTAKES %5 → 12/.test(ftext(w)) && /REPLICATE WEIGHT0 → 4/.test(ftext(w)), ftext(w));
await sign(w, 'SAVE TO 0');
const writes = calls(w, 'mcp_config_set').slice(-2).map(c => c.args.payload);
check('the behaviour and its replicate weight are both written', writes[0].action === 'save' && writes[0].id === 'night-raider' && writes[0].profile.temperament.mistake_rate === 0.12 && writes[0].profile.capabilities.sweeps_alpha === false && writes[1].action === 'weight' && writes[1].weight === 4, JSON.stringify(writes).slice(0, 300));
check('and read again', fld(w, 'Mistakes, percent').value === '12' && ctl(w, 'SAVE TO 0').hasAttribute('aria-disabled'));
await go(w, '#armada/behaviours/none-such');
check('an unknown behaviour says so', /NO SUCH BEHAVIOUR/.test(text(w)));
w = await open('#armada/behaviours');
box(w, 'RAID').click(); box(w, 'RAID').click(); setStep(w, 'Replicate weight', 9);
w.__FIX__.mcp_config_set = () => { throw new Error('profile weight: disk full'); };
await press(w, 'SAVE TO 8'); await press(w, 'SAVE TO 8', float(w));
check('a refused behaviour save stays on the ticket', /PROFILE WEIGHT: DISK FULL/.test(ftext(w)));

/* ── Raids ────────────────────────────────────────────────────────────── */
w = await open('#armada/raids');
check('raids on us and by us, strangers left out', /ON US · 12-2231-88/.test(text(w).replace('PLANETRAIDERSHIELDSINCESTATE', '')) && /BY US · 1/.test(text(w)) && !/2-3000/.test(text(w)), text(w));
check('our raid names its replicant and whether the proof is being worked', /2-8851VANTA-002WORKING/.test(text(w)));
check('the day\'s tally is counted from finished raids', /24 HOURSWON1LOST1ORE TAKEN912ORE LOST212/.test(text(w)));
check('the selected raid is read from the planet', /PLANET2-223OWNERYOUBY1-88STATEONGOINGSHIELD620ORE120DEFENDERS2ATTACKERS1/.test(text(w)) && JSON.stringify(last(w, 'mcp_raid_state').args) === '{"planetId":"2-223"}');
check('raid rows carry the message icon', all(w, 'td.sx-door .door', ws(w)).length === 2);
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
check('no raids: both empty states', /NO ONE IS RAIDING US/.test(text(w)) && /NO RAID OUT/.test(text(w)) && /NOTHING TO WATCH/.test(text(w)));
w = await open('#armada/raids', { mcp_raids: () => { throw new Error('raid activity unavailable: guild API 502'); } });
check('raids unread: failure with retry', /RAID ACTIVITY UNAVAILABLE: GUILD API 502/.test(text(w)) && !!ctl(w, 'TRY AGAIN'));
w = await open('#armada/raids', { mcp_raid_view_open: () => { throw new Error("'2-223' is not a planet id"); } });
await press(w, 'WATCH ON THE MAP');
check('a map that will not open says why', /'2-223' IS NOT A PLANET ID/.test(text(w)));

/* The rules: no markup from strings, no vendor words, the owner's vocabulary. */
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../../frontend/console/room-armada.js', import.meta.url), 'utf8');
check('no markup from strings', !/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(src));
check('the vocabulary holds', !/vplayer|virtual player|\bbot\b|\bcrew\b|\bhive\b|ledger|\bpay\b|transfer/i.test(src.replace(/mcp_[a-z_]+|hunt_bots_only/g, '')));
check('no colours of its own', !/#[0-9a-f]{3,6}\b|rgb\(/i.test(src.replace(/'#[a-z/]+[^']*'/g, '')));
done();
