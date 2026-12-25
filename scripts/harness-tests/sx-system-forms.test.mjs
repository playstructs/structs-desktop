// System's forms and tickets: prices, windows, switches, the strip over the game, the menu bar, sound, pairing and a device's rights.
// The screens they sit in are sx-system's.
import { boot, text, calls, go, settle, check, done } from './_sx.mjs';

import { readFileSync as rfs3 } from 'node:fs';
const read3 = p => rfs3(new URL('../../' + p, import.meta.url), 'utf8');
const opts = { rooms: ['system'], fixtures: ['system'], extra: ['frontend/sound-catalogue.js'] };
/* The forms are set in the small face, which keeps its case: what is said is compared in capitals. */
const caps = t => t.toUpperCase();
const ws = w => w.document.getElementById('workspace');
const find = (w, label, root) => [...(root || ws(w)).querySelectorAll('a, [role=button], button')].find(n => n.textContent.trim() === label || n.getAttribute('aria-label') === label);
const click = (w, label, root) => { const a = find(w, label, root); if (!a) throw Error('no control ' + label); a.click(); };
const box = (w, label, root) => { const l = [...(root || ws(w)).querySelectorAll('label')].find(n => n.textContent === label); if (!l) throw Error('no switch ' + label); return (root || ws(w)).querySelector('#' + l.htmlFor); };
const float = w => w.document.querySelector('.sx-float');
/* DONE where a ticket kept words of its own to read; a ticket with none has already put itself away. */
const doneIf = (w) => { const f = float(w), a = f && [...f.querySelectorAll('a')].find(x => x.textContent === 'DONE'); if (a) a.click(); };
const sign = async (w, verb) => { [...float(w).querySelectorAll('a')].find(a => a.textContent === verb).click(); await settle(w, 80); };
const active = w => w.document.querySelector('.sui-screen-nav-item.sui-mod-active')?.textContent;
const set = v => ({ domain: v[0], payload: v[1] });
const last = (w, cmd) => calls(w, cmd).at(-1)?.args;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const NOW = () => Date.now();

const doorOf = (w, label) => ws(w).querySelector('[data-door="' + label + '"]');
let w;
// prices
w = await boot({ ...opts, hash: '#settings/prices' });
await settle(w, 120);
const pr = () => [...ws(w).querySelectorAll('tbody tr')].map(r => caps(r.textContent));
check('X-10: priced items are rows; the unpriced are one row that counts them', pr().join('|') === 'ORE1GCHAIN|TANK12.50GSET BY YOU|NO ALPHA PRICE3 ITEMSSHOW', pr().join('|'));
check('X-10: the backend\'s sentence is printed nowhere', !/NO CHAIN PRICE|A BUILD COSTS|ONE REFINE TURNS|REFILLS/.test(caps(text(w))), text(w));
check('X-10: a price is opened at once: there is no empty CHOOSE AN ITEM', !/CHOOSE AN ITEM/.test(text(w)) && /OREPRICE1GFROMCHAINSET BYTHE GAME/.test(caps(text(w))) && !ws(w).querySelector('input'), text(w));
check('T-01: every price is in grams, its unit in small type that keeps its case', [...ws(w).querySelectorAll('.sx-alpha')].length >= 3 && [...ws(w).querySelectorAll('.sx-alpha')].every(a => a.querySelector('small.sui-unit.sx-g') && /^(\u00b5g|mg|g|kg|Mg)$/.test(a.querySelector('.sx-g').textContent)) && !/\u03b1/.test(text(w)));
ws(w).querySelector('tr[data-fold]').click(); await settle(w);
check('X-10: the fold opens to the items with no price', pr().join('|') === 'ORE1GCHAIN|TANK12.50GSET BY YOU|NO ALPHA PRICE3 ITEMSHIDE|STARFIGHTER—SET ONE|ORE EXTRACTOR—SET ONE|CHARGE—' && ws(w).querySelector('tr[data-fold]').getAttribute('aria-expanded') === 'true', pr().join('|'));
ws(w).querySelectorAll('tbody tr')[3].click(); await settle(w);
const price = ws(w).querySelector('input[aria-label="Alpha for Starfighter"]');
check('an item with no price says so as a state', /STARFIGHTERNOWNO PRICE/.test(caps(text(w))));
price.value = '-2'; click(w, 'SAVE'); await settle(w, 80);
check('a negative price never reaches the backend', /ENTER ZERO ALPHA OR MORE/.test(text(w)) && calls(w, 'mcp_board_prices_set').length === 0);
price.value = '125.5'; click(w, 'SAVE'); await settle(w, 150);
check('a price saves for its item and is read again', same(last(w, 'mcp_board_prices_set'), { item: 'struct:3', alpha: 125.5 }) && /STARFIGHTER125\.50GSET BY YOU/.test(caps(text(w))) && /NO ALPHA PRICE2 ITEMS/.test(caps(text(w))), text(w));
[...ws(w).querySelectorAll('tbody tr')].find(r => /^TANK/.test(r.textContent)).click(); await settle(w); click(w, 'CLEAR'); await settle(w, 150);
check('clear sends no price, not zero', same(last(w, 'mcp_board_prices_set'), { item: 'struct:4', alpha: null }));

// windows
w = await boot({ ...opts, hash: '#settings/layouts' });
await settle(w, 120);
check('windows lists saved layouts, the startup one and what is open', /WAR2 windows: Armada, MessagesOpens at launch/.test(text(w)) && /QUIET1 window: EnergyOPEN AT LAUNCH/.test(text(w)) && /OPEN NOW2Window 1System, layoutsThis one/.test(text(w)) && !/CONSOLE-\d|SETTINGS\//.test(text(w)), text(w));
ws(w).querySelector('[data-at="start Quiet"]').click(); await settle(w, 120);
check('startup layout saves against the revision read', same(last(w, 'console_layout_startup'), { name: 'Quiet', expectedRevision: 7 }) && /QUIET1 window: EnergyOpens at launch/.test(text(w)));
ws(w).querySelector('input[aria-label="Layout name"]').value = 'Night'; click(w, 'SAVE THESE WINDOWS'); await settle(w, 120);
check('saving keeps the windows that are open now', last(w, 'console_layout_save').layout.name === 'Night' && last(w, 'console_layout_save').layout.windows.length === 2 && last(w, 'console_layout_save').expectedRevision === 8 && last(w, 'console_layout_save').remove === false);
click(w, 'REMOVE'); await settle(w);
check('removing a layout is a ticket', /REMOVE A LAYOUT/.test(float(w).textContent) && calls(w, 'console_layout_save').length === 1);
await sign(w, 'REMOVE');
check('remove names the layout', last(w, 'console_layout_save').remove === true && !!last(w, 'console_layout_save').layout.name);

// automation: the switches no Order owns
w = await boot({ ...opts, hash: '#settings/automation' });
await settle(w, 150);
const sws = () => [...ws(w).querySelectorAll('[data-switch]')];
const swBox = n => sws().find(r => r.dataset.switch === n).querySelector('input[type="checkbox"]');
check('W-19: the switches an Order owns are not here: they are that Order\'s', sws().map(r => r.dataset.switch).join() === 'agent_ui,auto_counterattack,power_alert,auto_refine,auto_retreat_if_cmd_below', sws().map(r => r.dataset.switch).join());
/* #99: one checkbox per switch (as WEB BOARD), its setting in hint at the right; no ON/OFF badge, no SWITCH OFF/ON link. */
check('#99 each switch is one checkbox in plain words with its setting; no badge, no red link', sws().every(r => r.querySelectorAll('input[type="checkbox"]').length === 1) && swBox('agent_ui').checked && !swBox('auto_counterattack').checked && swBox('power_alert').checked
  && /POWER ALERTAt 80%/.test(text(w)) && /RETREAT A HURT COMMAND SHIPUnder 4 HP/.test(text(w)) && /SWITCHES3 of 5 on/.test(text(w)) && !/SWITCH OFF|SWITCH ON/.test(text(w)) && !ws(w).querySelector('[data-switch] .sui-badge, [data-switch] .sui-text-destructive') && !/AUTO_|WATCHDOG|REBUILD LOSSES.*SWITCH/.test(text(w)), text(w));
check('W-19: the Orders that own the other two are linked, with their state', /REBUILD LOSSESOnDAMAGE CONTROLOnPROTECT MY OWNOnALL ORDERS/.test(text(w)) && ['order rebuild_losses', 'order damage_control', 'own', 'orders'].every(a => ws(w).querySelector('[data-at="' + a + '"]')), text(w));
swBox('auto_counterattack').click(); await settle(w, 150);
check('#99 a press saves that switch by name (a reversible toggle: no ticket)', !float(w) && same(last(w, 'mcp_config_set'), set(['policy', { name: 'auto_counterattack', enabled: true }])), JSON.stringify(last(w, 'mcp_config_set')));
check('W-19: …and the switches are read again', swBox('auto_counterattack').checked && /SWITCHES4 of 5 on/.test(text(w)), text(w));
w.__FIX__.mcp_config_set = () => { throw new Error('Policy store is locked'); };
swBox('power_alert').click(); await settle(w, 150);
check('W-19: a refused switch says so in the backend words and goes back', /POLICY STORE IS LOCKED/.test(caps(text(w))) && swBox('power_alert').checked, text(w));

// ── The strip over the game ───────────────────────────────────────────────
w = await boot({ ...opts, hash: '#settings/settings/strip' });
await settle(w, 80);
check('the strip is off and empty by default, with a starter set offered', same(w.HudStrip.read(), { on: false, top: true, names: false, items: [] }) && /NOTHING ON THE STRIP YET/.test(caps(text(w))) && !!find(w, 'USE THE STARTER SET') && w.localStorage.getItem('structs.hud.strip') === null);
const ids = w.HudStrip.catalogue.map(r => r.id);
check('every reading in the catalogue can be added', ids.length === 18 && ws(w).querySelectorAll('[aria-label^="Add "]').length === 18);
check('the built-in list has the ids the game window draws', ['orders_blocked', 'needs_you', 'ore', 'cpu', 'hash_rate'].every(id => ids.includes(id)) && !['gpu', 'blocked', 'needs', 'ore_held'].some(id => ids.includes(id)));
click(w, 'USE THE STARTER SET'); await settle(w);
let strip = JSON.parse(w.localStorage.getItem('structs.hud.strip'));
check('the starter set fills the strip without turning it on', strip.on === false && strip.items.length === 7 && strip.items[1].id === 'power_used' && strip.items[1].amberOver === 90 && /ON THE STRIP · 7/.test(caps(text(w))) && /AMBER 90% · RED 98%/.test(caps(text(w))));
box(w, 'SHOW IT').click(); await settle(w); box(w, 'AT THE BOTTOM').click(); await settle(w); box(w, 'SHOW NAMES').click(); await settle(w);
strip = w.HudStrip.read();
check('show it, names and position save on change', strip.on === true && strip.top === false && strip.names === true);
click(w, 'Add HASH RATE'); await settle(w);
box(w, 'AMBER RULE').click(); await settle(w);
strip = w.HudStrip.read();
check('a reading is added last and takes an amber rule', strip.items.at(-1).id === 'hash_rate' && strip.items.at(-1).amberOver === 10 && /HASH RATE/.test(caps(text(w))) && /OPENSCLUSTER/.test(caps(text(w))));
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
check('a rule starts at the value the game window suggests', w.HudStrip.read().items.at(-1).amberOver === 70 && /OPENSMENU/.test(caps(text(w))) && /AMBER 70%/.test(caps(text(w))));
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
check('settings links the menu-bar builder beside the strip', /MENU BAR/.test(ws(w).querySelector('[data-at="set menubar"]')?.textContent || '') && /OVER THE GAME/.test(ws(w).querySelector('[data-at="set game"]')?.textContent || ''));
w = await boot({ ...opts, hash: '#settings/settings/menubar' });
await settle(w, 80);
const trayRows = () => [...ws(w).querySelectorAll('[data-reading]')].map(n => n.dataset.reading);
const traySaved = () => last(w, 'mcp_config_set');
check('the menu-bar builder reads the catalogue and the settings from the app', calls(w, 'mcp_tray_catalogue').length >= 1 && active(w) === 'SETTINGS' && /MENU BAR/.test(caps(text(w))));
check('a player who changed nothing sees today\'s menu: the day\'s alpha as the title, three readings, rooms and maps on', same(trayRows(), ['power_used', 'replicants', 'cluster']) && /IN THE MENU · 3/.test(caps(text(w)))
  && box(w, 'ALPHA TODAY').checked && !box(w, 'ICON ONLY').checked && box(w, 'CONSOLE SCREENS').checked && box(w, 'MAPS').checked);
check('every reading the app can draw may be the title; the two with their own row are not offered as rows', ws(w).querySelectorAll('input[name="menubar-title"]').length === 16
  && ws(w).querySelectorAll('[aria-label^="Add "]').length === 10 && !find(w, 'Add MESSAGES') && !find(w, 'Add NEEDS YOU') && !!box(w, 'MESSAGES') && !!box(w, 'NEEDS YOU'));
check('a row says which screen it opens', /POWER USED\s*Energy, power/.test(ws(w).querySelector('[data-reading="power_used"]').textContent) && ws(w).querySelector('[data-reading="cluster"]').title === 'In sync or on your own, and with whom');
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
box(w, 'CONSOLE SCREENS').click(); await settle(w, 80); box(w, 'MAPS').click(); await settle(w, 80);
check('the rooms submenu and the maps switch off on change', same(w.__SYS__.tray, { title: 'needs_you', items: ['power_used', 'cluster', 'hash_rate'], rooms: false, maps: false }) && !box(w, 'CONSOLE SCREENS').checked && !box(w, 'MAPS').checked);
{
  // A write in flight: nothing else is sent until it answers.
  let release; const real = w.__FIX__.mcp_config_set;
  w.__FIX__.mcp_config_set = a => new Promise(res => { release = () => res(real(a)); });
  const n = calls(w, 'mcp_config_set').length;
  click(w, 'Add BLOCK'); await settle(w, 30);
  click(w, 'Add ORE HELD'); box(w, 'CONSOLE SCREENS').click(); await settle(w, 30);
  check('a save in flight says so and holds every other change', calls(w, 'mcp_config_set').length === n + 1 && /SAVING/.test(caps(text(w))) && ws(w).querySelector('[aria-busy="true"]') !== null);
  release(); await settle(w, 80);
  check('…and the screen is read again when it lands', same(trayRows(), ['power_used', 'cluster', 'hash_rate', 'block']) && !/SAVING/.test(caps(text(w))) && !box(w, 'CONSOLE SCREENS').checked);
  w.__FIX__.mcp_config_set = real;
}
for (const id of ['Add ORE HELD', 'Add PROOFS WAITING', 'Add ALPHA HELD', 'Add HEADROOM']) { click(w, id); await settle(w, 80); }
click(w, 'Add REPLICANTS'); await settle(w, 80);
check('a refusal is shown in the app\'s words and nothing changes', /THE MENU HOLDS 8 READINGS AT MOST/.test(caps(text(w))) && trayRows().length === 8 && w.__SYS__.tray.items.length === 8 && !!find(w, 'Add REPLICANTS'));
w.__FIX__.mcp_config_set = () => { throw new Error('Menu bar settings unavailable'); };
box(w, 'MAPS').click(); await settle(w, 80);
check('a switch that could not be saved goes back', !box(w, 'MAPS').checked && /MENU BAR SETTINGS UNAVAILABLE/.test(caps(text(w))) && w.__SYS__.tray.maps === false);
w = await boot({ ...opts, hash: '#settings/settings/menubar', fix: { mcp_tray_catalogue: () => { throw new Error('Tray is not installed'); } } });
await settle(w, 80);
check('a menu-bar read that fails says why and offers a retry', /TRAY IS NOT INSTALLED/.test(caps(text(w))) && ws(w).querySelectorAll('[data-reading]').length === 0);
w = await boot({ ...opts, hash: '#settings/settings/menubar', fix: { mcp_tray_catalogue: { catalogue: [{ id: 'block', label: 'Block', shows: '', route: 'settings/status', room: 'System', menu: true }, { id: 'Bad Id', label: 'x' }, { id: 'tide', label: 'Tide', route: null, room: 'Menu', menu: true }], settings: { title: 'gone', items: ['gone'], rooms: true, maps: false } } } });
await settle(w, 80);
check('the screen lists exactly what the app says it can draw, and an empty menu says so', ws(w).querySelectorAll('input[name="menubar-title"]').length === 3 && ws(w).querySelectorAll('[aria-label^="Add "]').length === 2 && /NO READINGS IN THE MENU/.test(caps(text(w))) && box(w, 'ICON ONLY').checked && /TIDE/.test(caps(text(w))));
check('the menu-bar builder writes no markup from strings', !/innerHTML|insertAdjacentHTML|outerHTML|document\.write/.test((await import('node:fs')).readFileSync('frontend/console/rooms/system-acts.js', 'utf8')));

// ── Sound ─────────────────────────────────────────────────────────────────
w = await boot({ ...opts, hash: '#settings/sound' });
await settle(w, 120);
const cues = id => ws(w).querySelector('[data-at="cues ' + id + '"]'), chipOn = () => ['all', 'set'].map(cues).find(c => c.getAttribute('aria-pressed') === 'true').textContent;
check('L-08: sound opens on every sound, with the filter on screen saying how many each keeps', /^ALL \d+$/.test(chipOn()) && Number(chipOn().slice(4)) > 100 && !!find(w, 'SET BY YOU 3') && ws(w).querySelectorAll('tbody tr').length === 10 && new RegExp('1 TO 10 OF ' + chipOn().slice(4)).test(caps(text(w))) && /PAGE 1 OF \d+/.test(caps(text(w))), text(w).slice(0, 200));
click(w, 'SET BY YOU 3'); await settle(w);
check('sound lists the cues that have a file, with volume and state', chipOn() === 'SET BY YOU 3' && ws(w).querySelectorAll('tbody tr').length === 3 && /KLAXON\.WAV/.test(caps(text(w))) && /CLICK\.WAV.*OFF/.test(caps(text(w))) && /LOST\.MP3/.test(caps(text(w))) && /1 TO 3 OF 3/.test(caps(text(w))));
check('the mix is read', /MASTER100/.test(caps(text(w))) && /MUSIC40/.test(caps(text(w))) && /EFFECTS80/.test(caps(text(w))) && !box(w, 'MUTE').checked);
click(w, 'MUSIC up'); await settle(w, 120);
check('a volume saves as a fraction and is read again', same(last(w, 'sound_config_set'), { patch: { music_volume: 0.5 } }) && /MUSIC50/.test(caps(text(w))));
box(w, 'MUTE').click(); await settle(w, 120);
check('mute saves on change', same(last(w, 'sound_config_set'), { patch: { muted: true } }) && box(w, 'MUTE').checked);
cues('all').click(); await settle(w);
check('all sounds shows the whole catalogue in pages', /PAGE 1 OF \d+/.test(caps(text(w))) && ws(w).querySelectorAll('tbody tr').length === 10);
{
  const long = await boot({ ...opts, hash: '#settings/sound', fix: { sound_config_get: { version: 1, master_volume: 1, music_volume: 0.7, sfx_volume: 1, muted: false, trace: false, mounts: { 'music.ambient': { files: [] }, 'ui.stage.arm.attack_primary_weapon': { files: [{ mtime_ms: 1, name: 'structs - planet vulnerable - 20260623.mp3', ok: true, size: 66256 }] } } } } });
  await settle(long, 120);
  click(long, 'SET BY YOU 2'); await settle(long);
  const name = [...ws(long).querySelectorAll('tbody td *')].find(x => /PLANET VULNERABLE/i.test(x.textContent));
  check('L-08: a file name is read whole: it wraps, it is not cut to its first word', caps(name.textContent) === 'STRUCTS - PLANET VULNERABLE - 20260623.MP3' && name.style.whiteSpace === 'normal' && !name.classList.contains('el') && !name.style.maxWidth);
}
ws(w).querySelectorAll('tbody tr')[0].click(); await settle(w, 120);
check('a cue opens on its own route', /^#settings\/settings\/sound\/cue\//.test(w.location.hash) && active(w) === 'SETTINGS', w.location.hash);
await go(w, '#settings/sound/cue/ui.press'); await settle(w, 80);
check('a cue shows its files and state', /CLICK\.WAVREADY/.test(caps(text(w))) && !box(w, 'ON').checked && /VOLUME30/.test(caps(text(w))));
box(w, 'ON').click(); await settle(w, 120);
check('a cue switch saves for that cue', same(last(w, 'sound_mount_set'), { id: 'ui.press', patch: { enabled: true } }) && box(w, 'ON').checked);
click(w, 'CHOOSE A FILE'); await settle(w, 120);
check('choosing a file adds to the cue', same(last(w, 'sound_pick_file'), { id: 'ui.press', replace: null }) && /NEW\.WAVREADY/.test(caps(text(w))));
click(w, 'RESET'); await settle(w);
check('resetting a cue is a ticket', /RESET A SOUND/.test(float(w).textContent) && calls(w, 'sound_mount_delete').length === 0);
await sign(w, 'RESET');
check('reset names the cue', same(last(w, 'sound_mount_delete'), { id: 'ui.press' }));
w = await boot({ ...opts, hash: '#settings/sound', fix: { sound_config_get: { version: 1, master_volume: 1, music_volume: 1, sfx_volume: 1, muted: false, mounts: {} } } });
await settle(w, 100);
click(w, 'SET BY YOU 0'); await settle(w);
check('with no sounds set the list says so', /NO SOUND HAS A FILE YET/.test(caps(text(w))));

done();
