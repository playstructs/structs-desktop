// The shell: rail, routes, the two icons, the menu, the ticket.
import { boot, text, go, settle, check, done } from './_sx.mjs';

const w = await boot({ hash: '#armada', rooms: ['armada', 'energy', 'system'] });
const d = w.document;
check('the rail lists the seven rooms in order, and Decks is not one', [...d.querySelectorAll('.sx-rail-item')].map(a => a.textContent).join(' ') === 'ARMADA ENERGY GUILD WORK INTEL SIM SYSTEM' && !d.querySelector('.sx-rail-item[data-room="decks"]'));
check('the open room is marked on the rail', d.querySelector('.sx-rail-item[aria-current="page"]').textContent === 'ARMADA');
check('a room has one heading for assistive tech', d.querySelector('#workspace h1').textContent === 'Armada');
check('the alert icon carries the count', d.getElementById('sx-alerts').textContent.trim() === '1' && /Needs you: 1/.test(d.getElementById('sx-alerts').getAttribute('aria-label')));
check('the rail ends in the Structs mark, calm when all is running', !!d.getElementById('sx-mark') && !d.getElementById('sx-mark').classList.contains('sx-bad') && !d.getElementById('sx-block'));
check('the rail opens with who is playing', /YOU/.test(d.getElementById('sx-who').textContent) && !!d.querySelector('#sx-who .pp'), d.getElementById('sx-who').textContent);
await go(w, '#settings');
check('an old route root still opens its room', d.querySelector('.sx-rail-item[aria-current="page"]').textContent === 'SYSTEM');
await go(w, '#system');
check('the new name routes too', d.querySelector('.sx-rail-item[aria-current="page"]').textContent === 'SYSTEM');
await go(w, '#nowhere');
check('an unknown route falls back to Armada', d.querySelector('.sx-rail-item[aria-current="page"]').textContent === 'ARMADA');

w.Shell.menu(); await settle(w);
const rows = [...d.querySelectorAll('.sx-menu-row')].map(r => r.textContent);
check('the menu opens with next and the rooms', rows[0].startsWith('Now') && rows.some(r => r.startsWith('Open Energy')), rows.join(' | '));
const field = d.querySelector('.sx-float input');
field.value = 'ene'; field.dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w);
check('typing narrows the menu', [...d.querySelectorAll('.sx-menu-row')].every(r => /Energy/.test(r.textContent)));
field.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await settle(w);
check('enter opens the room and closes the menu', w.location.hash === '#energy' && !d.querySelector('.sx-float'));

let signed = 0;
const t = w.Shell.ticket({ title: 'Rent', rows: [['power', '500 W'], ['signs', '500 ALPHA', 'primary']], sign: async () => { signed++; return { message: 'rented' }; } });
await settle(w);
check('a ticket shows what will be signed before anything is sent', /RENT/.test(d.querySelector('.sx-float').textContent) && signed === 0);
[...d.querySelectorAll('.sx-float a')].find(a => a.textContent === 'SIGN').click(); await settle(w);
check('signing happens once, on the press', signed === 1 && /RENTED/.test(d.querySelector('.sx-float').textContent));
[...d.querySelectorAll('.sx-float a')].find(a => a.textContent === 'DONE').click();
check('the ticket resolves true once signed', (await t) === true);

// A preview the backend already refused: its words, and no verb to press.
let pressed = 0;
const r = w.Shell.ticket({ title: 'Mint', verb: 'MINT', rows: [['power', w.Kit.watts(1500), 'warning'], null], refused: 'Mint not sent · 9000α of 2.4Kα', sign: async () => { pressed++; } });
await settle(w);
const fl = d.querySelector('.sx-float');
check('a refused ticket shows the refusal in its own words', /MINT NOT SENT · 9000α OF 2\.4Kα/.test(fl.textContent));
check('a refused ticket has no verb, only close', ![...fl.querySelectorAll('a')].some(a => a.textContent === 'MINT') && [...fl.querySelectorAll('a')].some(a => a.textContent === 'CLOSE'));
check('a reading with its unit sits in a ticket row as a label', fl.querySelector('.sui-text-label.sui-text-warning .sui-unit')?.textContent === 'W');
[...fl.querySelectorAll('a')].find(a => a.textContent === 'CLOSE').click();
check('a refused ticket resolves false and signs nothing', (await r) === false && pressed === 0);

// Every message icon goes through one door.
const K = w.Kit;
await go(w, '#armada');
w.Shell.talk('1-61');
check('with no Messages room loaded, a message icon opens Messages', w.location.hash === '#comms');
await go(w, '#armada');
const docked = [];
w.Shell.messagesDock = o => docked.push(o);
w.Shell.talk('1-61'); w.Shell.talk('2-8812'); w.Shell.talk('9-271'); w.Shell.objectRoom('2-223');
w.Shell.talk('4-12', '1-77'); w.Shell.talk('10-31'); w.Shell.talk('1-1950'); w.Shell.talk({ roomId: '!r:oh', guildId: '0-1' }); w.Shell.talk();
check('a player row opens a direct conversation, a planet or fleet row its room', JSON.stringify(docked.slice(0, 4)) === '[{"playerId":"1-61"},{"objectId":"2-8812"},{"objectId":"9-271"},{"objectId":"2-223"}]', JSON.stringify(docked));
check('an object with no room of its own opens with its owner, else the inbox', JSON.stringify(docked[4]) === '{"playerId":"1-77"}' && docked[5] === undefined);
check('an id is matched whole, a known room is passed through, nothing opens the inbox', docked[6].playerId === '1-1950' && docked[7].roomId === '!r:oh' && docked[7].guildId === '0-1' && docked[8] === undefined);
check('with no Map room loaded, the map door opens the map window', (await Promise.resolve(w.Shell.map('2-223')).catch(() => {}), w.__CALLS__.at(-1).command === 'mcp_raid_view_open' && w.__CALLS__.at(-1).args.planetId === '2-223'));

// Kit pieces the rooms share.
let hit = 0;
const chip = K.chip('RAIDER', true, () => hit++), off = K.btn('RENT', 'primary', () => hit++, true);
chip.click(); off.click();
check('a chip is a pressed badge', chip.getAttribute('aria-pressed') === 'true' && chip.querySelector('.sui-badge.sui-mod-solid') && hit === 1);
check('a button can start disabled and does nothing until freed', off.getAttribute('aria-disabled') === 'true' && (K.disable(off, false), off.click(), hit === 2));
check('charge lights the battery by the game\'s thresholds', [null, 0, 1, 2, 3, 4, 5, 6, 8, 9].map(K.charge).join('') === '0012344555');
check('a reading with its unit is a label inside a key and value row', K.kv('LOAD', K.watts(9200), 'warning').lastChild.className === 'sui-text-label sui-text-warning' && K.kv('LOAD', K.watts(9200000)).textContent === 'LOAD9.2KW');
check('the narrow failed state puts the retry under the words', K.failed(new Error('disk is full'), () => {}, true).classList.contains('col') && /DISK IS FULLTRY AGAIN/.test(K.failed('disk is full', () => {}, true).textContent));
check('a field that fills its row, and the compact number field', K.entry('Name', 'NAME', '').classList.contains('sx-fill') && K.field('Blocks', 100, () => {}, 1, 500).field.value === '100');

// The merged browser page: every room's sample data at once, the room on screen answers.
const ALL = ['armada', 'energy', 'guild', 'intel', 'map', 'messages', 'shared', 'system', 'work'];
const m = await boot({ hash: '#armada/orders/defend', rooms: ['armada', 'energy', 'guild', 'work', 'intel', 'sim', 'system', 'messages', 'map'], extra: ['frontend/console/dossier.js', 'frontend/console/needs.js'], fixtures: ALL, merged: true });
await settle(m, 120);
const room = () => m.document.getElementById('workspace').textContent;
check('merged: Armada reads its own orders', /DEFEND/.test(room()) && !/NO SUCH ORDER/.test(room()) && m.__WHO__('mcp_orders_status') === 'armada');
for (const [hash, file, want] of [['#energy/vault', 'energy', /SWEEP NOW/], ['#settings/status/agents', 'system', /AGENT ACCESS/], ['#cluster/engine', 'work', /PROOFS AT ONCE/], ['#guild/members', 'guild', /MEMBER/], ['#lab/record', 'intel', /RAIDS WON/], ['#comms', 'messages', /./], ['#map/2-223', 'map', /PLANET 2-223/], ['#sim', 'shared', /./]]) {
  await go(m, hash); await settle(m, 150);
  check('merged: ' + hash + ' is answered by its own sample data', m.__WHO__('mcp_roster') === (file === 'intel' || file === 'map' ? 'armada' : file) && want.test(room()) && !/NO SAMPLE DATA|UNAVAILABLE/.test(room()), m.__WHO__('mcp_roster') + ' ' + room().slice(0, 160));
}
check('merged: the count on the alert icon has one source in every room', m.__WHO__('mcp_needs_you') === 'shared');
check('merged: a command no room on screen answers still has an owner', (await go(m, '#lab'), m.__WHO__('mcp_roster') === 'armada'));

// The rail's two ends: trouble turns the mark red and says why; a guild with a logo gets its badge.
{
  const w2 = await boot({ hash: '#armada', rooms: ['armada'], fix: {
    mcp_health: { verdict: { verdict: 'degraded', line: 'System degraded · relay 2', parts: [] } },
    mcp_player_profile: { pfpClientRenderAttributes: null },
    desktop_guild_mark: { guild_id: '0-1', name: 'Orbital Hydro', image: 'data:image/png;base64,AAAA' },
  } });
  const m = w2.document.getElementById('sx-mark');
  check('a problem turns the mark red and names it', m.classList.contains('sx-bad') && /System degraded · relay 2/.test(m.getAttribute('aria-label')), m.getAttribute('aria-label'));
  check('the mark leads to Status', m.getAttribute('href') === '#settings/status');
  const g = w2.document.querySelector('#sx-who .sx-who-guild img');
  check('the guild logo sits on the portrait, from the app\'s own data', !!g && g.getAttribute('src').startsWith('data:image/') && /ORBITAL HYDRO/.test(w2.document.getElementById('sx-who').textContent));
  const w3 = await boot({ hash: '#armada', rooms: ['armada'], fix: { desktop_guild_mark: { guild_id: '0-1', name: 'x', image: 'https://evil.test/a.png' } } });
  check('a remote logo address is never drawn', !w3.document.querySelector('#sx-who .sx-who-guild'));
}

// Needs you closes on a press anywhere else, and stays for a press inside it.
{
  const w4 = await boot({ hash: '#armada', rooms: ['armada'] }), d4 = w4.document;
  const press = el => el.dispatchEvent(new w4.MouseEvent('mousedown', { bubbles: true }));
  w4.Shell.needs();
  const f = d4.querySelector('.sx-float');
  press(f.querySelector('.sui-text-label') || f);
  check('a press inside needs-you keeps it open', !!d4.querySelector('.sx-float'));
  press(d4.getElementById('sx-rail'));
  check('a press anywhere else closes needs-you', !d4.querySelector('.sx-float') && !d4.getElementById('sx-alerts').classList.contains('sx-on'));
  w4.Shell.needs(); press(d4.getElementById('sx-alerts')); 
  check('a press on the triangle is left to its own toggle', !!d4.querySelector('.sx-float'));
}

// Text size: medium unless the player chose otherwise; the choice is kept and applied to the page.
{
  const w5 = await boot({ hash: '#armada', rooms: ['armada'] }), h = w5.document.documentElement;
  check('the Console draws at medium by default', h.dataset.text === 'medium' && w5.Shell.textSize() === 'medium');
  check('a chosen size is applied and kept', w5.Shell.textSize('small') === 'small' && h.dataset.text === 'small' && w5.localStorage.getItem('structs.console.text') === 'small');
  check('an unknown size is refused', w5.Shell.textSize('huge') === 'small');
}

// Decks is gone: a route kept from before it left opens the default room, never a blank screen.
{
  for (const hash of ['#decks', '#decks/library', '#decks/night-watch/share', '#decks/saved/night-watch/section/power']) {
    const w6 = await boot({ hash, rooms: ['armada', 'energy', 'system'] }), d6 = w6.document;
    check('an old ' + hash + ' route lands in Armada', d6.querySelector('.sx-rail-item[aria-current="page"]').textContent === 'ARMADA' && d6.querySelector('#workspace h1').textContent === 'Armada' && d6.getElementById('workspace').textContent.length > 20 && w6.location.hash === '#armada', d6.getElementById('workspace').textContent.slice(0, 80));
  }
  const w7 = await boot({ hash: '#energy', rooms: ['armada', 'energy', 'system'] });
  w7.localStorage.setItem('structs.console.last-room', 'decks');
  await go(w7, '#decks/library');
  check('…and from inside the Console too', w7.document.querySelector('.sx-rail-item[aria-current="page"]').textContent === 'ARMADA' && w7.localStorage.getItem('structs.console.last-room') === 'armada');
  check('no script, room or menu row for Decks is left', !w7.document.querySelector('script[src*="room-decks"]') && !w7.ConsoleMenu.ROOMS.some(r => r.id === 'decks') && !w7.Shell.setSubs);
}
done();
