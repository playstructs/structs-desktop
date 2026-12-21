// The Messages window, direction C · Focus (2026-12-21; .claude/canvas-desktop-sui/CHAT_C_BUILD.md Phase 2): the live raid
// pinned over the log, the rally as a sign-up sheet, play lines, TELL #ROOM, one power path, the slide-over, the
// sidebar's fixed groups and stable order, the window opening on a raid on you, a DM opened from a name. Drawn on the
// busy raid scene (`w_scene`: Kestrel raids Dockside, Tern rallies, Saltmarsh is the counter-raid, Larch is short 20W)
// and the quiet scene (`quiet_scene`). The frame and the older rounds are sx-messages-window / sx-messages-r3.
// Run from the repo root: node scripts/harness-tests/sx-messages-focus.test.mjs
import { JSDOM } from './node_modules/jsdom/lib/api.js';
import { readFileSync } from 'node:fs';
import { check, done, settle } from './_sx.mjs';

const read = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const PAGE = read('frontend/console/messages.html');
const SCRIPTS = [...PAGE.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]).map(s => (s.startsWith('../') ? 'frontend/' + s.slice(3) : 'frontend/console/' + s));
const BODY = /<body([^>]*)>/.exec(PAGE)[1];
const HS = 'matrix.oh.test', rid = n => '!' + n + ':' + HS, enc = encodeURIComponent;
async function win({ hash = '#comms', fix = {}, ms = 350, wide = 1920 } = {}) {
  const dom = new JSDOM('<!doctype html><body' + BODY + '><div id="sx-root"></div></body>', { url: 'https://app.test/console/messages.html' + hash, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  /* (The window's width: under 1500 the pinned raid starts folded.) */
  Object.defineProperty(w, 'innerWidth', { configurable: true, get: () => wide });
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
const click = async (w, node, ms = 120) => { node.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); await settle(w, ms); };
const room = (name, tail) => '#comms/0-1/' + enc(rid(name)) + (tail || '');
const W = { w_scene: true }, Q = { quiet_scene: true };

/* ── Opening: a live raid on you comes first ─────────────────────────────── */
{
  const w = await win({ fix: W, ms: 450 });
  check('the window opens on the guild\'s own room while a raid is on you (the room that named you waits)', $(w, '.mw-list [data-room="' + rid('guild') + '"]').getAttribute('aria-current') === 'true' && !!$(w, '.mw-talk [data-pin="2-223"]'), w.location.hash);
  const q = await win({ fix: Q, ms: 450 });
  check('…with nothing urgent a cold open lands in the guild\'s own room; the DM that named you keeps its @ (rail and list)', $(q, '.mw-list [data-room="' + rid('guild') + '"]').getAttribute('aria-current') === 'true' && words($(q, '.mw-list [data-room="' + rid('tern') + '"] .mw-unread-n')) === '@1' && /@1/.test(words($(q, '.mw-guilds [data-rail="dm"]'))), q.location.hash);
}

/* ── The pinned raid ─────────────────────────────────────────────────────── */
{
  const w = await win({ hash: room('guild'), fix: W, ms: 450 });
  const pin = $(w, '.mw-talk .mw-pinslot [data-pin="2-223"]');
  check('pinned at the top of the log, over it (not in the log\'s scroll): RAID ON DOCKSIDE · SHIELD DOWN', !!pin && !pin.closest('[role="log"]') && /^RAID ON DOCKSIDE ?· SHIELD DOWN/.test(words(pin.querySelector('.mw-pin-top'))) && pin.getAttribute('role') === 'alert', pin && words(pin));
  check('…its clock is the raider\'s proof at his rate (mcp_raid_race), counting down', /^3:1[0-2] LEFT$/.test(words(pin.querySelector('.mw-pin-clock'))) && calls(w, 'mcp_raid_race').some(c => c.args.planetId === '2-223') && /Their raid proof lands in about/.test(pin.querySelector('.mw-pin-clock').title), words(pin.querySelector('.mw-pin-clock')));
  check('…the two sides face to face: the raider in red and his fleet (mcp_raid_state\'s snapshot); the defending side is the owner\'s own fleet — YOUR FLEET AWAY (yellow), never guild-mates "defending"', /KESTREL ?3 STARFIGHTERS · AIR/.test(words(pin.querySelector('.mw-pin-sides'))) && /YOUR FLEET ?AWAY · ASHFALL/.test(words(pin.querySelector('.mw-pin-sides'))) && !/DEFENDING/.test(words(pin)) && !!pin.querySelector('.mw-pin-def .sui-text-warning') && calls(w, 'mcp_raid_state').some(c => c.args.planetId === '2-223') && !!pin.querySelector('.mw-pin-sides .sui-text-destructive'), words(pin.querySelector('.mw-pin-sides')));
  check('…the rally: 9 answered, the counter-raid on SALTMARSH (red) open, SEE RALLY', /^RALLY · 9 ANSWERED · COUNTER-RAID ON ?SALTMARSH ?OPEN ?SEE RALLY$/.test(words(pin.querySelector('.mw-pin-rally'))), words(pin.querySelector('.mw-pin-rally')));
  const outlined = $$(w, '.mw-talk a.sui-screen-btn').filter(b => !b.closest('.ms-bar'));
  check('…RESPOND is the one outlined button besides SEND; it blinks when it first appears', outlined.length === 1 && !!pin.querySelector('a.sui-screen-btn[data-respond="2-223"]') && pin.classList.contains('mw-blink'), outlined.map(b => b.className + ':' + words(b)).join(','));
  await click(w, pin.querySelector('.mw-pin-fold'), 60);
  const p2 = $(w, '[data-pin="2-223"]');
  check('the chevron folds it to its one line (and back)', !p2.querySelector('.mw-pin-sides') && !p2.querySelector('.mw-pin-rally') && p2.querySelector('.mw-pin-fold').getAttribute('aria-expanded') === 'false');
  await click(w, p2.querySelector('.mw-pin-fold'), 60);
  check('…unfolded again', !!$(w, '[data-pin="2-223"] .mw-pin-sides'));
  await click(w, $(w, '[data-pin="2-223"] [data-see-rally]'), 60);
  check('SEE RALLY brings the log to the rally under Tern\'s call (in this room)', $(w, '.mw-talk [role="log"] [data-event="$wr1"]').classList.contains('ms-new'));
  const n = await win({ hash: room('guild'), fix: W, ms: 450, wide: 1024 });
  const pn = $(n, '.mw-pin[data-pin="2-223"]');
  check('below 1500 wide the pinned raid starts folded to its one line — RAID ON DOCKSIDE · KESTREL · N:NN LEFT · RESPOND ▾, blinking on arrival like the open one', !!pn && pn.classList.contains('mw-pin-folded') && !pn.querySelector('.mw-pin-sides') && /^RAID ON DOCKSIDE ?· KESTREL ?3:1\d LEFT ?RESPOND$/.test(words(pn)) && pn.classList.contains('mw-blink'), pn && words(pn));
  await click(n, pn.querySelector('.mw-pin-fold'), 60);
  check('…opened, it keeps open (the reader chose it)', !!$(n, '[data-pin="2-223"] .mw-pin-sides') && !$(n, '.mw-pin[data-pin="2-223"]').classList.contains('mw-pin-folded'));
  const d = await win({ hash: room('kestrel'), fix: W, ms: 450 });
  check('a raid on you is pinned in every conversation: Kestrel\'s DM too', !!$(d, '.mw-talk [data-pin="2-223"]') && /RAID ON DOCKSIDE/.test(words($(d, '[data-pin="2-223"]'))));
  check('…in the list, a raided planet of yours is our trouble (RAID in yellow); our own raid on theirs is not', !$(w, '.mw-list [data-room="' + rid('ash') + '"] .mw-raid-n'));
  check('object rooms in the list say the planet\'s name only (ASHFALL; the chain id on the title)', words($(w, '.mw-list [data-room="' + rid('ash') + '"] .mw-name')) === 'ASHFALL' && /2-8812/.test($(w, '.mw-list [data-room="' + rid('ash') + '"] .mw-name').title));
  check('while a raid is on you an old result waits (the live raid has the height); the TELL of an act still shows', !$(w, '.mw-talk .ms-share .cc-share'));
}

/* ── The rally as a sign-up sheet, CLAIM, TELL ───────────────────────────── */
{
  const w = await win({ hash: room('guild'), fix: W, ms: 450 });
  const msg = $(w, '.mw-talk [data-event="$wr1"]'), sheet = msg && msg.querySelector('[data-rally="$wr1"]');
  check('the rally is a sign-up sheet under its caller\'s words: RALLY · DEFEND DOCKSIDE, BY TERN, the raid named as everywhere', !!sheet && /On it\. Everyone in, Kestrel's fleet is all air\./.test(words(msg)) && /^RALLY · DEFEND DOCKSIDE ?BY TERN/.test(words(sheet.querySelector('.cc-sheet-head'))) && /RAID ON DOCKSIDE ?KESTREL ?3:1\d LEFT/.test(words(sheet.querySelector('.cc-sheet-sub'))), sheet && words(sheet));
  const rows = sheet ? [...sheet.querySelectorAll('.cc-sheet-r')].map(r => words(r)) : [];
  check('…one row per answer the guild can give: COUNTER (SALTMARSH OPEN · CLAIM), HASH (3 · WILL HASH — a pledge until the counter is held · JOIN), WATCH; no DEFEND (only the owner\'s fleet defends); CAN\'T and 9 ANSWERED at its foot', /^COUNTER ?SALTMARSH ?OPEN ?CLAIM \| HASH ?3 ?WILL HASH ?JOIN \| WATCH ?WATCH$/.test(rows.join(' | ')) && !sheet.querySelector('[data-answer=":defending:"]'), rows.join(' | '));
  check('…faces under each answer, and the foot', sheet.querySelectorAll('[data-answer=":contributing:"] .cc-facebox').length === 3 && /^9 ANSWERED ?CAN'T$/.test(words(sheet.querySelector('.cc-sheet-foot'))));
  await click(w, sheet.querySelector('[data-act="claim"]'), 60);
  const s2 = $(w, '[data-rally="$wr1"]');
  check('CLAIM is one light confirm on a full-width line of its own under the row (what it means · CLAIM IT · CANCEL), never over the name; no modal', /^RESERVES THE COUNTER-RAID FOR YOU ?CLAIM IT ?· ?CANCEL$/.test(words(s2.querySelector('.cc-sheet-confirm[data-confirm="claim"]'))) && /^COUNTER ?SALTMARSH ?OPEN$/.test(words(s2.querySelector('[data-answer=":raiding:"]'))) && !$(w, '.sx-ticket') && !calls(w, 'mcp_rally_claim').length);
  await click(w, s2.querySelector('[data-act="claim-yes"]'), 400);
  check('CLAIM IT claims the slot (a guild message: mcp_rally_claim, nothing signed)', calls(w, 'mcp_rally_claim').length === 1 && last(w, 'mcp_rally_claim').args.release === false && !$(w, '.sx-ticket'));
  const tell = $(w, '.mw-talk .ms-share .ms-tell');
  check('…and TELL #ROOM is offered above the line, drawn as it will land: MARROW (teal) CLAIMED SALTMARSH (red) · COUNTER-RAID — nothing posted yet', !!tell && /^MARROW ?CLAIMED ?SALTMARSH ?· COUNTER-RAID/.test(words(tell.querySelector('.cc-share-words'))) && /TELL #ORBITAL HYDRO/.test(words(tell)) && !calls(w, 'matrix_send').length && !!tell.querySelector('.sui-text-primary') && !!tell.querySelector('.sui-text-destructive'), tell && words(tell));
  await settle(w, 300);
  const s3 = $(w, '[data-rally="$wr1"]');
  check('…the COUNTER row is yours now: your face and name in teal, LAUNCH', !!s3 && s3.querySelector('[data-answer=":raiding:"]').classList.contains('cc-me') && /MARROW ?LAUNCH/.test(words(s3.querySelector('[data-answer=":raiding:"]'))), s3 && words(s3));
  check('…the pinned raid says it too: SALTMARSH YOURS · LAUNCH', /SALTMARSH ?YOURS ?LAUNCH$/.test(words($(w, '[data-pin="2-223"] .mw-pin-rally'))), words($(w, '[data-pin="2-223"] .mw-pin-rally')));
  check('…once the counter-raid is held the pledge becomes the work: PIKE, SABLE, WREN ARE HASHING THE PROOF ON SALTMARSH', $$(w, '.mw-talk [role="log"] .ms-play').some(p => /^PIKE, SABLE, WREN ARE HASHING THE PROOF ON SALTMARSH/.test(words(p))));
  await click(w, $(w, '[data-pin="2-223"] [data-launch]'), 120);
  const lc = $(w, '[data-rally="$wr1"] .cc-sheet-confirm[data-confirm="launch"]');
  check('both LAUNCH buttons go through one guard: the pinned raid\'s LAUNCH opens the sheet\'s confirm (DOCKSIDE IS UNDER RAID · YOUR FLEET LEAVES IT · LAUNCH ANYWAY · CANCEL) on its own line', !!lc && /^DOCKSIDE IS UNDER RAID · YOUR FLEET LEAVES IT ?LAUNCH ANYWAY ?· ?CANCEL$/.test(words(lc)) && !$(w, '.sx-ticket'), lc && words(lc));
  await click(w, lc.querySelector('[data-act="launch-no"]'), 80);
  check('…CANCEL lets it go', !$(w, '[data-rally="$wr1"] .cc-sheet-confirm'));
  await click(w, tell.querySelector('[data-act="tell"]'), 250);
  const sent = last(w, 'matrix_send');
  check('TELL posts the play line as an emote under your name (every client reads "* Marrow claimed …"), and the strip goes', !!sent && sent.args.msgtype === 'm.emote' && /^claimed SALTMARSH · counter-raid$/.test(sent.args.body) && !$(w, '.mw-talk .ms-tell'), sent && JSON.stringify(sent.args));
  check('…it lands in the log as a play line (no author line over it)', $$(w, '.mw-talk [role="log"] .ms-play').some(p => /MARROW ?claimed SALTMARSH/i.test(words(p))));
  /* ✕ lets an offer go: nothing posts */
  const v = await win({ hash: room('guild'), fix: W, ms: 450 });
  await click(v, $(v, '[data-pin="2-223"] [data-respond]'), 80);
  check('RESPOND offers TELL too; ✕ lets it go and nothing posts', !!$(v, '.ms-tell'));
  await click(v, $(v, '.ms-tell [data-act="dismiss"]'), 80);
  check('…gone, nothing sent', !$(v, '.ms-tell') && !calls(v, 'matrix_send').length);
}

/* ── Play lines; one power path ──────────────────────────────────────────── */
{
  const w = await win({ hash: room('guild'), fix: W, ms: 450 });
  const plays = $$(w, '.mw-talk [role="log"] .ms-play').map(words);
  check('play lines from what the app knows: the rally\'s answers under it, one line per kind with its time — PIKE, SABLE, WREN WILL HASH THE PROOF ON SALTMARSH (a pledge: nobody holds the counter-raid yet); no "defending" line', plays.some(p => /^PIKE, SABLE, WREN WILL HASH THE PROOF ON SALTMARSH \d\d:\d\d$/.test(p)) && !plays.some(p => /DEFENDING/.test(p)), plays.join(' | '));
  check('…every play line carries its time', $$(w, '.mw-talk [role="log"] .ms-play').every(p => /\d\d:\d\d/.test(words(p))), plays.join(' | '));
  const order = $$(w, '.mw-talk [role="log"] > *').map(n => n.dataset.event || '');
  check('…in order right after the rally, one run with no faces', order.indexOf('$wr1') > -1 && order[order.indexOf('$wr1') + 1].startsWith('~play:$wr1') && !$(w, '.mw-talk .ms-play .pp'), order.join(' '));
  const ask = $(w, '.mw-talk [data-ask="$ask2"]');
  check('an ask for power is a play line: LARCH IS SHORT 20W, the time, ADD 20W (the same answerable ask /power posts)', !!ask && /^LARCH IS SHORT 20W \d\d:\d\d ADD 20W$/.test(words(ask)) && !!ask.querySelector('[data-act="add-power"]'), ask && words(ask));
  let got = null; w.NeedsView.addPower = row => { got = row; return Promise.resolve(true); };
  await click(w, ask.querySelector('[data-act="add-power"]'), 150);
  check('…ADD opens the same prefilled ADD POWER ticket (Needs you\'s), and once signed TELL offers COVERED LARCH · 20W', !!got && got.plan.args.ask_event === '$ask2' && got.plan.args.short_mw === 20000 && /^MARROW ?COVERED ?LARCH ?· 20W/.test(words($(w, '.ms-tell .cc-share-words'))), words($(w, '.ms-share')));
  await click(w, $(w, '.mw-head [aria-label="Ping"]'), 150);
  const tile = $(w, '[data-ping-form] [data-ping-kind="need_power"]');
  await click(w, tile, 80);
  await click(w, $(w, '[data-ping-form] [data-ping-send]'), 300);
  check('one power path: PING · NEED POWER posts the same ask as /power (its ticket), never a ping nobody can answer', !calls(w, 'matrix_ping_post').length && calls(w, 'mcp_power_ask_preview').length >= 1 && !$(w, '[data-ping-form]'), JSON.stringify(calls(w, 'mcp_power_ask_preview').length));
}

/* ── One way to answer; the rail's door; raid-first on any entry ─────────── */
{
  const w = await win({ hash: room('guild'), fix: W, ms: 450 });
  await click(w, $(w, '.mw-head .mw-act-fold'), 250);
  const see = $(w, '.mw-ctx [data-now="rally"] .cc-side-verb');
  check('NOW\'s rally row offers SEE RALLY (the old ANSWER modal is gone from this window)', !!see && words(see) === 'SEE RALLY', see && words(see));
  await click(w, see, 150);
  check('…SEE RALLY closes the slide-over and brings the log to the sheet', !$(w, '#workspace').classList.contains('mw-over') && $(w, '.mw-talk [data-event="$wr1"]').classList.contains('ms-new') && !$(w, '.sx-ticket'));
  w.location.hash = room('sable'); await settle(w, 300);
  await click(w, $(w, '.mw-guilds [data-rail="guild"]'), 300);
  check('the rail\'s guild door opens the guild\'s room even from a direct conversation', decodeURIComponent(w.location.hash) === '#comms/0-1/' + rid('guild'), w.location.hash);
  w.location.hash = room('tern'); await settle(w, 300);
  w.location.hash = '#comms'; await settle(w, 350);
  check('re-entering by a bare #comms honours a raid on you whatever part of the list was picked', $(w, '.mw-list [data-room="' + rid('guild') + '"]').getAttribute('aria-current') === 'true', w.location.hash);
}

/* ── The slide-over: PEOPLE in a room, PROFILE in a DM ───────────────────── */
{
  const w = await win({ hash: room('kestrel'), fix: W, ms: 450 });
  await click(w, $(w, '.mw-head .mw-act-fold'), 300);
  const ctx = $(w, '.mw-ctx');
  check('PROFILE opens their card over the conversation: PROFILE (their full profile) · ✕, the card, BETWEEN YOU, then their acts', $(w, '#workspace').classList.contains('mw-over') && /^PROFILE/.test(words(ctx.querySelector('.mw-layer-head'))) && !!ctx.querySelector('.ms-who') && !!ctx.querySelector('[data-between] ~ .ms-do'), words(ctx).slice(0, 160));
  check('…their one act as a rival: their home by name — SALTMARSH / HOME · SHIELD DOWN, RAID (its shield is down)', /^SALTMARSH ?HOME ?· SHIELD DOWN ?RAID$/.test(words(ctx.querySelector('[data-home="2-9040"] .mw-homechip'))) && !!ctx.querySelector('[data-home="2-9040"] .mw-tint.mw-riv'), ctx.querySelector('[data-home]') ? words(ctx.querySelector('[data-home]')) : 'none');
  const lastRow = ctx.querySelector('[data-between] [data-last]');
  check('…BETWEEN YOU: LAST … how long ago on one line, then the raid by its planet\'s NAME with its outcome coloured (never an id)', /^LAST ?\d+ (S|MIN|H|D)[^]*AGO ?VIEW$/.test(words(lastRow.firstChild)) && /^RAID ON ASHFALL ?YOUR RAID$/.test(words(lastRow.lastChild)) && !/2-8812/.test(words(ctx)) && !!lastRow.querySelector('.mw-verb.sui-text-primary'), words(ctx.querySelector('[data-between]')));
  await click(w, ctx.querySelector('.mw-layer-head a[aria-label="Close the profile"]'), 60);
  check('✕ closes it', !$(w, '#workspace').classList.contains('mw-over'));
}

/* ── The sidebar; a DM from a name ───────────────────────────────────────── */
{
  const w = await win({ hash: room('guild'), fix: W, ms: 450 });
  const order0 = $$(w, '.mw-list [data-room]').map(a => a.dataset.room);
  check('the guild\'s head: its name · how many are here · in all', /^ORBITAL HYDRO ?8 HERE · 5,078 IN ALL$/.test(words($(w, '.mw-ghead'))), words($(w, '.mw-ghead')));
  w.location.hash = room('cluster'); await settle(w, 300);
  const order1 = $$(w, '.mw-list [data-room]').map(a => a.dataset.room);
  check('reading a room never reorders the list under the cursor (rooms and objects by name, people by who spoke last)', order0.join() === order1.join() && !$(w, '.mw-list [data-room="' + rid('cluster') + '"] .mw-unread-n'), order0.join() + ' / ' + order1.join());
  check('you at the foot: your face and name, SPEAK AS opening over it', $(w, '.mw-list-body').lastElementChild.classList.contains('mw-me') && $(w, '.mw-list-body').lastElementChild.previousElementSibling.dataset.speakMenu === '1');
  w.location.hash = '#comms/dm/1-5102'; await settle(w, 350);
  check('a DM opened from a name says that name (LARCH), never the bare id', /^LARCH$/.test(words($(w, '.mw-head [data-head]'))) && /LARCH/.test(w.document.title), words($(w, '.mw-head [data-head]')));
  const f = $(w, '[data-find]');
  await click(w, f, 80);
  check('FIND OR START opens the quick switcher (⌘K)', !!$(w, '[data-switcher]'));
}

/* ── The quiet screen ────────────────────────────────────────────────────── */
{
  const w = await win({ hash: room('guild'), fix: Q, ms: 450 });
  check('nothing live: no pinned raid; the room\'s newest pinned message stands in the slot (PINNED · its words · who · GO)', !$(w, '[data-pin]') && /^PINNED ?Drill at 20:00 on the water wing\. Bring subs\. ?TERN ?GO$/.test(words($(w, '.mw-pinslot .mw-pinned'))), words($(w, '.mw-pinslot')));
  check('…one person joining is a play line (LARCH JOINED · the time)', $$(w, '.mw-talk .ms-play[data-play="join"]').some(p => /^LARCH JOINED \d\d:\d\d$/.test(words(p))));
  check('…your own line says your name in teal', /^MARROW/.test(words($(w, '[data-event="$qs7"] .ms-head'))) && !!$(w, '[data-event="$qs7"] .ms-head .sui-text-primary'));
  check('…no outlined button but SEND', !$$(w, '.mw-talk a.sui-screen-btn').some(b => !b.closest('.ms-bar')));
}

/* ── The inventory gate is a committed probe ─────────────────────────────── */
{
  const probe = read('scripts/messages-inventory.js');
  check('the inventory gate\'s probe is committed (styles ≤ 4, spacing ⊂ 4·8·12·16·24, frame depth ≤ 2, coloured runs ≤ 15 on the quiet screen)', /styleCount <= 4/.test(probe) && /const SPACING = \[0, 4, 8, 12, 16, 24\]/.test(probe) && /out\.depth <= 2/.test(probe) && /out\.coloured <= 15/.test(probe) && /window\.MessagesInventory = \{ run \}/.test(probe));
}

done();
