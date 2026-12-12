// ⌘K, what the menu holds: the rows for what is typed, the verbs of each object
// kind, people, and where every row leads. The list is one (console/menu.js),
// so it is checked here once, as the window over the game draws it; how each
// host carries a pick is in palette.test.mjs (over the game) and
// sx-menu.test.mjs (in the Console).
//
//   node scripts/harness-tests/commandk.test.mjs
import { overlay, read, settle, check, done } from './_menu.mjs';

const m = await overlay();
const { w, d } = m;
const M = w.ConsoleMenu;
const routes = () => m.rows().map(r => r.dataset.route || '');
const row = name => m.rows().find(r => r.querySelector('.sx-name').textContent === name);
const desc = name => { const r = row(name); return r ? r.children[2].textContent : null; };
const all = new Set();
const note = () => routes().filter(Boolean).forEach(r => all.add(r));

// ── Just opened ──────────────────────────────────────────────────────────────
check('NEXT: what needs you, each with its reason', desc('Raid on 2-223') === 'Kestrel · shield 62%' && desc('North Ring is dark') === '3 members offline');
check('…leading where it is fixed: the map for a raid, the station for a dark one', row('Raid on 2-223').dataset.route === 'map/2-223' && row('North Ring is dark').dataset.route === 'energy/grid/4-17');
check('ROOMS: the seven rooms in rail order, each with what is in it', m.names().filter(n => /^Open (Armada|Energy|Guild|Work|Intel|Decks|Sim|System)$/.test(n)).join(' ') === 'Open Armada Open Energy Open Guild Open Work Open Intel Open Sim Open System'
  && desc('Open Energy') === 'Power, grid, market, offers, vault');
check('…by the route roots the app opens', ['armada', 'energy', 'guild', 'cluster', 'lab', 'sim', 'settings'].every(r => routes().includes(r)));
check('Decks is gone from the menu: no row names it or opens it', !m.names().some(n => /\bdecks?\b/i.test(n)) && !routes().some(r => /^#?decks(\/|$)/.test(r)));
check('MESSAGES: the room with its unread count, and a new message', desc('Open Messages') === '3 unread' && row('Message a player').dataset.route === 'comms/inbox/new');
check('MAPS: your planet, the raid on you, the Simulator', row('Open 2-223').dataset.route === 'map/2-223' && desc('Open 2-223') === 'Your planet' && desc('Watch 2-223') === 'Raided · Kestrel' && row('Open the Simulator').dataset.route === 'sim');
check('…only live raids on you: not yours on others, not finished ones', !row('Watch 2-4410') && !row('Watch 2-500'));
check('the first row is selected', m.rows()[0].classList.contains('sx-on') && m.rows()[0].getAttribute('aria-selected') === 'true' && m.rows().filter(r => r.classList.contains('sx-on')).length === 1);
note();

// ── Nothing needs you ────────────────────────────────────────────────────────
{
  const calm = await overlay({ fix: { mcp_needs_you: { count: 0, rows: [], status: [] }, mcp_raids: { raids: [] }, mcp_roster: { rows: [] }, matrix_unread: { count: 0 } } });
  check('with nothing waiting NEXT says so, and the parts that are absent are left out', calm.names()[0] === 'Now' && calm.rows()[0].children[2].textContent === 'Nothing needs you'
    && !calm.names().some(n => /^(Watch|Open 2-)/.test(n)) && calm.rows().find(r => r.textContent.startsWith('Open Messages')).children[2].textContent === '');
  const dead = await overlay({ fix: { mcp_needs_you: () => { throw new Error('x'); }, mcp_raids: () => { throw new Error('x'); }, mcp_roster: () => { throw new Error('x'); }, matrix_unread: () => { throw new Error('x'); } } });
  check('a read that fails leaves its rows out; the rooms are still there', dead.names().includes('Open Armada') && dead.names().includes('Open the Simulator') && !/x/.test(dead.rows()[0].children[2].textContent));
}

// ── Pinned ───────────────────────────────────────────────────────────────────
check('PINNED always holds Stand down, first', m.groups().join(' ') === 'NEXT PINNED ROOMS MESSAGES MAPS' && row('Stand down').dataset.route === 'armada/orders/standdown' && row('Stand down').lastChild.textContent === '⌥1');
M.pin('Hold Harvest', '150 replicants', '#armada/orders/harvest'); M.pin('Raid targets', '', 'armada/orders/targets');
await m.type('');
check('…then the rows the player kept, by ⌥ number', row('Hold Harvest').dataset.route === 'armada/orders/harvest' && row('Hold Harvest').lastChild.textContent === '⌥2' && row('Raid targets').lastChild.textContent === '⌥3');
check('…kept where the Console and the game window both read them', JSON.parse(w.localStorage.getItem('structs.menu.pinned')).length === 2);
m.reset(); await m.key({ key: '3', code: 'Digit3', altKey: true });
check('⌥3 runs the third pin', m.calls('open_console_window')[0]?.args.route === 'armada/orders/targets');
M.pin('Hold Harvest', 'again', 'armada/orders/harvest');
check('pinning the same route twice keeps one', M.pins().filter(p => p.route === 'armada/orders/harvest').length === 1);
M.unpin('armada/orders/harvest'); M.unpin('#armada/orders/targets');
check('a pin can be dropped', M.pins().length === 0);
w.localStorage.setItem('structs.menu.pinned', '{not json');
check('a damaged pin list reads as none', M.pins().length === 0);
note();

// ── Typing a word: rooms and their tabs ──────────────────────────────────────
await m.type('gri');
check('typing a tab\'s name finds it inside its room', m.names().join(' | ') === 'Open Energy ▸ Grid' && routes()[0] === 'energy/grid', m.names().join(' | '));
await m.type('record');
check('…in any room', row('Open Intel ▸ Record')?.dataset.route === 'lab/record');
await m.type('energy');
check('typing a room\'s name gives the room, then its tabs', m.names().slice(0, 3).join(' | ') === 'Open Energy | Open Energy ▸ Power | Open Energy ▸ Grid', m.names().join(' | '));
note();
await m.type('people');
check('Messages has tabs too', row('Open Messages ▸ People')?.dataset.route === 'comms/people');
note();
for (const room of M.ROOMS) for (const [sid] of room.subs) all.add(room.id + '/' + sid);
for (const sid of ['inbox', 'people', 'search', 'identity']) all.add('comms/' + sid);
all.add('comms');
await m.type('qqqq zzz');
check('nothing by that name says so', m.rows().length === 0 && /NOTHING BY THAT NAME/.test(d.querySelector('[role=listbox]').textContent));

// ── Typing an id: the object first, with its verbs by kind ───────────────────
const KINDS = {
  '2-8812': ['Planet', ['Watch on the map|map/2-8812', 'Open its room|comms/object/2-8812', 'Raid history|lab/history/raid/2-8812']],
  '1-3021': ['Player', ['Message|comms/dm/1-3021', 'Service record|lab/record/1-3021']],
  '0-12': ['Guild', ['Members|guild/members/0-12', 'Diplomacy|guild/diplomacy/0-12']],
  '4-17': ['Substation', ['Open on the grid|energy/grid/4-17']],
  '5-812': ['Struct', []],
  '9-88': ['Fleet', ['Watch on the map|map/9-88', 'Open its room|comms/object/9-88']],
  '3-2': ['Reactor', []],
  '10-3': ['Provider', ['Open the offer|energy/market/10-3']],
  '11-9': ['Agreement', ['Open the agreement|energy/offers/11-9']],
};
for (const [id, [kind, verbs]] of Object.entries(KINDS)) {
  await m.type(id);
  const rows = m.rows().filter(r => r.previousElementSibling && true).slice(0, 1 + verbs.length);
  const head = m.rows()[0];
  const got = m.rows().slice(1, 1 + verbs.length).map(r => r.querySelector('.sx-name').textContent + '|' + r.dataset.route);
  check(id + ': ' + kind + ' first, opening its dossier' + (verbs.length ? ', then ' + verbs.length + ' verb(s)' : ''), head.querySelector('.sx-name').textContent === id && head.children[2].textContent === kind
    && head.dataset.route === 'lab/lookup/object/' + id && JSON.stringify(got) === JSON.stringify(verbs) && m.rows().slice(1, 1 + verbs.length).every(r => r.classList.contains('sx-in')), JSON.stringify(got));
  note();
}
await m.type('2-8812');
m.reset(); await m.key({ key: '1', code: 'Digit1', altKey: true });
check('⌥1 runs an object\'s first verb', m.calls('open_console_window')[0]?.args.route === 'map/2-8812');
await m.type('2-8812'); m.reset();
await m.key({ key: 'ArrowDown' }); await m.key({ key: 'ArrowDown' });
check('the arrows move the selection', m.rows()[2].classList.contains('sx-on') && m.rows().filter(r => r.classList.contains('sx-on')).length === 1);
await m.key({ key: 'Enter' });
check('…and Enter runs the selected row', m.calls('open_console_window')[0]?.args.route === 'comms/object/2-8812');
await m.type('2-8812'); m.reset(); m.rows()[1].click(); await settle(w);
check('a click runs a row too', m.calls('open_console_window')[0]?.args.route === 'map/2-8812');
for (const bad of ['7-1', '2-', '2-12345678901', '1-195x', 'x2-8812']) {
  await m.type(bad);
  check('`' + bad + '` is not an object', !routes().some(r => r.startsWith('lab/lookup/object/')));
}
await m.type('1-195');
check('an id is matched whole: 1-195 never offers 1-1950', routes()[0] === 'lab/lookup/object/1-195' && !routes().some(r => r.includes('1-1950')) && m.calls('mcp_player_search').every(c => c.args.query !== '1-195'));

// ── Typing a name: people ────────────────────────────────────────────────────
m.reset();
await m.type('ash');
check('a name is looked up once, after a pause', m.calls('mcp_player_search').length === 1 && m.calls('mcp_player_search')[0].args.query === 'ash');
check('PEOPLE: name and id, guild at the right, opening the dossier', row('Asher 1-3021')?.dataset.route === 'lab/lookup/object/1-3021' && desc('Asher 1-3021') === 'Tidewright');
const first = m.rows().findIndex(r => r.querySelector('.sx-name').textContent === 'Asher 1-3021');
check('…the first person with what you can do: message, the planet on the map', m.rows()[first + 1].dataset.route === 'comms/dm/1-3021' && m.rows()[first + 2].dataset.route === 'map/2-8812' && m.rows()[first + 1].classList.contains('sx-in'));
note();
m.reset(); await m.type('a');
check('one letter is not looked up', m.calls('mcp_player_search').length === 0);
await m.type('zzz');
check('no one by that name: no PEOPLE rows', !m.groups().includes('PEOPLE'));
{
  const slow = await overlay({ fix: { mcp_player_search: () => { throw new Error('directory down'); } } });
  await slow.type('ash');
  check('a search that fails shows nothing and breaks nothing', !slow.groups().includes('PEOPLE') && !/directory down/.test(slow.d.body.textContent));
}

// ── Where a need is fixed ────────────────────────────────────────────────────
const need = (kind, extra) => M.needRoute(Object.assign({ kind, room: 'military' }, extra));
check('each kind of need has its screen', need('raid_on_us') === 'armada/raids' && need('response') === 'armada/raids' && need('unguarded') === 'armada/orders/defend' && need('raid_advise') === 'armada/raids'
  && need('agent') === 'settings/status/agents' && need('join') === 'guild/members' && need('dark') === 'energy/grid' && need('rally') === 'guild/command' && need('war_plan') === 'guild/command');
check('…a rally on a planet is the map; a row with its own route keeps it; an unknown kind opens its room', need('rally', { plan: { act: 'map', args: { planet: '2-9' } } }) === 'map/2-9'
  && need('x', { route: '#cluster/engine' }) === 'cluster/engine' && need('new_kind', { room: 'industry' }) === 'energy' && need('new_kind', { room: '?' }) === 'armada');
['armada/raids', 'armada/orders/defend', 'settings/status/agents', 'guild/members', 'energy/grid', 'guild/command', 'map/2-9'].forEach(r => all.add(r));

// ── Every row leads somewhere the app accepts ────────────────────────────────
{
  const rs = read('src-tauri/src/mcp/command_windows.rs');
  const body = /fn every_menu_pick_is_a_console_route\(\) \{([\s\S]*?)\n    \}/.exec(rs);
  const pinned = new Set([...(body ? body[1] : '').matchAll(/"([^"]+)"/g)].map(x => x[1]));
  const shape = r => r.replace(/\b(\d{1,2})-\d+\b/g, '$1-N');
  const known = new Set([...pinned].map(shape));
  const missing = [...all].filter(r => !known.has(shape(r)));
  check('every route the menu produced is in Rust\'s test of accepted routes (' + all.size + ' routes)', !!body && all.size > 60 && missing.length === 0, missing.join(' '));
}
check('the menu itself asked for nothing that signs or writes', [...new Set(w.__CALLS__.map(c => c.command))].every(c => ['mcp_needs_you', 'mcp_roster', 'mcp_raids', 'matrix_unread', 'mcp_player_search', 'open_console_window', 'mcp_palette_overlay'].includes(c)), [...new Set(w.__CALLS__.map(c => c.command))].join(' '));
done();
