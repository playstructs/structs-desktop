// The map window (frontend/console/map-window.html, the `raid-*` windows): the map edge to edge with the game's
// own HUD over it. The board, the Unit Tile HUD and both Action Bars are the framed Map Viewer's own
// (raidview.test.mjs covers them, `win=1`); this suite covers what the window draws over the frame.
// Run from the repo root: node scripts/harness-tests/sx-mapwindow.test.mjs
import { JSDOM } from './node_modules/jsdom/lib/api.js';
import { readFileSync, existsSync } from 'node:fs';
import { check, done } from './_sx.mjs';

const read = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const settle = (w, ms = 40) => new Promise(r => w.setTimeout(r, ms));
/* The page's own script order, read from the page (a script added there is loaded here). */
const PAGE = read('frontend/console/map-window.html');
const SCRIPTS = [...PAGE.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]).filter(s => s !== '../board-shim.js').map(s => (s.startsWith('../') ? 'frontend/' + s.slice(3) : 'frontend/console/' + s));
const BODY = /<body[^>]*>([\s\S]*?)<script/.exec(PAGE)[1];

async function boot({ search = '?planet=2-223&label=raid-2-223', hash = '', width = 1680, fix = {}, stored = {}, web = false } = {}) {
  const dom = new JSDOM('<!doctype html><body class="sui-theme-player">' + BODY + '</body>', { url: 'https://app.test/console/map-window.html' + search + hash, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  Object.defineProperty(w, 'innerWidth', { value: width, writable: true, configurable: true });
  for (const k of Object.keys(stored)) w.localStorage.setItem(k, stored[k]);
  if (web) w.__BOARD_WEB__ = true;
  w.opened = []; w.open = (url, target) => { w.opened.push([url, target]); return {}; };
  for (const f of ['_base', '_mapwindow']) w.eval(read('scripts/console-fixtures/' + f + '.js'));
  Object.assign(w.__FIX__, fix);
  for (const f of SCRIPTS) w.eval(read(f));
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  await settle(w, 140);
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
const $ = (w, sel) => w.document.querySelector(sel), $$ = (w, sel) => [...w.document.querySelectorAll(sel)];
const cell = (w, key) => $(w, '.mw-top [data-hud="' + key + '"]');
const theme = n => (n && /sui-theme-(player|enemy)/.exec(n.className) || [])[1];
const frameOf = w => $(w, '#mw iframe');
const control = (w, label) => $$(w, '#mw a, #mw button').find(n => !n.closest('[hidden]') && (n.textContent.trim() === label || (n.getAttribute('aria-label') || '') === label));
const press = async (w, label) => { const a = control(w, label); if (!a) throw new Error('no ' + label + ' in: ' + words(w, $(w, '#mw'))); a.click(); await settle(w); };
const from = (w, data) => w.dispatchEvent(new w.MessageEvent('message', { data, origin: w.location.origin, source: frameOf(w).contentWindow }));
const key = (w, k) => w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
/* The framed Map Viewer, as the window drives it: every call is kept. */
function engine(w, more) {
  const told = [];
  frameOf(w).contentWindow.RaidView = Object.assign({
    setZoomStep: s => told.push(['zoom', s]), cameraBand: (a, inset) => told.push(['band', a, inset]), setSides: s => told.push(['sides', s]), setInsets: (t, b) => told.push(['insets', t, b]),
    showStruct: id => told.push(['show', id]), clearSelection: () => told.push(['clear']), setPaused: on => told.push(['paused', on]), _queue: () => [], _playing: () => false,
  }, more || {});
  return told;
}
const GATED = w => w.__CALLS__.filter(c => w.__MAPWINDOW__.GATED.includes(c.command)).map(c => c.command);
const drawer = w => $(w, '.mw-drawer'), ticket = w => $(w, '.mw-ticket'), ticker = w => $(w, '#hud-ticker');
/* (F) Press a control of the docked ticket (its verb shares a word with the door that opened it). */
const tpress = async (w, label) => { const a = [...ticket(w).querySelectorAll('a, button')].find(n => n.textContent.trim() === label); if (!a) throw new Error('no ' + label + ' in the ticket: ' + words(w, ticket(w))); a.click(); await settle(w); };

/* ── Your own planet, quiet: the default ─────────────────────────────── */
let w = await boot();
let src = new URL(frameOf(w).src);
check('the window is the map edge to edge: the framed Map Viewer, its corner HUD off, in the window\'s own mode', /\/raidview\.html$/.test(src.pathname) && src.searchParams.get('planet') === '2-223'
  && src.searchParams.get('embed') === '1' && src.searchParams.get('hud') === '0' && src.searchParams.get('win') === '1', frameOf(w).src);
check('nothing stands beside the map: no title strip, no side panel, no Console menu', !$(w, '.mw-strip') && !$(w, '.mw-left') && !$(w, '.mw-right') && !$(w, '.mw-side') && !$(w, '#sx-rail') && frameOf(w).parentElement.id === 'mw');
check('the frame and the feed share the window\'s own label; nothing is watched twice', src.searchParams.get('label') === 'raid-2-223' && calls(w, 'mcp_raid_view_watch').length === 0);
check('the window says what it listens for', calls(w, 'events_listening').some(c => c.args.names.includes('raid-snapshot::raid-2-223') && c.args.names.includes('raid-log::raid-2-223')));
check('it reads who is playing with the read a map window may make, never the Console\'s', calls(w, 'mcp_inventory').some(c => c.args.player === 'primary') && GATED(w).length === 0, GATED(w).join(','));
check('the HUD is the game\'s Status Bar: three cells of its own class on one row', !!$(w, '#mw-hud > .sui-status-bar.mw-top') && ['where', 'tools', 'readings'].every(k => cell(w, k) && cell(w, k).classList.contains('sui-status-bar-panel'))
  && $$(w, '.mw-top .mw-line').length === 1 && !cell(w, 'raid'));
check('no Console kit on the map surface: sections, tables and chips are drawn only inside drawers', !$(w, '#mw-hud .sx-sec, #mw-hud .t, #mw-hud .sx-chip, #mw-over .sx-sec, #mw-over .t'));
check('the place cell: the planet by NAME (the names read), yours in the player theme; the owner is not named here (they stand in a Player Chunk)', /^DOCKSIDE$/.test(words(w, cell(w, 'where')))
  && calls(w, 'mcp_planet_names').some(c => (c.args.ids || []).includes('2-223')) && theme(cell(w, 'where')) === 'player' && !$(w, '.mw-top [data-owner]') && !cell(w, 'where').querySelector('.sx-pp')
  && $(w, '[data-place="2-223"]').dataset.named === '1' && $(w, '[data-place="2-223"]').getAttribute('aria-label') === 'Planet Dockside 2-223. Opens its page', words(w, cell(w, 'where')));
check('…no id is shown, and nothing is the matter: no state badge', !/2-223|1-194/.test(words(w, $(w, '#mw-hud'))) && !$(w, '.mw-top .sui-badge'));
check('the window\'s title names the place', w.document.title === 'Structs · Map · Dockside · 2-223', w.document.title);
check('…the roster button is there; no way to move a fleet onto your own planet', !!control(w, 'Roster') && control(w, 'Roster').querySelector('.sui-icon-deployed-structs') && !control(w, 'Move your fleet here'));
check('the tools cell: zoom, messages (no count), the log, the dossier; no PAUSE while nothing plays', ['Zoom in to the game\'s size', 'Messages', 'Battle log', 'Open its page'].every(l => cell(w, 'tools').contains(control(w, l)))
  && !control(w, 'Pause the map') && words(w, cell(w, 'tools')) === '' && theme(cell(w, 'tools')) === 'player', words(w, cell(w, 'tools')));
const reading = (w, k) => $(w, '.mw-top [data-reading="' + k + '"]');
check('the readings: the game\'s shield component, secure, with no countdown', /img\/non_standard_icons\/shield_secure_player\.png$/.test(reading(w, 'shield').querySelector('.planetary-shield-symbol-wrapper img').src)
  && words(w, reading(w, 'shield')) === '' && reading(w, 'shield').dataset.suiCheatsheet === 'shield-secure');
check('…no Command Ship reading while it is online and home: the gate is shut, and its health is on its tile', !reading(w, 'command') && !/6\/6/.test(words(w, $(w, '#mw-hud'))) && !cell(w, 'readings').querySelector('.icon-cmd-post'));
check('…ore as the game writes it: the value, the unit small', reading(w, 'ore').querySelector('.sui-icon-alpha-ore') && reading(w, 'ore').querySelector('.sui-text-paragraph').firstChild.nodeValue === '412'
  && reading(w, 'ore').querySelector('small.sui-unit').textContent === 'g');
check('…and, on your own planet, power in the game\'s NET form: signed, the unit small', reading(w, 'power').querySelector('.energy-usage-net .energy-usage-value').textContent === '+25.00'
  && reading(w, 'power').querySelector('.energy-usage-net .energy-usage-unit').textContent === 'MW' && !!reading(w, 'power').querySelector('.sui-icon-energy') && !reading(w, 'power').querySelector('.sui-text-warning'));
check('every HUD button is named', $$(w, '#mw-hud a').every(a => (a.getAttribute('aria-label') || '').length > 3));
check('focus order: the place, the tools, the readings, the rail, then the map', (() => {
  const order = [cell(w, 'where'), cell(w, 'tools'), cell(w, 'readings'), $(w, '.mw-rail'), frameOf(w)];
  return order.every((n, i) => !i || (order[i - 1].compareDocumentPosition(n) & 4) === 4);
})());

/* Zoom: two steps, 0.5 by default. */
let told = engine(w);
check('the map opens at half size', $(w, '#mw').dataset.zoom === '0.5' && control(w, 'Zoom in to the game\'s size').dataset.zoom === '0.5' && !!control(w, 'Zoom in to the game\'s size').querySelector('.icon-add'));
await press(w, 'Zoom in to the game\'s size');
check('the zoom control steps to the game\'s size', JSON.stringify(told.filter(t => t[0] === 'zoom')) === '[["zoom",1]]' && $(w, '#mw').dataset.zoom === '1' && !!control(w, 'Zoom out to half size').querySelector('.icon-subtract'));
await press(w, 'Zoom out to half size');
check('…and back to half; there is no third step', JSON.stringify(told.filter(t => t[0] === 'zoom')) === '[["zoom",1],["zoom",0.5]]' && !!control(w, 'Zoom in to the game\'s size'));

/* The ambit rail. */
const rail = w => $(w, '.mw-rail'), lit = w => $$(w, '.mw-rail a[aria-current="true"]').map(a => a.dataset.ambit).join();
check('the rail: four ambit icons in the game\'s order, in the game\'s cell, at the left edge', rail(w).classList.contains('sui-status-bar-panel') && $$(w, '.mw-rail a').map(a => a.dataset.ambit).join() === 'space,air,land,water'
  && ['space', 'air', 'land', 'water'].every(a => rail(w).querySelector('.sui-icon-' + a)) && rail(w).getAttribute('role') === 'navigation');
check('…the default camera lights space, air and land', lit(w) === 'space,air,land');
check('…icons only: no slot counts beside them, on your own planet either', $$(w, '.mw-rail a').every(a => a.textContent === '') && $(w, '.mw-rail [data-ambit="land"]').getAttribute('aria-label') === 'Land. In view', $(w, '.mw-rail [data-ambit="land"]').getAttribute('aria-label'));
from(w, { type: 'rv-view', zoom: 0.5, height: 1050, bands: { space: { y: -700, h: 128 }, air: { y: -316, h: 128 }, land: { y: 68, h: 128 }, water: { y: 452, h: 128 } } }); await settle(w);
check('…and follows the camera: an icon is lit while its band\'s first row is in view', lit(w) === 'land,water', lit(w));
$(w, '.mw-rail [data-ambit="space"]').click(); await settle(w);
check('pressing an ambit scrolls the map to that band', told.some(t => t[0] === 'band' && t[1] === 'space'));

/* Nothing is open by default. */
check('drawers are shut by default, the ticket is not there, the ticker is empty', drawer(w).hidden && ticket(w).hidden && ticker(w).classList.contains('hidden') && $(w, '#mw').dataset.drawer === '');
check('the ticker is the game\'s own piece', ticker(w).classList.contains('hud-ticker') && ticker(w).getAttribute('aria-live') === 'polite');

/* Doors into the Console. */
await press(w, 'Open its page');
check('the dossier button asks the Console for the place\'s dossier', JSON.stringify(calls(w, 'open_console_window').at(-1).args) === '{"route":"lab/dossier/2-223"}');
from(w, { type: 'rv-dossier', player: '1-194' }); await settle(w);
check('…a Player Chunk\'s portrait opens that player\'s dossier, the planet its own', JSON.stringify(calls(w, 'open_console_window').at(-1).args) === '{"route":"lab/dossier/1-194"}' && ($(w, '[data-place="2-223"]').click(), true));
{
  await settle(w);
  const before = calls(w, 'open_console_window').length;
  from(w, { type: 'rv-dossier', player: '1-194/../x' }); from(w, { type: 'rv-dossier', player: 7 }); from(w, { type: 'rv-dossier', player: '2-223' }); await settle(w);
  check('…and only a whole player id is opened', calls(w, 'open_console_window').length === before, JSON.stringify(calls(w, 'open_console_window').slice(before)));
}
{
  const sides = told.filter(t => t[0] === 'sides').at(-1)[1];
  check('on your own planet the owner (you) keeps the bottom-left Player Chunk: no viewer seat is asked for, and the portrait is named', sides.viewer === null && sides.def === 'player'
    && sides.says.owner === 'Owner: Meridian of OH. Opens their page' && sides.says.viewer === '', JSON.stringify(sides));
}
check('there is no way back into a Console map screen', !control(w, 'OPEN IN CONSOLE') && !control(w, 'FULL MAP') && !control(w, 'PANELS') && !calls(w, 'open_console_window').some(c => /^map/.test(c.args.route || '')));

/* The roster drawer and the Escape order. */
await press(w, 'Roster');
check('ROSTER opens the right-edge drawer; its button is pressed', !drawer(w).hidden && drawer(w).classList.contains('mw-drawer-roster') && control(w, 'Roster').getAttribute('aria-pressed') === 'true' && drawer(w).closest('#sx-root') !== null);
{
  const row = id => $(w, '.mw-drawer [data-struct="' + id + '"]'), kids = id => [...row(id).children];
  const pics = id => [...row(id).querySelectorAll('.mw-type img')].map(i => new URL(i.src).pathname.replace(/^.*\/img\//, 'img/'));
  check('a roster row leads with the struct type\'s own picture: the still the map draws, its layers in the game\'s order', kids('5-21')[0].classList.contains('mw-type') && kids('5-21')[0].dataset.type === 'planetary_defense_cannon'
    && JSON.stringify(pics('5-21')) === '["img/structs/pdc/pdc-struct-base.png","img/structs/pdc/pdc-top-weapon.png"]'
    && JSON.stringify(pics('5-26')) === '["img/structs/starfighter/starfighter-bottom-weapon-smart.png","img/structs/starfighter/starfighter-struct-base.png","img/structs/starfighter/starfighter-top-weapon-ballistic.png"]', JSON.stringify(pics('5-21')));
  check('…the damaged hull below full health; the Command Ship pictured like any other', pics('5-23').includes('img/structs/refinery/refinery-struct-dmg.png') && pics('5-25').includes('img/structs/cmd-ship/cmd-ship-struct-base.png'));
  check('…every picture is a file the game ships', $$(w, '.mw-drawer .mw-type img').length >= 8 && $$(w, '.mw-drawer .mw-type img').every(i => existsSync(new URL('../../frontend/' + new URL(i.src).pathname.replace(/^.*\/img\//, 'img/'), import.meta.url))));
  check('…the ambit is the small mark after the name, before the health bar: both are read', $$(w, '.mw-drawer .mw-unit').every(r => { const k = [...r.children], m = r.querySelector('.mw-amb-mark'); return !!m && m.classList.contains('sui-icon-sm') && m.classList.contains('sui-icon-' + m.dataset.ambit) && k.indexOf(m) > 1 && (k.at(-1) === m || k.at(-1).classList.contains('mw-health')); })
    && row('5-21').querySelector('.mw-amb-mark').dataset.ambit === 'land' && row('5-26').querySelector('.mw-amb-mark').dataset.ambit === 'space');
}
check('…every struct by the chain\'s short name with the game\'s health bar', /PLANET STRUCTS · 5 ORB\. SHIELD PDC EXTRACTOR REFINERY ORE BUNKER FLEET · 2 \+ CMD SHIP CMD SHIP STARFIGHTER TANK/.test(words(w, drawer(w)))
  && $$(w, '.mw-drawer [data-struct="5-23"] .struct-health-bar-segment').length === 3 && $$(w, '.mw-drawer [data-struct="5-23"] .struct-health-bar-segment.mod-filled').length === 1, words(w, drawer(w)));
check('…each row keeps the struct\'s accessible name: type, owner, health n of m, state', $(w, '.mw-drawer [data-struct="5-23"]').getAttribute('aria-label') === 'ORE REFINERY, yours, health 1 of 3'
  && /^COMMAND SHIP, yours, health 6 of 6$/.test($(w, '.mw-drawer [data-struct="5-25"]').getAttribute('aria-label')), $(w, '.mw-drawer [data-struct="5-23"]').getAttribute('aria-label'));
$(w, '.mw-drawer [data-struct="5-22"]').click(); await settle(w);
check('a row selects its struct on the map', told.some(t => t[0] === 'show' && t[1] === '5-22') && $(w, '.mw-drawer [data-struct="5-22"]').getAttribute('aria-pressed') === 'true');
key(w, 'Escape'); await settle(w);
check('Escape shuts the drawer first: the selection stands', drawer(w).hidden && !told.some(t => t[0] === 'clear') && w.MapWindow.state().sel === '5-22');
key(w, 'Escape'); await settle(w);
check('…then clears the selection', told.filter(t => t[0] === 'clear').length === 1 && w.MapWindow.state().sel === null);
key(w, 'Escape'); await settle(w);
check('…and then has nothing left to do', told.filter(t => t[0] === 'clear').length === 1);
from(w, { type: 'rv-select', struct: '5-21', tile: null }); await settle(w);
from(w, { type: 'rv-esc' }); await settle(w);
check('Escape pressed on the map itself is handed to the window', told.filter(t => t[0] === 'clear').length === 2);
w.RaidView.showStruct('5-27'); await settle(w);
check('the app points an open window at a struct', told.some(t => t[0] === 'show' && t[1] === '5-27'));

/* The log drawer. */
await press(w, 'Battle log');
check('LOG opens the drawer at the foot; the ticker and the bars under it wait', !drawer(w).hidden && drawer(w).classList.contains('mw-drawer-log') && $(w, '#mw').classList.contains('mw-foot-covered') && control(w, 'Battle log').getAttribute('aria-pressed') === 'true');
check('…its rows say who by name and what as state, in capitals: a raid lost carries the alert icon, an arrival the icon of its kind', /BATTLE LOG · 2 .* 09:10 KESTREL · RAID ON YOU · RAIDER WON · SHIELD BROKEN, ORE TAKEN · 173 ORE 09:02 KESTREL · FLEET ARRIVED$/.test(words(w, drawer(w)))
  && $$(w, '.mw-log-row .sui-icon').length === 2 && !!$(w, '.mw-log-row[data-kind="raid_status"][data-alert] .sui-icon-attention') && !!$(w, '.mw-log-row[data-kind="fleet_arrive"]:not([data-alert]) .icon-incoming'), words(w, drawer(w)));
check('…the log is a log: its rows inside role=log, every icon unread, the line as the app wrote it (ids and all) in the title', $(w, '.mw-drawer [role="log"]').getAttribute('aria-label') === 'Battle log' && $$(w, '.mw-log-row').every(r => r.parentElement.getAttribute('role') === 'log')
  && $$(w, '.mw-log-row i').every(i => i.getAttribute('aria-hidden') === 'true') && $(w, '.mw-log-row[data-kind="fleet_arrive"]').title === '1-88 · fleet 9-88 arrived (onStation)' && !/9-88|1-88|2-223/.test(words(w, drawer(w))));
await press(w, 'Close the battle log');
check('the drawer\'s own close mark shuts it', drawer(w).hidden && control(w, 'Battle log').getAttribute('aria-pressed') === 'false');

/* The ticker. */
w.__EMIT__('raid-log::raid-2-223', { rows: [{ time: '11:30:00', date: '2026-12-11', category: 'struct_attack', kind: 'combat', detail: 'Battleship 5-381 → Ore Refinery 5-23 (ballistic), 2 dmg', actor: '1-88', target: '1-194', block: 2612441 }],
  players: { '1-88': { name: 'Kestrel' } } });
await settle(w, 80);
check('a live event goes to the ticker as a line of the app\'s words with the game\'s icon', $$(w, '#hud-ticker .hud-ticker-line').length === 1 && $(w, '#hud-ticker .hud-ticker-text').textContent === 'KESTREL · BATTLESHIP → ORE REFINERY · BALLISTIC · 2 DMG'
  && !!$(w, '#hud-ticker .hud-ticker-line .sui-icon-attacker') && !ticker(w).classList.contains('hidden'), ticker(w).textContent);
check('…and into the log\'s history', w.MapWindow.state().log.length === 3);
from(w, { type: 'rv-note', text: 'Defend: Tank', kind: 'sui-mod-secondary' }); await settle(w, 700);
for (let i = 0; i < 6; i++) w.MapWindow.tick(null, 'line ' + i);
await settle(w, 3200);
check('what the map says about an act goes there too; the ticker never holds more than four lines', $$(w, '#hud-ticker .hud-ticker-line').length === 4 && /line 5$/.test(ticker(w).textContent), ticker(w).textContent);

/* PAUSE only while something plays; a replay names the raid it replays. */
check('no raid cell on a quiet planet', !cell(w, 'raid'));
told = engine(w, { _queue: () => [{}] });
await settle(w, 1100);
check('while a replay plays: PAUSE, and the raid cell says which raid, how it ended and the ore taken', !!control(w, 'Pause the map') && /^RAIDER WON LAST RAID · 9 MIN AGO ORE TAKEN 173 g$/.test(words(w, cell(w, 'raid')))
  && theme(cell(w, 'raid')) === 'enemy', words(w, cell(w, 'raid')));
check('…a second row under the place, nothing beside the map', $$(w, '.mw-top .mw-line').length === 2 && $$(w, '.mw-top .mw-line')[1].contains(cell(w, 'raid')));
await press(w, 'Pause the map');
check('PAUSE holds the scene', told.some(t => t[0] === 'paused' && t[1] === true) && !!control(w, 'Resume the map') && control(w, 'Resume the map').textContent === 'RESUME');
await press(w, 'Resume the map');
check('…and RESUME lets it go', told.some(t => t[0] === 'paused' && t[1] === false));
check('there is no scrubber', !$(w, '#mw input[type="range"]'));

/* Messages: shut, opened by its button, the composer as before. */
check('nothing has been said: no count on the icon', control(w, 'Messages').getAttribute('aria-pressed') === 'false');
await press(w, 'Messages');
check('MESSAGES opens the right-edge drawer', !drawer(w).hidden && drawer(w).classList.contains('mw-drawer-messages') && /^MESSAGES NO MESSAGES/.test(words(w, drawer(w))) && !!$(w, '.mw-drawer .mw-compose'));
const field = w => $(w, '.mw-compose input, .mw-compose textarea');
field(w).value = 'Shield holding.'; field(w).dispatchEvent(new w.Event('input', { bubbles: true })); await press(w, 'SEND'); await settle(w, 120);
check('speaking joins the place\'s conversation and posts one line', calls(w, 'matrix_object_room_create').length === 1 && calls(w, 'matrix_object_room_create')[0].args.objectId === '2-223'
  && calls(w, 'matrix_send').length === 1 && calls(w, 'matrix_send')[0].args.body === 'Shield holding.' && /Shield holding\./.test(words(w, drawer(w))), words(w, drawer(w)));
field(w).value = '/raid 2-1'; field(w).dispatchEvent(new w.Event('input', { bubbles: true })); await press(w, 'SEND'); await settle(w, 80);
check('a command is not a message', calls(w, 'matrix_send').length === 1 && /A COMMAND IS NOT A MESSAGE/i.test(words(w, drawer(w))));
check('the window signed nothing and asked for nothing it may not', GATED(w).length === 0 && !calls(w, 'terminal_fleet_move').length && !calls(w, 'mcp_ticket_sign').length);

/* ── A raid watched: Kestrel on Tern (your guild) ────────────────────── */
w = await boot({ search: '?planet=2-8812&label=raid-2-8812' });
told = engine(w); await settle(w, 1100);
check('a guild-mate\'s planet takes the player theme', theme(cell(w, 'where')) === 'player' && theme(cell(w, 'readings')) === 'player' && /^ASHFALL$/.test(words(w, cell(w, 'where'))), words(w, cell(w, 'where')));
check('the raid cell, on a second row: the phase in the app\'s own words, who raids whom, the raid clock in blocks', /^SHIELDS VULNERABLE KESTREL RAIDS TERN 38 BLOCKS$/.test(words(w, cell(w, 'raid')))
  && $$(w, '.mw-top .mw-line')[1].contains(cell(w, 'raid')) && cell(w, 'raid').querySelector('.sui-badge').classList.contains('sui-mod-destructive') && !!cell(w, 'raid').querySelector('.icon-raid'), words(w, cell(w, 'raid')));
check('…one state badge in the whole bar, and none of the old invented words', $$(w, '.mw-top .sui-badge').length === 1 && !/RAID LIVE|SHIELD DOWN|QUIET|VISITING|RESPOND WITHIN|TIME LEFT|%/.test(words(w, $(w, '#mw-hud'))));
check('…a raid by a stranger on a friend is not the enemy theme: that is for a raid on you', theme(cell(w, 'raid')) === 'player' && !!cell(w, 'raid').querySelector('.sui-text-destructive'));
check('#96 …and its clock is not the warning of a raid on you', !cell(w, 'raid').querySelector('[data-reading="clock"] .sui-text-warning'));
check('the shield is breached, with the game\'s countdown beside it', /shield_breached_player\.png$/.test(reading(w, 'shield').querySelector('img').src) && /^\d+[smh]$/.test(words(w, reading(w, 'shield')))
  && !!reading(w, 'shield').querySelector('.sui-text-warning'), words(w, reading(w, 'shield')));
check('the owner\'s Command Ship is away; the ore at stake is marked; another player\'s power is not read', words(w, reading(w, 'command')) === 'AWAY' && reading(w, 'command').dataset.state === 'away' && !!reading(w, 'command').querySelector('.sui-text-warning')
  && !!reading(w, 'ore').querySelector('.sui-text-warning') && !reading(w, 'power'));
check('no planet slots on the rail of a planet that is not yours', $$(w, '.mw-rail a').every(a => a.textContent === ''));
check('the Action Bars and the brackets are themed by relation: the owner\'s side friendly, the raider\'s hostile', told.some(t => t[0] === 'sides' && t[1].def === 'player' && t[1].atk === 'enemy'));
{
  const sides = told.filter(t => t[0] === 'sides').at(-1)[1];
  check('three parties (you watch a raid on a guild-mate): the portraits are named for the owner and the raider, each with their guild', sides.says.owner === 'Owner: Tern of OH. Opens their page' && sides.says.raider === 'Raider: Kestrel of TW. Opens their page'
    && sides.viewer && sides.viewer.id === '1-194', JSON.stringify(sides));
}
check('the map is told how much of the window the HUD covers', told.some(t => t[0] === 'insets'));
check('messages said since you last looked are counted on the icon', control(w, 'Messages: 2 unread') && words(w, control(w, 'Messages: 2 unread')) === '2');
await press(w, 'Messages: 2 unread');
check('…opening the drawer reads them: the count goes', !!control(w, 'Messages') && /MESSAGES OPEN .*TERN \[OH\] .*Kestrel is on my cannon\. Anyone close\? YOU .*Two starfighters/.test(words(w, drawer(w))), words(w, drawer(w)));
check('…what another player wrote is text, never markup', !$(w, '.mw-drawer img[src="x"]') && /<img src=x onerror=alert\(1\)> hold the water slots/.test(words(w, drawer(w))));
await press(w, 'Battle log');
check('one drawer at a time: the log takes the messages\' place', drawer(w).classList.contains('mw-drawer-log') && !drawer(w).classList.contains('mw-drawer-messages'));
check('the log: time, the game\'s icon for what happened, the side by colour', /11:24 KESTREL · BATTLESHIP → ORE EXTRACTOR · BALLISTIC · 3 DMG · ORE EXTRACTOR DESTROYED 11:23 TERN · STARFIGHTER → BATTLESHIP · SMART · 1 DMG · COUNTERED 1 /.test(words(w, drawer(w))) && !!$(w, '.mw-log-row .sui-icon-destroyed') && !!$(w, '.mw-log-row .sui-icon-counter-attack')
  && $$(w, '.mw-log-row .sui-text-destructive').some(n => n.textContent === 'KESTREL') && $$(w, '.mw-log-row .sui-text-primary').some(n => n.textContent === 'TERN'), words(w, drawer(w)));
check('…a raid under way on a guild-mate is an alert; a plain hit is not', !!$(w, '.mw-log-row[data-kind="raid_status"][data-alert] .sui-icon-attention') && $$(w, '.mw-log-row[data-kind="struct_attack"]').filter(r => r.dataset.alert).length === 1
  && !/5-7\d\d|9-88/.test(words(w, drawer(w))), words(w, drawer(w)));
check('no fleet is sent from this window: it may not sign, and has asked for nothing it may not', GATED(w).length === 0 && ticket(w).hidden && !calls(w, 'terminal_fleet_move').length);

/* ── A raid on you ───────────────────────────────────────────────────── */
w = await boot({ search: '?planet=2-224&label=raid-2-224' });
told = engine(w); await settle(w, 1100);
check('a raid on you: the raid cell in the enemy theme, RAID ON YOU, the raider by portrait and name, the clock', theme(cell(w, 'raid')) === 'enemy' && /^SHIELDS VULNERABLE RAID ON YOU KESTREL RESPOND 14 BLOCKS$/.test(words(w, cell(w, 'raid')))
  && !!$(w, '[data-raider="1-88"]') && /Raider: Kestrel of TW/.test($(w, '[data-raider="1-88"]').getAttribute('aria-label')), words(w, cell(w, 'raid')));
{ const clk = cell(w, 'raid').querySelector('[data-reading="clock"]');
  check('#96: on a raid on you the clock runs against you: it and its glyph are warning, never the teal of your own raid', !!clk && !!clk.querySelector('.sui-text-warning') && !clk.querySelector('.sui-text-primary') && !!clk.querySelector('.mw-ink-warning'), clk && clk.outerHTML); }
check('…your own cells stay yours', theme(cell(w, 'where')) === 'player' && theme(cell(w, 'readings')) === 'player' && !cell(w, 'where').querySelector('.sui-badge'));
check('…the gate is open: the Command Ship reads Offline', words(w, reading(w, 'command')) === 'OFFLINE' && reading(w, 'command').dataset.state === 'offline' && !!reading(w, 'command').querySelector('.mw-ink-warning'));
check('…and the power reading is overloaded in the game\'s way: negative, the warning class, the insufficient icon', reading(w, 'power').querySelector('.energy-usage-value').textContent === '-4.20'
  && reading(w, 'power').querySelector('.energy-usage-net').classList.contains('sui-text-warning') && !!reading(w, 'power').querySelector('.sui-icon-energy-insufficient')
  && reading(w, 'power').dataset.suiCheatsheet === 'energy-supply-insufficient');
check('…the raider\'s side is hostile', told.some(t => t[0] === 'sides' && t[1].def === 'player' && t[1].atk === 'enemy'));
check('no deadline is drawn: the clock counts up', !/WITHIN|LEFT/.test(words(w, $(w, '#mw-hud'))));
/* (F) RESPOND: opened once by the raid, beside the map: the stake, the race, then its three acts in order. */
check('RESPOND opens by itself on a raid on you: the right-edge drawer, its door pressed', !drawer(w).hidden && drawer(w).classList.contains('mw-drawer-respond') && control(w, 'Respond').getAttribute('aria-pressed') === 'true');
check('…the stake, the Command Ship offline, the power over, the charge, the race in blocks', /^RESPOND 412 ORE AT STAKE COMMAND SHIP OFFLINE POWER 4\.20 MW OVER CHARGE 3 OF 5 RACE IN BLOCKS KESTREL RAID 14 BLOCKS IN YOU CHARGE READY /.test(words(w, drawer(w))), words(w, drawer(w)));
check('…steps: power off what frees enough, power on the Command Ship, guard it with a ship of yours', /1 POWER OFF 5 2\.00 KW · NO CHARGE POWER OFF 2 POWER ON CMD SHIP 2 CHARGE POWER ON 3 GUARD IT · TANK 1 CHARGE GUARD/.test(words(w, drawer(w))), words(w, drawer(w)));
await press(w, 'POWER OFF'); await settle(w, 80);
check('POWER OFF opens POWER OFF SEVERAL docked where the Action Bar stands: the picked structs ticked, what they free, the headroom after', !ticket(w).hidden && /^POWER OFF SEVERAL · COMMAND SHIP OFFLINE /.test(words(w, ticket(w)))
  && /YOU ARE 4\.20 MW OVER AFTER 4\.20 MW OVER CMD SHIP NEEDS 50 W · NOT YET CHARGE NONE CANCEL POWER OFF 5$/.test(words(w, ticket(w))), words(w, ticket(w)));
{ const ticks = $$(w, '.mw-ticket .mw-shed input'), n = ticks.filter(i => i.checked).length;
  ticks.find(i => i.checked).click(); await settle(w, 40);
  check('…a tick changes what goes off and the verb says how many', new RegExp('POWER OFF ' + (n - 1) + '$').test(words(w, ticket(w))), words(w, ticket(w)));
  await press(w, 'POWER OFF ' + (n - 1)); await settle(w, 80);
  const c = calls(w, 'mcp_struct_act').at(-1);
  check('…it signs here: power off several as the owner (StructDeactivateBatch), nothing through the Console', c && c.args.action === 'deactivate_batch' && c.args.player === '1-194' && c.args.exactPlayer === true && c.args.args.struct_ids.length === n - 1
    && ticket(w).hidden && !calls(w, 'open_console_window').length, JSON.stringify(c)); }
await press(w, 'POWER ON'); await settle(w, 80);
check('POWER ON: its ticket says the raid cannot win while the Command Ship is online, and what it costs', /^POWER ON · CMD SHIP YOU .* IT DRAWS 50 W THE RAID CAN'T WIN WHILE ONLINE YOUR FLEET CAN MOVE AGAIN CHARGE 2 · HAVE 3 · EMPTIES CANCEL POWER ON$/.test(words(w, ticket(w))), words(w, ticket(w)));
[...ticket(w).querySelectorAll('a, button')].find(n => n.textContent.trim() === 'POWER ON').click(); await settle(w, 80);
check('…signed here as the owner (StructActivate)', calls(w, 'mcp_struct_act').at(-1).args.action === 'activate' && calls(w, 'mcp_struct_act').at(-1).args.args.struct_id === '5-35');
await press(w, 'GUARD'); await settle(w, 80);
check('GUARD: blocks or counters, and the charge (StructDefenseSet)', /^GUARD · TANK PROTECTS CMD SHIP · LAND NOW GUARDS EXTRACTOR BLOCKS YES · BOTH IN LAND COUNTERS .* CHARGE 1 · HAVE 3 · EMPTIES/.test(words(w, ticket(w))), words(w, ticket(w)));
[...ticket(w).querySelectorAll('a, button')].find(n => n.textContent.trim() === 'GUARD').click(); await settle(w, 80);
check('…signed with the guard and its ward', JSON.stringify(calls(w, 'mcp_struct_act').at(-1).args.args) === '{"defender_id":"5-37","protected_id":"5-35"}');

/* ── Vulnerable, no raid ─────────────────────────────────────────────── */
w = await boot({ search: '?planet=2-225&label=raid-2-225' });
check('vulnerable: the one badge, in the app\'s word, and the shield in its vulnerable state', words(w, cell(w, 'where').querySelector('.sui-badge')) === 'VULNERABLE' && cell(w, 'where').querySelector('.sui-badge').classList.contains('sui-mod-warning')
  && /shield_vulnerable_player\.png$/.test(reading(w, 'shield').querySelector('img').src) && !cell(w, 'raid') && $$(w, '.mw-top .sui-badge').length === 1);
check('nothing says DRAINED: the window cannot read what is left in the ground', !/DRAINED|EXPLORE/.test(words(w, $(w, '#mw'))));

/* ── Another player's planet, quiet ──────────────────────────────────── */
w = await boot({ search: '?planet=2-8840&label=raid-2-8840' });
told = engine(w); await settle(w, 1100);
check('a stranger\'s planet takes the enemy theme whole: the place, the readings, the rail', theme(cell(w, 'where')) === 'enemy' && theme(cell(w, 'readings')) === 'enemy' && theme(rail(w)) === 'enemy'
  && /^SALTMARSH VULNERABLE$/.test(words(w, cell(w, 'where'))) && /shield_vulnerable_raid_enemy\.png$/.test(reading(w, 'shield').querySelector('img').src)
  && !!control(w, 'Roster').querySelector('.sui-icon-enemy-deployed-structs'), words(w, cell(w, 'where')));
check('…the window\'s own tools stay the player\'s', theme(cell(w, 'tools')) === 'player');
{
  const sides = told.filter(t => t[0] === 'sides').at(-1)[1];
  check('…you are given the bottom-left seat and the owner the other, hostile: the owner is always in a Player Chunk', sides.def === 'enemy' && sides.viewer && sides.viewer.id === '1-194' && sides.viewer.name === 'Meridian'
    && sides.says.owner === 'Owner: Kestrel of TW. Opens their page' && sides.says.viewer === 'You: Meridian of OH. Opens their page' && sides.says.raider === '', JSON.stringify(sides));
  check('…the Command Ship is away: the gate is open, and that is read', words(w, reading(w, 'command')) === 'AWAY');
}
check('…no log button with no events', !control(w, 'Battle log'));
check('in the app\'s own window the move button is there on another\'s planet: it opens the ticket here', !!control(w, 'Move your fleet here') && control(w, 'Move your fleet here').getAttribute('aria-pressed') === 'false' && GATED(w).length === 0);

/* ── (F) The move, signed in the map window itself: THE raid ticket ──── */
w = await boot({ search: '?planet=2-8840&label=raid-2-8840' });
check('another\'s planet: the place cell carries the way to move your fleet there', !!control(w, 'Move your fleet here') && !!control(w, 'Move your fleet here').querySelector('.icon-fleet-tile'));
await press(w, 'Move your fleet here'); await settle(w, 120);
check('the ticket is docked bottom left, not a modal: a dialog in the drawers\' layer, the map still there; the Console is not opened', !ticket(w).hidden && ticket(w).getAttribute('role') === 'dialog' && !$(w, '.sx-scrim, .sx-modal')
  && control(w, 'Move your fleet here').getAttribute('aria-pressed') === 'true' && !calls(w, 'open_console_window').length);
check('…it is THE raid: lead, from and to, the target, ore to win, shield, their Command Ship, home exposed, the one place free, your Command Ship, no charge',
  /^RAID SALTMARSH LEAD MERIDIAN VANTA-001 FROM · TO DOCKSIDE → SALTMARSH TARGET KESTREL \[TW\] ORE TO WIN 124 g SHIELD 28,000 THEIR COMMAND SHIP AWAY WHILE AWAY DOCKSIDE EXPOSED 412 ORE THE PLACE THERE FREE · 0 OF 1 YOUR COMMAND SHIP ONLINE MOVE CHARGE NONE THE RAID PROOF SIGNS ITSELF ON ARRIVAL CANCEL RAID · 124 ORE · NO CHARGE$/.test(words(w, ticket(w))), words(w, ticket(w)));
check('R4 port: the raid is our act: its plan on the commit (RAID · 124 ORE · NO CHARGE) in the primary tone, never the red that is theirs', !!control(w, 'RAID · 124 ORE · NO CHARGE') && control(w, 'RAID · 124 ORE · NO CHARGE').classList.contains('sui-mod-primary'));
check('…places by name, never an id; it read only what a map window may', !/2-\d|9-\d|1-\d/.test(words(w, ticket(w))) && GATED(w).length === 0 && calls(w, 'mcp_roster').length >= 1);
{ const sel = $(w, '.mw-ticket select'); sel.value = '1-271'; sel.dispatchEvent(new w.Event('change')); await settle(w, 120); }
check('…another lead: its own fleet, from where it stands (Vanta-001 at Gullrock), home not exposed', /LEAD .* FROM · TO GULLROCK → SALTMARSH /.test(words(w, ticket(w))) && !/WHILE AWAY/.test(words(w, ticket(w))), words(w, ticket(w)));
check('F11 …it moves from where it stands, and leaving the raid it heads there ends that raid as retreated', /LEAVING YOUR RAID ON GULLROCK ENDS · RETREATED/.test(words(w, ticket(w))) && !/MOVE HERE NO/.test(words(w, ticket(w))), words(w, ticket(w)));
{ const sel = $(w, '.mw-ticket select'); sel.value = '1-194'; sel.dispatchEvent(new w.Event('change')); await settle(w, 120); }
await tpress(w, 'RAID · 124 ORE · NO CHARGE'); await settle(w, 120);
{ const c = calls(w, 'mcp_struct_act').at(-1);
  check('RAID signs the one FleetMove here, as the lead, with its fleet and this planet', c && c.args.action === 'fleet_move' && c.args.player === '1-194' && JSON.stringify(c.args.args) === '{"fleet_id":"9-194","destination_id":"2-8840"}'
    && ticket(w).hidden && !calls(w, 'terminal_fleet_move').length && !calls(w, 'open_console_window').length, JSON.stringify(c)); }
await press(w, 'Move your fleet here'); await settle(w, 120);
key(w, 'Escape'); await settle(w);
check('Escape shuts the ticket', ticket(w).hidden && calls(w, 'mcp_struct_act').filter(c => c.args.action === 'fleet_move').length === 1);
await press(w, 'Move your fleet here'); await settle(w, 120); await press(w, 'CANCEL');
check('…and so does CANCEL', ticket(w).hidden);
w = await boot({ search: '?planet=2-8851&label=raid-2-8851' });
check('a mined-out planet has no move button', /MINED OUT/.test(words(w, cell(w, 'where'))) && !control(w, 'Move your fleet here'), words(w, cell(w, 'where')));

/* The web dashboard's tab signs the same way, and its doors open the Console in a tab. */
w = await boot({ search: '?planet=2-8840', web: true });
check('a browser tab watches for itself', calls(w, 'mcp_raid_view_watch').length === 1 && /^board:web-map/.test(calls(w, 'mcp_raid_view_watch')[0].args.label));
await press(w, 'Open its page');
check('…and its doors open the Console in a tab', w.opened.length === 1 && /console\/index\.html#lab\/dossier\/2-8840$/.test(w.opened[0][0]) && calls(w, 'open_console_window').length === 0, JSON.stringify(w.opened));
w.Shell.map('2-223');
check('…another place opens the same page in a tab of its own', /console\/map-window\.html\?planet=2-223$/.test(w.opened.at(-1)[0]));

/* The move refused, for its true reason: one visiting fleet a planet. */
w = await boot({ search: '?planet=2-8812&label=raid-2-8812' });
await press(w, 'Move your fleet here'); await settle(w, 120);
check('a planet with a fleet there refuses the move: its one place is taken', /^MOVE THE FLEET LEAD .* FROM · TO DOCKSIDE → ASHFALL TARGET TERN \[OH\] MOVE HERE NO · A FLEET IS THERE ITS ONE PLACE KESTREL'S FLEET FREE AGAIN WHEN IT LEAVES CANCEL RAID$/.test(words(w, ticket(w))), words(w, ticket(w)));
check('…its verb cannot be pressed', control(w, 'RAID').getAttribute('aria-disabled') === 'true' && (control(w, 'RAID').click(), !calls(w, 'mcp_struct_act').some(c => c.args.action === 'fleet_move')));

/* (F) RETREAT on your raid, HOME after one, EXPLORE on a drained planet: each signs here. */
w = await boot({ search: '?planet=2-8841&label=raid-2-8841' });
await press(w, 'Retreat'); await settle(w, 120);
check('RETREAT: the raid ends as retreated, no ore, the place freed, no charge; KEEP RAIDING puts it away', /^RETREAT · VANTA-001'S FLEET FLEET VANTA-001'S FLEET FROM · TO GULLROCK → WEIR THE RAID ENDS RETREATED ORE WON NONE THE PLACE THERE FREED CHARGE NONE KEEP RAIDING RETREAT$/.test(words(w, ticket(w))), words(w, ticket(w)));
await tpress(w, 'RETREAT'); await settle(w, 120);
check('…signed here as the raider, with its fleet (FleetMove home)', JSON.stringify(calls(w, 'mcp_struct_act').at(-1).args) === '{"player":"1-271","exactPlayer":true,"action":"retreat","args":{"fleet_id":"9-271"}}', JSON.stringify(calls(w, 'mcp_struct_act').at(-1)));
w = await boot({ search: '?planet=2-8842&label=raid-2-8842' });
await press(w, 'Bring your fleet home'); await settle(w, 120);
check('HOME after the raid: from here to its home, its home shut again on landing', /^BRING THE FLEET HOME FLEET VANTA-001'S FLEET FROM · TO CINDER REACH → WEIR WEIR SHUT AGAIN ON LANDING CHARGE NONE CANCEL HOME$/.test(words(w, ticket(w))), words(w, ticket(w)));
await tpress(w, 'HOME'); await settle(w, 120);
check('…signed here (recall)', calls(w, 'mcp_struct_act').at(-1).args.action === 'recall' && calls(w, 'mcp_struct_act').at(-1).args.args.fleet_id === '9-271');
w = await boot({ search: '?planet=2-223&label=raid-2-223', fix: { mcp_roster: { rows: [{ player_id: '1-194', role: 'primary', name: 'Meridian', charge: 8, planet_id: '2-223', fleet_id: '9-194', ore: 412, planet_ore: 0 }] } } });
await settle(w, 200);
check('a planet with nothing left in the ground says DRAINED and offers EXPLORE', /DRAINED/.test(words(w, cell(w, 'where'))) && !!control(w, 'Explore a new planet'), words(w, cell(w, 'where')));
await press(w, 'Explore a new planet'); await settle(w, 80);
check('EXPLORE says what it destroys: the planet structs, the fleet comes with you, the stored ore stays yours', /^EXPLORE · LEAVE DOCKSIDE PLANET STRUCTS 5 DESTROYED YOUR FLEET COMES WITH YOU STORED ORE 412 · STAYS YOURS GROUND EMPTY YES YOU ONLINE YES CHARGE NONE NAME CANCEL EXPLORE$/.test(words(w, ticket(w))), words(w, ticket(w)));
{ const f = $(w, '.mw-ticket input'); f.value = 'Seafoam'; f.dispatchEvent(new w.Event('input')); }
await tpress(w, 'EXPLORE'); await settle(w, 80);
check('…signed here as the owner, with the name typed', JSON.stringify(calls(w, 'mcp_struct_act').at(-1).args) === '{"player":"1-194","exactPlayer":true,"action":"explore","args":{"name":"Seafoam"}}', JSON.stringify(calls(w, 'mcp_struct_act').at(-1)));
/* R10G: PlanetExplore's ReadinessCheck: an offline player is refused on the ticket, in the chain's words, nothing signs. */
w = await boot({ search: '?planet=2-223&label=raid-2-223', fix: { mcp_roster: { rows: [{ player_id: '1-194', role: 'primary', name: 'Meridian', charge: 8, planet_id: '2-223', fleet_id: '9-194', ore: 412, planet_ore: 0 }] },
  mcp_object_records: a => ({ records: (a.ids || []).map(id => (id === '1-194' ? { id, record: { Player: { id, substationId: '' }, gridAttributes: { capacity: '1000', load: '5000', structsLoad: '0' } } } : { id, error: 'object not found', absent: true })) }) } });
await settle(w, 200);
await press(w, 'Explore a new planet'); await settle(w, 80);
check('R10G EXPLORE: an offline player is refused: YOU ONLINE NO, the chain\'s words, EXPLORE shut', /YOU ONLINE NO · OFFLINE DUE TO POWER/.test(words(w, ticket(w))) && /REFUSED player \( ?1-194 ?\) is offline due to power/.test(words(w, ticket(w)))
  && [...ticket(w).querySelectorAll('.sui-screen-btn')].find(b => b.textContent === 'EXPLORE').getAttribute('aria-disabled') === 'true', words(w, ticket(w)));

/* (F) An Action Bar act waits here on its ticket: the verb signs it, CANCEL answers the map "not sent". */
w = await boot({ search: '?planet=2-223&label=raid-2-223' });
{ const got = []; frameOf(w).contentWindow.postMessage = m => got.push(m);
  from(w, { structs: 'bridge', kind: 'invoke', id: 7, cmd: 'mcp_struct_act', args: { player: '1-194', exactPlayer: true, action: 'trash', args: { struct_id: '5-20' } } }); await settle(w, 80);
  check('SCRAP from the Action Bar opens its ticket: destroyed for good, nothing back, the slot freed, the power freed, the build charge', /^SCRAP · ORB\. SHIELD DESTROYED FOR GOOD GIVES BACK NOTHING SLOT SPACE · FREE FREES 200 W CHARGE 1 · HAVE 8 · EMPTIES CANCEL SCRAP$/.test(words(w, ticket(w))) && !calls(w, 'mcp_struct_act').length, words(w, ticket(w)));
  await press(w, 'CANCEL'); await settle(w, 40);
  check('…CANCEL sends nothing and tells the map', !calls(w, 'mcp_struct_act').length && got.some(m => m.id === 7 && m.ok === false && m.error === 'Not sent.'));
  from(w, { structs: 'bridge', kind: 'invoke', id: 8, cmd: 'mcp_struct_act', args: { player: '1-194', exactPlayer: true, action: 'attack', args: { attacker_id: '5-25', target_id: '5-20', weapon: 'primary' } } }); await settle(w, 80);
  check('FIRE at a struct the weapon cannot strike (your own): the rules\' reading lists it nowhere, so no health is guessed', /^FIRE · CMD SHIP → ORB\. SHIELD WEAPON GUIDED WEAPONRY · 2 DAMAGE · GUIDED TARGET ORB\. SHIELD · SPACE · 3 THE HIT LANDS ON ORB\. SHIELD LIKELY NOT IN REACH OF THIS WEAPON IT CONNECTS — FIRES BACK — PLANET CANNON — YOU AFTER — CHARGE 3 · HAVE 8 · EMPTIES/.test(words(w, ticket(w)))
    && calls(w, 'mcp_in_reach').some(c => c.args.planetId === '2-223' && c.args.structId === '5-25' && c.args.weapon === 'primary'), words(w, ticket(w)));
  await tpress(w, 'FIRE'); await settle(w, 80);
  check('…the verb signs it here, as pressed, and answers the map', calls(w, 'mcp_struct_act').length === 1 && calls(w, 'mcp_struct_act')[0].args.action === 'attack' && got.some(m => m.id === 8 && m.ok === true) && ticket(w).hidden); }

/* M9: the plain FIRE ticket reads the shot as the chain resolves it (mcp_in_reach), the same rows as the object page's FIRE. */
w = await boot({ search: '?planet=2-8843&label=raid-2-8843' });
{ const got = []; frameOf(w).contentWindow.postMessage = m => got.push(m);
  const fire = async (id, attacker, target) => { from(w, { structs: 'bridge', kind: 'invoke', id, cmd: 'mcp_struct_act', args: { player: '1-271', exactPlayer: true, action: 'attack', args: { attacker_id: attacker, target_id: target, weapon: 'primary' } } }); await settle(w, 120); };
  await fire(20, '5-6392', '5-631');
  check('M9 FIRE into a guarded struct: the first guard in its ambit takes the WHOLE volley, armour off it, the target untouched, the planet cannon, what is left of you',
    /^FIRE · BATTLESHIP → EXTRACTOR WEAPON UNGUIDED WEAPONRY · 2 DAMAGE · UNGUIDED TARGET EXTRACTOR · LAND · 3 THE HIT LANDS ON TANK · GUARD · TAKES THE WHOLE VOLLEY LIKELY TANK 3 → 2 · ARMOUR −1 · EXTRACTOR UNTOUCHED IT CONNECTS ALWAYS FIRES BACK NONE PLANET CANNON 1 ON YOU YOU AFTER BATTLESHIP 3 → 2 CHARGE 5 · HAVE 5 · EMPTIES SIGNED FOR VANTA-001 CANCEL FIRE$/.test(words(w, ticket(w)))
    && calls(w, 'mcp_in_reach').some(c => c.args.planetId === '2-8843' && c.args.structId === '5-6392' && c.args.weapon === 'primary'), words(w, ticket(w)));
  check('…never the old sum: no DAMAGE row, no 3 → 1 on the extractor', !/DAMAGE 2 ·|EXTRACTOR 3 → 1|BLOCKED BY/.test(words(w, ticket(w))), words(w, ticket(w)));
  await press(w, 'CANCEL'); await settle(w, 40);
  await fire(21, '5-6392', '5-632');
  check('M9 FIRE that kills: 2 → 0 · DESTROYED, the cannon still fires', /THE HIT LANDS ON ORE BUNKER LIKELY ORE BUNKER 2 → 0 · DESTROYED IT CONNECTS ALWAYS FIRES BACK NONE PLANET CANNON 1 ON YOU YOU AFTER BATTLESHIP 3 → 2/.test(words(w, ticket(w))), words(w, ticket(w)));
  await press(w, 'CANCEL'); await settle(w, 40);
  await fire(22, '5-6391', '5-6381');
  check('M9 FIRE at a dodger: the odds it connects and why, its counter after the volley, no cannon on a fleet target',
    /^FIRE · STARFIGHTER → BATTLESHIP WEAPON GUIDED WEAPONRY · 2 DAMAGE · GUIDED TARGET BATTLESHIP · SPACE · 3 THE HIT LANDS ON BATTLESHIP LIKELY BATTLESHIP 3 → 1 IT CONNECTS 33% · IT DODGES GUIDED 67% FIRES BACK BATTLESHIP 1 AFTER PLANET CANNON NO · A FLEET TARGET YOU AFTER STARFIGHTER 3 → 2 CHARGE 3 · HAVE 5 · EMPTIES/.test(words(w, ticket(w))), words(w, ticket(w)));
  await tpress(w, 'FIRE'); await settle(w, 80);
  { const c = calls(w, 'mcp_struct_act').at(-1); check('…FIRE signs that shot here, as the raider', !!c && c.args.player === '1-271' && c.args.action === 'attack' && c.args.args.attacker_id === '5-6391' && c.args.args.target_id === '5-6381' && got.some(m => m.id === 22 && m.ok === true), JSON.stringify(c)); } }
w = await boot({ search: '?planet=2-8843&label=raid-2-8843', fix: { mcp_in_reach: () => { throw new Error('The galaxy is not read yet. Try again in a moment.'); } } });
from(w, { structs: 'bridge', kind: 'invoke', id: 23, cmd: 'mcp_struct_act', args: { player: '1-271', exactPlayer: true, action: 'attack', args: { attacker_id: '5-6392', target_id: '5-631', weapon: 'primary' } } }); await settle(w, 120);
check('M9 …the odds unread: the backend\'s words, no health guessed', /THE HIT LANDS ON EXTRACTOR LIKELY NOT READ · The galaxy is not read yet\. Try again in a moment\. IT CONNECTS — FIRES BACK — PLANET CANNON — YOU AFTER — CHARGE 5/.test(words(w, ticket(w))) && !/→/.test(words(w, ticket(w)).replace(/^FIRE · \S+ → \S+/, '')), words(w, ticket(w)));

/* ── R4: the raid race (mcp_raid_race) and IN REACH (mcp_in_reach) ──── */
{
  /* mcp_raid_race's real shape (r4_reads.rs race_reading): an enemy raider, their rate unknowable, so the window is measured at ours. */
  const RACE = a => ({ planet_id: a.planetId, status: 'armed', raider: { player_id: '1-88', fleet_id: '9-88', ours: false }, owner: '1-194', shield: 620, block_start_raid: 2612426, height: 2612440,
    age_blocks: 14, difficulty_now: 9, proof_bits: 36, our_rate_hps: 1.2e9, their_rate_hps: null, est_seconds_at_their_rate: null, est_range_at_their_rate: null,
    est_seconds_at_our_rate: 64, est_range_at_our_rate: [40, 90], answer_window_seconds: 40, answer_basis: 'our_rate', blocks_left: 8, secs_per_block: 5.28, read_at_ms: Date.now() });
  w = await boot({ search: '?planet=2-224&label=raid-2-224', fix: { mcp_raid_race: RACE } });
  engine(w); await settle(w, 300);
  check('R4 RESPOND: the race in seconds, the raider\'s proof at our rate (theirs is unknowable) against your three signs (3 blocks)',
    /RACE · SECONDS AT OUR RATE 0 · 45 · 90 KESTREL 40 TO 90 S YOU 16 S 1 POWER OFF/.test(words(w, drawer(w))) && calls(w, 'mcp_raid_race').some(c => c.args.planetId === '2-224' && !c.args.raiderId), words(w, drawer(w)));
  { const fills = $$(w, '.mw-drawer [data-race] .mw-race-fill'); check('…the bars on one scale: theirs from 44% to the end, yours from 0', fills.length === 2 && fills[0].style.left === '44.4%' && fills[0].style.width === '55.6%' && parseFloat(fills[1].style.left) === 0 && fills[1].classList.contains('mod-you'), fills.map(f => f.style.cssText).join(' | ')); }
  w = await boot({ search: '?planet=2-224&label=raid-2-224', fix: { mcp_raid_race: () => { throw new Error('Planet 2-224 unreadable: timeout'); } } });
  engine(w); await settle(w, 300);
  check('…the race unread: drawn in blocks, as before', /RACE IN BLOCKS KESTREL RAID 14 BLOCKS IN YOU CHARGE READY/.test(words(w, drawer(w))), words(w, drawer(w)));

  /* Your raid: the chain's difficulty and when it lands at your rate, in the raid cell. */
  w = await boot({ search: '?planet=2-8841&label=raid-2-8841', fix: { mcp_raid_race: a => Object.assign(RACE(a), { raider: { player_id: '1-271', fleet_id: '9-271', ours: true }, their_rate_hps: 1.2e9, est_seconds_at_their_rate: 64, est_range_at_their_rate: [40, 90], answer_basis: 'their_rate', difficulty_now: 9 }) } });
  engine(w); await settle(w, 300);
  check('R4 your raid: PROOF DIFFICULTY 9 · IN 40 TO 90 S, the canvas\' words', /PROOF DIFFICULTY 9 · IN 40 TO 90 S RETREAT$/.test(words(w, cell(w, 'raid'))), words(w, cell(w, 'raid')));

  /* THE raid ticket: PROOF ON ARRIVAL and THEY CAN ANSWER FOR, from the race for the lead picked. */
  w = await boot({ search: '?planet=2-8840&label=raid-2-8840', fix: { mcp_raid_race: a => Object.assign(RACE(a), { status: 'arriving', age_blocks: null, difficulty_now: null, proof_bits: null, raider: { player_id: a.raiderId, fleet_id: null, ours: true },
    est_range_at_our_rate: a.raiderId === '1-271' ? [20, 50] : [40, 90], answer_window_seconds: a.raiderId === '1-271' ? 20 : 240, answer_basis: 'their_rate' }) } });
  await press(w, 'Move your fleet here'); await settle(w, 160);
  check('R4 the raid ticket: PROOF ON ARRIVAL ~40 TO 90 S · THEY CAN ANSWER FOR ~4 MIN (for the lead, from arrival)', /MOVE CHARGE NONE PROOF ON ARRIVAL ~40 TO 90 S THEY CAN ANSWER FOR ~4 MIN CANCEL RAID · 124 ORE · NO CHARGE$/.test(words(w, ticket(w)))
    && calls(w, 'mcp_raid_race').some(c => c.args.planetId === '2-8840' && c.args.raiderId === '1-194'), words(w, ticket(w)));
  { const sel = $(w, '.mw-ticket select'); sel.value = '1-271'; sel.dispatchEvent(new w.Event('change')); await settle(w, 160); }
  check('…another lead: its own race', /PROOF ON ARRIVAL ~20 TO 50 S THEY CAN ANSWER FOR ~20 S/.test(words(w, ticket(w))) && calls(w, 'mcp_raid_race').some(c => c.args.raiderId === '1-271'), words(w, ticket(w)));

  /* IN REACH: a weapon armed in the map opens it beside the map, with the rules' odds; a row opens FIRE's ticket. */
  const REACH = a => ({ planet_id: a.planetId, owner: '1-88', struct_id: a.structId, struct_type: 'Stealth Bomber', struct_ambit: 'air', weapon: a.weapon, weapon_name: 'guidedWeaponry', damage: 2, shots: 1, charge: 5, control: 'guided',
    reaches: ['land', 'water'], cannons: 1, cannon_fires_back: 1, out_of_reach: 3, height: 2612440, age_ms: 900,
    targets: [{ struct_id: '5-801', owner: '1-88', type_name: 'Planetary Defense Cannon', ambit: 'land', health: 6, max_health: 6, hidden: false, evade: 0, expected_damage: 2, min_damage: 2, max_damage: 2, shots_to_kill: 3, kills_now: false, blocked_by: [], guards: [], fires_back: 1, effect: 'cannon', shield_drop: null },
      { struct_id: '5-802', owner: '1-88', type_name: 'Ore Bunker', ambit: 'land', health: 6, max_health: 6, hidden: false, evade: 0.5, expected_damage: 1, min_damage: 2, max_damage: 2, shots_to_kill: 6, kills_now: false, blocked_by: [{ struct_id: '5-803', type_name: 'Tank' }], guards: [{ struct_id: '5-803', type_name: 'Tank', ambit: 'land' }], fires_back: 0, effect: 'shield', shield_drop: 40 }] });
  w = await boot({ search: '?planet=2-8841&label=raid-2-8841', fix: { mcp_in_reach: REACH } });
  engine(w); await settle(w, 200);
  from(w, { type: 'rv-armed', struct: '5-271', action: 'attack', weapon: 'secondary' }); await settle(w, 120);
  check('R4 IN REACH opens beside the map when a weapon is armed: its damage, the guards, the cannon firing back, shots to kill',
    !drawer(w).hidden && drawer(w).classList.contains('mw-drawer-reach') && /^IN REACH · 2 DMG A SHOT GUARDS 1 EVERY SHOT PDC FIRES 1 BACK SHOTS TO KILL PLANETARY DEFENSE CANNON CANNON GOES BACK 1 3 ORE BUNKER BLOCKED SHIELD −40 50% 6 3 OUT OF REACH$/.test(words(w, drawer(w)))
    && calls(w, 'mcp_in_reach').some(c => c.args.planetId === '2-8841' && c.args.structId === '5-271' && c.args.weapon === 'secondary'), words(w, drawer(w)));
  check('…it does not take the keyboard from the map', !drawer(w).contains(w.document.activeElement));
  await press(w, 'Fire at Planetary Defense Cannon'); await settle(w, 120);
  check('…a target pressed opens FIRE\'s ticket here, as the weapon armed; nothing signs yet', !ticket(w).hidden && /^FIRE · /.test(words(w, ticket(w))) && !calls(w, 'mcp_struct_act').length, words(w, ticket(w)));
  await tpress(w, 'FIRE'); await settle(w, 120);
  { const c = calls(w, 'mcp_struct_act').at(-1); check('…the verb signs the attack with the armed weapon', !!c && c.args.action === 'attack' && c.args.args.attacker_id === '5-271' && c.args.args.target_id === '5-801' && c.args.args.weapon === 'secondary', JSON.stringify(c)); }
  from(w, { type: 'rv-armed', struct: null, action: null }); await settle(w, 80);
  check('…disarmed, IN REACH closes again', drawer(w).hidden || !drawer(w).classList.contains('mw-drawer-reach'));
  w = await boot({ search: '?planet=2-8841&label=raid-2-8841', fix: { mcp_in_reach: () => { throw new Error('The galaxy is not read yet. Try again in a moment.'); } } });
  engine(w); await settle(w, 200);
  from(w, { type: 'rv-armed', struct: '5-271', action: 'attack', weapon: 'primary' }); await settle(w, 120);
  check('…a refusal is said in the backend\'s words', /THE GALAXY IS NOT READ YET/i.test(words(w, drawer(w))), words(w, drawer(w)));
  /* R10G: from the back of the visitor line only the fleets next to it are in reach (isReachable), and an offline
     owner is refused outright, in the chain's words. */
  w = await boot({ search: '?planet=2-8841&label=raid-2-8841', fix: { mcp_in_reach: a => Object.assign(REACH(a), { targets: [], out_of_reach: 4, beyond_line: 3, reach_rule: 'neighbours', ready: false, refusal: 'player (1-194) is offline due to power' }) } });
  engine(w); await settle(w, 200);
  from(w, { type: 'rv-armed', struct: '5-271', action: 'attack', weapon: 'primary' }); await settle(w, 120);
  check('R10G IN REACH: the refusal in the chain\'s words, nothing in reach, and what stands beyond the line', /REFUSED player \( ?1-194 ?\) is offline due to power/.test(words(w, drawer(w))) && /NOTHING IN REACH/.test(words(w, drawer(w))) && /3 BEYOND · ONLY THE FLEETS NEXT TO YOURS/.test(words(w, drawer(w))), words(w, drawer(w)));
}

/* ── AS: a siege (mcp_siege_plan): the ladder drawer, the FIRE ticket into a guard, YOUR SIEGE in the raid cell ── */
{
  w = await boot({ search: '?planet=2-111076&label=raid-2-111076' });
  engine(w); await settle(w, 200);
  from(w, { type: 'rv-armed', struct: '5-2920', action: 'attack', weapon: 'primary' }); await settle(w, 160);
  check('AS: a weapon armed at a shut planet opens the siege ladder: aim at their Command Ship, who soaks in order with shots, what cannot block, one shot, the others, the charge race',
    /^WHO SOAKS THE SHOT · IN ORDER SHOTS AIM AT CMD SHIP 5-2207 · 6\/6 · LAND 1 TANK 5-2219 1\/3 NEXT 1 2 TANK 5-2231 3\/3 THEN 2 3 CMD SHIP 5-2207 6\/6 THEN 3 – PURSUIT FTR 5-2240 3\/3 AIR · NO A SHOT 2 DMG · ALWAYS HITS · 0 BACK OTHERS STEALTH BMR 1 BACK · TANK DIES CHARGE RACE · MIN 0 · 4 · 7 YOU · 6 TIMES 5 ~3 MIN YOUR PROOF 45 TO 100 S THEM · 3 TIMES 3 DIES ON 1ST ~48 S THEY REBUILD 2 TO 4 MIN$/.test(words(w, drawer(w)))
    && calls(w, 'mcp_siege_plan').some(c => c.args.planetId === '2-111076' && /^1-\d+$/.test(c.args.lead)), words(w, drawer(w)));
  { const fills = $$(w, '.mw-drawer .mw-race .mw-race-fill'); check('…the race on one scale (7 min): your shots from 0, their rebuild after their Command Ship dies', fills.length === 4 && parseFloat(fills[0].style.left) === 0 && fills[0].classList.contains('mod-you') && fills[3].classList.contains('mod-raider') && fills[3].style.left === fills[1].style.left, fills.map(f => f.className + ' ' + f.style.cssText).join(' | ')); }
  await press(w, 'Fire at their Command Ship'); await settle(w, 120);
  check('AS FIRE at their Command Ship reads as the plain FIRE (mcp_in_reach): the first in line takes the whole volley, armour pierced, the Command Ship untouched, who is next on the ladder, no counters, no planet cannon',
    /^FIRE · BATTLESHIP 5-2920 → CMD SHIP 5-2207 WEAPON UNGUIDED WEAPONRY · 2 DAMAGE · UNGUIDED · PIERCES ARMOUR TARGET CMD SHIP 5-2207 · LAND · 6 THE HIT LANDS ON TANK 5-2219 · GUARD · TAKES THE WHOLE VOLLEY LIKELY TANK 5-2219 1 → 0 · DESTROYED · ARMOUR PIERCED · CMD SHIP 5-2207 UNTOUCHED NEXT IN LINE TANK 5-2231 · 3 OF 3 IT CONNECTS ALWAYS FIRES BACK NONE PLANET CANNON NO · A FLEET TARGET YOU AFTER BATTLESHIP 5-2920 3 → 3 CHARGE 5 · HAVE/.test(words(w, ticket(w)))
    && !/BLOCKED BY|IT TAKES|COUNTERS ON YOU/.test(words(w, ticket(w))) && !calls(w, 'mcp_struct_act').length, words(w, ticket(w)));
  await tpress(w, 'FIRE'); await settle(w, 120);
  { const c = calls(w, 'mcp_struct_act').at(-1); check('…FIRE signs the attack on their Command Ship, here', !!c && c.args.action === 'attack' && c.args.args.attacker_id === '5-2920' && c.args.args.target_id === '5-2207', JSON.stringify(c)); }
  /* A guard struck straight: no blocker, and next in line is the guard after it. */
  w = await boot({ search: '?planet=2-111076&label=raid-2-111076' });
  engine(w); await settle(w, 200);
  from(w, { type: 'rv-armed', struct: '5-2920', action: 'attack', weapon: 'primary' }); await settle(w, 160);
  from(w, { structs: 'bridge', kind: 'invoke', id: 30, cmd: 'mcp_struct_act', args: { player: '1-194', exactPlayer: true, action: 'attack', args: { attacker_id: '5-2920', target_id: '5-2219', weapon: 'primary' } } }); await settle(w, 160);
  check('AS FIRE straight at the first guard: it takes the volley, 1 → 0, the next guard is next in line',
    /THE HIT LANDS ON TANK 5-2219 LIKELY TANK 5-2219 1 → 0 · DESTROYED · ARMOUR PIERCED NEXT IN LINE TANK 5-2231 · 3 OF 3 IT CONNECTS ALWAYS/.test(words(w, ticket(w))) && !/TAKES THE WHOLE VOLLEY/.test(words(w, ticket(w))), words(w, ticket(w)));
  /* The siege's shot unread: the ladder still says who is next, no health guessed. */
  w = await boot({ search: '?planet=2-111076&label=raid-2-111076', fix: { mcp_in_reach: () => { throw new Error('The galaxy is not read yet. Try again in a moment.'); } } });
  engine(w); await settle(w, 200);
  from(w, { type: 'rv-armed', struct: '5-2920', action: 'attack', weapon: 'primary' }); await settle(w, 160);
  await press(w, 'Fire at their Command Ship'); await settle(w, 120);
  check('AS …the siege\'s shot unread: the backend\'s words, the ladder\'s next in line, no health guessed',
    /THE HIT LANDS ON TANK 5-2219 · GUARD · FIRST IN LINE LIKELY NOT READ · The galaxy is not read yet\. Try again in a moment\. NEXT IN LINE TANK 5-2231 · 3 OF 3 IT CONNECTS — FIRES BACK — PLANET CANNON — YOU AFTER —/.test(words(w, ticket(w))), words(w, ticket(w)));
  w = await boot({ search: '?planet=2-111076&label=raid-2-111076', fix: { mcp_siege_plan: () => { throw new Error('The galaxy is not read yet. Try again in a moment.'); } } });
  engine(w); await settle(w, 200);
  from(w, { type: 'rv-armed', struct: '5-2920', action: 'attack', weapon: 'primary' }); await settle(w, 160);
  check('…a siege plan that cannot be read is said in its words in the drawer', /THE GALAXY IS NOT READ YET/.test(words(w, drawer(w))), words(w, drawer(w)));
  w = await boot({ search: '?planet=2-8841&label=raid-2-8841' });
  engine(w); await settle(w, 200);
  from(w, { type: 'rv-armed', struct: '5-271', action: 'attack', weapon: 'primary' }); await settle(w, 160);
  check('…an open planet keeps IN REACH and reads no siege', /^IN REACH/.test(words(w, drawer(w))) && !calls(w, 'mcp_siege_plan').length, words(w, drawer(w)));
  const base0 = w.__FIX__.mcp_raid_state;
  w = await boot({ search: '?planet=2-111076&label=raid-2-111076', fix: { mcp_raid_state: a => { const v = base0(a); Object.assign(v.snapshot, { raid_status: 'initiated', raiding_fleet: '9-194', raider_id: '1-194', raider_name: 'Meridian', block_start_raid: 0, owner_defenses_secure: true }); return v; } } });
  engine(w); await settle(w, 200);
  check('AS your siege before their Command Ship dies: YOUR SIEGE · THEIR CMD SHIP UP · CLOCK NOT ARMED · RETREAT', /YOUR SIEGE THEIR CMD SHIP UP · CLOCK NOT ARMED RETREAT$/.test(words(w, cell(w, 'raid'))), words(w, cell(w, 'raid')));
}

/* ── The battle log on real-shaped lines (review of v0.3.12: T2) ─────── */
w = await boot({ search: '?planet=2-105183&label=raid-2-105183' });
check('a planet with no name is called by its owner, a long callsign whole', words(w, cell(w, 'where')) === 'LORRAINE-HAMILTON\'S PLANET', words(w, cell(w, 'where')));
await press(w, 'Battle log');
{
  const rows = $$(w, '.mw-log-row'), said = r => words(w, r), of = kind => rows.filter(r => r.dataset.kind === kind), text = words(w, drawer(w));
  const icon = r => { const i = r.querySelector('.mw-log-icon i'); return i ? [...i.classList].filter(c => /^(sui-icon-(?!sm$)|icon-)/.test(c)).join() : ''; };
  check('mining started: the planet by its owner\'s name, as state; no id', said(of('struct_block_ore_mine_start')[0]) === '12:07 LORRAINE-HAMILTON\'S PLANET · MINING STARTED ×3' && said(of('struct_block_ore_refine_start')[0]) === '12:01 LORRAINE-HAMILTON\'S PLANET · REFINING STARTED', said(of('struct_block_ore_mine_start')[0]));
  check('…exact repeats within 90 s are one row with a count; the same words later are a row of their own', of('struct_block_ore_mine_start').length === 2 && of('struct_block_ore_mine_start')[0].querySelector('.sui-badge.mw-log-n').getAttribute('aria-label') === '3 times'
    && said(of('struct_block_ore_mine_start')[1]) === '12:02 LORRAINE-HAMILTON\'S PLANET · MINING STARTED' && !of('struct_block_ore_mine_start')[1].querySelector('.mw-log-n'));
  check('a status change is the state it reached: the struct by type, BUILT · ONLINE', said(of('struct_status')[1]) === '12:00 LORRAINE-HAMILTON · ORE BUNKER · BUILT · ONLINE' && !/materialized/i.test(text), said(of('struct_status')[1]));
  check('…power lost is an alert of its own kind; a struct that is not on the map is said by its id alone', said(of('struct_status')[0]) === '12:09 LORRAINE-HAMILTON · ORE EXTRACTOR · BUILT · OFFLINE' && of('struct_status')[0].dataset.alert === '1' && icon(of('struct_status')[0]) === 'icon-unpowered'
    && said(of('struct_status')[2]) === '11:54 LORRAINE-HAMILTON · STRUCT 5-99999 · BUILDING', said(of('struct_status')[2]));
  check('a shield change is figures: SHIELD 225 → 275 · +50', said(of('shield_change')[1]) === '12:00 SHIELD 225 → 275 · +50' && said(of('shield_change')[0]) === '12:08 SHIELD 275 → 200 · -75', said(of('shield_change')[1]));
  check('the alert icon stands only on what is hostile or wrong: the shield that fell, the planet that became raidable', rows.filter(r => r.querySelector('.sui-icon-attention')).map(r => r.dataset.kind).join() === 'shield_change,block_raid_start'
    && icon(of('shield_change')[0]) === 'sui-icon-attention' && icon(of('shield_change')[1]) === 'icon-planetary-shield' && said(of('block_raid_start')[0]) === '12:08 LORRAINE-HAMILTON\'S PLANET · RAIDABLE', rows.filter(r => r.querySelector('.sui-icon-attention')).map(r => r.dataset.kind).join());
  check('…every routine row has the icon of its kind, or none', icon(of('struct_block_ore_mine_start')[0]) === 'icon-mine' && icon(of('struct_block_ore_refine_start')[0]) === 'icon-refine' && icon(of('struct_status')[1]) === 'icon-okay'
    && icon(of('struct_block_build_start')[0]) === 'icon-deploy' && icon(of('struct_move')[0]) === 'icon-move' && icon(of('struct_defense_add')[0]) === 'sui-icon-defending' && icon(of('struct_health')[0]) === 'icon-dmg' && icon(of('alpha_refine')[0]) === ''
    && rows.filter(r => r.dataset.alert).map(r => r.dataset.kind).join() === 'struct_attack,struct_status,shield_change,block_raid_start', rows.map(r => r.dataset.kind + ':' + icon(r)).join(' '));
  check('…a row with no icon keeps the icon column: the words of every row start at the same place', rows.every(r => r.children[1].classList.contains('mw-log-icon') && r.children[2].classList.contains('mw-log-words')));
  check('a hostile volley: both structs by their whole type names, the shots, the block, the kill', said(of('struct_attack')[0]) === '12:10 KESTREL · BATTLESHIP → PLANETARY DEFENSE CANNON · BALLISTIC · 4 DMG · 2 SHOTS · TANK BLOCKED FOR PLANETARY DEFENSE CANNON · 1 EVADED · COUNTERED 2 · TANK DESTROYED'
    && icon(of('struct_attack')[0]) === 'sui-icon-destroyed' && of('struct_attack')[0].querySelector('.mw-log-words').classList.contains('sui-text-destructive'), said(of('struct_attack')[0]));
  check('the rest of what the app writes, as state', said(of('struct_block_build_start')[0]) === '11:59 LORRAINE-HAMILTON · ORE BUNKER · BUILD STARTED' && said(of('struct_move')[0]) === '11:58 LORRAINE-HAMILTON · COMMAND SHIP · MOVED · AIR SLOT 2'
    && said(of('struct_defense_add')[0]) === '11:57 LORRAINE-HAMILTON · COMMAND SHIP GUARDS PLANETARY DEFENSE CANNON' && said(of('struct_health')[0]) === '11:56 LORRAINE-HAMILTON · PLANETARY DEFENSE CANNON · HEALTH 3 → 1', said(of('struct_move')[0]));
  check('a kind the window has no words for is said by its kind; its payload is never printed', said(of('alpha_refine')[0]) === '11:55 LORRAINE-HAMILTON · ALPHA REFINE' && !/[{}"]|amount/.test(text), said(of('alpha_refine')[0]));
  check('no lower-case prose and no bare planet, player or fleet id anywhere in the log', rows.every(r => { const t = r.querySelector('.mw-log-words').textContent; return t === t.toUpperCase(); }) && !/\b(?:1|2|9)-\d+\b/.test(text) && (text.match(/\b5-\d+\b/g) || []).join() === '5-99999', text);
  check('…every word is in the label face (the kit\'s caps), never reading prose', rows.every(r => r.querySelector('.mw-log-words').classList.contains('sui-text-label') && !r.querySelector('.sx-read')));
  check('…and the id is still reachable: the title is the line as the app wrote it', of('struct_block_ore_mine_start')[0].title === '1-3301 · 2-105183 mining started' && /5-7862 materialized → materialized, built, online$/.test(of('struct_status')[1].title));
  w.__EMIT__('raid-log::raid-2-105183', { rows: [{ time: '12:11:00', date: '2026-12-14', category: 'struct_block_ore_mine_start', kind: 'economy', detail: '2-105183 mining started', actor: '1-3301', target: null, block: 2612441 }] });
  await settle(w, 80);
  check('a live routine row goes to the ticker in the same words, with the icon of its kind', $(w, '#hud-ticker .hud-ticker-text').textContent === 'LORRAINE-HAMILTON\'S PLANET · MINING STARTED' && !!$(w, '#hud-ticker .hud-ticker-line .icon-mine') && !$(w, '#hud-ticker .sui-icon-attention'), ticker(w).textContent);
}
{
  const css = read('frontend/console/map-window.css');
  check('a long row wraps under itself at a word\'s end; nothing is cut', /\.mw-log-row \{[^}]*white-space: normal/.test(css) && /\.mw-log-words \{[^}]*flex: 1 1 0;[^}]*min-width: 0;[^}]*white-space: normal;[^}]*overflow-wrap: break-word/.test(css) && !/\.mw-log[^{]*\{[^}]*(text-overflow|text-transform)/.test(css));
}

/* ── The fog of war covers what stands on the hidden side (W14) ──────── */
{
  const page = read('frontend/raidview.html');
  const z = sel => Number((new RegExp(sel.replace(/[.#]/g, '\\$&') + '\\s*\\{[^}]*z-index:\\s*(-?\\d+)').exec(page) || [])[1]);
  const marker = z('.rv-marker'), fogWas = z('.rv-fog'), structs = Number((/\.rv-struct img\.rv-bottom \{ z-index: (\d+)/.exec(page) || [])[1]);
  /* jsdom loads nothing into a frame: the framed page is given its bare bones, then said to have loaded. */
  const fd = frameOf(w).contentDocument;
  if (!fd.documentElement) { const h = fd.createElement('html'); h.append(fd.createElement('head'), fd.createElement('body')); fd.append(h); }
  frameOf(w).dispatchEvent(new w.Event('load')); await settle(w);
  const css = frameOf(w).contentDocument.getElementById('mw-layers'), mine = sel => Number((new RegExp(sel.replace(/[.#[\]]/g, '\\$&') + ' \\{ z-index: (\\d+)').exec(css ? css.textContent : '') || [])[1]);
  check('the Map Viewer draws a slot marker (the asteroid, the clouds) above its fog', marker > fogWas, marker + ' / ' + fogWas);
  check('the window lays the fog over the markers, as the game\'s map does (fog after markers), and under the structs', !!css && mine('html[data-win] #rv-map .rv-fog') > marker && mine('html[data-win] #rv-map .rv-fog') < structs, css && css.textContent);
  check('…a folded band\'s strip still runs over the fog', mine('html[data-win] #rv-map .rv-fold') > mine('html[data-win] #rv-map .rv-fog'));
  frameOf(w).dispatchEvent(new w.Event('load')); await settle(w);
  check('…once per page', frameOf(w).contentDocument.querySelectorAll('#mw-layers').length === 1);
  const game = read('structs-webapp/src/js/view_models/components/map/MapComponent.js');
  check('the game\'s own order: markers, structs, their HUD, then the fog', /class="map-markers"[\s\S]*class="map-struct-layer"[\s\S]*class="map-struct-hud-layer"[\s\S]*class="map-fog-of-war-anchor"/.test(game));
}

/* ── Mined out ───────────────────────────────────────────────────────── */
w = await boot({ search: '?planet=2-8851', web: true });
check('a mined-out planet says so, once', /^THRESH MINED OUT$/.test(words(w, cell(w, 'where'))) && $$(w, '.mw-top .sui-badge').length === 1 && theme(cell(w, 'where')) === 'enemy', words(w, cell(w, 'where')));
check('…no readings, no roster, no log, and no way to move a fleet there', !cell(w, 'readings') && !control(w, 'Roster') && !control(w, 'Battle log') && !control(w, 'Move your fleet here') && !/VULNERABLE/.test(words(w, $(w, '#mw-hud'))));

/* ── A raid of yours (your replicant's) ──────────────────────────────── */
w = await boot({ search: '?planet=2-8841&label=raid-2-8841' });
told = engine(w); await settle(w, 1100);
check('your raid: the place in the enemy theme, the raid cell yours', theme(cell(w, 'where')) === 'enemy' && theme(cell(w, 'raid')) === 'player' && /^SHIELDS VULNERABLE YOUR RAID 21 BLOCKS PROOF DIFFICULTY \d+ RETREAT$/.test(words(w, cell(w, 'raid')))
  && cell(w, 'raid').querySelector('.sui-badge').classList.contains('sui-mod-default'), words(w, cell(w, 'raid')));
check('…no percentage: a proof has no partial progress', !/%/.test(words(w, $(w, '#mw-hud'))) && !$(w, '#mw-hud .sui-action-bar-progress-bar, #mw-hud .sx-bar'));
check('…the seats stay where the app puts them (owner left, raider right); only the themes follow the relation', told.some(t => t[0] === 'sides' && t[1].def === 'enemy' && t[1].atk === 'player'));

/* ── The raid ends ───────────────────────────────────────────────────── */
w = await boot({ search: '?planet=2-8842&label=raid-2-8842' });
check('won: the result as the app words it, who raided whom, in your theme', /^RAIDER WON VANTA-001 RAIDED KESTREL$/.test(words(w, cell(w, 'raid'))) && theme(cell(w, 'raid')) === 'player'
  && cell(w, 'raid').querySelector('.sui-badge').classList.contains('sui-mod-default') && !cell(w, 'where').querySelector('.sui-badge'), words(w, cell(w, 'raid')));
w = await boot({ search: '?planet=2-226&label=raid-2-226' });
check('lost: the same cell in the enemy theme', /^RAIDER WON KESTREL RAIDED YOU$/.test(words(w, cell(w, 'raid'))) && theme(cell(w, 'raid')) === 'enemy' && cell(w, 'raid').querySelector('.sui-badge').classList.contains('sui-mod-destructive')
  && $$(w, '.mw-top .sui-badge').length === 1, words(w, cell(w, 'raid')));

/* ── Narrow ──────────────────────────────────────────────────────────── */
w = await boot({ search: '?planet=2-224&label=raid-2-224', width: 500 });
const lines = w => $$(w, '.mw-top .mw-line');
check('a narrow window wraps the Status Bar to rows: the place and the tools, the raid, the readings', $(w, '.mw-top').classList.contains('mw-narrow') && lines(w).length === 3
  && lines(w)[0].contains(cell(w, 'where')) && lines(w)[0].contains(cell(w, 'tools')) && lines(w)[1].contains(cell(w, 'raid')) && lines(w)[2].contains(cell(w, 'readings')));
check('…names fold to icons that keep their names', words(w, cell(w, 'where')) === '' && /Planet Breakwater 2-224/.test($(w, '[data-place="2-224"]').getAttribute('aria-label')) && /^SHIELDS VULNERABLE 14 BLOCKS$/.test(words(w, cell(w, 'raid')))
  && !reading(w, 'power').querySelector('.energy-usage-net') && $$(w, '.mw-rail a').every(a => a.textContent === ''), words(w, cell(w, 'raid')));
check('…nothing becomes a column beside the map', !$(w, '.mw-side, .mw-left, .mw-right') && frameOf(w).parentElement.id === 'mw');
w.innerWidth = 1680; w.dispatchEvent(new w.Event('resize')); await settle(w);
check('…and widening it puts the names back', !$(w, '.mw-top').classList.contains('mw-narrow') && /^BREAKWATER$/.test(words(w, cell(w, 'where'))));

/* ── A fleet ─────────────────────────────────────────────────────────── */
w = await boot({ search: '?fleet=9-271&label=raid-9-271' });
check('a fleet\'s window follows it: the fleet, then the planet it is at', /^FLEET GULLROCK$/.test(words(w, cell(w, 'where'))) && new URL(frameOf(w).src).searchParams.get('fleet') === '9-271'
  && w.document.title === 'Structs · Map · Fleet 9-271 · at Gullrock · 2-8841', w.document.title);
w = await boot({ search: '?fleet=9-999&label=raid-9-999' });
check('a fleet between planets says so, in the game\'s cell, with a way to read again', /FLEET IS NOT AT A PLANET RIGHT NOW READ AGAIN/.test(words(w, $(w, '.mw-notice'))) && !!$(w, '.mw-notice .sui-status-bar-panel') && rail(w).hidden);

/* ── What cannot be read ─────────────────────────────────────────────── */
w = await boot({ search: '?planet=2-404&label=raid-2-404' });
check('a planet that cannot be observed says why', /PLANET UNAVAILABLE: NOT FOUND/.test(words(w, $(w, '.mw-notice'))));
let fail = true;
w = await boot({ search: '?planet=2-223&label=raid-2-223', fix: { mcp_raid_state: a => { if (fail) throw new Error('indexer timed out'); return { generation: 1, snapshot: JSON.parse(JSON.stringify(w.__MAPWINDOW__.PLANETS['2-223'])) }; } } });
check('a failed read is said in the backend\'s words', /INDEXER TIMED OUT READ AGAIN/.test(words(w, $(w, '.mw-notice'))));
fail = false; await press(w, 'Read again'); await settle(w, 120);
check('…and READ AGAIN reads it', /^DOCKSIDE$/.test(words(w, cell(w, 'where'))) && !/TIMED OUT/.test(words(w, $(w, '.mw-notice'))));
w = await boot({ search: '' });
check('a window with no place says so and frames nothing', /NO PLANET OR FLEET CHOSEN/.test(words(w, $(w, '.mw-notice'))) && !frameOf(w) && calls(w, 'mcp_raid_state').length === 0);

/* ── Deep links ──────────────────────────────────────────────────────── */
w = await boot({ search: '?planet=2-223&label=raid-2-223', hash: '#struct=5-22' });
check('a deep link to a struct opens with it selected', /#struct=5-22$/.test(frameOf(w).src) && w.MapWindow.state().sel === '5-22');
w = await boot({ search: '?planet=2-223&label=raid-2-223&warning=' + encodeURIComponent('comms/0-1/!r%3As/event/%24e/warning/%40a%3As') });
check('the way back to a raid warning that opened the window is kept', !!$(w, '#rv-warning-origin') && !$(w, '#rv-warning-origin').classList.contains('hidden'));

/* ── Names hidden ────────────────────────────────────────────────────── */
w = await boot({ search: '?planet=2-8812&label=raid-2-8812', stored: { 'structs.console.hide-names': '1' } });
told = engine(w); await settle(w, 1100);
check('with names hidden another player is their id alone, and no tag', /^ASHFALL$/.test(words(w, cell(w, 'where'))) && told.filter(t => t[0] === 'sides').at(-1)[1].says.owner === 'Owner: 1-61. Opens their page', words(w, cell(w, 'where')));
w = await boot({ search: '?planet=2-111076&label=raid-2-111076', stored: { 'structs.console.hide-names': '1' } });
check('…and an unnamed planet of theirs is its id, not their name', /^PLANET 2-111076$/.test(words(w, cell(w, 'where'))) && w.document.title === 'Structs · Map · Planet 2-111076', words(w, cell(w, 'where')) + ' | ' + w.document.title);

/* ── A planet with no name of its own (most have none) ───────────────── */
w = await boot({ search: '?planet=2-111076&label=raid-2-111076' });
told = engine(w); await settle(w, 1100);
check('an unnamed planet is called by its owner in the place cell, the id on hover', /^TERN'S PLANET$/.test(words(w, cell(w, 'where'))) && $(w, '[data-place="2-111076"]').dataset.named === 'owner'
  && $(w, '[data-place="2-111076"]').title === "Tern's planet 2-111076. Opens its page" && !/2-111076/.test(words(w, $(w, '#mw-hud'))), words(w, cell(w, 'where')));
check('…and in the window\'s title', w.document.title === "Structs · Map · Tern's planet", w.document.title);
check('…a guild-mate\'s quiet planet: the player theme, one row, nothing about the Command Ship (online and home), shield and ore alone', theme(cell(w, 'where')) === 'player' && $$(w, '.mw-top .mw-line').length === 1
  && !reading(w, 'command') && !!reading(w, 'shield') && !!reading(w, 'ore') && !reading(w, 'power') && !$(w, '.mw-top .sui-badge') && !$(w, '.mw-top [data-owner]'));
{
  const sides = told.filter(t => t[0] === 'sides').at(-1)[1];
  check('…you bottom left, the owner bottom right in the player theme (same guild), with nothing selected and no raid', sides.def === 'player' && sides.viewer && sides.viewer.id === '1-194'
    && sides.says.owner === 'Owner: Tern of OH. Opens their page', JSON.stringify(sides));
}
await press(w, 'Roster');
{
  const row = $(w, '.mw-drawer [data-struct="5-904"]'), k = [...row.children];
  check('a struct type with no art leads with its ambit icon, as before, and has no second mark', k[0].classList.contains('mw-amb') && k[0].classList.contains('sui-icon-air') && !row.querySelector('.mw-type') && !row.querySelector('.mw-amb-mark')
    && !!$(w, '.mw-drawer [data-struct="5-900"] .mw-type'), row.outerHTML.slice(0, 200));
}
w = await boot({ search: '?planet=2-111090&label=raid-2-111090' });
told = engine(w); await settle(w, 1100);
check('a stranger\'s unnamed planet: called by its owner, in the enemy theme, the owner\'s seat hostile', /^SABLE'S PLANET$/.test(words(w, cell(w, 'where'))) && theme(cell(w, 'where')) === 'enemy' && w.document.title === "Structs · Map · Sable's planet"
  && told.filter(t => t[0] === 'sides').at(-1)[1].def === 'enemy' && !reading(w, 'command'), words(w, cell(w, 'where')) + ' | ' + w.document.title);
w = await boot({ search: '?planet=2-111099&label=raid-2-111099' });
await settle(w, 300);
check('only where the owner is unknown too is a planet its id; no name is made up', /^PLANET 2-111099$/.test(words(w, cell(w, 'where'))) && w.document.title === 'Structs · Map · Planet 2-111099' && $(w, '[data-place="2-111099"]').dataset.named === '', words(w, cell(w, 'where')) + ' | ' + w.document.title);
w = await boot({ search: '?planet=2-226&label=raid-2-226' });
check('a destroyed or offline Command Ship is read in the app\'s word', ['OFFLINE', 'DESTROYED', 'AWAY'].includes(words(w, reading(w, 'command'))), words(w, reading(w, 'command')));
{
  const snap = JSON.parse(JSON.stringify(w.__MAPWINDOW__.PLANETS['2-226'])), ship = snap.structs.find(u => u.is_command);
  ship.destroyed = true; ship.health = 0;
  const w2 = await boot({ search: '?planet=2-226&label=raid-2-226', fix: { mcp_raid_state: () => ({ generation: 1, snapshot: JSON.parse(JSON.stringify(snap)) }) } });
  check('…DESTROYED, in the destructive tone', words(w2, reading(w2, 'command')) === 'DESTROYED' && reading(w2, 'command').dataset.state === 'destroyed' && !!reading(w2, 'command').querySelector('.sui-text-destructive'), words(w2, reading(w2, 'command')));
}

/* ── The page, the stylesheet, what was removed ──────────────────────── */
{
  const css = read('frontend/console/map-window.css'), js = read('frontend/console/map-window.js'), main = read('frontend/css/main.css'), sui = read('frontend/css/sui/sui.css');
  check('the page loads the game\'s stylesheets, the kit for its drawers, and no Console map screen', /href="\.\.\/css\/sui\/sui\.css"/.test(PAGE) && /href="kit\.css"/.test(PAGE) && /href="map-window\.css"/.test(PAGE)
    && /<div id="mw"><div id="sx-root">/.test(PAGE) && !/room-map\.js/.test(PAGE) && /shield-readout\.js/.test(PAGE) && /"\.\.\/battle-art\.js"/.test(PAGE));
  /* The backdrop beside the board is the board's own art, laid from the row's own metrics (raidview.test.mjs drives it). */
  {
    const rv = read('frontend/raidview.js'), page = read('frontend/raidview.html');
    check('the backdrop has no placement of its own: whole tiles in each row, a cell\'s box and background rules, no separate strip or scaled image',
      /function layBackdrop\(map, side\)/.test(rv) && !/--rv-bleed-t/.test(rv + page) && !/\.rv-row::(before|after)/.test(page)
      && /\.rv-bleed-tile \{ flex: none; width: var\(--tile-width\); height: var\(--tile-height\);\s*background-repeat: no-repeat; background-position: center; image-rendering: pixelated; \}/.test(page)
      && !/rv-bleed[^{]*\{[^}]*background-size/.test(page));
    check('…and in the map window every column is the art that repeats: no edge tile mid-window', /function hPosOf\(colIndex, colCount\) \{[\s\S]{0,400}if \(WIN\) return 'middle';/.test(rv));
  }
  check('the Console\'s map screen is gone: no file, no loader, no shared mount', !existsSync(new URL('../../frontend/console/room-map.js', import.meta.url)) && !/room-map\.js/.test(read('frontend/console/index.html')) && !/ConsoleMap\b/.test(js));
  check('the stylesheet is tokens only: no colour literal, no font-size, no fallback', !/#[0-9a-fA-F]{3,8}\b/.test(css.replace(/\/\*[\s\S]*?\*\//g, '')) && !/font-size|font-family/.test(css) && !/var\(--[a-z0-9-]+\s*,/.test(css));
  const tokens = [...new Set([...css.matchAll(/var\((--[a-z0-9-]+)/g)].map(m => m[1]))].filter(t => !new RegExp(t + ':').test(sui + main + read('frontend/console/kit.css') + css));
  check('…and every token it names exists', tokens.length === 0, tokens.join(','));
  /* The few rules the game keeps in main.css (which this page does not load) are written here as the game has them. */
  const rule = (text, sel) => { const m = new RegExp(sel.replace(/[.#[\]]/g, '\\$&') + '\\s*\\{([^}]*)\\}').exec(text); return m ? m[1].replace(/\s+/g, ' ').trim().replace(/;$/, '').split('; ').sort().join('; ') : null; };
  check('the shield symbol\'s wrapper is main.css\'s rule, verbatim', rule(css, '.planetary-shield-symbol-wrapper') !== null && rule(css, '.planetary-shield-symbol-wrapper') === rule(main, '.planetary-shield-symbol-wrapper'), rule(css, '.planetary-shield-symbol-wrapper') + ' vs ' + rule(main, '.planetary-shield-symbol-wrapper'));
  check('the ticker stands where main.css puts it: 16px over the Action Bar', /#hud-ticker \{[^}]*bottom: calc\(100% \+ var\(--spacing-xl\)\)/.test(main) && /#hud-ticker \{[^}]*bottom: calc\(92px \+ var\(--spacing-xl\)\)/.test(css));
  check('the HUD is drawn at the game\'s doubling, at the game\'s own breakpoints', /@media only screen and \(min-width: 1152px\), only screen and \(min-height: 1024px\) \{\s*#mw-hud, #mw-over \{ transform: scale\(2\)/.test(css)
    && /@media only screen and \(min-width: 2304px\), only screen and \(min-height: 2048px\) \{\s*#mw-hud, #mw-over \{ transform: scale\(4\)/.test(css));
  check('every game class the HUD is built from exists in the game\'s stylesheet', ['sui-status-bar', 'sui-status-bar-panel', 'sui-resource', 'sui-badge', 'hud-ticker', 'hud-ticker-line', 'hud-ticker-text', 'sui-unit', 'energy-usage-unit',
    'sui-icon-space', 'sui-icon-air', 'sui-icon-land', 'sui-icon-water', 'sui-icon-deployed-structs', 'sui-icon-enemy-deployed-structs', 'sui-icon-alpha-ore', 'sui-icon-energy', 'sui-icon-energy-insufficient',
    'sui-icon-attacker', 'sui-icon-destroyed', 'sui-icon-counter-attack', 'sui-icon-defender-block', 'sui-icon-defending', 'sui-icon-defended', 'sui-icon-attention'].every(c => new RegExp('\\.' + c + '\\b').test(sui)));
  check('…and every glyph in the icon font', ['planet', 'fleet-tile', 'add', 'subtract', 'phone', 'combat-log', 'info', 'raid', 'in-progress', 'cmd-post', 'mine', 'refine', 'deploy', 'okay', 'move', 'dmg', 'unpowered', 'incoming', 'outgoing', 'planetary-shield'].every(g => new RegExp('\\.icon-' + g + ':').test(read('frontend/css/structicons.css'))));
  for (const state of ['secure', 'vulnerable', 'breached']) for (const side of ['player', 'raid_enemy']) check('shield art ships: ' + state + ' / ' + side, existsSync(new URL('../../frontend/img/non_standard_icons/shield_' + state + '_' + side + '.png', import.meta.url)));
  check('the window frames the Map Viewer and asks only for what a framed page may', /'&embed=1&hud=0&win=1'/.test(js) && /FRAME_CMDS = new Set\(\[/.test(js) && !/terminal_fleet_move|mcp_ticket_sign/.test(/FRAME_CMDS = new Set\(\[([^\]]*)\]/.exec(js)[1]));
  check('no sentence explains anything, and no vendor is named', !/Everything said about|Nothing has been said|Claude|Anthropic|OpenAI/i.test(js.replace(/\/\*[\s\S]*?\*\//g, '')));
  const rust = read('src-tauri/src/mcp/raid_view.rs');
  check('the app opens this page for every map window', /pub const WINDOW_PAGE: &str = "console\/map-window\.html";/.test(rust));
}

/* ── X3: one raid played back (`?raid=<the block its end was recorded at>`) ── */
{
  const w = await boot({ search: '?planet=2-223&label=raid-2-223&raid=2600000' });
  const told = engine(w, { _applyAttacks: p => told.push(['attacks', p]), _applySnapshot: p => told.push(['snap', p]), _state: { generation: 3, snapshot: { planet_id: '2-223', structs: [] } } });
  await settle(w, 700);
  check('X3 the window opened on a raid reads THAT raid by its end block', calls(w, 'mcp_raid_replay').length === 1 && JSON.stringify(calls(w, 'mcp_raid_replay')[0].args) === JSON.stringify({ planetId: '2-223', endBlock: 2600000 }), JSON.stringify(calls(w, 'mcp_raid_replay')));
  const rc = cell(w, 'raid');
  check('X3 …the raid cell says how it ended from your side (your planet raided: LOST), when, who raided whom, the ore', !!rc && rc.dataset.replay === '2600000' && /^LOST REPLAY · 2026-12-10 KESTREL RAIDED YOU ORE TAKEN 173/.test(words(w, rc)) && theme(rc) === 'enemy' && !/RAIDER WON/.test(words(w, rc)), words(w, rc));
  check('X3 …the log drawer opens on that raid\'s rows alone', !drawer(w).hidden && /^THE RAID · 3/.test(words(w, drawer(w))) && drawer(w).querySelectorAll('.mw-log-row').length === 3 && !/MINING STARTED/.test(words(w, drawer(w))), words(w, drawer(w)).slice(0, 300));
  const fed = told.filter(t => t[0] === 'attacks');
  check('X3 …its shots are handed to the Map Viewer to play, in its generation', fed.length === 1 && fed[0][1].generation === 3 && fed[0][1].attacks.length === 1 && fed[0][1].attacks[0].attacker_id === '5-781', JSON.stringify(fed));
  await settle(w, 1000);
  check('X3 …once played, the board is laid back to what stands now', told.some(t => t[0] === 'snap' && t[1].generation === 3), JSON.stringify(told.map(t => t[0])));
  await press(w, 'End the replay');
  check('X3 END REPLAY: the cell goes, the log closes, the board is laid again', !cell(w, 'raid') && drawer(w).hidden && told.filter(t => t[0] === 'snap').length >= 2 && !w.MapWindow.state().replay);
  w.replayRaid(2599000); await settle(w, 200);
  check('X3 a raid the record does not hold: the backend\'s words with a retry, nothing played', /No raid ended at block 2599000/i.test(words(w, drawer(w))) && /NOT READ/.test(words(w, cell(w, 'raid'))) && told.filter(t => t[0] === 'attacks').length === 1, words(w, drawer(w)));
}
/* X3: a window opened without a raid plays none back. */
{
  const w = await boot();
  check('X3 a window opened without a raid plays none back', calls(w, 'mcp_raid_replay').length === 0 && !cell(w, 'raid'));
}
done();
