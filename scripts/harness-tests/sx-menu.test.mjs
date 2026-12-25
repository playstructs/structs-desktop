// The menu in the Console (⌘K): the one list from console/menu.js in a float, a
// pick going through the shell. What the list holds is in commandk.test.mjs;
// the same list alone over the game is in palette.test.mjs.
import { boot, go, settle, check, done, calls } from './_sx.mjs';
import { SAMPLE, read } from './_menu.mjs';

const ROOMS = ['command', 'armada', 'war', 'energy', 'assets', 'guild', 'work', 'intel', 'metrics', 'sim', 'system', 'messages'];
const w = await boot({ hash: '#armada', rooms: ROOMS, fixtures: ['shared'], fix: SAMPLE, extra: ['frontend/console/dossier.js', 'frontend/console/needs.js'] });
const d = w.document, M = w.ConsoleMenu;
const open = async () => { w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true, cancelable: true })); await settle(w, 60); };
const field = () => d.querySelector('.sx-float input');
const rows = () => [...d.querySelectorAll('.sx-float .sx-menu-row')];
const names = () => rows().map(r => r.querySelector('.sx-name').textContent);
const type = async q => { field().value = q; field().dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w, 220); };
const key = async init => { field().dispatchEvent(new w.KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true }, init))); await settle(w, 60); };

// The static table the window over the game uses is what the rooms register.
{
  const live = w.Shell.state && [...d.querySelectorAll('.sx-rail-item')].map(a => a.dataset.room);
  const TABLE = M.ROOMS;
  check('the menu\'s area table is the rail, in order, with the two the rail leaves out: the Simulator (War) and You (your portrait)', JSON.stringify(TABLE.map(r => r.id).filter(x => !['sim', 'you'].includes(x))) === JSON.stringify(live) && ['sim', 'you'].every(k => TABLE.some(r => r.id === k)), JSON.stringify(live));
  check('every rail link has a name', [...d.querySelectorAll('.sx-rail-item')].every(a => /^[A-Z][a-z]+(, .+)?$/.test(a.getAttribute('aria-label'))));
  await open();
  const fromShell = rows().filter(r => /^Open (Command|Armada|War|Energy|You|Guild|Work|Intel|Metrics|Sim|System)$/.test(r.querySelector('.sx-name').textContent)).map(r => [r.dataset.route, r.children[2].textContent]);
  const words = r => r.subs.map(x => (x[1] === 'GPU' ? 'GPU' : x[1][0] + x[1].slice(1).toLowerCase())).join(', '); /* the Cluster is opened from GPU, not from a tab */
  const tabs = r => (r.id === 'cluster' ? Object.assign({}, r, { subs: r.subs.filter(x => x[0] !== 'cluster') }) : r);
  check('…with the screens each area registers', JSON.stringify(fromShell) === JSON.stringify(TABLE.map(r => [r.id, words(tabs(r))])), JSON.stringify(fromShell));
  check('Decks is not a room the menu offers', !M.ROOMS.some(r => r.id === 'decks') && !rows().some(r => /^decks(\/|$)/.test(r.dataset.route || '')));
  for (const room of TABLE) {
    await type(room.subs[0][1].toLowerCase());
    check(room.label + ': its first tab is found under the name the room gives it', rows().some(r => r.dataset.route === room.id + '/' + room.subs[0][0]), names().join(' | '));
  }
  await key({ key: 'Escape' });
  d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await settle(w);
}

await open();
check('⌘K opens the menu in a float over the room', !!d.querySelector('.sx-float') && !!d.querySelector('.sx-scrim') && d.activeElement === field());
check('the first row is what needs you, by name: it opens the panel', names()[0] === '2 things need you' && rows()[0].children[2].textContent === 'Raid on Oymop Major' && !names().includes('Now'), rows()[0].textContent);
check('the menu is a named dialog', d.querySelector('.sx-float').getAttribute('role') === 'dialog' && d.querySelector('.sx-float').getAttribute('aria-label') === 'Menu');
check('the rest is the same list as over the game', ['Open Armada', 'Open Messages', 'Message a player', 'Open Oymop Major', 'Watch Oymop Major', 'Open the Simulator'].every(n => names().includes(n)), names().join(' | '));
await open();
check('⌘K while it is open does not stack a second one', d.querySelectorAll('.sx-float').length === 1);
await key({ key: 'Enter' });
check('Enter on it closes the menu and opens what needs you', d.querySelectorAll('.sx-float').length === 1 && /NEEDS YOU/.test(d.querySelector('.sx-float').textContent) && !d.querySelector('.sx-float input'));
d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await settle(w);

await open(); await type('stations'); await key({ key: 'Enter' });
check('a tab picked goes there in this window', w.location.hash === '#energy/stations' && !d.querySelector('.sx-float') && calls(w, 'open_console_window').length === 0);

await open(); await type('2-8812');
check('an id is the object first, with its verbs', names().slice(0, 4).join(' | ') === 'Planet 2-8812 | Watch on the map | Messages | Raid history', names().slice(0, 4).join(' | '));
await key({ key: 'Enter' });
check('Enter opens the object\'s page in place', /\/@2-8812$/.test(w.location.hash) && !!d.querySelector('#workspace .sx-dossier') && !d.querySelector('.sx-float'));
await open(); await type('2-8812'); await key({ key: '1', code: 'Digit1', altKey: true });
check('⌥1 watches it on the map: the map window opens and the Console stays on the screen it was on', calls(w, 'mcp_raid_view_open').some(c => c.args.planetId === '2-8812') && /\/@2-8812$/.test(w.location.hash) && !d.querySelector('#workspace iframe'), w.location.hash);
await go(w, '#armada');
await open(); await type('1-3021'); await key({ key: '1', code: 'Digit1', altKey: true });
check('messaging a player opens the Messages window at their conversation, not a route change', w.location.hash === '#armada' && !d.getElementById('sx-dock') && calls(w, 'matrix_open').some(c => c.args.route === 'comms/dm/1-3021'), w.location.hash + ' ' + JSON.stringify(calls(w, 'matrix_open').map(c => c.args)));

await open(); await type('ash');
check('a name finds people', names().some(n => n === 'Asher 1-3021'));
rows().find(r => r.querySelector('.sx-name').textContent === 'Asher 1-3021').click(); await settle(w, 60);
check('…and a click opens their page in place', /\/@1-3021$/.test(w.location.hash) && !d.querySelector('.sx-float input'));

// Pins.
w.Shell.pin('Raid targets', '', '#armada/orders/targets');
await open();
check('Shell.pin puts a row under PINNED, after Stand down', names().includes('Raid targets') && rows().find(r => r.textContent.startsWith('Raid targets')).dataset.route === 'armada/orders/targets' && names().indexOf('Stand down') < names().indexOf('Raid targets'));
await key({ key: '1', code: 'Digit1', altKey: true });
check('⌥1 is Stand down', w.location.hash === '#armada/orders/standdown');
await open(); await key({ key: '2', code: 'Digit2', altKey: true });
check('…and ⌥2 the player\'s pin', w.location.hash === '#war/targets', w.location.hash);
M.unpin('armada/orders/targets');

// Escape, the scrim.
await open(); await key({ key: 'Escape' }); d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await settle(w);
check('Escape closes it', !d.querySelector('.sx-float'));
await open(); d.querySelector('.sx-scrim').click(); await settle(w);
check('a click outside closes it', !d.querySelector('.sx-float'));
await open(); await go(w, '#energy');
check('leaving the room closes it', !d.querySelector('.sx-float'));

// A slow read that lands after the menu closed draws nothing.
{
  let release; w.__FIX__.mcp_raids = () => new Promise(r => { release = r; });
  M.forget();
  await open(); d.querySelector('.sx-scrim').click(); await settle(w);
  release(SAMPLE.mcp_raids); await settle(w);
  check('a read that lands after the menu closed draws nothing', !d.querySelector('.sx-float') && !d.querySelector('.sx-menu-row'));
  w.__FIX__.mcp_raids = SAMPLE.mcp_raids;
}

// ── Review round 2 (2026-12-12) ──
// M7: a row is pinned and unpinned from the menu itself
await go(w, '#armada');
await open(); await type('stations');
{
  const row = () => rows().find(r => r.querySelector('.sx-name').textContent === 'Open Energy ▸ Stations');
  check('M7: a row that is a place carries PIN', !!row() && row().querySelector('.sx-pin').textContent === 'PIN' && row().querySelector('.sx-pin').getAttribute('aria-label') === 'Pin Open Energy ▸ Stations');
  await key({ key: 'p', code: 'KeyP', altKey: true });
  check('M7: ⌥P pins the selected row; the menu stays open', M.pins().some(p => p.route === 'energy/stations') && !!d.querySelector('.sx-float input') && row().querySelector('.sx-pin').textContent === 'UNPIN');
  await type('');
  check('M7: …and it stands under PINNED, with its ⌥ number, where it can be let go', names().includes('Open Energy ▸ Stations') && rows().find(r => r.querySelector('.sx-name').textContent === 'Open Energy ▸ Stations').querySelector('.sx-key').textContent === '⌥2' && rows().find(r => r.querySelector('.sx-name').textContent === 'Open Energy ▸ Stations').querySelector('.sx-pin').textContent === 'UNPIN');
  rows().find(r => r.querySelector('.sx-name').textContent === 'Open Energy ▸ Stations').querySelector('.sx-pin').click(); await settle(w, 30);
  check('M7: UNPIN on the row lets it go; Stand down is always there and has no pin control', !M.pins().some(p => p.route === 'energy/stations') && !names().includes('Open Energy ▸ Stations') && !rows().find(r => r.querySelector('.sx-name').textContent === 'Stand down').querySelector('.sx-pin'));
  check('M7: the foot of the menu names the keys', /↵ OPEN/.test(d.querySelector('.sx-menu-keys').textContent) && /⌥P (PIN|UNPIN)/.test(d.querySelector('.sx-menu-keys').textContent) && /ESC CLOSE/.test(d.querySelector('.sx-menu-keys').textContent));
}
// M8: the acts a player types
{
  const find = async q => { await type(q); return rows().map(r => [r.querySelector('.sx-name').textContent, r.dataset.route || '']); };
  const has = (list, name, route) => list.some(([n, r]) => n === name && r === route);
  const recall = await find('recall'), explore = await find('explore'), move = await find('move'), infuse = await find('infuse'), mint = await find('mint'), buy = await find('buy tok');
  check('M8: recall and explore are found and lead to Field, where each replicant opens', has(recall, 'Recall a fleet', 'armada/field') && has(explore, 'Explore', 'armada/field'), JSON.stringify([recall, explore]));
  check('M8: move opens the map of your planet, where the fleet is moved', has(move, 'Move the fleet', 'map/2-223'), JSON.stringify(move));
  const there = await find('move 2-8840'), fleet = await find('move fleet 2-8840'), typed = await find('2-8840'), home = await find('move 2-223');
  check('M8: "move" with a planet is that planet\'s dossier with the move ticket open', there[0][0] === 'Move fleet here · Korrin II · 2-8840' && there[0][1] === 'lab/dossier/2-8840/move' && fleet[0][1] === 'lab/dossier/2-8840/move', JSON.stringify([there[0], fleet[0]]));
  check('M8: …a planet id typed carries the same verb; your own planet has none', has(typed, 'Move fleet here', 'lab/dossier/2-8840/move') && !home.some(([, r]) => /\/move$/.test(r)), JSON.stringify([typed, home]));
  check('M8: infuse opens the infuse form', has(infuse, 'Infuse', 'energy/capacity/infuse'), JSON.stringify(infuse));
  check('M8: mint and buy tokens open the guild token\'s Buy', has(mint, 'Buy guild tokens', 'guild/bank/buy') && has(buy, 'Buy guild tokens', 'guild/bank/buy'), JSON.stringify([mint, buy]));
}
// L6: wide enough for its placeholder and descriptions
check('L6: the menu in the Console is 600 layout px wide (the window allowing)', parseFloat(d.querySelector('.sx-float').style.width) === 600 && /y: 4, w: 600/.test(read('frontend/console/shell.js')), d.querySelector('.sx-float').style.width);
// T3: a found player's guild is its name
{
  w.__FIX__.get_guild_configs = [{ guild_id: '0-8', name: 'Rekt Gang', guild_tag: 'REKT' }];
  w.__FIX__.mcp_player_search = () => ({ results: [{ player_id: '1-303', username: 'Trendy', guild_id: '0-8' }, { player_id: '1-304', username: 'Trellis', guild_id: '0-77' }] });
  d.querySelector('.sx-scrim').click(); await settle(w);
  await open(); await type('tre'); await settle(w, 400);
  const descOf = n => { const r = rows().find(x => x.querySelector('.sx-name').textContent === n); return r ? r.children[2].textContent : null; };
  check('T3: a found player\'s guild is named, never a bare id when a name is known', descOf('Trendy 1-303') === 'Player · Rekt Gang' && descOf('Trellis 1-304') === 'Player · 0-77', descOf('Trendy 1-303') + ' | ' + descOf('Trellis 1-304'));
  d.querySelector('.sx-scrim').click(); await settle(w);
}

// The dossier from the menu: the words a player types for its views, a player's own verbs, the standing in words.
{
  w.__FIX__.mcp_player_search = a => ({ results: /kes/i.test(a.query) ? [{ player_id: '1-88', username: 'Kestrel', guild_id: '0-9', guild_name: 'Tidewright', planet_id: '2-8840', planet_name: 'Korrin II' }] : [] });
  const find = async q => { await type(q); await settle(w, 300); return rows().map(r => [r.querySelector('.sx-name').textContent, r.dataset.route || '']); };
  const has = (list, name, route) => list.some(([n, r]) => n === name && r === route);
  await go(w, '#armada'); await open();
  check('Intel has no DOSSIER tab, here and over the game; "dossier" finds your own page', !M.ROOMS.find(r => r.id === 'lab').subs.some(x => x[0] === 'dossier') && has(await find('dossier'), 'Your page', 'lab/dossier') && !(await find('record')).some(r => r[0] === 'Open Intel ▸ Record'));
  const awards = await find('awards'), medals = await find('medals'), ribbons = await find('ribbons'), tally = await find('tally'), kills = await find('kills'), hulls = await find('hulls'), versus = await find('versus'), compare = await find('compare'), record = await find('record');
  check('record, awards, medals, ribbons alone open my own awards', [awards, medals, ribbons, record].every(l => has(l, 'Awards', 'lab/record')), JSON.stringify([awards, record]));
  check('tally, hulls, kills alone open my hull tally; versus and compare the versus view', [tally, hulls, kills].every(l => has(l, 'Hull tally', 'lab/record/hulls')) && [versus, compare].every(l => has(l, 'Versus', 'lab/record/versus')), JSON.stringify([tally, versus]));
  const named = await find('awards kestrel');
  check('"awards <name>" is that player\'s dossier at AWARDS, first in the list', named[0][0] === 'Awards · Kestrel 1-88' && named[0][1] === 'lab/dossier/1-88/awards' && calls(w, 'mcp_player_search').at(-1).args.query === 'kestrel', JSON.stringify(named.slice(0, 3)));
  const byId = await find('tally 1-61');
  check('"tally 1-61" is that player\'s hulls, with nothing looked up', byId[0][0] === 'Hulls · 1-61' && byId[0][1] === 'lab/dossier/1-61/hulls' && calls(w, 'mcp_player_search').at(-1).args.query === 'kestrel', JSON.stringify(byId.slice(0, 2)));
  const vs = await find('versus 1-61');
  check('"versus 1-61" is the two of us', vs[0][0] === 'Versus · 1-61' && vs[0][1] === 'lab/dossier/1-61/versus', JSON.stringify(vs.slice(0, 2)));
  await key({ key: 'Enter' });
  check('…and Enter opens it in this window, in place', /\/@1-61\/versus$/.test(w.location.hash) && calls(w, 'open_console_window').length === 0, w.location.hash);
  await go(w, '#armada'); await open();
  const obj = await find('1-3021');
  check('a player object row: Enter is the dossier; then Message, Send, Awards, Hulls, Versus by ⌥ number', obj.slice(0, 6).map(r => r.join(' ')).join(' | ') === 'Asher 1-3021 lab/dossier/1-3021 | Message comms/dm/1-3021 | Send you/send/to/1-3021 | Awards lab/dossier/1-3021/awards | Hulls lab/dossier/1-3021/hulls | Versus lab/dossier/1-3021/versus'
    && rows().slice(0, 6).map(r => (r.querySelector('.sx-key') || {}).textContent).join() === 'Open,⌥1,⌥2,⌥3,⌥4,⌥5', JSON.stringify(obj.slice(0, 6)));
  const before = calls(w, 'terminal_achievements').length;
  await find('1-777');
  check('a player whose record was not read keeps its own description', rows()[0].children[2].textContent === 'Player' && !rows()[0].dataset.standing && rows()[3].children[2].textContent === '', rows()[0].children[2].textContent);
  w.ConsoleAwards.remember('1-3021', { player_id: '1-3021', counters: { raids_won: 300, kills: 60, alpha_refined: 200000000000, ore_forfeited: 5000 } });
  await find('1-302'); await find('1-3021');
  check('the highlighted player row says the title and standing in words once the record is cached', rows()[0].children[2].textContent === 'INDUSTRIALIST VI · RAIDING IV · DESTRUCTION III' && rows()[0].dataset.standing === '1' && /INDUSTRIALIST VI · RAIDING IV · DESTRUCTION III/.test(rows()[0].getAttribute('aria-label')), rows()[0].children[2].textContent);
  check('…its Awards verb says n of 33 (losses not counted) and Hulls its kills', rows()[3].children[2].textContent === '3 of 33' && rows()[4].children[2].textContent === '60 kills', rows()[3].children[2].textContent + ' | ' + rows()[4].children[2].textContent);
  await key({ key: 'ArrowDown' });
  check('…only while it is the highlighted row, and the menu never reads a record', rows()[0].children[2].textContent === 'Player · TW' && calls(w, 'terminal_achievements').length === before, rows()[0].children[2].textContent);
  /* A found person: the same verbs, then their planet by NAME; the raid only when the planet is open and they are no ally. */
  const open8840 = sec => a => ({ generation: 1, catalog: [], snapshot: { planet_id: a.planetId, planet_observed: true, owner: '1-88', planet_name: 'Korrin II', owner_defenses_secure: sec, raid_status: '', stored_ore: 124, planetary_shield: 80, structs: [], fleets: [], slots: {} } });
  w.__FIX__.mcp_raid_state = open8840(false);
  let people = await find('kes');
  const from = people.findIndex(r => r[0] === 'Kestrel 1-88');
  check('a found player: Message, Send, Awards, Hulls, Versus, Raid <planet>, Watch <planet> on the map', people.slice(from, from + 9).map(r => r.join(' ')).join(' | ') === 'Kestrel 1-88 lab/dossier/1-88 | Message comms/dm/1-88 | Send you/send/to/1-88 | Awards lab/dossier/1-88/awards | Hulls lab/dossier/1-88/hulls | Versus lab/dossier/1-88/versus | Raid Korrin II lab/dossier/2-8840/move | Open Korrin II lab/dossier/2-8840 | Watch Korrin II on the map map/2-8840', JSON.stringify(people.slice(from, from + 9)));
  const raidRow = rows().find(r => r.querySelector('.sx-name').textContent === 'Raid Korrin II');
  check('…the raid says the planet is open and what it holds, and opens the raid ticket on the planet\'s page', raidRow.children[2].textContent === 'Open · 124 ore' && raidRow.querySelector('.sx-key').textContent === '⌥6' && raidRow.classList.contains('sx-in') && calls(w, 'mcp_raid_state').at(-1).args.planetId === '2-8840');
  await key({ key: '4', code: 'Digit4', altKey: true });
  check('⌥4 opens Hulls in this window, in place', /\/@1-88\/hulls$/.test(w.location.hash), w.location.hash);
  await go(w, '#armada'); await open();
  w.__FIX__.mcp_raid_state = open8840(true);
  people = await find('kes');
  check('a secure planet is not offered as a raid', !people.some(r => /^Raid /.test(r[0])) && people.some(r => r[0] === 'Watch Korrin II on the map'), JSON.stringify(people.slice(0, 8)));
  w.__FIX__.mcp_raid_state = open8840(false);
  const war = w.__FIX__.mcp_war_bundle;
  w.__FIX__.mcp_war_bundle = () => { const b = war(); b.lists.allied = [{ guild_id: '0-9', kind: 'ally' }]; b.lists.rival_guilds = []; return b; };
  people = await find('kes');
  check('…nor is an ally\'s open planet', !people.some(r => /^Raid /.test(r[0])), JSON.stringify(people.slice(0, 8)));
  w.__FIX__.mcp_war_bundle = war;
  /* Over the game the same rows: every one is a route Rust takes (commandk.test.mjs holds the list to it). */
  const outside = (q, data) => M.rows(q, {}, data || {}).map(r => [r.name, r.route]);
  check('over the game: the same verbs, Hulls and Versus among them', has(outside('tally'), 'Hull tally', 'lab/record/hulls') && has(outside('compare'), 'Versus', 'lab/record/versus') && has(outside('awards'), 'Awards', 'lab/record')
    && outside('1-3021').map(r => r[0]).join() === '1-3021,Message,Send,Awards,Hulls,Versus' && outside('versus 1-61')[0].join(' ') === 'Versus · 1-61 lab/dossier/1-61/versus'
    && outside('1-88', { facts: { player: '1-88', planet: '2-8840', open: true, ore: 124, allied: false } }).map(r => r.join(' ')).slice(6).join(' | ') === 'Raid Korrin II lab/dossier/2-8840/move | Open Korrin II lab/dossier/2-8840 | Watch Korrin II on the map map/2-8840', JSON.stringify(outside('1-88', { facts: { player: '1-88', planet: '2-8840', open: true, ore: 124, allied: false } })));
  /* A planet with no name of its own, under its owner: "their planet" (never the owner's name again, never a bare id as the verb's object). */
  {
    const un = M.rows('1-88', {}, { facts: { player: '1-88', planet: '2-9001', open: true, ore: 5, allied: false } });
    check('under a player an unnamed planet is "their planet", its id in the quiet words', un.some(r => r.name === 'Raid their planet' && r.route === 'lab/dossier/2-9001/move') && un.some(r => r.name === 'Watch their planet on the map' && r.route === 'map/2-9001' && r.desc !== '2-9001') && un.some(r => r.name === 'Open their planet' && r.route === 'lab/dossier/2-9001')
      && !un.some(r => /2-9001/.test(r.name)), JSON.stringify(un.map(r => [r.name, r.desc, r.route])));
    const own = M.rows('1-194', {}, { planet: '2-9001', facts: { player: '1-194', planet: '2-9001', open: false, allied: true } });
    check('…and your own is "your planet"', own.some(r => r.name === 'Watch your planet on the map'), JSON.stringify(own.map(r => r.name)));
  }
  d.querySelector('.sx-scrim').click(); await settle(w);
}

check('the Console loads the menu before the shell', /<script src="menu\.js"><\/script>(<script src="rooms\/(live|paint|frame)\.js"><\/script>){3}<script src="shell\.js">/.test(read('frontend/console/index.html')));
check('the shell keeps no list of its own', !/menuRows|ConsoleDestinations/.test(read('frontend/console/shell.js')));

// ── Round 3 (2026-12-14) ───────────────────────────────────────────────────────────────────────────────
{
  const env = { rooms: () => M.ROOMS, needs() {}, holdAll() {} };
  const hold = M.rows('hold', env, {});
  check('R3 W10: "hold" is Hold all Orders first, above the screens that only hold the letters', hold[0].name === 'Hold all Orders' && hold[0].act === 'needs' && hold[0].hold === true && hold.findIndex(r => r.name === 'Balances') > 0, hold.slice(0, 4).map(r => r.name).join(' | '));
  /* #94: Hold all Orders carries its plan and is red, as the board's HOLD ALL · STOPS n button. */
  const h11 = M.rows('hold', env, { stops: 11 })[0];
  check('#94 Hold all Orders is red and carries its plan (how many it stops)', h11.tone === 'accent-destructive' && h11.desc === 'Stops 11 · Needs you ▸ Hold all' && h11.stops === 11 && M.rows('hold', env, {})[0].desc === 'Needs you ▸ Hold all', JSON.stringify(h11));
  /* #93: a name is coloured by side: rivals red, you and yours teal, anyone else body text; rooms keep theirs. */
  const side = { me: '1-194', guild: '0-1', mine: new Set(['1-271']), yours: new Set(['0-1']), rivals: new Set(['1-88']), rivalGuilds: new Set(['0-9']) };
  const sd = M.rows('xx', env, { side, people: [{ player_id: '1-88', username: 'Kestrel', guild_id: '0-9' }, { player_id: '1-3021', username: 'Asher', guild_id: '0-7' }, { player_id: '1-501', username: 'Ama', guild_id: '0-1' }, { player_id: '1-900', username: 'Abel-Torres-Lindqvist', guild_id: '0-12' }],
    guilds: [{ guild_id: '0-9', name: 'Cinder Works' }, { guild_id: '0-1', name: 'Orbital Hydro', guild_tag: 'A' }] });
  const gd = M.rows('in', env, { side, guilds: [{ guild_id: '0-9', name: 'Cinder Works' }, { guild_id: '0-1', name: 'Orbital Hydro Inc' }] });
  const toneOf = name => (sd.concat(gd).find(r => r.name.startsWith(name) && !r.indent) || {}).tone;
  check('#93 rows are coloured by side: a rival red, a guild-mate teal, anyone else body text', toneOf('Kestrel') === 'accent-destructive' && toneOf('Ama') === 'accent-primary' && toneOf('Asher') === 'text-body' && toneOf('Abel-Torres-Lindqvist') === 'text-body' && toneOf('Cinder Works') === 'accent-destructive' && toneOf('Orbital Hydro') === 'accent-primary' && !M.rows('', env, { side }).find(r => r.name === 'Open Armada').tone, sd.concat(gd).map(r => r.name + ':' + r.tone).join(' | '));
  { const rw = M.rows('', env, { side }); check('#93 …the same rule holds before a search (an object row with no side read yet is body text, never teal)', M.rows('1-88', env, {}).find(r => r.group === 'OBJECTS' && !r.indent).tone === 'text-body' && M.rows('1-88', env, { side }).find(r => r.group === 'OBJECTS' && !r.indent).tone === 'accent-destructive', rw.map(r => r.name + ':' + r.tone).join(' | ')); }
  const rec = M.rows('rec', env, { people: [{ player_id: '1-501', username: 'Mirecurtain' }, { player_id: '1-502', username: 'Sparecrucible' }, { player_id: '1-503', username: 'Reckoner' }, { player_id: '1-504', username: 'Lorraine-Recamier' }] }).filter(r => r.group === 'PEOPLE' && !r.indent).map(r => r.name);
  check('R3 W10: a name that begins with what was typed goes before one that holds it inside', rec.join(' | ') === 'Reckoner 1-503 | Lorraine-Recamier 1-504 | Mirecurtain 1-501 | Sparecrucible 1-502', rec.join(' | '));
  const pl = M.rows('planet', env, { planet: '2-223' });
  const di = pl.findIndex(r => r.route === 'lab/dossier/2-223' && r.group === 'PLANETS'), mi = pl.findIndex(r => r.route === 'map/2-223');
  check('R3 W10: "planet" offers your planet\'s DOSSIER as well as its map, the page first', di >= 0 && mi > di && pl[di].name === 'Oymop Major' && pl[di].key === 'Open', pl.map(r => r.name + '→' + r.route).join(' | '));
  const un = M.rows('1-88', env, { facts: { player: '1-88', planet: '2-112092', open: false, allied: false } });
  check('R3 W10: a player\'s planet rows never use the raw planet id as their words', un.filter(r => /planet/.test(r.name)).length === 2 && un.filter(r => /planet/.test(r.name)).every(r => !/2-112092/.test(r.name + ' ' + r.desc)), JSON.stringify(un.filter(r => /planet/.test(r.name))));
  const de = M.rows('deactivate', env, {});
  check('R3 M1: "deactivate" finds the act, and a struct id offers it on the struct\'s page', de.some(r => /^(Deactivate|Power off) a struct$/.test(r.name) && /^lab\/dossier/.test(r.route)) && M.rows('5-2300', env, {}).some(r => r.name === 'Power on or off' && r.route === 'lab/dossier/5-2300'), de.map(r => r.name).join(' | '));
  check('R3 W1: a guild-mate with no power routes to the station\'s allocate form with the watts and the player', M.needRoute({ kind: 'dark', plan: { args: { substation_id: '4-1', need_share_mw: 10270000, share_mw: 7361119, dark: [{ id: '1-4384', ours: false }] } } }) === 'energy/capacity/give/4-1?need=10270&for=1-4384' && M.needRoute({ kind: 'dark', plan: { args: { substation_id: '4-1', dark: [{ id: '1-271', ours: true }] } } }) === 'armada/roster/1-271');
  /* C3: one page per player: a guild-mate with no power and no station is opened on their page, GUILD tab, over Guild ▸ Members. */
  check('C3: a guild-mate with no power and no station opens their page at its GUILD tab, over the members', M.needRoute({ kind: 'dark', plan: { args: { dark: [{ id: '1-4384', ours: false }] } } }) === 'guild/members/@1-4384/guild', M.needRoute({ kind: 'dark', plan: { args: { dark: [{ id: '1-4384', ours: false }] } } }));
  /* C3: ⌘K ▸ a player ▸ Send opens the ONE send ticket over the room shown (ConsoleSendTicket), never You. */
  await go(w, '#armada'); await open();
  await type('1-3021'); await settle(w, 300);
  const sentTo = [], realSend = w.ConsoleSendTicket; w.ConsoleSendTicket = (id, name) => { sentTo.push(id + '|' + name); return Promise.resolve(false); };
  await key({ key: '2', code: 'Digit2', altKey: true });
  check('C3: ⌘K Send opens the send ticket over the room shown, by the player\'s id and name', sentTo.join() === '1-3021|Asher' && w.location.hash === '#armada' && !d.querySelector('.sx-float input'), sentTo.join() + ' ' + w.location.hash);
  w.ConsoleSendTicket = realSend;
}

/* ── E (app round 5): the menu is the verb index ── */
{
  const env = { rooms: () => M.ROOMS };
  const top = (q, data) => M.rows(q, env, data || { planet: '2-223' }).filter(r => r.group === 'ACTS').map(r => r.name + '→' + r.route);
  const first = (q, data) => M.rows(q, env, data || { planet: '2-223' })[0];
  check('E: "end" lists END A RENTAL, AN ALLOCATION, AN OFFER — never Send', /^End a rental/.test(first('end').name) && top('end').slice(0, 3).join(' | ') === 'End a rental→energy/market/rented | End an allocation→energy/network | End an offer→energy/market/yours' && !M.rows('end', env, {}).some(r => /send/i.test(r.name)), top('end').join(' | '));
  check('E: "withdraw" finds the invitation, the request and the earnings — never Recall', top('withdraw').slice(0, 2).join(' | ') === 'Withdraw an invitation→guild/members/invite | Withdraw a request→guild/join' && top('withdraw').some(r => /^Collect earnings/.test(r)) && !top('withdraw').some(r => /Recall/.test(r)), top('withdraw').join(' | '));
  check('E: "redeem" is the bank\'s Redeem, not Buy', top('redeem')[0] === 'Redeem guild tokens→guild/bank' && !top('redeem').some(r => /^Buy/.test(r)), top('redeem').join(' | '));
  check('E: "reactor" offers every reactor act, not Infuse alone', ['Defuse', 'Cancel a defusion', 'Move an infusion', 'Restart a reactor', 'Primary reactor', 'Infuse'].every(n => top('reactor').some(r => r.startsWith(n + '→'))), top('reactor').join(' | '));
  check('E: "move" offers the fleet first, then a struct, an infusion, players', top('move').slice(0, 3).join(' | ') === 'Move the fleet→map/2-223 | Move a struct→map/2-223 | Move an infusion→energy/network', top('move').join(' | '));
  check('E: "activate" powers a struct on from your planet\'s page (not an empty page)', top('activate')[0] === 'Power on a struct→lab/dossier/2-223' && M.rows('activate', env, {})[0].route === 'lab/dossier', top('activate').join(' | '));
  check('E: "war plan" is the War plan in Guild ▸ Command, not Raid targets', top('war plan')[0] === 'War plan→guild/command/plan' && !top('war plan').some(r => /^Raid targets/.test(r)), top('war plan').join(' | '));
  check('E: "power" never lists a struct\'s name; it lists the power acts', top('power').slice(0, 3).every(r => /^Power (on|off)/.test(r)) && ['Add power', 'Rent power', 'Sell power'].every(n => top('power').some(r => r.startsWith(n + '→'))), top('power').join(' | '));
  /* Every v0.23 player act has words that reach the page that signs it. */
  const WORDS = ['invite', 'approve', 'deny', 'kick', 'rank', 'access', 'build', 'mine', 'refine', 'scrap', 'stealth', 'fire', 'unguard', 'sell', 'renew', 'add power', 'connect', 'disconnect', 'new station', 'close station', 'cap', 'collect', 'defuse', 'found', 'owner', 'entry station', 'entry rank', 'accept', 'decline', 'buy in', 'buy rank', 'join by code', 'convert', 'seize', 'pay', 'rename planet', 'fuel generator', 'hand over', 'who may rent', 'offer terms', 'move players', 'primary reactor', 'token fee', 'price rank'];
  check('E: "devices" is a page of System, not an act of its own', M.rows('devices', env, {}).some(r => r.route === 'settings/devices'));
  const none = WORDS.filter(q => !top(q).length);
  check('E: every act a player signs is found by its plain words (' + WORDS.length + ' tried)', !none.length, none.join(', '));
  /* What a verb acts on: under END A RENTAL each rental, under ACCEPT each invitation, under ADD POWER who is dark. */
  const data = { planet: '2-223', E: { rentals: [{ id: '11-412', counterparty: '1-1204', counterparty_name: 'Sable', capacity: 500000, blocks_remaining: 466, active: true }], invites: [{ guild_id: '0-2', guild_name: 'Tidewright', proposer: '1-77' }] },
    needs: { rows: [{ kind: 'dark', title: 'Wren · 1-1560', reason: 'has no power', plan: { args: { substation_id: '4-3', dark: [{ id: '1-1560', ours: false }], need_share_mw: 9000 } } }] } };
  const er = M.rows('end rental', env, data), sub = er.find(r => r.indent);
  check('E: under End a rental, each rental with its seller and power, opening its page', !!sub && sub.name === '11-412 · Sable · 500W' && sub.route === 'energy/market/@11-412' && sub.desc === '466 blocks left', JSON.stringify(sub));
  const ac = M.rows('accept', env, data).find(r => r.indent);
  check('E: under Accept an invitation, each invitation, opening the one accept ticket in Join', !!ac && ac.name === 'Tidewright · from 1-77' && ac.route === 'guild/join/0-2', JSON.stringify(ac));
  const ap = M.rows('add power', env, data).find(r => r.indent);
  check('E: under Add power, who is dark, opening the allocate form prefilled for them', !!ap && ap.route === 'energy/capacity/give/4-3?need=9&for=1-1560', JSON.stringify(ap));
  /* The read is asked for once when the verb is typed (and not again while the menu is open). */
  let asked = []; const d2 = { planet: '2-223', eRead: part => asked.push(part) };
  M.rows('renew', env, d2); M.rows('accept', env, d2);
  check('E: a verb\'s things are read when it is typed', asked.join() === 'rentals,invites', asked.join());
  check('E: no verb names the old Dossier', !M.VERBS.some(v => /dossier/i.test(v.name + ' ' + v.desc)));
}

/* ── Over the game: Enter on an untouched menu opens the Console ── */
{
  const host = d.createElement('div'); d.body.append(host);
  const seen = [];
  const m = M.mount(host, { close() {}, go: r => seen.push('go ' + r), home: () => seen.push('home') });
  await settle(w, 60);
  const f = host.querySelector('input');
  const press = async init => { f.dispatchEvent(new w.KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true }, init))); await settle(w, 30); };
  await press({ key: 'Enter' });
  check('over the game, Enter with nothing typed and no row chosen opens the Console', seen.join('|') === 'home', seen.join('|'));
  seen.length = 0;
  await press({ key: 'ArrowDown' }); await press({ key: 'Enter' });
  check('…a row chosen with the arrows is still what Enter runs', seen.length === 1 && seen[0] !== 'home', seen.join('|'));
  seen.length = 0; m.reset(); await settle(w, 60);
  f.value = 'energy'; f.dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w, 220);
  await press({ key: 'Enter' });
  check('…and typed text runs its first row', seen.length === 1 && /^go energy/.test(seen[0]), seen.join('|'));
  m.stop(); host.remove();
}

done();
