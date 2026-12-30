// The Messages window's frame (frontend/console/messages.html, tel-window.js, tel-rooms.js): a comms device drawn in #tel
// on its own design system, Structs.Tel. The rail of keys, the channel list, the conversation's tab, the side screen
// (people, or one person's profile), "Tune to…", the routes, a window kept for one identity (?as=1-271), the keys, and
// the doors between the window and the app (matrix_open's route, matrix::show_room, matrix::compose, matrix_viewed_room,
// matrix_typing), with the way the Console reaches it. What a conversation says and its cards are sx-messages; the raid
// bulletin, the rally and the play lines are sx-messages-focus.
// Run from the repo root: node scripts/harness-tests/sx-messages-window.test.mjs
import { readFileSync } from 'node:fs';
import { boot, bootWindow, check, done, settle, WINDOW_SCRIPTS } from './_sx.mjs';

const read = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const HS = 'matrix.oh.test', ME = '@1-194:' + HS, rid = n => '!' + n + ':' + HS, enc = encodeURIComponent;

/* The window at a size (jsdom lays nothing out): 1920 has room for the side screen beside the conversation, under 1400
   the side screen lies over it. stored: what this machine kept from before. */
const win = ({ size = [1920, 1080], stored = {}, ms = 200, ...o } = {}) => bootWindow({ ms, ...o, before: w => {
  w.__SIZE__ = size;
  Object.defineProperty(w, 'innerWidth', { configurable: true, get: () => w.__SIZE__[0] });
  Object.defineProperty(w, 'innerHeight', { configurable: true, get: () => w.__SIZE__[1] });
  if (!w.CSS) w.CSS = { escape: s => String(s).replace(/[^\w-]/g, c => '\\' + c) }; /* (jsdom has none) */
  for (const k of Object.keys(stored)) w.localStorage.setItem(k, stored[k]);
} });
const $ = (w, s) => w.document.querySelector(s), $$ = (w, s) => [...w.document.querySelectorAll(s)];
const words = n => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');
const calls = (w, c) => w.__CALLS__.filter(x => x.command === c), last = (w, c) => calls(w, c).pop();
/* (A press takes the focus to what was pressed, as in a browser.) */
const click = async (w, node, ms = 80) => { if (node.tabIndex >= 0) node.focus(); node.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); await settle(w, ms); };
const press = async (w, node, key, more, ms = 60) => { const e = new w.KeyboardEvent('keydown', Object.assign({ key, bubbles: true, cancelable: true }, more || {})); (node || w.document).dispatchEvent(e); await settle(w, ms); return e; };
const go = async (w, hash, ms = 200) => { w.location.hash = hash; await settle(w, ms); };
const room = (name, tail) => '#comms/0-1/' + enc(rid(name)) + (tail || '');
const at = w => decodeURIComponent(w.location.hash);
const field = w => $(w, '.tel-main input[aria-label="Message"]');
const row = (w, n) => $(w, '.tel-side [data-room="' + rid(n) + '"]'), key = (w, k) => $(w, '.tel-railbar [data-scope="' + k + '"]');
const tab = w => $(w, '.tel-main > .tel-tab'), act = (w, a) => $(w, '.tel-main > .tel-tab [data-act="' + a + '"]'), pane = w => $(w, '.tel-window > .tel-panel');
const has = (n, c) => !!n && (n.classList.contains(c) || !!n.querySelector('.' + c));
/* An open menu's rows, and one picked by its words. */
const items = w => $$(w, '#tel .tel-popmenu .item'), item = (w, t) => items(w).find(a => words(a.querySelector('.tel-name')) === t);

const M0 = await win({ ms: 60 }), MSG = M0.__MSG__;
const LONG = MSG.room('kilgore', 'Kilgore Crabla – Guild of the Long Name', 'local', { canonical_alias: '#kilgore:' + HS, members: 9, unread: 3, mention: true });
const heard = rooms => Object.fromEntries(rooms.map(r => [r.room_id, { last_ts: Date.now() - 60000, last_talk_ts: Date.now() - 60000 }]));
const withRooms = (...extra) => ({ matrix_rooms: a => JSON.parse(JSON.stringify({ guild_id: a.guildId, rooms: Object.values(MSG.R).concat(extra), rally_room_id: rid('guild'), activity: Object.assign(MSG.activityOf(MSG.T), heard(extra)) })) });
const NO_RAIDS = { mcp_raids: { raids: [] } };

/* ── The frame: the rail, the list, the conversation, one side screen; nothing of the Console ── */
{
  const w = await win({ hash: room('guild') });
  check('the device, in order: the rail, the channel list, the conversation, the side screen', [...$(w, '#tel > .tel-window').children].map(p => ['tel-railbar', 'tel-side', 'tel-main', 'tel-panel'].find(c => p.classList.contains(c))).join(' ') === 'tel-railbar tel-side tel-main tel-panel');
  check('…each part is named for a screen reader', ['nav.tel-railbar', 'aside.tel-side', 'aside.tel-panel'].every(s => !!($(w, s) && $(w, s).getAttribute('aria-label'))) && !!$(w, 'main.tel-main'));
  check('…and nothing of the Console is drawn with them: #sx-root holds no conversation, only the tickets an act opens', !$(w, '#sx-root .tel-window') && !$(w, '#sx-root input') && !words($(w, '#sx-over')) && /#sx-frame[^{]*\{ display: none; \}/.test(read('frontend/console/tel.css')), words($(w, '#sx-root')));
  check('who is playing is the Console\'s own account read (the window is trusted like the Console)', calls(w, 'desktop_account_context').length >= 1);
  check('the window\'s routes are never the Console\'s remembered screen', w.localStorage.getItem('structs.console.last-room') == null && w.localStorage.getItem('structs.console.last-route') == null);

  /* The rail */
  check('the rail: your guild, direct, the galaxy, find a channel', $$(w, '.tel-railbar .tel-cap').map(a => a.dataset.scope).join(' ') === 'guild dm galaxy add', $$(w, '.tel-railbar .tel-cap').map(a => a.dataset.scope).join(' '));
  const g = key(w, 'guild');
  check('while a raid is on you the guild\'s key carries the trouble mark where its count was; lit while its channel is on screen', words(g) === '!' && !!g.querySelector('.tel-count.trouble') && g.getAttribute('aria-current') === 'true' && g.classList.contains('on') && /Orbital Hydro/i.test(g.title), g.outerHTML);
  check('…and a screen reader hears that it is a raid on you, not "!"', /raid/i.test(g.getAttribute('aria-label')), g.getAttribute('aria-label'));
  { const q = await win({ hash: room('guild'), fix: NO_RAIDS }), gq = key(q, 'guild');
    check('with no raid it carries its unread count (Cluster 6; the guild channel was read as it opened), said by its label too', words(gq) === '6' && !gq.querySelector('.trouble') && /Orbital Hydro.*6/.test(gq.getAttribute('aria-label')), gq.outerHTML); }
  check('…a count that named you is teal and says @', !!key(w, 'dm').querySelector('.tel-count.at') && /^@/.test(words(key(w, 'dm'))), words(key(w, 'dm')));
  check('…one network only: there is no second guild key', $$(w, '.tel-railbar [data-scope="guild"]').length === 1);
  await click(w, key(w, 'galaxy'), 200);
  check('the galaxy key shows the galaxy\'s channels and opens one (Trade)', /Galaxy/.test(words($(w, '.tel-side'))) && !!row(w, 'trade') && !row(w, 'cluster') && at(w).includes(rid('trade')) && key(w, 'galaxy').getAttribute('aria-current') === 'true', at(w));
  await click(w, key(w, 'add'), 200);
  check('+ opens the channel directory on the conversation\'s screen; the side screen leaves with the conversation', w.location.hash === '#comms/inbox/rooms' && /FIND A CHANNEL/.test(words($(w, '.tel-main'))) && calls(w, 'matrix_browse').length >= 1 && !!$(w, '.tel-main [data-browse]') && !pane(w));
  await go(w, room('sable'));
  await click(w, key(w, 'guild'), 200);
  check('the guild\'s key opens the guild\'s own channel, from a direct line too', at(w) === '#comms/0-1/' + rid('guild'), at(w));
}

/* ── The list: who you speak as, the groups, the rows ───────────────────── */
{
  const w = await win({ hash: room('guild'), fix: withRooms(LONG) });
  const me = $(w, '.tel-side .tel-me');
  check('you stand at the foot of the list: your face, your name in teal, your planet by its name', !!me && !!me.querySelector('.tel-face') && words(me.querySelector('.tel-name')) === 'MARROW' && has(me.querySelector('.tel-name'), 'you') && me.dataset.speaker === '1-194' && $(w, '.tel-side').lastElementChild === me && /Oymop Major/.test(words(me)) && !/2-223/.test(words(me)), words(me));
  await click(w, me, 200);
  const menu = $(w, '#tel .tel-popmenu');
  check('pressed, it lists who you can speak as (only those that can send), and says who is speaking', !!menu && me.getAttribute('aria-expanded') === 'true' && !!item(w, 'VANTA-017') && !item(w, 'VANTA-044') && /speaking/.test(words(item(w, 'MARROW'))), menu && words(menu));
  check('…with the window\'s own pages under it (directory, search, new message, identity)', ['DIRECTORY', 'SEARCH MESSAGES', 'NEW MESSAGE', 'IDENTITY'].every(t => !!item(w, t)));
  await click(w, item(w, 'VANTA-017'), 250);
  check('…a pick speaks as that identity here', w.location.hash === '#comms/' + enc('0-1#1-271') && calls(w, 'matrix_status').some(c => c.args.asPlayer === '1-271') && $(w, '.tel-me').dataset.speaker === '1-271', w.location.hash);

  const v = await win({ hash: room('guild'), fix: withRooms(LONG, MSG.room('mutedops', 'Muted Ops', 'local', { muted: true, unread: 4 })) });
  const groups = $$(v, '.tel-side [data-group]');
  check('fixed groups: Invited · Channels · Galaxy · Places · Direct, each with its count; the galaxy\'s channels kept at the top stand apart from the guild\'s', groups.map(c => words(c)).slice(0, 5).join(' ') === 'Invited1 Channels5 Galaxy1 Places1 Direct3' && words($(v, '.tel-side [data-group="guild:kept"]').nextElementSibling) === 'SN CORP', groups.map(words).join(' '));
  check('the guild\'s own head tops the list: its name, how many are on the line, how many are in it', /^ORBITAL HYDRO ?4 on the line · 5,078 in chat$/.test(words($(v, '.tel-guild'))), words($(v, '.tel-guild')));
  check('a row is its mark, its name and its count; the channel on screen is marked', !!row(v, 'cluster').querySelector('.hash') && words(row(v, 'cluster').querySelector('.tel-name')) === 'CLUSTER' && words(row(v, 'cluster')) === 'CLUSTER6' && row(v, 'guild').getAttribute('aria-current') === 'true' && row(v, 'guild').classList.contains('on') && $$(v, '.tel-side [data-room][aria-current]').length === 1, words(row(v, 'cluster')));
  check('a place leads with its planet and says its name only; its id is on the title', !!row(v, 'ash').querySelector('.tel-planet') && words(row(v, 'ash').querySelector('.tel-name')) === 'ASHFALL' && /2-8812/.test(row(v, 'ash').title));
  const kil = row(v, 'kilgore');
  check('a long name that names you keeps its count at the right, teal and with its @; the whole name stays in the row and on its title', words(kil.lastElementChild) === '@3' && kil.lastElementChild.classList.contains('at') && words(kil.querySelector('.tel-name')) === 'KILGORE CRABLA – GUILD OF THE LONG NAME' && /KILGORE CRABLA – GUILD OF THE LONG NAME/.test(kil.querySelector('.tel-name').title) && kil.querySelector('.tel-name').classList.contains('cut'), kil.outerHTML.slice(0, 300));
  check('…a short one keeps its @', words(row(v, 'tern').querySelector('.tel-count.at')) === '@' && /named you/.test(row(v, 'tern').getAttribute('aria-label')));
  check('a channel with unread stands out and its count is plain; a read one has neither', row(v, 'cluster').classList.contains('unread') && !row(v, 'cluster').querySelector('.at') && /6 unread/.test(row(v, 'cluster').getAttribute('aria-label')) && !row(v, 'sable').classList.contains('unread') && !row(v, 'sable').querySelector('.tel-count'));
  check('a muted channel shows no count and does not stand out; it says it is muted', !!row(v, 'mutedops') && !row(v, 'mutedops').querySelector('.tel-count') && !row(v, 'mutedops').classList.contains('unread') && /muted/.test(row(v, 'mutedops').title), row(v, 'mutedops') && row(v, 'mutedops').outerHTML.slice(0, 200));
  check('rivals are red in Direct (a grudge: Kestrel), a guild-mate is not', has(row(v, 'kestrel').querySelector('.tel-name'), 'rival') && !row(v, 'tern').querySelector('.tel-name.rival, .tel-name.you'));
  check('a person\'s row leads with their face and says whether they are on the line', !!row(v, 'tern').querySelector('.tel-face') && (/on the line|here|online/i.test(row(v, 'tern').title + ' ' + row(v, 'tern').getAttribute('aria-label')) || !!row(v, 'tern').querySelector('[data-presence], .dot, .here')), row(v, 'tern').outerHTML.slice(0, 260));
  check('an invitation says so on its one line, and who asked on its title', /^WAR ROOM ?invited$/.test(words(row(v, 'war'))) && /invited by Tern/i.test(row(v, 'war').title) && $(v, '[data-group="guild:invited"]').nextElementSibling === row(v, 'war'), row(v, 'war').title);
  check('machine channels are not listed', !/WORK BUS/i.test(words($(v, '.tel-side'))));
  await click(v, $(v, '[data-group="guild:rooms"]'));
  check('a group folds, says so, keeps the keys on its head, and is remembered', !row(v, 'cluster') && $(v, '[data-group="guild:rooms"]').getAttribute('aria-expanded') === 'false' && v.document.activeElement === $(v, '[data-group="guild:rooms"]') && /guild:rooms/.test(v.localStorage.getItem('structs.console.mw-fold') || ''));
  { const again = await win({ hash: room('guild'), stored: { 'structs.console.mw-fold': '["guild:rooms"]' } });
    check('…the next window opens with it folded', !row(again, 'cluster') && !!row(again, 'ash')); }
  await click(v, $(v, '[data-group="guild:rooms"]'));
  check('…and opens again', !!row(v, 'cluster'));
  await click(v, row(v, 'cluster'), 200);
  check('pressing a row opens that conversation here', at(v) === '#comms/0-1/' + rid('cluster') && words(tab(v).querySelector('.tel-title')) === 'CLUSTER' && row(v, 'cluster').getAttribute('aria-current') === 'true');
  check('…and once it is read its count goes', !row(v, 'cluster').querySelector('.tel-count'), words(row(v, 'cluster')));
  check('the window\'s title names the conversation', v.document.title === 'Structs · Messages · CLUSTER', v.document.title);
  await go(v, room('ash'));
  check('…an object\'s by its name', v.document.title === 'Structs · Messages · ASHFALL', v.document.title);

  /* The longest names: an unnamed planet's channel is its owner's, a guild named in Hangul */
  const A = MSG.ACCOUNT, data = JSON.stringify({ rooms: A.rooms, activity: A.activity() });
  const l = await win({ hash: room('guild'), fix: { matrix_rooms: a => Object.assign({ guild_id: a.guildId, rally_room_id: rid('guild') }, JSON.parse(data)) }, ms: 350 });
  check('an unnamed planet\'s channel is said by its owner\'s name', /MARILYN-FENWICK'S PLANET/.test(words($(l, '.tel-side'))), words($(l, '.tel-side')).slice(0, 400));
  await click(l, key(l, 'galaxy'), 250);
  check('a channel named in Hangul is listed whole in the galaxy', /우주상사/.test(words($(l, '.tel-side'))));
}

/* ── Tune to…, and the keys ─────────────────────────────────────────────── */
{
  const w = await win({ hash: room('guild') });
  await click(w, $(w, '[data-find]'));
  const box = $(w, '[data-switcher]'), f = box && box.querySelector('input');
  check('"Tune to…" opens the finder (a dialog, its field focused), what names you first', !!box && box.getAttribute('role') === 'dialog' && w.document.activeElement === f && /Tune to… ?⌘K/.test(words($(w, '[data-find]'))) && box.querySelector('[data-tune]').dataset.tune === rid('tern'), box && words(box));
  check('…the channel on screen is not offered', !box.querySelector('[data-tune="' + rid('guild') + '"]'));
  f.value = 'clus'; f.dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w, 40);
  check('…typing narrows it', [...box.querySelectorAll('[data-tune]')].map(n => n.dataset.tune).join() === rid('cluster'));
  await press(w, f, 'Enter', null, 200);
  check('…Enter opens the first and the finder goes', at(w) === '#comms/0-1/' + rid('cluster') && !$(w, '[data-switcher]'), at(w));
  const e = await press(w, null, 'k', { metaKey: true });
  check('⌘K opens it too, over whatever else ⌘K means', !!$(w, '[data-switcher]') && e.defaultPrevented);
  await press(w, $(w, '[data-switcher] input'), 'Escape');
  check('…Escape closes it', !$(w, '[data-switcher]'));
  const order = $$(w, '.tel-side [data-room]').map(n => n.dataset.room), i = order.indexOf(rid('cluster'));
  await press(w, null, 'ArrowDown', { altKey: true }, 200);
  check('Alt+↓ opens the channel under this one', at(w) === '#comms/0-1/' + order[i + 1], at(w));
  await press(w, null, 'ArrowUp', { altKey: true }, 200);
  check('…Alt+↑ the one over it', at(w) === '#comms/0-1/' + order[i], at(w));
  await press(w, null, 'ArrowDown', { altKey: true, shiftKey: true }, 200);
  check('…with Shift, the next one with something unread', at(w) === '#comms/0-1/' + rid('tern'), at(w));
}

/* ── The conversation's tab ─────────────────────────────────────────────── */
{
  const w = await win({ hash: room('guild') });
  check('the tab: the channel\'s name, its topic, how many are on the line (online, not away)', words(tab(w).querySelector('.tel-title')) === 'ORBITAL HYDRO' && words(tab(w).querySelector('.topic')) === 'Guild channel · 4 on the line', words(tab(w)));
  check('its acts are verbs: PING · PEOPLE · ☰, no MAP on a channel that is about no planet', !!act(w, 'ping') && !!act(w, 'people') && !!act(w, 'more') && !act(w, 'map') && words(tab(w).querySelector('.acts')) === 'PINGPEOPLE' && !!act(w, 'more').querySelector('i.icon-menu'), words(tab(w)));
  await click(w, act(w, 'more'), 60);
  check('☰ opens the channel\'s menu, focus on its first row: MUTE, CHANNEL SETTINGS', act(w, 'more').getAttribute('aria-expanded') === 'true' && !!item(w, 'MUTE') && !!item(w, 'CHANNEL SETTINGS') && !item(w, 'UNMUTE') && w.document.activeElement === items(w)[0], items(w).map(words).join('|'));
  await click(w, item(w, 'MUTE'), 150);
  check('MUTE mutes the channel, the menu goes, and the tab says it is muted', last(w, 'matrix_mute').args.muted === true && !$(w, '.tel-popmenu') && /muted/.test(words(tab(w))), words(tab(w)));
  await click(w, act(w, 'more'), 60);
  check('…the menu then offers UNMUTE', !!item(w, 'UNMUTE') && !item(w, 'MUTE') && $$(w, '.tel-popmenu').length === 1);
  await press(w, w.document.activeElement, 'Escape');
  check('…Escape closes a menu and gives the keys back to what opened it', !$(w, '.tel-popmenu') && w.document.activeElement === act(w, 'more'), w.document.activeElement.outerHTML.slice(0, 120));
  await click(w, act(w, 'ping'));
  check('PING opens the call-outs above the line (nothing is sent by it)', !!$(w, '[data-ping-form]') && !calls(w, 'matrix_ping_post').length);
  const t = await win({ hash: room('trade') });
  await click(t, act(t, 'more'), 60);
  check('a channel muted before says so as it opens, and offers UNMUTE', /muted/.test(words(tab(t))) && !!item(t, 'UNMUTE'));
  await click(t, item(t, 'CHANNEL SETTINGS'), 200);
  check('CHANNEL SETTINGS runs the channel (its people, its settings)', at(t) === '#comms/0-1/' + rid('trade') + '/manage' && !!$(t, '.tel-main [data-member]'));
  const o = await win({ hash: room('ash') });
  check('an object\'s channel says what it is about; its id is on the title; MAP opens the planet', /^Planet channel · \d+ on the line$/.test(words(tab(o).querySelector('.topic'))) && / · 2-8812$/.test(tab(o).querySelector('.tel-title').title) && !!act(o, 'map'), words(tab(o)));
  await click(o, act(o, 'map'));
  check('…on the map', calls(o, 'mcp_raid_view_open').some(c => c.args.planetId === '2-8812'));
}

/* ── The conversation as the frame gives it: new, named, whose it is, the line ── */
{
  const kest = { event_id: '$k9', sender: '@1-88:' + HS, sender_name: 'Kestrel', sender_tag: 'CW', player_id: '1-88', body: 'Nice planet. Shame about the fleet.', kind: 'text', self: false, admin: false, ts: Date.now() - 60000 };
  const w = await win({ hash: room('guild'), ms: 300, fix: { matrix_timeline: a => JSON.parse(JSON.stringify({ room: null, messages: (MSG.T[a.roomId] || []).filter(m => m.event_id !== '$gk').concat(a.roomId === rid('guild') ? [kest] : []), seen: null })) } });
  const ev = id => $(w, '.tel-log [data-event="' + id + '"]'), author = id => ev(id).querySelector('.who .tel-name');
  check('the new line divides what is new, with its count', words($(w, '.tel-log [data-new]')) === '2 NEW TRANSMISSIONS' && $(w, '.tel-log [data-new]').nextElementSibling === ev('$g7'), words($(w, '.tel-log [data-new]')));
  check('a message that names you stands out whole and says so', ev('$g7').classList.contains('named') && /names you/.test(words(ev('$g7'))) && !ev('$g1').classList.contains('named'));
  check('authors by relation: a rival red, a guild-mate plain (teal is you), with their faces', ev('$k9').classList.contains('rivalm') && !ev('$g1').matches('.rivalm, .mine') && !ev('$g2').matches('.rivalm, .mine') && !!ev('$g1').querySelector('.tel-face') && words(author('$k9')) === 'KESTREL');
  check('…your own say your name, in teal', ev('$g3').classList.contains('mine') && words(author('$g3')) === 'MARROW');
  check('…anyone else (Sable, not ours, not a rival) is plain, and their guild is beside the name', await (async () => { const s = await win({ hash: room('sable') }), n = $(s, '[data-event="$s1"]'); return !!n && !n.matches('.rivalm, .mine') && words(n.querySelector('.who .tel-tag')) === 'TW'; })());
  check('a reply says what it answers, whole on its title', ev('$g2').querySelector('.quote').title === 'Tern: North Ring is full.', ev('$g2').querySelector('.quote').title);
  check('EARLIER rides in the first day\'s divider: one header, not two', /^EARLIER/.test(words($(w, '.tel-log > :first-child'))) && $(w, '.tel-log > :first-child').classList.contains('tel-day') && $$(w, '.tel-log .tel-verb').filter(a => words(a) === 'EARLIER').length === 1);
  check('the line has no SPEAKING AS of its own (you stand at the foot of the list); its face stays', !!$(w, '.tel-line [data-speaker="1-194"]') && !$(w, '.tel-main [data-speaking]') && !/SPEAKING AS/i.test(words($(w, '.tel-main'))));
  const wing = await win({ hash: room('wing') });
  const lines = $$(wing, '.tel-log .tel-play').map(words);
  check('what a channel does by itself is said by the device ("// …"), with no author: a run on one line, one alone on its own', lines.length === 2 && lines.every(t => t.startsWith('// ')) && ['Ilex', 'Sable', 'Wren'].every(n => lines[0].includes(n)) && /^\/\/ Tern joined\. ?\d\d:\d\d$/.test(lines[1]) && !$(wing, '.tel-log .tel-play .who'), lines.join(' | '));
  check('…written as a sentence: no space before a comma or a stop', lines.every(t => !/\s[,.]/.test(t)), lines.join(' | '));
  /* typing */
  const f = field(w), type = async v => { f.value = v; f.dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w, 30); };
  await type('Holding');
  const on = last(w, 'matrix_typing');
  check('writing says so to the channel (matrix_typing), as the account on screen', !!on && on.args.typing === true && on.args.roomId === rid('guild') && on.args.guildId === '0-1' && on.args.expectedActor === ME, JSON.stringify(on && on.args));
  await type('');
  check('…and stops when the line empties', last(w, 'matrix_typing').args.typing === false);
  await type('/help');
  check('…a command is not writing to the channel', last(w, 'matrix_typing').args.typing === false && calls(w, 'matrix_typing').filter(c => c.args.typing).length === 1);
}

/* ── The side screen in a channel: now, pinned, people ──────────────────── */
{
  const w = await win({ hash: room('guild'), ms: 450 });
  const now = $$(w, '.tel-panel .now [data-now]'), raids = $$(w, '.tel-panel .now [data-raid]'), raid = id => $(w, '.tel-panel .now [data-raid="' + id + '"]');
  check('Now: the live raids that are ours and those on this channel\'s people; the raid on you is the bulletin\'s alone', raids.map(r => r.dataset.raid).sort().join(' ') === '2-61 2-8812' && $(w, '.tel-main .tel-pins').dataset.pin === '2-223' && !/OYMOP MAJOR/.test(words(pane(w))), raids.map(r => r.dataset.raid).join(' '));
  check('…a raid nobody here is in is not listed, nor an ended one', !raid('2-3000') && !raid('2-7102'));
  check('…the most pressing first: the raid on a guild-mate, the ask for power, your raid', now.map(r => r.dataset.now).join(' ') === 'raid power raid' && now[0] === raid('2-61') && now[2] === raid('2-8812'), now.map(words).join(' | '));
  const ours = raid('2-8812'), mate = raid('2-61');
  check('…ours teal, a raid on a guild-mate yellow (our trouble), red only for the raider\'s name; each says its planet by name, one reading and one verb', ours.classList.contains('you') && mate.classList.contains('trouble') && /^RAID ON NEGA HALVOR/.test(words(mate)) && /by Trendy/.test(words(mate)) && !mate.querySelector('.you') && /^YOUR RAID · ASHFALL/.test(words(ours)) && [ours, mate].every(r => r.querySelectorAll('.tel-verb').length === 1 && !/\d-\d/.test(words(r))), now.map(words).join(' | '));
  const askRow = $(w, '.tel-panel .now [data-now="power"]');
  check('…the ask for power: who, how short, and ADD where you may answer it (mcp_power_ask_state says Larch\'s is yours to answer)', /^LARCH ?short 20W ?ADD$/.test(words(askRow)), words(askRow));
  await click(w, ours.querySelector('.tel-verb'));
  check('…a raid opens on the map', calls(w, 'mcp_raid_view_open').some(c => c.args.planetId === '2-8812'));
  const ppl = $(w, '.tel-panel .here'), txt = words(ppl), who = id => $(w, '.tel-panel [data-member="' + id + '"]');
  check('the side screen reads Now, then Pinned, then who is on the line', [...pane(w).children].map(n => n.className).join(' ') === 'tel-tab now pins here' && /^Pinned ?1/.test(words($(w, '.tel-panel .pins'))) && !!$(w, '.tel-panel [data-pinned="$g1"]'), words(pane(w)));
  check('who is on the line is counted and listed, the channel\'s owner first; the away are apart', /^On the line ?4/.test(txt) && $$(w, '.tel-panel [data-member]')[0].dataset.member === '1-194' && /MARROW ?owner/.test(words(who('1-194'))) && who('1-322').classList.contains('away') && !who('1-61').classList.contains('away') && /Off the line ?2/.test(txt), txt);
  check('…a moderator says so; rivals are red; the longest callsign is whole', /moderator/.test(words(who('1-322'))) && has(who('1-88').querySelector('.tel-name'), 'rival') && !has(who('1-61').querySelector('.tel-name'), 'rival') && words(who('1-172')) === 'LORRAINE-HAMILTON');
  check('…ALL N (the channel\'s own member count) opens its people', /ALL 5,078$/.test(txt) && !!ppl.querySelector('[data-act="all"]'), txt);
  check('…a name opens that person\'s menu, where they can be messaged', who('1-61').getAttribute('aria-haspopup') === 'menu');
  await click(w, who('1-61'), 80);
  check('…MESSAGE · PROFILE · their planet and fleet · SEND ALPHA', ['MESSAGE', 'PROFILE', 'PLANET', 'FLEET', 'SEND ALPHA'].every(t => !!item(w, t)) && /TERN/.test(words($(w, '.tel-popmenu .head'))) && /Guild-mate/.test(words($(w, '.tel-popmenu .head'))), items(w).map(words).join('|'));
  await click(w, item(w, 'MESSAGE'), 250);
  check('…MESSAGE opens their line', w.location.hash === '#comms/dm/1-61' && words(tab(w).querySelector('.tel-title')) === 'TERN');
  await go(w, room('guild'), 300);
  await click(w, $(w, '.tel-panel [data-act="all"]'), 200);
  check('…ALL goes to them', at(w) === '#comms/0-1/' + rid('guild') + '/manage');
  const t = await win({ hash: room('trade'), ms: 350 });
  check('a channel\'s people are its own (matrix_members for the open channel)', calls(t, 'matrix_members').some(c => c.args.roomId === rid('trade')) && /On the line ?2/.test(words($(t, '.tel-panel .here'))) && !$(t, '.tel-panel [data-member="1-61"]') && !$(t, '.tel-panel .now [data-now]'), words(pane(t)));
}

/* ── The side screen in a direct line: their profile, what is between you ── */
{
  const k = await win({ hash: '#comms/dm/1-88', ms: 450 });
  const p = pane(k);
  check('a rival\'s line: their name red on the tab, whose side they are, no PING; the raid on you is the bulletin\'s and is not said again', words(tab(k).querySelector('.tel-title')) === 'KESTREL' && tab(k).querySelector('.tel-title').classList.contains('rival') && words(tab(k).querySelector('.topic')) === 'Rival · CW' && !act(k, 'ping') && $(k, '.tel-pins').dataset.pin === '2-223', words(tab(k)));
  check('…its acts: MAP (their planet) · PROFILE · ☰', words(tab(k).querySelector('.acts')) === 'MAPPROFILE' && /planet on the map/.test(act(k, 'map').getAttribute('aria-label')));
  await click(k, act(k, 'more'), 60);
  check('…☰ has CHALLENGE, MUTE and the conversation\'s settings', !!item(k, 'CHALLENGE') && !!item(k, 'MUTE') && !!item(k, 'CONVERSATION SETTINGS'), items(k).map(words).join('|'));
  await press(k, k.document.activeElement, 'Escape');
  check('the side screen is their PROFILE: their face, who they are to you, their home by its name; no Now', words(p.querySelector('.tel-tab .tel-title')) === 'PROFILE' && !!p.querySelector('.tel-prof .tel-face.rival.s128') && words(p.querySelector('.tel-prof .top .tel-name')) === 'KESTREL' && has(p.querySelector('.tel-prof .top .tel-name'), 'rival') && /Rival · CW/.test(words(p)) && /ASHFALL ?home/.test(words(p)) && !p.querySelector('[data-now]') && !/\d-\d\d/.test(words(p)), words(p));
  const hit = p.querySelector('[data-hit]'), mine = p.querySelector('[data-you-hit]'), lastRow = p.querySelector('[data-last]');
  check('Between you: how often they hit you (the war lists: attacks, not only raids), how often you hit them, each once', !!hit && hit.dataset.hit === '3' && /^HIT YOU ?3 times$/.test(words(hit)) && mine.dataset.youHit === '1' && /^YOU HIT THEM ?1 time$/.test(words(mine)) && p.querySelectorAll('[data-hit]').length === 1, words(p));
  check('…the last raid between you by its planet\'s name, live, how long ago; a raid on you is acted on in the bulletin, so it has no second RESPOND', lastRow.dataset.last === '2-223' && lastRow.dataset.outcome === 'live' && /^RAID ON OYMOP MAJOR ?live · \d+ (s|min|h)\b.* ago$/.test(words(lastRow)) && !lastRow.querySelector('.tel-verb') && !p.querySelector('[data-act="respond"]') && !!$(k, '.tel-pins [data-act="respond"]'), words(lastRow));
  check('…what you can do about them: CHALLENGE on the keycap, SEND beside it, their game profile', p.querySelectorAll('.tel-key').length === 1 && words(p.querySelector('.tel-key')) === 'CHALLENGE KESTREL' && !!p.querySelector('[data-act="send"]') && !!p.querySelector('[data-act="profile"]'));
  await click(k, $(k, '[data-event] .who .tel-name'), 200);
  check('a rival is never offered INVITE', items(k).length > 2 && !items(k).some(a => /INVITE/.test(words(a))), items(k).map(words).join('|'));
  await press(k, k.document.activeElement, 'Escape');
  await click(k, p.querySelector('[data-act="send"]'), 300);
  const kt = $$(k, '#sx-root .sx-float').pop();
  check('SEND opens its ticket (nothing is signed by it), their name rival red on its TO row, never teal', !!kt && kt.querySelector('.ms-send-to').dataset.stance === 'destructive' && !!kt.querySelector('.ms-send-to .sui-text-destructive') && !kt.querySelector('.ms-send-to .sui-text-primary') && !calls(k, 'mcp_ticket_sign').length, kt && kt.querySelector('.ms-send-to') && kt.querySelector('.ms-send-to').outerHTML);
  check('…it says when it lands and that it cannot be taken back', !!kt && /ARRIVES ?AT ONCE, CANNOT BE TAKEN BACK/.test(words(kt)), kt && words(kt));

  const t = await win({ hash: '#comms/dm/1-61', ms: 350 }), tp = pane(t);
  check('a guild-mate\'s name is plain on the tab and in their profile (teal is you), nothing says rival', !tab(t).querySelector('.tel-title').matches('.rival, .you') && !tp.querySelector('.top .tel-name').matches('.rival, .you') && /Guild-mate · on the line/.test(words(tp)) && !/rival/i.test(words(tab(t)) + words(tp)), words(tp));
  check('…with nothing between you, "Between you" is absent', !/Between you/i.test(words(tp)) && !tp.querySelector('[data-hit], [data-you-hit], [data-last]'));
  check('…one who is short of power is offered it on the keycap', words(tp.querySelector('.tel-key')) === 'ADD POWER TO TERN');

  /* A first visit: their card is not read yet when the tab is drawn */
  const n = await win({ hash: room('guild') });
  await click(n, row(n, 'kestrel'), 350);
  check('on a first visit the tab reads their card and says their guild and offers their map once it lands', calls(n, 'matrix_refs').some(c => (c.args.ids || []).includes('1-88')) && words(tab(n).querySelector('.topic')) === 'Rival · CW' && !!act(n, 'map') && !!$(n, '[data-event="$ke1"].rivalm'), words(tab(n)));
  check('a direct line keeps the guild\'s channels in the list', !!row(n, 'guild') && !!row(n, 'cluster') && row(n, 'kestrel').getAttribute('aria-current') === 'true');
}

/* ── The side screen opens and closes ───────────────────────────────────── */
{
  const w = await win({ hash: room('guild'), size: [1200, 800], ms: 350 });
  const open = () => !!pane(w) && $(w, '.tel-window').classList.contains('with-panel');
  check('under 1400 wide the side screen starts shut and PEOPLE says how much is live', !open() && act(w, 'people').getAttribute('aria-pressed') === 'false' && /^PEOPLE · 2 LIVE$/.test(words(act(w, 'people'))), words(tab(w)));
  await click(w, act(w, 'people'), 200);
  check('…PEOPLE opens it (pressed), under its own tab with ✕', open() && act(w, 'people').getAttribute('aria-pressed') === 'true' && words(pane(w).querySelector('.tel-tab')) === 'PEOPLE' && !!pane(w).querySelector('[aria-label="Close"]') && !!$(w, '.tel-panel [data-member="1-61"]'), words(pane(w)));
  await press(w, null, 'Escape');
  check('…Escape closes it while it lies over the conversation', !open() && act(w, 'people').getAttribute('aria-pressed') === 'false', words(pane(w)).slice(0, 60));
  if (!open()) await click(w, act(w, 'people'), 120);
  await click(w, pane(w).querySelector('[aria-label="Close"]'));
  check('…and so does its ✕, the keys back on PEOPLE', !open() && act(w, 'people').getAttribute('aria-pressed') === 'false' && w.document.activeElement === act(w, 'people'), w.document.activeElement.tagName);
  await click(w, act(w, 'people'), 120);
  await go(w, room('cluster'), 250);
  check('the choice holds from channel to channel, with that channel\'s people', open() && /On the line/.test(words(pane(w))));
  const kept = await win({ hash: room('guild'), size: [1200, 800], stored: { 'structs.console.tel-room': '1' } });
  check('…and in the next window', !!pane(kept));
  const wide = await win({ hash: room('guild') });
  check('at 1920 it stands beside the conversation from the start', !!pane(wide) && act(wide, 'people').getAttribute('aria-pressed') === 'true');
  /* A thread takes the side screen, and gives it back */
  await click(wide, $(wide, '[data-event="$g2"] .tel-replies .tel-verb'), 250);
  check('a thread takes the side screen: its root, its replies, its own line, focused', words(pane(wide).querySelector('.tel-tab')) === 'THREAD' && !!pane(wide).querySelector('[data-event="$g2"]') && !!pane(wide).querySelector('[data-event="$t3"]') && wide.document.activeElement === pane(wide).querySelector('input[aria-label="Message"]'), words(pane(wide)).slice(0, 200));
  await press(wide, wide.document.activeElement, 'Escape', null, 200);
  check('…Escape closes it, back to the people, the keys back on the conversation\'s line', words(pane(wide).querySelector('.tel-tab')) === 'PEOPLE' && wide.document.activeElement === field(wide), words(pane(wide)).slice(0, 80));
}

/* ── A raid on a planet: RESPOND in its channel when it is yours ────────── */
{
  const raided = Object.assign({}, MSG.REFS['2-223'], { raided: true, shield: 40 });
  const w = await win({ hash: '#comms/object/2-223', ms: 350, fix: { matrix_refs: a => ({ refs: a.ids.map(id => (id === '2-223' ? raided : MSG.REFS[id])).filter(Boolean) }) } });
  const r = $(w, '.tel-subject [data-ref="2-223"] [data-act="respond"]');
  check('your raided planet\'s channel is headed by it, and offers RESPOND', !!r && /RESPOND/.test(words(r)), words($(w, '.tel-subject')));
  if (r) await click(w, r);
  check('…which opens the Console on that raid', !!last(w, 'open_console_window') && last(w, 'open_console_window').args.route === 'war/fights/2-223', JSON.stringify(last(w, 'open_console_window')));
  check('…a channel that does not exist yet is not made by looking at it', !calls(w, 'matrix_object_room_create').length && !calls(w, 'matrix_join').length);
  const o = await win({ hash: room('ash'), ms: 350 }), s = $(o, '.tel-subject [data-ref="2-8812"]');
  check('a raided planet that is not yours: WATCH only (you guard only your own)', !!s && !s.querySelector('[data-act="respond"]') && /WATCH/.test(words(s)), words(s));
}

/* ── Doors out: the Console, a page, a link ─────────────────────────────── */
{
  const w = await win({ hash: room('guild') });
  w.Shell.dossier('1-61'); await settle(w, 30);
  check('a name opens that player\'s page in the Console', last(w, 'open_console_window').args.route === 'lab/dossier/1-61');
  w.Shell.go('#energy/offers'); await settle(w, 30);
  check('a route to another area opens the Console there; this window stays on its conversation', last(w, 'open_console_window').args.route === 'energy/offers' && at(w) === '#comms/0-1/' + rid('guild'));
  const a = w.document.createElement('a'); a.href = '#armada/raids'; a.textContent = 'RAIDS'; $(w, '.tel-main').append(a);
  await click(w, a, 30);
  check('a link written as a Console route opens the Console too', last(w, 'open_console_window').args.route === 'armada/raids' && !/armada/.test(w.location.hash));
  w.Shell.messagesDock({ playerId: '1-61' }); await settle(w, 150);
  check('a Messages door inside the window is a route here', w.location.hash === '#comms/dm/1-61' && !calls(w, 'matrix_open').length);
  check('the object pages\' tickets are in the window: a raid, a rally, power for a guild-mate', !!w.ObjPages && typeof w.ObjPages.rallyTicket === 'function' && typeof w.ObjPages.raidTicket === 'function' && !!w.Dossier && !!w.NeedsView && typeof w.NeedsView.addPower === 'function');
}

/* ── The app's doors in: a route, a channel, a draft — on boot and live ───── */
{
  let w = await win({ fix: { matrix_take_pending_room: { route: 'comms/dm/1-1204' }, matrix_take_pending_draft: { text: 'SAY 2-8812 shield is down' } }, ms: 450 });
  check('on boot the window takes what it was asked to show (a route) and opens there', calls(w, 'matrix_take_pending_room').length === 1 && w.location.hash === '#comms/dm/1-1204', w.location.hash);
  check('…and a draft lands in the line, never sent', !!field(w) && /SAY 2-8812 shield is down/.test(field(w).value) && !calls(w, 'matrix_send').length, field(w) && field(w).value);
  w = await win({ fix: { matrix_take_pending_room: { guild_id: '0-1', room_id: rid('cluster') } }, ms: 350 });
  check('a pending channel (matrix_message_player, a share) opens that channel', at(w) === '#comms/0-1/' + rid('cluster'), at(w));
  w.__EMIT__('matrix::show_room', { route: 'comms/object/2-8812' }); await settle(w, 200);
  check('matrix::show_room with a route opens it while the window is up', w.location.hash === '#comms/object/2-8812');
  w.__EMIT__('matrix::show_room', { route: 'armada/raids' }); await settle(w, 100);
  check('…a route that is not Messages is ignored', w.location.hash === '#comms/object/2-8812');
  w.__EMIT__('matrix::show_room', { guild_id: '0-1', room_id: rid('tern') }); await settle(w, 200);
  check('matrix::show_room with a channel opens that channel', at(w) === '#comms/0-1/' + rid('tern'));
  field(w).value = 'Two more';
  w.__EMIT__('matrix::compose', { text: '9-61 is away' }); await settle(w, 40);
  check('matrix::compose puts the draft after what is already written, never sent', field(w).value === 'Two more 9-61 is away ' && !calls(w, 'matrix_send').length, JSON.stringify(field(w).value));
  check('the conversation on screen is reported (matrix_viewed_room), and a new one replaces it', last(w, 'matrix_viewed_room').args.roomId === rid('tern') && last(w, 'matrix_viewed_room').args.guildId === '0-1', JSON.stringify(calls(w, 'matrix_viewed_room').map(c => c.args)));
  w.dispatchEvent(new w.Event('blur')); Object.defineProperty(w.document, 'hidden', { configurable: true, get: () => true }); w.document.dispatchEvent(new w.Event('visibilitychange')); await settle(w, 30);
  check('…and forgotten when the window is hidden', JSON.stringify(last(w, 'matrix_viewed_room').args) === '{}', JSON.stringify(last(w, 'matrix_viewed_room').args));
  w = await win({ hash: room('guild', '/event/' + enc('$g1')), ms: 350 });
  check('a route to one message opens the conversation around it, that message marked, with the way back to the latest', calls(w, 'matrix_message_context').some(c => c.args.eventId === '$g1') && !!$(w, '.tel-log [data-event="$g1"].sought') && /LATEST/.test(words($(w, '.tel-log .tel-jump'))), words($(w, '.tel-log')).slice(0, 120));
}

/* ── A window kept for one identity (?as=1-271) ─────────────────────────── */
{
  const w = await win({ search: '?as=1-271', fix: { matrix_take_pending_room: { route: 'comms/dm/1-61' } }, stored: { 'structs.console.speak-as': '0-1' }, ms: 350 });
  const me = () => $(w, '.tel-me');
  check('it reads its own identity\'s status and speaks as it', calls(w, 'matrix_status').some(c => c.args.asPlayer === '1-271') && words(me().querySelector('.tel-name')) === 'VANTA-017' && me().dataset.speaker === '1-271' && /Replicant/.test(words(me())), words(me()));
  check('it never takes the primary\'s pending target, nor changes the remembered voice', !calls(w, 'matrix_take_pending_room').length && w.localStorage.getItem('structs.console.speak-as') === '0-1');
  const was = w.location.hash;
  w.__EMIT__('matrix::show_room', { route: 'comms/dm/1-61' }); await settle(w, 120);
  check('a Console route is for the primary\'s window, not this one', w.location.hash === was, w.location.hash);
  await click(w, me(), 200);
  const pick = item(w, 'MARROW');
  if (pick) await click(w, pick, 100);
  check('another voice opens its own window (the primary\'s), this one stays', !!pick && calls(w, 'open_chat_window').length === 1 && w.location.search === '?as=1-271' && me().dataset.speaker === '1-271', String(!!pick));
}

/* ── The stylesheet (nothing here lays out): what only its rules can say ── */
{
  const css = read('frontend/console/tel.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const src = (/@font-face \{ font-family: Inter;[^}]*url\(([^)]+)\)/.exec(css) || [])[1] || '', font = src && !/^(https?:)?\/\//.test(src) ? readFileSync('frontend/console/' + src) : null;
  check('Inter ships with the app, with its licence beside it: never the network\'s, never only the machine\'s own face', !!font && font.toString('latin1', 0, 4) === 'wOF2' && /SIL Open Font License/i.test(readFileSync('frontend/console/fonts/Inter-LICENSE.txt', 'utf8')), src);
  const sized = [...css.matchAll(/\{([^{}]*)\}/g)].map(m => m[1]).filter(b => /font(-size)?:/.test(b));
  const pixel = [...css.matchAll(/font: (?:\d+ )?(\d+)px\/\d+px var\(--tel-(said|head)\)/g)].map(m => Number(m[1])), bare = [...css.matchAll(/font-size: ([^;}]+)/g)].map(m => m[1].trim());
  check('the pixel faces are drawn at 16, 24 or 32 only (they blur at any other size); the message box\'s own SEND keeps the kit\'s 8', sized.length > 10 && pixel.length > 3 && pixel.every(n => [16, 24, 32].includes(n)) && bare.filter(v => !['16px', '24px', '32px'].includes(v)).join() === '8px' && /\.ms-bar a\.sui-screen-btn \{ font-size: 8px;/.test(css), pixel.join() + ' / ' + bare.join());
  check('the window\'s stylesheet is its own: the Console\'s page does not load it', /href="tel\.css"/.test(read('frontend/console/messages.html')) && !/tel\.css/.test(read('frontend/console/index.html')));
  check('every movement is off under Reduce Motion', (() => { const i = css.indexOf('@media (prefers-reduced-motion: no-preference)'); return i > 0 && !/animation:|@keyframes|transition:/.test(css.slice(0, i)); })());
  check('the message box is owner-locked: its bar keeps the kit\'s own spacing and icon sizes', /--spacing-xs: 2px; --spacing-sm: 4px; --spacing-md: 8px; --spacing-lg: 12px; --spacing-xl: 16px; --icon-sm: 16px; --icon-md: 24px; --icon-lg: 32px;/.test(css));
  check('the game\'s sounds are loaded before the window that plays them', ['frontend/sound-catalogue.js', 'frontend/sound.js', 'frontend/console/tel-window.js'].every((f, i, a) => WINDOW_SCRIPTS.indexOf(f) > (i ? WINDOW_SCRIPTS.indexOf(a[i - 1]) : -1)));
  const K = M0.Kit;
  check('K.up draws only what the face has: straight apostrophes, ~ for ≈, a count 3× as 3 TIMES; ranges through K.range (A TO B)', K.up('Sable\u2019s offer') === "SABLE'S OFFER" && K.up('raiding · \u2248 1 min') === 'RAIDING · ~1 MIN' && K.up('raided you 3\u00d7') === 'RAIDED YOU 3 TIMES' && K.up('Kilgore Crabla \u2013 Guild') === 'KILGORE CRABLA \u2013 GUILD' && K.up('\u00d71') === '\u00d71' && K.range('250 W', '3.2 KW') === '250 W TO 3.2 KW');
}

/* ── The Console reaches the window ─────────────────────────────────────── */
{
  const c = await boot({ hash: '#comms/dm/1-61', rooms: ['messages', 'system'], fixtures: ['messages', 'system'], merged: true });
  await settle(c, 120);
  const o = calls(c, 'matrix_open');
  check('the Console\'s own #comms route opens the window at that conversation', o.length >= 1 && o[0].args.route === 'comms/dm/1-61', JSON.stringify(o.map(x => x.args)));
  check('…and the Console leaves #comms (it draws no conversation)', !/^#comms/.test(c.location.hash) && !c.document.querySelector('input[aria-label="Message"]') && !c.document.querySelector('.tel-window'), c.location.hash);
  const before = calls(c, 'matrix_open').length;
  await click(c, c.document.getElementById('sx-messages'), 40);
  check('the message icon opens the window', calls(c, 'matrix_open').length === before + 1 && last(c, 'matrix_open').args.route === 'comms');
  c.Shell.talk('1-61'); await settle(c, 30);
  check('a player\'s message door opens the window at their conversation', last(c, 'matrix_open').args.route === 'comms/dm/1-61');
  c.Shell.talk('2-8812'); await settle(c, 30);
  check('a planet\'s message door opens its channel', last(c, 'matrix_open').args.route === 'comms/object/2-8812');
  c.Shell.talk('4-1', '1-61'); await settle(c, 30);
  check('any other object opens where it is talked about, with its owner', last(c, 'matrix_open').args.route === 'comms/about/4-1/1-61');
  c.Shell.messagesDock({ roomId: rid('guild'), guildId: '0-1' }); await settle(c, 30);
  check('a channel\'s door names the account and the channel', last(c, 'matrix_open').args.route === 'comms/0-1/' + enc(rid('guild')));
  check('no conversation is drawn beside a Console room', !c.document.getElementById('sx-dock') && !c.document.querySelector('input[aria-label="Message"]'));
  const n = await boot({ hash: '#comms/0-1/' + enc(rid('guild')) + '/event/' + enc('$g1'), rooms: ['messages', 'system'], fixtures: ['messages', 'system'], merged: true });
  await settle(n, 120);
  check('a notification\'s route (a message in a channel) opens the window there', calls(n, 'matrix_open').some(x => x.args.route === 'comms/0-1/' + enc(rid('guild')) + '/event/' + enc('$g1')), JSON.stringify(calls(n, 'matrix_open').map(x => x.args)));
  const cold = await boot({ hash: '', rooms: ['messages', 'system'], fixtures: ['messages', 'system'], merged: true });
  check('a Console that only remembered Messages opens no window on its own', !calls(cold, 'matrix_open').length);
}

done();
