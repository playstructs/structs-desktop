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

async function win({ hash = '#comms', search = '', fix = {}, width = 0, stored = {}, ms = 120 } = {}) {
  const dom = new JSDOM('<!doctype html><body' + BODY + '><div id="sx-root"></div></body>', { url: 'https://app.test/console/messages.html' + search + hash, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  for (const k of Object.keys(stored)) w.localStorage.setItem(k, stored[k]);
  /* The window's width in layout px (jsdom lays nothing out): what the frame measures. */
  w.__WIDTH__ = width;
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

  const v = await win({ hash: room('guild'), fix: withRooms(LONG) });
  const list = $(v, '.mw-list'), cats = $$(v, '.mw-list .mw-cat').map(c => c.dataset.cat || c.dataset.quiet);
  check('the groups the data can tell apart: invited, pinned, rooms, objects, direct (no COMMAND/INDUSTRY: nothing says which is which)', cats.slice(0, 5).join(' ') === 'guild:invited guild:pinned guild:rooms guild:objects guild:direct' && !/COMMAND|INDUSTRY/.test(words(list)), cats.join(' '));
  const row = n => $(v, '.mw-list [data-room="' + rid(n) + '"]');
  check('a row is the room\'s name and its count; the room on screen is marked', /^#CLUSTER ?6$/.test(words(row('cluster'))) && row('guild').getAttribute('aria-current') === 'true' && row('guild').classList.contains('mw-on'), words(row('cluster')));
  check('an object\'s room leads with its mark (a planet)', !!row('ash').querySelector('.icon-planet') && /ASHFALL/.test(words(row('ash'))));
  check('a long name that names you turns amber instead of a count badge', cls(row('kilgore').querySelector('.mw-name'), 'warning') && !row('kilgore').querySelector('.sui-badge') && /KILGORE CRABLA – GUILD OF THE LONG NAME/.test(words(row('kilgore'))), row('kilgore').outerHTML.slice(0, 300));
  check('…a short one keeps its @ count', /@1/.test(words(row('tern'))) || !!row('tern').querySelector('.sui-badge'));
  check('rivals are red in DIRECT (a grudge: Kestrel)', cls(row('kestrel').querySelector('.mw-name'), 'destructive') && row('kestrel').dataset.rival === '1' && !row('tern').dataset.rival, row('kestrel').outerHTML.slice(0, 200));
  check('a person\'s row carries their presence dot', !!row('tern').querySelector('.dot.sx-here'));
  check('room state is words under the name, never a box: invited, muted', /INVITED · FROM TERN/.test(words(row('war'))) && !row('war').querySelector('.sui-badge'));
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
  check('the head: the room\'s name over its topic line', /^#ORBITAL HYDRO/.test(words(head.querySelector('[data-head]'))) && words(head.querySelector('[data-topic]')) === 'GUILD CHANNEL', words(head));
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
  check('an object\'s room says what it is about on the topic line, its id on the title', words($(o, '.mw-head [data-topic]')) === 'PLANET' && $(o, '.mw-head [data-topic]').title === 'PLANET · 2-8812', words($(o, '.mw-head')));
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
  check('what the room\'s own lines say is an action line, IRC\'s "* …", with no author', acts.length >= 2 && acts.every(a => a.startsWith('* ')) && acts.some(a => /^\* 3 JOINED · ILEX, SABLE, WREN/.test(a)), acts.join(' | '));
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
  check('…ours teal, against us red, by the planet\'s name, with how long its state has stood', ours.dataset.side === 'ours' && cls(ours, 'primary') && theirs.dataset.side === 'theirs' && cls(theirs, 'destructive') && /OYMOP MAJOR/.test(words(theirs)) && /NEGA HALVOR/.test(words(mate)) && /\d+ MIN|\d+ S/.test(words(theirs)), words(now));
  check('…a raid nobody here is in is not listed, nor an ended one', !$(w, '[data-raid="2-3000"]') && !$(w, '[data-raid="2-7102"]'));
  check('…the time is elapsed, said as such (a bare "3 MIN" read as time left), and never breaks from its unit', [ours, theirs, mate].every(r => / AGO$/.test(words(r.querySelector('.mw-age')))), [ours, theirs, mate].map(words).join(' | '));
  check('…a raid on a planet of ours leads to RESPOND, as its room\'s head does; others open the map', theirs.dataset.respond === '2-223' && !ours.dataset.respond && !mate.dataset.respond);
  await click(w, theirs);
  check('…RESPOND opens the Console on that raid', last(w, 'open_console_window').args.route === 'armada/raids/planet/2-223' && !calls(w, 'mcp_raid_view_open').some(c => c.args.planetId === '2-223'));
  await click(w, ours);
  check('…a raid opens on the map', calls(w, 'mcp_raid_view_open').some(c => c.args.planetId === '2-8812'));
  const ppl = $(w, '.mw-ctx [data-people]'), txt = words(ppl);
  check('the people list counts who is here (presence known)', /^HERE · 5/.test(txt), txt);
  check('…grouped by the room\'s own ranks, mIRC\'s prefixes: owners @, moderators +, then members', /OWNERS · 1/.test(txt) && /MODERATORS · 1/.test(txt) && /MEMBERS · 4/.test(txt) && $(w, '[data-nick="1-194"]').dataset.rank === 'owner' && $(w, '[data-nick="1-322"]').dataset.rank === 'moderator' && /@MARROW/.test(words($(w, '[data-nick="1-194"]'))) && /\+ILEX/.test(words($(w, '[data-nick="1-322"]'))), txt);
  check('…you are marked YOU, someone away says AWAY, presence is a dot', /YOU$/.test(words($(w, '[data-nick="1-194"]'))) && /AWAY$/.test(words($(w, '[data-nick="1-322"]'))) && !!$(w, '[data-nick="1-61"] .dot.sx-here'));
  check('…rivals red; the longest callsign is whole', $(w, '[data-nick="1-88"]').dataset.rival === '1' && cls($(w, '[data-nick="1-88"] .mw-name'), 'destructive') && /LORRAINE-HAMILTON/.test(words($(w, '[data-nick="1-172"]'))));
  check('…who is offline is not listed while presence is known; the total opens the room\'s members', !$(w, '[data-nick="1-1204"]') && /ALL 6$/.test(txt));
  check('the pinned message stays under the people', /PINNED · 1/.test(words($(w, '.mw-ctx'))));

  /* A direct conversation with a rival: their raids, their stance, the enemy theme */
  const k = await win({ hash: '#comms/dm/1-88', fix: withRooms() });
  await settle(k, 200);
  const talk = $(k, '.mw-talk'), head = $(k, '.mw-talk .mw-head');
  check('a rival\'s conversation is drawn in the enemy theme, their name red', talk.classList.contains('sui-theme-enemy') && cls(head.querySelector('[data-head]'), 'destructive'), talk.className);
  check('…the topic line says whose side and what they are raiding now', /\[CW\] · RIVAL · RAIDING OYMOP MAJOR/.test(words(head.querySelector('[data-topic]'))), words(head));
  check('…the head\'s acts: challenge them, the map of their planet, MUTED, the menu', !!label(k, 'Challenge KESTREL') && $$(k, '.mw-head a').some(a => /^Map of /.test(a.getAttribute('aria-label') || '')) && !!head.querySelector('.mw-mute') && !label(k, 'Ping'), words(head) + ' ' + $$(k, '.mw-head a').map(a => a.getAttribute('aria-label')).join(','));
  const side = words($(k, '.mw-ctx'));
  check('…how often they hit one of yours, from the war lists (attacks, not only raids)', $(k, '.mw-ctx [data-hit]') && $(k, '.mw-ctx [data-hit]').dataset.hit === '3' && /HIT YOU ?3 TIMES/.test(words($(k, '.mw-ctx'))), words($(k, '.mw-ctx')));
  check('…the context: NOW for the raids they are in (theirs and ours on them), then who they are with STANCE RIVAL', /^NOW/.test(side) && !!$(k, '[data-raid="2-223"]') && !!$(k, '[data-raid="2-61"]') && !!$(k, '[data-raid="2-8812"]') && !$(k, '[data-raid="2-3000"]') && /STANCE ?RIVAL/.test(side) && $(k, '.mw-ctx [data-rival="1"]'), side.slice(0, 240));
  const t = await win({ hash: '#comms/dm/1-61' });
  check('a guild-mate\'s conversation stays in the player theme, no RIVAL', $(t, '.mw-talk').classList.contains('sui-theme-player') && !/RIVAL/.test(words($(t, '.mw-talk .mw-head'))));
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
  check('every rule of the window is scoped to its own page (map-window.css has mw- classes of its own)', block.split('\n').filter(l => /^\s*[.#a-z]/.test(l) && /\{/.test(l)).every(l => /^(html\[data-text="medium"\] )?body\[data-window="messages"\]/.test(l.trim())));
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
  /* #2: a bigger window never draws a narrower conversation */
  check('#2 the window\'s own scale step: ×1.25 between 1152 and 1500 px at Medium (1280×800 lays out 1024 wide); the Console\'s tiers untouched', /@media \(min-width: 1152px\) and \(max-width: 1499px\)[^{]*\{\s*html\[data-text="medium"\] body\[data-window="messages"\] \{ --sx-scale: 1\.25; \}/.test(block) && /html \{ --sx-tier: 1; --sx-size: 0\.75;/.test(css));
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
  check('#16 a short name is one line with its count', cl.querySelector('.mw-name').classList.contains('mw-one') && !!cl.querySelector('.sui-badge'));
  await go(w, room('cluster'));
  const og2 = $(w, '.mw-list [data-room="' + rid('ops') + '"]'), ln = $(w, '.mw-list [data-room="' + rid('kilgore') + '"]');
  check('#16 …a long one with unread is drawn without its count (the rail carries it), amber when it named you; only a name too long for the column wraps', !og2.querySelector('.sui-badge') && og2.querySelector('.mw-name').classList.contains('mw-one') && cls(og2.querySelector('.mw-name'), 'primary') && !ln.querySelector('.sui-badge') && cls(ln.querySelector('.mw-name'), 'warning') && !ln.querySelector('.mw-name').classList.contains('mw-one'), og2.outerHTML.slice(0, 200));
  /* #21 EARLIER rides in the first day divider */
  const dv = $(w, '.mw-talk [data-earlier]');
  check('#21 EARLIER rides in the first day\'s divider: one header, not two', !!dv && /^EARLIER·/.test(words(dv)) && !$$(w, '.mw-talk .ln').some(l => words(l) === 'EARLIER'), dv && words(dv));
  /* #25 the title */
  check('#25 the window\'s title names the conversation', w.document.title === 'Structs · Messages · #CLUSTER', w.document.title);
  /* #23 each room's own people */
  const t = await win({ hash: room('trade') });
  await settle(t, 150);
  check('#23 a room\'s people are its own (matrix_members for the open room)', last(t, 'matrix_members').args.roomId === rid('trade') && /HERE · 3/.test(words($(t, '.mw-ctx [data-people]'))) && !$(t, '[data-nick="1-61"]'), words($(t, '.mw-ctx [data-people]')));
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
