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
  Object.defineProperty(w, 'innerWidth', { configurable: true, get: () => 1920 }); /* (a full-size window: the pinned raid open) */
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
  check('C · Focus: while a raid is on you the guild\'s door says RAID (yellow) where its count was; lit while its room is on screen', /^OHRAID$/.test(words(g)) && !!g.querySelector('.mw-n.mw-warn') && g.getAttribute('aria-current') === 'page' && g.getAttribute('aria-label') === 'ORBITAL HYDRO, a raid on you', words(g) + ' ' + g.getAttribute('aria-label'));
  { const q = await win({ hash: room('guild'), fix: { mcp_raids: { raids: [] } } }), gq = $(q, '.mw-guilds [data-rail="guild"]');
    check('your guild\'s tag, its unread count under it (Cluster 6; the guild room was read as it opened)', /^OH6$/.test(words(gq)) && gq.getAttribute('aria-label') === 'ORBITAL HYDRO, 6 unread', words(gq) + ' ' + gq.getAttribute('aria-label')); }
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
  check('C · Focus: you stand at the foot of the conversations (Discord\'s user panel): your face and your name in teal, SPEAKING AS and your id on its title', !!me && !!me.querySelector('.pp') && /^MARROW$/.test(words(me)) && me.dataset.speaker === '1-194' && /SPEAKING AS MARROW · 1-194/.test(me.title) && cls(me.querySelector('.mw-name'), 'primary') && $(w, '.mw-list-body').lastElementChild === me, words(me));
  await click(w, me, 150);
  const menu = $(w, '[data-speak-menu]');
  check('pressed, it opens the SPEAK AS list (identities that can send)', !!menu && !menu.hidden && /SPEAK AS/.test(words(menu)) && !!menu.querySelector('[data-speak="0-1#1-271"]') && /VANTA-017/.test(words(menu)) && !menu.querySelector('[data-speak="0-1#1-272"]'), words(menu));
  await click(w, [...menu.querySelectorAll('[data-speak="0-1#1-271"] a')].find(a => a.textContent === 'SPEAK AS'), 200);
  check('…a pick speaks as that identity here', w.location.hash === '#comms/' + enc('0-1#1-271') && calls(w, 'matrix_status').some(c => c.args.asPlayer === '1-271'), w.location.hash);

  const v = await win({ hash: room('guild'), fix: withRooms(LONG, MSG.room('mutedops', 'Muted Ops', 'local', { muted: true, unread: 4 })) });
  const list = $(v, '.mw-list'), cats = $$(v, '.mw-list .mw-cat').map(c => c.dataset.cat || c.dataset.quiet);
  check('C · Focus: fixed groups ROOMS · OBJECTS · DIRECT · INVITED (the guild\'s pinned rooms lead ROOMS; no COMMAND/INDUSTRY)', cats.slice(0, 4).join(' ') === 'guild:rooms guild:objects guild:direct guild:invited' && !/COMMAND|INDUSTRY/.test(words(list)) && words($$(v, '.mw-list [data-room]')[0]) === '#SN CORP', cats.join(' '));
  check('C · Focus: the guild\'s own head tops the list (its name, how many are in it) and FIND OR START ⌘K opens the switcher', /^ORBITAL HYDRO/.test(words($(v, '.mw-ghead'))) && /5,078 IN ALL/.test(words($(v, '.mw-ghead'))) && /FIND OR START ?⌘K/.test(words($(v, '[data-find]'))));
  const row = n => $(v, '.mw-list [data-room="' + rid(n) + '"]');
  check('a row is the room\'s # (its lead), its name and its count; the room on screen is marked', /^# ?CLUSTER ?6$/.test(words(row('cluster'))) && words(row('cluster').querySelector('.mw-name')) === 'CLUSTER' && row('cluster').querySelector('.mw-name').title === '#CLUSTER' && row('guild').getAttribute('aria-current') === 'true' && row('guild').classList.contains('mw-on'), words(row('cluster')));
  check('an object\'s room leads with its mark (a planet)', !!row('ash').querySelector('.icon-planet') && /ASHFALL/.test(words(row('ash'))));
  check('C1 / C · Focus: a long name that names you keeps its count at the right, a teal "@" in META (never dropped for its length); the name is cut with … in the side list and whole on its title', !!row('kilgore').querySelector('.mw-ch-top > .mw-unread-n.mw-at-n') && words(row('kilgore').querySelector('.mw-at-n')) === '@3' && !cls(row('kilgore').querySelector('.mw-name'), 'warning') && /KILGORE CRABLA – GUILD OF THE LONG NAME/.test(row('kilgore').querySelector('.mw-name').title) && /KILGORE CRABLA – GUILD OF THE LONG NAME/.test(words(row('kilgore'))), row('kilgore').outerHTML.slice(0, 300));
  check('…a short one keeps its @ count', words(row('tern').querySelector('.mw-at-n')) === '@1');
  check('C1: a room with unread is marked (its name stands out), its count plain; a read room is not', row('cluster').classList.contains('mw-unread') && words(row('cluster').querySelector('.mw-unread-n')) === '6' && !row('cluster').querySelector('.mw-at-n') && !row('sable').classList.contains('mw-unread') && !row('sable').querySelector('.mw-unread-n'));
  check('C1: a muted room shows no count, and is not marked', !!row('mutedops') && !row('mutedops').querySelector('.mw-unread-n') && !row('mutedops').classList.contains('mw-unread'), row('mutedops') && row('mutedops').outerHTML.slice(0, 200));
  check('rivals are red in DIRECT (a grudge: Kestrel)', cls(row('kestrel').querySelector('.mw-name'), 'destructive') && row('kestrel').dataset.rival === '1' && !row('tern').dataset.rival, row('kestrel').outerHTML.slice(0, 200));
  check('a person\'s row carries their presence dot', !!row('tern').querySelector('.dot.sx-here'));
  check('room state is words on the row\'s title, never a box and never a second line (10x: one line per conversation): invited, muted', /INVITED · FROM TERN/.test(row('war').title) && !/INVITED/.test(words(row('war'))) && !row('war').querySelector('.sui-badge') && !row('war').querySelector('.mw-meta') && row('war').dataset.invited === '1', row('war').title);
  check('machine rooms are not listed', !/WORK BUS/.test(words(list)));
  const fold = $(v, '[data-cat="guild:rooms"]');
  await click(v, fold);
  check('a group folds (its head is pressable; folded, a caret says so) and remembers it', !row('cluster') && $(v, '[data-cat="guild:rooms"]').getAttribute('aria-expanded') === 'false' && /guild:rooms/.test(v.localStorage.getItem('structs.console.mw-fold') || ''));
  await click(v, $(v, '[data-cat="guild:rooms"]'));
  check('…and opens again', !!row('cluster'));
  check('C · Focus: the rail\'s + still browses rooms; the list\'s foot is you (no BROWSE line of its own)', !/BROWSE/.test(words(list)) && !!$(v, '.mw-guilds [data-rail="add"]'));
  await click(v, row('cluster'), 150);
  check('pressing a row opens that conversation here', decodeURIComponent(v.location.hash) === '#comms/0-1/' + rid('cluster') && /#CLUSTER/.test(words($(v, '.mw-talk .mw-head'))));
}

/* ── The conversation's head ─────────────────────────────────────────────── */
{
  const w = await win({ hash: room('guild') });
  const head = $(w, '.mw-talk .mw-head');
  check('A3 / W2 M1: the head: the room\'s name, its topic, then how many are here (online, not away)', /^#ORBITAL HYDRO/.test(words(head.querySelector('[data-head]'))) && words(head.querySelector('[data-topic]')) === 'GUILD CHANNEL · 4 HERE', words(head));
  check('C · Focus: the acts are quiet verbs with their icons: PING · PEOPLE (its count, the topic\'s) · MORE', words(head.querySelector('.sui-screen-nav-right')) === 'PINGPEOPLE4MORE' && label(w, 'Ping').title === 'Ping' && !!label(w, 'Ping').querySelector('.sui-icon-md') && head.querySelector('.mw-act-fold .mw-act-n').dataset.count === '4', words(head));
  const more = head.querySelector('.mw-more');
  await click(w, more, 60);
  const menu0 = $(w, '.mw-more-menu');
  check('…MORE opens its menu under it: MUTE (a switch, the plain word while not muted) and RUN THIS ROOM', !!menu0 && more.getAttribute('aria-expanded') === 'true' && menu0.querySelector('.mw-mute').getAttribute('aria-pressed') === 'false' && words(menu0.querySelector('.mw-mute')) === 'MUTE' && !!menu0.querySelector('[data-more="manage"]'), menu0 && words(menu0));
  await click(w, menu0.querySelector('.mw-mute'), 120);
  await click(w, $(w, '.mw-head .mw-more'), 60);
  check('MUTE mutes the room; MORE then offers UNMUTE (pressed) and the menu closes after a pick', last(w, 'matrix_mute').args.muted === true && $(w, '.mw-more-menu .mw-mute').getAttribute('aria-pressed') === 'true' && words($(w, '.mw-more-menu .mw-mute')) === 'UNMUTE' && $$(w, '.mw-more-menu').length === 1);
  await click(w, $(w, '.mw-head .mw-more'), 60);
  await click(w, label(w, 'Ping'));
  check('PING opens the ping form above the line (nothing is sent by it)', !!$(w, '[data-ping-form]') && !calls(w, 'matrix_ping_post').length);
  const t = await win({ hash: room('trade') });
  await click(t, $(t, '.mw-head .mw-more'), 60);
  check('a muted room\'s switch is on when it opens', $(t, '.mw-more-menu .mw-mute').getAttribute('aria-pressed') === 'true');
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
  check('C · Focus: authors by relation: a rival red, a guild-mate the body colour (teal is you), with their own faces', cls(kn, 'destructive') && !cls(tn, 'primary') && !cls(tn, 'destructive') && !cls(tn, 'accent') && !!$(w, '[data-event="$g1"] .pp'), (kn && kn.className) + ' / ' + (tn && tn.className));
  check('C · Focus: your own messages say your name, in teal', /^MARROW/.test(words($(w, '[data-event="$g3"]'))) && cls($(w, '[data-event="$g3"] .ms-author .sui-text-label'), 'primary'));
  check('in this window the line has no SPEAKING AS of its own (the portrait at the top says who you are); its face stays', !$(w, '.mw-talk [data-speaking]') && !!$(w, '.mw-talk [data-speaker="1-194"]') && !/SPEAKING AS/.test(words($(w, '.mw-talk'))));
  const wing = await win({ hash: room('wing') });
  const acts = $$(wing, '.mw-talk [data-kind="event"]').map(words);
  check('what the room\'s own lines say is an action line with no author: a run IRC\'s "* …", one person coming or going a play line (NAME JOINED · time)', acts.length >= 2 && acts.every(a => a.startsWith('* ') || /^[A-Z]+ (JOINED|LEFT) /.test(a)) && ['ILEX', 'SABLE', 'WREN', 'TERN'].every(n => acts.some(a => a.includes(n))) && !$(wing, '.mw-talk [data-kind="event"] .ms-author') && !!$(wing, '.mw-talk .ms-play[data-play="join"]'), acts.join(' | '));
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
  check('NOW (the slide-over): the live raids that are ours, and those on this room\'s members — the raid on you is pinned over the log instead', !!now && !now.hidden && rows.map(r => r.dataset.raid).sort().join(' ') === '2-61 2-8812' && !!$(w, '.mw-talk .mw-pinslot [data-pin="2-223"]'), rows.map(r => r.dataset.raid).join(' '));
  const ours = $(w, '[data-raid="2-8812"]'), pin = $(w, '.mw-talk [data-pin="2-223"]'), mate = $(w, '[data-raid="2-61"]');
  check('…W2 H3: ours teal, a raid on a guild-mate yellow (our trouble), red only for the rival\'s own name: each a side row (art · name / reading · one verb), by the planet\'s name', ours.dataset.side === 'ours' && !!ours.querySelector('.cc-side-row.cc-ours') && !!mate.querySelector('.cc-side-row.cc-warn') && !mate.querySelector('.cc-red, .cc-them') && /NEGA HALVOR/.test(words(mate)) && [ours, mate].every(r => !!r.querySelector('.cc-tile') && !!r.querySelector('.cc-side-name') && !!r.querySelector('.cc-read') && r.querySelectorAll('.cc-side-verb').length === 1 && !r.querySelector('.cc-door')), words(now));
  check('…a raid nobody here is in is not listed, nor an ended one', !$(w, '[data-raid="2-3000"]') && !$(w, '[data-raid="2-7102"]'));
  check('…W2 M8: a raid leads with where it stands (SHIELD DOWN, from its chain status), else how long it has stood ("3 MIN AGO"); the raider named in red', /SHIELD DOWN/.test(words(mate.querySelector('.cc-read'))) && / AGO$/.test(words(ours.querySelector('.cc-read'))) && /BY TRENDY/.test(words(mate)) && cls([...mate.querySelectorAll('.cc-read .sui-text-label')].find(l => /BY TRENDY/.test(l.textContent)), 'destructive'), [ours, mate].map(words).join(' | '));
  check('C · Focus: the pinned raid on you: RAID ON <PLANET> in yellow, the raider in red, RESPOND (the one outlined button besides SEND)', /^RAID ON OYMOP MAJOR/.test(words(pin)) && cls(pin.querySelector('.mw-pin-name'), 'warning') && /KESTREL/.test(words(pin.querySelector('.mw-pin-sides'))) && pin.querySelector('[data-respond="2-223"]').classList.contains('sui-screen-btn') && words(ours.querySelector('.cc-side-verb')) === 'VIEW', words(pin));
  check('A1: NOW, most urgent first, five at most: the raid on a guild-mate, the power ask (its own chip, ADD POWER), your raid', $$(w, '.mw-ctx [data-now] .mw-nowrow').map(r => r.dataset.now).join(' ') === 'raid power_ask raid' && $$(w, '.mw-ctx [data-now] .mw-nowrow').length <= 5, $$(w, '.mw-ctx [data-now] .mw-nowrow').map(r => r.dataset.now).join(' '));
  check('…the power ask is ChatCards\' own unit in its side form: named by who asked, one number (SHORT 20W), ADD', !!$(w, '.mw-ctx [data-now] .cc-now[data-kind="power_ask"]') && words($(w, '.mw-ctx [data-now] .cc-now[data-kind="power_ask"] .cc-side-name')) === 'LARCH' && /SHORT 20W/.test(words($(w, '.mw-ctx [data-now] .cc-now[data-kind="power_ask"] .cc-read'))) && !/NEEDS/.test(words($(w, '.mw-ctx [data-now] .cc-now[data-kind="power_ask"]'))));
  await click(w, pin.querySelector('[data-respond]'));
  check('…RESPOND opens the Console on that raid, and offers TELL #ROOM above the line (nothing posts by itself)', last(w, 'open_console_window').args.route === 'armada/raids/planet/2-223' && !!$(w, '.mw-talk .ms-share .ms-tell') && /IS RESPONDING TO THE ?RAID ON OYMOP MAJOR/.test(words($(w, '.ms-tell'))) && !calls(w, 'matrix_send').length, words($(w, '.ms-share')));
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
  check('review #15 / C · Focus: one raid, one name — NOW names YOUR RAID by the planet (the id on its title), a raid on a guild-mate RAID ON <PLANET>', /YOUR RAID/.test(words(ours)) && /^RAID ON NEGA HALVOR/.test(words(mate.querySelector('.cc-side-name'))) && !/^2-8812/.test(words(ours)) && /2-8812/.test(ours.querySelector('.cc-name').title), [ours, mate].map(words).join(' | '));

  /* A direct conversation with a rival: their raids, their stance, the enemy theme */
  const k = await win({ hash: '#comms/dm/1-88', fix: withRooms() });
  await settle(k, 200);
  const talk = $(k, '.mw-talk'), head = $(k, '.mw-talk .mw-head');
  check('a rival\'s conversation is drawn in the enemy theme, their name red', talk.classList.contains('sui-theme-enemy') && cls(head.querySelector('[data-head]'), 'destructive'), talk.className);
  check('…the topic line says whose side; W2 H4: their raid on YOU is said once, in BETWEEN YOU, while the column shows', /\[CW\] · RIVAL$/.test(words(head.querySelector('[data-topic]'))) && !/RAIDING/.test(words(head.querySelector('[data-topic]'))), words(head));
  await click(k, head.querySelector('.mw-more'), 60);
  check('…C · Focus: the head\'s acts MAP (their planet) · PROFILE · MORE (CHALLENGE, MUTE, RUN THIS ROOM); no PING', words(head.querySelector('.sui-screen-nav-right')) === 'MAPPROFILEMORE' && !!label(k, 'Challenge KESTREL') && $$(k, '.mw-head a').some(a => /^Map of /.test(a.getAttribute('aria-label') || '')) && !!$(k, '.mw-more-menu .mw-mute') && !label(k, 'Ping'), words(head) + ' ' + $$(k, '.mw-head a').map(a => a.getAttribute('aria-label')).join(','));
  await click(k, head.querySelector('.mw-more'), 60);
  const side = words($(k, '.mw-ctx'));
  const btw = $(k, '.mw-ctx [data-between]');
  check('A2 BETWEEN YOU: how often they hit one of yours (the war lists: attacks, not only raids), how often you hit them', !!btw && !btw.hidden && btw.querySelector('[data-hit]').dataset.hit === '3' && /HIT YOU ?3 TIMES/.test(words(btw)) && btw.querySelector('[data-you-hit]').dataset.youHit === '1' && /YOU HIT ?1 TIME/.test(words(btw)) && $$(k, '.mw-ctx [data-hit]').length === 1, btw ? words(btw) : words($(k, '.mw-ctx')));
  check('…the last battle between you, by the planet\'s name, what it is now and its VIEW (after ACTIONS)', btw.querySelector('[data-last]').dataset.last === '2-223' && /OYMOP MAJOR/.test(words(btw)) && btw.querySelector('[data-last]').dataset.outcome === 'RAIDING YOU' && /RESPOND$/.test(words(btw.querySelector('[data-last]').firstChild)) && btw.querySelector('[data-last]').dataset.respond === '2-223' && !!btw.previousElementSibling, words(btw));
  check('…W2 H4 / C · Focus: no NOW in a direct conversation — the slide-over is their PROFILE: who they are (STANCE RIVAL), what is between you, then their acts', !/NOW/.test(side.slice(0, 30)) && !$(k, '.mw-ctx [data-now]') && /^PROFILE/.test(side) && /STANCE ?RIVAL/.test(side) && !!$(k, '.mw-ctx [data-rival="1"]') && !!$(k, '.mw-ctx [data-between]') && !!$(k, '.mw-ctx [data-between] ~ .ms-do'), side.slice(0, 240));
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
  check('it reads its own identity\'s status and speaks as it', calls(w, 'matrix_status').some(c => c.args.asPlayer === '1-271') && /^VANTA-017$/.test(words($(w, '.mw-me'))) && /1-271/.test($(w, '.mw-me').title), words($(w, '.mw-me')));
  check('it never takes the primary\'s pending target, nor changes the remembered voice', !calls(w, 'matrix_take_pending_room').length && w.localStorage.getItem('structs.console.speak-as') === '0-1');
  w.__EMIT__('matrix::show_room', { route: 'comms/dm/1-61' }); await settle(w, 120);
  check('a Console route is for the primary\'s window, not this one', w.location.hash !== '#comms/dm/1-61');
  await click(w, $(w, '.mw-me'), 150);
  const pick = [...$$(w, '[data-speak="0-1"] a')].find(a => a.textContent === 'SPEAK AS');
  if (pick) await click(w, pick, 80);
  check('another voice opens its own window (the primary\'s), this one stays', !!pick && calls(w, 'open_chat_window').length === 1 && w.location.search === '?as=1-271', String(!!pick));
}

/* ── C · Focus (2026-12-21): two columns, the slide-over, the language, and what the old rounds still hold ── */
{
  const w = await win({ hash: room('guild'), width: 840 });
  const host = $(w, '#workspace');
  check('C · Focus: two columns — the rooms and the conversation; the context column is a slide-over, shut by default', host.classList.contains('mw-no-ctx') && !host.classList.contains('mw-over') && !host.classList.contains('mw-no-rail') && $(w, '.mw-foot').hidden);
  await click(w, $(w, '.mw-head .mw-act-fold'), 150);
  check('…PEOPLE opens it over the conversation\'s right side (pressed), its own head PEOPLE · N with ✕', host.classList.contains('mw-over') && !host.classList.contains('mw-no-ctx') && $(w, '.mw-head .mw-act-fold').getAttribute('aria-pressed') === 'true' && /^PEOPLE ?4/.test(words($(w, '.mw-ctx .mw-layer-head'))) && !!$(w, '.mw-ctx .mw-layer-head a[aria-label="Close who is here"]'), words($(w, '.mw-ctx .mw-headslot')));
  w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await settle(w, 40);
  check('…Escape closes it (focus back on PEOPLE)', host.classList.contains('mw-no-ctx') && $(w, '.mw-head .mw-act-fold').getAttribute('aria-pressed') === 'false');
  await click(w, $(w, '.mw-head .mw-act-fold'), 120); await click(w, $(w, '.mw-ctx .mw-layer-head a[aria-label="Close who is here"]'), 60);
  check('…and so does its ✕', host.classList.contains('mw-no-ctx'));
  w.__WIDTH__ = 640; w.dispatchEvent(new w.Event('resize')); await settle(w, 20);
  check('at 640 the rail folds into the foot of the conversations, with the same doors', host.classList.contains('mw-no-rail') && !$(w, '.mw-foot').hidden && $$(w, '.mw-foot .mw-rail-it').map(a => a.dataset.rail).join(' ') === 'dm guild galaxy add');
  const css = read('frontend/console/kit.css'), block = css.slice(css.indexOf('/* ── Messages window'));
  check('every rule of the window is scoped to its own page (map-window.css has mw- classes of its own)', block.split('\n').filter(l => /^\s*[.#a-z]/.test(l) && /\{/.test(l)).every(l => /^(html\[data-text="(medium|large|small|xlarge)"\] )?body\[data-window="messages"\]/.test(l.trim())));
  check('the language as tokens: four type roles (TITLE 24/32, LABEL 16/24, BODY 24/32, META 16/24), the 4·8·12·16·24 scale, a 2-px rule, a 4-px bar — all counts of --mw-px', /--mw-s1: calc\(4 \* var\(--mw-px\)\); --mw-s2: calc\(8 \* var\(--mw-px\)\); --mw-s3: calc\(12 \* var\(--mw-px\)\); --mw-s4: calc\(16 \* var\(--mw-px\)\); --mw-s5: calc\(24 \* var\(--mw-px\)\);/.test(block) && /--mw-title: calc\(24 \* var\(--mw-px\)\); --mw-title-lh: calc\(32 \* var\(--mw-px\)\);/.test(block) && /--mw-label: calc\(16 \* var\(--mw-px\)\); --mw-label-lh: calc\(24 \* var\(--mw-px\)\);/.test(block) && /--mw-body: calc\(24 \* var\(--mw-px\)\); --mw-body-lh: calc\(32 \* var\(--mw-px\)\);/.test(block) && /--mw-meta: calc\(16 \* var\(--mw-px\)\); --mw-meta-lh: calc\(24 \* var\(--mw-px\)\);/.test(block) && /--mw-rule: calc\(2 \* var\(--mw-px\)\); --mw-bar: calc\(4 \* var\(--mw-px\)\);/.test(block));
  const sizes = [...block.matchAll(/font-size: ([^;}]+)/g)].map(m => m[1].trim()).filter(v => !/^var\(--mw-(title|label|body|meta|ic)\)$|^1em$|^inherit$/.test(v)); /* (--mw-ic sizes an icon glyph, not text) */
  check('…no other text size in the window: every font-size is a role (the composer\'s own SEND pinned back to the kit\'s 8 px is the one named exception)', sizes.length === 1 && sizes[0] === '8px' && /\.ms-bar a\.sui-screen-btn \{ font-size: 8px; line-height: 16px; \}/.test(block), sizes.join(' | '));
  check('…text never shrinks to fit: none of the old step classes is left, in the sheet or the code', !/mw-long|mw-tight|mw-noface|mw-notail|mw-ch-small|cc-row-small|cc-side-small|ms-head-small|mw-head-small|mw-head-smaller|ms-who-small/.test(block) && !/fitDown\(head, \[|'mw-ch-small'|'mw-notail', 'mw-long'|mw-head-small/.test(read('frontend/console/messages-window.js') + read('frontend/console/room-messages.js')));
  check('…in the window ChatCards.fitDown keeps only its dot pass and fitRows sets no slot, step or height', /n\.ccFit = \{ steps: WIN \? \[\] : \[\]\.concat\(steps\)/.test(read('frontend/console/chat-cards.js')) && /if \(WIN\) \{ if \(\[\.\.\.rows\]\.some\(c => c\.clientWidth\)\) redots\(\); return; \}/.test(read('frontend/console/chat-cards.js')));
  check('…side lists cut a long name with … (whole on its title); the conversation wraps', /\.mw-name, body\[data-window="messages"\] \.mw-name > \.sui-text-label[^{]*\{[^}]*white-space: nowrap; overflow: hidden; text-overflow: ellipsis;/.test(block) && /\.ms-prose \{[^}]*overflow-wrap: anywhere/.test(block));
  check('…the composer is owner-locked: its bar re-pins the kit\'s own spacing and icon tokens', /\.ms-bar \{ --spacing-xs: 2px; --spacing-sm: 4px; --spacing-md: 8px; --spacing-lg: 12px; --spacing-xl: 16px; --icon-sm: 16px; --icon-md: 24px; --icon-lg: 32px; \}/.test(block) && !!$(w, '.mw-talk .ms-bar input[aria-label="Message"]'));
  check('…motion: a new line fades in (200 ms), a raid blinks (steps), both off under reduced motion; the game\'s sound engine is loaded', /\.ms-new \{ animation: mw-in 200ms linear both; \}/.test(block) && /\.mw-blink \{ animation: mw-blink 400ms steps\(1\) 3; \}/.test(block) && /prefers-reduced-motion: reduce/.test(block) && SCRIPTS.includes('frontend/sound.js') && SCRIPTS.includes('frontend/sound-catalogue.js'));
  /* The longest names: an unnamed planet's room is its owner's, a guild named in Hangul */
  const A = MSG.ACCOUNT, data = JSON.stringify({ rooms: A.rooms, activity: A.activity() });
  const l = await win({ hash: room('guild'), fix: { matrix_rooms: a => Object.assign({ guild_id: a.guildId, rally_room_id: rid('guild') }, JSON.parse(data)) }, ms: 300 });
  check('an unnamed planet\'s room is said by its owner\'s name', /MARILYN-FENWICK'S PLANET/.test(words($(l, '.mw-list'))), words($(l, '.mw-list')).slice(0, 400));
  await click(l, $(l, '.mw-guilds [data-rail="galaxy"]'), 200);
  check('a guild room named in Hangul is listed whole in the galaxy', /우주상사/.test(words($(l, '.mw-list'))));
}
{
  const OPS = MSG.room('ops', 'Harbour Watch', 'local', { canonical_alias: '#ops:' + HS, members: 212, unread: 4 });
  const w = await win({ hash: room('guild'), fix: withRooms(LONG, OPS) });
  await settle(w, 120);
  check('#17 NAMED YOU covers the whole message, its chips included (the outer message), with a yellow bar', $(w, '[data-event="$g7"]').classList.contains('ms-named') && /\.ms-msg\.ms-named, body\[data-window="messages"\] \.ms-msg\.ms-at \{ background: var\(--surface-player-highlight\); box-shadow: inset var\(--mw-bar\) 0 0 var\(--text-warning\); \}/.test(read('frontend/console/kit.css')));
  const author = $(w, '[data-event="$g1"] .ms-author');
  check('#4 an author\'s name wraps between its words, never an ellipsis', !!author && !author.classList.contains('el') && author.classList.contains('ms-wrap') && !author.querySelector('.el'));
  await go(w, room('cluster'));
  const og2 = $(w, '.mw-list [data-room="' + rid('ops') + '"]'), ln = $(w, '.mw-list [data-room="' + rid('kilgore') + '"]');
  check('#16 / r3 C1 a room with unread keeps its count at the right in the body colour (never teal), "@" teal when it named you', words(og2.querySelector('.mw-unread-n')) === '4' && !cls(og2.querySelector('.mw-name'), 'primary') && !cls(og2.querySelector('.mw-name'), 'hint') && !!ln.querySelector('.mw-at-n') && !cls(ln.querySelector('.mw-name'), 'warning'), og2.outerHTML.slice(0, 200));
  const dv = $(w, '.mw-talk [data-earlier]');
  check('#21 EARLIER rides in the first day\'s divider: one header, not two', !!dv && /^EARLIER·/.test(words(dv)) && !$$(w, '.mw-talk .ln').some(l => words(l) === 'EARLIER'), dv && words(dv));
  check('#25 the window\'s title names the conversation', w.document.title === 'Structs · Messages · #CLUSTER', w.document.title);
  const t = await win({ hash: room('trade') });
  await settle(t, 150);
  check('#23 a room\'s people are its own (matrix_members for the open room)', last(t, 'matrix_members').args.roomId === rid('trade') && /HERE · 2/.test(words($(t, '.mw-ctx [data-people]'))) && !$(t, '[data-nick="1-61"]'), words($(t, '.mw-ctx [data-people]')));
  const K = w.Kit;
  check('#8 K.up draws only what the face has: straight apostrophes, ~ for ≈, a count 3× as 3 TIMES; ranges through K.range (A TO B)', K.up('Sable\u2019s offer') === "SABLE'S OFFER" && K.up('raiding · \u2248 1 min') === 'RAIDING · ~1 MIN' && K.up('raided you 3\u00d7') === 'RAIDED YOU 3 TIMES' && K.up('Kilgore Crabla \u2013 Guild') === 'KILGORE CRABLA \u2013 GUILD' && K.up('\u00d71') === '\u00d71' && K.range('250 W', '3.2 KW') === '250 W TO 3.2 KW');
  check('the object pages\' tickets are in the window (RAID after a claim, RALLY), loaded in the Console\'s order', ['frontend/console/room-messages.js', 'frontend/console/dossier.js', 'frontend/console/objects.js', 'frontend/console/needs.js'].every((f, i, a) => SCRIPTS.indexOf(f) > (i ? SCRIPTS.indexOf(a[i - 1]) : -1)) && !!w.ObjPages && typeof w.ObjPages.rallyTicket === 'function' && typeof w.ObjPages.raidTicket === 'function' && !!w.Dossier && !!$(w, '.mw-talk .mw-head'));
  check('players #1 needs.js is in the window (an ask for power offers ADD POWER where you may add power)', SCRIPTS.includes('frontend/console/needs.js') && !!w.NeedsView && typeof w.NeedsView.addPower === 'function');
  const k = await win({ hash: room('kestrel') });
  await settle(k, 200);
  check('players #23 a rival\'s DM is in the list (red) and opens in the enemy theme', $(k, '.mw-list [data-room="' + rid('kestrel') + '"]').dataset.rival === '1' && $(k, '.mw-talk').classList.contains('sui-theme-enemy') && !$(k, '.mw-talk').classList.contains('sui-theme-player'));
  const tp = $(k, '.mw-head [data-topic]');
  check('R2 #1 / R8-3 an id in the topic is one piece (.sx-id) beside the person, first; the raid on you is pinned over the log, not said again in the head', words(tp) === '1-88 · [CW] · RIVAL' && [...tp.querySelectorAll('.sx-id')].some(x => x.textContent === '1-88') && !!$(k, '.mw-talk [data-pin="2-223"]'), words(tp));
  const glued = [...tp.querySelectorAll('.mw-glue')];
  check('R3-10 / N3 a separator rides in a glue with what follows it (no line ends on "·"); one that would start a line is hidden by the shared pass', glued.length === 2 && glued.every(g => g.firstChild.classList.contains('mw-dot')) && /ChatCards\.dots\(topic, '\.mw-dot', 'mw-dot-off', 'cc-break'\)/.test(read('frontend/console/messages-window.js')), tp.innerHTML);
}
{
  /* A direct conversation: the person card (their side's colour), BETWEEN YOU, ONE list of acts. */
  const t = await win({ hash: '#comms/dm/1-61', width: 960 }); await settle(t, 200);
  check('C · Focus: a guild-mate\'s name in their card is the body colour (teal is you)', !!t.document.querySelector('.mw-ctx .ms-who') && !t.document.querySelector('.mw-ctx .ms-who .sui-text-primary'), t.document.querySelector('.mw-ctx .ms-who') && t.document.querySelector('.mw-ctx .ms-who').innerHTML.slice(0, 200));
  await click(t, $(t, '.mw-ctx [data-do] [data-act="send"]'), 250);
  { const tt = [...t.document.querySelectorAll('.sx-float')].pop();
    check('r4 R4-12: ARRIVES never starts a line with a dot: AT ONCE, CANNOT BE TAKEN BACK', !!tt && /ARRIVESAT ONCE, CANNOT BE TAKEN BACK/.test(tt.textContent) && !/· CANNOT/.test(tt.textContent), tt && tt.textContent); }
  const k = await win({ hash: '#comms/dm/1-88', fix: withRooms(), width: 960 }); await settle(k, 250);
  check('10x a rival is never offered INVITE', !$(k, '.mw-ctx [data-do] [data-act="invite"]') && !!$(k, '.mw-ctx [data-do] [data-act="send"]'));
  await click(k, $(k, '.mw-ctx [data-do] [data-act="send"]'), 250);
  const kt = [...k.document.querySelectorAll('.sx-float')].pop();
  check('r4 R4-5: a rival\'s name in the person card is red; their room has no NOW (W2 H4) and never says THEIR RAID', !!k.document.querySelector('.mw-ctx .ms-who .sui-text-destructive') && !/THEIR RAID/.test(k.document.querySelector('.mw-ctx').textContent) && !k.document.querySelector('.mw-ctx [data-now]'), k.document.querySelector('.mw-ctx').textContent.slice(0, 200));
  check('r3 R3-3: the SEND ticket to a rival draws their name in rival red on its TO row, never our teal', !!kt && kt.querySelector('.ms-send-to').dataset.stance === 'destructive' && !!kt.querySelector('.ms-send-to .sui-text-destructive') && !kt.querySelector('.ms-send-to .sui-text-primary'), kt && kt.querySelector('.ms-send-to').outerHTML);
  const n = await win({ hash: room('tern'), width: 1000 });
  await settle(n, 150);
  check('R3 N2 the head of a DM names their guild and offers their map once their card is read', !!$(n, '.mw-head') && /^1-61 · \[OH\]$/.test(words($(n, '.mw-head [data-topic]'))) && !!$$(n, '.mw-head a').find(a => /^Map of /.test(a.getAttribute('aria-label') || '')), words($(n, '.mw-head')));
  const before = calls(n, 'matrix_refs').filter(c => (c.args.ids || []).includes('1-88')).length;
  await click(n, $(n, '.mw-list [data-room="' + rid('kestrel') + '"]'), 250);
  check('R3 N2 …on a first visit (no card yet) the head reads it and is drawn again when it lands: guild tag and MAP', calls(n, 'matrix_refs').filter(c => (c.args.ids || []).includes('1-88')).length >= Math.max(1, before) && /^1-88 · \[CW\] · RIVAL/.test(words($(n, '.mw-head [data-topic]'))) && !!$$(n, '.mw-head a').find(a => /^Map of /.test(a.getAttribute('aria-label') || '')), words($(n, '.mw-head')));
  check('C · Focus: a direct conversation keeps the guild\'s channels in the list (DIRECT is in the guild\'s part)', /# ?ORBITAL HYDRO/.test(words($(n, '.mw-list'))) && /# ?CLUSTER/.test(words($(n, '.mw-list'))), words($(n, '.mw-list')).slice(0, 200));
  const g = await win({ hash: room('guild'), width: 1000 });
  await settle(g, 150);
  const q = $(g, '[data-event="$g2"] .ms-quote');
  check('R7-14 a reply quote that is cut keeps its whole text on its title', !!q && q.title === 'TERN North Ring is full.', q && q.title);
  check('R3 a member count in the topic never splits from its number', !!$(g, '.mw-head [data-topic] .sx-id') && $(g, '.mw-head [data-topic] .sx-id').textContent === '4 HERE');
  const a1 = $(g, '[data-event="$g1"] .ms-author');
  check('R6-3 the rank tag is on the author\'s title too (the head\'s tag is META in tertiary)', !!a1 && /\[OH\]$/.test(a1.title) && !!$(g, '[data-event="$g1"] .ms-head > .ms-tag.mw-meta-l'), a1 && a1.title);
  const tone = n0 => (n0 ? ((n0.querySelector('.sui-text-label') || n0).className.match(/sui-text-(primary|destructive|accent)/) || [null, 'plain'])[1] : 'none');
  check('C · Focus: one relation rule for authors — a guild-mate plain (TERN, ILEX [OH]), you teal, by your name', tone($(g, '[data-event="$g1"] .ms-author')) === 'plain' && tone($(g, '[data-event="$g2"] .ms-author')) === 'plain' && tone($(g, '[data-event="$g3"] .ms-head > :first-child')) === 'primary' && /^MARROW/.test(words($(g, '[data-event="$g3"] .ms-head'))));
  const sb = await win({ hash: room('sable'), width: 1000 });
  await settle(sb, 150);
  check('R4-5 anyone else (SABLE [TW], not ours, not a rival) is plain', tone($(sb, '[data-event="$s1"] .ms-author')) === 'plain', tone($(sb, '[data-event="$s1"] .ms-author')));
  const kk = await win({ hash: room('kestrel'), width: 1000 });
  await settle(kk, 200);
  check('R4-5 a rival author is red', tone($(kk, '[data-event="$ke1"] .ms-author')) === 'destructive');
  const src = read('frontend/console/room-messages.js');
  check('R5-1 the bar holds three acts at most (react, reply, the menu); THREAD is in the menu', !/'combat-log', 'Thread from '/.test(src) && /items\.push\(K\.link\('THREAD'/.test(src));
  check('R7-13 the header\'s map act is named by the planet\'s name once known', /mapAct\.setAttribute\('aria-label', said\(\)\)/.test(read('frontend/console/messages-window.js')));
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
