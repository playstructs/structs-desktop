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
const watchLabel = w => calls(w, 'mcp_raid_view_watch').at(-1).args.label;

/* ── Your own planet ─────────────────────────────────────────────────── */
let w = await boot({ hash: '#map/2-223', rooms: ['map'], fixtures: ['map'] });
let f = frameOf(w), src = new URL(f.src);
check('the room frames the real Map Viewer, embedded, with its corner HUD off', /\/raidview\.html$/.test(src.pathname) && src.searchParams.get('planet') === '2-223' && src.searchParams.get('embed') === '1' && src.searchParams.get('hud') === '0', f.src);
check('the frame and the feed share one console label', /^board:console-map[a-z0-9]{12}$/.test(watchLabel(w)) && src.searchParams.get('label') === watchLabel(w) && calls(w, 'mcp_raid_view_watch')[0].args.planetId === '2-223');
check('the planet is read once for the panels', calls(w, 'mcp_raid_state').length === 1 && calls(w, 'mcp_raid_state')[0].args.planetId === '2-223');
check('a planet of yours reads as yours, with its ore and shield', /PLANET 2-223 YOURS/.test(side(w, 'Planet')) && /SHIELD SECURE ORE 412/.test(side(w, 'Planet')), side(w, 'Planet'));
check('every planetary struct is listed with its state, under the game\'s short class name where it has one', /STRUCTS · 5/.test(side(w, 'Planet')) && /ORB SHIELD ONLINE/.test(side(w, 'Planet')) && /PDC DEFENDING/.test(side(w, 'Planet')) && /ORE REFINERY OFFLINE/.test(side(w, 'Planet')) && /ORE BUNKER BUILDING/.test(side(w, 'Planet')), side(w, 'Planet'));
check('the fleet parked at home is not counted as a planetary struct', !/COMMAND SHIP/.test(side(w, 'Planet')));
check('open slots are counted from the planet', /OPEN SLOTS 11/.test(side(w, 'Planet')));
check('nothing is selected until the player picks', /SELECT A STRUCT/.test(side(w, 'Selection')));

from(w, { type: 'rv-select', struct: '5-29', tile: null }); await settle(w);
check('a struct picked on the map reaches the panel', /ORE EXTRACTOR 5-29/.test(side(w, 'Selection')) && /HEALTH 3 OF 3/.test(side(w, 'Selection')) && /DRAWS 500 W/.test(side(w, 'Selection')) && /DEFENDED BY PDC/.test(side(w, 'Selection')), side(w, 'Selection'));
check('…and is marked in the list', w.document.querySelector('#workspace [data-struct="5-29"]').getAttribute('aria-pressed') === 'true');
from(w, { type: 'rv-select', struct: '5-29' }, w); await settle(w);
from(w, { type: 'rv-select', struct: '<img src=x>' }); await settle(w);
check('a selection that is not a struct id clears the panel and never becomes markup', /SELECT A STRUCT/.test(side(w, 'Selection')) && !w.document.querySelector('#workspace img[src="x"]'));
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
check('the log is read when it is opened, newest first', calls(w, 'mcp_raid_log').length === 1 && calls(w, 'mcp_raid_log')[0].args.planetId === '2-223' && /11:06 · Starfighter hit Planetary Defense Cannon for 2.*11:02 · Fleet 9-88 arrived/.test(side(w, 'Selection')), side(w, 'Selection'));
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
check('the raid: who, its state, the proof and the time left by the game\'s own estimate', /RAID BY KESTREL STATE ONGOING PROOF \d+% TIME LEFT \d+(:\d\d|H \d+M)/.test(side(w, 'Planet')), side(w, 'Planet'));
check('both sides with their standing', /TERN 2 OF 3 DEFENDING/.test(side(w, 'Planet')) && /KESTREL 2 OF 2 RAIDING/.test(side(w, 'Planet')), side(w, 'Planet'));
check('the board is listed for picking', /ON THE PLANET · 3/.test(side(w, 'Selection')) && /ORE EXTRACTOR LOST/.test(side(w, 'Selection')) && /RAIDING FLEET · 2/.test(side(w, 'Selection')));
check('no recall is offered on a raid that is not yours', !/RECALL/.test(all(w)));
from(w, { type: 'rv-select', struct: '5-801' }); await settle(w);
check('a raider\'s struct shows whose it is and what it reaches', /STARFIGHTER 5-801/.test(side(w, 'Selection')) && /OWNER KESTREL/.test(side(w, 'Selection')) && /REACHES SPACE · AIR/.test(side(w, 'Selection')), side(w, 'Selection'));
const t0 = side(w, 'Planet').match(/PROOF (\d+)%/)[1];
w.__EMIT__('raid-block::' + watchLabel(w), { height: 2612440 + 4000 }); await settle(w);
check('the proof moves with the block', Number(side(w, 'Planet').match(/PROOF (\d+)%/)[1]) > Number(t0));

/* ── Your fleet on a raid ────────────────────────────────────────────── */
w = await boot({ hash: '#map/9-271', rooms: ['map'], fixtures: ['map'] });
src = new URL(frameOf(w).src);
check('a fleet is followed by its own id', src.searchParams.get('fleet') === '9-271' && !src.searchParams.has('planet') && calls(w, 'mcp_raid_view_watch')[0].args.fleetId === '9-271' && calls(w, 'mcp_raid_state')[0].args.fleetId === '9-271');
check('your replicant\'s raid is your fleet on a raid', /PLANET 2-4410 CINDER 1-300 RAIDING FLEET 9-271/.test(side(w, 'Planet')), side(w, 'Planet'));
check('the target planet and its Command Ship', /SHIELD BREACHED/.test(side(w, 'Planet')) && /ORE 640/.test(side(w, 'Planet')) && /CMD SHIP AWAY/.test(side(w, 'Planet')));
check('the proof reads as yours', /RAID PROOF BY DUSK HERON STATE ONGOING PROOF \d+% READY IN/.test(side(w, 'Planet')), side(w, 'Planet'));
check('your fleet, struct by struct', /DUSK HERON.*3 OF 3 IN THE FLEET/.test(side(w, 'Selection')) && /YOUR FLEET · 3/.test(side(w, 'Selection')) && /BATTLESHIP 3\/3/.test(side(w, 'Selection')) && /TANK 1\/3/.test(side(w, 'Selection')), side(w, 'Selection'));
from(w, { type: 'rv-select', struct: '5-900' }); await settle(w);
check('an enemy struct picked on the map is the target', /PLANETARY DEFENSE CANNON 5-900/.test(side(w, 'Planet')) && /WILL COUNTER YES/.test(side(w, 'Planet')) && /BLOCKED BY TANK/.test(side(w, 'Planet')), side(w, 'Planet'));
from(w, { type: 'rv-select', struct: '5-911' }); await settle(w);
check('one of yours is shown beside the fleet', /BATTLESHIP 5-911/.test(side(w, 'Selection')) && /REACHES LAND · WATER/.test(side(w, 'Selection')) && !/5-911/.test(side(w, 'Planet')));
click(w, 'RECALL'); await settle(w, 80);
const ticket = () => w.document.querySelector('.sx-float');
check('recall shows what will be signed before anything is sent', ticket() && /RECALL THE FLEET/.test(ticket().textContent) && /FLEET 9-271/.test(words(w, ticket())) && /LEAVES 2-4410/.test(words(w, ticket())) && /RAID ABANDONED/.test(words(w, ticket())) && calls(w, 'mcp_ticket_sign').length === 0, ticket() && ticket().textContent);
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
check('a planet that is not yours and not raided is a visit, with no raid section', /PLANET 2-500 TERN 1-61 VISITING/.test(side(w, 'Planet')) && !/LIVE|RAID BY/.test(side(w, 'Planet')), side(w, 'Planet'));
check('the route can open on the log, and an empty log says so', /NO ACTIVITY YET/.test(side(w, 'Selection')));

w = await boot({ hash: '#map/2-500/struct/5-510', rooms: ['map'], fixtures: ['map'] });
check('the route can open on a struct, in the panel and on the map', /ORE EXTRACTOR 5-510/.test(side(w, 'Selection')) && frameOf(w).src.endsWith('#struct=5-510'));

w = await boot({ hash: '#map/9-999', rooms: ['map'], fixtures: ['map'] });
check('a fleet between planets says so and is still watched', /FLEET 9-999/.test(side(w, 'Planet')) && /FLEET IS NOT AT A PLANET RIGHT NOW/.test(side(w, 'Planet')) && calls(w, 'mcp_raid_view_watch').length === 1, side(w, 'Planet'));
const arrived = (await boot({ hash: '#map/2-4410', rooms: ['map'], fixtures: ['map'] })).__FIX__.mcp_raid_state({ planetId: '2-4410' });
w.__EMIT__('raid-snapshot::' + watchLabel(w), arrived); await settle(w);
check('…and draws the planet when the fleet arrives', /PLANET 2-4410/.test(side(w, 'Planet')) && /YOUR FLEET · 3/.test(side(w, 'Selection')));

w = await boot({ hash: '#map/2-404', rooms: ['map'], fixtures: ['map'] });
check('a planet that could not be observed shows the reason, not zeros', /PLANET UNAVAILABLE: NOT FOUND/.test(side(w, 'Planet')) && !/ORE/.test(side(w, 'Planet')), side(w, 'Planet'));

w = await boot({ hash: '#map/2-223', rooms: ['map'], fixtures: ['map'], fix: { mcp_raid_state: () => { throw new Error('indexer timed out'); } } });
check('a failed read shows the backend\'s words with a retry', /INDEXER TIMED OUT/.test(side(w, 'Planet')) && /TRY AGAIN/.test(side(w, 'Planet')));
w.__FIX__.mcp_raid_state = () => ({ generation: 1, snapshot: snap });
click(w, 'TRY AGAIN'); await settle(w);
check('…and the retry reads again', /PLANET 2-223 YOURS/.test(side(w, 'Planet')));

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
done();
