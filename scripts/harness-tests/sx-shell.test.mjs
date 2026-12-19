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
check('the menu opens with what needs you and the areas', rows[0].startsWith('1 thing needs you') && rows.some(r => r.startsWith('Open Energy')), rows.join(' | '));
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
check('a refused ticket shows the refusal in its own words (an α figure the backend still writes is said in grams, as a reading: G1)', /MINT NOT SENT · 9kg OF 2\.40kg/.test(fl.textContent), fl.textContent);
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
check('an object with no messages of its own opens where it is talked about, with its owner when one is known', JSON.stringify(docked[4]) === '{"about":"4-12","playerId":"1-77"}' && JSON.stringify(docked[5]) === '{"about":"10-31"}', JSON.stringify(docked.slice(4, 6)));
check('Shell.has says which areas this window loaded', w.Shell.has('armada') && !w.Shell.has('assets') && !w.Shell.has('decks'));
check('an id is matched whole, a known room is passed through, nothing opens the inbox', docked[6].playerId === '1-1950' && docked[7].roomId === '!r:oh' && docked[7].guildId === '0-1' && docked[8] === undefined);
check('the map door opens the map window', (await Promise.resolve(w.Shell.map('2-223')).catch(() => {}), w.__CALLS__.at(-1).command === 'mcp_raid_view_open' && w.__CALLS__.at(-1).args.planetId === '2-223'));
// Maps: the Console draws none. Every way to one opens the map window and leaves the Console where it was.
{
  const opens = x => x.__CALLS__.filter(c => c.command === 'mcp_raid_view_open');
  const MAPS = { mcp_raid_view_open: a => ({ ok: true, label: 'raid-' + (a.planetId || a.fleetId) }), simulator_open: null };
  const c = await boot({ hash: '#armada/roster', rooms: ['armada'], fixtures: ['armada'], fix: MAPS });
  const shown = () => c.document.getElementById('workspace').textContent;
  const before = shown();
  await go(c, '#map/2-8812');
  check('a `#map/…` route opens the map window and leaves the Console on the route it was on', opens(c).length === 1 && opens(c)[0].args.planetId === '2-8812' && c.location.hash === '#armada/roster' && shown() === before
    && !c.document.querySelector('#workspace iframe'), c.location.hash);
  await go(c, '#map/9-271/struct/5-812');
  check('…a fleet, with the struct to select', opens(c).length === 2 && opens(c)[1].args.fleetId === '9-271' && opens(c)[1].args.structId === '5-812' && c.location.hash === '#armada/roster');
  await go(c, '#map/2-8812/log');
  check('…and the old log address is the same window', opens(c).length === 3 && opens(c)[2].args.planetId === '2-8812' && c.location.hash === '#armada/roster');
  await go(c, '#map/sim');
  check('`#map/sim` is the Simulator', c.__CALLS__.some(x => x.command === 'simulator_open') && opens(c).length === 3 && c.location.hash === '#armada/roster');
  await go(c, '#map/1-61'); await go(c, '#map');
  check('a map address that names no planet or fleet opens nothing and changes nothing', opens(c).length === 3 && c.location.hash === '#armada/roster' && shown() === before);
  await Promise.resolve(c.Shell.map('2-223', '5-812'));
  check('Shell.map(id, struct) is the same door', opens(c).length === 4 && opens(c)[3].args.planetId === '2-223' && opens(c)[3].args.structId === '5-812' && c.location.hash === '#armada/roster');
  check('no Map area is registered', !c.Shell.has('map') && !c.Shell.areas().includes('map'));
  const cold = await boot({ hash: '#map/2-223', rooms: ['armada'], fixtures: ['armada'], fix: MAPS });
  check('on a cold start a map address opens the window and the Console opens on Armada', opens(cold).length === 1 && opens(cold)[0].args.planetId === '2-223' && cold.location.hash === '#armada'
    && /Armada/.test(cold.document.title) && !cold.document.querySelector('#workspace iframe'), cold.location.hash + ' ' + cold.document.title);
  const bad = await boot({ hash: '#armada/roster', rooms: ['armada'], fixtures: ['armada'], fix: { mcp_raid_view_open: () => { throw new Error('window limit reached'); } } });
  await go(bad, '#map/2-8812'); await settle(bad, 60);
  check('a map window that would not open says why, where the Console is', /WINDOW LIMIT REACHED/i.test(bad.document.getElementById('workspace').textContent) && bad.location.hash === '#armada/roster');
  const web = await boot({ hash: '#armada/roster', rooms: ['armada'], fixtures: ['armada'], fix: MAPS });
  web.__BOARD_WEB__ = true; const tabs = []; web.open = (url, target) => { tabs.push([url, target]); return {}; };
  await go(web, '#map/2-8812'); await Promise.resolve(web.Shell.map('9-271', '5-812'));
  check('on the web dashboard the same page opens in a tab of its own', tabs.length === 2 && /map-window\.html\?planet=2-8812$/.test(tabs[0][0]) && /map-window\.html\?fleet=9-271#struct=5-812$/.test(tabs[1][0]) && tabs[0][1] === '_blank'
    && opens(web).length === 0 && web.location.hash === '#armada/roster', JSON.stringify(tabs));
}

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
const ALL = ['armada', 'assets', 'energy', 'guild', 'intel', 'messages', 'shared', 'system', 'work'];
const m = await boot({ hash: '#armada/orders/defend', rooms: ['armada', 'energy', 'assets', 'guild', 'work', 'intel', 'sim', 'system', 'messages'], extra: ['frontend/console/dossier.js', 'frontend/console/needs.js'], fixtures: ALL, merged: true });
await settle(m, 120);
const room = () => m.document.getElementById('workspace').textContent;
check('merged: Armada reads its own orders', /DEFEND/.test(room()) && !/NO SUCH ORDER/.test(room()) && m.__WHO__('mcp_orders_status') === 'armada');
for (const [hash, file, want] of [['#energy/power', 'energy', /HEADROOM/], ['#assets/sweep', 'assets', /SWEEP/], ['#settings/status/agents', 'system', /AGENT ACCESS/], ['#cluster/engine', 'work', /PROOFS AT ONCE/], ['#guild/members', 'guild', /MEMBER/], ['#lab/dossier', 'guild', /AWARDS\d+ OF 33/] /* an object's page opens over the room in front, and that room's data answers */, ['#sim', 'shared', /./]]) {
  /* (R10G: a page opened from inside this window stays over the room in front: a press here comes first.) */
  if (hash === '#lab/dossier') m.document.body.click();
  await go(m, hash); await settle(m, 150);
  check('merged: ' + hash + ' is answered by its own sample data', m.__WHO__('mcp_roster') === (file === 'intel' || file === 'map' ? 'armada' : file) && want.test(room()) && !/NO SAMPLE DATA|UNAVAILABLE/.test(room()), m.__WHO__('mcp_roster') + ' ' + room().slice(0, 160));
}
/* #comms is no Console screen any more: the Console opens the Messages window there and stays on a room of its own. */
{ const before = m.__CALLS__.filter(c => c.command === 'matrix_open').length; await go(m, '#comms/dm/1-61'); await settle(m, 150);
  const o = m.__CALLS__.filter(c => c.command === 'matrix_open');
  check('merged: #comms opens the Messages window at that conversation; the Console leaves #comms', o.length === before + 1 && o[o.length - 1].args.route === 'comms/dm/1-61' && !/^#comms/.test(m.location.hash), m.location.hash); }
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
  /* A fresh launch: the app knows the id before the name and guild. */
  const w4 = await boot({ hash: '#armada', rooms: ['armada'], fix: {
    desktop_account_context: { player_id: '1-194', name: null, guild_id: null },
    mcp_player_profile: { entity: { Player: { id: '1-194', name: 'Tessaly', guildId: '0-7' } } },
    desktop_guild_mark: a => ({ guild_id: a.guildId, name: 'Tidewright', image: 'data:image/png;base64,AAAA' }),
  } });
  const who4 = w4.document.getElementById('sx-who');
  check('with no name or guild from the app yet, the profile fills both: name, guild name and mark', /TESSALY/.test(who4.textContent) && /TIDEWRIGHT/.test(who4.textContent) && !/1-194/.test(who4.textContent) && !!who4.querySelector('.sx-who-guild img'), who4.textContent);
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
  check('a projector size is offered after Large', w5.Shell.textSizes.join(' ') === 'small medium large xlarge' && w5.Shell.textSize('xlarge') === 'xlarge' && h.dataset.text === 'xlarge'
    && /html\[data-text="xlarge"\] \{ --sx-size: 1\.25; \}/.test((await import('node:fs')).readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8')));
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

// ── Review fixes (2026-12-12): landmarks, headings, the live region, focus, floats, the dock, Assets ──
{
  const a = await boot({ hash: '#armada/roster', rooms: ['armada', 'energy', 'assets', 'system'], fixtures: ['armada'], extra: ['frontend/console/dossier.js', 'frontend/console/needs.js'] }), da = a.document, K = a.Kit;
  await settle(a, 120);
  check('landmarks: the rail and the tabs are navigation, the screen is main', da.querySelector('nav.sx-rail-list').getAttribute('aria-label') === 'Console' && da.querySelector('#sx-main .sui-screen-nav-items').getAttribute('role') === 'navigation'
    && da.querySelector('#sx-main .sui-screen-nav-items').getAttribute('aria-label') === 'Armada' && da.getElementById('workspace').getAttribute('role') === 'main');
  check('a sub-screen has its own heading under the area\'s', da.querySelector('#workspace h1').textContent === 'Armada' && da.querySelector('#workspace h2').textContent === 'Roster' && /Structs · Armada · Roster/.test(da.title));
  check('a section\'s tag is a heading under those', K.sec('POWER').firstChild.getAttribute('role') === 'heading' && K.sec('POWER').firstChild.getAttribute('aria-level') === '3' && K.card('X').tag.getAttribute('role') === 'heading');
  const live = da.getElementById('sx-live');
  check('one polite live region says where a route landed', live.getAttribute('aria-live') === 'polite' && live.getAttribute('role') === 'status' && da.querySelectorAll('[aria-live]').length === 1 && /Armada, Roster|Reading/i.test(live.textContent), live.textContent);
  a.Shell.say('Rental landed'); await settle(a, 60);
  check('Shell.say puts words in it', live.textContent === 'Rental landed');
  check('Assets is on the rail after Energy, with a name and an icon', [...da.querySelectorAll('.sx-rail-item')].map(x => x.dataset.room).join(' ') === 'armada energy assets guild cluster lab sim settings' && da.querySelector('.sx-rail-item[data-room="assets"]').getAttribute('aria-label') === 'Assets' && !!da.querySelector('.sx-rail-item[data-room="assets"] .icon-send-alpha'));
  await go(a, '#energy/vault/to/1-61');
  check('the old Vault address opens Send in Assets, carrying who to', a.location.hash === '#assets/send/to/1-61' && da.querySelector('.sx-rail-item[aria-current="page"]').dataset.room === 'assets', a.location.hash);
  await go(a, '#energy/vault');
  check('…and the bare one opens Assets', a.location.hash === '#assets');

  // the rail's who: two links side by side, never one inside the other
  const who = da.getElementById('sx-who');
  check('the guild link is not inside the portrait link', !who.querySelector('a a') && (!who.querySelector('.sx-who-guild') || who.querySelector('.sx-who-guild').parentElement.tagName === 'DIV') && /^You: /.test(who.querySelector('.sx-who-you').getAttribute('aria-label')));

  // kit semantics
  const t = K.table([['NAME', 50], ['STATE', 50]], [['Vanta-021', 'DARK']], { onRow() {} }).querySelector('tbody tr');
  check('a table row that acts is a named button', t.getAttribute('role') === 'button' && t.getAttribute('aria-label') === 'Vanta-021, STATE DARK' && t.tabIndex === 0);
  let rowHit = 0; const t2 = K.table([['A', 100]], [['x']], { onRow() { rowHit++; }, rowName: () => 'Open x' }).querySelector('tbody tr');
  da.getElementById('workspace').append(t2.closest('.sx-scroll-x'));
  t2.dispatchEvent(new a.KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
  check('…Space presses it, and it takes a better name', rowHit === 1 && t2.getAttribute('aria-label') === 'Open x');
  {
    let mapped = null; const was = a.Shell.map; a.Shell.map = id => { mapped = id; };
    const pd = K.planetDoor('2-223');
    check('K.planetDoor: the planet icon, named, the same door class as the message door', pd.classList.contains('door') && !!pd.querySelector('.icon-planet') && (K.places.set('2-223', 'Oymop Major'), K.planetDoor('2-223').getAttribute('aria-label') === 'Map of Oymop Major · 2-223') && K.planetDoor('2-9001').getAttribute('aria-label') === 'Map of 2-9001' && K.planetDoor('2-223', 'Map of Kestrel’s planet 2-223').title === 'Map of Kestrel’s planet Oymop Major · 2-223' && pd.getAttribute('role') === 'button' && K.planetDoor('2-9', 'Map of Kestrel 2-9').getAttribute('aria-label') === 'Map of Kestrel 2-9');
    // K.place: a planet by its name. The name is the text; the id is beside it only where the caller has room, else on the title and in the accessible name.
    {
      const P = K.places; P.set('2-4410', 'Brell IV');
      const tight = K.place('2-4410'), roomy = K.place('2-4410', null, { room: true }), plain = K.place('2-4410', null, { link: false }), bare = K.place('2-9001'), given = K.place('2-77', 'Given By The Row');
      check('K.place: the name is the text, the id on the title and in the accessible name, and it opens the map', tight.textContent === 'BRELL IV' && tight.title === 'Brell IV · 2-4410' && tight.getAttribute('aria-label') === 'Map of Brell IV, planet 2-4410' && tight.getAttribute('role') === 'button' && tight.dataset.planet === '2-4410', tight.outerHTML);
      check('K.place: with room the id sits beside the name in the hint tone', roomy.textContent === 'BRELL IV2-4410' && roomy.querySelector('.sx-place-id').classList.contains('sui-text-hint'));
      check('K.place: plain text when it is not a link; a name the row gives is used', plain.tagName === 'SPAN' && plain.getAttribute('aria-label') === 'Brell IV, planet 2-4410' && given.textContent === 'GIVEN BY THE ROW');
      check('K.place: an unnamed planet is its id, as before; a thing that is not a planet is said as it is', bare.textContent === '2-9001' && bare.getAttribute('aria-label') === 'Map of 2-9001' && K.place('9-88').textContent === '9-88' && K.place('').textContent === '—');
      check('K.placeText / Shell.placeName: the name; with room the name and the id; the id alone when unnamed', K.placeText('2-4410') === 'Brell IV' && a.Shell.placeName('2-4410', null, true) === 'Brell IV · 2-4410' && K.placeText('2-9001', null, true) === '2-9001' && K.placeText('2-9001', 'Row Name') === 'Row Name');
      check('K.places.words: a whole planet id in a line is said by name; a longer id, another kind and an unnamed planet are left alone', P.words('Raid on us · 2-4410, 2-44101 12-4410 2-9001 1-4410 (2-4410)') === 'Raid on us · Brell IV, 2-44101 12-4410 2-9001 1-4410 (Brell IV)' && P.tip('Raid on 2-4410 and 2-9001') === 'Brell IV · 2-4410');
      const left = P.learn({ rows: [{ planet_id: '2-600', planet_name: 'Said Beside' }, { planet_id: '2-601' }, { Player: { planetId: '2-602', planetName: 'Camel Case' } }], names: { '2-603': { name: 'From Names', owner: '1-5' } }, words: 'Raid on 2-604 by 1-88', planet_id: '2-600' });
      check('K.places.learn: names said beside an id are kept (planet_name, planetName, a names map); the ids it does not know are returned to ask for', P.name('2-600') === 'Said Beside' && P.name('2-602') === 'Camel Case' && P.name('2-603') === 'From Names' && left.sort().join() === '2-601,2-604', left.join());
      check('K.places: a name is never made up — an empty name, the id itself or another id is no name', (P.set('2-700', ''), P.set('2-701', '2-701'), P.set('2-702', ' 2-9 '), P.name('2-700') + P.name('2-701') + P.name('2-702')) === '' && K.placeText('2-701') === '2-701');
      // An unnamed planet is called by its owner, as the game's own raid card is; the id only when the owner is unknown too.
      {
        P.set('2-111076', '', { id: '1-4410', name: 'Gary-Carter' });
        const by = K.place('2-111076'), roomy2 = K.place('2-111076', null, { room: true }), brief = K.place('2-111076', null, { brief: true, link: false }), theirs = K.place('2-111076', null, { unnamed: 'THEIR PLANET' }), cut = K.place('2-111076', null, { cut: 12 });
        check('K.place: an unnamed planet reads <OWNER>\'S PLANET, the id on the title and in the accessible name', by.textContent === "GARY-CARTER'S PLANET" && by.title === "Gary-Carter's planet · 2-111076"
          && by.getAttribute('aria-label') === "Map of Gary-Carter's planet, planet 2-111076" && by.dataset.named === 'owner', by.textContent + ' | ' + by.title);
        check('K.place: with room the id sits beside it in the hint tone; {brief} is the owner alone (under a PLANET heading); {unnamed} is the caller\'s own word; {cut} cuts it like any name',
          roomy2.textContent === "GARY-CARTER'S PLANET2-111076" && roomy2.querySelector('.sx-place-id').classList.contains('sui-text-hint') && brief.textContent === 'GARY-CARTER' && brief.title === "Gary-Carter's planet · 2-111076"
          && theirs.textContent === 'THEIR PLANET' && theirs.title === "Gary-Carter's planet · 2-111076" && cut.textContent === 'GARY-CARTER…', [roomy2.textContent, brief.textContent, theirs.textContent, cut.textContent].join(' | '));
        check('K.placeText / Shell.placeName / K.places.words / K.planetDoor: the owner form everywhere a name would be', K.placeText('2-111076') === "Gary-Carter's planet" && a.Shell.placeName('2-111076', null, true) === "Gary-Carter's planet · 2-111076"
          && P.words('Raid on 2-111076 · 2-4410') === "Raid on Gary-Carter's planet · Brell IV" && P.tip('Raid on 2-111076') === "Gary-Carter's planet · 2-111076" && P.label('2-111076') === "Gary-Carter's planet"
          && K.planetDoor('2-111076').getAttribute('aria-label') === "Map of Gary-Carter's planet · 2-111076");
        check('K.places: an owner\'s planet is not a NAME (a planet is found by its real name), and a real name wins', P.name('2-111076') === '' && P.by('2-111076') === "Gary-Carter's planet" && P.owner('2-111076').id === '1-4410'
          && (P.set('2-111077', 'Real Name', { id: '1-4410', name: 'Gary-Carter' }), K.placeText('2-111077') === 'Real Name' && P.by('2-111077') === '' && K.place('2-111077').dataset.named === '1'));
        check('K.places: an owner with no name, or an id for a name, is no owner: the planet stays its id', (P.set('2-111078', '', { id: '1-9', name: '1-9' }), P.set('2-111079', '', { id: 'x', name: 'Someone' }), K.placeText('2-111078') === '2-111078' && K.placeText('2-111079') === '2-111079'));
        a.__PLANET_OWNERS__ = { '2-9001': { id: '1-88', name: 'Kestrel' } };
        const lateBy = K.place('2-9002'), fromRead = K.place('2-111080'); a.__PLANET_OWNERS__['2-111080'] = { id: '1-61', name: 'Tern' };
        await new Promise(r => a.setTimeout(r, 40));
        check('K.places.need: the names read says whose each unnamed planet is (`owners`), and a place drawn early fills itself in', fromRead.textContent === "TERN'S PLANET" && lateBy.textContent === '2-9002', fromRead.textContent + ' | ' + lateBy.textContent);
        a.localStorage.setItem('structs.console.hide-names', '1');
        const hid = a.Shell.hideNames && a.Shell.hideNames();
        check('with names hidden an unnamed planet of another player is its id', !hid || (K.placeText('2-111076') === '2-111076' && K.place('2-111076').textContent === '2-111076'), K.placeText('2-111076'));
        a.localStorage.removeItem('structs.console.hide-names');
      }
      const late = K.place('2-17'); const before = late.textContent; await new Promise(r => a.setTimeout(r, 40));
      check('K.place: drawn before its name is known, it asks once (mcp_planet_names) and fills itself in', before === '2-17' && late.textContent === 'PROXIMA THRUN' && late.title === 'Proxima Thrun · 2-17' && a.__CALLS__.some(c => c.command === 'mcp_planet_names' && c.args.ids.includes('2-17')), before + ' → ' + late.textContent);
    }
    pd.click();
    check('…it opens the map of that planet', mapped === '2-223');
    check('…and is absent when no planet is known', K.planetDoor(null) === null && K.planetDoor('') === null && K.planetDoor('1-61') === null);
    const tb = K.table([['WHO', 100]], [['Kestrel'], ['Mira']], { onRow() {}, doors: (r, i) => [K.planetDoor(i ? null : '2-223'), K.door('', null, () => {}, 'Message ' + r[0])] });
    const cells = [...tb.querySelectorAll('td.sx-door')];
    check('a table row can end in more than one door, on one line; a missing one leaves no gap', cells[0].querySelectorAll('.sx-doors > a').length === 2 && cells[0].querySelector('.sx-doors > a').classList.contains('sx-planet-door') && cells[1].querySelectorAll('.sx-doors > a').length === 1
      && K.table([['A', 100]], [['x']], { doors: () => K.door('', null, () => {}) }).querySelectorAll('td.sx-door a').length === 1 && /@container sx-table \(max-width: 360px\) \{ \.sx-doors > \.sx-planet-door \{ display: none; \} \}/.test((await import('node:fs')).readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8')));
    a.Shell.map = was;
  }
  check('a link that acts is a button; a link that goes somewhere is a link', K.link('FEED', () => {}).getAttribute('role') === 'button' && !K.link('GRID', '#energy/grid').hasAttribute('role'));
  check('the charge battery is an image with a name', K.bat(3).getAttribute('role') === 'img' && K.bat(3).getAttribute('aria-label') === 'Charge 3 of 5');
  check('a grid remembers its columns for the narrow-room rules', K.grid(4).dataset.cols === '4' && K.grid('1fr 224px').dataset.cols === 'own');
  check('a sentence to read is in the reading face, in its own case', K.P('Rent 500 W from Sable').className.includes('sui-text-tiny') && K.P('x').classList.contains('sx-read'));
  const css = (await import('node:fs')).readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8');
  check('numbers are never cut: a stat wraps, it has no ellipsis', /\.bx\.sx-stat > \.sui-text-display \{[^}]*overflow-wrap: anywhere/.test(css) && !/\.bx\.sx-stat > \.sui-text-display \{[^}]*ellipsis/.test(css));
  check('the focus ring is two pixels, off the control', /#sx-root :focus-visible \{ outline: 2px solid var\(--accent-primary-active\); outline-offset: 2px; \}/.test(css));
  check('the active rail label uses the light accent (4.5:1 on the highlight)', /\.sx-rail-item\[aria-current="page"\] \.sui-text-label \{ color: var\(--accent-primary-active\); \}/.test(css));
  check('layout is written for either direction', !/(^|[;{\s])(padding-left|padding-right|margin-left|border-left-color|text-align: left)\b/m.test(css.split('/* Armada (2026-12-11)')[0].replace(/\.sx-cols3[^\n]*/g, '')), (css.split('/* Armada (2026-12-11)')[0].match(/[^\n]*(padding-left|margin-left|text-align: left)[^\n]*/) || [''])[0].slice(0, 120));
  check('a 1080p window draws Medium larger, and a narrow room folds its grids', /min-width: 1800px\) and \(min-height: 1000px\)[^{]*\{ html:not\(\[data-text="large"\]\):not\(\[data-text="small"\]\):not\(\[data-text="xlarge"\]\) \{ --sx-size: 0\.875; \}/.test(css) && /@container sx-room \(max-width: 520px\)/.test(css));

  // a wait that does not end offers a way on
  const slow = K.loading('READING THE GRID', { after: 40 });
  da.getElementById('workspace').append(slow); await settle(a, 120);
  check('a wait that is still a wait says so and offers RETRY', /READING THE GRID · STILL WAITING/.test(slow.textContent) && /RETRY/.test(slow.textContent) && slow.getAttribute('role') === 'status', slow.textContent);
  let again = 0; const own = K.loading('READING', { after: 30, retry: () => { again++; } });
  da.getElementById('workspace').append(own); await settle(a, 80);
  [...own.querySelectorAll('a')].find(x => x.textContent === 'RETRY').click();
  check('…the caller\'s own retry when it gave one', again === 1);

  // focus follows the redraw
  await go(a, '#armada/roster'); await settle(a, 120);
  const chip = [...da.querySelectorAll('#workspace a')].find(x => x.getAttribute('role') === 'button' || x.getAttribute('href'));
  chip.focus();
  await go(a, '#armada/orders'); await settle(a, 120);
  check('after a route change focus is on the new screen\'s heading, not on the page', da.activeElement !== da.body && (da.activeElement.tagName === 'H2' || da.getElementById('workspace').contains(da.activeElement)), da.activeElement.tagName);
  const b1 = K.btn('ALL 12', 'secondary', () => {}); da.getElementById('workspace').append(b1); b1.focus();
  b1.replaceWith(K.btn('ALL 14', 'secondary', () => {})); await settle(a, 40);
  check('a control that is redrawn keeps the focus (matched by its words, figures aside)', da.activeElement.textContent === 'ALL 14', da.activeElement.tagName + ' ' + da.activeElement.textContent);

  // the ticket
  const long = 'DECOY 324 → 325 · PRODUCTIVE 2700 → 2699 · RAIDER 14 → 14 · LEAN FACTORY 0 → 1 · VULTURE 0 → 0';
  let signed = 0;
  const done1 = a.Shell.ticket({ title: 'Retune', rows: [['changes', long], ['charged acts from', 'the next round onward for every replicant in the selection'], null, ['cost', K.alpha(2.5)]], verb: 'RETUNE', sign: async () => { signed++; return { message: 'Retuned' }; } });
  await settle(a, 40);
  const tk = da.querySelector('.sx-float');
  const val = [...tk.querySelectorAll('.sx-ticket-value')];
  check('F4: a ticket is a named modal dialog and the keys start on CANCEL, never on the verb that signs', tk.getAttribute('role') === 'dialog' && tk.getAttribute('aria-modal') === 'true' && tk.getAttribute('aria-label') === 'Retune' && da.activeElement.textContent === 'CANCEL', da.activeElement.textContent);
  check('F6 / W-10: a ticket\'s label is read whole too (it wraps, no ellipsis class)', [...tk.querySelectorAll('.sx-ticket-row')].every(r => r.firstChild.classList.contains('sx-ticket-label') && !r.firstChild.classList.contains('el')) && /\.sx-ticket-row > \.sx-ticket-label \{[^}]*white-space: normal[^}]*overflow-wrap: normal[^}]*word-break: keep-all[^}]*text-overflow: clip[^}]*flex: 0 0 auto/.test(css) && /\.sx-ticket-rows > \.sui-data-card-body \{ display: grid; grid-template-columns: fit-content\(60%\) minmax\(0, 1fr\)/.test(css) && /\.sx-ticket-row \{ display: contents; \}/.test(css));
  check('a ticket\'s values are whole: they wrap, nothing is cut', val.length === 3 && val[0].textContent === long.toUpperCase().replace('Α', 'α') && tk.querySelectorAll('.sx-ticket-row').length === 3 && /\.sx-ticket-row > \.sx-ticket-value \{[^}]*white-space: normal[^}]*overflow-wrap: anywhere/.test(css) && !tk.querySelector('.sx-ticket-row .el:last-child'), val[0] && val[0].textContent);
  check('…it is as tall as its wrapped rows need, and scrolls its rows past the window', parseFloat(tk.style.height) > 150 + 3 * 18 && /\.sx-ticket > \.sx-fit > \.sx-ticket-rows > \.sui-data-card-body \{[^}]*overflow: hidden auto[^}]*scrollbar-gutter: stable/.test(css), tk.style.height);
  [...tk.querySelectorAll('a')].find(x => x.textContent === 'RETUNE').click(); await settle(a, 80);
  check('a signed act is said', signed === 1 && /Retune: Retuned/.test(live.textContent), live.textContent);
  [...da.querySelectorAll('.sx-float a')].find(x => x.textContent === 'DONE').click(); await done1;
  const refused = a.Shell.ticket({ title: 'Send', rows: [['to', '1-61']], verb: 'SEND', sign: async () => { throw new Error('insufficient funds'); } });
  await settle(a, 40);
  [...da.querySelectorAll('.sx-float a')].find(x => x.textContent === 'SEND').click(); await settle(a, 80);
  check('a refused act is said too, in the backend\'s words', /Send refused: insufficient funds/.test(live.textContent), live.textContent);
  da.dispatchEvent(new a.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await refused;

  // the dock
  a.Shell.dock([{ label: 'ORBITAL HYDRO', render: f => f.append(K.L('x')) }, { label: 'INBOX', render() {} }], 0);
  const dock = da.getElementById('sx-dock');
  check('the dock is a named region with tabs', dock.getAttribute('role') === 'complementary' && dock.querySelectorAll('[role=tab]').length === 2 && dock.querySelector('[role=tab]').getAttribute('aria-selected') === 'true' && dock.querySelector('[role=tab]').title === 'ORBITAL HYDRO');
  da.dispatchEvent(new a.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await settle(a, 30);
  check('Escape closes the dock', !da.getElementById('sx-dock'));
  check('W11: the screen narrows beside the dock down to 420 px; under that the dock lies over it, below the window\'s own strip', /top: var\(--sx-dock-top, 34px\)/.test(css) && /setProperty\('--sx-dock-top'/.test((await import('node:fs')).readFileSync(new URL('../../frontend/console/shell.js', import.meta.url), 'utf8')) && /const ROOM_MIN = 420;/.test((await import('node:fs')).readFileSync(new URL('../../frontend/console/shell.js', import.meta.url), 'utf8')) && /#sx-dock \.sui-screen-nav-item \{ max-width: 132px; overflow: hidden; text-overflow: ellipsis/.test(css));

  // "Messages about <object>": the shell's own talk, with no room's wrapper
  {
    let asked = null; a.Shell.messagesDock = o => { asked = o; };
    a.Shell.talk('4-7', '1-194');
    check('talk on a substation opens where it is talked about, its owner as the one to talk to', JSON.stringify(asked) === '{"about":"4-7","playerId":"1-194"}', JSON.stringify(asked));
    a.Shell.talk('10-3'); check('…an owner is optional', JSON.stringify(asked) === '{"about":"10-3"}', JSON.stringify(asked));
    a.Shell.talk('1-88'); check('…a player is still a direct conversation, a planet its own', JSON.stringify(asked) === '{"playerId":"1-88"}');
    a.Shell.talk('2-223'); check('…and a planet its own messages', JSON.stringify(asked) === '{"objectId":"2-223"}');
    delete a.Shell.messagesDock;
    // Escape and the dock: a field elsewhere keeps its own Escape
    a.Shell.dock([{ label: 'INBOX', render() {} }], 0);
    const field = K.input('Find', '', 'vanta').field; da.getElementById('workspace').append(field); field.focus();
    da.dispatchEvent(new a.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await settle(a, 20);
    check('Escape in a screen\'s own field that holds text leaves the dock open', !!da.getElementById('sx-dock'));
    field.value = '';
    da.dispatchEvent(new a.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await settle(a, 20);
    check('…an empty field has nothing to cancel: the dock closes', !da.getElementById('sx-dock'));
    field.blur(); field.remove(); a.Shell.undock();
    check('names can be hidden for the whole Console: your own stays', a.Shell.hideNames() === false && a.Shell.named('Kestrel', '1-88') === 'Kestrel' && (a.localStorage.setItem('structs.console.hide-names', '1'), a.Shell.named('Kestrel', '1-88') === '1-88' && a.Shell.named('You', '1-194', true) === 'You'));
    a.localStorage.removeItem('structs.console.hide-names');
  }

  // a choice kept for the whole Console
  check('Shell.pref keeps a choice and mirrors it on the page', a.Shell.pref('hide-names') === null && a.Shell.pref('hide-names', true) === true && a.Shell.pref('hide-names') === true && da.documentElement.dataset.prefHideNames === 'true'
    && a.Shell.pref('hide-names', false) === false && a.Shell.pref('hide-names') === null && !('prefHideNames' in da.documentElement.dataset));
  a.ConsoleTextSize('large');
  check('the native View ▸ Text Size reaches the page', da.documentElement.dataset.text === 'large' && a.Shell.textSize() === 'large');
  a.Shell.textSize('medium');

  // ── Review round 2 (2026-12-12) ──
  // T-01 → grams (owner 2026-12-18): an α figure, wherever the text came from, is said in grams, and the gram unit never
  // takes a label's capitals (MG would be mg or Mg)
  const ws2 = da.getElementById('workspace');
  const raw = K.L('IT CAN TAKE 9.08Kα MORE, NOT 181.29KΑ'); ws2.append(raw);
  const late = K.L('x'); ws2.append(late); late.textContent = 'swept 4α from 4 players';
  const alert2 = K.failed(new Error('reactor 3-1 is at its stake cap: it can take 9.08Kα more')); ws2.append(alert2);
  await settle(a, 30);
  const marks = n => [...n.querySelectorAll('small.sui-unit.sx-g')].map(x => x.textContent).join(',');
  check('T-01: an α figure inside a capitalised label is said in grams, its unit in its own case-keeping small type', marks(raw) === 'kg,kg' && raw.textContent === 'IT CAN TAKE 9.08kg MORE, NOT 181.29kg' && !/\u03b1|\u0391/.test(raw.textContent) && /\.sui-unit\.sx-g \{ text-transform: none/.test(css), raw.textContent);
  check('T-01: …also when the text is set after the node was built, and in a refusal', marks(late) === 'g' && late.textContent === 'swept 4g from 4 players' && marks(alert2) === 'kg' && /9\.08kg/.test(alert2.textContent), late.textContent + ' | ' + alert2.textContent);
  check('T-01: K.alpha draws one unit, and a name in Greek capitals is left alone', K.alpha(5).querySelectorAll('.sx-g').length === 1 && K.alpha(5).textContent === '5g' && (() => { const n = K.L('ΑΘΗΝΑ'); ws2.append(n); K.keepMarks(n); return n.textContent === 'ΑΘΗΝΑ' && !n.querySelector('.sx-a, .sx-g'); })());
  check('D16: an Alpha amount that rounds to nothing is 0, never -0', K.alpha(-0.0000001).textContent === '0g' && K.alpha(-0).textContent === '0g' && K.alpha(-0.0004).textContent === '-400\u00b5g' && K.alpha(-2.5).textContent === '-2.50g' && K.num(-0.2) === '0' && K.alphaText('-0α').textContent === '0g', [K.alpha(-0.0000001).textContent, K.alpha(-0.0004).textContent, K.alpha(-2.5).textContent, K.alphaText('-0α').textContent].join(' '));
  /* The gram ladder in the kit: µg · mg · g · kg · Mg boundaries, truncated readings, exact spellings, the case kept. */
  {
    const r = (v, o) => K.alphaWord(v, o), u = (v, o) => K.gramsWord(v, o);
    check('grams: the reading ladder at each boundary (truncated, never rounded up; ".00" dropped, "1.20" kept)',
      u(0) === '0g' && u(1) === '1\u00b5g' && u(999) === '999\u00b5g' && u(1000) === '1mg' && u(5460) === '5.46mg' && u(309000) === '309mg' && u(999999) === '999.99mg'
      && u(1e6) === '1g' && u(1.5e6) === '1.50g' && u(999e6) === '999g' && u(999999999) === '999.99g' && u(1e9) === '1kg' && u(1.2e9) === '1.20kg' && u('240430000000') === '240.43kg'
      && u(1e12) === '1Mg' && u('1000000000000000') === '1Gg' && r(1.25) === '1.25g' && r(1250) === '1.25kg' && u(1.5e6, { signed: true }) === '+1.50g' && u(-5e6) === '-5g',
      [u(999999), u(999999999), u(1.2e9), u(1e12)].join(' '));
    check('grams: exact keeps every digit (grouped grams; mg / µg below a gram) and never rounds',
      u('2418250000', { exact: true }) === '2,418.25g' && u(1.2e9, { exact: true }) === '1,200g' && u(250000, { exact: true }) === '250mg' && u(1500, { exact: true }) === '1.5mg' && u(1, { exact: true }) === '1\u00b5g'
      && u('123456789012345678', { exact: true }) === '123,456,789,012.345678g' && r('0.5', { exact: true }) === '500mg' && r(1.15, { exact: true }) === '1.15g' && u(999999, { exact: true }) === '999.999mg',
      [u('2418250000', { exact: true }), u('123456789012345678', { exact: true }), r(1.15, { exact: true })].join(' '));
    const mg = K.L(''); mg.append(K.grams(5000)); const big = K.L(''); big.append(K.grams(5e12));
    check('grams: Mg (megagram) and mg (milligram) keep their case through K.up and the capitalised label',
      mg.querySelector('.sx-g').textContent === 'mg' && big.querySelector('.sx-g').textContent === 'Mg' && K.up('send 5mg and 5Mg and 1.25kg') === 'SEND 5mg AND 5Mg AND 1.25kg' && K.up('SEND 25α TO TERN') === 'SEND 25g TO TERN', K.up('send 5mg and 5Mg and 1.25kg'));
    check('grams: K.alphaText reads a figure in grams or an older α one into the same node', K.alphaText('240.43kg').querySelector('.sx-g').textContent === 'kg' && K.alphaText('3.51Kα').textContent === '3.51kg' && K.alphaText('1,200α').textContent === '1.20kg' && K.alphaText('12\u00b5g').textContent === '12\u00b5g' && !K.alphaText('ONLINE').classList.contains('sx-alpha'));
  }
  // L12 / A2: health says its state by colour and always carries its number
  const full = K.health(3, 3), hurt = K.health(2, 3), bad = K.health(1, 3), none = K.health(null, 3);
  const fill = n => n.querySelector('.sui-progress-bar-fill').style.backgroundColor;
  check('L12: a health bar is coloured by state: whole, damaged, critical', fill(full) === 'var(--accent-primary)' && fill(hurt) === 'var(--text-warning)' && fill(bad) === 'var(--accent-destructive)' && full.dataset.state === 'full' && hurt.dataset.state === 'damaged' && bad.dataset.state === 'critical');
  check('A2: …and always has its number beside it and in its name', /3 OF 3$/.test(full.textContent) && /2 OF 3$/.test(hurt.textContent) && hurt.querySelector('[role=img]').getAttribute('aria-label') === 'Health 2 of 3, damaged' && none.textContent === '—');
  check('L12: a bar drawn with the health token takes the same colours without the room changing', fill(K.bar(100, 'struct-health-bar-health').parentElement || (() => { const w = K.el('div'); w.append(K.bar(100, 'struct-health-bar-health')); return w; })()) === 'var(--accent-primary)' && (() => { const w = K.el('div'); w.append(K.bar(50, 'struct-health-bar-health')); return fill(w); })() === 'var(--text-warning)');
  // A1: a table row's cells carry their column names; a checkbox is not nested in a button
  const tbl = K.table([['NAME', 40], ['ORE', 30], ['STRUCTS', 30]], [['Beverly', '149', '25'], [K.chk('Pick', false), '7', null]], { onRow() {} });
  const [r1, r2] = tbl.querySelectorAll('tbody tr');
  check('A1: a row is named with its column names', r1.getAttribute('aria-label') === 'Beverly, ORE 149, STRUCTS 25' && r1.cells[1].dataset.col === 'ORE' && r1.cells[2].dataset.col === 'STRUCTS');
  check('A1: a row that holds a checkbox is not a button around it', r1.getAttribute('role') === 'button' && !r2.hasAttribute('role') && r2.tabIndex === 0 && !!r2.querySelector('input[type=checkbox]'));
  check('T1: a bare watt pair gets its unit', K.wattsPair('141M/166M') === '141 MW / 166 MW' && K.wattsPair('7k/10k') === '7 KW / 10 KW' && K.wattsPair('900/2K') === '900 W / 2 KW' && K.wattsPair(null) === '—');

  // W13: while the next screen reads the page is empty but for one centred, changing line (never the screen before)
  {
    const b = await boot({ hash: '#armada/roster', rooms: ['armada'], fixtures: ['armada'] }), db = b.document;
    let release = null;
    b.Shell.register('one', { label: 'ONE', subs: [['a', 'A'], ['b', 'B']], render(ctx) {
      if (ctx.sub === 'a') { ctx.host.append(b.Kit.sec('FIRST', b.Kit.L('FIRST SCREEN'))); return; }
      ctx.load(() => new Promise(r => { release = r; }), () => b.Kit.L('SECOND SCREEN'), 'READING B');
    } });
    await go(b, '#one/a'); await settle(b, 40);
    check('W13: a screen that draws at once is shown at once, with nothing kept over it', /FIRST SCREEN/.test(text(b)) && !db.querySelector('.sx-prev') && !db.getElementById('workspace').classList.contains('sx-wait'));
    await go(b, '#one/b'); await settle(b, 40);
    await settle(b, 160);
    const layer = db.querySelector('.sx-prev'), line = layer && layer.querySelector('.sx-wait-line');
    check('W13: while the next tab reads, nothing of the screen before is on show', !!layer && !/FIRST SCREEN/.test(layer.textContent) && !/FIRST SCREEN/.test(db.body.textContent) && db.getElementById('workspace').classList.contains('sx-wait') && !db.getElementById('workspace').contains(layer) && /\.sx-fit\.sx-wait \{ visibility: hidden; \}/.test(css));
    check('W13: …one line in the display face, in a status that says Loading once; the line itself is not read out', !!line && !layer.hidden && line.classList.contains('sui-text-display') && line.getAttribute('aria-hidden') === 'true' && line.textContent.length > 3 && line.textContent === line.textContent.toUpperCase()
      && layer.querySelector('.sx-wait-screen').getAttribute('role') === 'status' && /Loading/.test(layer.querySelector('.sx-sr').textContent) && db.querySelector('.sx-body, #sx-body, [aria-busy="true"]') !== null, line && line.textContent);
    const first = line.textContent; await settle(b, 1250);
    check('W13: …and the line changes while the wait lasts', db.querySelector('.sx-prev .sx-wait-line').textContent !== first, first);
    check('W13: the wait is centred and large by the stylesheet, with no screen dimmed under it', /\.sx-wait-screen \{[^}]*align-items: center[^}]*justify-content: center/.test(css) && !/sx-prev-old|sx-prev-note|sx-prev-dim/.test(css));
    release({}); await settle(b, 40);
    check('W13: when the read lands the new screen takes over', !db.querySelector('.sx-prev') && !db.getElementById('workspace').classList.contains('sx-wait') && /SECOND SCREEN/.test(text(b)));
    // The same screen read again (after an act, or by its own watch) keeps its drawing: no line, no blank
    {
      let n = 0, free = null;
      b.Shell.register('self', { label: 'SELF', subs: [], render(ctx) { n++; if (n === 1) { ctx.host.append(b.Kit.sec('ONE', b.Kit.L('DRAWING ' + n))); b.__again = ctx.refresh; return; } ctx.load(() => new Promise(r => { free = r; }), () => b.Kit.L('DRAWING ' + n), 'READING'); } });
      await go(b, '#self'); await settle(b, 200);
      b.__again(); await settle(b, 200);
      const kept = db.querySelector('.sx-prev');
      check('a screen that reads itself again keeps its last drawing on show, inert, with no wait line', !!kept && kept.classList.contains('sx-prev-same') && /DRAWING 1/.test(kept.textContent) && !kept.querySelector('.sx-wait-line') && kept.hasAttribute('inert') && !kept.hidden);
      free({}); await settle(b, 60);
      check('…and the new drawing takes over when it is ready', !db.querySelector('.sx-prev') && /DRAWING 2/.test(text(b)) && !/DRAWING 1/.test(text(b)));
    }
    // W11: the full Messages page puts the dock away
    b.Shell.register('comms', { label: 'MESSAGES', subs: [], render(ctx) { ctx.host.append(b.Kit.L('THE PAGE')); } });
    b.Shell.dock([{ label: 'PLANET 2-223', render() {} }], 0);
    await go(b, '#one/a'); await settle(b, 30);
    check('W11: the dock stays beside any other screen', !!db.getElementById('sx-dock'));
    await go(b, '#comms'); await settle(b, 30);
    check('W11: …and closes itself when the full Messages page opens', !db.getElementById('sx-dock') && /THE PAGE/.test(text(b)));
    // A3: a float whose opener is gone hands the keys to the screen, never to the page
    await go(b, '#one/a'); await settle(b, 30);
    db.body.focus(); if (db.activeElement && db.activeElement.blur) db.activeElement.blur();
    const f = b.Shell.float({ w: 200, h: 120, label: 'Dossier 2-223', render(fit) { fit.append(b.Kit.L('x')); } });
    await settle(b, 20);
    f.close(); await settle(b, 30);
    check('A3: closing a float opened with nothing focused lands on the screen\'s heading, not the page', db.activeElement !== db.body && /^H[12]$/.test(db.activeElement.tagName), db.activeElement.tagName);
    // W14: a float with more below says so
    check('W14: a float marks its lower edge while there is more below', /\.sx-float\.sx-more-down::after/.test(css) && /classList\.toggle\('sx-more-down'/.test((await import('node:fs')).readFileSync(new URL('../../frontend/console/shell.js', import.meta.url), 'utf8')));
  }
}

// ── Round 3 (2026-12-14) ───────────────────────────────────────────────────────────────────────────────
{
  const fs = await import('node:fs');
  const css3 = fs.readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8'), src3 = fs.readFileSync(new URL('../../frontend/console/shell.js', import.meta.url), 'utf8');
  const r3 = await boot({ hash: '#armada', rooms: ['armada'], fixtures: ['armada'] });
  const K = r3.Kit, d3 = r3.document;
  // Fix first 2: the ticket
  const names = ['Harvest', 'Build', 'Sweep', 'Defend', 'Response', 'Delegation', 'Rebuild losses', 'Damage control', 'Cluster work', 'Cluster sign', 'Queued acts dropped', 'Signs · move 1 · raid proof 1 · 2 signatures'];
  const tk = r3.Shell.ticket({ title: 'Hold all orders', rows: names.map(n => [n, 'HOLDS · 3048 REPLICANTS']), verb: 'HOLD ALL', tone: 'destructive', sign: async () => ({ message: 'held' }) });
  await settle(r3, 160);
  const fl = d3.querySelector('.sx-float'), body = fl.querySelector('.sx-ticket-rows > .sui-data-card-body');
  check('R3 Fix 2: ticket rows are one grid: the label column is sized by its longest label and breaks between words only', /\.sx-ticket-rows > \.sui-data-card-body \{ display: grid; grid-template-columns: fit-content\(60%\) minmax\(0, 1fr\)/.test(css3) && /\.sx-ticket-row > \.sx-ticket-label \{[^}]*overflow-wrap: normal; word-break: keep-all/.test(css3) && !/\.sx-ticket-label \{[^}]*overflow-wrap: (anywhere|break-word)/.test(css3) && /\.sx-ticket-row > \.sp \{ display: none; \}/.test(css3));
  check('R3 Fix 2: every label is whole in the page (twelve rows, the longest realistic names)', body.querySelectorAll('.sx-ticket-row').length === 12 && [...body.querySelectorAll('.sx-ticket-label')].map(l => l.textContent).join('|') === names.map(n => n.toUpperCase()).join('|'));
  check('R3 Fix 2: the rows scroll in a lane of their own; CANCEL and the verb are outside the scroller', /\.sx-ticket > \.sx-fit > \.sx-ticket-rows > \.sui-data-card-body \{[^}]*overflow: hidden auto; scrollbar-gutter: stable/.test(css3) && /\.sx-ticket > \.sx-fit > \.ln, \.sx-ticket > \.sx-fit > \.col \{ flex: none; \}/.test(css3) && !body.contains([...fl.querySelectorAll('a')].find(a => a.textContent === 'HOLD ALL')) && /const grow = \(\) =>/.test(src3));
  [...fl.querySelectorAll('a')].find(a => a.textContent === 'CANCEL').click(); await tk;
  // R4 shared kit: grouped ticket rows (TARGET · PLAN · RACE · COST), a lead above them, an option box, a right in a cell
  {
    const pick = K.col(K.input('Power', 'POWER', '21.6 KW'));
    const g = r3.Shell.ticket({ title: 'Raid Korrin II', label: 'Raid', lead: pick, rows: [['target', 'LORRAINE-HAMILTON\'S PLANET · CINDER WORKS', 'destructive']],
      groups: [['PLAN', [['fleet', 'HIGH ALTITUDE INTERCEPTOR × 3']]], ['RACE', [['their proof', '40–90 S'], ['yours', '18 S', 'primary']]], ['COST', [['charge', 'NO CHARGE']]], ['EMPTY', [null]]],
      verb: 'RAID · 124 ORE', sign: async () => ({ message: 'sent' }) });
    await settle(r3, 120);
    const gf = d3.querySelector('.sx-float.sx-ticket') || d3.querySelector('.sx-float'), lane = gf.querySelector('.sx-ticket-lane');
    check('R4 ticket groups: each group is its own tagged card after the first, in one lane that scrolls; an empty group is left out', !!lane && [...lane.querySelectorAll(':scope > .sx-ticket-rows > .sui-section-tag')].map(t => t.textContent).join('|') === 'RAID KORRIN II|PLAN|RACE|COST' && /\.sx-ticket > \.sx-fit > \.sx-ticket-lane \{[^}]*overflow: hidden auto/.test(css3), lane && lane.textContent);
    check('R4 ticket groups: the lead stands above the cards, its field takes the keys; the dialog is named by label', gf.querySelector('.sx-fit').firstElementChild === pick && pick.classList.contains('sx-ticket-lead') && d3.activeElement === pick.querySelector('input') && gf.getAttribute('aria-label') === 'Raid');
    check('R4 ticket groups: taller than the same ticket ungrouped (its estimate counts every group)', parseFloat(gf.style.height) > 150 + 18 * 4, gf.style.height);
    [...gf.querySelectorAll('a')].find(a => a.textContent === 'CANCEL').click(); await g;
    const two = r3.Shell.ticket({ title: 'A', rows: [['x', '1']], groups: [['B', [['y', '2']]]], gcols: 2, verb: 'GO', sign: async () => ({}) });
    await settle(r3, 60);
    const l2 = d3.querySelector('.sx-float .sx-ticket-lane');
    check('R4 ticket groups: gcols lays the cards across', l2.classList.contains('sx-ticket-cols') && l2.style.gridTemplateColumns === 'repeat(2, minmax(0, 1fr))');
    [...d3.querySelectorAll('.sx-float a')].find(a => a.textContent === 'CANCEL').click(); await two;
    const plain = r3.Shell.ticket({ title: 'Plain', rows: [K.grid(2, K.L('HARVEST'), K.L('BUILD')), ['x', '1']], verb: 'GO', sign: async () => ({}) });
    await settle(r3, 60);
    const pf = d3.querySelector('.sx-float');
    check('R4 ticket: a row may be a node of its own (full width); no groups → no lane, as before', !pf.querySelector('.sx-ticket-lane') && !!pf.querySelector('.sx-ticket-rows > .sui-data-card-body > .sx-grid') && pf.querySelectorAll('.sx-ticket-row').length === 1);
    [...pf.querySelectorAll('a')].find(a => a.textContent === 'CANCEL').click(); await plain;
    let ran = 0;
    const o = K.opt('CHEAPER · MOVE TO VANTA YARD STATION', '691 KW EACH · NO NEW POWER', ['ASK · MOVE', () => { ran++; }]);
    check('R4 K.opt: name, what it costs, then the act on a line of its own; the text wraps', o.classList.contains('sx-opt') && o.children.length === 3 && o.lastElementChild.classList.contains('sx-opt-act') && o.lastElementChild.textContent === 'ASK · MOVE' && /\.bx\.sx-opt > \.sx-opt-text \{ white-space: normal/.test(css3));
    o.querySelector('a').click(); await settle(r3, 10);
    check('R4 K.opt: its act runs', ran === 1);
    let got = null;
    const t1 = K.tick(false, 'RAID · TERN', v => { got = v; }, true), t2 = K.tick(true, 'BUILD · BY RANK');
    const i1 = t1.querySelector('input'); i1.checked = true; i1.dispatchEvent(new r3.Event('change'));
    check('R4 K.tick: a half-size checkbox named for its cell; a held one keeps its drawn state and reports the press; no act → shut', t1.classList.contains('sx-tick') && i1.getAttribute('aria-label') === 'RAID · TERN' && got === true && i1.checked === false && t2.querySelector('input').disabled && t2.querySelector('input').checked);
    const acts = K.objActs([{ label: 'SUBMIT NOW', act: () => {} }, { label: 'DROP', tone: 'destructive', apart: true, act: () => {} }, { label: 'FIRST', act: () => {} }, { label: 'MOVE', shut: 'NOT YOURS' }]);
    const bs = [...acts.querySelectorAll('.sui-screen-btn')].map(b => b.textContent);
    check('R4 K.objActs: an act marked apart stands at the far end after the reasons, never in the group; the first open act stays primary', bs.join('|') === 'SUBMIT NOW|FIRST|MOVE|DROP' && acts.querySelector('.sx-objacts-loss').textContent === 'DROP' && acts.querySelector('.sui-mod-primary').textContent === 'SUBMIT NOW', bs.join('|'));
    { let amt = '5';
      const vf = K.input('Amount', 'AMOUNT', amt, v => { amt = v; });
      const vt = r3.Shell.ticket({ title: 'Send', rows: [['amount', vf]], verbOf: () => 'SEND ' + amt + ' ALPHA TO TERN', verb: 'SEND', sign: async () => ({}) });
      await settle(r3, 30);
      const vfl = d3.querySelector('.sx-float'), commit = () => [...vfl.querySelectorAll('.sui-screen-btn')].at(-1).textContent;
      const before = commit(); vf.field.value = '12'; vf.field.dispatchEvent(new r3.Event('input', { bubbles: true })); await settle(r3, 10);
      check('R4 ticket verbOf: the commit carries the plan and follows the fields', before === 'SEND 5 ALPHA TO TERN' && commit() === 'SEND 12 ALPHA TO TERN', before + ' / ' + commit());
      [...vfl.querySelectorAll('a')].find(a => a.textContent === 'CANCEL').click(); await vt; }
    { const kt = r3.Shell.ticket({ title: 'Cancel build', rows: [['x', '1']], cancel: 'KEEP BUILDING', verb: 'CANCEL BUILD', tone: 'destructive', sign: async () => ({}) });
      await settle(r3, 30);
      const keep = [...d3.querySelectorAll('.sx-float a')].find(a => a.textContent === 'KEEP BUILDING');
      check('R4 ticket cancel: the dismiss link takes the words it is given', !!keep);
      keep.click(); await kt; }
    check('R4 kit.css: a card in the enemy theme wears the enemy tag', /\.sui-theme-enemy \.sui-section-tag \{ background-color: var\(--surface-enemy-inverted\); color: var\(--text-enemy-inverted\); \}/.test(css3));
    { const rr = K.radios('r4', [['a', 'AIR'], ['l', 'LAND', { disabled: true }], ['w', 'WATER']], 'a');
      check('R4 K.radios: an entry can be drawn shut; the rest as before', rr.length === 3 && rr[1].querySelector('input').disabled && !rr[0].querySelector('input').disabled && rr[0].querySelector('input').checked && rr[1].querySelector('label').textContent === 'LAND'); }
    check('R4 K.raidTone: by whose side won', K.raidTone('raidSuccessful', 'attacker') === 'primary' && K.raidTone('raidSuccessful', 'defender') === 'destructive' && K.raidTone('attackerDefeated', 'defender') === 'primary' && K.raidTone('attackerDefeated', 'attacker') === 'destructive' && K.raidTone('attackerRetreated', 'attacker') === '' && K.raidTone('raidSuccessful', 'both') === '');
  }
  // focus goes back to what was pressed, even when the browser gave it no focus (WebKit)
  const opener = K.btn('OPEN IT', 'primary', () => r3.Shell.float({ w: 200, h: 100, render(fit) { fit.append(K.L('X')); } }));
  d3.getElementById('workspace').append(opener);
  d3.body.focus(); if (d3.activeElement && d3.activeElement.blur) d3.activeElement.blur();
  opener.dispatchEvent(new r3.MouseEvent('mousedown', { bubbles: true })); opener.click(); await settle(r3, 30);
  d3.dispatchEvent(new r3.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await settle(r3, 30);
  check('R3 §6: Escape hands the keys back to the control that opened the float, focused or only pressed', d3.activeElement === opener, d3.activeElement && d3.activeElement.textContent);
  const al = d3.getElementById('sx-alerts');
  d3.activeElement.blur(); r3.Shell.needs(); await settle(r3, 40);
  d3.dispatchEvent(new r3.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await settle(r3, 30);
  check('R3 §6: Escape from the needs-you panel puts the keys on its icon, not on Messages', d3.activeElement === al, d3.activeElement && d3.activeElement.id);
  // skip link
  const skip = d3.querySelector('#sx-root > a.sx-skip');
  skip.click();
  check('R3 §6: a skip link is the first control of the window and lands on the screen\'s heading', !!skip && d3.getElementById('sx-root').firstElementChild === skip && /^H[12]$/.test(d3.activeElement.tagName) && /\.sx-skip \{[^}]*transform: translateY\(-300%\)/.test(css3) && /\.sx-skip:focus[^{]*\{ transform: none; \}/.test(css3));
  // the query on a route
  let seen = null;
  r3.Shell.register('probe', { label: 'PROBE', subs: [['one', 'ONE']], render(ctx) { seen = { rest: ctx.rest.slice(), query: ctx.query }; ctx.host.append(K.L('PROBE')); } });
  await go(r3, '#probe/one/allocate/4-1?need=10300&for=1-4384');
  check('R3 W1: a route\'s query is not part of its path; screens get it as ctx.query', seen && seen.rest.join('/') === 'allocate/4-1' && seen.query.need === '10300' && seen.query.for === '1-4384', JSON.stringify(seen));
  // kit helpers
  let pressed = -1;
  const t = K.table([['WHO', 40], ['ORE', 20]], [['LORRAINE-HAMILTON', '149'], ['BOLO', '2']], { onRow: i => { pressed = i; }, rowDoor: true, rowName: r => 'Open ' + r[0], on: 1 });
  const trs = [...t.querySelectorAll('tbody tr')], door = trs[0].querySelector('th > a.sx-row-door');
  check('R3 §6 K.rowDoor: the button is in the first cell; the row keeps its role, takes no tab stop and no name of its own', !!door && door.getAttribute('role') === 'button' && door.getAttribute('aria-label') === 'Open LORRAINE-HAMILTON' && !trs[0].hasAttribute('role') && !trs[0].hasAttribute('tabindex') && !trs[0].hasAttribute('aria-label') && trs[1].querySelector('.sx-row-door').getAttribute('aria-current') === 'true' && trs[1].classList.contains('sx-on'));
  door.click(); const viaDoor = pressed; pressed = -1; trs[1].cells[1].click();
  check('R3 §6 K.rowDoor: the button acts, and a press anywhere on the row still does', viaDoor === 0 && pressed === 1);
  const own = K.table([['WHO', 40]], [[K.rowDoor('TREVOR-ALLEN', () => {}, 'Open Trevor-Allen')]], { onRow: () => {} });
  check('R3 §6 K.rowDoor: a first cell that already holds one is left as it is', own.querySelectorAll('.sx-row-door').length === 1 && !own.querySelector('tbody tr').hasAttribute('role'));
  const old = K.table([['WHO', 40]], [['A']], { onRow: () => {} });
  check('R3: a table without rowDoor is as it was', old.querySelector('tbody tr').getAttribute('role') === 'button');
  const lv = K.lv('READINESS', 'BLIND · NO ANSWER IN WATER, LAND, AIR, SPACE', 'warning');
  check('R3 §4 K.lv: label over value, both whole', lv.className === 'sx-lv' && lv.children[0].textContent === 'READINESS' && lv.children[1].textContent === 'BLIND · NO ANSWER IN WATER, LAND, AIR, SPACE' && !lv.querySelector('.el') && /\.sx-lv > \.sx-lv-k \{ overflow-wrap: normal; word-break: keep-all/.test(css3) && K.lvs([['A', '1'], null, ['B', '2']]).children.length === 2);
  const host = d3.getElementById('workspace'), g = K.L('우주상사 · BUROCRACIA GALÁCTICA · SN CORP 242α');
  host.append(g); await settle(r3, 30);
  const wides = [...g.querySelectorAll('.sx-wide')].map(n => n.textContent);
  // G4 (real-app round 1): an accented letter has a plain one, so it is written plain (GALACTICA); only Hangul is set apart.
  check('R3 §4 + G4: letters the pixel face lacks are set in a readable face, a word at a time, by the kit itself; an accent is written plain', wides.join('|') === '우주상사' && g.textContent === '우주상사 · BUROCRACIA GALACTICA · SN CORP 242g' && g.querySelector('.sx-g').textContent === 'g' && /\.sx-wide \{[^}]*font-size: 1\.5em/.test(css3) && K.nm('Ёж').querySelector('.sx-wide').textContent === 'Ёж', wides.join('|'));
  check('R3: K.agoWords', K.agoWords(Date.now() - 5000) === 'JUST NOW' && K.agoWords(Date.now() - 20 * 60000) === '20 MIN AGO' && K.agoWords(0) === '—');
  const names3 = { '1-1985': { name: 'Cheryl-Ashworth' }, '5-50753': { type: 'Tank' }, '5-50834': { type: 'High Altitude Interceptor' }, '2-111085': { owner: '1-303', owner_name: 'Trendy' }, '9-194': { owner: '1-194', owner_name: 'Marklifer' } };
  const s1 = K.sentence('Defend 1-1985: set 5-50753 → 5-50834 (additional counter mass)', null, names3), s2 = K.sentence('1-2155 recalled from 2-111085 · fleet 9-194 · swept 7α from 7 player(s)', null, names3);
  check('R3 T1/T2 K.sentence: a record line says every id by name (struct by type with its id, planet and fleet by owner)', s1.textContent === 'Defend CHERYL-ASHWORTH: set TANK 5-50753 → HIGH ALTITUDE INTERCEPTOR 5-50834 (additional counter mass)' && /1-1985/.test(s1.title) && s1.classList.contains('sui-text-label') && /TRENDY'S PLANET/.test(s2.textContent) && /MARKLIFER'S FLEET/.test(s2.textContent) && /7 players/.test(s2.textContent) && !!s2.querySelector('.sx-alpha'), s1.textContent + ' ‖ ' + s2.textContent);
  // the dock
  r3.Shell.dock([{ label: '#ORBITAL H…', name: '#ORBITAL HYDRO', render(fit) { fit.append(K.L('ROOM')); } }], 0);
  const tab = d3.querySelector('#sx-dock [role=tab]');
  check('R3 W9: a dock tab is called by its whole name (title and spoken name), whatever its face is cut to', tab.getAttribute('aria-label') === '#ORBITAL HYDRO' && tab.title === '#ORBITAL HYDRO');
  check('R3 W9: beside the dock the screen keeps a layout width of its own and scrolls; the dock never folds it', /#sx-frame\.sx-docked #workspace \{ min-width: 520px; \}/.test(css3) && /#sx-frame\.sx-docked #sx-main \.sx-body \{ overflow: auto; \}/.test(css3) && /classList\.toggle\('sx-docked', !!state\.dock && !frame\.classList\.contains\('sx-narrow'\)\)/.test(src3) && d3.getElementById('sx-frame').classList.contains('sx-docked'));
  r3.Shell.undock();
  check('R3: the frame is itself again once the dock is put away', !d3.getElementById('sx-frame').classList.contains('sx-docked'));
  // M1: one struct, through the ticket
  const sw = r3.Shell.structSwitch({ id: '5-2300', type: 'Planetary Defense Cannon', owner: '1-194', online: true });
  await settle(r3, 60);
  const st = d3.querySelector('.sx-float');
  check('R3 M1: one struct is switched off through a ticket that says what changes', /DEACTIVATE/.test(st.textContent) && /STRUCTPLANETARY DEFENSE CANNON/.test(st.textContent) && /NOWONLINE/.test(st.textContent) && /AFTEROFFLINE/.test(st.textContent) && /SPENDS CHARGENO/.test(st.textContent) && r3.__CALLS__.filter(c => c.command === 'mcp_struct_act').length === 0, st.textContent);
  [...st.querySelectorAll('a')].find(a => a.textContent === 'CANCEL').click();
  check('R3 M1: cancelled, nothing was sent', (await sw) === false && r3.__CALLS__.filter(c => c.command === 'mcp_struct_act').length === 0);
  check('R3 Fix 6: the same screen read again keeps its place on the page', /const keepTop = again \? main\.body\.scrollTop : 0;/.test(src3));
}

/* R10G: an object handed over from OUTSIDE the Console (#lab/dossier/<id>, #@<id>: the map window, ⌘K over the game,
   Comms, notifications) opens in its home room by kind; a press inside the Console still opens it in place. */
{
  const h = await boot({ hash: '#settings/status', rooms: ['armada', 'energy', 'guild', 'system'], extra: ['frontend/console/dossier.js', 'frontend/console/needs.js'], fixtures: ['shared', 'armada', 'energy', 'guild', 'system'],
    fix: { mcp_object_records: a => ({ records: (a.ids || []).map(id => (id === '1-61' ? { id, record: { Player: { id, guildId: '0-1' } } } : id === '1-88' ? { id, record: { Player: { id, guildId: '0-7' } } } : { id, error: 'object not found', absent: true })) }),
      mcp_roster: { rows: [{ player_id: '1-194', role: 'primary', name: 'You' }, { player_id: '1-271', role: 'raider', index: 1, name: 'Vanta-001' }] } } });
  await settle(h, 1700);
  const arrive = async (hash, ms = 300) => { h.location.hash = hash; await settle(h, ms); return h.location.hash.split('?')[0]; };
  check('R10G from outside: a planet opens in ARMADA, not over the room last shown', (await arrive('#lab/dossier/2-8840')) === '#armada/@2-8840', h.location.hash);
  check('R10G from outside: a fleet and a struct open in ARMADA', (await arrive('#lab/dossier/9-88')) === '#armada/@9-88' && (await arrive('#@5-41')) === '#armada/@5-41', h.location.hash);
  check('R10G from outside: a substation, an allocation, an offer, a rental and a reactor open in ENERGY', (await arrive('#lab/dossier/4-12')) === '#energy/stations/@4-12' && (await arrive('#lab/dossier/6-3')) === '#energy/allocations/@6-3'
    && (await arrive('#lab/dossier/10-2')) === '#energy/market/@10-2' && (await arrive('#lab/dossier/11-7')) === '#energy/offers/@11-7' && (await arrive('#lab/dossier/3-1')) === '#energy/power/@3-1', h.location.hash);
  check('R10G from outside: a rival opens in ARMADA ▸ TARGETS, a view kept', (await arrive('#lab/dossier/1-88/awards', 500)) === '#armada/targets/@1-88/awards', h.location.hash);
  check('R10G from outside: a guild-mate opens in GUILD ▸ MEMBERS', (await arrive('#lab/dossier/1-61', 500)) === '#guild/members/@1-61', h.location.hash);
  check('R10G from outside: you and your replicant open in ARMADA ▸ ROSTER', (await arrive('#lab/dossier', 500)) === '#armada/roster/@me' || /^#armada\/roster\/@1-194/.test(h.location.hash), h.location.hash);
  check('R10G …and your replicant', (await arrive('#lab/dossier/1-271', 500)) === '#armada/roster/@1-271', h.location.hash);
  check('R10G from outside: another guild opens in GUILD ▸ DIPLOMACY, your own in the Guild room', (await arrive('#lab/dossier/0-7', 500)) === '#guild/diplomacy/@0-7' && (await arrive('#lab/dossier/0-1', 500)) === '#guild/@0-1', h.location.hash);
  await arrive('#energy/power', 300);
  h.document.body.click();
  check('R10G inside: a press in this window opens the object in place, over the room in front', (await arrive('#lab/dossier/2-8840')) === '#energy/power/@2-8840', h.location.hash);
}

/* F11: no Dossier→page flip. While a handed-over object's home is read, the screen on show stays (a cold start draws
   nothing); the page then mounts ONCE, in its home room. Never a lab/intel screen, never the object over another room. */
{
  const slow = { mcp_object_records: a => new Promise(r => setTimeout(() => r({ records: (a.ids || []).map(id => (id === '1-61' ? { id, record: { Player: { id, guildId: '0-1' } } } : { id, error: 'object not found', absent: true })) }), 400)),
    mcp_roster: { rows: [{ player_id: '1-194', role: 'primary', name: 'You' }] } };
  const watch = h => { const seen = [], ws = h.document.getElementById('workspace');
    const snap = () => { const h1 = ws.querySelector('h1'), t = (h1 ? h1.textContent : '') + '|' + h.location.hash.split('?')[0]; if (seen[seen.length - 1] !== t) seen.push(t); };
    new h.MutationObserver(snap).observe(ws, { childList: true, subtree: true }); snap(); return seen; };
  for (const start of ['#settings/status', null]) {
    const h = await boot({ hash: start || '#lab/dossier/1-61', rooms: ['armada', 'energy', 'guild', 'system'], extra: ['frontend/console/dossier.js', 'frontend/console/needs.js'], fixtures: ['shared', 'armada', 'energy', 'guild', 'system'], fix: slow });
    const seen = watch(h);
    if (start) { await settle(h, 1200); seen.length = 0; seen.push('System|' + start); h.location.hash = '#lab/dossier/1-61'; }
    await settle(h, 1500);
    const screens = seen.filter(x => x.split('|')[0]);
    check('F11 ' + (start ? 'from a screen on show' : 'on a cold start') + ': the handed-over page mounts once, in its home room, with nothing between',
      screens.filter(x => !x.startsWith('System|')).every(x => x === 'Guild|#guild/members/@1-61') && screens.some(x => x === 'Guild|#guild/members/@1-61')
        && !seen.some(x => /^(Intel|Lab|Armada|Energy)\|/.test(x) || /#lab\/.*@|#settings\/status\/@/.test(x)) && (start ? seen[0] === 'System|' + start : true), seen.join('  ·  '));
  }
}

done();
