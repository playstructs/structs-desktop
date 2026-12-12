// The map window (frontend/console/map-window.html, the `raid-*` windows): the Console's map screen standing alone.
// Run from the repo root: node scripts/harness-tests/sx-mapwindow.test.mjs
import { JSDOM } from './node_modules/jsdom/lib/api.js';
import { readFileSync, existsSync } from 'node:fs';
import { check, done } from './_sx.mjs';

const read = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const settle = (w, ms = 40) => new Promise(r => w.setTimeout(r, ms));
/* The page's own script order, read from the page (a script added there is loaded here). */
const PAGE = read('frontend/console/map-window.html');
const SCRIPTS = [...PAGE.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]).filter(s => s !== '../board-shim.js').map(s => (s.startsWith('../') ? 'frontend/' + s.slice(3) : 'frontend/console/' + s));

async function boot({ search = '?planet=2-223&label=raid-2-223', hash = '', width = 1680, fix = {}, stored = {}, web = false } = {}) {
  const dom = new JSDOM('<!doctype html><body class="sui-theme-player"><div id="sx-root"></div></body>', { url: 'https://app.test/console/map-window.html' + search + hash, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  Object.defineProperty(w, 'innerWidth', { value: width, writable: true, configurable: true });
  for (const k of Object.keys(stored)) w.localStorage.setItem(k, stored[k]);
  if (web) w.__BOARD_WEB__ = true;
  w.opened = []; w.open = (url, target) => { w.opened.push([url, target]); return {}; };
  for (const f of ['_base', 'map', '_mapwindow']) w.eval(read('scripts/console-fixtures/' + f + '.js'));
  Object.assign(w.__FIX__, fix);
  for (const f of SCRIPTS) w.eval(read(f));
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  await settle(w, 120);
  return w;
}
const calls = (w, command) => w.__CALLS__.filter(c => c.command === command);
/* The words of a node, one space between pieces. Hidden parts are not read. */
function words(w, node) {
  if (!node) return '';
  const out = [], walk = w.document.createTreeWalker(node, 4);
  while (walk.nextNode()) { const n = walk.currentNode; if (!n.parentElement.closest('[hidden], .hidden')) out.push(n.nodeValue); }
  return out.join(' ').replace(/\s+/g, ' ').trim();
}
const $ = (w, sel) => w.document.querySelector(sel);
const strip = w => words(w, $(w, '.mw-strip'));
const left = w => $(w, '#mw [aria-label="Planet"]'), facts = w => $(w, '#mw [aria-label="Selection"]');
const aside = w => $(w, '.mw-right'), msgs = w => $(w, '.mw-msgs'), logOf = w => $(w, '#mw [aria-label="Battle log"]');
const frameOf = w => $(w, '#mw iframe');
const control = (w, label) => [...w.document.querySelectorAll('#mw a, #mw button')].find(n => n.textContent.trim() === label || (n.getAttribute('aria-label') || '') === label);
const press = async (w, label) => { const a = control(w, label); if (!a) throw new Error('no ' + label + ' in: ' + strip(w)); a.click(); await settle(w); };
const from = (w, data) => w.dispatchEvent(new w.MessageEvent('message', { data, origin: w.location.origin, source: frameOf(w).contentWindow }));
const prefs = w => JSON.parse(w.localStorage.getItem('structs.map-window.' + new URLSearchParams(w.location.search).get('planet')) || '{}');
const GATED = /may not sign or change settings/;
const refusedCalls = async w => { const bad = []; for (const c of w.__CALLS__) { if (w.__MAPWINDOW__.GATED.includes(c.command)) bad.push(c.command); } return bad; };

/* ── A quiet planet of your own ──────────────────────────────────────── */
let w = await boot();
/* A planet's observation as the sample answers it, untouched by a later override. */
const sample = w.__FIX__.mcp_raid_state, snapOf = planet => sample({ planetId: planet }).snapshot;
let src = new URL(frameOf(w).src);
check('the window is built on the Console kit: one SUI panel in the kit\'s scaled root, no menu down the side', !!$(w, '#sx-root > #mw.sui-panel') && !$(w, '#sx-rail') && !$(w, '#sx-frame'));
check('it frames the real Map Viewer, embedded, with its corner HUD off', /\/raidview\.html$/.test(src.pathname) && src.searchParams.get('planet') === '2-223' && src.searchParams.get('embed') === '1' && src.searchParams.get('hud') === '0', frameOf(w).src);
check('the frame and the feed share the window\'s own label; nothing is watched twice', src.searchParams.get('label') === 'raid-2-223' && calls(w, 'mcp_raid_view_watch').length === 0);
check('the window says what it listens for', calls(w, 'events_listening').some(c => c.args.names.includes('raid-snapshot::raid-2-223') && c.args.names.includes('raid-log::raid-2-223')));
check('it reads who is playing with the read a map window may make, never the Console\'s', calls(w, 'mcp_inventory').some(c => c.args.player === 'primary') && (await refusedCalls(w)).length === 0, (await refusedCalls(w)).join(','));
check('the title strip: the place by its NAME and its id, whose it is, one state badge', /^OYMOP MAJOR · 2-223 YOURS QUIET/.test(strip(w)) && calls(w, 'mcp_planet_names').some(c => (c.args.ids || []).includes('2-223')), strip(w));
check('the window\'s title names the place', w.document.title === 'Structs · Map · Oymop Major · 2-223', w.document.title);
check('the state badge is the only state: no LIVE, no feed dot', $(w, '.mw-state').textContent === 'QUIET' && !/\bLIVE\b|READ NOW|CONNECTING/.test(strip(w)));
check('nothing is playing on a quiet planet: no PAUSE', !control(w, 'PAUSE') && !control(w, 'Pause the map'));
check('the window\'s controls: messages, LOG, PANELS, FULL MAP, OPEN IN CONSOLE', /LOG · 5 PANELS FULL MAP OPEN IN CONSOLE$/.test(strip(w)) && !!$(w, '.mw-tools .mw-mail'), strip(w));
check('the left panel is the place: owner card, shield, ore, power with units', /YOU .*YOURS/.test(words(w, left(w))) && /PLANET SHIELD SECURE ORE 412/.test(words(w, left(w))) && /OWNER POWER 8 MW \/ 8 MW/.test(words(w, left(w))), words(w, left(w)));
check('…structs by ambit, the planet\'s structs by state, the fleet\'s own ships and Command Ship', /SPACE 1 OF 4 · 3 OPEN/.test(words(w, left(w))) && /PLANET STRUCTS · 5/.test(words(w, left(w))) && /DEF CANNON DEFENDING/.test(words(w, left(w))) && /YOUR FLEET · CMD SHIP CMD SHIP 6 OF 6/.test(words(w, left(w))), words(w, left(w)));
check('…and the last raid as a headline', /LAST RAID · 3 D AGO KESTREL RAIDED YOU RESULT RAIDER WON/.test(words(w, left(w))), words(w, left(w)));
check('the window signs nothing: no fleet move, no recall, no way back to a screen it never came from', !/MOVE FLEET|RECALL|\bBACK\b/.test(words(w, $(w, '#mw'))) && calls(w, 'terminal_fleet_where').length === 0);
check('nothing has been said: Messages is closed and the right panel takes no room', aside(w).hidden && msgs(w).hidden && $(w, '#mw').dataset.right === 'false');
check('…and the icon carries no count', !$(w, '.mw-mail .sui-badge') && $(w, '.mw-mail').getAttribute('aria-pressed') === 'false' && $(w, '.mw-mail').getAttribute('aria-label') === 'Messages');
check('no sentence explains the panel', !/Everything said about|Nothing has been said|Quiet\b/.test(words(w, $(w, '#mw'))));

/* Selection: the right panel is the selected struct. */
from(w, { type: 'rv-select', struct: '5-29', tile: null }); await settle(w, 120);
check('a struct picked on the map opens the right panel on it', !aside(w).hidden && /ORE EXTRACTOR 5-29/.test(words(w, facts(w))) && /HEALTH 3 OF 3/.test(words(w, facts(w))) && msgs(w).hidden, words(w, facts(w)));
let shown = null; frameOf(w).contentWindow.RaidView = { showStruct: id => { shown = id; }, setPaused() {}, _queue: () => [] };
$(w, '#mw [data-struct="5-30"]').click(); await settle(w);
check('a struct picked in the left panel is selected on the map', shown === '5-30' && /ORE REFINERY 5-30/.test(words(w, facts(w))));
await press(w, 'OPEN IN CONSOLE');
check('OPEN IN CONSOLE opens the Console\'s map on the same subject and selection', JSON.stringify(calls(w, 'open_console_window').at(-1).args) === '{"route":"map/2-223/struct/5-30"}');
w.RaidView.showStruct('5-27'); await settle(w);
check('the app points an open window at a struct', /ORBITAL SHIELD GENERATOR 5-27/.test(words(w, facts(w))));
from(w, { type: 'rv-select', struct: null }); await settle(w, 120);
check('with nothing selected and nothing said the panel closes again', aside(w).hidden);
control(w, 'DOSSIER').click(); await settle(w);
check('a dossier opens in the Console (this window holds none)', calls(w, 'open_console_window').at(-1).args.route === 'lab/lookup/object/2-223');
$(w, '#mw .mw-card').click(); await settle(w);
check('the owner card opens the owner\'s dossier', calls(w, 'open_console_window').at(-1).args.route === 'lab/lookup/object/1-194');
{
  const a = w.document.createElement('a'); a.setAttribute('href', '#energy'); left(w).append(a); a.click(); await settle(w);
  check('a Console route written as a link opens the Console there', calls(w, 'open_console_window').at(-1).args.route === 'energy' && w.location.hash === '');
  a.remove();
}

/* The battle log: a drawer over the map's foot. */
check('the log is closed until LOG is pressed', logOf(w).hidden && logOf(w).closest('.mw-mid') !== null);
await press(w, 'Battle log, 5 rows');
check('LOG opens the drawer: its head, the rows in words, newest first', !logOf(w).hidden && /^BATTLE LOG · 5 \d\d\d\d-/.test(words(w, logOf(w))) && !!control(w, 'Close the battle log') && /11:06 · Kestrel: Starfighter → Planetary Defense Cannon \(smart\), 2 dmg.*09:10 · Raid by Kestrel on You/.test(words(w, logOf(w))), words(w, logOf(w)));
check('…and LOG is marked pressed', control(w, 'Battle log, 5 rows').getAttribute('aria-pressed') === 'true');
w.__EMIT__('raid-log::raid-2-223', { rows: [{ time: '11:09', date: '2026-12-11', category: 'shield_change', kind: 'defense', detail: '<b>Shield</b> fell to 40' }] }); await settle(w);
check('a live row lands on top, as text, and is counted', /BATTLE LOG · 6 .*11:09 · <b>Shield<\/b> fell to 40.*11:06/.test(words(w, logOf(w))) && !$(w, '#mw b') && !!control(w, 'Battle log, 6 rows'));
w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await settle(w);
check('Escape puts the drawer away', logOf(w).hidden);

/* PANELS and FULL MAP. */
await press(w, 'Side panels');
check('PANELS lists the two side panels', /LEFT PANEL RIGHT PANEL/.test(words(w, $(w, '.mw-menu'))) && [...w.document.querySelectorAll('.mw-menu input')].every(i => i.checked));
{ const box = $(w, '.mw-menu input'); box.checked = false; box.dispatchEvent(new w.Event('change')); await settle(w); }
check('a panel put away is hidden and remembered for this window', left(w).hidden && $(w, '#mw').dataset.left === 'false' && prefs(w).left === false && prefs(w).right === true);
w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await settle(w);
check('Escape closes the list', !$(w, '.mw-menu'));
{ const d = frameOf(w).contentDocument; if (!d.documentElement) d.append(d.createElement('html')); d.documentElement.setAttribute('data-hud', 'off'); }
await press(w, 'Full map');
check('FULL MAP hides both panels and gives the map its own corner HUD', $(w, '#mw').classList.contains('mw-full') && left(w).hidden && aside(w).hidden && !frameOf(w).contentDocument.documentElement.hasAttribute('data-hud') && prefs(w).full === true);
check('…and the strip stays, with the same button to bring them back', control(w, 'Bring the panels back').getAttribute('aria-pressed') === 'true' && /OPEN IN CONSOLE/.test(strip(w)));
await press(w, 'Bring the panels back');
check('the same button brings the panels back as they were (the left one still put away)', !$(w, '#mw').classList.contains('mw-full') && left(w).hidden && frameOf(w).contentDocument.documentElement.getAttribute('data-hud') === 'off' && prefs(w).full === false);

w = await boot({ stored: { 'structs.map-window.2-223': JSON.stringify({ left: false, right: true, full: false }) } });
check('the choice is there the next time this window opens', left(w).hidden && $(w, '#mw').dataset.left === 'false');
w = await boot({ search: '?planet=2-8812&label=raid-2-8812', stored: { 'structs.map-window.2-223': JSON.stringify({ left: false }) } });
check('…and belongs to that window alone', !left(w).hidden);

/* ── Messages ────────────────────────────────────────────────────────── */
check('a planet people have spoken about opens with Messages in the right panel', !aside(w).hidden && !msgs(w).hidden && /^MESSAGES · 3 OPEN /.test(words(w, msgs(w))) && !!control(w, 'Close messages'), words(w, msgs(w)));
check('the rows are the kit\'s: who, when, what; yours marked; room events left out', w.document.querySelectorAll('.mw-msg').length === 3 && /TERN \[OH\] 9 MIN Kestrel is on my cannon/.test(words(w, msgs(w))) && /YOU 7 MIN Two starfighters/.test(words(w, msgs(w))) && !/joined/.test(words(w, msgs(w))), words(w, msgs(w)));
check('a stranger\'s words are text, never markup', !$(w, '.mw-msgs img') && /<img src=x onerror=alert\(1\)> hold the water slots/.test(words(w, msgs(w))));
check('the conversation is read once, from the place\'s own room', calls(w, 'matrix_object_room').length === 1 && calls(w, 'matrix_object_room')[0].args.objectId === '2-8812' && calls(w, 'matrix_timeline').length === 1 && calls(w, 'matrix_timeline')[0].args.roomId === w.__MAPWINDOW__.ASH && calls(w, 'matrix_object_chatter').length === 0);
check('the composer: a face, one line, send', !!$(w, '.mw-compose .mw-face .pp') && w.document.querySelectorAll('.mw-compose input').length === 1 && $(w, '.mw-compose input').placeholder === 'MESSAGE' && $(w, '.mw-compose .sui-screen-btn').textContent === 'SEND' && $(w, '.mw-compose .mw-face').getAttribute('aria-label') === 'SPEAKING AS YOU');
check('what is on screen has been seen: no count on the icon', !$(w, '.mw-mail .sui-badge') && $(w, '.mw-mail').getAttribute('aria-pressed') === 'true');
const type = async (w, text, enter) => { const i = $(w, '.mw-compose input'); i.value = text; i.dispatchEvent(new w.Event('input')); if (enter) i.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); else $(w, '.mw-compose .sui-screen-btn').click(); await settle(w, 80); };
await type(w, 'On my way.');
check('a line is posted through the path the old rail used: matrix_send, to that room, and nothing more', calls(w, 'matrix_send').length === 1 && JSON.stringify(calls(w, 'matrix_send')[0].args) === JSON.stringify({ guildId: '0-1', roomId: w.__MAPWINDOW__.ASH, body: 'On my way.', msgtype: null }) && calls(w, 'matrix_object_room_create').length === 0);
check('…the line is cleared and the conversation read again', $(w, '.mw-compose input').value === '' && /YOU 0 S On my way\./.test(words(w, msgs(w))) && /^MESSAGES · 4/.test(words(w, msgs(w))), words(w, msgs(w)));
await type(w, '/me waves', true);
check('Enter sends; /me is an emote, as in Messages', calls(w, 'matrix_send').length === 2 && calls(w, 'matrix_send')[1].args.body === 'waves' && calls(w, 'matrix_send')[1].args.msgtype === 'm.emote');
await type(w, '/raid 2-1');
check('any other command is not posted as a message', calls(w, 'matrix_send').length === 2 && /A COMMAND IS NOT A MESSAGE/.test(words(w, msgs(w))));
await type(w, '//literal');
check('// is a literal slash', calls(w, 'matrix_send').at(-1).args.body === '/literal');
{
  const writes = w.__CALLS__.map(c => c.command).filter(c => !/^(mcp_planet_names|mcp_raid_state|mcp_raid_log|mcp_raids|mcp_inventory|mcp_object_records|matrix_refs|matrix_state|matrix_object_room|matrix_timeline|matrix_object_chatter|events_listening)$/.test(c));
  check('everything the window wrote is a message', writes.every(c => c === 'matrix_send'), writes.join(','));
}
check('the right panel is never wider than a quarter of the window', /width:\s*min\(272px,\s*25%\)/.test(read('frontend/console/map-window.css').match(/\.mw-right \{[^}]*\}/)[0]) && /\.mw-right\.mw-drawer \{[^}]*\}/.test(read('frontend/console/map-window.css')) && !/width/.test(read('frontend/console/map-window.css').match(/\.mw-right\.mw-drawer \{[^}]*\}/)[0]));
await press(w, 'Close messages');
check('Messages is put away from its own head, and stays away', msgs(w).hidden && prefs(w).msgs === false && $(w, '.mw-mail').getAttribute('aria-pressed') === 'false');

/* Unread: the count on the icon. */
w = await boot({ search: '?planet=2-8812&label=raid-2-8812', stored: { 'structs.map-window.2-8812': JSON.stringify({ msgs: false }), 'structs.map-window.seen.2-8812': '$a1' } });
check('closed, the icon counts what others said since you last looked (never your own lines)', msgs(w).hidden && $(w, '.mw-mail .sui-badge').textContent === '1' && $(w, '.mw-mail').getAttribute('aria-label') === 'Messages: 1 unread', $(w, '.mw-mail').outerHTML);
w.__MAPWINDOW__.T[w.__MAPWINDOW__.ASH].push(w.__MAPWINDOW__.msg('a9', '1-88', 'Kestrel', 'KST', 'Too late.', 0));
w.__EMIT__('matrix::timeline', { guild_id: '0-1', room_id: w.__MAPWINDOW__.ASH, messages: [{ event_id: '$a9', body: 'Too late.' }] }); await settle(w, 80);
check('a line that arrives is counted at once', $(w, '.mw-mail .sui-badge').textContent === '2' && msgs(w).hidden);
w.__EMIT__('matrix::timeline', { guild_id: '0-1', room_id: '!other:hs', messages: [{ event_id: '$x', body: 'elsewhere' }] }); await settle(w, 80);
check('…and one from another room is not read at all', calls(w, 'matrix_timeline').length === 2);
await press(w, 'Messages: 2 unread');
check('opening it shows them and clears the count', !msgs(w).hidden && /KESTREL \[KST\] 0 S Too late\./.test(words(w, msgs(w))) && !$(w, '.mw-mail .sui-badge') && w.localStorage.getItem('structs.map-window.seen.2-8812') === '$a9');

/* A place with no room yet: speaking makes it. */
w = await boot();
await press(w, 'Messages');
check('opened by hand on a silent planet: the kit\'s empty state, in capitals', !msgs(w).hidden && /^MESSAGES NO MESSAGES SEND$/.test(words(w, msgs(w))) && $(w, '.mw-msg-list .sui-text-hint').textContent === 'NO MESSAGES', words(w, msgs(w)));
check('…read as mentions until the place has a room', calls(w, 'matrix_object_chatter').length === 1 && calls(w, 'matrix_object_chatter')[0].args.objectId === '2-223' && calls(w, 'matrix_timeline').length === 0);
await type(w, 'Anyone here?');
check('speaking joins the place\'s room, then posts: the old rail\'s two commands with its arguments', JSON.stringify(calls(w, 'matrix_object_room_create').map(c => c.args)) === '[{"objectId":"2-223","guildId":"0-1"}]' && JSON.stringify(calls(w, 'matrix_send').map(c => c.args)) === '[{"guildId":"0-1","roomId":"!obj-2-223:matrix.oh.test","body":"Anyone here?","msgtype":null}]');
check('…and the line is read back from that room', /YOU 0 S Anyone here\?/.test(words(w, msgs(w))), words(w, msgs(w)));
w = await boot({ fix: { matrix_send: () => { throw 'M_FORBIDDEN: you are not allowed to post here'; } }, search: '?planet=2-8812&label=raid-2-8812' });
await type(w, 'Hello');
check('a refusal is shown in the backend\'s words and the line is kept', /M_FORBIDDEN: YOU ARE NOT ALLOWED TO POST HERE/.test(words(w, msgs(w))) && $(w, '.mw-compose input').value === 'Hello');
w = await boot({ fix: { matrix_state: { identities: { '0-1': { key: '0-1', phase: 'signed_out', as_player: null, capabilities: { read: false, send: false } } }, unread: { count: 0, mention: false }, seq: 9 } } });
await press(w, 'Messages');
check('signed out of Messages: the state in two words, a door to Messages, no composer', /^MESSAGES SIGNED OUT MESSAGES$/.test(words(w, msgs(w))) && !$(w, '.mw-msgs .mw-compose') && calls(w, 'matrix_object_chatter').length === 0, words(w, msgs(w)));

/* ── A raid, live ────────────────────────────────────────────────────── */
w = await boot({ search: '?planet=2-8812&label=raid-2-8812' });
check('the strip names the planet and its owner with their guild tag', /^ASHFALL · 2-8812 OWNER TERN 1-61 \[OH\] RAID LIVE PAUSE/.test(strip(w)), strip(w));
check('the badge is RAID LIVE, in the destructive tone', $(w, '.mw-state').textContent === 'RAID LIVE' && $(w, '.mw-state').classList.contains('sui-mod-destructive'));
check('the right panel holds the raid\'s facts: both sides, its state, the proof, the time left', /^RAID KESTREL RAIDS TERN STATE ONGOING PROOF \d+% PROOF NEEDS \d+ ZEROS · RANGE 28,000 TIME LEFT/.test(words(w, facts(w))) && /SIDES TERN 2 OF 3 DEFENDING KESTREL 2 OF 2 RAIDING/.test(words(w, facts(w))), words(w, facts(w)));
check('…over Messages', !msgs(w).hidden && facts(w).nextElementSibling === msgs(w));
check('the left panel says what is at stake and how long is left', /SHIELD BREACHED ORE AT RISK 418 TIME LEFT/.test(words(w, left(w))) && /RAIDING FLEET · 1 IN SLOTS \+ CMD SHIP/.test(words(w, left(w))) && !/LAST RAID/.test(words(w, left(w))), words(w, left(w)));
{
  let held = null; frameOf(w).contentWindow.RaidView = { setPaused: on => { held = on; }, _queue: () => [], showStruct() {} };
  await press(w, 'Pause the map');
  check('PAUSE holds the map\'s own motion and becomes RESUME', held === true && !!control(w, 'RESUME') && control(w, 'Resume the map').getAttribute('aria-pressed') === 'true');
  await press(w, 'Resume the map');
  check('…and RESUME lets it go', held === false && !!control(w, 'PAUSE'));
}
from(w, { type: 'rv-select', struct: '5-801' }); await settle(w, 120);
check('a selection takes the raid\'s place in the right panel; the clock stays on the left', /^STARFIGHTER 5-801/.test(words(w, facts(w))) && /OWNER KESTREL/.test(words(w, facts(w))) && /TIME LEFT/.test(words(w, left(w))));
{
  const snap = w.__FIX__.mcp_raid_state({ planetId: '2-8812' }).snapshot;
  Object.assign(snap, { raid_status: 'attackerDefeated', owner_defenses_secure: true, fetched_at_ms: Date.now() + 5000 });
  w.__EMIT__('raid-snapshot::raid-2-8812', { generation: 2, snapshot: snap }); await settle(w, 80);
  check('when the raid ends the badge is QUIET and PAUSE is gone', $(w, '.mw-state').textContent === 'QUIET' && !control(w, 'PAUSE'), strip(w));
  frameOf(w).contentWindow.RaidView = { setPaused() {}, _queue: () => [{ kind: 'attack' }], showStruct() {} };
  await settle(w, 1100);
  check('…and back while a replay plays on the map', !!control(w, 'PAUSE'));
}

/* A raid on your own planet: the clock is yours to answer in. */
w = await boot({ fix: { mcp_raid_state: () => { const s = snapOf('2-223'); Object.assign(s, { raid_status: 'ongoing', raider_id: '1-88', raider_name: 'Kestrel', raiding_fleet: '9-88', block_start_raid: 2612400, owner_defenses_secure: false }); return { generation: 1, snapshot: s }; } } });
check('raided: RESPOND WITHIN on the left, with the two doors that answer it', /RESPOND WITHIN (\d+:\d\d|\d+ (H|D)) DEFEND RALLY THE GUILD/.test(words(w, left(w))) && /^RAID ON YOU KESTREL RAIDS YOU/.test(words(w, facts(w))), words(w, left(w)));
control(w, 'DEFEND').click(); await settle(w);
check('…which open the Console', calls(w, 'open_console_window').at(-1).args.route === 'armada/orders/defend');

/* ── Mined out, shield down ──────────────────────────────────────────── */
w = await boot({ search: '?planet=2-95905&label=raid-2-95905' });
check('a mined-out planet says MINED OUT, never VULNERABLE, and offers no PAUSE', $(w, '.mw-state').textContent === 'MINED OUT' && /STATE MINED OUT/.test(words(w, left(w))) && !/VULNERABLE|SHIELD DOWN/.test(words(w, $(w, '#mw'))) && !control(w, 'PAUSE'), strip(w));
w = await boot({ search: '?planet=2-500&label=raid-2-500' });
check('no events: LOG is absent', !/\bLOG\b/.test(strip(w)) && logOf(w).hidden, strip(w));
w = await boot({ search: '?planet=2-500&label=raid-2-500', fix: { mcp_raid_state: () => { const s = snapOf('2-500'); s.owner_defenses_secure = false; return { generation: 1, snapshot: s }; } } });
check('a planet whose owner is away reads SHIELD DOWN', $(w, '.mw-state').textContent === 'SHIELD DOWN' && $(w, '.mw-state').classList.contains('sui-mod-warning') && !control(w, 'PAUSE'));
w = await boot({ search: '?planet=2-404&label=raid-2-404' });
check('a planet that cannot be read says so, with no badge', /PLANET UNAVAILABLE: NOT FOUND/.test(words(w, left(w))) && !$(w, '.mw-state') && !!control(w, 'READ AGAIN'), words(w, left(w)));

/* ── A fleet's window ────────────────────────────────────────────────── */
w = await boot({ search: '?fleet=9-271&label=raid-9-271' });
src = new URL(frameOf(w).src);
check('a fleet window follows the fleet', src.searchParams.get('fleet') === '9-271' && calls(w, 'mcp_raid_state')[0].args.fleetId === '9-271' && /^FLEET 9-271 · AT BRELL IV · 2-4410 OWNER CINDER 1-300 RAID LIVE PAUSE/.test(strip(w)), strip(w));
check('your replicant\'s raid is read here, and left to the Console to recall', /YOUR FLEET · 2 IN SLOTS \+ CMD SHIP/.test(words(w, left(w))) && /^RAID PROOF DUSK HERON RAIDS CINDER/.test(words(w, facts(w))) && /READY IN/.test(words(w, left(w))) && !/RECALL|MOVE FLEET/.test(words(w, $(w, '#mw'))), words(w, left(w)));
check('its messages are the fleet\'s own', calls(w, 'matrix_object_room')[0].args.objectId === '9-271');

/* ── Narrow ──────────────────────────────────────────────────────────── */
w = await boot({ search: '?planet=2-8812&label=raid-2-8812', width: 1000 });
check('under 1100 wide the left panel is one line under the strip', $(w, '#mw').classList.contains('mw-narrow') && left(w).hidden && !$(w, '.mw-line').hidden && /^SHIELD BREACHED ORE 418 STRUCTS 2 OF 3 FLEETS 1 TIME LEFT/.test(words(w, $(w, '.mw-line'))), words(w, $(w, '.mw-line')));
check('…and the right panel is a drawer over the map', aside(w).classList.contains('mw-drawer') && !aside(w).hidden && /position:\s*absolute/.test(read('frontend/console/map-window.css').match(/\.mw-right\.mw-drawer \{[^}]*\}/)[0]));
w.innerWidth = 1400; w.dispatchEvent(new w.Event('resize')); await settle(w);
check('widened, the panels stand beside the map again', !$(w, '#mw').classList.contains('mw-narrow') && !left(w).hidden && $(w, '.mw-line').hidden && !aside(w).classList.contains('mw-drawer'));
w = await boot({ width: 1000 });
check('narrow and quiet: one line, no drawer', !$(w, '.mw-line').hidden && aside(w).hidden && /^SHIELD SECURE ORE 412 POWER 8 MW \/ 8 MW STRUCTS 5 OF 5 FLEETS 1$/.test(words(w, $(w, '.mw-line'))), words(w, $(w, '.mw-line')));

/* ── Text size ───────────────────────────────────────────────────────── */
w = await boot({ stored: { 'structs.console.text': 'large' } });
check('the Console\'s text size is honoured', w.document.documentElement.dataset.text === 'large');
w.localStorage.setItem('structs.console.text', 'small'); w.dispatchEvent(new w.StorageEvent('storage', { key: 'structs.console.text', newValue: 'small' })); await settle(w);
check('…and followed when the Console changes it', w.document.documentElement.dataset.text === 'small');
w.ConsoleTextSize('xlarge');
check('…and from the menu bar', w.document.documentElement.dataset.text === 'xlarge' && w.localStorage.getItem('structs.console.text') === 'xlarge');
w = await boot();
check('unset, it is the Console\'s default', w.document.documentElement.dataset.text === 'medium');
check('the window loads the kit\'s stylesheet and scales in the kit\'s root', /href="kit\.css"/.test(PAGE) && /href="map-window\.css"/.test(PAGE) && /<div id="sx-root">/.test(PAGE));

/* ── The way back to a raid warning ──────────────────────────────────── */
{
  const route = 'comms/0-1/' + encodeURIComponent('!guild:matrix.oh.test') + '/event/' + encodeURIComponent('$warn1') + '/warning/' + encodeURIComponent('@1-61:matrix.oh.test');
  w = await boot({ search: '?planet=2-223&label=raid-2-223&warning=' + encodeURIComponent(route), fix: { open_console_workspace: null } });
  const back = $(w, '#rv-warning-origin');
  check('a window opened from a raid warning offers the way back, in the strip', !!back && !back.classList.contains('hidden') && back.textContent === 'BACK TO WARNING' && back.closest('.mw-strip') !== null);
  await back.onclick();
  check('…which opens that warning', calls(w, 'open_console_workspace').length === 1 && calls(w, 'open_console_workspace')[0].args.route === route);
  w.setRaidWarningOrigin(null);
  check('…and is absent otherwise', back.classList.contains('hidden'));
}

/* ── In a browser (the web board) ────────────────────────────────────── */
w = await boot({ search: '?planet=2-223', web: true });
check('a browser tab has no window label: it watches for itself, as the Console\'s map does', calls(w, 'mcp_raid_view_watch').length === 1 && /^board:web-map[a-z0-9]{12}$/.test(calls(w, 'mcp_raid_view_watch')[0].args.label) && new URL(frameOf(w).src).searchParams.get('label') === calls(w, 'mcp_raid_view_watch')[0].args.label);
await press(w, 'OPEN IN CONSOLE');
check('…and its doors open the Console in a tab', w.opened.length === 1 && w.opened[0][0] === 'index.html#map/2-223' && calls(w, 'open_console_window').length === 0);
w = await boot({ search: '?planet=nope' });
check('a window with no place says so and frames nothing', /NO PLANET OR FLEET CHOSEN/.test(words(w, $(w, '#mw'))) && !frameOf(w) && calls(w, 'mcp_raid_state').length === 0);

/* ── Every opener leads here ─────────────────────────────────────────── */
{
  const rust = read('src-tauri/src/mcp/raid_view.rs'), room = read('frontend/console/room-map.js');
  check('the desktop app opens a map window on this page', /pub const WINDOW_PAGE: &str = "console\/map-window\.html";/.test(rust) && /format!\("\{WINDOW_PAGE\}\?\{\}&label=\{\}\{\}\{\}"/.test(rust) && /let url = window_url\(target, &label, struct_id, warning_route\);/.test(rust) && !/"raidview\.html/.test(rust));
  check('deep links and notifications open it through the same function', /raid_view::\{open_window, parse_target\}/.test(read('src-tauri/src/deeplink.rs')) && /raid_view::open_window\(/.test(read('src-tauri/src/notifications.rs')));
  check('the Console\'s pop-out opens it: the app\'s window on the desktop, this page in a browser tab', /WINDOW_PAGE = ROOT \+ 'console\/map-window\.html'/.test(room) && /window\.open\(WINDOW_PAGE \+ '\?' \+ kind \+ '=' \+ encodeURIComponent\(id\)/.test(room) && /await S\.openMap\(id\)/.test(room));
  check('the Console\'s map and the window draw with the same code', /window\.ConsoleMap = \{ mount/.test(room) && /window\.ConsoleMap\.mount\(/.test(read('frontend/console/map-window.js')) && !/function (raidSec|summarySec|structSec|lastRaid|logView)\b/.test(read('frontend/console/map-window.js')));
  check('the page ships', existsSync(new URL('../../frontend/console/map-window.html', import.meta.url)));
  check('nothing is written into the page as markup', !/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(read('frontend/console/map-window.js')));
  const old = read('frontend/raidview.html'), js = read('frontend/raidview.js');
  check('the old window\'s own chrome is gone from the Map Viewer page', !/rv-where-chip|rv-chat-open|rv-warning-origin|rv-scene-bar/.test(old) && !/dressAlone|rv-scene-bar|rv-chat-close|structs\.raidview\.comms/.test(js));
}
done();
