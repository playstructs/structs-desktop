// The Messages window while something is happening (frontend/console/tel-live.js, tel-cards.js, tel-log.js): the raid
// bulletin over every conversation (PRIORITY COMMUNICATION, folded to one line in a small window), RESPOND, the rally as
// a sign-up sheet with CLAIM and LAUNCH, the play lines ("// …"), TELL #CHANNEL, one path for power, the window opening
// on the raid that is on you; and the quiet scene, where none of it is drawn. On the busy raid scene (`w_scene`: Kestrel
// raids Dockside, Tern rallies, Saltmarsh is the counter-raid, Larch is short 20W) and the quiet one (`quiet_scene`).
// The frame, the list and the routes are sx-messages-window; the conversation is sx-messages.
// Run from the repo root: node scripts/harness-tests/sx-messages-focus.test.mjs
import { bootWindow, check, done, settle } from './_sx.mjs';

const HS = 'matrix.oh.test', rid = n => '!' + n + ':' + HS, enc = encodeURIComponent;
/* size: at 1920 × 1080 the bulletin starts open and the side screen stands beside the conversation; at 1024 × 768 the
   bulletin starts folded and the side screen lies over it. */
const win = ({ size = [1920, 1080], ms = 450, before = null, ...o } = {}) => bootWindow({ ms, ...o, before: w => {
  Object.defineProperty(w, 'innerWidth', { configurable: true, get: () => size[0] });
  Object.defineProperty(w, 'innerHeight', { configurable: true, get: () => size[1] });
  if (!w.CSS) w.CSS = { escape: s => String(s).replace(/[^\w-]/g, c => '\\' + c) }; /* (jsdom has none) */
  if (before) before(w);
} });
const $ = (w, s) => w.document.querySelector(s), $$ = (w, s) => [...w.document.querySelectorAll(s)];
const words = n => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');
const calls = (w, c) => w.__CALLS__.filter(x => x.command === c), last = (w, c) => calls(w, c).pop();
/* (A press takes the focus to what was pressed, as in a browser.) */
const click = async (w, node, ms = 120) => { if (node.tabIndex >= 0) node.focus(); node.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); await settle(w, ms); };
const go = async (w, hash, ms = 350) => { w.location.hash = hash; await settle(w, ms); };
const room = name => '#comms/0-1/' + enc(rid(name)), at = w => decodeURIComponent(w.location.hash);
const W = { w_scene: true }, Q = { quiet_scene: true };
const row = (w, n) => $(w, '.tel-side [data-room="' + rid(n) + '"]');
const pin = w => $(w, '.tel-main > .tel-pins > .tel-pin'), pinAct = (w, a) => $(w, '.tel-main > .tel-pins [data-act="' + a + '"]');
const sheet = w => $(w, '.tel-log [data-rally="$wr1"]'), sheetAct = (w, a) => $(w, '.tel-log [data-rally="$wr1"] [data-act="' + a + '"]');
/* The sheet's lines, by their labels: each is label · who · act. */
const lines = w => { const k = [...sheet(w).querySelector('.tel-sheet').children], out = {}; for (let i = 0; i < k.length; i += 3) out[words(k[i])] = { mid: k[i + 1], act: k[i + 2] }; return out; };
const plays = w => $$(w, '.tel-log .tel-play'), said = w => plays(w).map(words), offer = w => $(w, '.tel-main .tel-tell');
const tickets = w => $$(w, '#sx-root .sx-float');

/* ── Opening: a live raid on you comes first ─────────────────────────────── */
{
  const w = await win({ fix: W });
  check('the window opens on the guild\'s own channel while a raid is on you (the line that named you waits)', row(w, 'guild').getAttribute('aria-current') === 'true' && !!pin(w) && words(row(w, 'tern').querySelector('.tel-count')) === '@', at(w));
  const q = await win({ fix: Q });
  check('…with nothing urgent a cold open lands there too; the line that named you keeps its @, on the list and on the rail', row(q, 'guild').getAttribute('aria-current') === 'true' && words(row(q, 'tern').querySelector('.tel-count')) === '@' && /^@/.test(words($(q, '.tel-railbar [data-scope="dm"]'))), at(q));
  await go(w, room('tern')); await go(w, '#comms');
  check('coming back by a bare #comms honours the raid, whatever was open', row(w, 'guild').getAttribute('aria-current') === 'true' && words($(w, '.tel-main .tel-tab .tel-title')) === 'ORBITAL HYDRO', at(w));
  await click(w, $(w, '.tel-railbar [data-scope="galaxy"]'), 300); await go(w, '#comms');
  check('…and whichever part of the list was picked', row(w, 'guild') && row(w, 'guild').getAttribute('aria-current') === 'true', at(w));
}

/* ── The bulletin ────────────────────────────────────────────────────────── */
{
  const w = await win({ hash: room('guild'), fix: W });
  const p = pin(w), type = words(p.querySelector('.type'));
  check('the bulletin stands over the log, not in its scroll: PRIORITY COMMUNICATION, an alert named RAID ON DOCKSIDE', !!p && !p.closest('[role="log"]') && !!(p.compareDocumentPosition($(w, '.tel-log')) & 4) && words(p.querySelector('.bar .tel-title')) === 'PRIORITY COMMUNICATION' && p.getAttribute('role') === 'alert' && /^Raid on DOCKSIDE$/i.test(p.getAttribute('aria-label')), words(p));
  check('…its clock is the raider\'s proof at their rate (mcp_raid_race), counting down', /^3:1[0-2]$/.test(words(p.querySelector('[data-clock="2-223"]'))) && calls(w, 'mcp_raid_race').some(c => c.args.planetId === '2-223') && /Their raid proof lands in about/.test(p.querySelector('[data-clock]').title), words(p.querySelector('[data-clock]')));
  { const t0 = words(p.querySelector('[data-clock]')); await settle(w, 1150); check('…it ticks where it stands; the bulletin is not drawn again for it', words(pin(w).querySelector('[data-clock]')) < t0 && pin(w) === p, t0 + ' → ' + words(pin(w).querySelector('[data-clock]'))); }
  check('…it says who, what is raided and with what (mcp_raid_state\'s snapshot), in sentences: the raider red, the planet by its name', /^Kestrel is raiding Dockside, your planet with 3 Starfighters\. The shield is down\./.test(type) && calls(w, 'mcp_raid_state').some(c => c.args.planetId === '2-223') && words(p.querySelector('.type .rival')) === 'Kestrel' && !/\d-\d\d/.test(words(p)), type);
  check('…where your fleet is, never guild-mates "defending" (only the owner\'s fleet can)', /Your fleet is away at Ashfall\./.test(type) && !/defending/i.test(words(p)), type);
  check('…the rally: how many answered, and that the counter-raid is open', /9 answered the rally; the counter-raid on Saltmarsh is open\.$/.test(type), type);
  check('…the raider\'s face, and the planet with its shield light', !!p.querySelector('.tel-face.rival.s96') && !!p.querySelector('.tel-target .tel-planet .light'));
  const keys = $$(w, '.tel-main .tel-key');
  check('RESPOND is the one keycap on the screen and carries its plan; the bulletin blinks as it first appears', keys.length === 1 && keys[0] === pinAct(w, 'respond') && words(keys[0]) === 'RESPOND · DEFEND DOCKSIDE' && keys[0].classList.contains('trouble') && p.classList.contains('tel-blink'), keys.map(words).join(','));
  await click(w, pinAct(w, 'respond'));
  check('…it opens the Console on that raid; nothing is signed or posted by it', last(w, 'open_console_window').args.route === 'war/fights/2-223' && !tickets(w).length && !calls(w, 'matrix_send').length);
  check('…and offers TELL #ORBITAL HYDRO above the line, drawn as it will land', !!offer(w) && /^\/\/ Marrow is responding to the raid on Dockside\. ?TELL #ORBITAL HYDRO/i.test(words(offer(w))), words(offer(w)));
  await click(w, offer(w).querySelector('[aria-label="Let it go"]'), 80);
  check('…✕ lets it go and nothing posts', !offer(w) && !calls(w, 'matrix_send').length);

  await click(w, pinAct(w, 'fold'), 60);
  const one = pin(w);
  check('▴ folds it to one line under the raid\'s own name, its RESPOND still there, the keys still on the fold', one.classList.contains('fold') && !one.querySelector('.type') && /^RAID ON DOCKSIDE ?Kestrel · your fleet is away ?3:\d\d ?RESPOND$/.test(words(one)) && !!one.querySelector('.tel-menu i.icon-caret-down') && w.document.activeElement === pinAct(w, 'fold'), words(one));
  await click(w, pinAct(w, 'fold'), 60);
  check('…and back', !!pin(w).querySelector('.type') && !pin(w).classList.contains('fold'));
  await click(w, pinAct(w, 'see-rally'), 80);
  check('SEE THE RALLY brings the log to the rally in this channel', $(w, '.tel-log [data-event="$wr1"]').classList.contains('tel-blink') && at(w) === '#comms/0-1/' + rid('guild'));
  await go(w, room('cluster'));
  check('…from another channel it opens the one it was called in, at the rally', !!pinAct(w, 'see-rally') && await (async () => { await click(w, pinAct(w, 'see-rally'), 350); return at(w) === '#comms/0-1/' + rid('guild') + '/event/$wr1'; })(), at(w));

  const n = await win({ hash: room('guild'), fix: W, size: [1024, 768] });
  check('a small window starts it folded, so the talk keeps the height', pin(n).classList.contains('fold') && !pin(n).querySelector('.type') && /^RAID ON DOCKSIDE ?Kestrel/.test(words(pin(n))) && !!pinAct(n, 'respond') && pin(n).classList.contains('tel-blink'), words(pin(n)));
  await click(n, pinAct(n, 'fold'), 60);
  await go(n, room('cluster'));
  check('…opened, it stays open from channel to channel (the reader chose it)', !!pin(n) && !pin(n).classList.contains('fold') && !!pin(n).querySelector('.type'));
  const d = await win({ hash: room('kestrel'), fix: W });
  check('a raid on you is over every conversation: Kestrel\'s own line too', !!pin(d) && pin(d).dataset.raid === '2-223' && !!pinAct(d, 'respond'), words(pin(d)));
  check('…on the list a raided planet of yours is our trouble; our own raid on theirs is not marked', !row(w, 'ash').querySelector('.tel-count.trouble') && !/under raid/.test(row(w, 'ash').getAttribute('aria-label')));

  const old = { mcp_raids: { raids: [] } };
  const l = await win({ hash: room('guild'), fix: Object.assign({}, old, W), ms: 600 });
  check('with no raid on you, your last result is offered to the channel (TELL), not posted', !pin(l) && /^\/\/ The raid on Gullrock was won/.test(words(offer(l))) && /TELL #ORBITAL HYDRO/.test(words(offer(l))) && !calls(l, 'matrix_ping_post').length, words(offer(l)));
  const busy = await win({ hash: room('guild'), fix: W, ms: 600 });
  check('…while a raid is on you that old result waits', !!pin(busy) && !offer(busy), words(offer(busy)));
}
{
  /* Another planet in trouble: a guild-mate's, in the guild's channels only, and no RESPOND (you guard only your own) */
  const base = [{ planet_id: '2-61', fleet_id: '9-303', status: 'shieldsVulnerable', updated_ms: Date.now() - 60000, seized_ore: 0, defender: '1-61', attacker: '1-303', our_side: 'none', live: true, stale: false }];
  const w = await win({ hash: room('guild'), fix: { mcp_raids: { raids: base } }, ms: 600 });
  check('a raid on a guild-mate stands over the guild\'s channel, whose planet it is said; its act is the map, never RESPOND', !!pin(w) && pin(w).dataset.side === 'mate' && /^Trendy is raiding Nega Halvor, Tern's planet/.test(words(pin(w).querySelector('.type'))) && !pinAct(w, 'respond') && words(pinAct(w, 'view')) === 'VIEW NEGA HALVOR', words(pin(w)));
  await go(w, room('sable'));
  check('…and not over a direct line, which is about someone else', !pin(w), words(pin(w)));
}

/* ── The rally as a sign-up sheet, CLAIM, TELL, LAUNCH ───────────────────── */
{
  const w = await win({ hash: room('guild'), fix: W });
  const msg = $(w, '.tel-log [data-event="$wr1"]');
  check('the rally is a sign-up sheet under its caller\'s own words: RALLY · DEFEND DOCKSIDE, with the raid\'s one clock', !!sheet(w) && words(msg.querySelector('.who .tel-name')) === 'TERN' && /On it\. Everyone in, Kestrel's fleet is all air\./.test(words(msg.querySelector('p'))) && /^RALLY ?DEFEND DOCKSIDE ?3:\d\d$/.test(words(sheet(w).querySelector('.tel-chip'))) && sheet(w).querySelector('[data-clock]').dataset.clock === '2-223', words(sheet(w)));
  const L = lines(w);
  check('…a line per answer the guild can give: COUNTER (Saltmarsh, red, open: CLAIM), HASH (will hash: a pledge until the counter-raid is held: JOIN); none for defending', Object.keys(L).join(' ') === 'RAIDER COUNTER HASH' && /^SALTMARSH ?open$/.test(words(L.COUNTER.mid)) && !!L.COUNTER.mid.querySelector('.rival') && words(L.COUNTER.act) === 'CLAIM' && /will hash$/.test(words(L.HASH.mid)) && words(L.HASH.act) === 'JOIN' && !/defending/i.test(words(sheet(w))), words(sheet(w)));
  check('…who answered by their faces, named on hover; at its foot WATCH, CAN\'T and how many answered', L.HASH.mid.querySelectorAll('.tel-face').length === 3 && [...L.HASH.mid.querySelectorAll('.tel-face')].map(f => f.title).join(' ') === 'PIKE SABLE WREN' && /^WATCH ?CAN'T ?9 answered$/.test(words(sheet(w).querySelector('.foot'))), words(sheet(w).querySelector('.foot')));
  await click(w, sheetAct(w, 'claim'), 60);
  check('CLAIM asks once, in the sheet: what it costs you, the plan on the keycap, CANCEL; no ticket, nothing sent', /Your home opens while your fleet is away\./.test(words(sheet(w).querySelector('.foot'))) && words(sheetAct(w, 'claim-yes')) === 'CLAIM SALTMARSH' && !!sheetAct(w, 'cancel') && !tickets(w).length && !calls(w, 'mcp_rally_claim').length, words(sheet(w).querySelector('.foot')));
  await click(w, sheetAct(w, 'cancel'), 60);
  check('…CANCEL lets it go', !sheetAct(w, 'claim-yes') && !!sheetAct(w, 'claim') && !calls(w, 'mcp_rally_claim').length);
  await click(w, sheetAct(w, 'claim'), 60); await click(w, sheetAct(w, 'claim-yes'), 400);
  const cl = last(w, 'mcp_rally_claim');
  check('…CLAIM SALTMARSH claims it (a guild message: mcp_rally_claim on this rally, nothing signed)', calls(w, 'mcp_rally_claim').length === 1 && cl.args.release === false && JSON.stringify(cl.args).includes('$wr1') && !tickets(w).length, cl && JSON.stringify(cl.args));
  check('…and TELL #ORBITAL HYDRO is offered above the line, drawn as it will land — nothing posted yet', !!offer(w) && /^\/\/ Marrow claimed the counter-raid on Saltmarsh\. ?TELL #ORBITAL HYDRO/.test(words(offer(w))) && words(offer(w).querySelector('.you')) === 'Marrow' && !calls(w, 'matrix_send').length, words(offer(w)));
  await settle(w, 300);
  check('…the COUNTER line is yours: your face and YOU in teal, RELEASE; LAUNCH is the sheet\'s keycap', /^YOU ?on SALTMARSH$/.test(words(lines(w).COUNTER.mid)) && !!lines(w).COUNTER.mid.querySelector('.tel-face') && !!lines(w).COUNTER.mid.querySelector('.you') && words(lines(w).COUNTER.act) === 'RELEASE' && words(sheetAct(w, 'launch')) === 'LAUNCH THE RAID ON SALTMARSH', words(sheet(w)));
  check('…the bulletin says it too', /the counter-raid on Saltmarsh is yours\.$/.test(words(pin(w).querySelector('.type'))), words(pin(w)));
  check('…once the counter-raid is held the pledge becomes the work: Pike, Sable, Wren are hashing the proof on Saltmarsh', said(w).some(p => /^\/\/ Pike, Sable, Wren are hashing the proof on Saltmarsh\./.test(p)) && !said(w).some(p => /will hash/.test(p)), said(w).join(' | '));
  await click(w, sheetAct(w, 'launch'), 120);
  check('LAUNCH while your own planet is under raid asks first (your fleet leaves it): LAUNCH ANYWAY · CANCEL, no ticket yet', /Your planet is under raid, and your fleet leaves it\./.test(words(sheet(w).querySelector('.foot'))) && words(sheetAct(w, 'launch-yes')) === 'LAUNCH ANYWAY' && !tickets(w).length, words(sheet(w).querySelector('.foot')));
  await click(w, sheetAct(w, 'cancel'), 80);
  check('…CANCEL lets it go', !sheetAct(w, 'launch-yes') && !!sheetAct(w, 'launch') && !tickets(w).length);
  await click(w, sheetAct(w, 'launch'), 80); await click(w, sheetAct(w, 'launch-yes'), 350);
  check('…LAUNCH ANYWAY opens the raid\'s ticket on Saltmarsh; only its own signature sends the fleet', tickets(w).length === 1 && /SALTMARSH/i.test(words(tickets(w)[0])) && calls(w, 'mcp_ticket_preview').some(c => c.args.act === 'raid' && c.args.args.planet === '2-9040') && !calls(w, 'mcp_ticket_sign').length, tickets(w).map(words).join(' | ').slice(0, 200));

  await click(w, offer(w).querySelector('[data-act="tell"]'), 300);
  const sent = last(w, 'matrix_send');
  check('TELL posts the line as an emote under your name (every client reads "* Marrow claimed …"), and the offer goes', !!sent && sent.args.msgtype === 'm.emote' && /^claimed the counter-raid on Saltmarsh$/.test(sent.args.body) && sent.args.roomId === rid('guild') && calls(w, 'matrix_send').length === 1 && !offer(w), sent && JSON.stringify(sent.args));
  check('…it lands in the log as a play line, no author line over it', plays(w).some(p => /^\/\/ You claimed the counter-raid on Saltmarsh/.test(words(p)) && !p.querySelector('.who')), said(w).join(' | '));
}
{
  /* The answers go to the rally as they are pressed */
  const w = await win({ hash: room('guild'), fix: Object.assign({ mcp_rally_answer: { ok: true, event_id: '$wr1' } }, W) });
  await click(w, sheetAct(w, 'hash'), 200);
  const a = last(w, 'mcp_rally_answer');
  check('JOIN answers the rally ("contributing", on), nothing signed', !!a && a.args.answer === ':contributing:' && a.args.on === true && JSON.stringify(a.args).includes('$wr1') && !tickets(w).length, a && JSON.stringify(a.args));
  await click(w, sheetAct(w, 'cant'), 200);
  check('…CAN\'T answers it too', last(w, 'mcp_rally_answer').args.answer === ':cant:' && calls(w, 'mcp_rally_answer').length === 2);
  const f = await win({ hash: room('guild'), fix: Object.assign({ mcp_rally_answer: () => { throw Error('The rally is closed.'); } }, W) });
  await click(f, sheetAct(f, 'hash'), 200);
  check('…a refusal is said in the sheet, in its own words', /The rally is closed\./.test(words(sheet(f))), words(sheet(f)));
}
{
  /* A guild-mate's raid whose counter-raid you hold: the bulletin's own LAUNCH */
  const w = await win({ hash: room('guild'), ms: 600, fix: Object.assign({ w_claimed: true, mcp_raids: { raids: [{ planet_id: '2-223', fleet_id: '9-88', status: 'ongoing', updated_ms: Date.now() - 60000, seized_ore: 0, defender: '1-61', attacker: '1-88', our_side: 'none', live: true, stale: false }] } }, W) });
  check('over a guild-mate\'s raid whose counter-raid you hold, the bulletin\'s act is LAUNCH', words(pinAct(w, 'launch')) === 'LAUNCH · RAID SALTMARSH', words(pin(w)));
  if (pinAct(w, 'launch')) await click(w, pinAct(w, 'launch'), 150);
  check('…both LAUNCH keys go through one guard: it opens the sheet\'s own question, never a ticket', words(sheetAct(w, 'launch-yes')) === 'LAUNCH ANYWAY' && !tickets(w).length, words(sheet(w)));
}

/* ── Play lines; one path for power ──────────────────────────────────────── */
{
  const w = await win({ hash: room('guild'), fix: W });
  check('a rally\'s answers are said under it, one line a kind with its time: "// Pike, Sable, Wren will hash the proof on Saltmarsh." (a pledge); none for defending', said(w).some(p => /^\/\/ Pike, Sable, Wren will hash the proof on Saltmarsh\. ?\d\d:\d\d$/.test(p)) && !said(w).some(p => /defending/i.test(p)), said(w).join(' | '));
  check('…every play line starts "// ", ends as a sentence and carries its time', plays(w).length >= 2 && plays(w).every(p => /^\/\/ .*[.!?…]$/.test(words(p.querySelector('.said'))) && /^\d\d:\d\d$/.test(words(p.querySelector('.tel-meta')))), said(w).join(' | '));
  const order = $$(w, '.tel-log > *').map(n => n.dataset.event || '');
  check('…in order right after the rally, with no face', order.indexOf('$wr1') > -1 && order[order.indexOf('$wr1') + 1] === '~play:$wr1' && !$(w, '.tel-log .tel-play .tel-face'), order.join(' '));
  const ask = $(w, '.tel-log [data-ask="$ask2"]');
  check('an ask for power is a play line you can answer: "// Larch is short 20W." ADD 20W', !!ask && /^\/\/ Larch is short 20W\. ?ADD 20W ?\d\d:\d\d$/.test(words(ask)) && !!ask.querySelector('[data-act="add-power"]'), words(ask));
  let got = null; w.NeedsView.addPower = r => { got = r; return Promise.resolve(true); };
  await click(w, ask.querySelector('[data-act="add-power"]'), 150);
  check('…ADD opens the same prefilled ticket as "Needs you", and once it is signed TELL offers "covered Larch with 20W"', !!got && got.plan.args.ask_event === '$ask2' && got.plan.args.short_mw === 20000 && got.plan.args.player_id === '1-5102' && /^\/\/ Marrow covered Larch with 20W\./.test(words(offer(w))) && !calls(w, 'matrix_send').length, words(offer(w)));
  await click(w, $(w, '.tel-main .tel-tab [data-act="ping"]'), 150);
  await click(w, $(w, '[data-ping-form] [data-ping-kind="need_power"]'), 80);
  await click(w, $(w, '[data-ping-form] [data-act="ping-send"]'), 300);
  check('one path for power: Ping\'s NEED POWER is the same ask as /power (its ticket), never a ping nobody can answer', !calls(w, 'matrix_ping_post').length && calls(w, 'mcp_power_ask_preview').length >= 1 && !$(w, '[data-ping-form]') && tickets(w).length === 1, String(calls(w, 'mcp_power_ask_preview').length));
}

/* ── One place to answer a rally: its sheet ──────────────────────────────── */
{
  const w = await win({ hash: room('guild'), fix: W, size: [1024, 768] });
  await click(w, $(w, '.tel-main .tel-tab [data-act="people"]'), 300);
  const see = $(w, '.tel-panel [data-now="rally"] .tel-verb');
  check('Now\'s rally row leads to the sheet (SEE), and answers nothing itself', !!see && words(see) === 'SEE' && $$(w, '.tel-panel [data-now="rally"] .tel-verb').length === 1 && /^RALLY · DOCKSIDE ?9 answered, Saltmarsh is open/.test(words($(w, '.tel-panel [data-now="rally"]'))), words($(w, '.tel-panel .now')));
  check('…the raid on you is not a row of its own there: the bulletin has it', !$(w, '.tel-panel [data-raid="2-223"]') && !$(w, '.tel-panel [data-act="respond"]'));
  await click(w, see, 200);
  check('…SEE brings the log to the sheet, no ticket', $(w, '.tel-log [data-event="$wr1"]').classList.contains('tel-blink') && !tickets(w).length);
  check('…and the side screen that lay over the conversation leaves, so the sheet can be read', !$(w, '.tel-panel'), words($(w, '.tel-panel')).slice(0, 80));
}

/* ── A rival's profile during it ─────────────────────────────────────────── */
{
  const w = await win({ hash: room('kestrel'), fix: W });
  const p = $(w, '.tel-panel'), home = p.querySelector('[data-home="2-9040"]'), l = p.querySelector('[data-last]');
  check('their home by name, its shield down, and RAID on it', /^SALTMARSH ?home · shield down ?RAID$/.test(words(home)) && home.classList.contains('rival') && !!home.querySelector('.tel-planet'), words(p));
  check('…the last raid between you by its planet\'s NAME, its state in our colour, how long ago; never an id', /^RAID ON ASHFALL ?live · \d+ (s|min|h|d)\b.* ago ?VIEW$/.test(words(l)) && !!l.querySelector('.you') && !/2-8812|2-9040|2-223/.test(words(p)), words(l));
  await click(w, home.querySelector('.tel-verb'), 350);
  check('…RAID opens that raid\'s ticket; nothing is signed by it', tickets(w).length === 1 && calls(w, 'mcp_ticket_preview').some(c => c.args.act === 'raid' && c.args.args.planet === '2-9040') && !calls(w, 'mcp_ticket_sign').length, tickets(w).map(words).join('|').slice(0, 160));
}

/* ── The list stays still; a line opened from a name ─────────────────────── */
{
  const w = await win({ hash: room('guild'), fix: W });
  const order = () => $$(w, '.tel-side [data-room]').map(a => a.dataset.room).join();
  const was = order();
  check('the guild\'s head: its name, how many are on the line, how many in all', /^ORBITAL HYDRO ?8 on the line · 5,078 in chat$/.test(words($(w, '.tel-guild'))), words($(w, '.tel-guild')));
  await go(w, room('cluster'));
  check('reading a channel never reorders the list under the cursor', order() === was && !row(w, 'cluster').querySelector('.tel-count'), was + ' / ' + order());
  await go(w, '#comms/dm/1-5102');
  check('a line opened from a name says that name (LARCH), never the bare id', words($(w, '.tel-main .tel-tab .tel-title')) === 'LARCH' && /LARCH/.test(w.document.title) && !/1-5102/.test(w.document.title), words($(w, '.tel-main .tel-tab')) + ' / ' + w.document.title);
}

/* ── The quiet screen ────────────────────────────────────────────────────── */
{
  const w = await win({ hash: room('guild'), fix: Q });
  const p = $(w, '.tel-pins .tel-pinned');
  check('nothing live: no bulletin; the channel\'s newest pinned message stands in its place (its words, who, GO)', !pin(w) && /^PINNED ?Drill at 20:00 on the water wing\. Bring subs\. ?Tern ?GO$/.test(words(p)), words($(w, '.tel-pins')));
  await click(w, p.querySelector('[data-act="go"]'), 80);
  check('…GO brings the log to it', $(w, '.tel-log [data-event="$qs6"]').classList.contains('tel-blink'));
  check('…one person joining is a play line with its time', said(w).length === 1 && /^\/\/ Larch joined\. ?\d\d:\d\d$/.test(said(w)[0]), said(w).join(' | '));
  check('…your own line says your name', words($(w, '[data-event="$qs7"] .who .tel-name')) === 'MARROW' && $(w, '[data-event="$qs7"]').classList.contains('mine'));
  check('…no keycap, no offer, no Now, nothing in the trouble colour', !$(w, '.tel-main .tel-key') && !offer(w) && !$(w, '.tel-panel [data-now]') && !$(w, '.tel-window .trouble'), $$(w, '.tel-window .trouble').map(words).join('|'));
}

done();
