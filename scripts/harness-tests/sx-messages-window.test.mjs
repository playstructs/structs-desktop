// The Messages window (frontend/console/messages.html + messages-window.js): the Console's Messages code in a window
// of its own. Four columns (guild rail · conversations · the conversation · NOW and who is here), the doors between it
// and the app (matrix_open's route, matrix::show_room, matrix::compose, matrix_viewed_room, matrix_typing), how the
// Console reaches it, and how it holds at 840 and 640 layout px. The conversation itself and its cards are
// sx-messages / sx-chat-cards.
// Run from the repo root: node scripts/harness-tests/sx-messages-window.test.mjs
import { JSDOM } from './node_modules/jsdom/lib/api.js';
import { readFileSync } from 'node:fs';
import { boot, check, done, settle } from './_sx.mjs';

const read = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
/* The page's own script order, read from the page (a script added there is loaded here). */
const PAGE = read('frontend/console/messages.html');
const SCRIPTS = [...PAGE.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]).map(s => (s.startsWith('../') ? 'frontend/' + s.slice(3) : 'frontend/console/' + s));
const BODY = /<body([^>]*)>/.exec(PAGE)[1];
const HS = 'matrix.oh.test', ME = '@1-194:' + HS, rid = n => '!' + n + ':' + HS, enc = encodeURIComponent;

async function win({ hash = '#comms', search = '', fix = {}, width = 0, stored = {}, ms = 120, small = false } = {}) {
  const dom = new JSDOM('<!doctype html><body' + BODY + '><div id="sx-root"></div></body>', { url: 'https://app.test/console/messages.html' + search + hash, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  for (const k of Object.keys(stored)) w.localStorage.setItem(k, stored[k]);
  /* The window's width in layout px (jsdom lays nothing out): what the frame measures. */
  w.__WIDTH__ = width;
  /* A window under 1152 px (the window's own media query), for the fold of the context column. */
  if (small) w.matchMedia = q => ({ matches: /max-width: 1151px/.test(q), media: q, addEventListener() {}, removeEventListener() {} });
  Object.defineProperty(w.HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return this.id === 'workspace' ? w.__WIDTH__ : 0; } });
  w.eval(read('scripts/console-fixtures/_base.js'));
  w.eval(read('scripts/console-fixtures/messages.js'));
  Object.assign(w.__FIX__, fix);
  for (const f of SCRIPTS) w.eval(read(f));
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  await settle(w, ms);
  return w;
}
const $ = (w, s) => w.document.querySelector(s), $$ = (w, s) => [...w.document.querySelectorAll(s)];
const words = n => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');
const calls = (w, c) => w.__CALLS__.filter(x => x.command === c), last = (w, c) => calls(w, c).pop();
const click = async (w, node, ms = 80) => { node.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); await settle(w, ms); };
const go = async (w, hash, ms = 120) => { w.location.hash = hash; await settle(w, ms); };
const room = (name, tail) => '#comms/0-1/' + enc(rid(name)) + (tail || '');
const label = (w, l) => $$(w, 'a').find(a => a.getAttribute('aria-label') === l);
const field = w => $(w, '.mw-talk input[aria-label="Message"]');
const cls = (n, t) => !!n && (n.classList.contains('sui-text-' + t) || !!n.querySelector('.sui-text-' + t));
const M0 = await win({ ms: 60 }), MSG = M0.__MSG__;
const KESTREL = MSG.room('kestrel', 'Kestrel', 'direct', { player_id: '1-88', unread: 0 });
const LONG = MSG.room('kilgore', 'Kilgore Crabla – Guild of the Long Name', 'local', { canonical_alias: '#kilgore:' + HS, members: 9, unread: 3, mention: true });
const heard = rooms => Object.fromEntries(rooms.map(r => [r.room_id, { last_ts: Date.now() - 60000, last_talk_ts: Date.now() - 60000 }]));
const withRooms = (...extra) => ({ matrix_rooms: a => JSON.parse(JSON.stringify({ guild_id: a.guildId, rooms: Object.values(MSG.R).concat(extra), rally_room_id: rid('guild'), activity: Object.assign(MSG.activityOf(MSG.T), heard(extra)) })) });

/* ── The frame: four columns, no Console rail, no tab strip ─────────────── */
{
  const w = await win({ hash: room('guild') });
  check('the page is the Console\'s Messages code in a window: kit, services, shell, chat cards, the room, the window', ['frontend/console/kit.js', 'frontend/console/shell.js', 'frontend/console/chat-cards.js', 'frontend/console/room-messages.js', 'frontend/console/messages-window.js'].every(s => SCRIPTS.includes(s))
    && SCRIPTS.indexOf('frontend/console/chat-cards.js') < SCRIPTS.indexOf('frontend/console/room-messages.js') && SCRIPTS.indexOf('frontend/console/room-messages.js') < SCRIPTS.indexOf('frontend/console/messages-window.js') && /data-window="messages"/.test(BODY));
  check('four panels, in order: the rail, the conversations, the conversation, the context', $$(w, '#workspace > .sui-panel').map(p => ['mw-guilds', 'mw-list', 'mw-talk', 'mw-ctx'].find(c => p.classList.contains(c))).join(' ') === 'mw-guilds mw-list mw-talk mw-ctx');
  check('…and nothing of the Console around them: no rail, no tab strip, no needs-you icon', !$(w, '#sx-rail') && !$(w, '#sx-main') && !$(w, '.sui-screen-nav-item') && !$(w, '#sx-alerts'));
  check('who is playing is the Console\'s own account read (the window is trusted like the Console)', calls(w, 'desktop_account_context').length >= 1);
  check('the window\'s routes are never the Console\'s remembered screen', w.localStorage.getItem('structs.console.last-room') == null && w.localStorage.getItem('structs.console.last-route') == null);

  /* The rail */
  const rail = $(w, '.mw-guilds');
  const items = $$(w, '.mw-guilds .mw-rail-it').map(a => a.dataset.rail);
  check('the rail: direct messages, your guild\'s net, the galaxy\'s open rooms, browse', items.join(' ') === 'dm guild galaxy add', items.join(' '));
  const g = $(w, '.mw-guilds [data-rail="guild"]');
  check('your guild\'s tag, its unread count under it (Cluster 6; the guild room was read as it opened), lit while its room is on screen', /^OH6$/.test(words(g)) && g.getAttribute('aria-current') === 'page' && g.getAttribute('aria-label') === 'ORBITAL HYDRO, 6 unread', words(g) + ' ' + g.getAttribute('aria-label'));
  check('…a count that named you is amber and says @', !!$(w, '.mw-guilds [data-rail="dm"] .mw-at') && /@1/.test(words($(w, '.mw-guilds [data-rail="dm"]'))), words(rail));
  check('…one network only: there is no second guild tag (networks_as answers your own guild)', $$(w, '.mw-guilds [data-rail="guild"]').length === 1);
  await click(w, $(w, '.mw-guilds [data-rail="galaxy"]'), 150);
  check('the galaxy door shows the galaxy\'s rooms and opens one (Trade)', /GALAXY/.test(words($(w, '.mw-list'))) && /#TRADE/.test(words($(w, '.mw-list'))) && !/#CLUSTER/.test(words($(w, '.mw-list'))) && decodeURIComponent(w.location.hash).includes(rid('trade')), w.location.hash);
  await click(w, $(w, '.mw-guilds [data-rail="add"]'), 150);
  check('browse opens the room directory in the conversation\'s column', w.location.hash === '#comms/inbox/rooms' && /ROOMS/.test(words($(w, '.mw-talk'))) && calls(w, 'matrix_browse').length >= 1);
}

/* ── The conversations: who you speak as, the groups, the rows ───────────── */
{
  const w = await win({ hash: room('guild'), fix: withRooms(LONG) });
  const me = $(w, '.mw-me');
  check('who you speak as tops the conversations: portrait, SPEAKING AS, the name, the id', !!me && !!me.querySelector('.pp') && /^SPEAKING AS ?MARROW ?1-194$/.test(words(me)) && me.dataset.speaker === '1-194', words(me));
  await click(w, me, 150);
  const menu = $(w, '[data-speak-menu]');
  check('pressed, it opens the SPEAK AS list (identities that can send)', !!menu && !menu.hidden && /SPEAK AS/.test(words(menu)) && !!menu.querySelector('[data-speak="0-1#1-271"]') && /VANTA-017/.test(words(menu)) && !menu.querySelector('[data-speak="0-1#1-272"]'), words(menu));
  await click(w, [...menu.querySelectorAll('[data-speak="0-1#1-271"] a')].find(a => a.textContent === 'SPEAK AS'), 200);
  check('…a pick speaks as that identity here', w.location.hash === '#comms/' + enc('0-1#1-271') && calls(w, 'matrix_status').some(c => c.args.asPlayer === '1-271'), w.location.hash);

  const v = await win({ hash: room('guild'), fix: withRooms(LONG, MSG.room('mutedops', 'Muted Ops', 'local', { muted: true, unread: 4 })) });
  const list = $(v, '.mw-list'), cats = $$(v, '.mw-list .mw-cat').map(c => c.dataset.cat || c.dataset.quiet);
  check('the groups the data can tell apart: invited, pinned, rooms, objects, direct (no COMMAND/INDUSTRY: nothing says which is which)', cats.slice(0, 5).join(' ') === 'guild:invited guild:pinned guild:rooms guild:objects guild:direct' && !/COMMAND|INDUSTRY/.test(words(list)), cats.join(' '));
  const row = n => $(v, '.mw-list [data-room="' + rid(n) + '"]');
  check('a row is the room\'s name and its count; the room on screen is marked', /^#CLUSTER ?6$/.test(words(row('cluster'))) && row('guild').getAttribute('aria-current') === 'true' && row('guild').classList.contains('mw-on'), words(row('cluster')));
  check('an object\'s room leads with its mark (a planet)', !!row('ash').querySelector('.icon-planet') && /ASHFALL/.test(words(row('ash'))));
  check('C1: a long name that names you keeps its count at the right, a teal "@" pill (never dropped for its length), its name whole', !!row('kilgore').querySelector('.mw-ch-top > .sui-badge.mw-at-n') && words(row('kilgore').querySelector('.mw-at-n')) === '@3' && !cls(row('kilgore').querySelector('.mw-name'), 'warning') && /KILGORE CRABLA – GUILD OF THE LONG NAME/.test(words(row('kilgore'))), row('kilgore').outerHTML.slice(0, 300));
  check('…a short one keeps its @ count', words(row('tern').querySelector('.mw-at-n')) === '@1');
  check('C1: a room with unread is marked (its name stands out), its count plain; a read room is not', row('cluster').classList.contains('mw-unread') && words(row('cluster').querySelector('.mw-unread-n')) === '6' && !row('cluster').querySelector('.mw-at-n') && !row('sable').classList.contains('mw-unread') && !row('sable').querySelector('.sui-badge'));
  check('C1: a muted room shows no count, and is not marked', !!row('mutedops') && !row('mutedops').querySelector('.sui-badge') && !row('mutedops').classList.contains('mw-unread'), row('mutedops') && row('mutedops').outerHTML.slice(0, 200));
  check('rivals are red in DIRECT (a grudge: Kestrel)', cls(row('kestrel').querySelector('.mw-name'), 'destructive') && row('kestrel').dataset.rival === '1' && !row('tern').dataset.rival, row('kestrel').outerHTML.slice(0, 200));
  check('a person\'s row carries their presence dot', !!row('tern').querySelector('.dot.sx-here'));
  check('room state is words on the row\'s title, never a box and never a second line (10x: one line per conversation): invited, muted', /INVITED · FROM TERN/.test(row('war').title) && !/INVITED/.test(words(row('war'))) && !row('war').querySelector('.sui-badge') && !row('war').querySelector('.mw-meta') && row('war').dataset.invited === '1', row('war').title);
  check('machine rooms are not listed', !/WORK BUS/.test(words(list)));
  const fold = $(v, '[data-cat="guild:rooms"]');
  await click(v, fold);
  check('a group folds under its caret and remembers it', !row('cluster') && $(v, '[data-cat="guild:rooms"]').getAttribute('aria-expanded') === 'false' && /guild:rooms/.test(v.localStorage.getItem('structs.console.mw-fold') || ''));
  await click(v, $(v, '[data-cat="guild:rooms"]'));
  check('…and opens again', !!row('cluster'));
  check('the foot: BROWSE and a new message', /BROWSE/.test(words(list)) && !!label(v, 'New message'));
  await click(v, row('cluster'), 150);
  check('pressing a row opens that conversation here', decodeURIComponent(v.location.hash) === '#comms/0-1/' + rid('cluster') && /#CLUSTER/.test(words($(v, '.mw-talk .mw-head'))));
}

/* ── The conversation's head ─────────────────────────────────────────────── */
{
  const w = await win({ hash: room('guild') });
  const head = $(w, '.mw-talk .mw-head');
  check('A3 / W2 M1: the head: the room\'s name, its topic, then how many are here (online, not away)', /^#ORBITAL HYDRO/.test(words(head.querySelector('[data-head]'))) && words(head.querySelector('[data-topic]')) === 'GUILD CHANNEL · 4 HERE', words(head));
  check('…each act is an icon with its word and its name (10x): PING, MUTE, ROOM', ['Ping', 'Run this room'].every(l => label(w, l) && label(w, l).title === l && !!label(w, l).querySelector('.sui-icon-md')) && words(label(w, 'Ping')) === 'PING' && words(label(w, 'Run this room')) === 'ROOM', words(head));
  check('…its acts: PING, MUTED (a switch: the plain word MUTE while not muted, no badge), the room\'s menu', !!label(w, 'Ping') && !!label(w, 'Run this room') && head.querySelector('.mw-mute').getAttribute('aria-pressed') === 'false' && head.querySelector('.mw-mute').textContent === 'MUTE' && !head.querySelector('.mw-mute .sui-badge'));
  await click(w, head.querySelector('.mw-mute'), 120);
  check('MUTED mutes the room and then shows its own state', last(w, 'matrix_mute').args.muted === true && $(w, '.mw-head .mw-mute').getAttribute('aria-pressed') === 'true' && !!$(w, '.mw-head .mw-mute .sui-badge.sui-mod-solid'));
  await click(w, label(w, 'Ping'));
  check('PING opens the ping form above the line (nothing is sent by it)', !!$(w, '[data-ping-form]') && !calls(w, 'matrix_ping_post').length);
  const t = await win({ hash: room('trade') });
  check('a muted room\'s switch is on when it opens', $(t, '.mw-head .mw-mute').getAttribute('aria-pressed') === 'true');
  await click(t, label(t, 'Run this room'), 150);
  check('the room\'s menu runs the room (members, settings)', decodeURIComponent(t.location.hash) === '#comms/0-1/' + rid('trade') + '/manage');
  const o = await win({ hash: room('ash') });
  check('an object\'s room says what it is about on the topic line, its id on the title', /^PLANET · \d+ HERE$/.test(words($(o, '.mw-head [data-topic]'))) && / · 2-8812$/.test($(o, '.mw-head [data-topic]').title), words($(o, '.mw-head')));
}

/* ── The conversation: the unread line, NAMED YOU, sides, action lines, the line ── */
{
  const kest = { event_id: '$k9', sender: '@1-88:' + HS, sender_name: 'Kestrel', sender_tag: 'CW', player_id: '1-88', body: 'Nice planet. Shame about the fleet.', kind: 'text', self: false, admin: false, ts: Date.now() - 60000 };
  const w = await win({ hash: room('guild'), fix: { matrix_timeline: a => JSON.parse(JSON.stringify({ room: null, messages: (MSG.T[a.roomId] || []).concat(a.roomId === rid('guild') ? [kest] : []), seen: null })) } });
  await settle(w, 100);
  const text = words($(w, '.mw-talk'));
  check('the unread line divides what is new', /NEW · 2/.test(text), text.slice(0, 300));
  const named = $(w, '[data-event="$g7"]');
  check('a message that names you stands out its whole width, and says so', named.classList.contains('ms-named') && /NAMED YOU/.test(words(named)) && !$(w, '[data-event="$g1"]').classList.contains('ms-named'));
  const kn = $(w, '[data-event="$k9"] [data-dossier="1-88"] .sui-text-label'), tn = $(w, '[data-event="$g1"] [data-dossier="1-61"] .sui-text-label');
  check('authors are coloured by side: a rival red, ours teal, with their own faces', cls(kn, 'destructive') && cls(tn, 'primary') && !!$(w, '[data-event="$g1"] .pp'), (kn && kn.className) + ' / ' + (tn && tn.className));
  check('your own messages say YOU', /^YOU/.test(words($(w, '[data-event="$g3"]'))));
  check('in this window the line has no SPEAKING AS of its own (the portrait at the top says who you are); its face stays', !$(w, '.mw-talk [data-speaking]') && !!$(w, '.mw-talk [data-speaker="1-194"]') && !/SPEAKING AS/.test(words($(w, '.mw-talk'))));
  const wing = await win({ hash: room('wing') });
  const acts = $$(wing, '.mw-talk [data-kind="event"]').map(words);
  check('what the room\'s own lines say is an action line, IRC\'s "* …", with no author', acts.length >= 2 && acts.every(a => a.startsWith('* ')) && ['ILEX', 'SABLE', 'WREN', 'TERN'].every(n => acts.some(a => a.includes(n))) && !$(wing, '.mw-talk [data-kind="event"] .ms-author'), acts.join(' | '));
  /* typing */
  const f = field(w);
  f.value = 'Holding'; f.dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w, 30);
  const on = last(w, 'matrix_typing');
  check('writing says so to the room (matrix_typing), as the account on screen', !!on && on.args.typing === true && on.args.roomId === rid('guild') && on.args.guildId === '0-1' && on.args.expectedActor === ME, JSON.stringify(on && on.args));
  f.value = ''; f.dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w, 30);
  check('…and stops when the line empties', last(w, 'matrix_typing').args.typing === false);
  f.value = '/help'; f.dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w, 30);
  check('…a command is not writing to the room', last(w, 'matrix_typing').args.typing === false && calls(w, 'matrix_typing').filter(c => c.args.typing).length === 1);
}

/* ── The context column: NOW, and who is here by rank ──────────────────── */
{
  const w = await win({ hash: room('guild') });
  await settle(w, 150);
  const now = $(w, '.mw-ctx [data-now]'), rows = $$(w, '.mw-ctx [data-raid]');
  check('NOW: the live raids that are ours or against us, and those on this room\'s members', !!now && !now.hidden && rows.map(r => r.dataset.raid).sort().join(' ') === '2-223 2-61 2-8812', rows.map(r => r.dataset.raid).join(' '));
  const ours = $(w, '[data-raid="2-8812"]'), theirs = $(w, '[data-raid="2-223"]'), mate = $(w, '[data-raid="2-61"]');
  check('…W2 H3: ours teal, a raid on us or a guild-mate yellow (our trouble), red only for the rival\'s own name: each a side row (art · name / reading · one verb), by the planet\'s name', ours.dataset.side === 'ours' && !!ours.querySelector('.cc-side-row.cc-ours') && theirs.dataset.side === 'theirs' && !!theirs.querySelector('.cc-side-row.cc-warn') && !!mate.querySelector('.cc-side-row.cc-warn') && !mate.querySelector('.cc-red, .cc-them') && /OYMOP MAJOR/.test(words(theirs)) && /NEGA HALVOR/.test(words(mate)) && [ours, theirs, mate].every(r => !!r.querySelector('.cc-tile') && !!r.querySelector('.cc-side-name') && !!r.querySelector('.cc-read') && r.querySelectorAll('.cc-side-verb').length === 1 && !r.querySelector('.cc-door')), words(now));
  check('…a raid nobody here is in is not listed, nor an ended one', !$(w, '[data-raid="2-3000"]') && !$(w, '[data-raid="2-7102"]'));
  check('…W2 M8: a raid leads with where it stands (SHIELD DOWN, from its chain status), else how long it has stood ("3 MIN AGO"); the raider named in red', /SHIELD DOWN/.test(words(mate.querySelector('.cc-read'))) && / AGO$/.test(words(ours.querySelector('.cc-read'))) && /BY KESTREL/.test(words(theirs)) && cls([...theirs.querySelectorAll('.cc-read .sui-text-label')].find(l => /BY KESTREL/.test(l.textContent)), 'destructive') && /BY TRENDY/.test(words(mate)), [ours, theirs, mate].map(words).join(' | '));
  check('…a raid on a planet of ours leads to RESPOND, as its room\'s head does; others VIEW on the map', theirs.dataset.respond === '2-223' && !ours.dataset.respond && !mate.dataset.respond && words(theirs.querySelector('.cc-side-verb')) === 'RESPOND' && words(ours.querySelector('.cc-side-verb')) === 'VIEW');
  check('A1: NOW, most urgent first, five at most: the raid on you, the raid on a guild-mate, the power ask (its own chip, ADD POWER), your raid', $$(w, '.mw-ctx [data-now] .mw-nowrow').map(r => r.dataset.now).join(' ') === 'raid raid power_ask raid' && $$(w, '.mw-ctx [data-now] .mw-nowrow').length <= 5, $$(w, '.mw-ctx [data-now] .mw-nowrow').map(r => r.dataset.now).join(' '));
  check('…the power ask is ChatCards\' own unit in its side form: named by who asked, one number (SHORT 20W), ADD', !!$(w, '.mw-ctx [data-now] .cc-now[data-kind="power_ask"]') && words($(w, '.mw-ctx [data-now] .cc-now[data-kind="power_ask"] .cc-side-name')) === 'LARCH' && /SHORT 20W/.test(words($(w, '.mw-ctx [data-now] .cc-now[data-kind="power_ask"] .cc-read'))) && !/NEEDS/.test(words($(w, '.mw-ctx [data-now] .cc-now[data-kind="power_ask"]'))));
  await click(w, theirs.querySelector('.cc-main'));
  check('…RESPOND opens the Console on that raid (the whole row is its verb)', last(w, 'open_console_window').args.route === 'armada/raids/planet/2-223' && !calls(w, 'mcp_raid_view_open').some(c => c.args.planetId === '2-223'));
  await click(w, ours.querySelector('.cc-side-verb'));
  check('…a raid opens on the map', calls(w, 'mcp_raid_view_open').some(c => c.args.planetId === '2-8812'));
  const ppl = $(w, '.mw-ctx [data-people]'), txt = words(ppl);
  check('A1 HERE / W2 M1: counts who is online (the away are a count of their own)', /^HERE · 4/.test(txt), txt);
  check('…everyone online, owners first with mIRC\'s @, moderators +, you marked YOU', $(w, '[data-nick="1-194"]').dataset.rank === 'owner' && /^@MARROW/.test(words($(w, '[data-nick="1-194"]'))) && /YOU$/.test(words($(w, '[data-nick="1-194"]'))) && $$(w, '.mw-ctx [data-people] [data-nick]')[0].dataset.nick === '1-194' && !!$(w, '[data-nick="1-61"] .dot.sx-here'), txt);
  check('…then how many are away (one line, not a row each)', !$(w, '[data-nick="1-322"]') && !!$(w, '.mw-ctx [data-people] [data-away]') && $(w, '.mw-ctx [data-people] [data-away]').dataset.away === '1' && /1 AWAY/.test(txt), txt);
  check('…rivals red; the longest callsign is whole', $(w, '[data-nick="1-88"]').dataset.rival === '1' && cls($(w, '[data-nick="1-88"] .mw-name'), 'destructive') && /LORRAINE-HAMILTON/.test(words($(w, '[data-nick="1-172"]'))));
  check('…who is offline is not listed; ALL N (the room\'s own member count) opens the room\'s members', !$(w, '[data-nick="1-1204"]') && /ALL 5,078$/.test(txt), txt);
  check('…a name opens the player menu (DM · PROFILE · …)', !!$(w, '[data-nick="1-61"] a[aria-haspopup="menu"]'));
  check('A1: the column reads NOW, then PINNED, then HERE', $$(w, '.mw-ctx .mw-fit > .sx-sec').map(x => (x.dataset.now && 'now') || (x.dataset.people && 'here') || (/^PINNED/.test(words(x)) && 'pinned') || '?').join(' ') === 'now pinned here', $$(w, '.mw-ctx .mw-fit > .sx-sec').map(x => words(x).slice(0, 12)).join(' | '));
  check('review #15: NOW names the planet (its room\'s name where the map has none, the id on its title) and says what it is', /YOUR RAID/.test(words(ours)) && /RAID ON YOU/.test(words(theirs)) && /RAID ON GUILD/.test(words(mate)) && !/^2-8812/.test(words(ours)) && /2-8812/.test(ours.querySelector('.cc-name').title), [ours, theirs, mate].map(words).join(' | '));

  /* A direct conversation with a rival: their raids, their stance, the enemy theme */
  const k = await win({ hash: '#comms/dm/1-88', fix: withRooms() });
  await settle(k, 200);
  const talk = $(k, '.mw-talk'), head = $(k, '.mw-talk .mw-head');
  check('a rival\'s conversation is drawn in the enemy theme, their name red', talk.classList.contains('sui-theme-enemy') && cls(head.querySelector('[data-head]'), 'destructive'), talk.className);
  check('…the topic line says whose side; W2 H4: their raid on YOU is said once, in BETWEEN YOU, while the column shows', /\[CW\] · RIVAL$/.test(words(head.querySelector('[data-topic]'))) && !/RAIDING/.test(words(head.querySelector('[data-topic]'))), words(head));
  check('…the head\'s acts: challenge them, the map of their planet, MUTED, the menu', !!label(k, 'Challenge KESTREL') && $$(k, '.mw-head a').some(a => /^Map of /.test(a.getAttribute('aria-label') || '')) && !!head.querySelector('.mw-mute') && !label(k, 'Ping'), words(head) + ' ' + $$(k, '.mw-head a').map(a => a.getAttribute('aria-label')).join(','));
  const side = words($(k, '.mw-ctx'));
  const btw = $(k, '.mw-ctx [data-between]');
  check('A2 BETWEEN YOU: how often they hit one of yours (the war lists: attacks, not only raids), how often you hit them', !!btw && !btw.hidden && btw.querySelector('[data-hit]').dataset.hit === '3' && /HIT YOU ?3 TIMES/.test(words(btw)) && btw.querySelector('[data-you-hit]').dataset.youHit === '1' && /YOU HIT ?1 TIME/.test(words(btw)) && $$(k, '.mw-ctx [data-hit]').length === 1, btw ? words(btw) : words($(k, '.mw-ctx')));
  check('…the last battle between you, by the planet\'s name, what it is now and its VIEW (after ACTIONS)', btw.querySelector('[data-last]').dataset.last === '2-223' && /OYMOP MAJOR/.test(words(btw)) && btw.querySelector('[data-last]').dataset.outcome === 'RAIDING YOU' && /RESPOND$/.test(words(btw.querySelector('[data-last]'))) && btw.querySelector('[data-last]').dataset.respond === '2-223' && !!btw.previousElementSibling, words(btw));
  check('…W2 H4: no NOW in a direct conversation: who they are (STANCE RIVAL), their acts, then what is between you', !/^NOW/.test(side) && !$(k, '.mw-ctx [data-now]') && /^DIRECT/.test(side) && /STANCE ?RIVAL/.test(side) && !!$(k, '.mw-ctx [data-rival="1"]') && !!$(k, '.mw-ctx [data-between]'), side.slice(0, 240));
  k.__TAURI__.core.invoke('open_console_window', {}); /* (a mark: RESPOND from LAST opens the Console on the raid) */
  await click(k, $(k, '.mw-ctx [data-between] [data-last] a'), 60);
  check('…W2 H4: LAST\'s RESPOND opens the Console on that raid', calls(k, 'open_console_window').pop().args.route === 'armada/raids/planet/2-223');
  const t = await win({ hash: '#comms/dm/1-61' });
  await settle(t, 150);
  check('a guild-mate\'s conversation stays in the player theme, no RIVAL', $(t, '.mw-talk').classList.contains('sui-theme-player') && !/RIVAL/.test(words($(t, '.mw-talk .mw-head'))));
  check('A2: with nothing between you (no raid either way, no attacks), BETWEEN YOU is absent', !$(t, '.mw-ctx [data-between]') && !/BETWEEN YOU/.test(words($(t, '.mw-ctx'))), words($(t, '.mw-ctx')).slice(0, 200));
}

/* ── #10: a raid on a planet of yours puts RESPOND in its room; a guild-mate's does not ── */
{
  const raided = Object.assign({}, MSG.REFS['2-223'], { raided: true, shield: 40 });
  const fix = { matrix_refs: a => ({ refs: a.ids.map(id => (id === '2-223' ? raided : MSG.REFS[id])).filter(Boolean) }) };
  const w = await win({ hash: '#comms/object/2-223', fix });
  await settle(w, 150);
  const r = $(w, '[data-respond="2-223"]');
  check('your raided planet\'s room offers RESPOND (the Raids page\'s acts)', !!r && /RESPOND/.test(words(r)));
  if (r) await click(w, r);
  check('…which opens the Console on that raid', last(w, 'open_console_window') && last(w, 'open_console_window').args.route === 'armada/raids/planet/2-223', JSON.stringify(last(w, 'open_console_window')));
  const o = await win({ hash: room('ash') });
  await settle(o, 150);
  check('a raided planet that is not yours: WATCH only (one visiting fleet per planet; you guard only your own)', !$(o, '[data-subject="2-8812"] [data-respond]') && /WATCH/.test(words($(o, '[data-subject="2-8812"]'))));
}

/* ── Doors out: the Console, a page, a link ─────────────────────────────── */
{
  const w = await win({ hash: room('guild') });
  w.Shell.dossier('1-61'); await settle(w, 30);
  check('a name opens that player\'s page in the Console', last(w, 'open_console_window').args.route === 'lab/dossier/1-61');
  w.Shell.go('#energy/offers'); await settle(w, 30);
  check('a route to another area opens the Console there; this window stays on its conversation', last(w, 'open_console_window').args.route === 'energy/offers' && decodeURIComponent(w.location.hash) === '#comms/0-1/' + rid('guild'));
  const a = w.document.createElement('a'); a.href = '#armada/raids'; a.textContent = 'RAIDS'; $(w, '.mw-talk .mw-fit').append(a);
  await click(w, a, 30);
  check('a link written as a Console route opens the Console too', last(w, 'open_console_window').args.route === 'armada/raids' && !/armada/.test(w.location.hash));
  w.Shell.messagesDock({ playerId: '1-61' }); await settle(w, 150);
  check('a Messages door inside the window is a route here', w.location.hash === '#comms/dm/1-61' && !calls(w, 'matrix_open').length);
}

/* ── The app's doors in: a route, a room, a draft — on boot and live ───── */
{
  let w = await win({ hash: '#comms', fix: { matrix_take_pending_room: { route: 'comms/dm/1-1204' }, matrix_take_pending_draft: { text: 'SAY 2-8812 shield is down' } }, ms: 250 });
  check('on boot the window takes what it was asked to show (a route) and opens there', calls(w, 'matrix_take_pending_room').length === 1 && w.location.hash === '#comms/dm/1-1204', w.location.hash);
  await settle(w, 150);
  check('…and a draft lands in the line, never sent', /SAY 2-8812 shield is down/.test(field(w).value) && !calls(w, 'matrix_send').length, field(w) && field(w).value);
  w = await win({ hash: '#comms', fix: { matrix_take_pending_room: { guild_id: '0-1', room_id: rid('cluster') } }, ms: 250 });
  check('a pending room (matrix_message_player, a share) opens that room', decodeURIComponent(w.location.hash) === '#comms/0-1/' + rid('cluster'));
  w.__EMIT__('matrix::show_room', { route: 'comms/object/2-8812' }); await settle(w, 200);
  check('matrix::show_room with a route opens it while the window is up', w.location.hash === '#comms/object/2-8812');
  w.__EMIT__('matrix::show_room', { route: 'armada/raids' }); await settle(w, 100);
  check('…a route that is not Messages is ignored', w.location.hash === '#comms/object/2-8812');
  w.__EMIT__('matrix::show_room', { guild_id: '0-1', room_id: rid('tern') }); await settle(w, 200);
  check('matrix::show_room with a room opens that room', decodeURIComponent(w.location.hash) === '#comms/0-1/' + rid('tern'));
  field(w).value = 'Two more';
  w.__EMIT__('matrix::compose', { text: '9-61 is away' }); await settle(w, 40);
  check('matrix::compose puts the draft after what is already written, never sent', field(w).value === 'Two more 9-61 is away ' && !calls(w, 'matrix_send').length, JSON.stringify(field(w).value));
  check('the conversation on screen is reported (matrix_viewed_room), and a new one replaces it', calls(w, 'matrix_viewed_room').some(c => c.args.roomId === rid('tern') && c.args.guildId === '0-1'), JSON.stringify(calls(w, 'matrix_viewed_room').map(c => c.args)));
  w.dispatchEvent(new w.Event('blur')); Object.defineProperty(w.document, 'hidden', { configurable: true, get: () => true }); w.document.dispatchEvent(new w.Event('visibilitychange')); await settle(w, 30);
  check('…and forgotten when the window is hidden', JSON.stringify(last(w, 'matrix_viewed_room').args) === '{}', JSON.stringify(last(w, 'matrix_viewed_room').args));
}

/* ── A window kept for one identity (?as=1-271) ─────────────────────────── */
{
  const w = await win({ hash: '#comms', search: '?as=1-271', fix: { matrix_take_pending_room: { route: 'comms/dm/1-61' } }, stored: { 'structs.console.speak-as': '0-1' }, ms: 250 });
  check('it reads its own identity\'s status and speaks as it', calls(w, 'matrix_status').some(c => c.args.asPlayer === '1-271') && /VANTA-017 ?1-271/.test(words($(w, '.mw-me'))), words($(w, '.mw-me')));
  check('it never takes the primary\'s pending target, nor changes the remembered voice', !calls(w, 'matrix_take_pending_room').length && w.localStorage.getItem('structs.console.speak-as') === '0-1');
  w.__EMIT__('matrix::show_room', { route: 'comms/dm/1-61' }); await settle(w, 120);
  check('a Console route is for the primary\'s window, not this one', w.location.hash !== '#comms/dm/1-61');
  await click(w, $(w, '.mw-me'), 150);
  const pick = [...$$(w, '[data-speak="0-1"] a')].find(a => a.textContent === 'SPEAK AS');
  if (pick) await click(w, pick, 80);
  check('another voice opens its own window (the primary\'s), this one stays', !!pick && calls(w, 'open_chat_window').length === 1 && w.location.search === '?as=1-271', String(!!pick));
}

/* ── Width: 840 holds all four; the context gives way, then the rail folds ── */
{
  const w = await win({ hash: room('guild'), width: 840 });
  const host = $(w, '#workspace');
  check('at 840 layout px all four columns stand', !host.classList.contains('mw-no-ctx') && !host.classList.contains('mw-no-rail') && $(w, '.mw-foot').hidden);
  w.__WIDTH__ = 720; w.dispatchEvent(new w.Event('resize')); await settle(w, 20);
  check('narrower, the context column gives way first', host.classList.contains('mw-no-ctx') && !host.classList.contains('mw-no-rail'));
  w.__WIDTH__ = 640; w.dispatchEvent(new w.Event('resize')); await settle(w, 20);
  check('at 640 the rail folds into the foot of the conversations, with the same doors', host.classList.contains('mw-no-rail') && !$(w, '.mw-foot').hidden && $$(w, '.mw-foot .mw-rail-it').map(a => a.dataset.rail).join(' ') === 'dm guild galaxy add');
  const css = read('frontend/console/kit.css'), block = css.slice(css.indexOf('/* ── Messages window'));
  check('the layout px match the design (rail 52 = the design\'s 44 plus SUI\'s panel frame, its list with no scrollbar; conversations 192, context 172), nothing scrolls sideways', /\.mw-guilds \{ width: 52px; \}/.test(block) && /\.mw-guilds \.mw-scroll \{ scrollbar-width: none; \}/.test(block) && /\.mw-list \{ width: 192px; \}/.test(block) && /\.mw-ctx \{ width: 172px; \}/.test(block) && /#workspace\.mw-frame \{[^}]*overflow: hidden/.test(block) && /\.mw-name \{[^}]*overflow-wrap: break-word/.test(block));
  check('every rule of the window is scoped to its own page (map-window.css has mw- classes of its own)', block.split('\n').filter(l => /^\s*[.#a-z]/.test(l) && /\{/.test(l)).every(l => /^(html\[data-text="(medium|large|small|xlarge)"\] )?body\[data-window="messages"\]/.test(l.trim())));
  /* The longest names: an unnamed planet's room is its owner's, a guild named in Hangul */
  const A = MSG.ACCOUNT, data = JSON.stringify({ rooms: A.rooms, activity: A.activity() });
  const l = await win({ hash: room('guild'), fix: { matrix_rooms: a => Object.assign({ guild_id: a.guildId, rally_room_id: rid('guild') }, JSON.parse(data)) }, ms: 300 });
  check('an unnamed planet\'s room is said by its owner\'s name', /MARILYN-FENWICK'S PLANET/.test(words($(l, '.mw-list'))), words($(l, '.mw-list')).slice(0, 400));
  await click(l, $(l, '.mw-guilds [data-rail="galaxy"]'), 200);
  check('a guild room named in Hangul is listed whole in the galaxy', /우주상사/.test(words($(l, '.mw-list'))));
}

/* ── Review round 2 and 3: the panel's and the players' findings ─────────── */
{
  const css = read('frontend/console/kit.css'), block = css.slice(css.indexOf('/* ── Messages window'));
  /* #2 / 10x: the window's own step, so the layout is 900–1100 px wide whatever the window */
  const steps = [...block.matchAll(/@media \(min-width: (\d+)px\) and \(min-height: (\d+)px\) \{ body\[data-window="messages"\] \{ --mw-step: ([\d.]+); \} \}/g)].map(m => [+m[1], +m[2], +m[3]]);
  const stepAt = (w, h) => steps.filter(([mw, mh]) => w >= mw && h >= mh).reduce((a, x) => Math.max(a, x[2]), 1);
  check('10x the window\'s own scale step: ×2 from 2160 wide, ×1.75 from 1800 (the Console\'s 1080p step), ×1.5 from 1350, ×1.25 from 1152, ×1 below; height does not cancel it below 1000 (1920×994 is ×1.75)', stepAt(1920, 994) === 1.75 && stepAt(2200, 1100) === 2 && stepAt(1440, 900) === 1.5 && stepAt(1280, 800) === 1.25 && stepAt(1024, 640) === 1 && stepAt(2880, 1600) === 3 && stepAt(3840, 2100) === 4, JSON.stringify(steps));
  check('10x every step lays out 900–1100 px wide at the sizes players run (1920×994, 1440×900, 1280×800, 1024×640, 4K)', [[1920, 994], [1440, 900], [1280, 800], [1024, 640], [2880, 1600], [3840, 2100]].every(([w, h]) => w / stepAt(w, h) >= 900 && w / stepAt(w, h) <= 1100));
  check('10x the player\'s TEXT SIZE multiplies the step, never under ×1; the Console\'s tiers untouched', /body\[data-window="messages"\] \{ --mw-step: 1; --mw-text: 1; --sx-scale: max\(1, calc\(var\(--mw-step\) \* var\(--mw-text\)\)\);/.test(block) && /html\[data-text="large"\] body\[data-window="messages"\] \{ --mw-text: 1\.3333; \}/.test(block) && /html\[data-text="small"\] body\[data-window="messages"\] \{ --mw-text: 0\.6667; \}/.test(block) && /html \{ --sx-tier: 1; --sx-size: 0\.75;/.test(css) && !/--sx-scale: 1\.25/.test(block));
  check('10x / real r1 M1: the conversation is drawn in screen pixels (24 words: capitals 18 over the author\'s 16; 12 times and quiet lines, 40 faces), the words in a block no wider than a line reads', /\.ms-prose \{[^}]*font-size: calc\(24px \/ var\(--mw-step\)\); line-height: calc\(32px \/ var\(--mw-step\)\)[^}]*max-width: 68ch/.test(block) && /\.ms-time \{ font-size: calc\(12px \/ var\(--mw-step\)\)/.test(block) && /\.ms-gut \.pp \{ width: calc\(40 \* var\(--mw-px\)\)/.test(block) && /\.ms-log > \.ms-act \.sui-text-label \{ font-size: calc\(12px \/ var\(--mw-step\)\)/.test(block));
  check('10x a message\'s acts are a bar shown on pointer or keyboard focus (never a click\'s leftover focus), never a standing column', /\.ms-tools \{[^}]*position: absolute[^}]*opacity: 0/.test(block) && /\.ms-msg:hover > \.ms-tools, body\[data-window="messages"\] \.ms-msg:has\(:focus-visible\) > \.ms-tools/.test(block) && /\.ms-cont:hover \.ms-gut::before, body\[data-window="messages"\] \.ms-cont:has\(:focus-visible\) \.ms-gut::before \{ visibility: visible; \}/.test(block) && !/\.ms-msg:focus-within > \.ms-tools/.test(block));
  /* #7, #15, #17 */
  check('#7 a short conversation sits on the line (bottom-anchored)', /\.mw-talk \[role="log"\] > :first-child \{ margin-top: auto; \}/.test(block));
  check('#15 a NOW age never breaks from its unit', /\.mw-age \{ flex: none; white-space: nowrap; \}/.test(block));
  const OPS = MSG.room('ops', 'Harbour Watch', 'local', { canonical_alias: '#ops:' + HS, members: 212, unread: 4 });
  const w = await win({ hash: room('guild'), fix: withRooms(LONG, OPS) });
  await settle(w, 120);
  check('#17 NAMED YOU covers the whole message, its chips included (the outer message)', $(w, '[data-event="$g7"]').classList.contains('ms-named') && /\.ms-named \{[^}]*padding/.test(block));
  /* #4 the author's name is never cut */
  const author = $(w, '[data-event="$g1"] .ms-author');
  check('#4 an author\'s name wraps between its words, never an ellipsis', !!author && !author.classList.contains('el') && author.classList.contains('ms-wrap') && !author.querySelector('.el'));
  /* #16 one line per row; a long name drops its count */
  const og = $(w, '.mw-list [data-room="' + rid('guild') + '"]'), cl = $(w, '.mw-list [data-room="' + rid('cluster') + '"]');
  check('r8 R7-16 / R8-4: an unread count is the unread style (the body colour), not guild teal (@ stays amber); every NOW row is the column\'s width (one age column)', /\.mw-ch-top > \.sui-badge\.sui-mod-default \{ color: var\(--text-body\); border-color: currentColor; \}/.test(readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8')) && /\.mw-now \{ align-self: stretch; box-sizing: border-box; \}/.test(readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8')));
  { const k = read('frontend/console/kit.css'), mwSrc = read('frontend/console/messages-window.js');
    check('r9 N4 / N5: a conversation name takes a second line before it shrinks, and only a word too wide steps the whole list; a HERE name that steps steps its list; NOW\'s stance at the list\'s label size', /shape\(name\.querySelector\('\.sui-text-label'\) \|\| name\)\.broken/.test(mwSrc) && /\.mw-col:has\(\.mw-ch\.mw-ch-small\) \.mw-ch/.test(k) && /\[data-people\]:has\(\.mw-nick\.mw-long\) \.mw-nick \.mw-name/.test(k) && /\.mw-now \.mw-now-said > \.mw-verb \{ font-size: var\(--mw-list\);/.test(k)); }
  { const k = read('frontend/console/kit.css');
    check('r10 N11 / N12: when HERE\'s names step down its own labels step with them (a name never below its list\'s labels); NOW\'s age is no longer 8 px at the x1.25 step', /\[data-people\]:has\(\.mw-nick\.mw-long\) \.sui-data-card-body \.mw-hint/.test(k) && !/max-width: 1349px\) \{ body\[data-window="messages"\] \.mw-now-said > \.mw-verb, body\[data-window="messages"\] \.mw-now-said > \.mw-age/.test(k)); }
  check('#16 a short name is one line with its count', cl.querySelector('.mw-name').classList.contains('mw-one') && !!cl.querySelector('.sui-badge'));
  await go(w, room('cluster'));
  const og2 = $(w, '.mw-list [data-room="' + rid('ops') + '"]'), ln = $(w, '.mw-list [data-room="' + rid('kilgore') + '"]');
  check('#16 / r3 C1 …a long one with unread keeps its count at the right (the owner saw none), "@" teal when it named you; only a name too long for the column wraps', words(og2.querySelector('.mw-unread-n')) === '4' && og2.querySelector('.mw-name').classList.contains('mw-one') && !cls(og2.querySelector('.mw-name'), 'primary') && !cls(og2.querySelector('.mw-name'), 'hint') /* r6 R6-10: unread is bright (not hint), never teal: teal is a guild-mate */ && !!ln.querySelector('.mw-at-n') && !cls(ln.querySelector('.mw-name'), 'warning') && !ln.querySelector('.mw-name').classList.contains('mw-one'), og2.outerHTML.slice(0, 200));
  /* #21 EARLIER rides in the first day divider */
  const dv = $(w, '.mw-talk [data-earlier]');
  check('#21 EARLIER rides in the first day\'s divider: one header, not two', !!dv && /^EARLIER·/.test(words(dv)) && !$$(w, '.mw-talk .ln').some(l => words(l) === 'EARLIER'), dv && words(dv));
  /* #25 the title */
  check('#25 the window\'s title names the conversation', w.document.title === 'Structs · Messages · #CLUSTER', w.document.title);
  /* #23 each room's own people */
  const t = await win({ hash: room('trade') });
  await settle(t, 150);
  check('#23 a room\'s people are its own (matrix_members for the open room)', last(t, 'matrix_members').args.roomId === rid('trade') && /HERE · 2/.test(words($(t, '.mw-ctx [data-people]'))) && !$(t, '[data-nick="1-61"]'), words($(t, '.mw-ctx [data-people]')));
  /* #8 only glyphs the pixel face draws */
  const K = w.Kit;
  check('#8 K.up draws only what the face has: straight apostrophes, ~ for ≈, a count 3× as 3 TIMES; ranges through K.range (A TO B)', K.up('Sable\u2019s offer') === "SABLE'S OFFER" && K.up('raiding · \u2248 1 min') === 'RAIDING · ~1 MIN' && K.up('raided you 3\u00d7') === 'RAIDED YOU 3 TIMES' && K.up('Kilgore Crabla \u2013 Guild') === 'KILGORE CRABLA \u2013 GUILD' && K.up('\u00d71') === '\u00d71' && K.range('250 W', '3.2 KW') === '250 W TO 3.2 KW');
  /* players #1: an ask for power can be answered here */
  check('the object pages\' tickets are in the window (RAID after a claim, RALLY), loaded in the Console\'s order; nothing they register needs the Console\'s rooms', ['frontend/console/room-messages.js', 'frontend/console/dossier.js', 'frontend/console/objects.js', 'frontend/console/needs.js'].every((f, i, a) => SCRIPTS.indexOf(f) > (i ? SCRIPTS.indexOf(a[i - 1]) : -1)) && !!w.ObjPages && typeof w.ObjPages.rallyTicket === 'function' && typeof w.ObjPages.raidTicket === 'function' && !!w.Dossier && !!$(w, '.mw-talk .mw-head'));
  check('players #1 needs.js is in the window (an ask for power offers ADD POWER where you may add power)', SCRIPTS.includes('frontend/console/needs.js') && !!w.NeedsView && typeof w.NeedsView.addPower === 'function');
  /* players #23 the rival theme */
  const k = await win({ hash: room('kestrel') });
  await settle(k, 200);
  check('players #23 a rival\'s DM is in the list (red) and opens in the enemy theme', $(k, '.mw-list [data-room="' + rid('kestrel') + '"]').dataset.rival === '1' && $(k, '.mw-talk').classList.contains('sui-theme-enemy') && !$(k, '.mw-talk').classList.contains('sui-theme-player'));
}

/* ── 10x panels: one line per conversation, the context column (CHAT_10X_SPEC) ───────────────────────────── */
{
  const w = await win({ hash: room('guild'), width: 960 });
  await settle(w, 150);
  const host = $(w, '#workspace'), row = n => $(w, '.mw-list [data-room="' + rid(n) + '"]');
  check('10x a full-size layout (900–1100 px) gives the conversations and the context their wider measure', host.classList.contains('mw-roomy'));
  const css = read('frontend/console/kit.css'), block = css.slice(css.indexOf('/* ── Messages window, the panels'));
  check('10x …224 each, in its own scoped block; a name 16 screen px at ×2 and up, 12 below; faces in screen px', /\.mw-frame\.mw-roomy \.mw-list \{ width: 224px; \}/.test(block) && /\.mw-frame\.mw-roomy \.mw-ctx \{ width: 224px; \}/.test(block) && /--mw-name: calc\(16px \/ var\(--mw-step\)\)/.test(block) && /--mw-name: calc\(12px \/ var\(--mw-step\)\)/.test(block) && block.split('\n').filter(l => /^\s*[.#a-z]/.test(l) && /\{/.test(l)).every(l => /^body\[data-window="messages"\]/.test(l.trim())));
  check('review #2/#17: a name in the list is never clipped (an id cut reads as another object): it wraps between words, one size under the authors\' (12 screen px)', /\.mw-ch \.mw-name\.mw-one, body\[data-window="messages"\] \.mw-ch \.mw-name\.mw-one > \.sui-text-label \{ white-space: normal; overflow: visible; text-overflow: clip/.test(block) && /--mw-list: calc\(12px \/ var\(--mw-step\)\)/.test(block) && !!row('ash').querySelector('.mw-name .sx-id'));
  const tern = row('tern');
  check('r4 R4-2/R4-5 · r5 R5-3: in HERE a name that does not fit steps down (measured, not counted), then drops its YOU/AWAY, and stays beside its face; names in their side colour (you the accent, a rival red, a guild-mate teal)', !!$(w, '[data-nick="1-172"]').ccFit && $(w, '[data-nick="1-172"]').ccFit.steps.join() === 'mw-notail,mw-long,mw-tight,mw-noface' /* r10 N11: size and the dot's gap before the faces */ && !$(w, '[data-nick="1-172"]').classList.contains('mw-long') /* r5 R5-3: measured (no layout here: its own size), never counted */ && cls($(w, '[data-nick="1-194"] .mw-name'), 'accent') && cls($(w, '[data-nick="1-88"] .mw-name'), 'destructive') && cls($(w, '[data-nick="1-61"] .mw-name'), 'primary') && /\.mw-nick \{ flex-wrap: nowrap; \}/.test(block) && /\.mw-nick\.mw-long \.mw-name/.test(block), ['1-172', '1-61', '1-194', '1-88'].map(id => { const n = $(w, '[data-nick="' + id + '"]'); return id + ':' + (n ? n.className + ' ' + (n.querySelector('.mw-name') || {}).outerHTML : 'none'); }).join(' | ').slice(0, 900));
  check('10x a person\'s row is one line: their face with the presence dot on its corner, the name, the count', !!tern.querySelector('.mw-ch-top > .mw-lead.mw-lead-face > .pp') && !!tern.querySelector('.mw-lead-face > .dot') && !tern.querySelector('.mw-meta') && tern.children.length === 1, tern.outerHTML.slice(0, 300));
  check('10x a room\'s row leads with its own # (no mark beside it); an object\'s with its mark', /^#/.test(row('cluster').querySelector('.mw-name').textContent) && !row('cluster').querySelector('.mw-lead') && !!row('ash').querySelector('.mw-lead .icon-planet'));
  check('10x what a row is besides its name is on its title (read on hover), the same on the name; the headers are quiet (hint, small)', /2-8812/.test(row('ash').title) && /INVITED · FROM TERN/.test(row('war').title) && row('ash').querySelector('.mw-name').title === row('ash').title && !row('ash').querySelector('.mw-meta') && $$(w, '.mw-list .mw-cat .mw-cat-name').length >= 3);
  /* The room's context: NOW, who is here by rank with their faces, the topic, the pins. */
  const ctx = $(w, '.mw-ctx'), order = $$(w, '.mw-ctx .mw-fit > .sx-sec').map(s => s.dataset.now ? 'NOW' : s.dataset.people ? 'PEOPLE' : s.dataset.roomTopic ? 'TOPIC' : /^PINNED/.test(s.textContent) ? 'PINS' : '?');
  check('10x / r3 A1 the room\'s context: NOW, the pins, who is here (r2 N11: the topic is said once, in the head)', order.join(' ') === 'NOW PINS PEOPLE' && !$(w, '.mw-ctx [data-room-topic]'), order.join(' ') + ' ' + words(ctx).slice(0, 200));
  check('10x …each person with a face and a presence dot', $$(w, '.mw-ctx .mw-nick').every(n => !!n.querySelector('.pp')) && /\.mw-nick > \.pp, body\[data-window="messages"\] \.mw-nick > a > \.pp \{ width: calc\(32 \* var\(--mw-px\)\)/.test(block));
  const o = await win({ hash: room('ash'), width: 960 }); await settle(o, 150);
  check('10x an object\'s room has no TOPIC section either', !$(o, '.mw-ctx [data-room-topic]'));
  /* A direct conversation: the person card and ONE stack of acts. */
  const t = await win({ hash: '#comms/dm/1-61', width: 960 }); await settle(t, 200);
  check('r4 R4-5: one side rule: a guild-mate\'s name in the person card is teal (TERN [OH])', !!t.document.querySelector('.mw-ctx .ms-who .sui-text-primary'), t.document.querySelector('.mw-ctx .ms-who') && t.document.querySelector('.mw-ctx .ms-who').innerHTML.slice(0, 200));
  await click(t, $(t, '.mw-ctx [data-do] [data-act="send"]'), 250);
  { const tt = [...t.document.querySelectorAll('.sx-float')].pop();
    check('r4 R4-5: …and on the ticket\'s TO row (a guild-mate teal, never plain)', !!tt && tt.querySelector('.ms-send-to').dataset.stance === 'primary', tt && tt.querySelector('.ms-send-to').outerHTML);
    check('r4 R4-12: ARRIVES never starts a line with a dot: AT ONCE, CANNOT BE TAKEN BACK', !!tt && /ARRIVESAT ONCE, CANNOT BE TAKEN BACK/.test(tt.textContent) && !/· CANNOT/.test(tt.textContent), tt && tt.textContent); }
  const sides = $$(t, '.mw-ctx .sx-sec > .sui-section-tag').map(x => x.textContent);
  check('10x a direct conversation\'s context: NOW, the person card (DIRECT), then ONE ACTIONS stack — no DO, no MORE', sides.filter(x => x !== 'NOW').join(' ') === 'DIRECT ACTIONS' && !!$(t, '.mw-ctx .ms-who') && $$(t, '.mw-ctx [data-do] a.ms-act').length >= 3, sides.join(' '));
  const k = await win({ hash: '#comms/dm/1-88', fix: withRooms(), width: 960 }); await settle(k, 250);
  check('r2 N1/N3: a person\'s name never breaks inside a word (it goes under the portrait when it does not fit beside it); an act\'s words fit their button at ×1 and wrap only between words', /\.ms-who \{ flex-wrap: wrap;/.test(block) && /\.ms-who > \.sx-flush \{ flex: 1 1 auto !important; min-width: min-content; \}/.test(block) && /\.ms-who \.ms-wrap, body\[data-window="messages"\] \.ms-who \.ms-wrap \.sui-text-label \{ overflow-wrap: normal;/.test(block) && /\.ms-act-words \{ white-space: normal; overflow-wrap: normal; word-break: keep-all;/.test(block));
  check('10x a rival is never offered INVITE', !$(k, '.mw-ctx [data-do] [data-act="invite"]') && !!$(k, '.mw-ctx [data-do] [data-act="send"]'));
  await click(k, $(k, '.mw-ctx [data-do] [data-act="send"]'), 250);
  const kt = [...k.document.querySelectorAll('.sx-float')].pop();
  check('r4 R4-5: a rival\'s name in the person card is red; their room has no NOW (W2 H4) and never says THEIR RAID', !!k.document.querySelector('.mw-ctx .ms-who .sui-text-destructive') && !/THEIR RAID/.test(k.document.querySelector('.mw-ctx').textContent) && !k.document.querySelector('.mw-ctx [data-now]'), k.document.querySelector('.mw-ctx').textContent.slice(0, 200));
  check('r3 R3-3: the SEND ticket to a rival draws their name in rival red on its TO row, never our teal', !!kt && kt.querySelector('.ms-send-to').dataset.stance === 'destructive' && !!kt.querySelector('.ms-send-to .sui-text-destructive') && !kt.querySelector('.ms-send-to .sui-text-primary'), kt && kt.querySelector('.ms-send-to').outerHTML);
}

/* ── Round 2 (review_10x_r1): the head never overdraws, quiet lines never cut, the small window folds ── */
{
  const css = read('frontend/console/kit.css'), block = css.slice(css.indexOf('/* ── Messages window'));
  const k = await win({ hash: room('kestrel'), width: 1000 });
  await settle(k, 200);
  const head = $(k, '.mw-talk .mw-head'), ch = label(k, 'Challenge KESTREL');
  check('R2 #1 the head\'s CHALLENGE repeats ACTIONS ▸ CHALLENGE: drawn only while the context column is folded', !!ch && ch.classList.contains('mw-act-dup') && /\.mw-frame:not\(\.mw-no-ctx\):not\(\.mw-wide\) \.mw-act-dup \{ display: none; \}/.test(block));
  check('R2 #1 the name and topic wrap in their own part (min-width 0, the acts never shrink): nothing is drawn under the acts', /\.mw-head-left \{ display: flex; flex-direction: column;[^}]*flex: 1 1 auto; min-width: 0;/.test(block) && /\.mw-head > \.sui-screen-nav-right \{ flex: none; \}/.test(block) && /\.mw-head \.mw-topic \{ display: block;[^}]*white-space: normal/.test(block) && !head.querySelector('[data-topic]').classList.contains('el'));
  check('R2 #1 an id in the topic is one piece (.sx-id), and the topic says it whole', words(head.querySelector('[data-topic]')) === '1-88 · [CW] · RIVAL' && [...head.querySelectorAll('[data-topic] .sx-id')].some(x => x.textContent === '1-88'), words(head.querySelector('[data-topic]')));
  const s = await win({ hash: room('kestrel'), width: 1000, small: true });
  await settle(s, 200);
  const sh = $(s, '#workspace'), fold = label(s, 'Show their profile');
  check('R2 #16 under 1152 px the context column folds behind the head\'s PROFILE act (the conversation keeps its width)', sh.classList.contains('mw-small') && sh.classList.contains('mw-no-ctx') && !!fold && fold.classList.contains('mw-act-fold') && fold.querySelector('.mw-act-word').textContent === 'PROFILE' && /\.mw-frame\.mw-small \.mw-act\.mw-act-fold \{ display: inline-flex; \}/.test(block));
  await click(s, fold, 120);
  check('R2 #16 …PROFILE opens it again, and closes it', !sh.classList.contains('mw-no-ctx') && label(s, 'Hide their profile').getAttribute('aria-pressed') === 'true');
  await click(s, label(s, 'Hide their profile'), 120);
  check('R2 #16 …closed', sh.classList.contains('mw-no-ctx'));
  const g = await win({ hash: room('guild'), width: 1000, small: true });
  const foldOf = (w0, l) => $$(w0, 'a').find(a => (a.getAttribute('aria-label') || '').startsWith(l));
  check('R2 #16 / W2 H5 a room folds its column behind the head\'s toggle, named for what needs you: NOW with the count in yellow while something does', !!foldOf(g, 'Show who is here') && foldOf(g, 'Show who is here').querySelector('.mw-act-word').textContent === 'NOW' && foldOf(g, 'Show who is here').querySelector('.mw-fold-n.sui-mod-warning') && /· \d+ NOW$/.test(foldOf(g, 'Show who is here').getAttribute('aria-label')), foldOf(g, 'Show who is here') && foldOf(g, 'Show who is here').outerHTML.slice(0, 300));
  const wg = await win({ hash: room('wing'), width: 1000 });
  await settle(wg, 150);
  const acts = $$(wg, '.mw-talk [data-kind="event"]');
  check('R2 #3 a quiet line wraps and never cuts a name: no ellipsis, no slice', acts.length >= 2 && acts.every(a => !a.querySelector('.el') && !!a.querySelector('.ms-wrap')) && /\.ms-log > \.ms-act \{[^}]*white-space: normal/.test(block) && /\.ms-log > \* \{ flex-shrink: 0; \}/.test(block) && !/slice\(0, 90\)/.test(read('frontend/console/room-messages.js')));
  check('R2 #7 / R4-1 / R5-1 the hover bar only ever appears in a margin every message keeps free at its right (lines wrap short of it at rest): showing it changes no layout and covers no word', /\.ms-msg > \.ms-text \{ padding-inline-end: 64px; box-sizing: border-box; \}/.test(block) && /\.ms-tools \{[^}]*position: absolute; top: 0;[^}]*padding: 0;/.test(block) && /a\.ms-tool \{[^}]*width: 20px; height: 20px;/.test(block) && !/:hover[^{]*\{[^}]*(padding|float)/.test(block.slice(block.indexOf('.ms-tools'))));
  check('R2 #5 / chat r2 A1 a chip\'s verb is one word in its fixed slot at every width (never icon-only, never a row of its own); the words wrap beside it', !/cc-tight/.test(block) && /\.cc-slot \{[^}]*width: calc\(10ch/.test(readFileSync(new URL('../../frontend/console/kit.css', import.meta.url), 'utf8')));
}

/* ── Round 3 (review_10x_r2): the head on a first visit, its fit rule, MUTE as an act, the pressed fold ── */
{
  const css = read('frontend/console/kit.css'), block = css.slice(css.indexOf('/* ── Messages window'));
  /* N2: a first visit to a DM whose card has not been read yet */
  const n = await win({ hash: room('tern'), width: 1000 });
  await settle(n, 150);
  check('R3 N2 the head of a DM names their guild and offers their map once their card is read', !!$(n, '.mw-head') && /^1-61 · \[OH\]$/.test(words($(n, '.mw-head [data-topic]'))) && !!$$(n, '.mw-head a').find(a => /^Map of /.test(a.getAttribute('aria-label') || '')), words($(n, '.mw-head')));
  const before = calls(n, 'matrix_refs').filter(c => (c.args.ids || []).includes('1-88')).length;
  await click(n, $(n, '.mw-list [data-room="' + rid('kestrel') + '"]'), 250);
  check('R3 N2 …on a first visit (no card yet) the head reads it and is drawn again when it lands: guild tag and MAP', calls(n, 'matrix_refs').filter(c => (c.args.ids || []).includes('1-88')).length >= Math.max(1, before) && /^1-88 · \[CW\] · RIVAL/.test(words($(n, '.mw-head [data-topic]'))) && !!$$(n, '.mw-head a').find(a => /^Map of /.test(a.getAttribute('aria-label') || '')), words($(n, '.mw-head')));
  /* N7: MUTE is an act with its icon and word; MUTED is pressed with its badge */
  const g = await win({ hash: room('guild'), width: 1000 });
  const mute = $(g, '.mw-head .mw-mute');
  check('R3 N7 MUTE is a head act like the others: its icon and its word (the word gives way with theirs)', mute.classList.contains('mw-act') && !!mute.querySelector('.sui-icon-md.icon-signal-jam') && !!mute.querySelector('.mw-act-word') && mute.textContent === 'MUTE');
  const t = await win({ hash: room('trade'), width: 1000 });
  const muted = $(t, '.mw-head .mw-mute');
  check('R3 N7 …muted, it is pressed (SUI active) and says MUTED on its solid badge, which never drops', muted.getAttribute('aria-pressed') === 'true' && muted.classList.contains('sui-mod-active') && !!muted.querySelector('.sui-badge.sui-mod-solid') && !muted.querySelector('.mw-act-word'));
  /* N10: the fold act shows it is pressed */
  const s = await win({ hash: room('guild'), width: 1000, small: true });
  await click(s, $$(s, 'a').find(a => (a.getAttribute('aria-label') || '').startsWith('Show who is here')), 120);
  check('R3 N10 PEOPLE / PROFILE wears SUI\'s active look while its column is open', $$(s, 'a').find(a => (a.getAttribute('aria-label') || '').startsWith('Hide who is here')).classList.contains('sui-mod-active') && /\.mw-head a\.mw-act\.sui-mod-active \{ color: var\(--accent-primary-active\); border-bottom: 2px solid var\(--accent-primary-active\);/.test(block));
  /* N8: the fit rule */
  const src = read('frontend/console/messages-window.js');
  check('R3 N8 / R4-11 the head keeps its name on one line where it can: the acts\' words drop first (also when the topic would wrap), then the name steps down to 16, then 12, and only then wraps', /nav\.classList\.add\('mw-head-small'\);\s*if \(bad\(\)\) \{\s*nav\.classList\.remove\('mw-head-small'\); nav\.classList\.add\('mw-terse'\);\s*if \(crowded\(\)\) nav\.classList\.add\('mw-head-small'\);\s*if \(crowded\(\)\) nav\.classList\.add\('mw-head-smaller'\);/.test(src) && /\.mw-head\.mw-head-small \.mw-head-name \{ font-size: max\(8px, calc\(16px \/ var\(--mw-step\)\)\)/.test(block));
  check('R3 a member count in the topic never splits from its number', !!$(g, '.mw-head [data-topic] .sx-id') && $(g, '.mw-head [data-topic] .sx-id').textContent === '4 HERE');
}

/* ── Round 4 (review_10x_r3): the head's last fit step, separators that never dangle, the bar after a chip ── */
{
  const css = read('frontend/console/kit.css'), block = css.slice(css.indexOf('/* ── Messages window')), src = read('frontend/console/messages-window.js');
  check('R4 N8 a name still too wide at 16 steps down once more, to the chrome\'s 12, before it may wrap', /\.mw-head\.mw-head-smaller \.mw-head-name \{ font-size: max\(8px, calc\(12px \/ var\(--mw-step\)\)\)/.test(block));
  const k = await win({ hash: room('kestrel'), width: 1000 });
  await settle(k, 200);
  const tp = $(k, '.mw-head [data-topic]');
  const glued = [...tp.querySelectorAll('.mw-glue')], texts = [...tp.childNodes].filter(n => n.nodeType === 3).map(n => n.nodeValue);
  check('R3-10 / R4-12 / N3 a separator rides in a glue with what follows it (no line ends on "·"); one that would start a line is hidden by the shared pass (ChatCards.dots), its word held at the line start', glued.length === 2 && glued.every(g => g.firstChild.classList.contains('mw-dot') && /^\u00b7\u00a0$/.test(g.firstChild.textContent)) && tp.querySelectorAll('.mw-dot').length === 2 && /\.mw-topic \.mw-glue \{ white-space: nowrap; \}/.test(block) && /\.mw-topic \.mw-dot-off \{ display: none; \}/.test(block) && /ChatCards\.dots\(topic, '\.mw-dot', 'mw-dot-off', 'cc-break'\)/.test(src), tp.innerHTML);
  /* (W2 H4: their raid on YOU is said in BETWEEN YOU while the column shows; folded, the head says it, one whole piece.) */
  const kf = await win({ hash: room('kestrel'), width: 1000, small: true }); await settle(kf, 200);
  const tpf = $(kf, '.mw-head [data-topic]');
  check('R3-7 a place in the topic is one whole piece with its verb ("RAIDING OYMOP MAJOR" never splits) — said in the head while the column is folded', [...tpf.querySelectorAll('.sx-id')].some(x => x.textContent === 'RAIDING OYMOP MAJOR') && words(tpf) === '1-88 · [CW] · RIVAL · RAIDING OYMOP MAJOR' && words(tp) === '1-88 · [CW] · RIVAL', words(tpf) + ' / ' + words(tp));
  const g = await win({ hash: room('guild'), width: 1000 });
  check('R3-10 …and in a room\'s topic ("GUILD CHANNEL" then "· 4 HERE" whole)', words($(g, '.mw-head [data-topic] .mw-glue')) === '\u00b7 4 HERE');
  check('R3-12 / R5-14 the bar never touches the previous row\'s chip: it sits at its own row\'s top, in the free margin no chip reaches', /\.ms-tools \{[^}]*top: 0;/.test(block) && !/\.ms-first > \.ms-tools \{/.test(block) && !/cc-unit:first-child\) > \.ms-tools/.test(block));
}

/* ── Round 5 (review_10x_r4): one side rule for authors; quiet lines start at the text column ── */
{
  const css = read('frontend/console/kit.css'), block = css.slice(css.indexOf('/* ── Messages window'));
  const tone = n => (n ? ((n.querySelector('.sui-text-label') || n).className.match(/sui-text-(primary|destructive|accent)/) || [null, 'plain'])[1] : 'none');
  const g = await win({ hash: room('guild'), width: 1000 });
  await settle(g, 150);
  check('R4-5 a guild-mate author is teal (TERN, ILEX [OH]); you are YOU in the accent', tone($(g, '[data-event="$g1"] .ms-author')) === 'primary' && tone($(g, '[data-event="$g2"] .ms-author')) === 'primary' && tone($(g, '[data-event="$g3"] .ms-head > :first-child')) === 'accent');
  const sb = await win({ hash: room('sable'), width: 1000 });
  await settle(sb, 150);
  check('R4-5 anyone else (SABLE [TW], not ours, not a rival) is plain', tone($(sb, '[data-event="$s1"] .ms-author')) === 'plain', tone($(sb, '[data-event="$s1"] .ms-author')));
  const k = await win({ hash: room('kestrel'), width: 1000 });
  await settle(k, 200);
  check('R4-5 a rival author is red', tone($(k, '[data-event="$ke1"] .ms-author')) === 'destructive');
  check('R4-18 a quiet line\'s icon sits in the faces\' gutter, so its words (and their second line) start at the text column', /\.ms-log > \.ms-act > \.sui-icon \{[^}]*margin-inline: calc\(\(40 \* var\(--mw-px\) - 16px\) \/ 2\) calc\(\(40 \* var\(--mw-px\) - 16px\) \/ 2 \+ 12 \* var\(--mw-px\) - var\(--spacing-sm\)\)/.test(block) && /\.ms-log > \.ms-act \{ flex-wrap: nowrap;/.test(block));
}

/* ── Round 6 (review_10x_r5): hover changes nothing; a folded column still says what is live ── */
{
  const k = await win({ hash: room('kestrel'), width: 1000, small: true });
  await settle(k, 250);
  const fold = label(k, 'Show their profile');
  /* W2 H4: a direct conversation has no NOW; folded, its head says their raid on you, and PROFILE carries no count. */
  check('R5-13 / W2 H4 folded away, a person\'s PROFILE act opens their column; what they raid now is said in the head while it is folded', !!fold && !fold.querySelector('.mw-fold-n') && fold.querySelector('.mw-act-word').textContent === 'PROFILE' && /RAIDING OYMOP MAJOR/.test(words($(k, '.mw-head [data-topic]'))), fold && fold.outerHTML.slice(0, 300));
  const gf = await win({ hash: room('guild'), width: 1000, small: true }); await settle(gf, 300);
  const ff = $$(gf, 'a').find(a => (a.getAttribute('aria-label') || '').startsWith('Show who is here'));
  check('R5-13 / W2 H5 folded away, a channel\'s act says NOW with a yellow count of what needs you there', !!ff && !!ff.querySelector('.mw-fold-n.sui-mod-warning') && +ff.dataset.live >= 1 && / NOW$/.test(ff.title) && ff.querySelector('.mw-act-word').textContent === 'NOW', ff && ff.outerHTML.slice(0, 300));
  const src = read('frontend/console/room-messages.js');
  check('R5-1 the bar holds three acts at most (react, reply, the menu), so its margin is three buttons wide; THREAD is in the menu', !/'combat-log', 'Thread from '/.test(src) && /items\.push\(K\.link\('THREAD'/.test(src));
}

/* ── Round 7 (review_10x_r6): an author whole on one line, the bar scaled like the chrome, the fold count ── */
{
  const css = read('frontend/console/kit.css'), block = css.slice(css.indexOf('/* ── Messages window')), src = read('frontend/console/room-messages.js');
  check('R6-3 a message head that would break its author steps down (ChatCards.fitDown): name a size smaller, then the rank tag to the name\'s title, then the time under the name', /fitDown\(head, \['ms-head-small', 'ms-head-notag', 'ms-head-stack'\]/.test(src) && /\.ms-head\.ms-head-small > \.ms-author > \.sui-text-label[^{]*\{ font-size: calc\(12px \/ var\(--mw-step\)\); \}/.test(block) && /\.ms-head\.ms-head-notag > \.ms-tag \{ display: none; \}/.test(block) && /\.ms-head\.ms-head-stack > :first-child \{ flex: 1 0 100%; \}/.test(block));
  const g = await win({ hash: room('guild'), width: 1000 });
  await settle(g, 150);
  const a1 = $(g, '[data-event="$g1"] .ms-author');
  check('R6-3 …the rank tag is on the author\'s title, so dropping it loses nothing', !!a1 && /\[OH\]$/.test(a1.title) && !!$(g, '[data-event="$g1"] .ms-head > .ms-tag'), a1 && a1.title);
  check('R6-12 the hover bar is sized like the rest of the chrome (20-px buttons with the window\'s own icons), inside a 64-px margin, so it scales with the window', /a\.ms-tool \{[^}]*width: 20px; height: 20px;/.test(block) && !/\.ms-tools \{ --icon-sm/.test(block));
  check('R6-13 the fold count shows only while folded, and counts only our trouble (never our own raid)', /\.mw-frame:not\(\.mw-no-ctx\) \.mw-fold-n \{ display: none; \}/.test(block) && /const urgent = items\.filter\(i => i\.urgent\)\.length;/.test(read('frontend/console/messages-window.js')) && /urgent: r\.our_side !== 'attacker'/.test(read('frontend/console/messages-window.js')));
  check('R6-6 / N3 an event line\'s "·" that would start a line is hidden by the shared pass, its word held at the line start (no indent, no reflow)', /ChatCards\.dots\(n, '\.ms-dot', 'ms-dot-off', 'cc-break'\)/.test(src) && /\.ms-act \.ms-dot-off \{ display: none; \}/.test(block) && /\.ms-glue\.cc-break::before, body\[data-window="messages"\] \.mw-glue\.cc-break::before \{ content: '\\A'; white-space: pre; \}/.test(block));
}

/* ── Round 8 (review_10x_r7): one NOW list, act names kept, every run timed, the whole quote ── */
{
  const src = read('frontend/console/messages-window.js'), rm = read('frontend/console/room-messages.js');
  check('R7-4 / W2 the folded count is exactly what NOW drew as needing you (less our own raids): one count, set by NOW, kept for the head', /const finish = \(n, node\) => \{ if \(room && !pid\) st\.nowN\.set\(room\.room_id, n\); if \(!pid\) foldCount\(null, n\);/.test(src) && /foldCount\(fold, st\.nowN\.get\(room\.room_id\) \|\| 0\)/.test(src));
  const t = await win({ hash: room('tern'), width: 1000, small: true });
  await settle(t, 250);
  const fold = label(t, 'Show their profile');
  check('R7-4 / W2 H4 …TERN folded: a person\'s PROFILE act carries no NOW count (a direct conversation has no NOW)', !!fold && !fold.dataset.live && !fold.querySelector('.mw-fold-n'), fold && fold.outerHTML.slice(0, 200));
  check('R7-7 the act names give way only when the name\'s first step down is not enough (or the topic would take a third line; a second topic line comes first)', /const bad = \(\) => crowded\(\) \|\| lines\(topic\) > 2;/.test(src) && /if \(bad\(\)\) \{\s*nav\.classList\.add\('mw-head-small'\);/.test(src));
  check('R7-13 the header\'s map act is named by the planet\'s name once known', /mapAct\.setAttribute\('aria-label', said\(\)\)/.test(src));
  check('R7-10 every event run carries its time (a run of one kind too; real r1 M4: the days it spans when it crosses days)', /\+ \(names\.length > 4 \? ' \+' \+ \(names\.length - 4\) : ''\) \+ ' · ' \+ runWhen\(run\);/.test(rm) && /const runWhen = run => \{ const a = dayOf\(run\[0\]\.ts\), b = dayOf\(run\[run\.length - 1\]\.ts\); return a === b \? hhmm\(run\[run\.length - 1\]\.ts\) : a \+ ' TO ' \+ b; \};/.test(rm));
  const g = await win({ hash: room('guild'), width: 1000 });
  await settle(g, 150);
  const q = $(g, '[data-event="$g2"] .ms-quote');
  check('R7-14 a reply quote that is cut keeps its whole text on its title', !!q && q.title === 'TERN North Ring is full.', q && q.title);
}

/* ── Round 9 (review_10x_r8): the count NOW draws, the id beside the person, the caret with its word, dots that keep their place ── */
{
  const css = read('frontend/console/kit.css'), block = css.slice(css.indexOf('/* ── Messages window')), src = read('frontend/console/messages-window.js');
  check('R7-4 (rest) NOW sets the folded count from the rows it draws, every time it draws (its people may arrive after the head)', /if \(!pid\) foldCount\(null, n\);/.test(src));
  const k = await win({ hash: room('kestrel'), width: 1000 });
  await settle(k, 200);
  check('R8-3 the person\'s id sits beside the person, first in the topic, never after a place', /^1-88 · /.test(words($(k, '.mw-head [data-topic]'))));
  check('R8-2 / N3 a line-start "·" is taken out with its word held at the line start (cc-break), so nothing indents and no word moves up dotless', /\.ms-act \.ms-dot-off \{ display: none; \}/.test(block) && /\.mw-topic \.mw-dot-off \{ display: none; \}/.test(block) && /\.mw-glue\.cc-break::before/.test(block));
}

/* ── The Console reaches the window ─────────────────────────────────────── */
{
  const c = await boot({ hash: '#comms/dm/1-61', rooms: ['messages', 'system'], fixtures: ['messages', 'system'], merged: true });
  await settle(c, 120);
  const o = calls(c, 'matrix_open');
  check('the Console\'s own #comms route opens the window at that conversation', o.length >= 1 && o[0].args.route === 'comms/dm/1-61', JSON.stringify(o.map(x => x.args)));
  check('…and the Console leaves #comms (it draws no conversation)', !/^#comms/.test(c.location.hash) && !c.document.querySelector('#workspace input[aria-label="Message"]'), c.location.hash);
  const before = calls(c, 'matrix_open').length;
  c.document.getElementById('sx-messages').dispatchEvent(new c.MouseEvent('click', { bubbles: true, cancelable: true })); await settle(c, 40);
  check('the message icon opens the window', calls(c, 'matrix_open').length === before + 1 && last(c, 'matrix_open').args.route === 'comms' && !c.document.getElementById('sx-dock'));
  c.Shell.talk('1-61'); await settle(c, 30);
  check('a player\'s message door opens the window at their conversation', last(c, 'matrix_open').args.route === 'comms/dm/1-61');
  c.Shell.talk('2-8812'); await settle(c, 30);
  check('a planet\'s message door opens its room', last(c, 'matrix_open').args.route === 'comms/object/2-8812');
  c.Shell.talk('4-1', '1-61'); await settle(c, 30);
  check('any other object opens where it is talked about, with its owner', last(c, 'matrix_open').args.route === 'comms/about/4-1/1-61');
  c.Shell.messagesDock({ roomId: rid('guild'), guildId: '0-1' }); await settle(c, 30);
  check('a room door names the account and the room', last(c, 'matrix_open').args.route === 'comms/0-1/' + enc(rid('guild')));
  check('the dock is gone: no conversation is drawn beside a Console room', !c.document.getElementById('sx-dock'));
  const n = await boot({ hash: '#comms/0-1/' + enc(rid('guild')) + '/event/' + enc('$g1'), rooms: ['messages', 'system'], fixtures: ['messages', 'system'], merged: true });
  await settle(n, 120);
  check('a notification\'s route (a message in a room) opens the window there', calls(n, 'matrix_open').some(x => x.args.route === 'comms/0-1/' + enc(rid('guild')) + '/event/' + enc('$g1')), JSON.stringify(calls(n, 'matrix_open').map(x => x.args)));
  const cold = await boot({ hash: '', rooms: ['messages', 'system'], fixtures: ['messages', 'system'], merged: true, });
  check('a Console that only remembered Messages opens no window on its own', !calls(cold, 'matrix_open').length);
}

done();
