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
check('NEXT: what needs you, each with its reason', desc('Raid on Oymop Major') === 'Kestrel · shield 62%' && desc('North Ring is dark') === '3 members offline');
check('…leading where it is fixed: the map for a raid, the station for a dark one', row('Raid on Oymop Major').dataset.route === 'map/2-223' && row('North Ring is dark').dataset.route === 'energy/stations/4-17');
check('OPEN: the areas in rail order, each with the screens it really has', m.names().filter(n => /^Open (Armada|Energy|You|Guild|Work|Intel|Decks|Sim|System)$/.test(n)).join(' ') === 'Open Armada Open Energy Open You Open Guild Open Work Open Intel Open Sim Open System'
  && desc('Open Energy') === 'Network, Capacity, Stations, Market' && desc('Open You') === 'Balances, Send, History');
check('no row promises a screen that does not exist: what an area holds is its own tabs', desc('Open Sim') === 'Challenges, Record' && M.ROOMS.every(r => !('about' in r)));
check('…by the route roots the app opens', ['command', 'armada', 'war', 'energy', 'you', 'guild', 'cluster', 'lab', 'sim', 'settings'].every(r => routes().includes(r)));
check('Decks is gone from the menu: no row names it or opens it', !m.names().some(n => /\bdecks?\b/i.test(n)) && !routes().some(r => /^#?decks(\/|$)/.test(r)));
check('MESSAGES: the room with its unread count, and a new message', desc('Open Messages') === '3 unread' && row('Message a player').dataset.route === 'comms/inbox/new');
check('MAPS: your planet, the raid on you, the Simulator', row('Open Oymop Major').dataset.route === 'map/2-223' && desc('Open Oymop Major') === 'Your planet · 2-223' && desc('Watch Oymop Major') === 'Raided · Kestrel · 2-223' && row('Open the Simulator').dataset.route === 'sim');
check('…only live raids on you: not yours on others, not finished ones', !row('Watch 2-4410') && !row('Watch 2-500'));
check('the first row is selected', m.rows()[0].classList.contains('sx-on') && m.rows()[0].getAttribute('aria-selected') === 'true' && m.rows().filter(r => r.classList.contains('sx-on')).length === 1);
note();

// ── Nothing needs you ────────────────────────────────────────────────────────
{
  const calm = await overlay({ fix: { mcp_needs_you: { count: 0, rows: [], status: [] }, mcp_raids: { raids: [] }, mcp_roster: { rows: [] }, matrix_unread: { count: 0 } } });
  check('with nothing waiting the first row says so, and the parts that are absent are left out', calm.names()[0] === 'Nothing needs you' && calm.groups()[0] === 'NEEDS YOU'
    && !calm.names().some(n => /^(Watch|Open 2-)/.test(n)) && calm.rows().find(r => r.textContent.startsWith('Open Messages')).children[2].textContent === '');
  const dead = await overlay({ fix: { mcp_needs_you: () => { throw new Error('x'); }, mcp_raids: () => { throw new Error('x'); }, mcp_roster: () => { throw new Error('x'); }, matrix_unread: () => { throw new Error('x'); } } });
  check('a read that fails leaves its rows out; the rooms are still there', dead.names().includes('Open Armada') && dead.names().includes('Open the Simulator') && !/x/.test(dead.rows()[0].children[2].textContent));
}

// ── Pinned ───────────────────────────────────────────────────────────────────
check('PINNED always holds Stand down, first', m.groups().join(' ') === 'NEEDS YOU PINNED OPEN MESSAGES MAPS' && row('Stand down').dataset.route === 'armada/orders/standdown' && row('Stand down').lastChild.textContent === '⌥1');
M.pin('Hold Harvest', '150 replicants', '#armada/orders/harvest'); M.pin('Raid targets', '', 'armada/orders/targets');
await m.type('');
check('…then the rows the player kept, by ⌥ number', row('Hold Harvest').dataset.route === 'armada/orders/harvest' && row('Hold Harvest').querySelector('.sx-key').textContent === '⌥2' && row('Raid targets').querySelector('.sx-key').textContent === '⌥3');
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
await m.type('stations');
check('typing a tab\'s name finds it inside its room', m.names().join(' | ') === 'Open Energy ▸ Stations' && routes()[0] === 'energy/stations', m.names().join(' | '));
await m.type('dossier');
check('…your own page, in any room (Intel has no DOSSIER tab: a page opens over the room in front)', row('Your page')?.dataset.route === 'lab/dossier' && !row('Open Intel ▸ Dossier'));
await m.type('energy');
check('typing a room\'s name gives the room, then its tabs', m.names().slice(0, 5).join(' | ') === 'Open Energy | Open Energy ▸ Network | Open Energy ▸ Capacity | Open Energy ▸ Stations | Open Energy ▸ Market', m.names().join(' | '));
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
  '2-8812': ['Planet', ['Watch on the map|map/2-8812', 'Messages|comms/object/2-8812', 'Raid history|lab/history/raid/2-8812', 'Move fleet here|lab/dossier/2-8812/move']],
  '1-3021': ['Player', ['Message|comms/dm/1-3021', 'Send|you/send/to/1-3021', 'Awards|lab/dossier/1-3021/awards', 'Hulls|lab/dossier/1-3021/hulls', 'Versus|lab/dossier/1-3021/versus']],
  '0-12': ['Guild', ['Members|guild/members/0-12', 'Depot|guild/depot/0-12']],
  '4-17': ['Substation', ['Open in Energy|energy/stations/4-17']],
  '5-812': ['Struct', []],
  '9-88': ['Fleet', ['Watch on the map|map/9-88', 'Messages|comms/object/9-88']],
  '3-2': ['Reactor', []],
  '10-3': ['Provider', ['Open the offer|energy/market/@10-3']],
  '11-9': ['Agreement', ['Open the agreement|energy/market/@11-9']],
};
// An object row is named once its card is read: name, then kind and guild.
const NAMED = { '2-8812': ['Planet 2-8812', 'Planet · Asher · TW'], '0-12': ['Tidewright 0-12', 'Guild · TW'], '1-3021': ['Asher 1-3021', 'Player · TW'] };
for (const [id, [kind, verbs]] of Object.entries(KINDS)) {
  await m.type(id);
  const rows = m.rows().filter(r => r.previousElementSibling && true).slice(0, 1 + verbs.length);
  const head = m.rows()[0];
  const got = m.rows().slice(1, 1 + verbs.length).map(r => r.querySelector('.sx-name').textContent + '|' + r.dataset.route);
  check(id + ': ' + kind + ' first, opening its dossier' + (verbs.length ? ', then ' + verbs.length + ' verb(s)' : ''), head.querySelector('.sx-name').textContent === (NAMED[id] || [id])[0] && head.children[2].textContent === (NAMED[id] || [0, kind])[1]
    && head.dataset.route === 'lab/dossier/' + id && JSON.stringify(got) === JSON.stringify(verbs) && m.rows().slice(1, 1 + verbs.length).every(r => r.classList.contains('sx-in')), JSON.stringify(got));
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
  check('`' + bad + '` is not an object', !routes().some(r => r.startsWith('lab/dossier/')));
}
await m.type('1-195');
check('an id is matched whole: 1-195 never offers 1-1950', routes()[0] === 'lab/dossier/1-195' && !routes().some(r => r.includes('1-1950')) && m.calls('mcp_player_search').every(c => c.args.query !== '1-195'));

// ── Typing a name: people ────────────────────────────────────────────────────
m.reset();
await m.type('ash');
check('a name is looked up once, after a pause', m.calls('mcp_player_search').length === 1 && m.calls('mcp_player_search')[0].args.query === 'ash');
check('PEOPLE: name and id, guild at the right, opening the dossier', row('Asher 1-3021')?.dataset.route === 'lab/dossier/1-3021' && desc('Asher 1-3021') === 'Player · Tidewright');
const first = m.rows().findIndex(r => r.querySelector('.sx-name').textContent === 'Asher 1-3021');
check('…the first person with what you can do: message, send, awards, hulls, versus, then their planet on the map', m.rows().slice(first + 1, first + 8).map(r => r.querySelector('.sx-name').textContent + '|' + r.dataset.route).join(' ') === 'Message|comms/dm/1-3021 Send|you/send/to/1-3021 Awards|lab/dossier/1-3021/awards Hulls|lab/dossier/1-3021/hulls Versus|lab/dossier/1-3021/versus Open their planet|lab/dossier/2-8812 Watch their planet on the map|map/2-8812'
  && m.rows().slice(first + 1, first + 7).every(r => r.classList.contains('sx-in')) && m.rows()[first + 4].querySelector('.sx-key').textContent === '⌥4', m.rows().slice(first + 1, first + 7).map(r => r.dataset.route).join(' '));
{
  /* The raid is offered only for a planet that is open, of a player who is no ally: what the menu read about the player in front. */
  const open = await overlay({ fix: { mcp_raid_state: a => ({ generation: 1, catalog: [], snapshot: { planet_id: a.planetId, planet_observed: true, owner: '1-3021', owner_defenses_secure: false, raid_status: '', stored_ore: 124, structs: [], fleets: [] } }),
    mcp_war_bundle: { lists: { grudges: [], allied: [], rival_guilds: [], yours: ['0-1'], protected_players: [] } }, desktop_account_context: { player_id: '1-194', guild_id: '0-1' } } });
  await open.type('ash');
  const raid = open.rows().find(r => r.querySelector('.sx-name').textContent === 'Raid their planet');
  check('PEOPLE: a raidable, non-allied player\'s planet is offered as a raid, its ticket on the planet\'s page, before the map', raid?.dataset.route === 'lab/dossier/2-8812/move' && raid.children[2].textContent === 'Open · 124 ore' && raid.querySelector('.sx-key').textContent === '⌥6'
    && raid.nextElementSibling.dataset.route === 'lab/dossier/2-8812' && raid.nextElementSibling.nextElementSibling.dataset.route === 'map/2-8812' && raid.nextElementSibling.nextElementSibling.querySelector('.sx-key').textContent === '⌥8', open.names().join(' | '));
  open.rows().filter(r => r.dataset.route).forEach(r => all.add(r.dataset.route));
  const ally = await overlay({ fix: { mcp_raid_state: a => ({ generation: 1, catalog: [], snapshot: { planet_id: a.planetId, planet_observed: true, owner: '1-3021', owner_defenses_secure: false, raid_status: '', stored_ore: 124, structs: [], fleets: [] } }),
    mcp_war_bundle: { lists: { grudges: [], allied: [{ guild_id: '0-7', kind: 'ally' }], rival_guilds: [], yours: ['0-1'], protected_players: [] } }, desktop_account_context: { player_id: '1-194', guild_id: '0-1' } } });
  await ally.type('ash');
  check('…never an ally\'s, and never without the readings that say it is open', !ally.names().some(n => /^Raid /.test(n)) && !m.names().some(n => /^Raid 2-8812$/.test(n)), ally.names().join(' | '));
}
for (const q of ['awards', 'tally', 'versus', 'awards ash', 'tally 1-3021', 'versus 1-3021']) { await m.type(q); note(); }
check('the views of a player\'s dossier are picks over the game too: Hulls and Versus among them', ['lab/record', 'lab/record/hulls', 'lab/record/versus', 'lab/dossier/1-3021/awards', 'lab/dossier/1-3021/hulls', 'lab/dossier/1-3021/versus'].every(r => all.has(r)), [...all].filter(r => /record|dossier/.test(r)).join(' '));
m.reset();
await m.type('ash');
note();

// ── Typing a name: planets (owner 2026-12-12: a planet is said, and found, by its name) ─────────────────────────
m.reset();
await m.type('oymop');
check('PLANETS: a planet is found by its name, in one local read', m.calls('mcp_planet_names').some(c => c.args.query === 'oymop') && row('Oymop Major')?.dataset.route === 'lab/dossier/2-223' && desc('Oymop Major') === 'Planet · 2-223');
{
  const i = m.rows().findIndex(r => r.querySelector('.sx-name').textContent === 'Oymop Major');
  check('PLANETS: …with the way to its map under it', m.rows()[i + 1].dataset.route === 'map/2-223' && m.rows()[i + 1].classList.contains('sx-in') && m.rows()[i + 1].querySelector('.sx-name').textContent === 'Watch on the map');
  check('PLANETS: your own planet\'s map answers to its name too', row('Open Oymop Major')?.dataset.route === 'map/2-223');
}
note();
m.reset();
await m.type('brell');
check('PLANETS: another player\'s planet says whose it is', row('Brell IV')?.dataset.route === 'lab/dossier/2-4410' && desc('Brell IV') === 'Planet · Kestrel · 2-4410');
note();
m.reset();
await m.type('2-4410');
check('PLANETS: a planet id typed is answered by the planet\'s name with its id', m.rows()[0].querySelector('.sx-name').textContent === 'Brell IV 2-4410' && m.rows()[0].dataset.route === 'lab/dossier/2-4410', m.rows()[0].textContent);
m.reset();
await m.type('2-8812');
check('PLANETS: a planet with no name is still PLANET and its id', m.rows()[0].querySelector('.sx-name').textContent === 'Planet 2-8812', m.rows()[0].textContent);
m.reset();
await m.type('zzzz');
check('PLANETS: no planet by that name, no PLANETS group', !m.groups().includes('PLANETS'));
// ── Verbs, guilds by name, recents, the listbox ──────────────────────────────
{
  const want = { 'stand': ['Stand down', 'armada/orders/standdown'], 'hold all': ['Hold all Orders', 'armada/orders'], 'guard': ['Guard', 'armada/orders/guards'], 'protect': ['Protect a player', 'war/targets'],
    'contribute': ['Contribute', 'cluster/cluster'], 'replic': ['Replicate', 'armada/behaviours/more'], 'sweep': ['Sweep', 'you/balances/sweep'], 'send': ['Open You ▸ Send', 'you/send'], 'balances': ['Open You ▸ Balances', 'you/balances'], 'raid': ['Raid', 'war/targets'], 'fights': ['Open War ▸ Fights', 'war/fights'], 'targets': ['Open War ▸ Targets', 'war/targets'], 'since': ['Open Command ▸ Since you left', 'command/away'], 'rent': ['Rent power', 'energy/market'], 'changed': ['What changed in the last hour', 'lab/history/hour'], 'projector': ['Text size', 'settings/settings/screen'] };
  for (const [q, [name, route]] of Object.entries(want)) {
    await m.type(q);
    check('typing "' + q + '" finds ' + name, row(name)?.dataset.route === route, m.names().join(' | '));
    note();
  }
  await m.type('stand');
  check('a verb says where it opens, and is the first row', m.names()[0] === 'Stand down' && /Armada ▸ Orders/.test(desc('Stand down')) && m.groups()[0] === 'ACTS');
  await m.type('ener');
  check('an area\'s name still opens the area first', m.names()[0] === 'Open Energy');
  m.reset(); await m.type('guard'); await m.key({ key: 'Enter' });
  check('a verb opens its screen; the menu signs nothing', JSON.stringify(m.calls('open_console_window')[0]?.args) === '{"route":"armada/orders/guards"}' && w.__CALLS__.every(c => ['open_console_window', 'mcp_palette_overlay', 'mcp_player_search', 'mcp_planet_names', 'matrix_refs', 'mcp_player_profile', 'mcp_raid_state', 'mcp_war_bundle', 'desktop_account_context'].includes(c.command)), w.__CALLS__.map(c => c.command).join(' '));
  await m.type('tidew');
  check('a guild is found by its name, with its kind and tag', row('Tidewright 0-12')?.dataset.route === 'lab/dossier/0-12' && desc('Tidewright 0-12') === 'Guild · TW', m.names().join(' | '));
  note();
  await m.type('');
  check('RECENT: the last picks, newest first, under the pins', m.groups().join(' ') === 'NEEDS YOU PINNED RECENT OPEN MESSAGES MAPS' && m.names()[m.names().indexOf('Stand down') + 1] === 'Guard' && M.recents()[0].route === 'armada/orders/guards', m.groups().join(' ') + ' / ' + m.names().slice(0, 6).join(' | '));
  note();
  const f = m.field(), box = d.querySelector('[role=listbox]');
  check('the field is a combobox that names the selected row', f.getAttribute('role') === 'combobox' && f.getAttribute('aria-controls') === box.id && f.getAttribute('aria-activedescendant') === m.rows().find(r => r.classList.contains('sx-on')).id);
  check('every row has a name of its own, with its group; group headings are not controls', m.rows().every(r => /^[A-Z][a-z ]+: \S/.test(r.getAttribute('aria-label')) && r.id) && [...box.children].filter(n => !n.classList.contains('sx-menu-row')).every(n => n.getAttribute('aria-hidden') === 'true'), m.rows()[0].getAttribute('aria-label'));
  check('rows are drawn in the label face (capitals), not the reading face', m.rows().every(r => r.querySelector('.sx-name').classList.contains('sui-text-label')) && !d.querySelector('.sx-menu-row .sui-text-tiny') && f.classList.contains('sui-text-label'));
  w.localStorage.setItem('structs.console.hide-names', '1');
  await m.type('ash');
  check('with names hidden a found player is an id, not a name', m.names().includes('1-3021') && !m.names().some(n => /Asher/.test(n)), m.names().join(' | '));
  await m.type('2-8812');
  check('…and an object\'s owner is not named', m.rows()[0].children[2].textContent === 'Planet · TW', m.rows()[0].children[2].textContent);
  w.localStorage.removeItem('structs.console.hide-names');
  w.localStorage.removeItem('structs.menu.recent');
  const busy = await overlay({ fix: { mcp_player_search: () => new Promise(() => {}) } });
  await busy.type('marklifer');
  check('while a name is being looked up it says so, not "nothing by that name"', /SEARCHING/.test(busy.d.querySelector('[role=listbox]').textContent) && !/NOTHING BY THAT NAME/.test(busy.d.querySelector('[role=listbox]').textContent));
}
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

// ── "move" with a planet: its dossier with the move ticket open ───────────────
{
  const first = () => { const r = m.rows()[0]; return r.querySelector('.sx-name').textContent + '|' + r.dataset.route + '|' + r.children[2].textContent; };
  m.reset(); await m.type('move 2-4410'); note();
  check('"move 2-4410" leads to that planet\'s move ticket, by name, with nothing looked up', first() === 'Move fleet here · Brell IV · 2-4410|lab/dossier/2-4410/move|Planet', first());
  const searched = m.calls('mcp_player_search').length;
  await m.type('move fleet brell'); note();
  check('"move fleet brell" finds the planet by its name: whose it is, and no player is searched', first() === 'Move fleet here · Brell IV · 2-4410|lab/dossier/2-4410/move|Planet · Kestrel' && m.calls('mcp_planet_names').at(-1).args.query === 'brell' && m.calls('mcp_player_search').length === searched, first());
  await m.type('move the fleet to brell'); note();
  check('…"move the fleet to brell" is the same ask', first().startsWith('Move fleet here · Brell IV · 2-4410|lab/dossier/2-4410/move'), first());
  await m.type('move 2-223'); note();
  check('your own planet is not a place to move to', !m.rows().some(r => /\/move$/.test(r.dataset.route || '')), m.rows().map(r => r.dataset.route).join(' '));
  await m.type('2-223');
  check('…and its id typed carries no move verb', !m.rows().some(r => /\/move$/.test(r.dataset.route || '')));
  await m.type('move fleet');
  check('"move fleet" alone names no planet', !m.rows().some(r => /\/move$/.test(r.dataset.route || '')));
  m.reset();
}

// ── Where a need is fixed ────────────────────────────────────────────────────
const need = (kind, extra) => M.needRoute(Object.assign({ kind, room: 'military' }, extra));
check('each kind of need has its screen', need('raid_on_us') === 'war/fights' && need('response') === 'war/fights' && need('unguarded') === 'armada/orders/defend' && need('raid_advise') === 'war/fights'
  && need('agent') === 'settings/settings/agents' && need('join') === 'guild/members' && need('dark') === 'energy/stations' && need('rally') === 'guild/rivalry' && need('war_plan') === 'guild/rivalry');
check('…a rally on a planet is the map; a row with its own route keeps it; an unknown kind opens its room', need('rally', { plan: { act: 'map', args: { planet: '2-9' } } }) === 'map/2-9'
  && need('x', { route: '#cluster/engine' }) === 'cluster/engine' && need('new_kind', { room: 'industry' }) === 'energy' && need('new_kind', { room: '?' }) === 'armada');
const args = (kind, a) => need(kind, { plan: { args: a } });
[args('rent_ending', { agreement_id: '11-9' }), args('rent_ending', {}), args('over_power', {}), args('reactor_jailed', { reactor_id: '3-2' }), args('power_ask', { substation_id: '4-1', player_id: '1-61' }),
  args('dark', { substation_id: '4-1', need_share_mw: 10300000, dark: [{ id: '1-61', ours: false }] }), args('dark', { dark: [{ id: '1-61', ours: false }] })].forEach(r => all.add(r));
['war/fights', 'armada/orders/defend', 'settings/settings/agents', 'guild/members', 'energy/stations', 'guild/command', 'map/2-9'].forEach(r => all.add(r));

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
check('the menu itself asked for nothing that signs or writes', [...new Set(w.__CALLS__.map(c => c.command))].every(c => ['mcp_needs_you', 'mcp_roster', 'mcp_raids', 'matrix_unread', 'mcp_player_search', 'mcp_planet_names', 'matrix_refs', 'get_guild_configs', 'open_console_window', 'mcp_palette_overlay', 'mcp_player_profile', 'mcp_raid_state', 'mcp_war_bundle', 'desktop_account_context'].includes(c)), [...new Set(w.__CALLS__.map(c => c.command))].join(' '));
done();
