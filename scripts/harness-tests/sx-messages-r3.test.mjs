// The Messages window as the room where the game happens (messages.html, drawn by Structs.Tel in #tel): the side
// screen's NOW, PINNED and who is on the line; BETWEEN YOU in a direct line; the tab's topic; unread counts in the list
// and on the rail; reactions and who is transmitting; "Tune to…" (⌘K) and the channel keys (Alt+arrows, Escape); where a
// channel opens; images without their raw file name; the TELL strip and /report; objects asked for again.
// What only a browser can measure (sizes, cuts, overlaps) is sx-messages-inventory's.
// Run from the repo root: node scripts/harness-tests/sx-messages-r3.test.mjs
import { bootWindow, check, done, settle } from './_sx.mjs';

const HS = 'matrix.oh.test', rid = n => '!' + n + ':' + HS, enc = encodeURIComponent;
/* The side screen stands open from 1400 px across; `size` is what the window is asked to be. */
const win = ({ hash = '#comms', fix = {}, ms = 300, before = null, size = [1920, 994] } = {}) => bootWindow({ hash, fix, ms, before: w => {
  Object.defineProperty(w, 'innerWidth', { configurable: true, value: size[0] }); Object.defineProperty(w, 'innerHeight', { configurable: true, value: size[1] });
  if (before) before(w);
} });
const $ = (w, s) => w.document.querySelector(s), $$ = (w, s) => [...w.document.querySelectorAll(s)];
const words = n => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');
const calls = (w, c) => w.__CALLS__.filter(x => x.command === c), last = (w, c) => calls(w, c).pop();
const click = async (w, node, ms = 80) => { node.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); await settle(w, ms); };
const key = async (w, node, k, mods = {}, ms = 120) => { node.dispatchEvent(new w.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, mods))); await settle(w, ms); };
const room = (name, tail) => '#comms/0-1/' + enc(rid(name)) + (tail || '');
const field = w => $(w, '.tel-main .tel-line [aria-label="Message"]');
const input = (w, f, v) => { f.value = v; f.dispatchEvent(new w.Event('input', { bubbles: true })); };
const type = async (w, text, ms = 250) => { const f = field(w); input(w, f, text); await key(w, f, 'Enter', {}, ms); };
const at = w => decodeURIComponent(w.location.hash).split('/').pop();
const nowRows = w => $$(w, '.tel-panel .now .tel-now'), kinds = w => nowRows(w).map(r => r.dataset.now).join(' ');
const sections = w => $$(w, '.tel-panel .tel-group .tel-sec').map(words);
const more = w => $(w, '.tel-panel .now [data-act="more-now"]');
const W = { w_scene: true };
/* (The busy scene without the raid on you: an old result's TELL waits while a raid is on you.) */
const WS = { w_scene: true, mcp_raids: { raids: [] } };
const QUIET = { mcp_raids: { raids: [] }, mcp_power_ask_state: { mine: null, answerable: [] } };
const MEMBER = (id, name, state) => ({ user_id: '@' + id + ':' + HS, name, player_id: id, tag: 'OH', pfp_attrs: null, is_self: false, presence: { state } });

/* ── NOW: what the channel is about, a row each, the most pressing first ───────────────────────────────────── */
{
  const w = await win({ hash: room('guild'), fix: W, ms: 400 });
  check('NOW: three rows on show, the most urgent first: the open rally, the raid on a guild-mate, the ask for power; "+2 MORE" for the rest', kinds(w) === 'rally raid power' && words(more(w)) === '+2 MORE' && words($(w, '.tel-panel .now .tel-group')) === 'Now5', kinds(w) + ' / ' + words(more(w)));
  await click(w, more(w), 200);
  check('…pressed, every row shows in place (then your own raid, the contest) and the line says FEWER', kinds(w) === 'rally raid power raid contest' && words(more(w)) === 'FEWER', kinds(w));
  check('…the raid on you is the bulletin\'s alone, over the conversation; the raid the rally answers is the rally\'s row', !$(w, '.tel-panel [data-raid="2-223"]') && !!$(w, '.tel-main [data-pin="2-223"] [data-raid="2-223"]'));
  const [rally, raid, power, mine, contest] = nowRows(w), v = r => r.querySelectorAll('.tel-verb');
  check('NOW\'s rally says the planet it defends, how many answered and that the counter-raid is open', words(rally.querySelector('.tel-name')) === 'RALLY · DOCKSIDE' && words(rally.querySelector('.line')) === '9 answered, Saltmarsh is open', words(rally));
  check('NOW\'s raid on a guild-mate says where and by whom; your own raid is called yours', words(raid.querySelector('.tel-name')) === 'RAID ON NEGA HALVOR' && /by Trendy/.test(words(raid)) && words(mine.querySelector('.tel-name')) === 'YOUR RAID · ASHFALL', words(raid) + ' | ' + words(mine));
  check('…one anatomy for every row: art, name, reading, ONE verb with a spoken name, no menu', nowRows(w).every(r => !!r.querySelector('.tel-art') && !!words(r.querySelector('.tel-name')) && !!words(r.querySelector('.line')) && v(r).length === 1 && !r.querySelector('.tel-menu')) && [rally, raid, power, mine, contest].every(r => (v(r)[0].getAttribute('aria-label') || '').length > 8), nowRows(w).map(words).join(' | '));
  check('…the side screen reads NOW, PINNED, ON THE LINE, OFF THE LINE', sections(w).join() === 'Now,Pinned,On the line,Off the line', sections(w).join());
  /* One way to answer a rally: its row goes to the sheet in the conversation. */
  let went = null; w.HTMLElement.prototype.scrollIntoView = function () { went = this; };
  await click(w, v(rally)[0]);
  check('NOW\'s rally: SEE goes to the sheet in the conversation, never a ticket', words(v(rally)[0]) === 'SEE' && !!went && went.dataset.event === '$wr1' && !!went.querySelector('[data-rally="$wr1"]') && !$(w, '.sx-ticket'), went && went.dataset.event);
  const n0 = w.__CALLS__.length; await click(w, v(raid)[0]);
  check('NOW\'s raid: VIEW opens that planet on the map', w.__CALLS__.slice(n0).some(c => /map|raid_view|open/.test(c.command) && JSON.stringify(c.args).includes('2-61')), w.__CALLS__.slice(n0).map(c => c.command + JSON.stringify(c.args)).join(' '));
  check('NOW: Sector Blitz while one runs: your guild\'s rank and points', words(contest.querySelector('.tel-name')) === 'SECTOR BLITZ' && words(contest.querySelector('.line')) === 'rank 2 of 3 · 3,800 points' && words(v(contest)[0]) === 'OPEN', words(contest));
  await click(w, v(contest)[0]);
  check('…OPEN opens the Console on the contest', last(w, 'open_console_window').args.route === 'lab/stats/contest');
  /* NOW follows what the window hears: a call landing in this channel draws it again in place. */
  const before = calls(w, 'mcp_guild_command').length, emptied = [], box = $(w, '.tel-panel .now');
  new w.MutationObserver(() => { if (!box.querySelector('.tel-now')) emptied.push(1); }).observe(box, { childList: true });
  w.__EMIT__('matrix::timeline', { guild_id: '0-1', room_id: rid('guild'), messages: [{ event_id: '$wr2', sender: '@1-61:' + HS, sender_name: 'Tern', player_id: '1-61', body: 'Rally', kind: 'text', self: false, ts: Date.now(), ping: { v: 1, kind: 'rally', raid: { planet: '2-61' } } }] });
  await settle(w, 600);
  check('…a call landing in this channel reads the calls again and NOW is drawn again in place, still opened, never emptied while it reads', calls(w, 'mcp_guild_command').length > before && box.isConnected && nowRows(w).length === 5 && !emptied.length, nowRows(w).length + ' rows, emptied ' + emptied.length);
}
{
  /* The ask was posted in another channel: its row still offers ADD. */
  const w = await win({ hash: room('crew'), fix: W, ms: 700 }), ask = $(w, '.tel-panel [data-now="power"]');
  check('NOW: an ask for power posted in another channel is a row with its ADD here too', !!ask && /LARCH/.test(words(ask)) && /short 20W/.test(words(ask)) && !!ask.querySelector('[data-act="add-power"]'), words(ask));
}
{
  /* The rally to raid Kestrel's home while Kestrel raids Tern: your raid on that home is said on the rally's row. */
  const RALLY = { v: 1, kind: 'rally', raid: { planet: '2-61', member: '1-61', attacker: '1-88', fleet: '9-88' }, home: '2-8812', asks: ['raid', 'contribute', 'watch'], direct: false, note: '' };
  const RAIDS = { raids: [
    { planet_id: '2-61', fleet_id: '9-88', status: 'ongoing', updated_ms: Date.now() - 300000, seized_ore: 0, defender: '1-61', attacker: '1-88', our_side: 'none', live: true, stale: false },
    { planet_id: '2-8812', fleet_id: '9-194', status: 'ongoing', updated_ms: Date.now() - 120000, seized_ore: 0, defender: '1-88', attacker: '1-194', our_side: 'attacker', live: true, stale: false }] };
  const w = await win({ hash: room('guild'), fix: { mcp_raids: RAIDS, mcp_power_ask_state: { mine: null, answerable: [] }, mcp_guild_command: { guild: '0-1', me: { player: '1-194', rank: 4, rights: { rally: true } }, rallies: [{ event_id: '$hr1', room_id: rid('guild'), poster: '1-61', poster_name: 'Tern', at_ms: Date.now() - 200000, rally: RALLY, claim: null, closed: false, tally: { total: 1, keys: [] } }], rally_room_id: rid('guild') } }, ms: 400 });
  check('NOW: one fight is one row: the rally carries the raid it answers and your raid on its target', kinds(w) === 'rally' && /RALLY · NEGA HALVOR/.test(words(nowRows(w)[0])), nowRows(w).map(words).join(' | '));
  check('…and the rally\'s row says your raid on that target is under way (it stands for that raid\'s own row)', /your raid/i.test(words(nowRows(w)[0])) && /Ashfall/i.test(words(nowRows(w)[0])) && !/is open/.test(words(nowRows(w)[0])), words(nowRows(w)[0]));
}
{
  const v = await win({ hash: room('guild'), fix: QUIET, ms: 400 });
  check('NOW: nothing live and no contest: absent (no empty box, no heading, no sentence)', !nowRows(v).length && !words($(v, '.tel-panel .now')) && sections(v)[0] !== 'Now' && sections(v).length > 0, words($(v, '.tel-panel')).slice(0, 80));
}
{
  const offer = more => Object.assign({ event_id: '$cc1', sender: '@1-322:' + HS, sender_name: 'Ilex', player_id: '1-322', body: 'RAID proof', kind: 'text', self: false, ts: Date.now() - 120000, work: { kind: 'offer', task: 'RAID', object: '9-322', block_start: 2612000, target: '2-8812', difficulty: 28000 } }, more);
  const cluster = list => win({ hash: room('cluster'), fix: Object.assign({}, QUIET, { matrix_timeline: a => ({ messages: a.roomId === rid('cluster') ? list : [] }) }), ms: 400 });
  const w = await cluster([offer()]);
  check('NOW: a Cluster call in this channel nobody finished is a row of its own', kinds(w) === 'cluster' && /CLUSTER CALL/.test(words(nowRows(w)[0])) && /Ilex/.test(words(nowRows(w)[0])), words($(w, '.tel-panel')).slice(0, 200));
  const d = await cluster([offer(), offer({ event_id: '$cc2', ts: Date.now() - 60000, work: { kind: 'done', task: 'RAID', object: '9-322', block_start: 2612000, target: '2-8812', difficulty: 28000, tx: 'AB'.repeat(32), helper: '1-61' } })]);
  check('…and once its proof is found it leaves NOW', !$(d, '.tel-panel [data-now="cluster"]'), kinds(d));
}

/* ── BETWEEN YOU: a direct line's side screen ──────────────────────────────────────────────────────────────── */
{
  const w = await win({ hash: '#comms/dm/1-88', fix: W, ms: 500 }), p = $(w, '.tel-panel');
  const bySec = $$(w, '.tel-panel .tel-group .tel-sec').find(n => words(n) === 'Between you');
  check('BETWEEN YOU: a rival\'s profile says how often each hit the other', !!bySec && Number(($(w, '.tel-panel [data-hit]') || { dataset: {} }).dataset.hit) >= 1 && !!$(w, '.tel-panel [data-you-hit]') && /^HIT YOU ?\d+ times?$/.test(words($(w, '.tel-panel [data-hit]'))) && /^YOU HIT THEM ?\d+ times?$/.test(words($(w, '.tel-panel [data-you-hit]'))), words(p));
  const l = $(w, '.tel-panel [data-last]'), home = $(w, '.tel-panel [data-home="2-9040"]');
  check('…the last raid between you by its planet\'s name, live; one on you has no verb here (its one place is the bulletin)', !!l && /^RAID ON [A-Z]/.test(words(l)) && l.dataset.outcome === 'live' && (l.dataset.last !== '2-223' || !l.querySelector('.tel-verb')), words(l));
  check('…and the rival\'s home by name with its shield, RAID on it while the shield is down', !!home && /SALTMARSH/.test(words(home)) && /shield down/.test(words(home)) && words(home.querySelector('.tel-verb')) === 'RAID', words(home));
  const t = await win({ hash: '#comms/dm/1-322', fix: QUIET, ms: 400 });
  check('BETWEEN YOU: nothing between you and a player: no heading', !!$(t, '.tel-panel .tel-prof') && !sections(t).includes('Between you'), sections(t).join());
}

/* ── The tab's topic ───────────────────────────────────────────────────────────────────────────────────────── */
{
  const w = await win({ hash: room('crew'), fix: W, ms: 400 }), t = $(w, '.tel-main > .tel-tab .topic');
  check('topic: it drops its server\'s address ("Public chat for OrbitalHydro / crew.oh.energy"), then says how many are on the line; whole on hover', words(t) === 'Public chat for OrbitalHydro · 4 on the line' && t.title === t.textContent, words(t));
  const clean = w.TelWindow.cleanTopic;
  check('topic: links, servers and room addresses go; words with dots stay', clean('See https://x.test/rules first') === 'See first' && clean('Ops #ops:matrix.oh.test') === 'Ops' && clean('Help and support \u2014 https://x.test') === 'Help and support' && clean('v0.3 notes · Dockside. Bring water.') === 'v0.3 notes · Dockside. Bring water.', [clean('See https://x.test/rules first'), clean('Ops #ops:matrix.oh.test'), clean('v0.3 notes · Dockside. Bring water.')].join(' | '));
  const n = await win({ hash: room('wing'), ms: 300 });
  check('topic: none → just the count', /^\d[\d,]* (on the line|members?)$/.test(words($(n, '.tel-main > .tel-tab .topic'))), words($(n, '.tel-main > .tel-tab .topic')));
  const d = await win({ hash: '#comms/dm/1-61', fix: W, ms: 400 });
  check('topic: a direct line says who they are to you and whether they are on the line, not their id', words($(d, '.tel-main > .tel-tab .topic')) === 'Guild-mate · on the line' && !/1-61/.test(words($(d, '.tel-main > .tel-tab'))), words($(d, '.tel-main > .tel-tab')));
}

/* ── Unread counts: the list and the rail ──────────────────────────────────────────────────────────────────── */
{
  const w = await win({ hash: room('wing'), ms: 300 });
  const row = n => $(w, '.tel-side [data-room="' + rid(n) + '"]'), count = n => words(row(n).querySelector('.tel-count')), rail = k => words($(w, '.tel-railbar [data-scope="' + k + '"] .tel-count'));
  check('unread: each channel says its own count, one that named you says @, and it is spoken', count('cluster') === '6' && count('guild') === '2' && count('tern') === '@' && !count('sable') && /6 unread/.test(row('cluster').getAttribute('aria-label')) && /named you/.test(row('tern').getAttribute('aria-label')), ['cluster', 'guild', 'tern', 'sable'].map(count).join('|'));
  check('unread: the rail\'s Direct key says you were named there; your guild\'s key says your planet is under raid', rail('dm') === '@' && rail('guild') === '!', rail('dm') + ' ' + rail('guild'));
  const q = await win({ hash: room('wing'), fix: QUIET, ms: 300 });
  check('unread: with no raid on you the guild key counts its channels (2 + 6)', words($(q, '.tel-railbar [data-scope="guild"] .tel-count')) === '8', words($(q, '.tel-railbar')));
  await click(w, row('cluster'), 700);
  check('unread: opening a channel reads it: its count goes, the others stay', at(w) === rid('cluster') && last(w, 'matrix_mark_read').args.roomId === rid('cluster') && !count('cluster') && count('guild') === '2', count('cluster') + '|' + count('guild'));
  await click(w, $(w, '.tel-railbar [data-scope="galaxy"]'), 400);
  const muted = $(w, '.tel-side [data-room="' + rid('trade') + '"]');
  w.__EMIT__('matrix::rooms', { guild_id: '0-1', rooms: w.Comms.hub.rooms.map(r => (r.room_id === rid('trade') ? Object.assign({}, r, { unread: 5 }) : r)) }); await settle(w, 80);
  check('unread: a muted channel shows no count and does not count on the rail', !!muted && !$(w, '.tel-side [data-room="' + rid('trade') + '"] .tel-count') && !rail('galaxy'), rail('galaxy'));
}

/* ── An image never prints its raw file name ───────────────────────────────────────────────────────────────── */
{
  const w = await win({ hash: room('crew'), fix: W, ms: 400 });
  const uuid = $(w, '[data-event="$cw3"]'), human = $(w, '[data-event="$cw4"]');
  check('image: one sent under a UUID file name says IMAGE · GIF and SHOW, never the name', !/0E9A36F1/i.test(words(uuid) + uuid.innerHTML) && words(uuid.querySelector('.tel-media')) === 'IMAGE · GIFSHOW', words(uuid));
  check('…a human file name may stay, the kind beside SHOW', /harbour-at-dusk\.png/.test(words(human)) && words(human.querySelector('.tel-media')) === 'IMAGE · PNGSHOW', words(human));
  await click(w, uuid.querySelector('.tel-media .tel-verb'));
  check('…SHOW asks the desktop app for the picture, and draws it as data', last(w, 'matrix_media').args.mxc === 'mxc://' + HS + '/uuidgif' && /^data:image\/png/.test(($(w, '[data-event="$cw3"] .tel-image') || {}).src || ''));
}

/* ── TELL above the message box, and /report ───────────────────────────────────────────────────────────────── */
{
  const w = await win({ hash: room('crew'), fix: WS, ms: 500 });
  const strip = $(w, '.tel-main .tel-tell'), line = $(w, '.tel-main .tel-line');
  check('TELL: your raid that finished in the last hour waits above the message box as one line, never inside it', !!strip && words(strip.querySelector('.said')) === '// The raid on Gullrock was won · 1.20kg ore.' && !line.contains(strip) && !!(strip.compareDocumentPosition(line) & 4), strip ? words(strip) : 'none');
  check('…its verb names the channel it goes to', words(strip.querySelector('[data-act="tell"]')) === 'TELL #CREW OPS');
  /* While it posts the verb is shut: a second press posts nothing. */
  const inv = w.__TAURI__.core.invoke; let let1 = null; w.__TAURI__.core.invoke = (c, a) => (c === 'matrix_ping_post' && !let1 ? new Promise(r => { let1 = () => r(inv(c, a)); }) : inv(c, a));
  const tell = strip.querySelector('[data-act="tell"]');
  await click(w, tell, 60); await click(w, tell, 60);
  check('…while it posts it is shut', tell.getAttribute('aria-disabled') === 'true' && !!let1 && !calls(w, 'matrix_ping_post').length);
  let1(); await settle(w, 200);
  const post = last(w, 'matrix_ping_post');
  check('…TELL posts the raid\'s own frame (a STATUS ping naming the raid, no prose), once, and the strip goes', calls(w, 'matrix_ping_post').length === 1 && post.args.kind === 'status' && (post.args.refs || []).some(r => r.kind === 'raid' && r.id === '2-9041') && !$(w, '.tel-main .tel-tell'), JSON.stringify(post && post.args));
  const echo = $(w, '.tel-main .tel-log [data-event="$ping1"]');
  check('…the raid\'s card is in the conversation at once (the posted event, before sync brings it back)', !!echo && /RAID ON GULLROCK/.test(words(echo)) && /WON/.test(words(echo)), echo ? words(echo) : words($(w, '.tel-main .tel-log')).slice(-200));
  w.location.hash = room('guild'); await settle(w, 400);
  check('…told once, it is offered in no other channel', !!field(w) && !$(w, '.tel-main .tel-tell'));

  const v = await win({ hash: room('crew'), fix: WS, ms: 500 });
  await click(v, $(v, '.tel-main .tel-tell .tel-menu'), 200);
  check('TELL: ✕ lets that result go (gone, nothing posted)', !$(v, '.tel-main .tel-tell') && !calls(v, 'matrix_ping_post').length);
  v.location.hash = room('guild'); await settle(v, 400);
  check('…for good: no other channel offers it again', !$(v, '.tel-main .tel-tell'));
  const d = await win({ hash: '#comms/dm/1-88', fix: WS, ms: 500 });
  check('TELL: offered in a direct line with the player who was in that raid', !!$(d, '.tel-main .tel-tell'));
  const t = await win({ hash: '#comms/dm/1-61', fix: WS, ms: 500 });
  check('TELL: not offered in a direct line with someone who was not (TERN)', !!field(t) && !$(t, '.tel-main .tel-tell'));
  const u = await win({ hash: room('crew'), fix: W, ms: 500 });
  check('TELL: an old result waits while a raid is on you', !!$(u, '.tel-main [data-pin="2-223"]') && !$(u, '.tel-main .tel-tell'));

  const r = await win({ hash: room('crew'), fix: WS, ms: 500 });
  await type(r, '/report gullrock');
  const rp = last(r, 'matrix_ping_post');
  check('/report <planet> posts that result\'s card the same way, and the strip for it goes', !!rp && rp.args.kind === 'status' && (rp.args.refs || []).some(x => x.kind === 'raid' && x.id === '2-9041') && !$(r, '.tel-main .tel-tell'), JSON.stringify(rp && rp.args));
  await type(r, '/share nowhere');
  check('…/share is its alias; naming nothing it knows says so and posts nothing', calls(r, 'matrix_ping_post').length === 1 && /No result naming nowhere/i.test(words($(r, '.tel-main .tel-log'))), words($(r, '.tel-main .tel-log')).slice(-120));
  const l = await win({ hash: room('crew'), fix: WS, ms: 500 });
  await type(l, '/report');
  check('/report alone posts your latest result', (last(l, 'matrix_ping_post') || { args: { refs: [] } }).args.refs.some(x => x.kind === 'raid' && x.id === '2-9041'));
  const f = field(r); input(r, f, '/'); await settle(r, 60);
  const cmd = $$(r, '.tel-main .ms-pal .ms-cmd').find(a => a.dataset.cmd === '/report');
  check('/report is in the "/" list, /share its alias', !!cmd && /also \/share/.test(cmd.getAttribute('aria-label')), cmd && cmd.getAttribute('aria-label'));
  await type(r, '/help');
  const col = $$(r, '.tel-help .col').find(c => [...c.querySelectorAll('.cmd')].some(x => /^\/report/.test(words(x))));
  check('…and in /help under GAME', !!col && words(col.querySelector('.tel-sec')) === 'GAME', col && words(col.querySelector('.tel-sec')));
}

/* ── Reactions, and who is transmitting ────────────────────────────────────────────────────────────────────── */
{
  const w = await win({ hash: room('guild'), ms: 400 });
  const pills = () => [...$(w, '[data-event="$g1"]').querySelectorAll('.tel-reacts .tel-react')], [mine, other] = pills();
  check('reactions: a message\'s are pills with their counts, yours marked as yours', pills().length === 2 && words(mine) === '3' && mine.classList.contains('mine') && mine.getAttribute('aria-pressed') === 'true' && words(other) === '1' && other.getAttribute('aria-pressed') === 'false' && mine.getAttribute('aria-label') === 'RAID, 3');
  await click(w, other, 120);
  check('…pressing one adds yours (matrix_react)', last(w, 'matrix_react').args.on === true && last(w, 'matrix_react').args.key === ':defend:');
  await click(w, pills().find(p => p.classList.contains('mine')), 120);
  check('…pressing yours takes it back', last(w, 'matrix_react').args.on === false && last(w, 'matrix_react').args.eventId === '$g1');
  const slot = $(w, '.tel-main .tel-typing'), line = $(w, '.tel-main .tel-line');
  check('transmitting: its own slot just above the message box, outside it, there while nobody writes', !!slot && words(slot) === '' && !line.contains(slot) && slot.nextElementSibling === line && slot.getAttribute('aria-live') === 'polite');
  const log = $(w, '.tel-main .tel-log'), firstLine = log.firstElementChild, say = async names => { w.__EMIT__('matrix::typing', { guild_id: '0-1', room_id: rid('guild'), names }); await settle(w, 40); return words(slot); };
  const one = await say(['Tern']);
  check('…someone writing is said there without drawing the conversation again', one === 'Tern is transmitting…' && log.firstElementChild === firstLine && slot.isConnected, one);
  const three = await say(['Tern', 'Ilex', 'Wren']);
  check('…several: two named, the rest counted', three === 'Tern and Ilex and 1 more are transmitting…', three);
  check('…and it empties when they stop', await say([]) === '');
}

/* ── "Tune to…" (⌘K) · Alt+arrows · Escape ─────────────────────────────────────────────────────────────────── */
{
  const w = await win({ hash: room('guild'), ms: 400 }), tune = () => $(w, '#tel [data-switcher]'), rows = () => $$(w, '#tel [data-switcher] [data-tune]'), name = r => words(r.querySelector('.tel-name')), find = () => $(w, '#tel [data-switcher] input');
  await key(w, field(w), 'k', { metaKey: true }, 80);
  const names = rows().map(name);
  check('⌘K opens "Tune to…" (not the Console\'s menu) with the keys in it: channels and people, the one that named you first, then unread', !!tune() && w.document.activeElement === find() && names[0] === 'TERN' && names.indexOf('CLUSTER') < names.indexOf('WATER WING') && !$(w, '[aria-label="Menu"]'), names.join(' | '));
  check('…people you have no line with yet, from the members read here', rows().some(r => name(r) === 'ILEX' && r.dataset.tune === '1-322' && /new message/.test(words(r))));
  check('…each says what it is, and what is unread', /6/.test(words(rows().find(r => name(r) === 'CLUSTER').querySelector('.tel-count'))) && /guild channel/.test(words(rows().find(r => name(r) === 'CLUSTER'))) && /direct/.test(words(rows()[0])));
  check('…not the channel on screen', !names.includes('ORBITAL HYDRO'), names.join(' | '));
  const first = rows()[0].id;
  await key(w, find(), 'ArrowDown', {}, 30);
  check('…the arrows walk it, said to a screen reader', rows()[1].classList.contains('on') && !rows()[0].classList.contains('on') && find().getAttribute('aria-activedescendant') === rows()[1].id && rows()[1].id !== first);
  input(w, find(), 'clu'); await settle(w, 40);
  check('…typing filters it', rows().map(name).join('|') === 'CLUSTER', rows().map(name).join('|'));
  await key(w, find(), 'Enter', {}, 300);
  check('…Enter opens the pick and closes it', at(w) === rid('cluster') && !tune(), w.location.hash);
  await key(w, field(w), 'k', { ctrlKey: true }, 80);
  check('…Ctrl+K opens it too', !!tune());
  input(w, find(), 'zzqq'); await settle(w, 400);
  check('…nothing by that name says so', !rows().length && /No channel or person by that name/.test(words(tune())), words(tune()));
  await key(w, find(), 'Escape', {}, 80);
  check('…Escape closes it', !tune());
  await key(w, field(w), 'k', { metaKey: true }, 80); input(w, find(), 'sab'); await settle(w, 500);
  await click(w, rows().find(r => name(r) === 'SABLE'), 300);
  check('…pressing a person opens the line with them', at(w) === rid('sable'), w.location.hash);
  await key(w, field(w), 'k', { metaKey: true }, 80); input(w, find(), 'ilex'); await settle(w, 500);
  await click(w, rows().find(r => name(r) === 'ILEX'), 300);
  check('…and one you have no line with opens a new one, making nothing', w.location.hash === '#comms/dm/1-322' && !calls(w, 'matrix_dm').length, w.location.hash);
  await click(w, $(w, '.tel-side [data-find]'), 80);
  check('…the list\'s own "Tune to…" opens it as well', !!tune());
  await key(w, find(), 'Escape', {}, 80);
}
{
  const w = await win({ hash: room('cluster'), ms: 400 });
  const order = () => $$(w, '.tel-side [data-room]').map(r => r.dataset.room), list0 = order(), i = list0.indexOf(rid('cluster'));
  await key(w, field(w), 'ArrowDown', { altKey: true }, 300);
  check('Alt+↓ opens the next channel down the list', i >= 0 && at(w) === list0[i + 1], at(w) + ' vs ' + list0[i + 1]);
  const list1 = order(), j = list1.indexOf(at(w));
  await key(w, field(w), 'ArrowUp', { altKey: true }, 300);
  check('…Alt+↑ the one above', at(w) === list1[j - 1] && at(w) === rid('cluster'), at(w) + ' vs ' + list1[j - 1]);
  check('…and the order never moves under the cursor', order().join() === list0.join());
  check('…the keys land in the message box of the channel opened', w.document.activeElement === field(w));
  await key(w, field(w), 'ArrowDown', { altKey: true, shiftKey: true }, 300);
  check('Alt+Shift+↓ skips to the next one with unread (Tern named you)', at(w) === rid('tern'), at(w));
}
{
  /* Alt+Shift+↓ crosses the groups and wraps: past the end of the list it comes round to the guild's channels. */
  const walk = async (w, n) => { const seen = []; for (let i = 0; i < n; i++) { await key(w, field(w), 'ArrowDown', { altKey: true, shiftKey: true }, 350); seen.push(at(w)); } return seen; };
  const w = await win({ hash: room('wing'), ms: 400 }), seen = await walk(w, 3);
  check('Alt+Shift+↓ walks every group for unread (direct, then the guild\'s channels) and wraps round', seen.join() === ['tern', 'guild', 'cluster'].map(rid).join(), seen.join(' '));
  const d = await win({ hash: room('sable'), ms: 400 });
  await click(d, $(d, '.tel-railbar [data-scope="dm"]'), 350);
  check('the rail\'s Direct key opens the line that named you', at(d) === rid('tern'), at(d));
  const from = await walk(d, 2);
  check('…and from the Direct list Alt+Shift+↓ reaches the guild\'s channels that are not on it', from.slice().sort().join() === ['cluster', 'guild'].map(rid).join(), from.join(' '));
}
{
  const w = await win({ hash: room('guild'), ms: 400 }), rows = () => $$(w, '#tel [data-switcher] [data-tune]');
  await key(w, field(w), 'k', { metaKey: true }, 80);
  const f = $(w, '#tel [data-switcher] input'), type = async v => { f.value = v; f.dispatchEvent(new w.Event('input', { bubbles: true })); await new Promise(r => setTimeout(r, 420)); };
  await type('10-88');
  check('"Tune to…" finds an offer by its id', rows().length === 1 && rows()[0].dataset.tune === '10-88' && /offer/.test(words(rows()[0])), rows().map(words).join('|'));
  await type('10-8');
  check('…only the whole id: 10-8 is not 10-88', !rows().some(r => r.dataset.tune === '10-88') && /Nothing by that id/.test(words($(w, '#tel [data-switcher]'))), words($(w, '#tel [data-switcher]')));
}
{
  const w = await win({ hash: room('guild'), ms: 400 }), marked = () => $(w, '.tel-railbar [aria-pressed="true"], .tel-railbar .tel-cap.on'), groups = () => $$(w, '.tel-side [data-group]').map(g => g.dataset.group).join(' ');
  const was = groups();
  await click(w, $(w, '.tel-side [data-room="' + rid('proofs') + '"]'), 400);
  check('a galaxy channel opened from the guild\'s list leaves that list up', at(w) === rid('proofs') && groups() === was && marked().dataset.scope === 'guild', groups());
  w.location.hash = '#comms/people'; await new Promise(r => setTimeout(r, 400));
  check('a raid on you stands over the pages too', !!$(w, '.tel-main .tel-pins .tel-pin[data-side="you"]') && !!$(w, '.tel-main .tel-page'));
}
{
  const w = await win({ hash: room('tern'), ms: 400 }), f = field(w); f.focus();
  await key(w, f, 'k', { metaKey: true }, 80);
  check('"Tune to…" does not offer the line on screen', !$$(w, '#tel [data-switcher] [data-tune]').some(r => r.dataset.tune === rid('tern') || r.dataset.tune === '1-61'), $$(w, '#tel [data-switcher] [data-tune]').map(words).join('|'));
  await key(w, $(w, '#tel [data-switcher] input'), 'Escape', {}, 80);
  check('Escape gives the keys back where they were (the message box)', w.document.activeElement === field(w), w.document.activeElement && w.document.activeElement.tagName);
}
{
  const w = await win({ hash: room('guild'), ms: 400 });
  check('a channel with unread draws its new line, with how many', /^2 NEW TRANSMISSIONS$/.test(words($(w, '.tel-main .tel-log [data-new]'))), words($(w, '.tel-main .tel-log [data-new]')));
  const n = calls(w, 'matrix_mark_read').length;
  await key(w, field(w), 'Escape', {}, 150);
  check('Escape in the conversation (nothing open to close) marks it read: the new line goes', !$(w, '.tel-main .tel-log [data-new]') && calls(w, 'matrix_mark_read').length > n, String(calls(w, 'matrix_mark_read').length - n));
}

/* ── More unread than one screen: it opens on the new line, not the foot, never the top ────────────────────── */
{
  let W0 = null;
  const lay = w => {
    /* The log lays out: each child 40 px tall, 120 px on show; a child's box from its place and the scroll. */
    const top = new WeakMap(), isLog = n => n.classList && n.classList.contains('tel-log'), H = n => n.children.length * 40;
    const P = w.HTMLElement.prototype, rect = P.getBoundingClientRect;
    Object.defineProperty(P, 'scrollHeight', { configurable: true, get() { return isLog(this) ? H(this) : 0; } });
    Object.defineProperty(P, 'clientHeight', { configurable: true, get() { return isLog(this) ? 120 : 0; } });
    Object.defineProperty(P, 'scrollTop', { configurable: true, get() { return top.get(this) || 0; }, set(v) { top.set(this, isLog(this) ? Math.max(0, Math.min(v, H(this) - 120)) : 0); } });
    P.getBoundingClientRect = function () { if (isLog(this)) return { top: 0, bottom: 120, left: 0, right: 600, width: 600, height: 120 }; const p = this.parentElement; if (p && isLog(p)) { const t = [...p.children].indexOf(this) * 40 - (top.get(p) || 0); return { top: t, bottom: t + 40, left: 0, right: 600, width: 600, height: 40 }; } return rect.call(this); };
    w.ResizeObserver = undefined;
  };
  const w = await win({ hash: room('guild'), ms: 400, before: w => { W0 = w; lay(w); },
    fix: { matrix_rooms: a => { const M = W0.__MSG__; return JSON.parse(JSON.stringify({ guild_id: a.guildId, rooms: Object.values(M.R).map(r => (r.room_id === rid('guild') ? Object.assign({}, r, { unread: 7 }) : r)), rally_room_id: rid('guild'), activity: M.activityOf(M.T) })); } } });
  const log = $(w, '.tel-main .tel-log'), dv = log.querySelector('[data-new]'), idx = [...log.children].indexOf(dv), max = log.scrollHeight - 120;
  check('landing: with more unread than one screen it opens on the new line, near the top: not the foot, not the top', !!dv && /\d NEW TRANSMISSIONS/.test(words(dv)) && log.scrollTop === idx * 40 - 8 && log.scrollTop > 0 && log.scrollTop < max, 'top ' + log.scrollTop + ', new line at ' + idx * 40 + ', foot ' + max);
  const said = (id, body) => w.__EMIT__('matrix::timeline', { guild_id: '0-1', room_id: rid('guild'), messages: [{ event_id: id, sender: '@1-61:' + HS, sender_name: 'Tern', player_id: '1-61', body, kind: 'text', self: false, ts: Date.now() }] });
  /* Something said while it is held there: still on the new line (the reader has not moved). */
  said('$late9', 'More.'); await settle(w, 60);
  const dv2 = log.querySelector('[data-new]');
  check('…a line landing while it is held there keeps the new line in place', !!dv2 && log.scrollTop === [...log.children].indexOf(dv2) * 40 - 8, String(log.scrollTop));
  /* The reader scrolls to the foot: from then on it holds the foot. */
  log.dispatchEvent(new w.Event('wheel')); log.scrollTop = log.scrollHeight; log.dispatchEvent(new w.Event('scroll'));
  said('$late10', 'And more.'); await settle(w, 60);
  check('…once the reader reaches the foot it holds the foot', log.scrollTop === log.scrollHeight - 120, log.scrollTop + ' of ' + (log.scrollHeight - 120));
  /* The reader goes up to read: what lands below is counted, and JUMP goes down to it. */
  log.dispatchEvent(new w.Event('wheel')); log.scrollTop = 40; log.dispatchEvent(new w.Event('scroll'));
  said('$late11', 'Below.'); await settle(w, 60);
  const jump = $(w, '.tel-main .tel-jump');
  check('…reading above, what lands below is counted and the reader is not moved', !!jump && /1 new transmission below/.test(words(jump)) && log.scrollTop < log.scrollHeight - 160, words(jump) + ' at ' + log.scrollTop);
  if (jump) await click(w, jump.querySelector('.tel-verb'), 60);
  check('…JUMP goes to the newest line', log.scrollTop === log.scrollHeight - 120 && !$(w, '.tel-main .tel-jump'));
}

/* ── refsFor · an object the app answered nothing for is asked again, later each time ──────────────────────── */
{
  let fail = true;
  const w = await win({ hash: room('guild'), ms: 300 });
  const M = w.Comms, inv = w.__TAURI__.core.invoke;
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

/* ── The side screen's people and pins ─────────────────────────────────────────────────────────────────────── */
{
  const w = await win({ hash: room('guild'), fix: W, ms: 400 });
  const groups = $$(w, '.tel-panel .here .tel-group').map(words);
  check('people: one count for the channel: ON THE LINE counts who is online (8), the away are OFF THE LINE; the tab and the list say the same 8', groups[0] === 'On the line8' && groups[1] === 'Off the line1' && / · 8 on the line$/.test(words($(w, '.tel-main > .tel-tab .topic'))) && /^8 on the line/.test(words($(w, '.tel-side-head .tel-guild .tel-meta'))), groups.join() + ' / ' + words($(w, '.tel-side-head')));
  const rows = $$(w, '.tel-panel [data-member]'), tern = rows.find(r => r.dataset.member === '1-61');
  check('people: one tab stop a person, the whole row, which opens their menu; the face is hidden from readers', rows.length === 9 && rows.every(r => r.tabIndex === 0 && !r.querySelector('[tabindex="0"]') && r.querySelector('.tel-face').getAttribute('aria-hidden') === 'true' && r.getAttribute('aria-haspopup') === 'menu'));
  check('people: the away say so', (() => { const s = rows.find(r => r.dataset.member === '1-1204'); return !!s && s.classList.contains('away') && /away/.test(words(s)); })());
  tern.focus(); await key(w, tern, 'Enter', {}, 100);
  check('…by keyboard too', !!$(w, '#tel [role="menu"]') && $(w, '#tel [role="menu"]').contains(w.document.activeElement));
  await key(w, w.document.activeElement, 'Escape', {}, 60);
  const pin = $(w, '.tel-panel [data-pinned="$g1"]');
  check('pinned: the row says what it does and who said it, and has the words whole for a screen reader', !!pin && /^Go to the pinned message: North Ring is full/.test(pin.getAttribute('aria-label')) && /Tern$/.test(words(pin)), pin && pin.getAttribute('aria-label'));
  await click(w, pin, 300);
  check('…and goes to the message', w.location.hash === room('guild', '/event/' + enc('$g1')), w.location.hash);
  const w2 = await win({ hash: room('guild'), ms: 400 });
  check('people: a name with a hyphen is whole in one piece (LORRAINE-HAMILTON)', $$(w2, '.tel-panel [data-member] .tel-name').some(n => n.childNodes.length === 1 && n.textContent === 'LORRAINE-HAMILTON' && n.title === 'LORRAINE-HAMILTON'));
}
{
  /* More online than are listed */
  const many = Array.from({ length: 20 }, (_, i) => MEMBER('1-90' + i, 'Crew' + i, 'online'));
  const w = await win({ hash: room('wing'), fix: { matrix_members: { members: many } }, ms: 400 }), all = $(w, '.tel-panel [data-act="all"]');
  check('people: it lists fourteen, its heading counts them all, and ALL goes to everyone in the channel', $$(w, '.tel-panel [data-member]').length === 14 && words($(w, '.tel-panel .here .tel-group')) === 'On the line20' && !!all && /^ALL \d/.test(words(all)), words($(w, '.tel-panel .here')).slice(0, 60) + ' … ' + words(all));
  await click(w, all, 300);
  check('…pressed, it opens the channel\'s page with everyone in it', w.location.hash === room('wing', '/manage'), w.location.hash);
}
{
  /* On a small window the side screen starts shut: PEOPLE says how much is live. */
  const w = await win({ hash: room('guild'), fix: W, ms: 500, size: [1024, 768] }), tog = $(w, '.tel-main > .tel-tab [data-act="people"]');
  check('small window: PEOPLE says how many calls are live (the raid on you is in its bulletin)', !$(w, '.tel-panel') && words(tog) === 'PEOPLE · 3 LIVE' && tog.getAttribute('aria-pressed') === 'false' && !!$(w, '.tel-main [data-pin="2-223"]'), words(tog));
  await click(w, tog, 300);
  const t2 = $(w, '.tel-main > .tel-tab [data-act="people"]');
  check('…pressed, the side screen opens with NOW in it and the word is PEOPLE alone', kinds(w) === 'rally raid power' && words(t2) === 'PEOPLE' && t2.getAttribute('aria-pressed') === 'true', words(t2) + ' / ' + kinds(w));
}

done();
