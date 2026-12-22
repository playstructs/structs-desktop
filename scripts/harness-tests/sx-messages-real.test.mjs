// The Messages window (messages.html, Structs.Tel in #tel) on the owner's REAL account: what real data had that the sample
// data never did. A first direct message that lands; a channel's joins on one line; invitations by name; offers by their
// seller's name; the conversation held at its newest line; the Send ticket's FROM list; a person's menu with its
// moderation by rank; Alpha in grams exactly as typed; a line with nothing to draw.
// What only a browser can measure (sizes, cuts, overlaps) is sx-messages-inventory's.
// Run from the repo root: node scripts/harness-tests/sx-messages-real.test.mjs
import { bootWindow, calls, settle, check, done } from './_sx.mjs';

const HS = 'matrix.oh.test', ME = '@1-194:' + HS, rid = n => '!' + n + ':' + HS, enc = encodeURIComponent;
const open = ({ hash = '#comms', fix = {}, before = null, ms = 300 } = {}) => bootWindow({ hash, fix, ms, before: w => {
  Object.defineProperty(w, 'innerWidth', { configurable: true, value: 1920 }); Object.defineProperty(w, 'innerHeight', { configurable: true, value: 994 });
  if (before) before(w);
} });
const key = (w, field, k) => field.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
const type = (w, field, v) => { field.value = v; field.dispatchEvent(new w.Event('input', { bubbles: true })); };
const say = async (w, field, v, ms = 150) => { type(w, field, v); key(w, field, 'Enter'); await settle(w, ms); };
const line = w => w.document.querySelector('.tel-main .tel-line input[aria-label="Message"]'), logOf = w => w.document.querySelector('.tel-main .tel-log');
const last = (w, cmd) => calls(w, cmd).pop();
const words = n => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');
const click = async (w, node, ms = 80) => { node.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); await settle(w, ms); };
const go = async (w, hash, ms = 250) => { w.location.hash = hash; await settle(w, ms); };
const room = (name, tail) => '#comms/0-1/' + enc(rid(name)) + (tail || '');
const quietRoom = () => ({ room_id: rid('quiet'), name: 'Quiet Watch', joined: true, section: 'local', members: 9, my_power: 50, pinned: [] });
const M_ILEX = { event_id: '$i1', sender: '@1-322:' + HS, sender_name: 'Ilex', sender_tag: 'OH', body: 'Holding the north.', kind: 'text', self: false, ts: Date.now() - 60000, player_id: '1-322' };
const M_SABLE = { event_id: '$s1', sender: '@1-1204:matrix.tw.test', sender_name: 'Sable', sender_tag: 'TW', body: 'Passing through.', kind: 'text', self: false, ts: Date.now() - 60000, player_id: '1-1204' };
const REAL = { real_scene: true };
/* The words of one message, without its names, time and tools. */
const saidIn = (w, ev) => { const n = w.document.querySelector('.tel-main [data-event="' + ev + '"]'), p = n && n.querySelector('.said > p'), c = p && p.cloneNode(true); if (c) for (const x of c.querySelectorAll('.cn')) x.remove(); return words(c); };
/* One room answering these messages, the rest as they are. */
const timeline = (name, msgs) => { let M = null; return { before: w => { M = w.__MSG__; }, fix: { matrix_timeline: a => JSON.parse(JSON.stringify({ room: Object.values(M.R).find(r => r.room_id === a.roomId) || null, messages: a.roomId === M.R[name].room_id ? msgs : M.T[a.roomId] || [], seen: null })) } }; };

/* ── The first message of a new direct line lands as sent ───────────────────────────────────────────
   A room on a current room version has an opaque id with no server in it ("!R2-1pTFBJm2…"). Refusing that answer after the
   room was MADE left the first message failed, and RETRY failed the same way until a reload. */
{
  const OPAQUE = '!R2-1pTFBJm2ebJWqPMCucyA1QpfuGsHdyyQodaOjy5s';
  const w = await open({ hash: '#comms/dm/1-322', fix: { matrix_dm: a => ({ room_id: OPAQUE, user_id: '@' + a.playerId + ':' + HS, player_id: a.playerId }) } });
  check('first DM: opening the line makes nothing', !!line(w) && !calls(w, 'matrix_dm').length && !calls(w, 'matrix_send').length);
  await say(w, line(w), 'First words.', 300);
  check('first DM: the first message to a player with no direct line makes the room (opaque id) and sends into it, once', calls(w, 'matrix_dm').length === 1 && calls(w, 'matrix_send').length === 1 && last(w, 'matrix_send').args.roomId === OPAQUE && last(w, 'matrix_send').args.body === 'First words.', JSON.stringify(calls(w, 'matrix_send').map(c => c.args.roomId)));
  const t = words(logOf(w));
  check('first DM: …and it stands as sent: nothing failed, no RETRY, no "Transmitting"', /First words\./.test(t) && !/Not transmitted|RETRY|Transmitting/.test(t) && !w.document.querySelector('.tel-msg.failed'), t.slice(-300));
  await say(w, line(w), 'And more.', 300);
  check('first DM: the second goes into the same room, making no other', calls(w, 'matrix_dm').length === 1 && last(w, 'matrix_send').args.roomId === OPAQUE && last(w, 'matrix_send').args.body === 'And more.');
  const S = w.ConsoleServices;
  let bad = null; try { await S.commsDirect({ network: { guild_id: '0-1', user_id: ME }, player: '1-322' }); } catch (e) { bad = e.message; }
  check('first DM: commsDirect accepts an opaque room id as well as a server-suffixed one', bad === null, bad);
  w.__FIX__.matrix_dm = a => ({ room_id: 'not a room', user_id: '@x:' + HS, player_id: a.playerId });
  bad = null; try { await S.commsDirect({ network: { guild_id: '0-1', user_id: ME }, player: '1-322' }); } catch (e) { bad = e.message; }
  check('first DM: …and still refuses an answer that is no room id at all', /could not be confirmed/.test(bad || ''), bad);
}

/* ── Alpha a person typed stays exact (readings are for labels, never for what was said) ────────────── */
{
  const typed = { event_id: '$typed', sender: '@1-61:' + HS, sender_name: 'Tern', body: 'Sent you 1,234α and 211,766.5α', kind: 'text', self: false, ts: Date.now() - 60000, player_id: '1-61' };
  const ans = { event_id: '$ans', sender: ME, sender_name: 'Marrow', body: 'Thanks', kind: 'text', self: true, ts: Date.now() - 30000, player_id: '1-194', reply_to: '$typed', reply_sender: 'Tern', reply_excerpt: 'Sent you 1,234α' };
  const w = await open(Object.assign({ hash: room('tern') }, timeline('tern', [typed, ans])));
  const q = w.document.querySelector('[data-event="$ans"] .quote');
  check('grams: a typed "1,234α" reads "1,234g", exactly (not a rounded "1.23kg"); "211,766.5α" stays "211,766.5g"', saidIn(w, '$typed') === 'Sent you 1,234g and 211,766.5g', saidIn(w, '$typed'));
  check('grams: …and so does the reply\'s quote', !!q && /1,234g/.test(q.textContent) && !/kg|α/.test(q.textContent), q && q.textContent);
  await go(w, room('guild')); await go(w, room('tern'), 350);
  await say(w, line(w), 'That is 5α', 250);
  check('grams: what you send is sent as typed, and read in grams', last(w, 'matrix_send').args.body === 'That is 5α' && /That is 5g/.test(words(logOf(w))), words(logOf(w)).slice(-80));
}

/* ── An old battle says its age plainly, in the plain tone ──────────────────────────────────────────── */
{
  const day = 86400000, sim = { event_id: '$oldsim', sender: '@1-61:' + HS, sender_name: 'Tern', body: 'Battle — https://structs.app/sim/x', kind: 'text', self: false, ts: Date.now() - 71 * day - 3600000, player_id: '1-61',
    sim: { v: 1, kind: 'invite', battle: 'x', name: 'Spearpoint', units: [9, 9], link: 'https://structs.app/sim/x', block_ms: 6000 } };
  const w = await open(Object.assign({ hash: room('tern') }, timeline('tern', [sim])));
  const c = w.document.querySelector('[data-event="$oldsim"] [data-kind="sim"] .tel-chip'), read = c && c.querySelector('.read');
  check('old battle: the sides and the age are two pieces, the age in words: "9 V 9 · 71 DAYS AGO"', words(read) === '9 V 9 · 71 DAYS AGO' && words(c.querySelector('.tel-name')) === 'SPEARPOINT', words(c));
  check('old battle: …plain: nothing teal or red in it, no open lobby, and the link is not printed beside its card', !!c && !/\b(you|rival|trouble)\b/.test(c.className + ' ' + [...c.querySelectorAll('*')].map(x => x.getAttribute('class') || '').join(' ')) && !/LOBBY OPEN/.test(words(c)) && !/structs\.app/.test(words(w.document.querySelector('[data-event="$oldsim"]'))), c && c.className);
}

/* ── A quiet channel's joins across days are ONE line ──────────────────────────────────────────────── */
{
  const w = await open({ hash: room('quiet'), fix: REAL, ms: 400 }), log = logOf(w), runs = () => [...log.querySelectorAll('[data-play="join"]')];
  check('joins: four a day or more apart, with no talk between them, are one line saying how many, with the days it spans', runs().length === 1 && /^\/\/ 4 players joined\.( \+)?$/.test(words(runs()[0].querySelector('.said'))) && /^[A-Z]{3} \d{1,2}( \d{4})? TO [A-Z]{3} \d{1,2}( \d{4})?$/.test(words(runs()[0].querySelector('.tel-meta'))), runs().map(words).join(' | '));
  const kids = [...log.children], at = kids.indexOf(runs()[0]), days = kids.filter(k => k.classList.contains('tel-day'));
  check('joins: one day line before the run, none inside it (each message day still has its own)', kids[at - 1] && kids[at - 1].classList.contains('tel-day') && days.length === 3, days.map(words).join(' | '));
  await click(w, runs()[0], 80);
  const each = [...logOf(w).querySelectorAll('.tel-play.each')].map(words);
  check('joins: pressed, it opens in place and names each', each.length === 4 && ['Trendy', 'Jaflin', 'Thav', 'T2610152226'].every((n, i) => each[i].includes(n)) && runs()[0].getAttribute('aria-expanded') === 'true', each.join(' | '));
  await click(w, runs()[0], 80);
  check('joins: …and folds again', runs().length === 1 && runs()[0].getAttribute('aria-expanded') === 'false');
  const J = (id, pid, name) => ({ event_id: '$' + id, sender: '@' + pid + ':' + HS, sender_name: name, body: 'joined', kind: 'event', self: false, ts: Date.now() - 60000, player_id: pid });
  const v = await open(Object.assign({ hash: room('wing') }, timeline('wing', [J('j1', '1-303', 'Trendy'), J('j2', '1-4600', 'Thav')])));
  check('joins: up to three are named on the line itself', /^\/\/ Trendy and Thav joined\./.test(words(logOf(v).querySelector('[data-play="join"] .said'))), words(logOf(v)));
}

/* ── An invitation never shows a raw room id ───────────────────────────────────────────────────────── */
{
  const w = await open({ hash: room('guild'), fix: REAL, ms: 350 }), d = w.document;
  const raw = w.__REAL__.RAW, side = d.querySelector('.tel-side'), row = [...side.querySelectorAll('[data-room]')].find(r => r.dataset.room === raw), dm = side.querySelector('[data-room="' + rid('dminv') + '"]');
  check('invitation: one with no name reads UNNAMED CHANNEL, never its id (in the list, its title and its screen-reader name)', !!row && /UNNAMED CHANNEL/.test(words(row)) && !/!0l/i.test(row.textContent + row.title + row.getAttribute('aria-label')) && !/!0l-71/i.test(side.textContent), row && words(row) + ' / ' + row.title);
  check('invitation: to a direct line, it is named for who asked', !!dm && words(dm.querySelector('.tel-name')) === 'REACTIN' && /invited/.test(words(dm)), dm && words(dm));
  const C = w.Comms;
  check('invitation: a room named by its own id has no name; who asked names it ("CHANNEL FROM TERN")', C.roomName({ room_id: '!abc', name: '!abc', invited: true, joined: false, invited_by: 'Tern', section: 'invite' }) === '#CHANNEL FROM TERN' && C.roomName({ room_id: '!abc', name: 'Untitled room', invited: true, joined: false, section: 'invite' }) === '#UNNAMED CHANNEL');
  await click(w, row, 350);
  const main = d.querySelector('.tel-main');
  check('invitation: opened, neither the tab nor the page prints the id, and nothing is joined by opening it', /UNNAMED CHANNEL/.test(words(main)) && !/!0l/i.test(main.textContent + d.title) && !calls(w, 'matrix_join').length, words(main).slice(0, 160));
}

/* ── A readout names a player by name, the id only when none is known ──────────────────────────────── */
{
  const w = await open({ hash: room('quiet'), fix: REAL, ms: 450 });
  const chip = w.document.querySelector('[data-event="$q2"] [data-kind="offer"]');
  check('offer: it is "ZARNOFF\'S OFFER" (their card\'s name), not "1-170\'S OFFER"', !!chip && words(chip.querySelector('.tel-name')) === 'ZARNOFF\'S OFFER' && !/1-170/.test(words(chip)), words(chip));
}

/* ── The conversation stays at its newest line while its rows grow, until the reader scrolls up ────── */
const lay = (w, log, H, tall) => { let top = 0; Object.defineProperty(log, 'scrollHeight', { configurable: true, get: H }); Object.defineProperty(log, 'clientHeight', { configurable: true, get: () => tall }); Object.defineProperty(log, 'scrollTop', { configurable: true, get: () => top, set: v => { top = Math.max(0, Math.min(v, H() - tall)); } }); return { get top() { return top; }, set top(v) { top = v; } }; };
{
  const obs = [];
  const w = await open({ hash: room('guild'), before: w => { w.ResizeObserver = class { constructor(f) { this.f = f; obs.push(this); this.els = new Set(); } observe(e) { this.els.add(e); } unobserve(e) { this.els.delete(e); } disconnect() { this.els.clear(); } }; } });
  const log = logOf(w); let H = 2000; const s = lay(w, log, () => H, 500);
  log.scrollTop = H; log.dispatchEvent(new w.Event('scroll'));
  const ro = obs.find(o => o.els.has(log));
  check('newest: the log and every row in it are watched for size', !!ro && [...log.children].every(c => ro.els.has(c)), ro ? ro.els.size + ' of ' + (log.children.length + 1) : 'no observer');
  H = 2600; ro.f([]);
  check('newest: a row that grows after the first scroll (a card, art loaded) keeps the newest message in view', s.top === 2100, String(s.top));
  /* (The reader's own hand: a wheel turn, then the scroll it makes. A scroll with no hand on the log is the app's.) */
  log.dispatchEvent(new w.Event('wheel')); s.top = 300; log.dispatchEvent(new w.Event('scroll'));
  H = 3000; ro.f([]);
  check('newest: …until the reader scrolls up: then growth leaves them where they are', s.top === 300, String(s.top));
  s.top = 2500; log.dispatchEvent(new w.Event('scroll'));
  H = 3300; ro.f([]);
  check('newest: back at the foot, it holds again', s.top === 2800, String(s.top));
}
/* A channel once opened at its top: the log's own scroll event, fired for the app's jump to the foot while a card was
   still growing, let go of the foot; the next redraw emptied the log, which puts a scroller at its top. */
{
  const w = await open({ hash: room('guild'), before: w => { w.ResizeObserver = undefined; } });
  const log = logOf(w); let extra = 0; const H = () => log.children.length * 40 + extra, s = lay(w, log, H, 120);
  const empty = log.replaceChildren.bind(log); log.replaceChildren = (...k) => { s.top = 0; return empty(...k); };
  const said = (id, body) => w.__EMIT__('matrix::timeline', { guild_id: '0-1', room_id: rid('guild'), messages: [{ event_id: id, sender: '@1-61:' + HS, sender_name: 'Tern', player_id: '1-61', body, kind: 'text', self: false, ts: Date.now() }] });
  log.scrollTop = H(); log.dispatchEvent(new w.Event('scroll'));
  check('newest: the channel opens on its newest line', s.top === H() - 120 && s.top > 0, s.top + ' of ' + H());
  extra = 200; log.dispatchEvent(new w.Event('scroll'));
  said('$late2', 'Still here.'); await settle(w, 30);
  check('newest: a redraw after the app\'s own scroll still lands on the newest line (never back at the top)', s.top === H() - 120 && s.top > 0, s.top + ' of ' + H());
  /* The reader scrolls up to read: a redraw keeps them where they were (not at the top, not at the foot). */
  log.dispatchEvent(new w.Event('wheel')); s.top = 80; log.dispatchEvent(new w.Event('scroll'));
  w.__EMIT__('matrix::typing', { guild_id: '0-1', room_id: rid('guild'), names: ['Tern'] });
  said('$late3', 'And again.'); await settle(w, 30);
  check('newest: reading above, a redraw keeps the reader\'s place', s.top > 0 && s.top < H() - 120, s.top + ' of ' + H());
  await say(w, line(w), 'Mine.', 250);
  check('newest: sending goes to the newest line, wherever you were reading', s.top === H() - 120, s.top + ' of ' + H());
}
{
  /* A window the system hides or pauses delivers no resize notice: the hold runs on timers too. */
  const w = await open({ hash: room('guild'), before: w => { w.ResizeObserver = undefined; } });
  const log = logOf(w); let H = 2000; const s = lay(w, log, () => H, 500);
  log.scrollTop = H; log.dispatchEvent(new w.Event('scroll'));
  w.__EMIT__('matrix::timeline', { guild_id: '0-1', room_id: rid('guild'), messages: [{ event_id: '$late', sender: '@1-61:' + HS, sender_name: 'Tern', player_id: '1-61', body: 'Late line.', kind: 'text', self: false, ts: Date.now() }] });
  await settle(w, 20); H = 2600; await settle(w, 400);
  check('newest: with no resize notices at all, it still settles at its foot (timed holds after a draw)', s.top === 2100, String(s.top));
}

/* ── The Send ticket's FROM: what can send, readings, empties folded ───────────────────────────────── */
{
  const w = await open({ hash: room('sable'), fix: REAL, ms: 300 }), d = w.document;
  w.ConsoleSendTicket('1-1204', 'Sable'); await settle(w, 350);
  const tk = d.querySelector('.sx-ticket'), from = tk && tk.querySelector('.ms-send-from'), keys = () => [...from.querySelectorAll('[data-from]')].map(r => r.dataset.from);
  check('FROM: you and the treasuries holding something (3 of 14), the rest behind one "11 EMPTY" line', keys().join() === 'you,0-1,0-31,0-32' && /^11 EMPTY$/.test((from.querySelector('[data-empty]') || {}).textContent || ''), keys().join() + ' / ' + from.textContent);
  const big = from.querySelector('[data-from="0-31"]');
  check('FROM: balances are readings ("211.76kg"), the exact figure on the row\'s title', /211\.76kg$/.test(big.textContent) && !/211,766/.test(from.textContent) && /211,766\.039988g/.test(big.querySelector('label').title), big.textContent + ' / ' + big.querySelector('label').title);
  await click(w, from.querySelector('[data-empty]'), 100);
  check('FROM: …the EMPTY line opens the rest', keys().length === 15 && !from.querySelector('[data-empty]'), String(keys().length));
  check('FROM: the ticket stands outside the device, over it', !!tk.closest('#sx-root') && !tk.closest('#tel') && !calls(w, 'mcp_ticket_sign').length);
}

/* ── A player's name opens a menu: the usual, then the channel's and the guild's moderation, by rank ── */
{
  const menu = w => w.document.querySelector('#tel [role="menu"]'), menuOf = async (w, a) => { a.focus(); await click(w, a, 250); return menu(w); };
  const acts = m => (m ? [...m.querySelectorAll('[role="menuitem"]')].map(r => r.dataset.act).join(', ') : ''), item = (m, a) => m.querySelector('[data-act="' + a + '"]');
  const author = (w, ev) => w.document.querySelector('.tel-main [data-event="' + ev + '"] .who a.tel-name');
  const ALL = 'message, profile, planet, fleet, send alpha', ticket = w => w.document.querySelector('.sx-ticket'), press = (tk, t) => [...tk.querySelectorAll('a.sui-screen-btn')].find(a => a.textContent.trim() === t);
  /* Officer and moderator at once (the sample's default). */
  let w = await open({ hash: room('quiet'), fix: REAL, ms: 400 }), d = w.document;
  let m = await menuOf(w, author(w, '$q1'));
  check('menu: Tern (under you in your guild and in the channel): the usual, KICK and BAN from the channel, REMOVE from the guild', acts(m) === ALL + ', kick from channel, ban from channel, remove from guild', acts(m));
  check('menu: headed by who they are to you; three groups, split; by keyboard: a menu of items, the first with the keys', /^TERN ?Guild-mate/.test(words(m.querySelector('.head'))) && m.querySelectorAll('.sep').length === 3 && d.activeElement === m.querySelector('[role="menuitem"]') && author(w, '$q1').getAttribute('aria-expanded') === 'true', words(m));
  check('menu: moderation is in the trouble tone, never teal; the usual is plain', ['kick from channel', 'ban from channel', 'remove from guild'].every(a => item(m, a).querySelector('.tel-name').classList.contains('trouble')) && !m.querySelector('.item .you') && !item(m, 'message').querySelector('.trouble'));
  check('menu: every act is said in full to a screen reader ("Kick TERN from #QUIET WATCH")', /^Kick TERN from #QUIET WATCH$/.test(item(m, 'kick from channel').getAttribute('aria-label')) && /^Remove TERN from your guild$/.test(item(m, 'remove from guild').getAttribute('aria-label')));
  key(w, d.activeElement, 'ArrowDown');
  check('menu: the arrow keys walk it, round the end', d.activeElement.dataset.act === 'profile' && (key(w, d.activeElement, 'ArrowUp'), key(w, d.activeElement, 'ArrowUp'), d.activeElement.dataset.act === 'remove from guild'), d.activeElement && d.activeElement.dataset.act);
  key(w, d.activeElement, 'Escape'); await settle(w, 30);
  check('menu: Escape closes it and gives the keys back to the name', !menu(w) && d.activeElement === author(w, '$q1') && !author(w, '$q1').hasAttribute('aria-expanded'));
  m = await menuOf(w, author(w, '$q1'));
  d.body.dispatchEvent(new w.MouseEvent('pointerdown', { bubbles: true })); await settle(w, 30);
  check('menu: a press outside closes it', !!m && !menu(w));
  m = await menuOf(w, author(w, '$q1')); await click(w, author(w, '$q1'), 80);
  check('menu: pressing the name again closes it', !!m && !menu(w));
  m = await menuOf(w, author(w, '$q1'));
  await click(w, item(m, 'planet'), 100);
  check('menu: PLANET opens their planet on the map', w.__CALLS__.slice(-4).some(c => /map|raid_view|open/.test(c.command) && JSON.stringify(c.args).includes('2-61')), JSON.stringify(w.__CALLS__.slice(-3)));
  m = await menuOf(w, author(w, '$q1'));
  await click(w, item(m, 'message'), 300);
  check('menu: MESSAGE opens (or makes, on the first message) the direct line in this window', w.location.hash === '#comms/dm/1-61' && !menu(w) && !calls(w, 'matrix_dm').length, w.location.hash);
  await go(w, room('quiet'), 400);
  m = await menuOf(w, author(w, '$q1'));
  await click(w, item(m, 'kick from channel'), 200);
  let tk = ticket(w);
  check('menu: KICK is a confirm step (a ticket naming who and where, with a reason)', !!tk && /KICK TERN/.test(tk.textContent) && /QUIET WATCH/.test(tk.textContent) && !!tk.querySelector('input') && !calls(w, 'matrix_membership').length, tk && tk.textContent);
  type(w, tk.querySelector('input'), 'spam');
  await click(w, press(tk, 'KICK'), 250);
  const mm = last(w, 'matrix_membership');
  check('menu: …and kicks through the channel\'s own act, with the reason', !!mm && mm.args.action === 'kick' && mm.args.userId === '@1-61:' + HS && mm.args.reason === 'spam' && mm.args.expectedActor === ME, JSON.stringify(mm && mm.args));
  /* Ilex: your equal in the channel (50), over you in the guild (rank 1). */
  const only = msg => Object.assign({}, REAL, { matrix_timeline: a => ({ room: quietRoom(), messages: a.roomId === rid('quiet') ? [msg] : [], seen: null }) });
  w = await open({ hash: room('quiet'), fix: only(M_ILEX), ms: 400 });
  m = await menuOf(w, author(w, '$i1'));
  check('menu: Ilex (beside you in the channel, over you in the guild): the usual only (their card names no fleet: that row is left out)', acts(m) === 'message, profile, planet, send alpha', acts(m));
  /* Sable: another guild → INVITE (an officer). */
  w = await open({ hash: room('quiet'), fix: only(M_SABLE), ms: 400 });
  m = await menuOf(w, author(w, '$s1'));
  check('menu: Sable (another guild, under you in the channel; no planet or fleet known): KICK, BAN, and INVITE in the plain tone', acts(m) === 'message, profile, send alpha, kick from channel, ban from channel, invite to guild' && item(m, 'invite to guild').querySelector('.tel-name').className === 'tel-name', acts(m));
  await click(w, item(m, 'invite to guild'), 250);
  check('menu: INVITE opens the guild\'s invite ticket here, nothing signed', /INVITE SABLE/.test((ticket(w) || {}).textContent || '') && !calls(w, 'terminal_guild_admin').length, (ticket(w) || {}).textContent);
  /* A plain member: no moderation at all. */
  w = await open({ hash: room('quiet'), fix: Object.assign({}, REAL, { real_role: 'member' }), ms: 400 });
  m = await menuOf(w, author(w, '$q1'));
  check('menu: a plain member sees the usual only', acts(m) === ALL, acts(m));
  /* A moderator of the channel who holds no guild office. */
  w = await open({ hash: room('quiet'), fix: Object.assign({}, REAL, { real_role: 'mod' }), ms: 400 });
  m = await menuOf(w, author(w, '$q1'));
  check('menu: a channel\'s moderator: KICK and BAN from the channel, no guild acts', acts(m) === ALL + ', kick from channel, ban from channel', acts(m));
  /* A guild officer who holds no power in the channel. */
  w = await open({ hash: room('quiet'), fix: Object.assign({}, REAL, { real_role: 'officer' }), ms: 400 });
  m = await menuOf(w, author(w, '$q1'));
  check('menu: a guild officer: REMOVE from the guild, no channel acts', acts(m) === ALL + ', remove from guild', acts(m));
  await click(w, item(m, 'remove from guild'), 250);
  tk = ticket(w);
  check('menu: REMOVE is a confirm step (REMOVE … FROM THE GUILD, the guild\'s own act previewed)', !!tk && /REMOVE TERN FROM THE GUILD/.test(tk.textContent) && last(w, 'terminal_guild_admin_preview').args.action === 'kick' && !calls(w, 'terminal_guild_admin').length, tk && tk.textContent);
  await click(w, press(tk, 'REMOVE'), 300);
  check('menu: …signed in place as the Console\'s guild room signs it', last(w, 'terminal_guild_admin') && last(w, 'terminal_guild_admin').args.action === 'kick' && last(w, 'terminal_guild_admin').args.args.player === '1-61');
  /* Yourself. */
  w = await open({ hash: room('guild'), fix: REAL, ms: 400 });
  m = await menuOf(w, author(w, '$g3'));
  check('menu: your own name: PROFILE, PLANET, FLEET only', acts(m) === 'profile, planet, fleet', acts(m));
  /* The face beside a name and a name in the people list open it too. */
  w = await open({ hash: room('quiet'), fix: REAL, ms: 400 });
  m = await menuOf(w, w.document.querySelector('.tel-main [data-event="$q1"] > .tel-face'));
  check('menu: the face beside the name opens the same menu', !!m && /^TERN/.test(words(m.querySelector('.head'))) && acts(m).startsWith(ALL), acts(m));
  key(w, w.document.activeElement, 'Escape');
  m = await menuOf(w, w.document.querySelector('.tel-panel [data-member="1-61"]'));
  check('menu: a name in the people list opens it too, with the same moderation', !!m && acts(m) === ALL + ', kick from channel, ban from channel, remove from guild', acts(m));
}

/* ── A line with nothing to draw, and moderation from "/" ─────────────────────────────────────────────
   A message that was only a structs.app link with no battle card had its link cut away as the card's, leaving an author
   over nothing; a whitespace body did the same. The "/" list offers moderation only with the power, each a ticket. */
{
  const LINK = { event_id: '$l1', sender: ME, sender_name: 'Marrow', body: 'https://structs.app/player/1-194', kind: 'text', self: true, ts: Date.now() - 30000, player_id: '1-194' };
  const BLANK = { event_id: '$l2', sender: ME, sender_name: 'Marrow', body: '   ', kind: 'text', self: true, ts: Date.now() - 20000, player_id: '1-194' };
  let w = await open({ hash: room('quiet'), fix: Object.assign({}, REAL, { matrix_timeline: () => ({ room: quietRoom(), messages: [M_ILEX, LINK, BLANK], seen: null }) }), ms: 400 });
  check('nothing to draw: a message that is only a structs.app link (no battle card) shows its link', saidIn(w, '$l1') === 'https://structs.app/player/1-194', saidIn(w, '$l1'));
  check('nothing to draw: a blank message says so, never a bare author', saidIn(w, '$l2') === 'No words', saidIn(w, '$l2'));
  const listOf = async role => {
    w = await open({ hash: room('quiet'), fix: Object.assign({}, REAL, role ? { real_role: role } : {}), ms: 400 });
    type(w, line(w), '/'); await settle(w, 300);
    return [...w.document.querySelectorAll('.tel-main .ms-pal .ms-cmd')].map(a => a.dataset.cmd);
  };
  const MOD = c => c.filter(x => ['/kick', '/ban', '/invite', '/gkick'].includes(x)).join(' '), both = MOD(await listOf(null)), member = await listOf('member'), mod = MOD(await listOf('mod')), officer = MOD(await listOf('officer'));
  check('"/": moderation for a channel\'s moderator who is a guild officer: channel kick and ban, guild invite and kick', both === '/kick /ban /invite /gkick', both);
  check('"/": …a plain member: none of it, the rest there', MOD(member) === '' && member.includes('/me') && member.includes('/send'), member.join(' '));
  check('"/": …a channel\'s moderator only: channel kick and ban', mod === '/kick /ban', mod);
  check('"/": …a guild officer only: guild invite and kick', officer === '/invite /gkick', officer);
  const ticket = () => w.document.querySelector('.sx-ticket');
  await say(w, line(w), '/kick tern', 300);
  const note = w.document.querySelector('.tel-main .tel-note');
  check('"/": a command not offered here is refused in one line only you see (nothing opened, nothing sent)', !ticket() && /\/KICK does not work here\./i.test(words(note)) && /Only you see this/.test(words(note)) && !calls(w, 'matrix_send').length, words(note));
  await say(w, line(w), '/invite sable', 350);
  check('/invite: the guild\'s invite ticket for them (previewed, nothing signed)', !!ticket() && /INVITE SABLE/.test(ticket().textContent) && !calls(w, 'terminal_guild_admin').length, words(ticket()));
  await click(w, [...ticket().querySelectorAll('a')].find(a => a.textContent.trim() === 'CANCEL'), 80);
  await say(w, line(w), '/gkick tern', 350);
  check('/gkick: the guild\'s REMOVE ticket for them', !!ticket() && /REMOVE TERN FROM THE GUILD/.test(ticket().textContent) && !calls(w, 'terminal_guild_admin').length, words(ticket()));
  w = await open({ hash: room('quiet'), fix: REAL, ms: 400 });
  await say(w, line(w), '/ban tern being loud', 350);
  check('/ban: the channel\'s BAN ticket, the reason typed already in it', !!ticket() && /BAN TERN/.test(ticket().textContent) && ticket().querySelector('input[aria-label="Reason"]').value === 'being loud' && !calls(w, 'matrix_membership').length, words(ticket()));
}

/* ── The owner's account on 2026-12-22: names that read alike, a guild-mate who raids you, what a bot set up ───── */
{
  let M = null;
  const R0 = (id, name, section, more) => Object.assign({ room_id: rid(id), name, section, joined: true, invited: false, members: 3, my_power: 0, pinned: [], unread: 0, created_ts: Date.now() - 864e5 }, more || {});
  const extra = [R0('p1', 'Planet 2-701', 'local', { canonical_alias: '#planet-2-701:' + HS }), R0('p2', 'Planet 2-702', 'local', { canonical_alias: '#planet-2-702:' + HS }), R0('f1', 'Fleet 9-3076', 'local', { canonical_alias: '#fleet-9-3076:' + HS }),
    R0('tern2', 'Tern', 'direct', { player_id: '1-6100' })];
  const cards = { '2-701': { id: '2-701', kind: 'planet', title: 'Reactin\'s Planet', planet_name: 'Reactin\'s Planet', owner: { id: '1-702', name: 'Reactin' }, rows: [] }, '2-702': { id: '2-702', kind: 'planet', title: 'Reactin\'s Planet', planet_name: 'Reactin\'s Planet', owner: { id: '1-702', name: 'Reactin' }, rows: [] },
    '1-702': { id: '1-702', kind: 'player', title: 'Reactin', subtitle: '[OH] PID #1-702', planet_id: '2-702', rows: [] }, '1-88': { id: '1-88', kind: 'player', title: 'Kestrel', subtitle: '[OH] PID #1-88', guild_id: '0-1', planet_id: '2-8812', rows: [] } };
  const BOT = { sender: '@bot:' + HS, sender_name: 'OrbitalHydro Bot', player_id: '1-9' }, ev = (n, who, body) => Object.assign({ event_id: '$z' + n, kind: 'event', body, self: false, ts: Date.now() - 600000 + n * 1000 }, who);
  const plumbing = [ev(1, BOT, 'joined'), ev(2, BOT, 'named the room \u201cPlanet 2-702\u201d'), ev(3, BOT, 'changed the topic'), ev(4, BOT, 'invited Reactin'), ev(5, { sender: ME, sender_name: 'Marrow', self: true, player_id: '1-194' }, 'joined'), ev(6, { sender: '@1-702:' + HS, sender_name: 'Reactin', player_id: '1-702' }, 'joined')];
  const w = await open({ hash: room('p2'), ms: 600, before: q => {
    M = q.__MSG__; const was = q.__FIX__.matrix_refs;
    q.__FIX__.matrix_rooms = () => JSON.parse(JSON.stringify({ rooms: Object.values(M.R).concat(extra) }));
    q.__FIX__.matrix_refs = a => ({ refs: a.ids.filter(id => cards[id]).map(id => JSON.parse(JSON.stringify(cards[id]))).concat(was({ ids: a.ids.filter(id => !cards[id]) }).refs) });
    q.__FIX__.matrix_timeline = a => JSON.parse(JSON.stringify({ room: extra.find(r => r.room_id === a.roomId) || null, messages: a.roomId === rid('p2') ? plumbing : [], seen: null }));
  } });
  const d = w.document, at = id => d.querySelector('.tel-side [data-room="' + rid(id) + '"]'), end = id => words(at(id) && at(id).querySelector('.apart'));
  check('two planets of one owner: the one they moved on from says "old" at its row\'s end, the one they live on nothing', end('p1') === 'old' && !end('p2') && words(at('p1').querySelector('.tel-name')) === words(at('p2').querySelector('.tel-name')), words(at('p1')) + ' / ' + words(at('p2')));
  check('two players of one name: each direct row ends in its id; a row that is alone in its name says nothing', end('tern2') === '1-6100' && end('kestrel') === '' && end('sable') === '', words(at('tern2')) + ' / ' + words(at('sable')));
  check('a fleet whose owner is not known keeps its id: never a bare FLEET', words(at('f1').querySelector('.tel-name')) === 'FLEET 9-3076', words(at('f1')));
  const said = d.querySelector('.tel-log [data-fold="6"] .said');
  check('what a bot set up is one sentence: each person once, a channel (never a room), no id of the place it is about', words(said) === '// OrbitalHydro Bot joined, named the channel, changed the topic and invited Reactin; you and Reactin joined. +', words(said));
  check('…and you are teal in it, the others amber', [...said.querySelectorAll('.you')].map(words).join() === 'you' && [...said.querySelectorAll('.kw')].map(words).join() === 'OrbitalHydro Bot,Reactin', said.innerHTML);
  check('the rail: only the section you are in is lit', [...d.querySelectorAll('.tel-cap.on')].map(n => n.dataset.scope).join() === 'guild');
  await go(w, room('kestrel'), 400);
  check('a guild-mate who raids you: a rival, and in your guild (never "Rival \u00b7 OH", as if OH were theirs)', /^Rival \u00b7 your guild/.test(words(d.querySelector('.tel-main > .tel-tab .topic'))), words(d.querySelector('.tel-main > .tel-tab .topic')));
  await go(w, '#comms/inbox/rooms', 400);
  check('finding a channel: your own guild\'s server is the first', words(d.querySelector('.tel-tabs .tel-verb')) === 'YOUR GUILD', words(d.querySelector('.tel-tabs')));
}

/* ── A station's card says what it carries (it read "0W OF 7.36KW": one connection's share) ─────────────────── */
{
  const post = { event_id: '$st', sender: '@1-61:' + HS, sender_name: 'Tern', body: 'Load on 4-1', kind: 'text', self: false, ts: Date.now() - 60000, player_id: '1-61', refs: ['4-1'] };
  const station = more => Object.assign({ id: '4-1', kind: 'substation', icon: 'icon-beacon', title: 'Orbital Hydro Entry', subtitle: 'Power distribution', connections: 5089, capacity_mw: 37453374000, capacity_text: '37.45 MW',
    rows: [{ label: 'Capacity', value: '37.45 MW' }].concat(more.load_text ? [{ label: 'Load', value: more.load_text }] : [], [{ label: 'Each gets', value: '7.36 kW' }, { label: 'Connections', value: '5,089' }]) }, more);
  const show = async more => {
    const t = timeline('tern', [post]);
    const w = await open({ hash: room('tern'), ms: 500, fix: t.fix, before: q => { t.before(q); const was = q.__FIX__.matrix_refs; q.__FIX__.matrix_refs = a => ({ refs: (a.ids.includes('4-1') ? [station(more)] : []).concat(was({ ids: a.ids.filter(id => id !== '4-1') }).refs) }); } });
    const u = w.document.querySelector('.tel-unit[data-ref="4-1"]'), closed = words(u);
    if (u) await click(w, u.querySelector('[aria-expanded]') || u.querySelector('.tel-chip'), 150);
    return { closed, open: words(w.document.querySelector('.tel-unit[data-ref="4-1"]')) };
  };
  const a = await show({ load_mw: 23200000000, load_text: '23.2 MW' });
  check('a station: by its own name, what goes through it of what it can give', /ORBITAL HYDRO ENTRY/.test(a.closed) && /23\.2 ?MW OF 37\.45 ?MW/.test(a.closed), a.closed);
  check('\u2026opened: what each connection gets, and how many there are', /7\.36 ?kW ?each gets/i.test(a.open) && /5,089 ?connections/i.test(a.open), a.open);
  const b = await show({ load_mw: null, load_text: null });
  check('\u2026its load not read yet: its capacity alone, never a zero', /37\.45 ?MW/.test(b.closed) && !/\b0 ?W\b|OF 37|null/i.test(b.closed + b.open), b.closed + ' / ' + b.open);
}

done();
