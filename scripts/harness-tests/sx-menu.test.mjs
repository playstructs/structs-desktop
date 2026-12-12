// The menu in the Console (⌘K): the one list from console/menu.js in a float, a
// pick going through the shell. What the list holds is in commandk.test.mjs;
// the same list alone over the game is in palette.test.mjs.
import { boot, go, settle, check, done, calls } from './_sx.mjs';
import { SAMPLE, read } from './_menu.mjs';

const ROOMS = ['armada', 'energy', 'assets', 'guild', 'work', 'intel', 'sim', 'system', 'messages', 'map'];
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
  check('Assets is on the rail, after Energy', live.indexOf('assets') === live.indexOf('energy') + 1);
  check('the menu\'s area table is the rail, in order', JSON.stringify(TABLE.map(r => r.id)) === JSON.stringify(live) && JSON.stringify(w.Shell.areas()) === JSON.stringify(live), JSON.stringify(live));
  check('every rail link has a name', [...d.querySelectorAll('.sx-rail-item')].every(a => /^[A-Z][a-z]+$/.test(a.getAttribute('aria-label'))));
  await open();
  const fromShell = rows().filter(r => /^Open (Armada|Energy|Assets|Guild|Work|Intel|Sim|System)$/.test(r.querySelector('.sx-name').textContent)).map(r => [r.dataset.route, r.children[2].textContent]);
  const words = r => r.subs.map(x => x[1][0] + x[1].slice(1).toLowerCase()).join(', ');
  check('…with the screens each area registers', JSON.stringify(fromShell) === JSON.stringify(TABLE.map(r => [r.id, words(r)])), JSON.stringify(fromShell));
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

await open(); await type('gri'); await key({ key: 'Enter' });
check('a tab picked goes there in this window', w.location.hash === '#energy/grid' && !d.querySelector('.sx-float') && calls(w, 'open_console_window').length === 0);

await open(); await type('2-8812');
check('an id is the object first, with its verbs', names().slice(0, 4).join(' | ') === 'Planet 2-8812 | Watch on the map | Messages | Raid history', names().slice(0, 4).join(' | '));
await key({ key: 'Enter' });
check('Enter opens the dossier', w.location.hash === '#lab/lookup/object/2-8812');
await open(); await type('2-8812'); await key({ key: '1', code: 'Digit1', altKey: true });
check('⌥1 watches it on the map, in the Map room', w.location.hash === '#map/2-8812');
await go(w, '#armada');
await open(); await type('1-3021'); await key({ key: '1', code: 'Digit1', altKey: true });
check('messaging a player opens the conversation beside the room, not a route change', w.location.hash === '#armada' && !!d.getElementById('sx-dock'), w.location.hash);
w.Shell.undock();

await open(); await type('ash');
check('a name finds people', names().some(n => n === 'Asher 1-3021'));
rows().find(r => r.querySelector('.sx-name').textContent === 'Asher 1-3021').click(); await settle(w, 60);
check('…and a click opens the dossier', w.location.hash === '#lab/lookup/object/1-3021' && !d.querySelector('.sx-float input'));

// Pins.
w.Shell.pin('Raid targets', '', '#armada/orders/targets');
await open();
check('Shell.pin puts a row under PINNED, after Stand down', names().includes('Raid targets') && rows().find(r => r.textContent.startsWith('Raid targets')).dataset.route === 'armada/orders/targets' && names().indexOf('Stand down') < names().indexOf('Raid targets'));
await key({ key: '1', code: 'Digit1', altKey: true });
check('⌥1 is Stand down', w.location.hash === '#armada/orders/standdown');
await open(); await key({ key: '2', code: 'Digit2', altKey: true });
check('…and ⌥2 the player\'s pin', w.location.hash === '#armada/orders/targets');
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
await open(); await type('grid');
{
  const row = () => rows().find(r => r.querySelector('.sx-name').textContent === 'Open Energy ▸ Grid');
  check('M7: a row that is a place carries PIN', !!row() && row().querySelector('.sx-pin').textContent === 'PIN' && row().querySelector('.sx-pin').getAttribute('aria-label') === 'Pin Open Energy ▸ Grid');
  await key({ key: 'p', code: 'KeyP', altKey: true });
  check('M7: ⌥P pins the selected row; the menu stays open', M.pins().some(p => p.route === 'energy/grid') && !!d.querySelector('.sx-float input') && row().querySelector('.sx-pin').textContent === 'UNPIN');
  await type('');
  check('M7: …and it stands under PINNED, with its ⌥ number, where it can be let go', names().includes('Open Energy ▸ Grid') && rows().find(r => r.querySelector('.sx-name').textContent === 'Open Energy ▸ Grid').querySelector('.sx-key').textContent === '⌥2' && rows().find(r => r.querySelector('.sx-name').textContent === 'Open Energy ▸ Grid').querySelector('.sx-pin').textContent === 'UNPIN');
  rows().find(r => r.querySelector('.sx-name').textContent === 'Open Energy ▸ Grid').querySelector('.sx-pin').click(); await settle(w, 30);
  check('M7: UNPIN on the row lets it go; Stand down is always there and has no pin control', !M.pins().some(p => p.route === 'energy/grid') && !names().includes('Open Energy ▸ Grid') && !rows().find(r => r.querySelector('.sx-name').textContent === 'Stand down').querySelector('.sx-pin'));
  check('M7: the foot of the menu names the keys', /↵ OPEN/.test(d.querySelector('.sx-menu-keys').textContent) && /⌥P (PIN|UNPIN)/.test(d.querySelector('.sx-menu-keys').textContent) && /ESC CLOSE/.test(d.querySelector('.sx-menu-keys').textContent));
}
// M8: the acts a player types
{
  const find = async q => { await type(q); return rows().map(r => [r.querySelector('.sx-name').textContent, r.dataset.route || '']); };
  const has = (list, name, route) => list.some(([n, r]) => n === name && r === route);
  const recall = await find('recall'), explore = await find('explore'), move = await find('move'), infuse = await find('infuse'), mint = await find('mint'), buy = await find('buy tok');
  check('M8: recall and explore are found and lead to the roster, where each replicant carries them', has(recall, 'Recall a fleet', 'armada/roster') && has(explore, 'Explore', 'armada/roster'), JSON.stringify([recall, explore]));
  check('M8: move opens the map of your planet, where the fleet is moved', has(move, 'Move the fleet', 'map/2-223'), JSON.stringify(move));
  check('M8: infuse opens the infuse form', has(infuse, 'Infuse', 'energy/power/infuse'), JSON.stringify(infuse));
  check('M8: mint and buy tokens open the guild token\'s Buy', has(mint, 'Buy guild tokens', 'guild/token/buy') && has(buy, 'Buy guild tokens', 'guild/token/buy'), JSON.stringify([mint, buy]));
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

check('the Console loads the menu before the shell', /<script src="menu\.js"><\/script><script src="shell\.js">/.test(read('frontend/console/index.html')));
check('the shell keeps no list of its own', !/menuRows|ConsoleDestinations/.test(read('frontend/console/shell.js')));
done();
