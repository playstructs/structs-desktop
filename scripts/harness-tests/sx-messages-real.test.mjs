// Messages on the owner's REAL account (real-app review round 1, .claude/canvas-desktop-sui/REAL_APP_R1.md M1–M10):
// what real data had that the sample data never did. Each block names its finding.
// Run from the repo root: node scripts/harness-tests/sx-messages-real.test.mjs
import { readFileSync } from 'node:fs';
import { JSDOM } from './node_modules/jsdom/lib/api.js';
import { text, calls, settle, check, done } from './_sx.mjs';

const HS = 'matrix.oh.test', ME = '@1-194:' + HS, rid = n => '!' + n + ':' + HS, enc = encodeURIComponent;
const readRepo = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const PAGE = readRepo('frontend/console/messages.html');
const SCRIPTS = [...PAGE.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]).map(s => (s.startsWith('../') ? 'frontend/' + s.slice(3) : 'frontend/console/' + s));
async function open({ hash = '#comms', fix = {}, before = null, ms = 120 } = {}) {
  const dom = new JSDOM('<!doctype html><body class="sui-theme-player" data-window="messages"><div id="sx-root"></div></body>', { url: 'https://app.test/console/messages.html' + hash, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  w.eval(readRepo('scripts/console-fixtures/_base.js'));
  w.eval(readRepo('scripts/console-fixtures/messages.js'));
  if (before) before(w);
  Object.assign(w.__FIX__, typeof fix === 'function' ? fix(w) : fix);
  for (const f of SCRIPTS) w.eval(readRepo(f));
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  await settle(w, ms);
  return w;
}
const key = (w, field, k) => field.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
const type = (w, field, v) => { field.value = v; field.dispatchEvent(new w.Event('input', { bubbles: true })); };
const say = async (w, field, v, ms = 150) => { type(w, field, v); key(w, field, 'Enter'); await settle(w, ms); };
const line = w => w.document.querySelector('#workspace input[aria-label="Message"]');
const last = (w, cmd) => calls(w, cmd).pop();
const words = n => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');
const w0q = () => Object.assign({}, { room_id: rid('quiet'), name: 'Quiet Watch', joined: true, section: 'local', members: 9, my_power: 50, pinned: [] });
const M_ILEX = { event_id: '$i1', sender: '@1-322:' + HS, sender_name: 'Ilex', sender_tag: 'OH', body: 'Holding the north.', kind: 'text', self: false, ts: Date.now() - 60000, player_id: '1-322' };
const M_SABLE = { event_id: '$s1', sender: '@1-1204:matrix.tw.test', sender_name: 'Sable', sender_tag: 'TW', body: 'Passing through.', kind: 'text', self: false, ts: Date.now() - 60000, player_id: '1-1204' };

/* ── M9 · the first message of a new direct conversation lands as sent ──────────────────────────────
   A room on a current room version has an opaque id with no server in it ("!R2-1pTFBJm2…"). The direct-conversation
   acknowledgement demanded a ":server" part, so after matrix_dm had MADE the room the window refused its answer
   ("could not be confirmed"): the line said NOT SENT, RETRY failed the same way (the room now existed, the answer was
   the same), and only a reload — which finds the room in the list — let the player talk. */
{
  const OPAQUE = '!R2-1pTFBJm2ebJWqPMCucyA1QpfuGsHdyyQodaOjy5s';
  const w = await open({ hash: '#comms/dm/1-322', fix: { matrix_dm: a => ({ room_id: OPAQUE, user_id: '@' + a.playerId + ':' + HS, player_id: a.playerId }) } });
  await say(w, line(w), 'First words.', 250);
  const t = text(w);
  check('M9: the first message to a player with no direct conversation makes the room (opaque id) and sends into it', last(w, 'matrix_dm') && last(w, 'matrix_send') && last(w, 'matrix_send').args.roomId === OPAQUE && last(w, 'matrix_send').args.body === 'First words.', JSON.stringify(calls(w, 'matrix_send').map(c => c.args.roomId)));
  check('M9: …and the line shows it sent: no NOT SENT, no RETRY', !/NOT SENT/.test(t) && !/RETRY/.test(t) && /First words\./.test(t), t.slice(-300));
  const S = w.ConsoleServices;
  let bad = null; try { await S.commsDirect({ network: { guild_id: '0-1', user_id: ME }, player: '1-322' }); } catch (e) { bad = e.message; }
  check('M9: commsDirect accepts an opaque room id (current room versions) as well as a server-suffixed one', bad === null, bad);
  w.__FIX__.matrix_dm = a => ({ room_id: 'not a room', user_id: '@x:' + HS, player_id: a.playerId });
  bad = null; try { await S.commsDirect({ network: { guild_id: '0-1', user_id: ME }, player: '1-322' }); } catch (e) { bad = e.message; }
  check('M9: …and still refuses an answer that is no room id at all', /could not be confirmed/.test(bad || ''), bad);
}

const click = async (w, node, ms = 80) => { node.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); await settle(w, ms); };
const go = async (w, hash, ms = 200) => { w.location.hash = hash; await settle(w, ms); };
const room = (name, tail) => '#comms/0-1/' + enc(rid(name)) + (tail || '');
const CSS = readRepo('frontend/console/kit.css'), BLOCK = CSS.slice(CSS.indexOf('/* ── Messages window'));
const REAL = { real_scene: true };

/* ── M1 · what people said reads at least as big as who said it ──────────────────────────────────────
   Read from the fonts themselves: the reading face (DirectiveZero) is an 8-unit grid whose capitals are 6 units; the
   label face (ExtremeHazard)'s capitals fill its em. At 16 px the words' capitals stood 12 px under the author's 16. */
{
  const ttf = p => { const b = readFileSync(new URL('../../' + p, import.meta.url)), u16 = o => b.readUInt16BE(o), i16 = o => b.readInt16BE(o), u32 = o => b.readUInt32BE(o), T = {};
    for (let i = 0; i < u16(4); i++) T[b.toString('latin1', 12 + 16 * i, 16 + 16 * i)] = u32(20 + 16 * i);
    const upem = u16(T.head + 18), long = i16(T.head + 50), ng = u16(T.maxp + 4), loca = n => (long ? u32(T.loca + 4 * n) : 2 * u16(T.loca + 2 * n));
    let s4 = 0; for (let i = 0, n = u16(T.cmap + 2); i < n; i++) { const o = T.cmap + u32(T.cmap + 8 + 8 * i); if (u16(o) === 4) { s4 = o; break; } }
    const seg = u16(s4 + 6) / 2, gid = c => { for (let k = 0; k < seg; k++) { const end = u16(s4 + 14 + 2 * k), st = u16(s4 + 16 + 2 * seg + 2 * k); if (c > end) continue; if (c < st) return 0; const d = i16(s4 + 16 + 4 * seg + 2 * k), ro = s4 + 16 + 6 * seg + 2 * k, r = u16(ro); return r ? (u16(ro + r + 2 * (c - st)) + d) & 0xffff : (c + d) & 0xffff; } return 0; };
    const top = ch => { const g = gid(ch.charCodeAt(0)); return g < ng && loca(g) !== loca(g + 1) ? i16(T.glyf + loca(g) + 8) : 0; };
    return { upem, cap: top('H'), x: top('x') }; };
  const dz = ttf('frontend/fonts/sui/DirectiveZeroWid.ttf'), eh = ttf('frontend/fonts/sui/ExtremeHazard.ttf');
  const px = (re) => { const m = re.exec(BLOCK); return m ? Number(m[1]) : NaN; };
  /* (C · Focus: the sizes are the language's roles — BODY for the words, LABEL for the author.) */
  const prose = /\.ms-prose \{[^}]*font-size: var\(--mw-body\); line-height: var\(--mw-body-lh\)/.test(BLOCK) ? px(/--mw-body: calc\((\d+) \* var\(--mw-px\)\)/) : NaN, line = px(/--mw-body-lh: calc\((\d+) \* var\(--mw-px\)\)/);
  const author = px(/--mw-label: calc\((\d+) \* var\(--mw-px\)\)/);
  const unit = dz.upem / 8;
  check('M1: the fonts read as measured: the reading face on an 8-unit em (capitals 6 units, small letters 5), the label face\'s capitals a whole em', dz.cap === 6 * unit && dz.x === 5 * unit && eh.cap === eh.upem, JSON.stringify({ dz, eh }));
  check('M1: the words\' capitals stand at least as tall as the author\'s (24 px: 18 over 16)', prose * dz.cap / dz.upem >= author * eh.cap / eh.upem && prose === 24 && author === 16, prose + ' ' + author);
  check('M1: …on whole pixels of the face (a multiple of its 8-unit grid), the line on whole pixels with the old ratio', prose % 8 === 0 && line === 32);
  check('M1 / C · Focus: what a reply answers is META under the words (16), a thread\'s narrow words META (16) under a LABEL author; the composer is untouched', /--mw-meta: calc\(16 \* var\(--mw-px\)\)/.test(BLOCK) && /\.ms-small \.ms-prose \{ font-size: var\(--mw-meta\); line-height: var\(--mw-meta-lh\); \}/.test(BLOCK) && /\.ms-bar \{ --spacing-xs: 2px;/.test(BLOCK));
  const w = await open({ hash: room('guild') });
  const me = w.document.querySelector('.ms-msg .ms-prose');
  check('M1: the words carry the class the size is set on', !!me && me.classList.contains('ms-prose'));
}

/* ── G1 hand-off · Alpha a person typed stays exact (the readings rule is for labels, never for what was said) ── */
{
  const M = (await open({ hash: '#comms' })).__MSG__, R = M.R, T = M.T;
  const typed = { event_id: '$typed', sender: '@1-61:' + HS, sender_name: 'Tern', body: 'Sent you 1,234α and 211,766.5α', kind: 'text', self: false, ts: Date.now() - 60000, player_id: '1-61' };
  const ans = { event_id: '$ans', sender: ME, sender_name: 'Marrow', body: 'Thanks', kind: 'text', self: true, ts: Date.now() - 30000, player_id: '1-194', reply_to: '$typed', reply_sender: 'Tern', reply_excerpt: 'Sent you 1,234α' };
  const w = await open({ hash: room('tern'), fix: { matrix_timeline: a => JSON.parse(JSON.stringify({ room: Object.values(R).find(r => r.room_id === a.roomId) || null, messages: a.roomId === R.tern.room_id ? [typed, ans] : T[a.roomId] || [], seen: null })) } });
  const p = w.document.querySelector('[data-event="$typed"] .ms-prose'), q = w.document.querySelector('[data-event="$ans"] .ms-quote');
  check('grams: a typed "1,234α" in prose reads "1,234g", exactly (not a rounded "1.23kg"); "211,766.5α" stays "211,766.5g"', !!p && /Sent you 1,234g and 211,766\.5g/.test(p.textContent) && !/kg/.test(p.textContent), p && p.textContent);
  check('grams: …and so does the reply quote', !!q && /1,234g/.test(q.textContent) && !/kg/.test(q.textContent), q && q.textContent);
}

/* ── M2 · M3 · a stale battle chip says its age plainly, in the plain tone ─────────────────────────── */
{
  const M = (await open({ hash: '#comms' })).__MSG__, R = M.R, T = M.T, day = 86400000, now = Date.now();
  const sim = { event_id: '$oldsim', sender: '@1-61:' + HS, sender_name: 'Tern', body: 'Battle — https://structs.app/sim/x', kind: 'text', self: false, ts: now - 71 * day - 3600000, player_id: '1-61',
    sim: { v: 1, kind: 'invite', battle: 'x', name: 'Spearpoint', units: [9, 9], link: 'https://structs.app/sim/x', block_ms: 6000 } };
  const w = await open({ hash: room('tern'), fix: { matrix_timeline: a => JSON.parse(JSON.stringify({ room: Object.values(R).find(r => r.room_id === a.roomId) || null, messages: a.roomId === R.tern.room_id ? [sim] : T[a.roomId] || [], seen: null })) } });
  const c = w.document.querySelector('[data-event="$oldsim"] [data-card="sim"]'), res = c && c.querySelector('.cc-chip .cc-read'), said = res ? res.textContent.replace(/\u00a0/g, ' ') : '';
  check('M2: the sides and the age are two pieces: "9 V 9 · 71 DAYS AGO" (never "9 V 9 71 D OLD"), then its state, on the one reading line', /^BATTLE · 9 V 9 · 71 DAYS AGO · STALE$/.test(said) && !/ OLD/.test(said), said);
  const dot = res && [...res.querySelectorAll('.cc-dot')].find(x => /71 DAYS AGO/.test(x.parentElement.textContent));
  check('M2: …the separator is a real dot span glued to the age (the dot pass hides one that would start a line)', !!dot && dot.textContent.trim() === '\u00b7' && dot.parentElement.classList.contains('cc-glue') && /71 DAYS AGO/.test(dot.parentElement.textContent));
  const b = [...c.querySelectorAll('.cc-chip [data-state]')].find(x => x.textContent === 'STALE');
  check('M3: STALE is drawn in the plain hint tone (a quiet word on the reading line), never teal, never a badge', !!b && b.classList.contains('sui-text-hint') && !c.querySelector('.cc-chip .sui-badge'), b && b.className);
}

/* ── M4 · a quiet room's joins across days are ONE line ────────────────────────────────────────────── */
{
  const w = await open({ hash: room('quiet'), fix: REAL, ms: 250 }), d = w.document;
  const ev = [...d.querySelectorAll('#workspace .ms-log [data-kind="event"]')], t = ev.map(x => x.textContent.replace(/\u00a0/g, ' ').trim());
  check('M4: four joins a day or more apart, with no talk between them, are one line naming each, with the days it spans', ev.length === 1 && /^\* 4 JOINED: TRENDY, JAFLIN, THAV, T2610152226 · [A-Z]{3} \d{1,2}( \d{4})? TO [A-Z]{3} \d{1,2}( \d{4})?$/.test(t[0]), t.join(' | '));
  const log = d.querySelector('#workspace .ms-log'), kids = [...log.children], at = kids.indexOf(ev[0]);
  const dividers = kids.filter(k => k.classList.contains('dv'));
  check('M4: one day divider before the run, none inside it (each message day still has its own)', kids[at - 1] && kids[at - 1].classList.contains('dv') && dividers.length === 3, dividers.map(x => x.textContent).join(' | '));
}

/* ── M5 · an invitation never shows a raw room id ───────────────────────────────────────────────────── */
{
  const w = await open({ hash: '#comms/0-1/' + enc(rid('guild')), fix: REAL, ms: 250 }), d = w.document;
  const raw = w.__REAL__.RAW, list = d.querySelector('.mw-list'), row = d.querySelector('.mw-list [data-room="' + raw + '"]'), dm = d.querySelector('.mw-list [data-room="' + rid('dminv') + '"]');
  check('M5: an invitation with no name reads UNNAMED ROOM, never its id (in the list, its title and its screen-reader name)', !!row && /#UNNAMED ROOM/.test(row.textContent) && !/!0L|!0l/i.test(row.textContent + row.title + row.getAttribute('aria-label')) && !/!0L-71/i.test(list.textContent), row && row.textContent + ' / ' + row.title);
  check('M5: a DM invitation is named for who asked (no #)', !!dm && /^REACTIN/.test(dm.textContent.trim()) && !/#REACTIN/.test(dm.textContent), dm && dm.textContent);
  const M = w.ConsoleMessages;
  check('M5: a room named by its own id has no name; who asked names it ("ROOM FROM TERN")', M.roomName({ room_id: '!abc', name: '!abc', invited: true, joined: false, invited_by: 'Tern', section: 'invite' }) === '#ROOM FROM TERN' && M.roomName({ room_id: '!abc', name: 'Untitled room', invited: true, joined: false, section: 'invite' }) === '#UNNAMED ROOM');
}

/* ── M6 · a chip names a player by name, the id only when none is known ─────────────────────────────── */
{
  const w = await open({ hash: room('quiet'), fix: REAL, ms: 400 }), d = w.document;
  const chip = d.querySelector('[data-event="$q2"] [data-key*="10-170"], [data-event="$q2"] .cc-unit');
  const t = chip ? chip.textContent : '';
  check('M6: the offer chip is "ZARNOFF\'S OFFER" (their card\'s name), not "1-170\'S OFFER"', /ZARNOFF'S OFFER/.test(t) && !/1-170'S OFFER/.test(t), t.slice(0, 200));
}

/* ── M7 · the log stays at its newest message while its rows grow, until the reader scrolls up ──────── */
{
  const obs = [];
  const w = await open({ hash: room('guild'), before: w => { w.ResizeObserver = class { constructor(f) { this.f = f; obs.push(this); this.els = new Set(); } observe(e) { this.els.add(e); } unobserve(e) { this.els.delete(e); } disconnect() { this.els.clear(); } }; } });
  const log = w.document.querySelector('#workspace .ms-log');
  let H = 2000, top = 0;
  Object.defineProperty(log, 'scrollHeight', { configurable: true, get: () => H });
  Object.defineProperty(log, 'clientHeight', { configurable: true, get: () => 500 });
  Object.defineProperty(log, 'scrollTop', { configurable: true, get: () => top, set: v => { top = Math.max(0, Math.min(v, H - 500)); } });
  log.scrollTop = H; log.dispatchEvent(new w.Event('scroll'));
  const ro = obs.find(o => o.els.has(log));
  check('M7: the log and every row in it are watched for size', !!ro && [...log.children].every(c => ro.els.has(c)), ro ? ro.els.size + ' of ' + (log.children.length + 1) : 'no observer');
  H = 2600; ro.f([]);
  check('M7: a row that grows after the first scroll (a card fitted, art loaded) keeps the newest message in view', top === 2100, String(top));
  /* (The reader's own hand: a wheel turn, then the scroll it makes. A scroll with no hand on the log is the app's.) */
  log.dispatchEvent(new w.Event('wheel')); top = 300; log.dispatchEvent(new w.Event('scroll'));
  H = 3000; ro.f([]);
  check('M7: …until the reader scrolls up: then growth leaves them where they are', top === 300, String(top));
  top = 2500; log.dispatchEvent(new w.Event('scroll'));
  H = 3300; ro.f([]);
  check('M7: back at the foot, it holds again', top === 2800, String(top));
}

/* ── E1 (chat r3) · #ORBITAL HYDRO opened at its top ────────────────────────────────────────────────────
   The real cause: the log's own scroll event, fired for the app's jump to the foot while a card was still fitting
   (short of the foot when it fired), unpinned the log; the next redraw (a face read, a line unfurled, someone writing)
   emptied it — which puts a scroller at its top — and nothing put it back. Reproduced with a log that behaves as a
   browser's does: emptying it drops scrollTop to 0. */
{
  const w = await open({ hash: room('guild'), before: w => { w.ResizeObserver = undefined; } });
  const log = w.document.querySelector('#workspace .ms-log');
  let top = 0, extra = 0;
  const H = () => log.children.length * 40 + extra;
  Object.defineProperty(log, 'scrollHeight', { configurable: true, get: H });
  Object.defineProperty(log, 'clientHeight', { configurable: true, get: () => 120 });
  Object.defineProperty(log, 'scrollTop', { configurable: true, get: () => top, set: v => { top = Math.max(0, Math.min(v, H() - 120)); } });
  const empty = log.replaceChildren.bind(log);
  log.replaceChildren = (...k) => { top = 0; return empty(...k); };
  log.scrollTop = H(); log.dispatchEvent(new w.Event('scroll'));
  check('E1: the room opens on its newest line', top === H() - 120 && top > 0, top + ' of ' + H());
  /* A card fits in the same frame as the jump: the scroll event fires short of the foot, with no hand on the log. */
  extra = 200; log.dispatchEvent(new w.Event('scroll'));
  w.__EMIT__('matrix::timeline', { guild_id: '0-1', room_id: rid('guild'), messages: [{ event_id: '$late2', sender: '@1-61:' + HS, sender_name: 'Tern', player_id: '1-61', body: 'Still here.', kind: 'text', self: false, ts: Date.now() }] });
  await settle(w, 30);
  check('E1: a redraw after the app\'s own scroll still lands on the newest line (never back at the top)', top === H() - 120 && top > 0, top + ' of ' + H());
  /* The reader scrolls up to read: a redraw keeps them where they were (not at the top, not at the foot). */
  log.dispatchEvent(new w.Event('wheel')); top = 80; log.dispatchEvent(new w.Event('scroll'));
  w.__EMIT__('matrix::typing', { guild_id: '0-1', room_id: rid('guild'), names: ['Tern'] });
  w.__EMIT__('matrix::timeline', { guild_id: '0-1', room_id: rid('guild'), messages: [{ event_id: '$late3', sender: '@1-61:' + HS, sender_name: 'Tern', player_id: '1-61', body: 'And again.', kind: 'text', self: false, ts: Date.now() }] });
  await settle(w, 30);
  check('E1: reading above, a redraw keeps the reader\'s place', top > 0 && top < H() - 120, top + ' of ' + H());
}

{
  /* A window the system hides or pauses delivers no resize notice (the harness pane showed it: 65 px short): the hold
     runs on timers too. */
  const w = await open({ hash: room('guild'), before: w => { w.ResizeObserver = undefined; } });
  const log = w.document.querySelector('#workspace .ms-log');
  let H = 2000, top = 0;
  Object.defineProperty(log, 'scrollHeight', { configurable: true, get: () => H });
  Object.defineProperty(log, 'clientHeight', { configurable: true, get: () => 500 });
  Object.defineProperty(log, 'scrollTop', { configurable: true, get: () => top, set: v => { top = Math.max(0, Math.min(v, H - 500)); } });
  log.scrollTop = H; log.dispatchEvent(new w.Event('scroll'));
  w.__EMIT__('matrix::timeline', { guild_id: '0-1', room_id: rid('guild'), messages: [{ event_id: '$late', sender: '@1-61:' + HS, sender_name: 'Tern', player_id: '1-61', body: 'Late line.', kind: 'text', self: false, ts: Date.now() }] });
  await settle(w, 20); H = 2600; await settle(w, 400);
  check('M7: with no resize notices at all, the log still settles at its foot (timed holds after a draw)', top === 2100, String(top));
}

/* ── M8 · the Send ticket's FROM: what can send, readings, empties folded ──────────────────────────── */
{
  const w = await open({ hash: room('sable'), fix: REAL, ms: 250 }), d = w.document;
  w.ConsoleSendTicket('1-1204', 'Sable'); await settle(w, 300);
  const tk = d.querySelector('.sx-ticket'), from = tk && tk.querySelector('.ms-send-from');
  const rows = from ? [...from.querySelectorAll('[data-from]')].map(r => r.dataset.from) : [];
  check('M8: FROM lists you and the treasuries holding something (3 of 14), the rest behind one "11 EMPTY" line', rows.join() === 'you,0-1,0-31,0-32' && /^11 EMPTY$/.test((from.querySelector('[data-empty]') || {}).textContent || ''), rows.join() + ' / ' + (from && from.textContent));
  const big = from.querySelector('[data-from="0-31"]');
  check('M8: balances are readings ("211.76kg"), the exact figure on the row\'s title', /211\.76kg$/.test(big.textContent) && !/211,766/.test(from.textContent) && /211,766\.039988g/.test(big.querySelector('label').title), big.textContent + ' / ' + big.querySelector('label').title);
  check('M8: a long name wraps in its own column, its balance on the top line at the right (CSS)', /\.ms-send-from > \.sui-radio-container > label \{[^}]*flex-wrap: nowrap; align-items: flex-start;/.test(CSS) && /\.ms-send-from \.ms-send-src \{ flex: 1 1 0; min-width: 0;/.test(CSS) && /\.ms-send-from \.ms-send-bal \{ flex: none;[^}]*white-space: nowrap;/.test(CSS.replace(/\.ms-send-from \.sx-alpha, \.ms-send-from label > \.sui-text-label, /, '')));
  await click(w, from.querySelector('[data-empty]'), 100);
  check('M8: …the EMPTY line opens the rest', from.querySelectorAll('[data-from]').length === 15 && !from.querySelector('[data-empty]'), String(from.querySelectorAll('[data-from]').length));
}

/* ── M10 · a player's name opens a menu: the usual, then the room's and the guild's moderation ────── */
{
  const menuOf = async (w, a) => { await click(w, a, 200); return w.document.querySelector('[data-person-menu]'); };
  const acts = m => (m ? [...m.querySelectorAll('[data-act]')].map(r => r.dataset.act).join(' ') : '');
  const author = (w, ev) => w.document.querySelector('[data-event="' + ev + '"] a.ms-author');
  /* Officer and room mod at once (the harness page's default). */
  let w = await open({ hash: room('quiet'), fix: REAL, ms: 300 }), d = w.document;
  let m = await menuOf(w, author(w, '$q1'));
  check('M10: Tern (in your guild, under you; under you in the room): DM · PROFILE · PLANET · FLEET · SEND, ROOM KICK · BAN, GUILD KICK', acts(m) === 'dm profile planet fleet send room-kick room-ban guild-kick', acts(m));
  check('M10: a menu at the name, by keyboard: role=menu of menuitems, the first focused, groups split (ROOM, GUILD named)', m.getAttribute('role') === 'menu' && d.activeElement === m.querySelector('[role="menuitem"]') && [...m.querySelectorAll('[data-group]')].map(g => g.dataset.group).join() === 'usual,room,guild' && /ROOM/.test(m.querySelector('[data-group="room"]').textContent) && author(w, '$q1').getAttribute('aria-expanded') === 'true');
  check('M10: moderation rows are in the danger tone, never teal', [...m.querySelectorAll('[data-act^="room-"], [data-act="guild-kick"]')].every(r => r.querySelector('.sui-text-label').classList.contains('sui-text-destructive') && !r.querySelector('.sui-text-primary')));
  key(w, d.activeElement, 'ArrowDown');
  check('M10: the arrow keys walk it', d.activeElement && d.activeElement.dataset.act === 'profile', d.activeElement && d.activeElement.dataset.act);
  key(w, d.activeElement, 'Escape'); await settle(w, 30);
  check('M10: Escape closes it and gives the keys back to the name', !d.querySelector('[data-person-menu]') && d.activeElement === author(w, '$q1') && author(w, '$q1').getAttribute('aria-expanded') === 'false');
  m = await menuOf(w, author(w, '$q1'));
  w.document.body.dispatchEvent(new w.MouseEvent('mousedown', { bubbles: true })); await settle(w, 30);
  check('M10: a press outside closes it', !d.querySelector('[data-person-menu]'));
  m = await menuOf(w, author(w, '$q1'));
  await click(w, m.querySelector('[data-act="dm"]'), 200);
  check('M10: DM opens (or makes, on the first message) the direct conversation in this window', w.location.hash === '#comms/dm/1-61' && !d.querySelector('[data-person-menu]'), w.location.hash);
  await go(w, room('quiet'), 300);
  m = await menuOf(w, author(w, '$q1'));
  await click(w, m.querySelector('[data-act="room-kick"]'), 150);
  let tk = d.querySelector('.sx-ticket');
  check('M10: KICK is a confirm step (a ticket naming who and where, with a reason)', !!tk && /KICK TERN/.test(tk.textContent) && /QUIET WATCH/.test(tk.textContent) && !!tk.querySelector('input') && !calls(w, 'matrix_membership').length, tk && tk.textContent);
  type(w, tk.querySelector('input'), 'spam');
  await click(w, [...tk.querySelectorAll('a.sui-screen-btn')].find(a => a.textContent === 'KICK'), 200);
  const mm = last(w, 'matrix_membership');
  check('M10: …and kicks through the room\'s own act, with the reason', !!mm && mm.args.action === 'kick' && mm.args.userId === '@1-61:' + HS && mm.args.reason === 'spam' && mm.args.expectedActor === ME, JSON.stringify(mm && mm.args));
  await click(w, [...d.querySelectorAll('.sx-ticket a.sui-screen-btn')].find(a => /DONE|CLOSE/.test(a.textContent)) || d.body, 60);
  /* Ilex: your equal in the room (50), over you in the guild (rank 1). */
  w = await open({ hash: room('quiet'), fix: Object.assign({}, REAL, { matrix_timeline: a => ({ room: w0q(), messages: [M_ILEX], seen: null }) }), ms: 300 });
  m = await menuOf(w, w.document.querySelector('[data-event="$i1"] a.ms-author'));
  check('M10: Ilex (beside you in the room, over you in the guild): the usual only (her card names no fleet: that row is left out)', acts(m) === 'dm profile planet send', acts(m));
  /* Sable: another guild → INVITE (an officer). */
  w = await open({ hash: room('quiet'), fix: Object.assign({}, REAL, { matrix_timeline: a => ({ room: w0q(), messages: [M_SABLE], seen: null }) }), ms: 300 });
  m = await menuOf(w, w.document.querySelector('[data-event="$s1"] a.ms-author'));
  check('M10: Sable (another guild, under you in the room; her card names no planet or fleet): ROOM KICK · BAN, GUILD INVITE, plain (not danger, not teal)', acts(m) === 'dm profile send room-kick room-ban guild-invite' && m.querySelector('[data-act="guild-invite"] .sui-text-label').classList.contains('sui-text-hint'), acts(m));
  await click(w, m.querySelector('[data-act="guild-invite"]'), 200);
  check('M10: INVITE opens the Console\'s guild invite ticket here', /INVITE SABLE/.test((w.document.querySelector('.sx-ticket') || {}).textContent || ''), (w.document.querySelector('.sx-ticket') || {}).textContent);
  /* A plain member: no moderation at all. */
  w = await open({ hash: room('quiet'), fix: Object.assign({}, REAL, { real_role: 'member' }), ms: 300 });
  m = await menuOf(w, author(w, '$q1'));
  check('M10: a plain member sees the usual only', acts(m) === 'dm profile planet fleet send', acts(m));
  /* A room moderator who holds no guild office. */
  w = await open({ hash: room('quiet'), fix: Object.assign({}, REAL, { real_role: 'mod' }), ms: 300 });
  m = await menuOf(w, author(w, '$q1'));
  check('M10: a room moderator: ROOM KICK · BAN, no guild acts', acts(m) === 'dm profile planet fleet send room-kick room-ban', acts(m));
  /* A guild officer who holds no room power. */
  w = await open({ hash: room('quiet'), fix: Object.assign({}, REAL, { real_role: 'officer' }), ms: 300 });
  m = await menuOf(w, author(w, '$q1'));
  check('M10: a guild officer: GUILD KICK, no room acts', acts(m) === 'dm profile planet fleet send guild-kick', acts(m));
  await click(w, m.querySelector('[data-act="guild-kick"]'), 200);
  tk = w.document.querySelector('.sx-ticket');
  check('M10: guild KICK is a confirm step (REMOVE … FROM THE GUILD, the guild\'s own act previewed)', !!tk && /REMOVE TERN FROM THE GUILD/.test(tk.textContent) && last(w, 'terminal_guild_admin_preview').args.action === 'kick' && !calls(w, 'terminal_guild_admin').length, tk && tk.textContent);
  await click(w, [...tk.querySelectorAll('a.sui-screen-btn')].find(a => a.textContent === 'REMOVE'), 250);
  check('M10: …signed in place as the Guild room signs it', last(w, 'terminal_guild_admin') && last(w, 'terminal_guild_admin').args.action === 'kick' && last(w, 'terminal_guild_admin').args.args.player === '1-61');
  /* Yourself. */
  w = await open({ hash: room('guild'), fix: REAL, ms: 300 });
  m = await menuOf(w, w.document.querySelector('[data-event="$g3"] a.ms-author'));
  check('M10: your own name: PROFILE · PLANET · FLEET only', acts(m) === 'profile planet fleet', acts(m));
  /* The face beside a name and a name in the people list open it too. */
  w = await open({ hash: room('quiet'), fix: REAL, ms: 300 });
  m = await menuOf(w, w.document.querySelector('[data-event="$q1"] .ms-gut a[data-dossier]'));
  check('M10: the face beside the name opens the same menu', !!m && m.dataset.personMenu === '1-61');
  const nick = [...w.document.querySelectorAll('.mw-ctx .mw-nick a[data-dossier]')].find(a => a.dataset.dossier === '1-61' && a.classList.contains('ms-wrap'));
  m = nick ? await menuOf(w, nick) : null;
  check('M10: a name in the people list opens it too', !!m && m.dataset.personMenu === '1-61', nick ? acts(m) : 'no nick');
}

/* ── Chat round 2 (B/C) on the owner's account ─────────────────────────────────────────────────────────────────────
   C: the bottom of the owner's DM showed "YOU 17:25" over nothing. A message that was only a structs.app link with no
   battle card had its link cut away as the card's (clean()), leaving an empty body under the author; a whitespace body
   did the same. B: MODERATE in the palette only with the power (room kick/ban by the room's levels, guild invite and
   kick by your guild's levers), each a confirm ticket. */
{
  const LINK = { event_id: '$l1', sender: ME, sender_name: 'Marrow', body: 'https://structs.app/player/1-194', kind: 'text', self: true, ts: Date.now() - 30000, player_id: '1-194' };
  const BLANK = { event_id: '$l2', sender: ME, sender_name: 'Marrow', body: '   ', kind: 'text', self: true, ts: Date.now() - 20000, player_id: '1-194' };
  let w = await open({ hash: room('quiet'), fix: Object.assign({}, REAL, { matrix_timeline: a => ({ room: w0q(), messages: [M_ILEX, LINK, BLANK], seen: null }) }), ms: 300 });
  const body = ev => words(w.document.querySelector('[data-event="' + ev + '"] .ms-text'));
  check('C: a message that is only a structs.app link (no battle card) shows its link, not an author over nothing', /^MARROW ?\d\d:\d\d ?https:\/\/structs\.app\/player\/1-194/.test(body('$l1')), body('$l1'));
  check('C: a message with nothing to draw says NO TEXT under its author, never a bare author line', /NO TEXT$/.test(body('$l2')) || /NO TEXT$/.test(words(w.document.querySelector('[data-event="$l2"]'))), words(w.document.querySelector('[data-event="$l2"]')));
  const palOf = async (role) => {
    w = await open({ hash: room('quiet'), fix: Object.assign({}, REAL, role ? { real_role: role } : {}), ms: 300 });
    type(w, line(w), '/'); await settle(w, 250);
    return [...w.document.querySelectorAll('#workspace .ms-pal .ms-cmd')].map(a => a.dataset.cmd).filter(c => ['/kick', '/ban', '/invite', '/gkick'].includes(c)).join(' ');
  };
  check('B: MODERATE for a room moderator and guild officer: room kick/ban and guild invite/kick', await palOf(null) === '/kick /ban /invite /gkick', await palOf(null));
  check('B: …a plain member: none', await palOf('member') === '');
  check('B: …a room moderator only: room kick/ban', await palOf('mod') === '/kick /ban');
  check('B: …a guild officer only: guild invite/kick', await palOf('officer') === '/invite /gkick');
  await say(w, line(w), '/kick tern', 250);
  check('B: a command the palette does not offer here is refused in one line (nothing opened)', !w.document.querySelector('.sx-ticket') && /\/KICK does not work here\./i.test(text(w)), text(w).slice(-160));
  await say(w, line(w), '/invite sable', 300);
  let tk = w.document.querySelector('.sx-ticket');
  check('B /invite: the guild invite ticket for them (previewed, nothing signed)', !!tk && /INVITE SABLE/.test(tk.textContent) && !calls(w, 'terminal_guild_admin').length, tk && tk.textContent);
  await click(w, [...tk.querySelectorAll('a')].find(a => a.textContent.trim() === 'CANCEL'), 80);
  await say(w, line(w), '/gkick tern', 300);
  tk = w.document.querySelector('.sx-ticket');
  check('B /gkick: the guild\'s REMOVE ticket for them', !!tk && /REMOVE TERN FROM THE GUILD/.test(tk.textContent) && !calls(w, 'terminal_guild_admin').length, tk && tk.textContent);
  w = await open({ hash: room('quiet'), fix: REAL, ms: 300 });
  await say(w, line(w), '/ban tern being loud', 300);
  tk = w.document.querySelector('.sx-ticket');
  check('B /ban: the room\'s BAN ticket, the reason typed already in it', !!tk && /BAN TERN/.test(tk.textContent) && tk.querySelector('input[aria-label="Reason"]').value === 'being loud' && !calls(w, 'matrix_membership').length, tk && tk.textContent);
}

done();
