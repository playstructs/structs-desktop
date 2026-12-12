// System: status, signing, agent access, updates, settings and their opened screens, the strip, sound, accounts.
import { boot, text, calls, go, settle, check, done } from './_sx.mjs';

const opts = { rooms: ['system'], fixtures: ['system'], extra: ['frontend/sound-catalogue.js'] };
const ws = w => w.document.getElementById('workspace');
const find = (w, label, root) => [...(root || ws(w)).querySelectorAll('a, [role=button], button')].find(n => n.textContent.trim() === label || n.getAttribute('aria-label') === label);
const click = (w, label, root) => { const a = find(w, label, root); if (!a) throw Error('no control ' + label); a.click(); };
const box = (w, label, root) => { const l = [...(root || ws(w)).querySelectorAll('label')].find(n => n.textContent === label); if (!l) throw Error('no switch ' + label); return (root || ws(w)).querySelector('#' + l.htmlFor); };
const float = w => w.document.querySelector('.sx-float');
const sign = async (w, verb) => { [...float(w).querySelectorAll('a')].find(a => a.textContent === verb).click(); await settle(w, 80); };
const active = w => w.document.querySelector('.sui-screen-nav-item.sui-mod-active')?.textContent;
const set = v => ({ domain: v[0], payload: v[1] });
const last = (w, cmd) => calls(w, cmd).at(-1)?.args;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ── Status ────────────────────────────────────────────────────────────────
let w = await boot({ ...opts, hash: '#settings' });
await settle(w, 100);
check('system opens on status with its four sub-tabs', active(w) === 'STATUS' && [...w.document.querySelectorAll('.sui-screen-nav-item')].map(a => a.textContent).join('|') === 'STATUS|SETTINGS|SOUND|ACCOUNTS');
check('a degraded verdict is said once at the top', ws(w).querySelector('.sui-message-inline-alert')?.textContent === 'SYSTEM DEGRADED · RELAY 2');
check('every part is listed with its state and what it says', ws(w).querySelectorAll('tbody tr').length === 10 && /RELAY 2DEGRADEDSTALLED · READS ON RELAY 1\d\d:\d\d/.test(text(w)) && /9 OF 10 OK/.test(text(w)));
check('status reads the queue, the guild and the agent', /WAITING2/.test(text(w)) && /REFUSED · LAST 31/.test(text(w)) && /GUILDORBITAL HYDRO/.test(text(w)) && /BUILD0\.1\.524UPDATE READY/.test(text(w)));
check('status does not check the release server on its own', calls(w, 'check_for_update').length === 0);
{
  const rows = [...ws(w).querySelectorAll('tbody tr')], says = ws(w).querySelector('.sx-says'), over = (tr, type) => tr.dispatchEvent(new w.MouseEvent(type, { bubbles: type !== 'mouseenter' && type !== 'mouseleave' }));
  check('the build part is named BUILD', rows.at(-1).firstChild.textContent === 'BUILD' && !/COMMAND BUILD/.test(text(w)), rows.at(-1).textContent);
  check('with nothing picked, the line under the table says the sick part in full', says.textContent === 'RELAY 2DEGRADEDSTALLED · READS ON RELAY 1', says.textContent);
  over(rows[7], 'mouseenter');
  check('the row under the pointer is said in full under the table', says.textContent === 'WORKOKGPU · 412 MH/S', says.textContent);
  over(ws(w).querySelector('table.t').parentElement, 'mouseleave');
  check('leaving the table goes back to the sick part', /^RELAY 2/.test(says.textContent));
  rows[1].click();
  check('a picked row is marked and stays said when the pointer leaves', rows[1].classList.contains('sx-on') && says.textContent === 'RELAY 1OK0 BLOCKS BEHIND');
  over(rows[4], 'mouseenter'); over(ws(w).querySelector('table.t').parentElement, 'mouseleave');
  check('the picked row comes back after a hover elsewhere', says.textContent === 'RELAY 1OK0 BLOCKS BEHIND', says.textContent);
  rows[1].click();
  check('picking it again lets go', !rows[1].classList.contains('sx-on'));
  const health = JSON.parse(JSON.stringify(w.__FIX__.mcp_health));
  health.verdict.parts.find(p => p.key === 'build').name = 'Command build';
  health.verdict.parts.find(p => p.key === 'relay1').words = ['323 blocks behind'];
  const old = await boot({ ...opts, hash: '#settings/status', fix: { mcp_health: health } });
  await settle(old, 100);
  check('a backend that still says Command build is read as BUILD', !/COMMAND BUILD/.test(text(old)) && [...ws(old).querySelectorAll('tbody tr')].at(-1).firstChild.textContent === 'BUILD');
  const r1 = ws(old).querySelectorAll('tbody tr')[1];
  r1.dispatchEvent(new old.MouseEvent('mouseenter'));
  check('a long reading is whole under the table and the verdict is the backend’s own', ws(old).querySelector('.sx-says').textContent === 'RELAY 1OK323 BLOCKS BEHIND' && r1.querySelector('.el').style.maxWidth === '130px');
}
w = await boot({ ...opts, hash: '#settings/status', fix: { mcp_health: () => { throw new Error('Watchdog unavailable'); } } });
await settle(w, 80);
check('a failed status read shows the backend words and a retry', /WATCHDOG UNAVAILABLE/.test(text(w)) && !!find(w, 'TRY AGAIN'));

// ── Signing ───────────────────────────────────────────────────────────────
w = await boot({ ...opts, hash: '#settings/status/signing' });
await settle(w, 100);
check('signing counts what waits and what was refused', /WAITING2/.test(text(w)) && /SENDING1/.test(text(w)) && /ACCEPTED1OF LAST 3/.test(text(w)) && /REFUSED1/.test(text(w)));
check('signing lists the queue then the results with the reason', /STRUCT MINEYOUSENDING/.test(text(w)) && /STRUCT BUILD INITIATEYOUWAITING3 BLOCKS/.test(text(w)) && /STRUCT BUILD INITIATE1-271REFUSEDINSUFFICIENT CHARGE/.test(text(w)) && /PLAYER SENDSWEEPSKIPPEDBELOW THRESHOLD/.test(text(w)));
click(w, 'MOVE UP'); await settle(w);
check('nothing moves until a waiting act is chosen', calls(w, 'mcp_tx_mutate').length === 0);
ws(w).querySelectorAll('tbody tr')[2].click(); await settle(w);
click(w, 'MOVE UP'); await settle(w, 120);
check('move up names the act', same(last(w, 'mcp_tx_mutate'), { op: 'move_up', id: 't3' }) && /PLAYER SENDYOUWAITING.*STRUCT BUILD INITIATEYOUWAITING/.test(text(w)));
ws(w).querySelectorAll('tbody tr')[1].click(); await settle(w);
click(w, 'CANCEL'); await settle(w);
check('cancel is a ticket', /CANCEL A QUEUED ACT/.test(float(w).textContent) && calls(w, 'mcp_tx_mutate').length === 1);
await sign(w, 'CANCEL IT');
check('cancel names the act', same(last(w, 'mcp_tx_mutate'), { op: 'cancel', id: 't3' }));
click(w, 'DONE', float(w)); await settle(w, 120);
check('after a cancel the queue is read again', /WAITING1/.test(text(w)));
w.__FIX__.mcp_tx_mutate = { ok: false, error: 'already sending' };
ws(w).querySelectorAll('tbody tr')[1].click(); await settle(w); click(w, 'MOVE UP'); await settle(w, 80);
check('a refusal from the queue is shown', /ALREADY SENDING/.test(text(w)));
w = await boot({ ...opts, hash: '#settings/status/signing', fix: { mcp_tx_snapshot: { queue: null, queue_error: 'game window is signed out', history: [], history_error: null } } });
await settle(w, 100);
check('a queue that cannot be read is not drawn as zero', /GAME WINDOW IS SIGNED OUT/.test(text(w)) && /WAITING—/.test(text(w)) && /NOTHING SIGNED YET/.test(text(w)));

// ── Agent access ──────────────────────────────────────────────────────────
w = await boot({ ...opts, hash: '#settings/access' });
await settle(w, 120);
check('the old access route opens agent access', active(w) === 'STATUS' && /AGENT ACCESS/.test(text(w)));
check('agent tasks and what they did are listed', /RAID 2-8840STRIKEWORKING/.test(text(w)) && /RENT 0\.5 KWACTIONFAILED/.test(text(w)) && /rented 0\.5 kW from Tidewright/.test(text(w)) && calls(w, 'mcp_feed_lines')[0].args.actor === 'AGENT');
check('agent access is one switch with no approval step', box(w, 'ON').checked === true && !/APPROV/i.test(text(w)));
box(w, 'ON').click(); await settle(w, 100);
check('the switch saves on change and is read again', same(last(w, 'set_mcp_enabled'), { enabled: false }) && box(w, 'ON').checked === false && calls(w, 'get_mcp_config').length === 2);
const boards = () => [...ws(w).querySelectorAll('.sx-sec')].find(s => /^WEB BOARD/.test(s.textContent));
box(w, 'ON', boards()).click(); await settle(w, 120);
check('the web board switch saves through its own domain', same(last(w, 'mcp_config_set'), set(['web_board', { enabled: true }])) && !!find(w, 'COPY LINK') && !/token=/.test(text(w)));
w.__FIX__.set_mcp_enabled = () => { throw new Error('Config file is locked'); };
box(w, 'ON').click(); await settle(w, 100);
check('a refused switch goes back and says why', box(w, 'ON').checked === false && /CONFIG FILE IS LOCKED/.test(text(w)));

// ── Updates ───────────────────────────────────────────────────────────────
w = await boot({ ...opts, hash: '#settings/status/updates' });
await settle(w, 100);
check('updates reads the installed and the ready build', /INSTALLED0\.1\.524/.test(text(w)) && /READY0\.1\.525/.test(text(w)) && /DARWIN-AARCH64/.test(text(w)) && /PROOFS RUNNING6/.test(text(w)));
click(w, 'DOWNLOAD 0.1.525'); await settle(w, 100);
check('download stages the update, then offers the restart', calls(w, 'download_and_install_update').length === 1 && /READY TO INSTALL/.test(text(w)) && calls(w, 'relaunch_app').length === 0);
click(w, 'RESTART TO UPDATE'); await settle(w);
check('restart is a ticket that says proofs are running', /RESTART TO UPDATE/.test(float(w).textContent) && /PROOFS RUNNING6/.test(float(w).textContent) && calls(w, 'relaunch_app').length === 0);
await sign(w, 'RESTART');
check('the restart happens only on the press', calls(w, 'relaunch_app').length === 1);
w = await boot({ ...opts, hash: '#settings/status/updates', fix: { check_for_update: { available: false, publishing: false, current_version: '0.1.525', latest_version: '0.1.525', url: 'u', target: 'darwin-aarch64' } } });
await settle(w, 100);
check('an up-to-date build offers no download', /UP TO DATE/.test(text(w)) && !find(w, 'DOWNLOAD 0.1.525'));
w = await boot({ ...opts, hash: '#settings/status/updates', fix: { check_for_update: () => { throw new Error('GitHub releases API returned 403'); } } });
await settle(w, 100);
check('a failed update check shows the backend words', /GITHUB RELEASES API RETURNED 403/.test(text(w)));

// ── Settings ──────────────────────────────────────────────────────────────
w = await boot({ ...opts, hash: '#settings/settings' });
await settle(w, 150);
check('settings reads sound, engine, alerts and the desktop switches', /MUSIC40/.test(text(w)) && /EFFECTS80/.test(text(w)) && /RUNS ONGPU/.test(text(w)) && /AT ONCE12/.test(text(w)) && box(w, 'PROTECT MY OWN').checked && !box(w, 'WEB BOARD').checked && box(w, 'AGENT ACCESS').checked);
check('an alert group that is partly on is shown as mixed', box(w, 'COMMS').indeterminate === true && box(w, 'RAIDS').checked && !box(w, 'POWER').checked);
check('the strip over the game is off until the player turns it on', /STRIPOFF/.test(text(w)));
box(w, 'PROTECT MY OWN').click(); await settle(w, 100);
check('protect my own saves on change and is read again', same(last(w, 'mcp_protect_set'), { protect_own: false }) && !box(w, 'PROTECT MY OWN').checked && calls(w, 'mcp_protect').length >= 3);
box(w, 'COMMS').click(); await settle(w, 100);
check('an alert group saves as a group', same(last(w, 'mcp_config_set'), set(['notify', { group: 'Comms', on: true }])) && box(w, 'COMMS').checked && !box(w, 'COMMS').indeterminate);
box(w, 'DESKTOP ALERTS').click(); await settle(w, 100);
check('the master alert switch saves alone', same(last(w, 'mcp_config_set'), set(['notify', { enabled: false }])));
w.__FIX__.mcp_protect_set = () => { throw new Error('Doctrine store is busy'); };
box(w, 'PROTECT MY OWN').click(); await settle(w, 100);
check('a refused setting goes back and says why', !box(w, 'PROTECT MY OWN').checked && /DOCTRINE STORE IS BUSY/.test(text(w)));
{
  /* The web board's own refusal of get_mcp_config (web_board.rs WEB_REFUSED), word for word. */
  const refusal = () => { throw new Error('Agent access is shown in the Structs desktop app: its settings hold the agent token.'); };
  let wb = await boot({ ...opts, hash: '#settings/settings', fix: { get_mcp_config: refusal } });
  await settle(wb, 100);
  const desk = [...ws(wb).querySelectorAll('.sx-sec')].find(x => x.firstChild.textContent === 'DESKTOP'), row = desk.querySelector('[data-elsewhere]');
  check('in a browser, agent access is one quiet row that says where it lives', !!row && row.textContent === 'AGENT ACCESSIN THE DESKTOP APP' && row.lastChild.classList.contains('sui-text-hint'), desk.textContent);
  check('that row is no error and has no retry', !desk.querySelector('.sui-message-inline-alert') && !find(wb, 'TRY AGAIN', desk) && !/HOLD THE AGENT|TOKEN/.test(desk.textContent), desk.textContent);
  check('the other desktop switches are still there', !!box(wb, 'WEB BOARD', desk) && !!box(wb, 'PROTECT MY OWN', desk));
  await go(wb, '#settings/status/agents');
  check('the agent screen says the same, quietly', !!ws(wb).querySelector('[data-elsewhere]') && /AGENT ACCESSIN THE DESKTOP APP/.test(text(wb)) && !/HOLD THE AGENT/.test(text(wb)), text(wb).slice(0, 200));
  wb = await boot({ ...opts, hash: '#settings/settings', fix: { get_mcp_config: () => { throw new Error('Config store is locked'); } } });
  await settle(wb, 100);
  const desk2 = [...ws(wb).querySelectorAll('.sx-sec')].find(x => x.firstChild.textContent === 'DESKTOP');
  check('a real failure is still an error in the backend words with a retry', /CONFIG STORE IS LOCKED/.test(desk2.textContent) && !!find(wb, 'TRY AGAIN', desk2) && !desk2.querySelector('[data-elsewhere]'));
  wb = await boot({ ...opts, hash: '#settings/settings', fix: { get_mcp_config: refusal } });
  wb.__TAURI_INTERNALS__ = {};
  await go(wb, '#settings/status'); await go(wb, '#settings/settings');
  const desk3 = [...ws(wb).querySelectorAll('.sx-sec')].find(x => x.firstChild.textContent === 'DESKTOP');
  check('in the native window the same words are a real error', /AGENT ACCESS IS SHOWN/.test(desk3.textContent) && !!find(wb, 'TRY AGAIN', desk3) && !desk3.querySelector('[data-elsewhere]'), desk3.textContent);
}
w = await boot({ ...opts, hash: '#settings/settings', fix: { mcp_config_bundle: () => { throw new Error('Config unavailable'); } } });
await settle(w, 150);
check('one failed section does not blank the others', /CONFIG UNAVAILABLE/.test(text(w)) && /MUSIC40/.test(text(w)) && !!box(w, 'PROTECT MY OWN'));
for (const [old, tab] of [['interface', 'SETTINGS'], ['layouts', 'SETTINGS'], ['prices', 'SETTINGS'], ['desktop-alerts', 'SETTINGS'], ['automation', 'SETTINGS']]) { await go(w, '#settings/' + old); check('old route #settings/' + old + ' still lands', active(w) === tab); }

// routes
w = await boot({ ...opts, hash: '#settings/desktop-alerts' });
await settle(w, 150);
check('event routes list each event and where it is told', /RAID ON USALWAYSALWAYSONONALARM/.test(text(w)) && /POWER USED ≥ 90%ONALWAYS—OFFOFF/.test(text(w)), text(w));
check('events that always get through are named', /ALWAYS GET THROUGHRAID ON USYES/.test(text(w)));
click(w, 'Power used ≥ 90% · os · off'); await settle(w, 120);
check('a route saves the one edit with its before and after', same(last(w, 'mcp_notify_route_edit'), { row: 'power_used', edits: { os: { before: false, after: true } } }) && !!find(w, 'Power used ≥ 90% · os · on'));
w.__FIX__.mcp_notify_route_edit = () => { throw new Error('Rule changed elsewhere'); };
click(w, 'Raid on us · hud · on'); await settle(w, 100);
check('a refused route edit is shown', /RULE CHANGED ELSEWHERE/.test(text(w)));

// engine: set in Work, the old doors land there
w = await boot({ ...opts, hash: '#settings/settings' });
await settle(w, 120);
check('the engine reading links to Work', find(w, 'CHANGE', [...ws(w).querySelectorAll('.sx-sec')].find(n => /^HASH ENGINE/.test(n.textContent))).getAttribute('href') === '#cluster/engine');
for (const old of ['#settings/engine', '#settings/settings/engine']) { await go(w, '#settings'); await go(w, old); check('the old engine route ' + old + ' lands on Work\'s engine', w.location.hash === '#cluster/engine'); }

// status: a log bundle
w = await boot({ ...opts, hash: '#settings/status' });
await settle(w, 120);
click(w, 'SAVE A LOG BUNDLE'); await settle(w, 60);
check('saving a log bundle says where it went', calls(w, 'export_log_bundle').length === 1 && /SAVED · 23\.4 MB/.test(text(w)) && /STRUCTS-2026-12-11-LOG\.ZIP/.test(text(w)));
w = await boot({ ...opts, hash: '#settings/status', fix: { export_log_bundle: () => { throw new Error('disk is full'); } } });
await settle(w, 120);
click(w, 'SAVE A LOG BUNDLE'); await settle(w, 60);
check('a bundle that could not be saved says why', /DISK IS FULL/.test(text(w)));

// prices
w = await boot({ ...opts, hash: '#settings/prices' });
await settle(w, 120);
check('prices list every item and mark the missing ones', /ORE1CHAIN/.test(text(w)) && /STARFIGHTER—NOT VALUED/.test(text(w)) && /TANK12\.5SET BY YOU/.test(text(w)));
ws(w).querySelectorAll('tbody tr')[0].click(); await settle(w);
check('a price the game sets cannot be edited', /SET BY THE GAME/.test(text(w)) && !ws(w).querySelector('input'));
ws(w).querySelectorAll('tbody tr')[1].click(); await settle(w);
const price = ws(w).querySelector('input[aria-label="Alpha for Starfighter"]');
price.value = '-2'; click(w, 'SAVE'); await settle(w, 80);
check('a negative price never reaches the backend', /ENTER ZERO ALPHA OR MORE/.test(text(w)) && calls(w, 'mcp_board_prices_set').length === 0);
price.value = '125.5'; click(w, 'SAVE'); await settle(w, 150);
check('a price saves for its item and is read again', same(last(w, 'mcp_board_prices_set'), { item: 'struct:3', alpha: 125.5 }) && /STARFIGHTER125\.5SET BY YOU/.test(text(w)));
ws(w).querySelectorAll('tbody tr')[2].click(); await settle(w); click(w, 'CLEAR'); await settle(w, 150);
check('clear sends no price, not zero', same(last(w, 'mcp_board_prices_set'), { item: 'struct:4', alpha: null }));

// windows
w = await boot({ ...opts, hash: '#settings/layouts' });
await settle(w, 120);
check('windows lists saved layouts, the startup one and what is open', /SAVED · 2/.test(text(w)) && /WAR2 WINDOWSAT STARTUP/.test(text(w)) && /QUIET1 WINDOWSUSE AT STARTUP/.test(text(w)) && /OPEN NOW · 2/.test(text(w)) && /CONSOLE-1 · THISSETTINGS\/LAYOUTS/.test(text(w)));
click(w, 'USE AT STARTUP'); await settle(w, 120);
check('startup layout saves against the revision read', same(last(w, 'console_layout_startup'), { name: 'Quiet', expectedRevision: 7 }) && /QUIET1 WINDOWSAT STARTUP/.test(text(w)));
ws(w).querySelector('input[aria-label="Layout name"]').value = 'Night'; click(w, 'SAVE THESE WINDOWS'); await settle(w, 120);
check('saving keeps the windows that are open now', last(w, 'console_layout_save').layout.name === 'Night' && last(w, 'console_layout_save').layout.windows.length === 2 && last(w, 'console_layout_save').expectedRevision === 8 && last(w, 'console_layout_save').remove === false);
click(w, 'REMOVE'); await settle(w);
check('removing a layout is a ticket', /REMOVE A LAYOUT/.test(float(w).textContent) && calls(w, 'console_layout_save').length === 1);
await sign(w, 'REMOVE');
check('remove names the layout', last(w, 'console_layout_save').remove === true && !!last(w, 'console_layout_save').layout.name);

// automation
w = await boot({ ...opts, hash: '#settings/automation' });
await settle(w, 120);
check('automation lists each switch', box(w, 'AUTO REBUILD LOSSES').checked && !box(w, 'WATCHDOG REMEDIATE').checked);
box(w, 'WATCHDOG REMEDIATE').click(); await settle(w, 150);
check('a switch saves by name', same(last(w, 'mcp_config_set'), set(['policy', { name: 'watchdog_remediate', enabled: true }])) && box(w, 'WATCHDOG REMEDIATE').checked);

// ── The strip over the game ───────────────────────────────────────────────
w = await boot({ ...opts, hash: '#settings/settings/strip' });
await settle(w, 80);
check('the strip is off and empty by default, with a starter set offered', same(w.HudStrip.read(), { on: false, top: true, names: false, items: [] }) && /NOTHING ON THE STRIP YET/.test(text(w)) && !!find(w, 'USE THE STARTER SET') && w.localStorage.getItem('structs.hud.strip') === null);
const ids = w.HudStrip.catalogue.map(r => r.id);
check('every reading in the catalogue can be added', ids.length === 18 && ws(w).querySelectorAll('[aria-label^="Add "]').length === 18);
check('the built-in list has the ids the game window draws', ['orders_blocked', 'needs_you', 'ore', 'cpu', 'hash_rate'].every(id => ids.includes(id)) && !['gpu', 'blocked', 'needs', 'ore_held'].some(id => ids.includes(id)));
click(w, 'USE THE STARTER SET'); await settle(w);
let strip = JSON.parse(w.localStorage.getItem('structs.hud.strip'));
check('the starter set fills the strip without turning it on', strip.on === false && strip.items.length === 7 && strip.items[1].id === 'power_used' && strip.items[1].amberOver === 90 && /ON THE STRIP · 7/.test(text(w)) && /AMBER 90% · RED 98%/.test(text(w)));
box(w, 'SHOW IT').click(); await settle(w); box(w, 'AT THE BOTTOM').click(); await settle(w); box(w, 'SHOW NAMES').click(); await settle(w);
strip = w.HudStrip.read();
check('show it, names and position save on change', strip.on === true && strip.top === false && strip.names === true);
click(w, 'Add HASH RATE'); await settle(w);
box(w, 'AMBER RULE').click(); await settle(w);
strip = w.HudStrip.read();
check('a reading is added last and takes an amber rule', strip.items.at(-1).id === 'hash_rate' && strip.items.at(-1).amberOver === 10 && /HASH RATE/.test(text(w)) && /OPENSCLUSTER/.test(text(w)));
click(w, 'Move HASH RATE earlier'); await settle(w); click(w, 'Take REPLICANTS off the strip'); await settle(w);
strip = w.HudStrip.read();
check('order and removal are saved', strip.items.length === 7 && strip.items[0].id === 'power_used' && strip.items.at(-2).id === 'hash_rate');
ws(w).querySelector('[data-reading="messages"]').click(); await settle(w);
check('a count reading can be shown only when it is not zero', box(w, 'ONLY WHEN NOT ZERO').checked);
w.HudStrip.write({ on: true, items: [{ id: 'nope' }, { id: 'alpha', amberOver: 'x' }, { id: 'alpha' }] });
check('the stored strip is cleaned on read', same(w.HudStrip.read(), { on: true, top: true, names: false, items: [{ id: 'alpha' }] }));
w.localStorage.setItem('structs.hud.strip', JSON.stringify({ on: true, items: [{ id: 'blocked', amberOver: 0 }, { id: 'gpu', amberOver: 90 }, { id: 'needs' }, { id: 'ore_held' }] }));
check('readings saved under older names are kept under the game window\'s ids, and one it cannot draw is dropped', same(w.HudStrip.read().items, [{ id: 'orders_blocked', amberOver: 0 }, { id: 'needs_you' }, { id: 'ore' }]));
// The game window publishes what it can draw; this screen lists exactly that.
w.localStorage.setItem('structs.hud.strip.catalogue', JSON.stringify([
  { id: 'alpha', label: 'Alpha', icon: 'sui-icon sui-icon-alpha-matter', unit: 'count', route: 'energy', room: 'Energy', suggest: null },
  { id: 'tide', label: 'Tide level', icon: 'sui-icon sui-icon-md icon-signal-jam', unit: 'percent', route: null, room: 'Menu', suggest: { amberOver: 70 } },
  { id: 'Bad Id', label: 'x' }, { label: 'no id' }]));
w.HudStrip.write({ on: true, items: [{ id: 'alpha' }, { id: 'cpu' }] });
await go(w, '#settings/settings'); await go(w, '#settings/settings/strip');
check('with the game window\'s list present, the screen lists exactly that list', same(w.HudStrip.catalogue.map(r => r.id), ['alpha', 'tide']) && same(w.HudStrip.read().items, [{ id: 'alpha' }]) && ws(w).querySelectorAll('[aria-label^="Add "]').length === 1 && !!ws(w).querySelector('[aria-label="Add TIDE LEVEL"]'));
click(w, 'Add TIDE LEVEL'); await settle(w); box(w, 'AMBER RULE').click(); await settle(w);
check('a rule starts at the value the game window suggests', w.HudStrip.read().items.at(-1).amberOver === 70 && /OPENSMENU/.test(text(w)) && /AMBER 70%/.test(text(w)));
w.localStorage.removeItem('structs.hud.strip.catalogue');
w.HudStrip.write({ on: true, items: [{ id: 'alpha' }] });
await go(w, '#settings/settings/strip');
click(w, 'START OVER'); await settle(w);
check('starting over is a ticket', /START THE STRIP OVER/.test(float(w).textContent) && w.HudStrip.read().items.length === 1);
await sign(w, 'START OVER');
check('starting over clears the strip and turns it off', same(w.HudStrip.read(), { on: false, top: true, names: false, items: [] }));

// ── The menu-bar menu ─────────────────────────────────────────────────────
w = await boot({ ...opts, hash: '#settings/settings' });
await settle(w, 150);
check('settings links the menu-bar builder beside the strip', find(w, 'BUILD THE MENU BAR')?.getAttribute('href') === '#settings/settings/menubar' && !!find(w, 'BUILD THE STRIP'));
w = await boot({ ...opts, hash: '#settings/settings/menubar' });
await settle(w, 80);
const trayRows = () => [...ws(w).querySelectorAll('[data-reading]')].map(n => n.dataset.reading);
const traySaved = () => last(w, 'mcp_config_set');
check('the menu-bar builder reads the catalogue and the settings from the app', calls(w, 'mcp_tray_catalogue').length >= 1 && active(w) === 'SETTINGS' && /MENU BAR/.test(text(w)));
check('a player who changed nothing sees today\'s menu: the day\'s alpha as the title, three readings, rooms and maps on', same(trayRows(), ['power_used', 'replicants', 'cluster']) && /IN THE MENU · 3/.test(text(w))
  && box(w, 'ALPHA TODAY').checked && !box(w, 'ICON ONLY').checked && box(w, 'ROOMS').checked && box(w, 'MAPS').checked);
check('every reading the app can draw may be the title; the two with their own row are not offered as rows', ws(w).querySelectorAll('input[name="menubar-title"]').length === 16
  && ws(w).querySelectorAll('[aria-label^="Add "]').length === 10 && !find(w, 'Add MESSAGES') && !find(w, 'Add NEEDS YOU') && !!box(w, 'MESSAGES') && !!box(w, 'NEEDS YOU'));
check('a row says which screen it opens', /POWER USED\s*ENERGY · POWER/.test(ws(w).querySelector('[data-reading="power_used"]').textContent) && ws(w).querySelector('[data-reading="cluster"]').title === 'In sync or on your own, and with whom');
click(w, 'Add HASH RATE'); await settle(w, 80);
check('a reading is added last, saved at once and read again', same(traySaved(), set(['tray', { items: ['power_used', 'replicants', 'cluster', 'hash_rate'] }])) && same(trayRows(), ['power_used', 'replicants', 'cluster', 'hash_rate']) && calls(w, 'mcp_tray_catalogue').length >= 4 && !find(w, 'Add HASH RATE'));
click(w, 'Move HASH RATE earlier'); await settle(w, 80);
check('moving a reading saves the new order', same(traySaved(), set(['tray', { items: ['power_used', 'replicants', 'hash_rate', 'cluster'] }])) && same(trayRows(), ['power_used', 'replicants', 'hash_rate', 'cluster']));
click(w, 'Move HASH RATE later'); await settle(w, 80); click(w, 'Take REPLICANTS off the menu'); await settle(w, 80);
check('later and removal save too', same(trayRows(), ['power_used', 'cluster', 'hash_rate']) && same(w.__SYS__.tray.items, ['power_used', 'cluster', 'hash_rate']) && !!find(w, 'Add REPLICANTS'));
{ const n = calls(w, 'mcp_config_set').length; click(w, 'Move POWER USED earlier'); await settle(w, 40); check('the first row has nowhere earlier to go', calls(w, 'mcp_config_set').length === n); }
box(w, 'ICON ONLY').click(); await settle(w, 80);
check('the title can be none: the icon alone', same(traySaved(), set(['tray', { title: 'none' }])) && box(w, 'ICON ONLY').checked && w.__SYS__.tray.title === 'none');
box(w, 'NEEDS YOU').click(); await settle(w, 80);
check('…or any one reading', same(traySaved(), set(['tray', { title: 'needs_you' }])) && box(w, 'NEEDS YOU').checked && !box(w, 'ICON ONLY').checked);
box(w, 'ROOMS').click(); await settle(w, 80); box(w, 'MAPS').click(); await settle(w, 80);
check('the rooms submenu and the maps switch off on change', same(w.__SYS__.tray, { title: 'needs_you', items: ['power_used', 'cluster', 'hash_rate'], rooms: false, maps: false }) && !box(w, 'ROOMS').checked && !box(w, 'MAPS').checked);
{
  // A write in flight: nothing else is sent until it answers.
  let release; const real = w.__FIX__.mcp_config_set;
  w.__FIX__.mcp_config_set = a => new Promise(res => { release = () => res(real(a)); });
  const n = calls(w, 'mcp_config_set').length;
  click(w, 'Add BLOCK'); await settle(w, 30);
  click(w, 'Add ORE HELD'); box(w, 'ROOMS').click(); await settle(w, 30);
  check('a save in flight says so and holds every other change', calls(w, 'mcp_config_set').length === n + 1 && /SAVING/.test(text(w)) && ws(w).querySelector('[aria-busy="true"]') !== null);
  release(); await settle(w, 80);
  check('…and the screen is read again when it lands', same(trayRows(), ['power_used', 'cluster', 'hash_rate', 'block']) && !/SAVING/.test(text(w)) && !box(w, 'ROOMS').checked);
  w.__FIX__.mcp_config_set = real;
}
for (const id of ['Add ORE HELD', 'Add PROOFS WAITING', 'Add ALPHA HELD', 'Add HEADROOM']) { click(w, id); await settle(w, 80); }
click(w, 'Add REPLICANTS'); await settle(w, 80);
check('a refusal is shown in the app\'s words and nothing changes', /THE MENU HOLDS 8 READINGS AT MOST/.test(text(w)) && trayRows().length === 8 && w.__SYS__.tray.items.length === 8 && !!find(w, 'Add REPLICANTS'));
w.__FIX__.mcp_config_set = () => { throw new Error('Menu bar settings unavailable'); };
box(w, 'MAPS').click(); await settle(w, 80);
check('a switch that could not be saved goes back', !box(w, 'MAPS').checked && /MENU BAR SETTINGS UNAVAILABLE/.test(text(w)) && w.__SYS__.tray.maps === false);
w = await boot({ ...opts, hash: '#settings/settings/menubar', fix: { mcp_tray_catalogue: () => { throw new Error('Tray is not installed'); } } });
await settle(w, 80);
check('a menu-bar read that fails says why and offers a retry', /TRAY IS NOT INSTALLED/.test(text(w)) && ws(w).querySelectorAll('[data-reading]').length === 0);
w = await boot({ ...opts, hash: '#settings/settings/menubar', fix: { mcp_tray_catalogue: { catalogue: [{ id: 'block', label: 'Block', shows: '', route: 'settings/status', room: 'System', menu: true }, { id: 'Bad Id', label: 'x' }, { id: 'tide', label: 'Tide', route: null, room: 'Menu', menu: true }], settings: { title: 'gone', items: ['gone'], rooms: true, maps: false } } } });
await settle(w, 80);
check('the screen lists exactly what the app says it can draw, and an empty menu says so', ws(w).querySelectorAll('input[name="menubar-title"]').length === 3 && ws(w).querySelectorAll('[aria-label^="Add "]').length === 2 && /NO READINGS IN THE MENU/.test(text(w)) && box(w, 'ICON ONLY').checked && /TIDE/.test(text(w)));
check('the menu-bar builder writes no markup from strings', !/innerHTML|insertAdjacentHTML|outerHTML|document\.write/.test((await import('node:fs')).readFileSync('frontend/console/room-system.js', 'utf8')));

// ── Sound ─────────────────────────────────────────────────────────────────
w = await boot({ ...opts, hash: '#settings/sound' });
await settle(w, 120);
check('sound lists the cues that have a file, with volume and state', ws(w).querySelectorAll('tbody tr').length === 3 && /KLAXON\.WAV/.test(text(w)) && /CLICK\.WAV.*OFF/.test(text(w)) && /LOST\.MP3/.test(text(w)) && /3 OF \d+ SOUNDS/.test(text(w)));
check('the mix is read', /MASTER100/.test(text(w)) && /MUSIC40/.test(text(w)) && /EFFECTS80/.test(text(w)) && !box(w, 'MUTE').checked);
click(w, 'MUSIC up'); await settle(w, 120);
check('a volume saves as a fraction and is read again', same(last(w, 'sound_config_set'), { patch: { music_volume: 0.5 } }) && /MUSIC50/.test(text(w)));
box(w, 'MUTE').click(); await settle(w, 120);
check('mute saves on change', same(last(w, 'sound_config_set'), { patch: { muted: true } }) && box(w, 'MUTE').checked);
click(w, 'ALL SOUNDS'); await settle(w);
check('all sounds shows the whole catalogue in pages', /PAGE 1 OF \d+/.test(text(w)) && ws(w).querySelectorAll('tbody tr').length === 10);
ws(w).querySelectorAll('tbody tr')[0].click(); await settle(w, 120);
check('a cue opens on its own route', /^#settings\/sound\/cue\//.test(w.location.hash) && active(w) === 'SOUND');
await go(w, '#settings/sound/cue/ui.press'); await settle(w, 80);
check('a cue shows its files and state', /CLICK\.WAVREADY/.test(text(w)) && !box(w, 'ON').checked && /VOLUME30/.test(text(w)));
box(w, 'ON').click(); await settle(w, 120);
check('a cue switch saves for that cue', same(last(w, 'sound_mount_set'), { id: 'ui.press', patch: { enabled: true } }) && box(w, 'ON').checked);
click(w, 'CHOOSE A FILE'); await settle(w, 120);
check('choosing a file adds to the cue', same(last(w, 'sound_pick_file'), { id: 'ui.press', replace: null }) && /NEW\.WAVREADY/.test(text(w)));
click(w, 'RESET'); await settle(w);
check('resetting a cue is a ticket', /RESET A SOUND/.test(float(w).textContent) && calls(w, 'sound_mount_delete').length === 0);
await sign(w, 'RESET');
check('reset names the cue', same(last(w, 'sound_mount_delete'), { id: 'ui.press' }));
w = await boot({ ...opts, hash: '#settings/sound', fix: { sound_config_get: { version: 1, master_volume: 1, music_volume: 1, sfx_volume: 1, muted: false, mounts: {} } } });
await settle(w, 100);
check('with no sounds set the list says so', /NO SOUNDS SET YET/.test(text(w)));

// ── Accounts ──────────────────────────────────────────────────────────────
w = await boot({ ...opts, hash: '#settings/accounts' });
await settle(w, 150);
check('accounts shows who is playing, the replicants and the guild connections', /YOU 1-194ORBITAL HYDROPLAYING/.test(text(w)) && /2 REPLICANTS/.test(text(w)) && /GUILD CONNECTIONS · 2/.test(text(w)) && /ORBITAL HYDRO · OHIN USE/.test(text(w)) && /NORTH RING · NR0-7/.test(text(w)));
check('the address is shortened, never the key', /STRUCTS1…LLET/.test(text(w)));
click(w, 'BACK UP NOW'); await settle(w);
check('identity backup is a ticket with a clear verb', /BACK UP IDENTITY/.test(float(w).textContent) && !!find(w, 'SAVE KEY FILE', float(w)) && calls(w, 'desktop_account_export').length === 0);
await sign(w, 'SAVE KEY FILE');
check('the backup names the player', same(last(w, 'desktop_account_export'), { playerId: '1-194' }) && /SAVED TO DOWNLOADS/.test(float(w).textContent));
click(w, 'DONE', float(w)); await settle(w);
click(w, 'OTHER DEVICES'); await settle(w, 80);
check('other devices opens in the game window', same(last(w, 'desktop_account_open'), { section: 'devices' }) && /OPENED IN THE GAME WINDOW/.test(text(w)));
w = await boot({ ...opts, hash: '#settings/accounts', fix: { desktop_account_export: () => { throw new Error('Export account keys from Console'); } } });
await settle(w, 150);
click(w, 'BACK UP NOW'); await settle(w); await sign(w, 'SAVE KEY FILE');
check('a refused backup stays on the ticket in the backend words', /EXPORT ACCOUNT KEYS FROM CONSOLE/.test(float(w).textContent));
w = await boot({ ...opts, hash: '#settings/accounts', fix: { desktop_account_context: { player_id: null, name: null, guild_id: null } } });
await settle(w, 100);
check('with nobody signed in accounts says so', /NO PLAYER SIGNED IN/.test(text(w)) && !find(w, 'BACK UP NOW'));
done();
