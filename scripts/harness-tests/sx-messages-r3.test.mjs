// Chat round 3 (builder W): the Messages window as the room where the game happens — the war-room side column (NOW,
// PINNED, HERE), BETWEEN YOU in a direct conversation (sx-messages-window), the head's topic, per-room unread, reactions,
// who is writing, the quick switcher and the room keys, opening on the newest line or the NEW line, image messages
// without their raw file name, the SHARE strip above the line and /report, objects the app could not read asked again.
// Spec: .claude/canvas-desktop-sui/CHAT_R3_SPEC.md.
// Run from the repo root: node scripts/harness-tests/sx-messages-r3.test.mjs
import { JSDOM } from './node_modules/jsdom/lib/api.js';
import { readFileSync } from 'node:fs';
import { check, done, settle } from './_sx.mjs';

const read = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const PAGE = read('frontend/console/messages.html');
const SCRIPTS = [...PAGE.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]).map(s => (s.startsWith('../') ? 'frontend/' + s.slice(3) : 'frontend/console/' + s));
const BODY = /<body([^>]*)>/.exec(PAGE)[1];
const CSS = read('frontend/console/kit.css');
const HS = 'matrix.oh.test', rid = n => '!' + n + ':' + HS, enc = encodeURIComponent;

async function win({ hash = '#comms', fix = {}, ms = 200, before = null } = {}) {
  const dom = new JSDOM('<!doctype html><body' + BODY + '><div id="sx-root"></div></body>', { url: 'https://app.test/console/messages.html' + hash, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  if (before) before(w);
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
const key = async (w, node, k, mods = {}, ms = 120) => { node.dispatchEvent(new w.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, mods))); await settle(w, ms); };
const room = (name, tail) => '#comms/0-1/' + enc(rid(name)) + (tail || '');
const field = w => $(w, '.mw-talk input[aria-label="Message"]');
const type = async (w, text, ms = 250) => { const f = field(w); f.value = text; f.dispatchEvent(new w.Event('input', { bubbles: true })); await key(w, f, 'Enter', {}, ms); };
const W = { w_scene: true };
/* (The busy scene without the raid on you: an old result's strip waits while a raid is on you — C · Focus.) */
const WS = { w_scene: true, mcp_raids: { raids: [] } };
const QUIET = { mcp_raids: { raids: [] }, mcp_power_ask_state: { mine: null, answerable: [] } };

/* ── A1 · NOW in a guild channel (W2: compact side rows, three on show, one fight one row) ─────────────────── */
{
  const w = await win({ hash: room('guild'), fix: W, ms: 300 });
  const rows = $$(w, '.mw-ctx [data-now] .mw-nowrow');
  check('A1 NOW (C · Focus: the slide-over\'s): most urgent first — the open rally, the raid on a guild-mate, the power ask, your own raid, the contest; the raid on you is pinned over the log instead (W2 H1: the raid the rally answers is the rally\'s row)', rows.map(r => r.dataset.now).join(' ') === 'rally raid power_ask raid contest' && !$(w, '.mw-ctx [data-now] [data-raid="2-223"]') && !!$(w, '.mw-talk [data-pin="2-223"]'), rows.map(r => r.dataset.now).join(' '));
  check('W2 B3: three rows on show, then "+2 MORE" opens the rest in place', rows.filter(r => !r.hidden).length === 3 && words($(w, '.mw-ctx [data-now] .mw-now-more')) === '+2 MORE', rows.map(r => r.hidden ? 'h' : 'v').join(''));
  await click(w, $(w, '.mw-ctx [data-now] .mw-now-more'));
  check('…pressed, every row shows and the line says FEWER', rows.every(r => !r.hidden) && words($(w, '.mw-ctx [data-now] .mw-now-more')) === 'FEWER' && $(w, '.mw-ctx [data-now] .mw-now-more').getAttribute('aria-expanded') === 'true');
  const rally = $(w, '.mw-ctx [data-now] .cc-now[data-kind="rally"]');
  check('W2 B2: the rally row is named by the planet it defends alone (no "RALLY ·" on the name); RALLY leads its reading', !!rally && words(rally.querySelector('.cc-side-name')) === 'DOCKSIDE' && /^RALLY · COUNTER-RAID ON SALTMARSH · 9 ANSWERED$/.test(words(rally.querySelector('.cc-read'))), rally && words(rally));
  check('C · Focus: one way to answer a rally — NOW\'s rally row says SEE RALLY (the sheet in the log), never the old ANSWER modal', words(rally.querySelector('.cc-side-verb')) === 'SEE RALLY' && rally.querySelector('.cc-side-verb').dataset.act === 'see-rally');
  check('W2 H2: one anatomy for every NOW row — art, name, reading, ONE verb said as a link, no menu door on any', rows.every(r => r.classList.contains('cc-now') && !!r.querySelector('.cc-tile') && !!r.querySelector('.cc-side-name') && !!r.querySelector('.cc-read') && r.querySelectorAll('.cc-side-verb').length === 1 && !r.querySelector('.cc-door')), rows.map(words).join(' | '));
  check('W2 B3: the side rows are not the log\'s: never measured by fitRows (no equal heights, no stacked verbs)', rows.every(r => !r.querySelector('.cc-row').style.minHeight && !r.querySelector('.cc-row-stack')));
  check('…the row: art beside two lines — the name with its verb at its right, the reading under them the row\'s width (CSS grid)', /\.cc-now > \.cc-row\.cc-side-row \{ display: grid; grid-template-columns: auto minmax\(0, 1fr\) auto;/.test(CSS) && /\.cc-now > \.cc-row\.cc-side-row > \.cc-main > \.cc-read \{ grid-row: 2; grid-column: 2 \/ span 2;/.test(CSS) && /\.cc-now > \.cc-row\.cc-side-row > \.cc-acts \{ grid-row: 1; grid-column: 3;/.test(CSS));
  check('W2 B1 / C · Focus: a side row is a side list — its name and its reading are cut with … (whole on the title), never shrunk (CSS)', /\.cc-now > \.cc-row\.cc-side-row > \.cc-main > \.cc-read \{[^}]*white-space: nowrap; overflow: hidden; text-overflow: ellipsis; \}/.test(CSS) && /\.cc-now \.cc-side-name \{[^}]*text-overflow: ellipsis; \}/.test(CSS));
  check('…the column reads NOW, PINNED, HERE', $$(w, '.mw-ctx .mw-fit > .sx-sec').map(x => (x.dataset.now && 'now') || (x.dataset.people && 'here') || (/^PINNED/.test(words(x)) && 'pinned') || '?').join(' ') === 'now pinned here');
  const contest = $(w, '.mw-ctx [data-now] [data-now="contest"]');
  check('A1: Sector Blitz while one runs: SECTOR BLITZ · RANK 2 OF 3 · 3,800 POINTS, its verb OPEN (the standings)', !!contest && /RANK 2 OF 3 · 3,800 POINTS/.test(words(contest.querySelector('.cc-read'))) && words(contest.querySelector('.cc-side-verb')) === 'OPEN', contest && words(contest));
  await click(w, contest.querySelector('.cc-side-verb'));
  check('…which opens the Console on the contest', last(w, 'open_console_window').args.route === 'lab/stats/contest');
  /* NOW follows what the window hears: a call landing in this room draws it again in place. */
  const before = calls(w, 'mcp_guild_command').length;
  w.__EMIT__('matrix::timeline', { guild_id: '0-1', room_id: rid('guild'), messages: [{ event_id: '$wr2', sender: '@1-61:' + HS, sender_name: 'Tern', player_id: '1-61', body: 'Rally', kind: 'text', self: false, ts: Date.now(), ping: { v: 1, kind: 'rally', raid: { planet: '2-61' } } }] });
  await settle(w, 1500);
  check('…a call landing in this room reads the calls again and NOW is drawn again in place (never emptied while it reads)', calls(w, 'mcp_guild_command').length > before && $$(w, '.mw-ctx .mw-fit > [data-now]').length === 1);
}
{
  /* W2 H1: the rally to raid Kestrel's home while he raids Tern — your raid on that home is said on the rally's row. */
  const RALLY = { v: 1, kind: 'rally', raid: { planet: '2-61', member: '1-61', attacker: '1-88', fleet: '9-88' }, home: '2-8812', asks: ['raid', 'contribute', 'watch'], direct: false, note: '' };
  const RAIDS = { raids: [
    { planet_id: '2-61', fleet_id: '9-88', status: 'ongoing', updated_ms: Date.now() - 300000, seized_ore: 0, defender: '1-61', attacker: '1-88', our_side: 'none', live: true, stale: false },
    { planet_id: '2-8812', fleet_id: '9-194', status: 'ongoing', updated_ms: Date.now() - 120000, seized_ore: 0, defender: '1-88', attacker: '1-194', our_side: 'attacker', live: true, stale: false }] };
  const w = await win({ hash: room('guild'), fix: { mcp_raids: RAIDS, mcp_power_ask_state: { mine: null, answerable: [] }, mcp_guild_command: { guild: '0-1', me: { player: '1-194', rank: 4, rights: { rally: true } }, rallies: [{ event_id: '$hr1', room_id: rid('guild'), poster: '1-61', poster_name: 'Tern', at_ms: Date.now() - 200000, rally: RALLY, claim: null, closed: false, tally: { total: 1, keys: [] } }], rally_room_id: rid('guild') } }, ms: 300 });
  const rows = $$(w, '.mw-ctx [data-now] .mw-nowrow');
  check('W2 H1: one fight is one row — the rally carries the raid it answers and your raid on its target ("YOUR RAID ON ASHFALL")', rows.length === 1 && rows[0].dataset.now === 'rally' && /YOUR RAID ON ASHFALL/.test(words(rows[0].querySelector('.cc-read'))), rows.map(words).join(' | '));
}
{
  const v = await win({ hash: room('guild'), fix: QUIET, ms: 300 });
  check('A1: nothing live and no contest: NOW is absent (no empty box, no sentence)', !$(v, '.mw-ctx [data-now]') && !/^NOW/.test(words($(v, '.mw-ctx'))), words($(v, '.mw-ctx')).slice(0, 80));
}
{
  const offer = () => ({ event_id: '$cc1', sender: '@1-322:' + HS, sender_name: 'Ilex', player_id: '1-322', body: 'RAID proof', kind: 'text', self: false, ts: Date.now() - 120000, work: { kind: 'offer', task: 'RAID', object: '9-322', block_start: 2612000, target: '2-8812', difficulty: 28000 } });
  const w = await win({ hash: room('cluster'), fix: Object.assign({}, QUIET, { matrix_timeline: a => ({ messages: a.roomId === rid('cluster') ? [offer()] : [] }) }), ms: 300 });
  check('A1: a Cluster call in this room nobody finished is in NOW as its own side row', !!$(w, '.mw-ctx [data-now] .cc-now[data-kind="work"]'), words($(w, '.mw-ctx')).slice(0, 200));
}

/* ── A3 · the head's topic ─────────────────────────────────────────────────────────────────────────────────── */
{
  const w = await win({ hash: room('crew'), fix: W, ms: 300 });
  const t = $(w, '.mw-head [data-topic]');
  check('A3: the topic drops its server\'s address ("PUBLIC CHAT FOR ORBITALHYDRO / CREW.OH.ENERGY"), then says how many are here', words(t) === 'PUBLIC CHAT FOR ORBITALHYDRO · 4 HERE', words(t));
  check('…in META (the hint colour) under the pane\'s TITLE (CSS)', /\.mw-head \.mw-topic \{ display: block; max-width: 100%; color: var\(--text-hint\);/.test(CSS) && !!$(w, '.mw-head [data-topic].sui-text-tiny'));
  const clean = w.MessagesWindow.cleanTopic;
  check('A3: links, servers and room addresses go; words with dots stay', clean('See https://x.test/rules first') === 'See first' && clean('Ops #ops:matrix.oh.test') === 'Ops' && clean('v0.3 notes · Dockside. Bring water.') === 'v0.3 notes · Dockside. Bring water.', [clean('See https://x.test/rules first'), clean('Ops #ops:matrix.oh.test'), clean('v0.3 notes · Dockside. Bring water.')].join(' | '));
  const n = await win({ hash: room('wing'), ms: 250 });
  check('A3: no topic → just the count', /^\d[\d,]* (HERE|MEMBERS?)$/.test(words($(n, '.mw-head [data-topic]'))), words($(n, '.mw-head [data-topic]')));
}

/* ── E2 · an image never prints its raw file name ──────────────────────────────────────────────────────────── */
{
  const w = await win({ hash: room('crew'), fix: W, ms: 300 });
  const uuid = $(w, '[data-event="$cw3"]'), human = $(w, '[data-event="$cw4"]');
  check('E2: an image sent under a UUID file name says IMAGE · GIF and SHOW, never the name', !/0E9A36F1/i.test(words(uuid)) && words(uuid.querySelector('.ms-image')) === 'IMAGE · GIFSHOW' && uuid.querySelector('.ms-image').dataset.image === 'GIF', words(uuid));
  check('…a human file name may stay, the kind beside SHOW', /harbour-at-dusk\.png/.test(words(human)) && /IMAGE · PNG/.test(words(human.querySelector('.ms-image'))), words(human));
  await click(w, [...uuid.querySelectorAll('a')].find(a => a.textContent === 'SHOW'));
  check('…SHOW still asks the desktop app for the picture, as data', last(w, 'matrix_media').args.mxc === 'mxc://' + HS + '/uuidgif');
}

/* ── B1 · the SHARE strip above the line · B2 · /report ────────────────────────────────────────────────────── */
{
  const w = await win({ hash: room('crew'), fix: WS, ms: 350 });
  const strip = $(w, '.mw-talk .ms-share .cc-share'), line = field(w).closest('.bx');
  check('B1: your raid that finished in the last hour waits above the line as one strip (RAID ON GULLROCK · WON), never inside the line', !!strip && /RAID ON GULLROCK/.test(words(strip)) && /WON/.test(words(strip)) && !line.contains(strip) && !!strip.closest('.ms-share').nextElementSibling && strip.closest('.ms-share').nextElementSibling.classList.contains('ms-typing'), strip ? words(strip) : 'none');
  await click(w, strip.querySelector('[data-act="share"]'), 150);
  const post = last(w, 'matrix_ping_post');
  check('…SHARE posts the raid\'s own frame (a STATUS ping naming the raid, no prose) and the strip goes', !!post && post.args.kind === 'status' && (post.args.refs || []).some(r => r.kind === 'raid' && r.id === '2-9041') && !$(w, '.mw-talk .ms-share .cc-share'), JSON.stringify(post && post.args));
  const v = await win({ hash: room('crew'), fix: WS, ms: 350 });
  await click(v, $(v, '.mw-talk .ms-share [data-act="dismiss"]'), 150);
  check('…the close door dismisses that result (gone, nothing posted)', !$(v, '.mw-talk .ms-share .cc-share') && !calls(v, 'matrix_ping_post').length);
  const d = await win({ hash: '#comms/dm/1-88', fix: WS, ms: 350 });
  check('B1: the strip shows in a direct conversation too (a report to a friend)', !!$(d, '.mw-talk .ms-share .cc-share'));
  const r = await win({ hash: room('crew'), fix: WS, ms: 350 });
  await type(r, '/report gullrock');
  const rp = last(r, 'matrix_ping_post');
  check('B2: /report <planet> posts that result\'s card the same way', !!rp && (rp.args.refs || []).some(x => x.kind === 'raid' && x.id === '2-9041'), JSON.stringify(rp && rp.args));
  await type(r, '/share nowhere');
  check('…/share is its alias; naming nothing it knows says so and posts nothing', calls(r, 'matrix_ping_post').length === 1 && /No result naming nowhere/i.test(words($(r, '.mw-talk .ms-log'))), words($(r, '.mw-talk .ms-log')).slice(-120));
  const f = field(r); f.value = '/'; f.dispatchEvent(new r.Event('input', { bubbles: true })); await settle(r, 60);
  const cmd = $$(r, '.ms-pal .ms-cmd').find(a => a.dataset.cmd === '/report');
  check('B2: /report is in the command table under GAME (the palette and /help draw it), /share its alias', !!cmd && /also \/share/.test(cmd.getAttribute('aria-label')), cmd && cmd.getAttribute('aria-label'));
}

/* ── C2 reactions · C3 who is writing ──────────────────────────────────────────────────────────────────────── */
{
  const w = await win({ hash: room('guild'), ms: 300 });
  const g1 = $(w, '[data-event="$g1"]'), mine = g1.querySelector('.rx.sx-on'), other = [...g1.querySelectorAll('.rx')].find(x => !x.classList.contains('sx-on') && words(x) === '1');
  check('C2: a message\'s reactions are pills with their counts, yours outlined teal (CSS)', !!mine && words(mine) === '3' && !!other && /\.rx\.sx-on \{ border-color: var\(--accent-primary\);/.test(CSS));
  await click(w, other, 120);
  check('…pressing a pill adds yours (matrix_react)', last(w, 'matrix_react').args.on === true && last(w, 'matrix_react').args.key === ':defend:');
  const slot = $(w, '.mw-talk .ms-typing'), line = field(w).closest('.bx');
  check('C3: who is writing has its own slot just above the line (outside it), kept one line high while nobody writes', !!slot && slot.dataset.typing === '0' && !!slot.querySelector('.ms-typing-none') && !line.contains(slot) && slot.nextElementSibling && slot.nextElementSibling.contains(line));
  const log = $(w, '.mw-talk .ms-log'), firstLine = log.firstElementChild;
  w.__EMIT__('matrix::typing', { guild_id: '0-1', room_id: rid('guild'), names: ['Tern'] }); await settle(w, 40);
  check('…someone writing is said there ("TERN IS WRITING") without drawing the log again (the timeline never moves)', slot.dataset.typing === '1' && words(slot) === 'TERN IS WRITING' && log.firstElementChild === firstLine, words(slot));
  w.__EMIT__('matrix::typing', { guild_id: '0-1', room_id: rid('guild'), names: ['Tern', 'Ilex', 'Wren'] }); await settle(w, 40);
  check('…several: two named, the rest counted', words(slot) === 'TERN, ILEX +1 ARE WRITING', words(slot));
  check('…the slot keeps its height whether anyone writes (CSS)', /\.ms-typing \{ flex: none; justify-content: center; min-height: var\(--mw-label-lh\);/.test(CSS) && /\.ms-typing > \.ms-typing-none \{ visibility: hidden; \}/.test(CSS));
}

/* ── D1 · the quick switcher · D2 · Alt+arrows and Escape ──────────────────────────────────────────────────── */
{
  const w = await win({ hash: room('guild'), ms: 300 });
  await key(w, field(w), 'k', { metaKey: true }, 80);
  const qs = $(w, '[data-switcher]'), names = $$(w, '[data-switcher] .mw-qs-row').map(r => words(r.querySelector('.mw-qs-name')));
  check('D1: ⌘K in the window opens the switcher (not the Console\'s menu): conversations and people, unread first', !!qs && names[0] === 'TERN' && names.indexOf('#CLUSTER') < names.indexOf('#WATER WING') && !$(w, '[aria-label="Menu"]'), names.join(' | '));
  check('…people you have no conversation with yet, from the members read here (NEW DIRECT)', $$(w, '[data-switcher] .mw-qs-row[data-qs="person"]').some(r => /ILEX/.test(words(r)) && /NEW DIRECT/.test(words(r))));
  const input = $(w, '[data-switcher] input');
  input.value = 'clu'; input.dispatchEvent(new w.Event('input', { bubbles: true })); await settle(w, 40);
  check('…typing filters it', $$(w, '[data-switcher] .mw-qs-row').map(words).join('|') === '#CLUSTER6', $$(w, '[data-switcher] .mw-qs-row').map(words).join('|'));
  await key(w, input, 'Enter', {}, 250);
  check('…Enter opens the pick and closes the list', decodeURIComponent(w.location.hash) === '#comms/0-1/' + rid('cluster') && !$(w, '[data-switcher]'), w.location.hash);
  await key(w, field(w), 'k', { ctrlKey: true }, 80);
  check('…Ctrl+K opens it too', !!$(w, '[data-switcher]'));
  await key(w, $(w, '[data-switcher] input'), 'Escape', {}, 80);
  check('…Escape closes it', !$(w, '[data-switcher]'));

  const order = () => $$(w, '.mw-list .mw-ch[data-room]').map(r => r.dataset.room);
  const at = () => decodeURIComponent(w.location.hash).split('/').pop();
  const list0 = order(), i = list0.indexOf(rid('cluster'));
  await key(w, field(w), 'ArrowDown', { altKey: true }, 250);
  check('D2: Alt+↓ opens the next room down the list', at() === list0[i + 1], at() + ' vs ' + list0[i + 1]);
  const list1 = order(), j = list1.indexOf(at());
  await key(w, field(w), 'ArrowUp', { altKey: true }, 250);
  check('…Alt+↑ the one above', at() === list1[j - 1], at() + ' vs ' + list1[j - 1]);
  await key(w, field(w), 'ArrowDown', { altKey: true, shiftKey: true }, 250);
  check('D2: Alt+Shift+↓ skips to the next room with unread (Tern named you)', at() === rid('tern'), at() + ' / ' + $$(w, '.mw-list .mw-ch[data-room]').map(r => r.dataset.room + (r.classList.contains('mw-unread') ? '*' : '')).join(' '));
}
{
  const w = await win({ hash: room('guild'), ms: 300 });
  check('E1: a room with unread draws its NEW line, marked for landing', !!$(w, '.mw-talk .ms-log [data-new]') && /NEW · 2/.test(words($(w, '.mw-talk .ms-log [data-new]'))));
  const n = calls(w, 'matrix_mark_read').length;
  await key(w, field(w), 'Escape', {}, 120);
  check('D2: Escape in the conversation (nothing open to close) marks it read: the NEW line goes', !$(w, '.mw-talk .ms-log [data-new]') && calls(w, 'matrix_mark_read').length > n, String(calls(w, 'matrix_mark_read').length - n));
}

/* ── E1 · more unread than one screen: it opens on the NEW line, not the foot, never the top ───────────────── */
{
  let W0 = null;
  const lay = w => {
    /* The log lays out: each child 40 px tall, 120 px on show; a child's box from its place and the scroll. */
    const top = new WeakMap(), isLog = n => n.classList && n.classList.contains('ms-log'), H = n => n.children.length * 40;
    const P = w.HTMLElement.prototype, rect = P.getBoundingClientRect;
    Object.defineProperty(P, 'scrollHeight', { configurable: true, get() { return isLog(this) ? H(this) : 0; } });
    Object.defineProperty(P, 'clientHeight', { configurable: true, get() { return isLog(this) ? 120 : 0; } });
    Object.defineProperty(P, 'scrollTop', { configurable: true, get() { return top.get(this) || 0; }, set(v) { top.set(this, isLog(this) ? Math.max(0, Math.min(v, H(this) - 120)) : 0); } });
    P.getBoundingClientRect = function () { if (isLog(this)) return { top: 0, bottom: 120, left: 0, right: 600, width: 600, height: 120 }; const p = this.parentElement; if (p && isLog(p)) { const t = [...p.children].indexOf(this) * 40 - (top.get(p) || 0); return { top: t, bottom: t + 40, left: 0, right: 600, width: 600, height: 40 }; } return rect.call(this); };
    w.ResizeObserver = undefined;
  };
  const w = await win({ hash: room('guild'), ms: 300, before: w => { W0 = w; lay(w); },
    fix: { matrix_rooms: a => { const M = W0.__MSG__; return JSON.parse(JSON.stringify({ guild_id: a.guildId, rooms: Object.values(M.R).map(r => (r.room_id === rid('guild') ? Object.assign({}, r, { unread: 7 }) : r)), rally_room_id: rid('guild'), activity: M.activityOf(M.T) })); } } });
  const log = $(w, '.mw-talk .ms-log'), dv = log.querySelector('[data-new]'), idx = [...log.children].indexOf(dv), max = log.scrollHeight - 120;
  check('E1: with more unread than one screen it opens on the NEW line, near the top — not the foot, not the top', !!dv && /NEW · \d/.test(words(dv)) && log.scrollTop === idx * 40 - 8 && log.scrollTop > 0 && log.scrollTop < max, 'top ' + log.scrollTop + ', divider at ' + idx * 40 + ', foot ' + max);
  /* Something said while it is held there: still on the NEW line (the reader has not moved). */
  w.__EMIT__('matrix::timeline', { guild_id: '0-1', room_id: rid('guild'), messages: [{ event_id: '$late9', sender: '@1-61:' + HS, sender_name: 'Tern', player_id: '1-61', body: 'More.', kind: 'text', self: false, ts: Date.now() }] });
  await settle(w, 60);
  const dv2 = log.querySelector('[data-new]');
  check('…a new line while it is held there keeps the NEW line in place', !!dv2 && log.scrollTop === [...log.children].indexOf(dv2) * 40 - 8, String(log.scrollTop));
  /* The reader scrolls to the foot: from then on it holds the foot. */
  log.dispatchEvent(new w.Event('wheel')); log.scrollTop = log.scrollHeight; log.dispatchEvent(new w.Event('scroll'));
  w.__EMIT__('matrix::timeline', { guild_id: '0-1', room_id: rid('guild'), messages: [{ event_id: '$late10', sender: '@1-61:' + HS, sender_name: 'Tern', player_id: '1-61', body: 'And more.', kind: 'text', self: false, ts: Date.now() }] });
  await settle(w, 60);
  check('…once the reader reaches the foot it holds the foot', log.scrollTop === log.scrollHeight - 120, log.scrollTop + ' of ' + (log.scrollHeight - 120));
}

/* ── refsFor · an object the app answered nothing for is asked again, later each time ──────────────────────── */
{
  let fail = true;
  const w = await win({ hash: room('guild'), ms: 300 });
  const M = w.ConsoleMessages, inv = w.__TAURI__.core.invoke;
  w.__TAURI__.core.invoke = (c, a) => (c === 'matrix_refs' && (a.ids || []).includes('2-4242') ? (fail ? Promise.resolve({ refs: [] }) : Promise.resolve({ refs: [{ id: '2-4242', kind: 'planet', title: 'Planet 2-4242', rows: [] }] })) : inv(c, a));
  await M.refsFor(['2-4242']);
  const first = M.hub.refs.get('2-4242');
  check('refs: an object answered absent is held absent ({card: null}) with its miss counted', !!first && first.card === null && first.misses === 1);
  check('…and not asked again at once', (await M.refsFor(['2-4242'])) === 0);
  first.at = Date.now() - 31000; fail = false;
  check('…but asked again after its wait, and then known', (await M.refsFor(['2-4242'])) === 1 && !!(M.hub.refs.get('2-4242').card));
  w.__TAURI__.core.invoke = (c, a) => (c === 'matrix_refs' ? Promise.reject(new Error('timeout')) : inv(c, a));
  await M.refsFor(['2-5151']);
  check('…a read that fails outright counts as a miss too (asked again later, not never)', M.hub.refs.get('2-5151').card === null && M.hub.refs.get('2-5151').misses === 1);
}

/* ── r3 panel (W2): the mediums and lows ──────────────────────────────────────────────────────────────────── */
{
  const w = await win({ hash: room('guild'), fix: W, ms: 300 });
  const here = $(w, '.mw-ctx [data-people]');
  check('W2 M1 / C · Focus: one count for the room — HERE counts who is online (8), the away are their own count (1 AWAY); the head\'s topic and its PEOPLE act say the same number', /^HERE · 8/.test(words(here)) && /1 AWAY/.test(words(here)) && / · 8 HERE$/.test(words($(w, '.mw-head [data-topic]'))) && $(w, '.mw-head .mw-act-fold .mw-act-n').dataset.count === '8', words(here) + ' / ' + words($(w, '.mw-head [data-topic]')));
  const face = $(w, '[data-nick="1-61"] a[data-dossier]:not(.ms-wrap)');
  check('W2 M3: one tab stop per person in HERE — the face is out of the tab order and hidden from readers, the name is the door', !!face && face.tabIndex === -1 && face.getAttribute('aria-hidden') === 'true' && !!$(w, '[data-nick="1-61"] a.ms-wrap[aria-haspopup="menu"]'));
  check('W2 L4: the away dot is hollow grey (yellow means our own trouble) (CSS)', /\.mw-frame \.dot\.sx-away \{ background: none; border-color: var\(--text-hint\); \}/.test(CSS));
  check('W2 L3: PINNED\'s GO says where it goes', /^Go to TERN's pinned message$/.test(($$(w, '.mw-ctx a').find(a => a.textContent === 'GO') || { getAttribute: () => '' }).getAttribute('aria-label')));
  check('W2 M12 / C · Focus: the head is no filled box — no fill, one 2-px rule under it; its topic in the hint colour (CSS)', /\.sui-screen-nav\.mw-head \{[^}]*background: none; border: 0; border-bottom: var\(--mw-rule\) solid var\(--border-subtle\);/.test(CSS) && /\.mw-head \.mw-topic \{[^}]*color: var\(--text-hint\)/.test(CSS));
  check('W2 M13 / C · Focus: the room list keeps 18 names\' width in screen px at every size (240–368), the slide-over 320–432 (CSS)', /\.mw-list \{ width: clamp\(calc\(240 \* var\(--mw-px\)\), calc\(26vw \/ var\(--sx-scale\)\), calc\(368 \* var\(--mw-px\)\)\); \}/.test(CSS) && /\.mw-frame\.mw-over \.mw-ctx \{[^}]*width: clamp\(calc\(320 \* var\(--mw-px\)\), calc\(28vw \/ var\(--sx-scale\)\), calc\(432 \* var\(--mw-px\)\)\);/.test(CSS));
  check('W2 M11 / C · Focus: a sender line wraps whole between its pieces (name, tag, time) — no step classes (CSS)', /\.ms-head \{ display: flex; flex-wrap: wrap; align-items: baseline;/.test(CSS) && !/ms-head-stack/.test(CSS));
  const w2 = await win({ hash: room('guild'), ms: 300 });
  const lh = $$(w2, '.mw-ctx [data-nick] .ms-w').map(n => n.textContent);
  check('W2 B2: a name with a hyphen is one unbreakable piece wherever names are drawn (LORRAINE-HAMILTON in HERE)', lh.includes('LORRAINE-HAMILTON') && /\.ms-w \{ white-space: nowrap; \}/.test(CSS), lh.join(','));
  /* M10: equal heights only within one message's chips */
  const cc = read('frontend/console/chat-cards.js');
  check('W2 M10: closed chips are made one height only within one message\'s run, never across the whole log', /const k = c\.closest\('\.ms-msg, \.cc-share'\) \|\| c;/.test(cc) && !/const chips = list\.filter\(c => c\.classList\.contains\('cc-chip'\) && !c\.classList\.contains\('cc-call'\)\), tall = /.test(cc));
}
{
  /* M2: more online than are listed */
  const many = Array.from({ length: 16 }, (_, i) => ({ user_id: '@1-90' + i + ':' + HS, name: 'Crew' + i, player_id: '1-90' + i, tag: 'OH', pfp_attrs: null, is_self: false, presence: { state: 'online' } }));
  const w = await win({ hash: room('wing'), fix: { matrix_members: { members: many } }, ms: 300 });
  const more = $(w, '.mw-ctx [data-people] [data-more]');
  check('W2 M2: HERE lists twelve and says how many more ("+4 MORE", to the room\'s members)', $$(w, '.mw-ctx [data-people] [data-nick]').length === 12 && !!more && words(more) === '+4 MORE', words($(w, '.mw-ctx [data-people]')));
}
{
  /* M4, L1, L2: the switcher */
  const w = await win({ hash: room('tern'), ms: 300 });
  const f = field(w); f.focus();
  await key(w, f, 'k', { metaKey: true }, 80);
  check('W2 L2: the switcher does not offer the conversation on screen', !$$(w, '[data-switcher] .mw-qs-row').some(r => /^TERN/.test(words(r))), $$(w, '[data-switcher] .mw-qs-row').map(words).join('|'));
  const panel = $(w, '[data-switcher]').closest('.sx-float');
  check('W2 L1: the switcher is as tall as what it lists (up to 400)', panel.style.height === 'auto' && panel.style.maxHeight === '400px');
  await key(w, $(w, '[data-switcher] input'), 'Escape', {}, 80);
  check('W2 M4: Escape gives the keys back where they were (the line)', w.document.activeElement === field(w), w.document.activeElement && w.document.activeElement.tagName);
}
{
  /* M5: Alt+Shift+↓ crosses parts of the list and wraps. From the DM part, a guild room with unread is reached. */
  const w = await win({ hash: room('sable'), ms: 300 });
  await click(w, $(w, '.mw-guilds [data-rail="dm"]'), 250);
  const at = () => decodeURIComponent(w.location.hash).split('/').pop();
  const seen = [];
  for (let i = 0; i < 4; i++) { await key(w, field(w), 'ArrowDown', { altKey: true, shiftKey: true }, 250); seen.push(at()); }
  check('W2 M5: Alt+Shift+↓ walks every part of the list for unread (direct, then the guild\'s rooms) and wraps round', seen.includes(rid('tern')) && seen.some(r => [rid('guild'), rid('cluster')].includes(r)), seen.join(' '));
}
{
  /* M6 + M7: SHARE where it belongs; shared once, offered nowhere; the card lands at once. */
  const t = await win({ hash: '#comms/dm/1-61', fix: W, ms: 350 });
  check('W2 M6: the strip is not offered in a direct conversation with someone who was not in that raid (TERN)', !$(t, '.mw-talk .ms-share .cc-share'));
  const w = await win({ hash: room('crew'), fix: WS, ms: 350 });
  await click(w, $(w, '.mw-talk .ms-share [data-act="share"]'), 200);
  const echo = $(w, '.mw-talk .ms-log [data-event="$ping1"]');
  check('W2 M7: SHARE puts the raid\'s card in the log at once (the posted event, before sync brings it back)', !!echo && /RAID ON GULLROCK/.test(words(echo)), echo ? words(echo) : words($(w, '.mw-talk .ms-log')).slice(-200));
  w.location.hash = room('guild'); await settle(w, 300);
  check('W2 M6: shared once, it is offered in no other room', !$(w, '.mw-talk .ms-share .cc-share'));
  const cc = read('frontend/console/chat-cards.js');
  check('W2 M7: while it posts, the strip says SHARING (shut)', /word\('SHARING'\); s\.dataset\.state = 'sending';/.test(cc));
  check('W2 M6: the strip gives way while the "/" palette or a ping is open (CSS)', /\.ms-pinging > \.ms-share, body\[data-window="messages"\] \.ms-share:has\(~ \* \.ms-pal:not\(\[hidden\]\)\) \{ display: none; \}/.test(CSS));
}
{
  /* M14: a person's sub-line drops their id first when it would wrap */
  const src = read('frontend/console/messages-window.js');
  check('W2 M14: a person\'s sub-line keeps one line by dropping their id first (whole, never cut)', /if \(!i && PLAYER\.test\(x\.w\)\) n\.dataset\.drop = '1';/.test(src) && /if \(drop\) \{ drop\.style\.display = ''; if \(lines\(topic\) > 1\) drop\.style\.display = 'none'; \}/.test(src));
  /* H5 at 1024: the toggle is named for what needs you */
  const w = await win({ hash: room('guild'), fix: W, ms: 300, before: w0 => { w0.matchMedia = q => ({ matches: /max-width: 1151px/.test(q), media: q, addEventListener() {}, removeEventListener() {} }); } });
  const fold = $(w, '.mw-head .mw-act-fold');
  check('W2 H5 / C · Focus: on a small window PEOPLE keeps its word and count (what is live is pinned and in the slide-over; its title says how many)', !!fold && fold.querySelector('.mw-act-word').textContent === 'PEOPLE' && !fold.querySelector('.mw-fold-n') && +fold.dataset.live >= 2 && / LIVE$/.test(fold.title) && !!$(w, '.mw-talk [data-pin="2-223"]'), fold && fold.outerHTML.slice(0, 260));
}

done();
