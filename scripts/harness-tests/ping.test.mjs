// P6-C: Ping (DESIGN §5c "Ping Ticket", §7; B12:1–6) — the one Ping Ticket from
// a Dossier, a feed line's ⋯ (Tell ‹room› ▸) and a Comms ref's ⋯; the card it
// lands as, live; Undo (Remove for everyone); ⌘K in Comms rooms-first; and the
// ACTING AS offer in both windows.
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/ping.test.mjs
//
// Command runs `?fixture=dossier&ping=1` (Vesk 1-195, officer of Orbital Hydro
// 0-1; the P6-C block answers matrix_ping_*). Comms runs the chat harness
// (Marklifer 1-194 on SN Corp 0-5) with the P6-C block's recorder.
import { JSDOM } from 'jsdom';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const cmdHarness = resolve(repo, 'frontend', '_harness_command.html');
const chatHarness = resolve(repo, 'frontend', '_harness_chat.html');
for (const f of [cmdHarness, chatHarness]) {
  if (!existsSync(f)) { console.error('missing ' + f + ' — run: bash scripts/make_harness.sh'); process.exit(2); }
}
if (!readFileSync(resolve(repo, 'frontend', '_fixtures.js'), 'utf8').includes('__HARNESS_PING__')) {
  console.error('the harness has no P6-C Ping block — rerun: bash scripts/make_harness.sh'); process.exit(2);
}

let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ok ' : 'FAIL ') + name + (ok || detail == null ? '' : ' — ' + detail));
  if (!ok) failures++;
}
async function until(fn, ms = 10000) {
  const t0 = Date.now();
  for (;;) { let v = null; try { v = fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t0 > ms) return null; await new Promise((r) => setTimeout(r, 25)); }
}
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const words = (n) => (n ? n.textContent.replace(/[\s\u00a0]+/g, ' ').trim() : '');

function loadCommand(query) {
  return JSDOM.fromFile(cmdHarness, {
    url: pathToFileURL(cmdHarness).href + query,
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) {
      const mem = new Map();
      Object.defineProperty(w, 'localStorage', { configurable: true, value: {
        getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); },
        removeItem: (k) => { mem.delete(k); }, clear: () => mem.clear(),
      } });
      const desc = Object.getOwnPropertyDescriptor(w.HTMLIFrameElement.prototype, 'src');
      Object.defineProperty(w.HTMLIFrameElement.prototype, 'src', { configurable: true, get: desc.get, set() {} });
      w.open = () => null;
    },
  });
}
async function openDossier(w, kind, id) {
  const pane = w.document.getElementById('dossier-pane');
  pane.removeAttribute('data-dossier');
  w.Command.openDossier(kind, id);
  const ok = await until(() => pane.getAttribute('data-dossier') === 'ready' && pane.getAttribute('data-id') === id, 8000);
  await tick(20);
  return ok ? pane : null;
}
// A Ticket draws kit-scoped: in Command the kit is linked, so it is in the pane itself.
const ticketIn = (root) => root.querySelector('section[data-ticket="ping"]');
function pressMenuVerb(w, pane, key) {
  const more = pane.querySelector('.vbar > button.door.more');
  more.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  const it = pane.querySelector('.menu > button[data-verb="' + key + '"]');
  if (it) it.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  return it;
}
function key(w, node, k, extra) { node.dispatchEvent(new w.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, extra || {}))); }

// ── Command: Need power from North Ring's Dossier (B12:2 → 2b) ─────────────
{
  console.log('— Command: Ping ▸ from a Dossier');
  const dom = await loadCommand('?fixture=dossier&ping=1#/sitrep');
  const w = dom.window, d = w.document;
  await until(() => w.Command && w.StructsPing && w.Ticket);
  const H = w.__HARNESS_PING__;
  const pane = await openDossier(w, 'substation', '4-7');
  check('North Ring\'s Dossier opens', !!pane);
  // Its vitals name its dark members, as B12:2's do (the Dossier world's 4-7).
  const vit = words(pane.querySelector('.dos-v'));
  const dark = /\b\d+ dark\b/.test(vit);
  const item = pressMenuVerb(w, pane, 'ping');
  check('⋯ holds Ping ▸, live (it opens a Ticket)', !!item && !item.classList.contains('na') && words(item) === 'Ping ▸', item && item.outerHTML.slice(0, 120));
  const t = await until(() => { const s = ticketIn(pane); return s && /Post/.test(words(s.querySelector('[data-plan]'))) && s; });
  check('the Ping Ticket takes the pane (H2 Ping)', !!t && words(t.querySelector('h2')) === 'Ping');
  check('…its header says who posts: as Vesk · 1-195 · built at block …', !!t && /^as Vesk · 1-195/.test(words(t.querySelector('.pnl-h .hint'))), t && words(t.querySelector('.pnl-h .hint')));
  check('…while it is open the vitals, tabs and bar are hidden', [...pane.children].filter((c) => !c.classList.contains('dos-h') && !c.classList.contains('pnl-h') && !c.classList.contains('tk-host')).every((c) => c.classList.contains('hidden')));
  if (!dark) {
    // The Dossier world names no dark members: Kind ▾ opens, and Need power is chosen.
    const mi = t.querySelector('.pg-kind-menu [data-kind="need_power"]');
    mi.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  }
  await until(() => /Need power/.test(words(t.querySelector('.pg-kind'))) && /Orbital Hydro/.test(words(t.querySelector('[data-plan]'))));
  check('Kind ▾ reads Need power (a substation with dark members names it)', words(t.querySelector('.pg-kind')) === 'Need power ▾', words(t.querySelector('.pg-kind')));
  check('…Kind is a button.pick with a menu of 5 menuitemradio', t.querySelector('.pg-kind').tagName === 'BUTTON' && t.querySelectorAll('.pg-kind-menu [role=menuitemradio]').length === 5);
  const subj = [...t.querySelectorAll('dl.eff > div')].find((x) => words(x.querySelector('dt')) === 'Subject');
  check('Subject is a read row (dl.eff), never a box: … · 4-7', !!subj && /· 4-7\b/.test(words(subj.querySelector('dd'))), subj && words(subj));
  const note = t.querySelector('input.pg-note');
  check('Note is an empty labelled input (never pre-filled)', !!note && note.value === '' && !!t.querySelector('label[for="' + note.id + '"]'));
  const signs = [...t.querySelectorAll('dl.eff > div')].find((x) => words(x.querySelector('dt')) === 'Signs');
  check('Signs · none', !!signs && words(signs.querySelector('dd')) === 'none');
  const postIn = t.querySelector('.pg-room');
  check('Post in opens on the guild\'s room (the officer path): Orbital Hydro · 42 members ▾', words(postIn) === 'Orbital Hydro · 42 members ▾', words(postIn));
  const order = [...t.querySelectorAll('.pg-postin, [data-plan]')];
  check('…Post in sits directly above the plan', order.length === 2 && order[0].classList.contains('pg-postin'));
  const plan = t.querySelector('[data-plan]');
  check('plan: Post Need power · ‹4-7› · to Orbital Hydro · 42 members ↵', /^Post Need power · .*4-7 · to Orbital Hydro · 42 members Enter$/.test(words(plan)) && plan.classList.contains('pri'), words(plan));
  check('…Enter applies (↵, signs nothing)', plan.getAttribute('data-key') === 'enter');
  note.value = 'use Dockside';
  note.dispatchEvent(new w.Event('input', { bubbles: true }));
  key(w, note, 'Enter');
  const res = await until(() => pane.querySelector('p.res[data-result="ping"]'));
  check('↵ posts one ping', H.posts.length === 1, JSON.stringify(H.posts));
  const p0 = H.posts[0] || {};
  check('…need_power about substation 4-7, to Orbital Hydro\'s room, with the Note',
    p0.kind === 'need_power' && p0.subject && p0.subject.kind === 'substation' && p0.subject.id === '4-7' && p0.room === '!orbital-hydro:h' && p0.words === 'use Dockside', JSON.stringify(p0));
  check('the Ticket closes: the result sits under the vitals', !!res && !ticketIn(pane) && res.parentNode && res.parentNode.previousElementSibling && res.parentNode.previousElementSibling.classList.contains('dos-v'));
  check('…✓ Posted to Orbital Hydro · Need power · … 4-7 (role=status, words only)', !!res && /^✓ ?Posted to Orbital Hydro · Need power · .*4-7$/.test(words(res.querySelector('[role=status]'))), res && words(res));
  const undo = res && res.querySelector('button[data-inverse="undo"]');
  check('…its inverse: Undo (Remove for everyone)', !!undo && words(undo) === 'Undo (Remove for everyone)', undo && words(undo));
  check('…the line takes focus', d.activeElement === res);
  check('…vitals, tabs and bar are back', !!pane.querySelector('.dos-v') && !pane.querySelector('.dos-v').classList.contains('hidden'));
  undo.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await until(() => H.redacted.length === 1);
  check('Undo redacts the ping it posted (Matrix redaction)', H.redacted.length === 1 && H.redacted[0].event_id === '$ping1' && H.redacted[0].room === '!orbital-hydro:h', JSON.stringify(H.redacted));
  const gone = await until(() => { const r = pane.querySelector('p.res[data-result="ping"]'); return r && /Removed for everyone/.test(words(r)) && r; });
  check('…and says so: ✓ Removed for everyone · Need power · …', !!gone && !gone.querySelector('button[data-inverse]'), gone && words(gone));

  // ── Kind ▾ open: a subject whose state names no kind (B12:5's opening) ──
  console.log('— Command: Kind ▾ open, plan dim');
  const pane2 = await openDossier(w, 'planet', '2-8812');
  pressMenuVerb(w, pane2, 'ping') || pane2.querySelector('.vbar > .btn[data-verb="ping"]').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  const t2 = await until(() => ticketIn(pane2) && ticketIn(pane2).querySelector('[data-plan]') && ticketIn(pane2));
  const menu = t2 && t2.querySelector('.pg-kind-menu');
  check('Kind ▾ is open, none checked, focus on its first item', !!menu && !menu.classList.contains('hidden')
    && [...menu.querySelectorAll('[role=menuitemradio]')].every((x) => x.getAttribute('aria-checked') === 'false')
    && d.activeElement === menu.querySelector('[role=menuitemradio]'), d.activeElement && d.activeElement.outerHTML.slice(0, 100));
  const dim = t2.querySelector('[data-plan]');
  check('…plan dim Post (aria-disabled, no keycap)', words(dim) === 'Post' && dim.getAttribute('aria-disabled') === 'true' && !dim.querySelector('.kbd') && !dim.classList.contains('pri'), dim.outerHTML.slice(0, 160));
  const before = H.posts.length;
  dim.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await tick(40);
  check('…and pressing it posts nothing', H.posts.length === before);
  key(w, menu.querySelector('[role=menuitemradio]'), 'Escape');
  key(w, t2, 'Escape');
  await tick(20);
  check('Esc closes the menu, then the Ticket; the Dossier comes back', !ticketIn(pane2) && !pane2.querySelector('.dos-v').classList.contains('hidden'));

  // ── Tell ‹room› ▸ under a feed line's ⋯ (§7) ──
  console.log('— Command: Tell ‹room› ▸');
  await until(() => w.StructsPing.tellRoom());
  const FL = w.FeedLine;
  const line = FL.node({ id: 'L1', actor: 'REGISTRY', ts: Date.now(), subject: { kind: 'substation', id: '4-7', label: 'North Ring' }, words: 'share 1.5 kW · 6 dark' }, {});
  const host = d.createElement('div');
  host.appendChild(line);
  d.body.appendChild(host);
  const more = line.querySelector('button.door.more');
  check('every feed line\'s ⋯ is there, named "‹line›, more"', !!more && /, more$/.test(more.getAttribute('aria-label') || ''));
  more.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  const tell = [...line.querySelectorAll('[role=menuitem]')].find((x) => /^Tell /.test(words(x)));
  check('…it holds Tell Orbital Hydro ▸ (the room\'s name, never "Tell guild")', !!tell && words(tell) === 'Tell Orbital Hydro ▸', tell && words(tell));
  check('…and the line carries no Tell door of its own', ![...line.querySelectorAll('.ctl > a, .ctl > button')].some((b) => /Tell/.test(words(b))));
  tell.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  const t3 = await until(() => { const s = host.querySelector('section[data-ticket="ping"]'); return s && /Orbital Hydro/.test(words(s.querySelector('.pg-room'))) && s; });
  check('Tell opens the Ping Ticket under the line, Post in on Orbital Hydro', !!t3, host.innerHTML.slice(0, 200));
  check('…its subject fixed: the line\'s North Ring · 4-7', !!t3 && /North Ring · 4-7/.test(words([...t3.querySelectorAll('dl.eff > div')].find((x) => words(x.querySelector('dt')) === 'Subject'))));
  if (t3) key(w, t3, 'Escape');
  await tick(20);

  // ── ACTING AS (B12:4): Comms switched; Command offers, never switches ──
  console.log('— Command: ACTING AS band');
  w.__HARNESS_EMIT__('matrix::acting_as', { from: 'comms', player_id: '1-4127', name: 'Brask-14' });
  const band = await until(() => d.querySelector('#command > .band.pg-band'));
  check('Command draws the gold band: Comms acts as Brask-14 · 1-4127', !!band && /^Comms acts as Brask-14 · 1-4127/.test(words(band)), band && words(band));
  check('…under the command strip', !!band && band.previousElementSibling && band.previousElementSibling.id === 'cmd-strip');
  const btns = band ? [...band.querySelectorAll('button')].map(words) : [];
  check('…Act as Brask-14 here · Keep Vesk (the second names who it is now)', btns.join('|') === 'Act as Brask-14 here|Keep Vesk', btns.join('|'));
  // r24 S2: ACTING AS left the strip (SCOPE ▾ is there, and never signs); the band stays for Comms identity.
  check('…nothing switched by itself (the strip shows SCOPE ▾, no ACTING AS)', !d.getElementById('cmd-as') && !!d.getElementById('cmd-scope') && !(w.StructsPing.actingAs));
  check('…and focus was not moved to it', d.activeElement !== band);
  band.querySelector('button[data-act="switch"]').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await tick(20);
  check('Act as Brask-14 here: Command\'s Comms identity is Brask-14, the band clears, the strip keeps SCOPE ▾', !!w.StructsPing.actingAs && w.StructsPing.actingAs.id === '1-4127' && !d.querySelector('.pg-band') && !!d.getElementById('cmd-scope'), JSON.stringify(w.StructsPing.actingAs));
  check('…and Comms is offered the same in return', H.acting.some((a) => a.from === 'command' && a.player_id === '1-4127'), JSON.stringify(H.acting));
  // A ping posted now speaks as Brask-14.
  const pane3 = await openDossier(w, 'substation', '4-7');
  pressMenuVerb(w, pane3, 'ping');
  const t4 = await until(() => { const s = ticketIn(pane3); return s && /Orbital Hydro/.test(words(s.querySelector('[data-plan]'))) ? s : (s && s.querySelector('.pg-kind-menu [data-kind="need_power"]') && !/Need power/.test(words(s.querySelector('.pg-kind'))) ? (s.querySelector('.pg-kind-menu [data-kind="need_power"]').dispatchEvent(new w.MouseEvent('click', { bubbles: true })), null) : null); });
  check('…the next Ticket says as Brask-14 · 1-4127', !!t4 && /^as Brask-14 · 1-4127/.test(words(t4.querySelector('.pnl-h .hint'))), t4 && words(t4.querySelector('.pnl-h .hint')));
  if (t4) {
    t4.querySelector('[data-plan]').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    await until(() => H.posts.length === 2);
    check('…and posts as Brask-14 (guild_id #1-4127: that player on the primary\'s guild)', (H.posts[1] || {}).guild_id === '#1-4127', JSON.stringify(H.posts[1]));
  }

  // ── r24 6E: one Ping, two rooms (Post in + Direct ▸) ──
  console.log('— Command: one Ping posts to two rooms (Direct ▸ beside Post in)');
  const pane5 = await openDossier(w, 'substation', '4-7');
  pressMenuVerb(w, pane5, 'ping');
  const t6 = await until(() => { const s = ticketIn(pane5); return s && /Orbital Hydro/.test(words(s.querySelector('[data-plan]'))) ? s : (s && s.querySelector('.pg-kind-menu [data-kind="need_power"]') && !/Need power/.test(words(s.querySelector('.pg-kind'))) ? (s.querySelector('.pg-kind-menu [data-kind="need_power"]').dispatchEvent(new w.MouseEvent('click', { bubbles: true })), null) : null); });
  check('the Ping Ticket opens on Orbital Hydro', !!t6);
  if (t6) {
    t6.querySelector('.pg-room').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    t6.querySelector('.pg-postin [data-direct]').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    const dIn = await until(() => t6.querySelector('input.pg-direct'));
    dIn.value = '1-3371';
    key(w, dIn, 'Enter');
    const also = await until(() => t6.querySelector('.pg-also'));
    check('Direct ▸ adds a second room beside Post in (+ Direct · 1-3371 ×), Post in stays Orbital Hydro',
      !!also && /^\+ Direct · 1-3371/.test(words(also)) && /^Orbital Hydro/.test(words(t6.querySelector('.pg-room'))), also && words(also));
    const n0 = H.posts.length;
    t6.querySelector('[data-plan]').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    await until(() => H.posts.length === n0 + 1);
    const p6 = H.posts[n0] || {};
    check('…one act posts to both: room = the guild room, rooms = [1-3371]', p6.room === '!orbital-hydro:h' && JSON.stringify(p6.rooms) === '["1-3371"]', JSON.stringify(p6));
    const r6 = await until(() => pane5.querySelector('p.res[data-result="ping"]'));
    check('…✓ Posted to Orbital Hydro and Direct · 1-3371 · Need power', !!r6 && /Posted to Orbital Hydro and Direct · 1-3371 · Need power/.test(words(r6)), r6 && words(r6));
  }
  w.close();
}

// ── Comms ───────────────────────────────────────────────────────────────────
async function openChat(query = '') {
  const dom = await JSDOM.fromFile(chatHarness, { url: pathToFileURL(chatHarness).href + query, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true });
  const w = dom.window;
  await until(() => w.Chat && w.Chat._state && !w.Chat._state.loading && w.Chat);
  return { w, d: w.document };
}
const ROOM = '!snc:matrix.beta.playstructs.com';
function pingMsg(id, over) {
  return Object.assign({
    event_id: id, sender: '@1-61:matrix.beta.playstructs.com', sender_name: 'JPEG', sender_tag: 'SN.C', player_id: '1-61',
    kind: 'text', self: false, admin: false, ts: Date.now(),
    body: 'Need power · 4-4 · use Dockside <img src=x onerror="alert(1)">',
    ping: { v: 1, kind: 'need_power', subject: { kind: 'substation', id: '4-4' }, refs: [], note: 'use Dockside <img src=x onerror="alert(1)">' },
  }, over || {});
}
{
  console.log('— Comms: the landed card (B12:2r)');
  const { w, d } = await openChat();
  const H = w.__HARNESS_PING__;
  await w.Chat.openRoom(ROOM);
  await tick(60);
  w.Chat.onTimeline({ guild_id: w.Chat._state.guildId, room_id: ROOM, messages: [pingMsg('$pg1')] });
  const card = await until(() => { const c = d.querySelector('.chat-ping[data-ping="need_power"]'); return c && c.querySelector('.chat-ref[data-id="4-4"]') && c; });
  check('a ping lands as its card: an article "Need power, … 4-4"', !!card && card.getAttribute('role') === 'article' && /^Need power, .*4-4$/.test(card.getAttribute('aria-label') || ''), card && card.getAttribute('aria-label'));
  check('…its header: Need power · ‹time› · live · ‹age›', !!card && words(card.querySelector('.chat-ping-kind')) === 'Need power' && /^\d\d:\d\d · live · (now|\d+ s)$/.test(words(card.querySelector('.chat-ping-age'))), card && words(card.querySelector('.chat-ping-head')));
  check('…each ref is the shared Row (the substation, live)', !!card && !!card.querySelector('.chat-ref.chat-mod-row[data-id="4-4"]'));
  const cardAction=label=>[...card.querySelectorAll('.chat-ping-actions button')].find(b=>words(b)===label);
  const openRoster=cardAction('View affected Replicants');
  check('the station, shortfall and contribution review precede object readings',
    card.querySelector('.chat-ping-head strong').textContent==='Substation 4-4' &&
    card.querySelector('.chat-ping-note').nextElementSibling===card.querySelector('.chat-ping-actions') &&
    card.querySelector('.chat-ping-actions').nextElementSibling===card.querySelector('.chat-ping-refs') &&
    words(card.querySelector('.chat-ping-actions button'))==='Review power contribution');
  const bridge = w.__TAURI__.core, originalInvoke = bridge.invoke;
  let openedRoute, firstAttempt = true;
  bridge.invoke = (command, args) => {
    if (command !== 'open_console_window') return originalInvoke(command, args);
    openedRoute = args.route;
    if (firstAttempt) { firstAttempt = false; return Promise.reject(Error('Window unavailable')); }
    return Promise.resolve();
  };
  openRoster.click(); await tick();
  check('failed Armada navigation can be retried from the request', !openRoster.disabled && /Try again/.test(words(card.querySelector('.chat-ping-actions [role=status]'))));
  openRoster.click(); await tick();
  check('the request opens the station-scoped Armada roster', openedRoute === 'armada/station/4-4/affected' && !words(card.querySelector('.chat-ping-actions [role=status]')));
  cardAction('Review power contribution').click(); await tick();
  const powerKey=w.Chat._state.guildId,reader=w.Chat.activeNetwork().user_id;
  check('the contribution review carries the original room, reader, event and station',
    openedRoute === 'comms/'+[powerKey,ROOM].map(encodeURIComponent).join('/')+'/event/%24pg1/power/4-4/'+encodeURIComponent(reader));
  cardAction('Station power').click(); await tick();
  check('station power opens the station from the original request', openedRoute === 'energy/station/4-4');
  const shared=w.StructsPing.card(pingMsg('$guild-power',{ping:{kind:'need_power',subject:{kind:'substation',id:'4-4'},refs:[{kind:'guild',id:'0-17'},{kind:'player',id:'1-61'}]}}),{});
  const guildAction=[...shared.querySelectorAll('button')].find(b=>words(b).includes('Guild members at this station'));
  guildAction.click();await tick();
  check('a forwarded power request opens the named guild and station',openedRoute==='guild/0-17/members/station/4-4');
  const guildControls=[...shared.querySelectorAll('.chat-ping-actions button')];
  guildControls.find(b=>words(b)==='Station power').click();await tick();
  check('forwarded station readings use the guild named in the request',openedRoute==='energy/station/4-4/guild/0-17');
  guildControls.find(b=>words(b)==='Review power contribution').click();await tick();
  check('contribution without a source event uses the same guild',openedRoute==='energy/distribution/4-4/guild/0-17');
  const estimate=w.StructsPing.card(pingMsg('$estimate',{ping:{kind:'status',refs:[{kind:'substation',id:'4-7'},{kind:'agreement',id:'11-4'}]}}),{});
  const estimateActions=estimate.querySelectorAll('.chat-ping-actions button');
  check('a station estimate has a single station power action',estimateActions.length===1&&words(estimateActions[0])==='Station power');
  estimateActions[0].click();await tick();
  check('an estimate opens the Energy station named in its references',openedRoute==='energy/station/4-7');
  bridge.invoke = originalInvoke;
  const note = card && card.querySelector('.chat-ping-note');
  check('…the Note rides on the card, as text (no markup parsed)', !!note && note.textContent === 'use Dockside <img src=x onerror="alert(1)">' && !card.querySelector('img[src="x"]'));
  const msgNode = card && card.closest('.chat-msg');
  const body = msgNode && msgNode.querySelector('.chat-msg-body');
  check('…the card stands in for the body (other clients read the body)', !!body && body.classList.contains('hidden'));
  check('…the body\'s ids do not unfurl a second row', !!msgNode && msgNode.querySelectorAll('.chat-ref[data-id="4-4"]').length === 1);
  const rowText = () => words(d.querySelector('.chat-ping .chat-ref[data-id="4-4"]'));
  const t0 = rowText();
  H.live['4-4'] = { load_mw: 1190000, load_text: '1.19MW' };
  w.StructsPing.refresh();
  const moved = await until(() => rowText() !== t0 && /1\.19MW/.test(rowText()) && rowText());
  check('the card stays live: its ref re-reads and the row follows the chain', !!moved, rowText());
  const lastSuccess = w.StructsPing._live['4-4'].at;
  bridge.invoke = (cmd, args) => cmd === 'matrix_refs' ? Promise.resolve({refs: []}) : originalInvoke(cmd, args);
  w.StructsPing.refresh();
  check('a missing refresh preserves and dates the last successful reading',
    await until(() => /Reading unavailable/.test(words(d.querySelector('.chat-ping-age'))) &&
      /Last read at/.test(words(d.querySelector('.chat-ping-refs')))) &&
      w.StructsPing._live['4-4'].at === lastSuccess && /1\.19MW/.test(rowText()));
  bridge.invoke = originalInvoke;
  w.StructsPing.refresh();
  check('a successful refresh clears the unavailable state', await until(() =>
    /live/.test(words(d.querySelector('.chat-ping-age'))) && !/Last read at/.test(words(d.querySelector('.chat-ping-refs')))));
  check('…a reader who cannot Feed is never offered Feed on the row', ![...d.querySelectorAll('.chat-ping .chat-ref[data-id="4-4"] .pc-act')].some((b) => /Feed/.test(b.title)));

  const custom = pingMsg('$dispatch', {body:'Wait for the second supply reading before contributing.'});
  w.Chat.onTimeline({guild_id:w.Chat._state.guildId,room_id:ROOM,messages:[custom]});
  const dispatch = await until(()=>[...d.querySelectorAll('.chat-msg-body')].find(n=>words(n)===custom.body));
  check('a player’s instructions stay visible beside the actionable power request',
    dispatch && !dispatch.classList.contains('hidden') && dispatch.closest('.chat-msg').querySelector('.chat-ping-actions'));
  // The ref's ⋯ is the subject's verbs for the viewer; Ping ▸ opens the Ticket here.
  console.log('— Comms: a ref\'s ⋯ → Ping ▸');
  const refRow = d.querySelector('.chat-ping .chat-ref[data-id="4-4"]');
  const moreDoor = refRow.querySelector('.pc-act[title="More"]');
  moreDoor.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await tick();
  const items = [...d.querySelectorAll('.chat-ping .chat-ref[data-id="4-4"] .chat-ref-menu-item')].map(words);
  const doors = [...refRow.querySelectorAll('.pc-act')].map((b) => b.title);
  // Someone else's substation: Map and Ping ▸ (§5b, role other); its one verb on the row is Ping.
  check('the ref\'s verbs are the substation\'s §5b verbs for you: Ping on the row, Map under ⋯, then Copy id',
    doors.join(',') === 'Ping,More' && items.join('|') === 'Open the card|Map|Copy 4-4', doors.join(',') + ' / ' + items.join('|'));
  refRow.querySelector('.pc-act[title="Ping"]').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  const host = await until(() => d.getElementById('chat-ping-host'));
  const sr = await until(() => { const b = host && host.firstElementChild; return b && b.shadowRoot && b.shadowRoot.querySelector('section[data-ticket="ping"]') && b.shadowRoot; });
  check('the Ping Ticket opens above the composer, kit-scoped', !!sr && host.nextElementSibling && host.nextElementSibling.id === 'chat-composer-host');
  const tk = sr && sr.querySelector('section[data-ticket="ping"]');
  check('…as Marklifer · 1-194', !!tk && /^as Marklifer · 1-194/.test(words(tk.querySelector('.pnl-h .hint'))), tk && words(tk.querySelector('.pnl-h .hint')));
  check('…the subject fixed: … · 4-4 (a read row)', !!tk && /· 4-4/.test(words([...tk.querySelectorAll('dl.eff > div')].find((x) => words(x.querySelector('dt')) === 'Subject'))));
  await until(() => /12 members/.test(words(tk.querySelector('.pg-room'))));
  check('…Post in on this room: SN.Corporation · 12 members', !!tk && words(tk.querySelector('.pg-room')) === 'SN.Corporation · 12 members ▾', tk && words(tk.querySelector('.pg-room')));
  // Kind ▾ → Status: the guild's substations and the guild by rule (c).
  tk.querySelector('.pg-kind-menu [data-kind="status"]').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await until(() => /Status/.test(words(tk.querySelector('[data-plan]'))) && tk.querySelectorAll('.pg-refs [role=listitem]').length >= 2);
  const refsWords = [...tk.querySelectorAll('.pg-refs [role=listitem]')].map((r) => words(r.querySelector('.t')));
  check('Status fills Refs by rule: the guild\'s substation, then the guild', refsWords.length === 2 && /4-4$/.test(refsWords[0]) && /0-5$/.test(refsWords[1]), refsWords.join(' | '));
  check('…each ref has its × named "Remove ‹ref›"', [...tk.querySelectorAll('.pg-refs [role=listitem] .lb')].every((b) => /^Remove .+ \d+-\d+$/.test(b.getAttribute('aria-label') || '')));
  check('…plan: Post Status · 2 refs · to SN.Corporation · 12 members ↵', /^Post Status · 2 refs · to SN\.Corporation · 12 members Enter$/.test(words(tk.querySelector('[data-plan]'))), words(tk.querySelector('[data-plan]')));
  const tnote = tk.querySelector('input.pg-note');
  check('…focus moves to the Note', sr.activeElement === tnote);
  tnote.value = 'next shift: feed 4-4 first';
  tnote.dispatchEvent(new w.Event('input', { bubbles: true }));
  key(w, tnote, 'Enter');
  await until(() => H.posts.length === 1);
  const post = H.posts[0] || {};
  check('↵ posts a Status with 2 refs to this room, in this window\'s session', post.kind === 'status' && post.refs.length === 2 && post.room === ROOM && post.guild_id === w.Chat._state.guildId && post.words === 'next shift: feed 4-4 first', JSON.stringify(post));
  const line = await until(() => sr.querySelector('p.res[data-result="ping"]'));
  check('…✓ Posted to SN.Corporation · Status · 2 refs + Undo (Remove for everyone)', !!line && /^✓ ?Posted to SN\.Corporation · Status · 2 refs$/.test(words(line.querySelector('[role=status]'))) && words(line.querySelector('button')) === 'Undo (Remove for everyone)', line && words(line));

  // Open the standalone action while answering a thread, leaving the text reply in place.
  w.Chat._state.replyTo={event_id:'$child',thread_root:'$power',sender:'@scout:test',body:'Check the station'};
  let threaded;
  bridge.invoke=(cmd,args)=>{
    if(cmd!=='matrix_thread_ping_post')return originalInvoke(cmd,args);
    threaded=args;return Promise.resolve({posted:true,room_id:args.room,guild_id:args.guild_id,thread_root:args.thread_root,event_id:'$powerPost'});
  };
  await w.Chat.openPing();const ticket=host.firstElementChild.shadowRoot.querySelector('[data-ticket="ping"]');
  ticket.querySelector('[data-kind="status"]').click();
  await until(()=>ticket.querySelectorAll('.pg-refs [role=listitem]').length===2);
  check('thread destination stays visible and fixed',!ticket.querySelector('.pg-room') && words(ticket).includes('Thread in SN.Corporation'));
  key(w,ticket.querySelector('.pg-note'),'Enter');await until(()=>threaded);
  check('standalone thread ping reaches its original root as its current speaker',threaded?.thread_root==='$power' && threaded.room===ROOM && threaded.expected_actor===w.Chat._state.networks.find(n=>n.guild_id===threaded.guild_id)?.user_id);
  check('the text reply target survives object posting',w.Chat._state.replyTo?.event_id==='$child' && H.posts.length===1);
  w.Chat._state.replyTo=null;bridge.invoke=originalInvoke;

  // Your own ping: ⋯ offers Remove for everyone.
  console.log('— Comms: Remove for everyone on your own card');
  w.Chat.onTimeline({ guild_id: w.Chat._state.guildId, room_id: ROOM, messages: [pingMsg('$mine', { self: true, sender: '@1-194:matrix.beta.playstructs.com', sender_name: 'Marklifer', player_id: '1-194', ping: { v: 1, kind: 'raid_warning', subject: { kind: 'planet', id: '2-15361' }, refs: [{kind:'fleet',id:'9-77'}], note: '' } })] });
  const mine = await until(() => d.querySelector('.chat-ping[data-ping="raid_warning"]'));
  check('Raid warning lands as its card', !!mine && words(mine.querySelector('.chat-ping-kind')) === 'Raid warning');
  let watched;
  bridge.invoke = (command, args) => {
    if (command !== 'mcp_raid_view_open') return originalInvoke(command, args);
    watched = args; return Promise.resolve();
  };
  mine.querySelector('.chat-ping-actions button').click();
  await tick();
  check('the map can return to this exact warning and speaker',watched?.warningRoute===w.StructsRaidWarningRoute(w.Chat._state.guildId,ROOM,'$mine',w.Chat._state.networks.find(n=>n.guild_id===w.Chat._state.guildId).user_id));
  check('the warning opens the map of the reported planet', watched?.planetId === '2-15361' && !watched.fleetId);
  const fleetButton = [...mine.querySelectorAll('.chat-ping-actions button')].find(b=>b.textContent==='Open fleet map 9-77');
  fleetButton?.click();await tick();
  check('a linked fleet opens its own map from the warning', !!fleetButton && watched?.fleetId === '9-77' && !watched.planetId);
  const rally = w.StructsPing.card(pingMsg('$rally-map', {ping:{
    kind:'rally', raid:{planet:'2-50'}, home:'2-90', asks:['watch']
  }}), {roomId:ROOM});
  const copy = w.StructsPing.card(pingMsg('$dm-rally', {ping:{
    kind:'rally', raid:{planet:'2-50'}, direct:true, guild_room_id:'!guild:test', guild_event_id:'$original/raid'
  }}), {guildId:'0-5#1-271',roomId:'!dm:test',directRoom:true});
  let destination;
  bridge.invoke = (command,args) => {
    if(command === 'open_console_window'){destination=args.route;return Promise.resolve();}
    if(command === 'mcp_raid_view_open'){watched=args;return Promise.resolve();}
    return originalInvoke(command,args);
  };
  const inspectDefences = [...mine.querySelectorAll('button')].find(b=>b.textContent==='Inspect planet defences');
  inspectDefences?.click();await tick();
  check('the raid warning opens the exact defending planet',destination==='spectator/planet/2-15361/guards');
  const originalRally = [...copy.querySelectorAll('button')].find(b=>b.textContent==='Open original rally');
  originalRally?.click();await tick();
  check('the direct copy opens the original guild event under the secondary Comms account', destination==='comms/0-5%231-271/!guild%3Atest/event/%24original%2Fraid');
  check('the direct copy directs responses to the guild post', !copy.querySelector('[data-answer],.chat-ping-whobtn'));
  watched = null; rally.querySelector('.chat-ping-actions button').click(); await tick();
  check('a rally opens the planet under attack when an attacker home is also listed', watched?.planetId === '2-50');
  let tallyArgs,answersPosted=0;
  bridge.invoke = async (command,args)=>{
    if(command!=='mcp_rally_tally')return originalInvoke(command,args);
    tallyArgs=args;
    return {guild_id:args.guildId,room_id:args.roomId,event_id:args.eventId,tally:{keys:[]},
      payoff:{event_id:args.eventId,planet:'2-50',outcome:{word:'repelled'}}};
  };
  const closed=w.StructsPing.card(pingMsg('$closed', {ping:{kind:'rally',raid:{planet:'2-50'},asks:['watch']}}),{
    guildId:'0-5#1-271',roomId:'!guild:test',actor:'@1-271:test',current:()=>true,
    reactInSource:async()=>{answersPosted++;return true;}
  });
  await tick();closed.querySelector('[data-answer=":contributing:"]').click();
  check('a closed rally uses the receiving Matrix session and exposes its recorded result',
    tallyArgs?.userId==='@1-271:test'&&tallyArgs?.guildId==='0-5#1-271'&&tallyArgs?.roomId==='!guild:test'
    &&closed.querySelector('.chat-ping-outcome').textContent==='Rally closed · Raid repelled'&&answersPosted===0);
  bridge.invoke=(cmd,args)=>cmd==='mcp_rally_tally'?Promise.resolve({guild_id:args.guildId,room_id:args.roomId,event_id:args.eventId,tally:{keys:[]}}):originalInvoke(cmd,args);
  let finishAnswer;
  const activeRally=w.StructsPing.card(pingMsg('$active',{ping:{kind:'rally',raid:{planet:'2-50'}}}),{
    guildId:'0-5',roomId:'!guild:test',actor:'@1-271:test',current:()=>true,
    reactInSource:()=>{answersPosted++;return new Promise(resolve=>{finishAnswer=resolve;});}
  });
  await tick();
  const respond=activeRally.querySelector('button[data-answer=":contributing:"]');
  respond.click();respond.click();
  check('a pending rally answer is submitted once',answersPosted===1&&respond.disabled);
  finishAnswer(true);await tick();
  check('the confirmed answer is ready to toggle again',respond.getAttribute('aria-pressed')==='true'&&!respond.disabled);
  bridge.invoke = originalInvoke;
  mine.querySelector('.chat-ping-more').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  const rm = [...mine.querySelectorAll('.chat-ref-menu-item')].find((a) => words(a) === 'Remove for everyone');
  check('…its ⋯: Open the subject, then Remove for everyone (the poster only)', !!rm && /^Open .*2-15361$/.test(words(mine.querySelector('.chat-ref-menu-item'))));
  rm.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await until(() => H.redacted.length === 1);
  check('…which redacts it', (H.redacted[0] || {}).event_id === '$mine' && H.redacted[0].room === ROOM, JSON.stringify(H.redacted));
  const theirs = d.querySelector('.chat-ping[data-ping="need_power"] .chat-ping-more');
  theirs.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  check('…someone else\'s card never offers it', ![...d.querySelectorAll('.chat-ping[data-ping="need_power"] .chat-ref-menu-item')].some((a) => /Remove/.test(words(a))));

  // ⌘K in Comms: rooms first, then subjects (B12:3).
  console.log('— Comms: ⌘K rooms first');
  d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true }));
  const pal = await until(() => { const p = d.getElementById('chat-palette'); return p && !p.classList.contains('hidden') && p; });
  check('⌘K opens the Command palette (dialog, combobox + grouped listbox)', !!pal && pal.getAttribute('role') === 'dialog' && !!pal.querySelector('[role=combobox]') && !!pal.querySelector('[role=listbox]'));
  const field = pal.querySelector('[role=combobox]');
  field.value = 'SN';
  field.dispatchEvent(new w.Event('input', { bubbles: true }));
  await tick();
  check('…a room is a ROOM row in the Rooms group', [...pal.querySelectorAll('.chat-palette-group')].map((g) => g.getAttribute('aria-label'))[0] === 'Rooms' && /^ROOM/.test(words(pal.querySelector('.chat-palette-row .sui-text-hint:last-child'))), words(pal));
  field.value = '4-4';
  field.dispatchEvent(new w.Event('input', { bubbles: true }));
  const subjRow = await until(() => pal.querySelector('.chat-palette-row[data-type="subject"]'));
  check('…an id is a subject row after the rooms, with its verbs (⇧↵ Dossier)', !!subjRow && /⇧↵ Dossier/.test(words(subjRow.querySelector('.chat-palette-keys'))) && /Substation/.test(words(subjRow)), subjRow && words(subjRow));
  key(w, field, 'Enter', { shiftKey: true });
  await until(() => H.dossiers.length === 1);
  check('…Enter opens its Dossier popped out beside the room', (H.dossiers[0] || {}).kind === 'substation' && H.dossiers[0].id === '4-4', JSON.stringify(H.dossiers));
  check('…and the palette goes', pal.classList.contains('hidden'));

  // ACTING AS (B12:4).
  console.log('— Comms: ACTING AS');
  const acting = d.getElementById('chat-acting');
  check('the window names its one identity: Acting as Marklifer · 1-194 ▾', !!acting && words(acting) === 'Acting as Marklifer · 1-194 ▾', acting && words(acting));
  acting.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  const am = await until(() => d.getElementById('chat-acting-menu') && d.getElementById('chat-acting-menu').querySelectorAll('[role=menuitemradio]').length >= 3 && d.getElementById('chat-acting-menu'));
  const groups = am ? [...am.querySelectorAll('.chat-acting-group')].map(words) : [];
  check('…its menu: Primary, then Replicants (a group with nothing in it is not drawn)', groups.join('|') === 'Primary|Replicants · 2', groups.join('|'));
  check('…the current identity is checked', !!am && am.querySelector('[aria-checked="true"]').getAttribute('data-player') === '1-194');
  const brask = am && am.querySelector('[data-player="1-4127"]');
  brask.dispatchEvent(new w.MouseEvent('click', { bubbles: true, altKey: true }));
  await until(() => H.opened.length === 1);
  check('⌥-pick opens a second Comms window as that identity', (H.opened[0] || {}).playerId === '1-4127', JSON.stringify(H.opened));
  w.__HARNESS_EMIT__('matrix::acting_as', { from: 'command', player_id: '1-4219', name: 'Tollan-3' });
  const band = await until(() => d.querySelector('.chat-band.pg-band'));
  check('Command switched: Comms offers it — Command acts as Tollan-3 · 1-4219', !!band && /^Command acts as Tollan-3 · 1-4219/.test(words(band)), band && words(band));
  const bb = band ? [...band.querySelectorAll('a')].map(words) : [];
  check('…Act as Tollan-3 here · Keep Marklifer', bb.join('|') === 'Act as Tollan-3 here|Keep Marklifer', bb.join('|'));
  band.querySelector('[data-act="keep"]').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  check('…Keep clears it; nothing switched', !d.querySelector('.pg-band') && words(d.getElementById('chat-acting')) === 'Acting as Marklifer · 1-194 ▾');
  w.__HARNESS_EMIT__('matrix::acting_as', { from: 'comms', player_id: '1-4219', name: 'Tollan-3' });
  await tick();
  check('…its own announcement is not offered back to itself', !d.querySelector('.pg-band'));
  check('no page errors', (w.__HARNESS_ERRORS__ || []).length === 0, (w.__HARNESS_ERRORS__ || []).join('; '));
  w.close();
}

// The composer's Ping ▸: the same Ticket, for this room, with nothing fixed.
{
  console.log('— Comms: the composer\'s Ping ▸');
  const { w, d } = await openChat();
  await w.Chat.openRoom(ROOM);
  await tick(60);
  const bar = d.getElementById('chat-composer-host');
  check('Send is the only action in the composer', bar.querySelectorAll('.sui-action-bar-btn-group a').length === 1 && !!bar.querySelector('#chat-send'));
  const input = d.getElementById('chat-input');
  input.value = '';
  const tabE = new w.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
  input.dispatchEvent(tabE);
  check('…keyboard reachable: Tab on an empty line moves on to it (not swallowed by completion)', !tabE.defaultPrevented);
  input.value = 'net';
  const tab2 = new w.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
  input.dispatchEvent(tab2);
  check('…while Tab on a typed word still completes', tab2.defaultPrevented);
  input.value = '';
  input.value = '/ping';
  input.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  const host = await until(() => d.getElementById('chat-ping-host'));
  const sr = await until(() => { const b = host && host.firstElementChild; return b && b.shadowRoot && b.shadowRoot.querySelector('section[data-ticket="ping"]') && b.shadowRoot; });
  const tk = sr && sr.querySelector('section[data-ticket="ping"]');
  check('/ping opens the Ping Ticket above the composer (chat-ping.js, not a second picker)',
    !!tk && host.getAttribute('data-room') === ROOM && host.nextElementSibling && host.nextElementSibling.id === 'chat-composer-host');
  const kindFocused = await until(() => tk && sr.activeElement === tk.querySelector('.pg-kind-menu [role="menuitemradio"]'));
  check('…with no kind and no subject fixed: Kind ▾ opens on its first item',
    !!tk && !tk.querySelector('.pg-kind-menu').classList.contains('hidden') && !!kindFocused && ![...tk.querySelectorAll('dl.eff dt')].some((x) => words(x) === 'Subject'), tk && words(tk).slice(0, 120));
  await until(() => tk && /12 members/.test(words(tk.querySelector('.pg-room'))));
  check('…Post in on this room', !!tk && words(tk.querySelector('.pg-room')) === 'SN.Corporation · 12 members ▾', tk && words(tk.querySelector('.pg-room')));
  check('no page errors (composer Ping ▸)', (w.__HARNESS_ERRORS__ || []).length === 0, (w.__HARNESS_ERRORS__ || []).join('; '));
  w.close();
}

{
  const dom = new JSDOM('<main></main>', {runScripts: 'outside-only'});
  const w = dom.window, calls = [];
  w.__TAURI__ = {core: {invoke: async (cmd, {ids}) => {
    calls.push(Array.from(ids));
    return {refs: ids.slice(0, 8).map(id => ({id, kind: 'substation'}))};
  }}};
  w.eval(readFileSync(resolve(repo, 'frontend/chat-ping.js'), 'utf8'));
  for (let group = 0; group < 3; group++) {
    const refs = Array.from({length: 4}, (_, i) => ({id: '4-' + (group * 3 + i), kind: 'substation'}));
    w.document.body.append(w.StructsPing.card({event_id: String(group), ping: {kind: 'status', refs}}));
  }
  await tick();
  calls.length = 0;
  w.StructsPing.refresh(); await tick();
  check('ten distinct objects refresh in two native-sized batches despite overlapping messages',
    calls.map(ids => ids.length).join(',') === '8,2' && new Set(calls.flat()).size === 10 &&
    calls.flat().every(id => w.StructsPing._live[id]?.card?.id === id));
  w.close();
}

console.log(failures ? '\n' + failures + ' failing check(s)' : '\nall ping checks ok');
process.exit(failures ? 1 : 0);
