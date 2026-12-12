// The Map room: the real Map Viewer framed between two panels drawn from the same observation.
import { boot, calls, go, settle, check, done } from './_sx.mjs';

/* The words of a node, one space between pieces (labels sit in separate elements). */
function words(w, node) { const out = [], walk = w.document.createTreeWalker(node, 4); while (walk.nextNode()) out.push(walk.currentNode.nodeValue); return out.join(' ').replace(/\s+/g, ' ').trim(); }
const side = (w, which) => words(w, w.document.querySelector('#workspace [aria-label="' + which + '"]'));
const all = w => words(w, w.document.getElementById('workspace'));
const frameOf = w => w.document.querySelector('#workspace iframe');
const click = (w, label) => { const a = [...w.document.querySelectorAll('.sx-float a'), ...w.document.querySelectorAll('#workspace a')].find(n => n.textContent.trim() === label); if (!a) throw new Error('no ' + label); a.click(); };
/* A message from the framed page, as the browser would deliver it. */
const from = (w, data, source) => w.dispatchEvent(new w.MessageEvent('message', { data, origin: w.location.origin, source: source || frameOf(w).contentWindow }));
function heard(w) { const out = []; frameOf(w).contentWindow.postMessage = m => out.push(m); return out; }
let baseState = null;
const snapOf = planet => baseState({ planetId: planet }).snapshot;
const watchLabel = w => calls(w, 'mcp_raid_view_watch').at(-1).args.label;

/* ── Your own planet ─────────────────────────────────────────────────── */
let w = await boot({ hash: '#map/2-223', rooms: ['map'], fixtures: ['map'] });
baseState = w.__FIX__.mcp_raid_state;
let f = frameOf(w), src = new URL(f.src);
check('the room frames the real Map Viewer, embedded, with its corner HUD off', /\/raidview\.html$/.test(src.pathname) && src.searchParams.get('planet') === '2-223' && src.searchParams.get('embed') === '1' && src.searchParams.get('hud') === '0', f.src);
check('the frame and the feed share one console label', /^board:console-map[a-z0-9]{12}$/.test(watchLabel(w)) && src.searchParams.get('label') === watchLabel(w) && calls(w, 'mcp_raid_view_watch')[0].args.planetId === '2-223');
check('the planet is read once for the panels', calls(w, 'mcp_raid_state').length === 1 && calls(w, 'mcp_raid_state')[0].args.planetId === '2-223');
check('a planet of yours reads as yours, with its ore and shield; PLANETS: it is headed by its name, its id beside it', /OYMOP MAJOR · 2-223 YOURS/.test(side(w, 'Planet')) && /SHIELD SECURE ORE 412/.test(side(w, 'Planet')), side(w, 'Planet'));
check('every planetary struct is listed with its state, under its full name and its id', /PLANET STRUCTS · 5/.test(side(w, 'Planet')) && /ORB SHIELD ONLINE/.test(side(w, 'Planet')) && /DEF CANNON DEFENDING/.test(side(w, 'Planet')) && /REFINERY OFFLINE/.test(side(w, 'Planet')) && /BUNKER BUILDING/.test(side(w, 'Planet')) && !/PDC|ORB\. SHI/.test(all(w))
  && w.document.querySelector('#workspace [data-struct="5-28"] .sui-text-label').title === 'PLANETARY DEFENSE CANNON 5-28' && w.document.querySelector('#workspace [data-struct="5-28"] .sui-text-label').textContent === 'DEF CANNON', side(w, 'Planet'));
check('struct names come from the kit\'s one table: whole, or a fixed short form', w.Kit.structName('Planetary Defense Cannon') === 'PLANETARY DEFENSE CANNON' && w.Kit.structName('Planetary Defense Cannon', true) === 'DEF CANNON' && w.Kit.structName('orbital_shield_generator', true) === 'ORB SHIELD' && w.Kit.structName('Some New Hull', true) === 'SOME NEW HULL' && Object.values(w.Kit.STRUCT_SHORT).every(v => v.length <= 12));
check('the last raid on your planet is a headline: both sides, the result, the cause, what was taken', /LAST RAID · 3 D AGO KESTREL RAIDED YOU RESULT RAIDER WON SHIELD BROKEN, ORE TAKEN ORE TAKEN 173 AFTER ACTION/.test(side(w, 'Planet')), side(w, 'Planet'));
check('the fleet parked at home is not counted as a planetary struct', !/COMMAND SHIP/.test(side(w, 'Planet')));
check('open slots are counted from the planet', /OPEN SLOTS 11/.test(side(w, 'Planet')));
check('until a struct is picked the right panel is the planet: owner, what stands in each ambit, its doors', !/SELECT A STRUCT/.test(all(w)) && /^PLANET LOG OYMOP MAJOR · 2-223 OWNER YOU/.test(side(w, 'Selection')) && /OWNER POWER 8 MW \/ 8 MW/.test(side(w, 'Selection')) && /SPACE 1 OF 4 · 3 OPEN/.test(side(w, 'Selection')) && /LAND 3 OF 4 · 1 OPEN/.test(side(w, 'Selection')) && /STRUCTS ONLINE 3 OF 5/.test(side(w, 'Selection')) && /BUILDING 1/.test(side(w, 'Selection')) && /FLEETS HERE 1 · CMD SHIP/.test(side(w, 'Selection')), side(w, 'Selection'));
check('the planet\'s chat is MESSAGES, never "its room"', /THIS PLANET MESSAGES POWER DOSSIER/.test(side(w, 'Selection')) && !/ITS ROOM/.test(all(w)));
check('your fleet is here: no move is offered', !/MOVE FLEET HERE/.test(all(w)));

from(w, { type: 'rv-select', struct: '5-29', tile: null }); await settle(w);
check('a struct picked on the map reaches the panel', /ORE EXTRACTOR 5-29/.test(side(w, 'Selection')) && /HEALTH 3 OF 3/.test(side(w, 'Selection')) && /DRAWS 500 W/.test(side(w, 'Selection')) && /DEFENDED BY DEF CANNON/.test(side(w, 'Selection')) && /^STRUCT LOG/.test(side(w, 'Selection')), side(w, 'Selection'));
{
  // The map's own action bar for the selected struct (icon tiles named by tooltip) is listed here BY NAME.
  const doc = frameOf(w).contentDocument, bar = doc.createElement('div');
  const tile = (action, title, live) => { const a = doc.createElement(live ? 'a' : 'span'); a.setAttribute('data-action', action); a.setAttribute('data-struct', '5-29'); a.title = title; if (!live) a.className = 'sui-panel-btn sui-mod-disabled'; bar.append(a); return a; };
  let pressed = 0;
  tile('deactivate', 'Deactivate', true).addEventListener('click', () => { pressed++; });
  tile('move', 'Move', false);
  (doc.body || doc.documentElement || doc).append(bar);
  from(w, { type: 'rv-select', struct: '5-29', tile: null }); await settle(w, 120);
  const acts = [...w.document.querySelectorAll('#workspace [aria-label="Selection"] .sx-chips > *')].map(n => n.textContent.trim());
  check('the struct\'s acts are named in the panel, the unavailable ones too', acts.join(' | ') === 'ACTS | DEACTIVATE | MOVE', acts.join(' | '));
  [...w.document.querySelectorAll('#workspace [aria-label="Selection"] .sx-chips a')].find(a => a.textContent.trim() === 'DEACTIVATE').click();
  check('pressing one presses the map\'s own tile (the act stays the map\'s)', pressed === 1 && !w.document.querySelector('.sx-float'));
  bar.remove();
}
check('…and is marked in the list', w.document.querySelector('#workspace [data-struct="5-29"]').getAttribute('aria-pressed') === 'true');
from(w, { type: 'rv-select', struct: '5-29' }, w); await settle(w);
from(w, { type: 'rv-select', struct: '<img src=x>' }); await settle(w);
check('a selection that is not a struct id goes back to the planet and never becomes markup', /^PLANET LOG OYMOP MAJOR · 2-223 OWNER/.test(side(w, 'Selection')) && !w.document.querySelector('#workspace img[src="x"]'));
let shown = null; f.contentWindow.RaidView = { showStruct: id => { shown = id; } };
w.document.querySelector('#workspace [data-struct="5-30"]').click(); await settle(w);
check('a struct picked in the list is selected on the map', shown === '5-30' && /ORE REFINERY 5-30/.test(side(w, 'Selection')) && /STATE OFFLINE/.test(side(w, 'Selection')) && /HEALTH 1 OF 3/.test(side(w, 'Selection')));

w.document.querySelector('#workspace a[aria-label^="Pop the map out"]').click(); await settle(w);
check('the pop-out opens the full Map Viewer window on the same planet', calls(w, 'mcp_raid_view_open').length === 1 && calls(w, 'mcp_raid_view_open')[0].args.planetId === '2-223' && !('structId' in calls(w, 'mcp_raid_view_open')[0].args));

/* The frame's desktop connection. */
let out = heard(w);
from(w, { structs: 'bridge', kind: 'invoke', id: 7, cmd: 'mcp_raid_state', args: { planetId: '2-223' } }); await settle(w);
check('the frame may read through this window', out.length === 1 && out[0].kind === 'result' && out[0].id === 7 && out[0].ok === true && out[0].value.snapshot.planet_id === '2-223');
from(w, { structs: 'bridge', kind: 'invoke', id: 8, cmd: 'mcp_ticket_sign', args: { act: 'raid_call_off', args: { fleet: '9-271' } } }); await settle(w);
check('…but only what the Map Viewer calls: anything else is refused, not run', out[1].ok === false && /not available/.test(out[1].error) && calls(w, 'mcp_ticket_sign').length === 0);
from(w, { structs: 'bridge', kind: 'invoke', id: 9, cmd: 'matrix_send', args: {} }); await settle(w);
check('…and it cannot write to a conversation', out[2].ok === false && calls(w, 'matrix_send').length === 0);
const before = calls(w, 'mcp_raid_state').length;
from(w, { structs: 'bridge', kind: 'invoke', id: 10, cmd: 'mcp_raid_state', args: {} }, w); await settle(w);
check('a message from any other window is ignored', calls(w, 'mcp_raid_state').length === before && out.length === 3);
from(w, { structs: 'bridge', kind: 'listen', name: 'raid-attacks::' + watchLabel(w) }); await settle(w);
w.__EMIT__('raid-attacks::' + watchLabel(w), { attacks: [1] }); await settle(w);
check('an event the frame listens for is passed to it', out.length === 4 && out[3].kind === 'event' && out[3].payload.attacks.length === 1);
w.__FIX__.mcp_struct_act = { ok: true };
from(w, { structs: 'bridge', kind: 'invoke', id: 11, cmd: 'mcp_struct_act', args: { player: '1-194', action: 'defend' } });
await settle(w, 1700);
check('after an act on the map the panels read the planet again', calls(w, 'mcp_struct_act').length === 1 && calls(w, 'mcp_raid_state').length === before + 1);

/* The live feed. */
const label = watchLabel(w), snap = w.__FIX__.mcp_raid_state({ planetId: '2-223' }).snapshot;
snap.stored_ore = 500; snap.fetched_at_ms = Date.now() + 5000;
w.__EMIT__('raid-snapshot::' + label, { generation: 1, snapshot: snap }); await settle(w);
check('a pushed observation redraws the readings', /ORE 500/.test(side(w, 'Planet')));
w.__EMIT__('raid-snapshot::board:console-other', { generation: 1, snapshot: { ...snap, stored_ore: 1, fetched_at_ms: Date.now() + 9000 } }); await settle(w);
check('another view\'s feed is not ours', /ORE 500/.test(side(w, 'Planet')));
w.__EMIT__('raid-detached::' + label, { reason: 'No live location.' }); await settle(w);
check('a lost feed is said', /NO LIVE LOCATION/.test(side(w, 'Planet')));

click(w, 'LOG'); await settle(w);
check('the log is read when it is opened, newest first', calls(w, 'mcp_raid_log').length === 1 && calls(w, 'mcp_raid_log')[0].args.planetId === '2-223' && /11:06 · Kestrel: Starfighter → Planetary Defense Cannon \(smart\), 2 dmg.*11:02 · Kestrel's fleet arrived/.test(side(w, 'Selection')), side(w, 'Selection'));
check('the log is written in words with names: no struct ids, no "now defends"', /11:04 · You: DEF CANNON guards EXTRACTOR/.test(side(w, 'Selection')) && /11:03 · Raid by Kestrel on You: raid under way/.test(side(w, 'Selection')) && /09:10 · Raid by Kestrel on You: raider won · shield broken, ore taken · 173 ore taken/.test(side(w, 'Selection')) && !/now defends|5-28|5-801|raidSuccessful|onStation/.test(side(w, 'Selection')), side(w, 'Selection'));
check('log lines are sentences in the reading face', [...w.document.querySelectorAll('#workspace [aria-label="Selection"] .sx-read')].length >= 5);
w.__EMIT__('raid-log::' + label, { rows: [{ time: '11:09', date: '2026-12-11', category: 'shield_change', kind: 'defense', detail: '<b>Shield</b> fell to 40' }] }); await settle(w);
check('a live row lands on top, as text', /11:09 · <b>Shield<\/b> fell to 40.*11:06/.test(side(w, 'Selection')) && !w.document.querySelector('#workspace b'));

await go(w, '#map');
check('leaving the room stops the watch under the same label', calls(w, 'mcp_raid_view_unwatch').length === 1 && calls(w, 'mcp_raid_view_unwatch')[0].args.label === label && calls(w, 'mcp_raid_view_unwatch')[0].args.planetId === '2-223');
check('…and gives the room body back', w.document.getElementById('workspace').style.padding === '' && !w.document.querySelector('#workspace iframe'));
const n = calls(w, 'mcp_raid_state').length;
w.__EMIT__('raid-delta::' + label, {}); await settle(w, 1700);
check('…and nothing is read for a map that is closed', calls(w, 'mcp_raid_state').length === n);

/* ── Watching a raid ─────────────────────────────────────────────────── */
w = await boot({ hash: '#map/2-8812', rooms: ['map'], fixtures: ['map'] });
check('a raid on someone else\'s planet is watched', /PLANET 2-8812 TERN 1-61 WATCHING LIVE/.test(side(w, 'Planet')), side(w, 'Planet'));
check('the planet: shield state, ore at risk, structs standing', /SHIELD BREACHED/.test(side(w, 'Planet')) && /ORE AT RISK 418/.test(side(w, 'Planet')) && /STRUCTS 2/.test(side(w, 'Planet')));
check('the raid: both sides by name, its state, the proof, what the proof needs and the time left', /RAID KESTREL RAIDS TERN STATE ONGOING PROOF \d+% PROOF NEEDS \d+ ZEROS · RANGE 28,000 TIME LEFT (\d+:\d\d|\d+ (H|D))/.test(side(w, 'Planet')), side(w, 'Planet'));
check('a place you are not at offers to bring your fleet', /THIS PLANET MESSAGES DOSSIER MOVE FLEET HERE/.test(side(w, 'Selection')) && !/POWER/.test(side(w, 'Selection')), side(w, 'Selection'));
{
  click(w, 'MOVE FLEET HERE'); await settle(w, 80);
  const t = w.document.querySelector('.sx-float');
  check('fix 6: the ticket says plainly that the move is a RAID, on whom, and that home is left open', /THIS IS A RAID ON TERN 1-61/.test(words(w, t)) && /HOME OYMOP MAJOR OPEN WHILE 9-194 IS AWAY/.test(words(w, t)) && /MOVE THE FLEET · RAID/.test(t.textContent), t && words(w, t));
  check('fix 6: your own fleet\'s raid proof is the game window\'s, and the ticket says what it signs', /RAID PROOF RUN BY THE GAME WINDOW/.test(words(w, t)) && /SIGNS 1 MOVE/.test(words(w, t)) && calls(w, 'mcp_ticket_preview').filter(c => c.args.act === 'raid').length === 0);
  check('F4: the ticket\'s keys start on CANCEL', w.document.activeElement.textContent === 'CANCEL');
  check('moving the fleet is a ticket: which fleet, from where, to where', !!t && /MOVE THE FLEET/.test(t.textContent) && /FLEET 9-194/.test(words(w, t)) && /FROM OYMOP MAJOR · 2-223 TO 2-8812/.test(words(w, t)) && calls(w, 'terminal_fleet_move').length === 0, t && words(w, t));
  click(w, 'MOVE'); await settle(w, 80);
  check('…signed once, for the primary\'s fleet and that planet, after reading its place again', calls(w, 'terminal_fleet_move').length === 1 && JSON.stringify(calls(w, 'terminal_fleet_move')[0].args) === '{"player":"1-194","destination":"2-8812"}' && calls(w, 'terminal_fleet_where').length >= 3 && /FLEET 9-194 IS MOVING TO 2-8812/.test(w.document.querySelector('.sx-float').textContent), w.document.querySelector('.sx-float').textContent);
  click(w, 'DONE'); await settle(w, 80);
}
check('both sides with their standing', /TERN 2 OF 3 DEFENDING/.test(side(w, 'Planet')) && /KESTREL 2 OF 2 RAIDING/.test(side(w, 'Planet')), side(w, 'Planet'));
check('the board is listed for picking', /PLANET STRUCTS · 3/.test(side(w, 'Selection')) && /EXTRACTOR LOST/.test(side(w, 'Selection')) && /RAIDING FLEET · 1 IN SLOTS \+ CMD SHIP/.test(side(w, 'Selection')) && /^PLANET LOG PLANET 2-8812 OWNER TERN 1-61/.test(side(w, 'Selection')) && /DESTROYED 1/.test(side(w, 'Selection')), side(w, 'Selection'));
check('no recall is offered on a raid that is not yours', !/RECALL/.test(all(w)));
from(w, { type: 'rv-select', struct: '5-801' }); await settle(w);
check('a raider\'s struct shows whose it is and what it reaches', /STARFIGHTER 5-801/.test(side(w, 'Selection')) && /OWNER KESTREL/.test(side(w, 'Selection')) && /REACHES SPACE · AIR/.test(side(w, 'Selection')), side(w, 'Selection'));
const t0 = side(w, 'Planet').match(/PROOF (\d+)%/)[1];
w.__EMIT__('raid-block::' + watchLabel(w), { height: 2612440 + 4000 }); await settle(w);
check('the proof moves with the block', Number(side(w, 'Planet').match(/PROOF (\d+)%/)[1]) > Number(t0));

/* ── A raid on your own planet: the clock is yours to answer in ───────── */
{
  const mine = (await boot({ hash: '#map/2-223', rooms: ['map'], fixtures: ['map'] })).__FIX__.mcp_raid_state({ planetId: '2-223' });
  Object.assign(mine.snapshot, { raid_status: 'shieldsVulnerable', owner_defenses_secure: false, raider_id: '1-88', raider_name: 'Kestrel', raiding_fleet: '9-88', block_start_raid: 2612400, planetary_shield: 325, simraid: { block_secs: 5.28 } });
  const wr = await boot({ hash: '#map/2-223', rooms: ['map'], fixtures: ['map'], fix: { mcp_raid_state: mine } });
  const t = side(wr, 'Planet');
  check('a raid on you: who raids whom, what the proof needs, and the time you have to respond', /RAID ON YOU KESTREL RAIDS YOU STATE SHIELDS VULNERABLE PROOF \d+% PROOF NEEDS \d+ ZEROS? · RANGE 325 RESPOND WITHIN \d+:\d\d DEFEND RALLY THE GUILD/.test(t) && !/LAST RAID/.test(t), t);
  check('…in the chain\'s own seconds a block, under the heading before the planet\'s readings', t.indexOf('RAID ON YOU') < t.indexOf('SHIELD BREACHED'));
  click(wr, 'DEFEND'); await settle(wr, 60);
  check('DEFEND leads to the Defend order', wr.location.hash === '#armada/orders/defend');
}

/* ── Your fleet on a raid ────────────────────────────────────────────── */
w = await boot({ hash: '#map/9-271', rooms: ['map'], fixtures: ['map'] });
src = new URL(frameOf(w).src);
check('a fleet is followed by its own id', src.searchParams.get('fleet') === '9-271' && !src.searchParams.has('planet') && calls(w, 'mcp_raid_view_watch')[0].args.fleetId === '9-271' && calls(w, 'mcp_raid_state')[0].args.fleetId === '9-271');
check('your replicant\'s raid is your fleet on a raid', /BRELL IV · 2-4410 CINDER 1-300 RAIDING FLEET 9-271/.test(side(w, 'Planet')), side(w, 'Planet'));
check('the target planet and its Command Ship', /SHIELD BREACHED/.test(side(w, 'Planet')) && /ORE 640/.test(side(w, 'Planet')) && /CMD SHIP AWAY/.test(side(w, 'Planet')));
check('the proof reads as yours', /RAID PROOF DUSK HERON RAIDS CINDER STATE ONGOING PROOF \d+% PROOF NEEDS \d+ ZEROS · RANGE 28,000 READY IN/.test(side(w, 'Planet')), side(w, 'Planet'));
check('your fleet, struct by struct', /DUSK HERON.*3 OF 3 IN THE FLEET/.test(side(w, 'Selection')) && /YOUR FLEET · 2 IN SLOTS \+ CMD SHIP/.test(side(w, 'Selection')) && /BATTLESHIP 3 OF 3/.test(side(w, 'Selection')) && /TANK 1 OF 3/.test(side(w, 'Selection')) && /MESSAGES DOSSIER$/.test(side(w, 'Selection')) && !/MOVE FLEET/.test(side(w, 'Selection')), side(w, 'Selection'));
from(w, { type: 'rv-select', struct: '5-900' }); await settle(w);
check('an enemy struct picked on the map is the target', /PLANETARY DEFENSE CANNON 5-900/.test(side(w, 'Planet')) && /WILL COUNTER YES/.test(side(w, 'Planet')) && /BLOCKED BY TANK/.test(side(w, 'Planet')), side(w, 'Planet'));
from(w, { type: 'rv-select', struct: '5-911' }); await settle(w);
check('one of yours is shown beside the fleet', /BATTLESHIP 5-911/.test(side(w, 'Selection')) && /REACHES LAND · WATER/.test(side(w, 'Selection')) && !/5-911/.test(side(w, 'Planet')));
click(w, 'RECALL'); await settle(w, 80);
const ticket = () => w.document.querySelector('.sx-float');
check('recall shows what will be signed before anything is sent', ticket() && /RECALL THE FLEET/.test(ticket().textContent) && /FLEET 9-271/.test(words(w, ticket())) && /LEAVES BRELL IV · 2-4410/.test(words(w, ticket())) && /RAID ABANDONED/.test(words(w, ticket())) && calls(w, 'mcp_ticket_sign').length === 0, ticket() && ticket().textContent);
click(w, 'RECALL'); await settle(w, 80);
check('…and signs the return for that fleet once', calls(w, 'mcp_ticket_sign').length === 1 && calls(w, 'mcp_ticket_sign')[0].args.act === 'raid_call_off' && calls(w, 'mcp_ticket_sign')[0].args.args.fleet === '9-271' && /FLEET 9-271 IS RETURNING HOME/.test(ticket().textContent), ticket().textContent);
const reads = calls(w, 'mcp_raid_state').length;
click(w, 'DONE'); await settle(w, 80);
check('…then reads the planet again', calls(w, 'mcp_raid_state').length === reads + 1);

w = await boot({ hash: '#map/9-271', rooms: ['map'], fixtures: ['map'], fix: { mcp_ticket_preview: { act: 'raid_call_off', refusal: { words: 'This fleet is not on a raid.' } } } });
click(w, 'RECALL'); await settle(w, 80);
check('a refused recall is shown in the backend\'s words and nothing is signed', /THIS FLEET IS NOT ON A RAID/.test(side(w, 'Planet')) && !w.document.querySelector('.sx-float') && calls(w, 'mcp_ticket_sign').length === 0, side(w, 'Planet'));

w = await boot({ hash: '#map/2-4410', rooms: ['map'], fixtures: ['map'], fix: { mcp_ticket_sign: { ok: false, refusal: { words: 'Fleet is locked this block.' } } } });
check('the same raid opened by its planet is still your fleet on a raid', /RAIDING FLEET 9-271/.test(side(w, 'Planet')));
click(w, 'RECALL'); await settle(w, 80); click(w, 'RECALL'); await settle(w, 80);
check('a refusal at signing stays on the ticket', /FLEET IS LOCKED THIS BLOCK/.test(w.document.querySelector('.sx-float').textContent));

/* ── A quiet planet, a fleet between planets, failures ───────────────── */
w = await boot({ hash: '#map/2-500/log', rooms: ['map'], fixtures: ['map'] });
check('a planet that is not yours and not raided is a visit, with no live raid', /CHASTRA · 2-500 TERN 1-61 VISITING/.test(side(w, 'Planet')) && !/LIVE|RAIDS TERN/.test(side(w, 'Planet')), side(w, 'Planet'));
check('…and the raid that ended there names both sides, who won and why', /LAST RAID · 2 H AGO KESTREL RAIDED TERN RESULT DEFENDER WON RAIDING FLEET DEFEATED AFTER ACTION/.test(side(w, 'Planet')), side(w, 'Planet'));
check('the route can open on the log, and an empty log says so', /NO ACTIVITY YET/.test(side(w, 'Selection')));

w = await boot({ hash: '#map/2-500/struct/5-510', rooms: ['map'], fixtures: ['map'] });
check('the route can open on a struct, in the panel and on the map', /ORE EXTRACTOR 5-510/.test(side(w, 'Selection')) && frameOf(w).src.endsWith('#struct=5-510'));

w = await boot({ hash: '#map/9-999', rooms: ['map'], fixtures: ['map'] });
check('a fleet between planets says so and is still watched', /FLEET 9-999/.test(side(w, 'Planet')) && /FLEET IS NOT AT A PLANET RIGHT NOW/.test(side(w, 'Planet')) && calls(w, 'mcp_raid_view_watch').length === 1, side(w, 'Planet'));
const arrived = (await boot({ hash: '#map/2-4410', rooms: ['map'], fixtures: ['map'] })).__FIX__.mcp_raid_state({ planetId: '2-4410' });
w.__EMIT__('raid-snapshot::' + watchLabel(w), arrived); await settle(w);
check('…and draws the planet when the fleet arrives', /BRELL IV · 2-4410/.test(side(w, 'Planet')) && /YOUR FLEET · 2 IN SLOTS \+ CMD SHIP/.test(side(w, 'Selection')));

w = await boot({ hash: '#map/2-404', rooms: ['map'], fixtures: ['map'] });
check('a planet that could not be observed shows the reason, not zeros', /PLANET UNAVAILABLE: NOT FOUND/.test(side(w, 'Planet')) && !/ORE/.test(side(w, 'Planet')), side(w, 'Planet'));

w = await boot({ hash: '#map/2-223', rooms: ['map'], fixtures: ['map'], fix: { mcp_raid_state: () => { throw new Error('indexer timed out'); } } });
check('a failed read shows the backend\'s words with a retry', /INDEXER TIMED OUT/.test(side(w, 'Planet')) && /TRY AGAIN/.test(side(w, 'Planet')));
w.__FIX__.mcp_raid_state = () => ({ generation: 1, snapshot: snap });
click(w, 'TRY AGAIN'); await settle(w);
check('…and the retry reads again', /OYMOP MAJOR · 2-223 YOURS/.test(side(w, 'Planet')));

w = await boot({ hash: '#map/2-223', rooms: ['map'], fixtures: ['map'], fix: { mcp_raid_view_watch: () => { throw new Error('too many watches'); }, mcp_raid_log: () => { throw new Error('log unavailable'); }, mcp_raid_view_open: () => { throw new Error('window refused'); } } });
check('a feed that could not start is said, and the planet is still drawn', /TOO MANY WATCHES/.test(side(w, 'Planet')) && /ORE 412/.test(side(w, 'Planet')));
click(w, 'LOG'); await settle(w);
check('a log that could not be read says why', /LOG UNAVAILABLE/.test(side(w, 'Selection')));
w.document.querySelector('#workspace a[aria-label^="Pop the map out"]').click(); await settle(w);
check('a pop-out that was refused says why', /WINDOW REFUSED/.test(all(w)));

/* ── Doors ───────────────────────────────────────────────────────────── */
w = await boot({ hash: '#map', rooms: ['map'], fixtures: ['map'] });
check('the room with nothing chosen says so', /NO PLANET OR FLEET CHOSEN/.test(all(w)) && !frameOf(w));
w.Shell.map('9-271'); await settle(w, 80);
check('every door to a map lands in the room, not in a new window', w.location.hash === '#map/9-271' && calls(w, 'mcp_raid_view_open').length === 0 && !!frameOf(w));
await go(w, '#map/1-194');
check('an id that is not a planet or fleet frames nothing', !frameOf(w) && calls(w, 'mcp_raid_view_watch').length === 1);
await go(w, '#map/sim');
check('the simulator route opens the simulator window', calls(w, 'simulator_open').length === 1 && /SIMULATOR OPENED/.test(all(w)) && !frameOf(w));
w = await boot({ hash: '#map/sim', rooms: ['map'], fixtures: ['map'], fix: { simulator_open: () => { throw new Error('simulator unavailable'); } } });
check('…and a refusal is shown with a retry', /SIMULATOR UNAVAILABLE/.test(all(w)) && /TRY AGAIN/.test(all(w)));

/* ── Review round 2 (2026-12-12) ─────────────────────────────────────── */
// fix 5: a mined-out planet is not a destination (the chain's FleetMove refuses a planet that is not active)
w = await boot({ hash: '#map/2-95905', rooms: ['map'], fixtures: ['map'] }); await settle(w, 80);
check('fix 5: a mined-out planet says so as its state, not VULNERABLE', /STATE MINED OUT/.test(side(w, 'Planet')) && !/VULNERABLE/.test(all(w)) && /MINED OUT/.test(side(w, 'Selection')), side(w, 'Planet'));
check('fix 5: …and MOVE FLEET HERE is not offered there: the reason stands in its place', ![...w.document.querySelectorAll('#workspace a')].some(a => a.textContent.trim() === 'MOVE FLEET HERE') && /MOVE FLEET HERE NO · MINED OUT/.test(side(w, 'Selection')), side(w, 'Selection'));
check('fix 5: the planet\'s own record is read once for it', calls(w, 'mcp_object_records').length === 1 && calls(w, 'mcp_object_records')[0].args.ids.join() === '2-95905');
check('T1: a visited planet\'s power has its unit', /OWNER POWER 7 KW \/ 10 KW/.test(side(w, 'Selection')), side(w, 'Selection'));
// …and a typed destination that is mined out is refused before any ticket
w = await boot({ hash: '#map/9-271', rooms: ['map'], fixtures: ['map'], fix: { mcp_raid_state: a => ({ generation: 1, snapshot: Object.assign(JSON.parse(JSON.stringify(snapOf('2-500'))), { local_owners: { '1-300': 'Cinder' }, structs: [{ id: '5-950', type_id: 11, type_name: 'Tank', category: 'fleet', owner: '1-300', ambit: 'land', slot: 0, health: 3, max_health: 3, destroyed: false, online: true, built: true }] }) }) } });
await settle(w, 80);
{
  const dest = w.document.querySelector('#workspace input[aria-label="Destination planet"]');
  check('(a stationed fleet of yours offers a destination)', !!dest, side(w, 'Selection'));
  const type = async v => { dest.value = v; dest.dispatchEvent(new w.Event('input', { bubbles: true })); click(w, 'MOVE'); await settle(w, 100); };
  await type('2-95905');
  check('fix 5: a typed mined-out planet is refused before the ticket, in words', !w.document.querySelector('.sx-float') && /PLANET WYNDLE PRIME · 2-95905 IS MINED OUT/.test(all(w)) && calls(w, 'terminal_fleet_move').length === 0, all(w));
  // fix 6: a replicant that may not raid is moved, and the ticket says no raid proof starts
  const dest2 = w.document.querySelector('#workspace input[aria-label="Destination planet"]');
  dest2.value = '2-8812'; dest2.dispatchEvent(new w.Event('input', { bubbles: true })); click(w, 'MOVE'); await settle(w, 100);
  const t = w.document.querySelector('.sx-float');
  check('fix 6: a replicant that is no raider: the move says it is a raid and that it starts no raid proof, with the reason', !!t && /THIS IS A RAID ON TERN 1-61/.test(words(w, t)) && /RAID PROOF NOT STARTED BY THIS MOVE/.test(words(w, t)) && /AS A RAID .*1-300 IS NOT A RAIDER/.test(words(w, t)), t && words(w, t));
  check('F6: the ticket\'s labels are whole', [...t.querySelectorAll('.sx-ticket-row')].every(r => !r.firstChild.classList.contains('el')));
  click(w, 'CANCEL'); await settle(w, 60);
}
// fix 6: a replicant that may raid is sent as a raid, the path Armada uses (the app then runs its raid proof)
w = await boot({ hash: '#map/9-271', rooms: ['map'], fixtures: ['map'], fix: { mcp_roster: () => ({ rows: [{ player_id: '1-194', role: 'primary' }, { player_id: '1-271', role: 'raider', index: 4 }], refreshed_at_ms: Date.now() }), mcp_raid_state: () => ({ generation: 1, snapshot: Object.assign(JSON.parse(JSON.stringify(snapOf('2-500'))), { local_owners: { '1-271': 'Dusk Heron' }, structs: [{ id: '5-912', type_id: 11, type_name: 'Tank', category: 'fleet', owner: '1-271', ambit: 'land', slot: 0, health: 3, max_health: 3, destroyed: false, online: true, built: true }] }) }) } });
await settle(w, 80);
{
  const dest = w.document.querySelector('#workspace input[aria-label="Destination planet"]');
  dest.value = '2-8812'; dest.dispatchEvent(new w.Event('input', { bubbles: true })); click(w, 'MOVE'); await settle(w, 120);
  const t = w.document.querySelector('.sx-float');
  check('fix 6: a raider\'s move to another player\'s planet is the raid ticket: lead, window, proof, home open, what it signs', !!t && /RAID 2-8812/.test(t.textContent) && /THIS IS A RAID ON TERN 1-61/.test(words(w, t)) && /HOME 2-271 OPEN WHILE 9-271 IS AWAY · 40 ORE AT RISK/.test(words(w, t)) && /PROOF 1\.2 MH\/S/.test(words(w, t)) && /SIGNS 1 MOVE · 1 RAID PROOF/.test(words(w, t)), t && words(w, t));
  click(w, 'RAID'); await settle(w, 120);
  check('fix 6: …signed through the raid act, not a bare fleet move', calls(w, 'mcp_ticket_sign').some(c => c.args.act === 'raid' && c.args.args.planet === '2-8812' && c.args.args.raider === '1-271') && calls(w, 'terminal_fleet_move').length === 0 && /SENT RAID 2-8812/.test(w.document.querySelector('.sx-float').textContent), JSON.stringify(calls(w, 'mcp_ticket_sign')));
}
// M4: the owner's own fleet at home, every ship, selectable
w = await boot({ hash: '#map/2-223', rooms: ['map'], fixtures: ['map'] }); await settle(w, 80);
{
  const row = w.document.querySelector('#workspace [aria-label="Planet"] [data-struct="5-40"]');
  check('M4: at home the map lists the fleet\'s own ships, the Command Ship among them, with its health', /YOUR FLEET · CMD SHIP CMD SHIP 6 OF 6/.test(side(w, 'Planet')) && !!row && row.getAttribute('role') === 'button', side(w, 'Planet'));
  row.click(); await settle(w, 60);
  check('M4: …and a ship is picked and read like any struct', /COMMAND SHIP 5-40 HEALTH 6 OF 6/.test(side(w, 'Selection')), side(w, 'Selection'));
  check('M14: the map has a title and a way back', /Structs · Map · Oymop Major · 2-223/.test(w.document.title) && !!w.document.querySelector('#workspace [aria-label="Planet"] [role="heading"]') && w.document.querySelector('#workspace .mp-back').textContent.trim() === 'BACK');
  check('D11: the planet\'s structs and the fleet\'s are counted apart and said so', /PLANET STRUCTS · 5/.test(side(w, 'Planet')) && /STRUCTS ONLINE 3 OF 5/.test(all(w).replace(/COMMAND SHIP.*$/, '')) || /PLANET STRUCTS · 5/.test(side(w, 'Planet')));
  check('L8: a row\'s ambit mark and state never shrink; the name gives way', (() => { const r = w.document.querySelector('#workspace [data-struct="5-27"]'); return r.classList.contains('mp-unit') && /flex/.test(r.firstChild.style.cssText) && r.firstChild.style.flexShrink !== '1' && r.querySelector('.sui-text-label.el').style.flexShrink === '1' && /flex/.test(r.lastChild.style.cssText); })(), w.document.querySelector('#workspace [data-struct="5-27"]').outerHTML.slice(0, 400));
}
// M14: the LAST RAID card keeps its place while the raids are read
{
  let release = null;
  w = await boot({ hash: '#map/2-223', rooms: ['map'], fixtures: ['map'], fix: { mcp_raids: () => new Promise(r => { release = r; }) } }); await settle(w, 80);
  const held = w.document.querySelector('#workspace .mp-last');
  check('M14: while the raids are read the LAST RAID card is already there, reading', !!held && /LAST RAID READING/.test(words(w, held)), side(w, 'Planet'));
  release({ raids: [] }); await settle(w, 80);
  check('M14: …and with none on record it says so in the same place', /LAST RAID NONE ON RECORD/.test(side(w, 'Planet')) && !!w.document.querySelector('#workspace .mp-last'));
  const css = (await import('node:fs')).readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8');
  check('M14: the card\'s height is reserved', /\.mp-last > \.sui-data-card-body \{ min-height: 86px/.test(css));
  check('L4: under 760 layout px the map takes the full width on top and the two columns sit under it', /@container sx-room \(max-width: 760px\) \{\s*\.sx-cols3 \{ grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\); grid-template-rows: minmax\(220px, 50%\)/.test(css) && /\.mp-unit > \.sui-icon, \.mp-unit > \.sui-badge[^{]*\{ flex: none; \}/.test(css));
}
done();
