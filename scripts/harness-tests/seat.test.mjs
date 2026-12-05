// Seats: Orrin holds Vesk's Orders through a shared deck (P6-D; DESIGN §2 Deck /
// seat, N14, D6; boards B13:4, 4a, 4b; K0 part 21 Activity).
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/seat.test.mjs
//
// A two-app simulation: two Command windows, Vesk · 1-195 over the Orders world
// (`?fixture=orders&deck=1`) and Orrin · 1-311 (`?fixture=decks&as=orrin`),
// share one room (window.__SEAT_ROOM__). Vesk's Share puts the deck code there
// with Vesk's seat and Can hold, Direct to Orrin; Orrin opens it from ⌘K and
// presses Hold ▾ › Stand down; the frame reaches Vesk's app (the fixture's
// mirror of mcp/seat.rs: grantee, live code, Can hold, Stand down / Hold all /
// resume only), which holds Vesk's Orders and logs it GUILD in Vesk's Activity.
// Without the grant — and after ▲ Revoke code — the same act holds nothing.
// The trust check itself is Rust's and is tested there
// (`cargo test --bin structs-app -- seat::`).
import { load } from './decks.test.mjs';

let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ok ' : 'FAIL ') + name + (ok || detail == null ? '' : ' — ' + detail));
  if (!ok) failures++;
}
async function until(fn, ms = 15000) {
  const t0 = Date.now();
  for (;;) { let v = null; try { v = fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t0 > ms) return null; await new Promise((r) => setTimeout(r, 25)); }
}
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const fold = (s) => String(s || '').replace(/[\s ]+/g, ' ').trim();
const words = (n) => fold(n && n.textContent);
const said = (n) => words(n).replace(/^✓\s*/, '✓ ');
const calls = (w, cmd) => w.__HARNESS_CALLS__.filter((c) => c.cmd === cmd);
const key = (w, target, k, o = {}) => target.dispatchEvent(new w.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, o)));

const room = { decks: {}, deliver: null };

// ── Vesk's app: Share Night shift · Vesk's seat · Can hold · Direct Orrin ──
console.log('— Vesk shares Night shift with Vesk\'s seat and Can hold (B13:4)');
const vdom = await load('?fixture=orders&deck=1#/deck/Night-shift', { room });
const V = vdom.window, vd = V.document;
await until(() => V.Command && vd.querySelector('#dk-head [data-act="deck-share"]'), 20000);
vd.querySelector('#dk-head [data-act="deck-share"]').click();
const vtk = () => vd.querySelector('#dk-tk section[data-ticket]');
await until(() => vtk() && vtk().querySelector('[data-plan]'));
vtk().querySelector('[role=radiogroup] [data-value="owner"]').click();
await tick(20);
vtk().querySelector('[data-act="can-hold"]').click();
await tick(20);
const to = vtk().querySelector('#dk-share-to');
to.value = '1-311';
to.dispatchEvent(new V.Event('input', { bubbles: true }));
await tick(30);
key(V, vtk(), 'Enter', { metaKey: true });
await until(() => Object.keys(room.decks).length === 1);
const CODE = Object.keys(room.decks)[0];
check('the code is in the room Vesk and Orrin share, Vesk\'s seat with Can hold', room.decks[CODE] && room.decks[CODE].rec.seat.kind === 'owner' && room.decks[CODE].rec.seat.can_hold === true && room.decks[CODE].sender === '1-195', CODE);
const VH = V.__HARNESS_DECKS__, VO = V.__HARNESS_ORDERS__;
check('Vesk\'s app holds the grant: Orrin, this code, Can hold (the right lives in the receiving app)', VH.shares.some((s) => s.code === CODE && s.grantee === '1-311' && s.can_hold && s.seat === 'owner'));
room.deliver = (frame) => V.__HARNESS_SEAT__.receive(frame);

// ── Orrin's app: the code in ⌘K (B13:4a) ──
console.log('— Orrin opens the code in ⌘K (B13:4a, 4b)');
const odom = await load('?fixture=decks&as=orrin#/sitrep', { room });
const O = odom.window, od = O.document;
await until(() => O.Command && od.getElementById('cmd-k'), 20000);
od.getElementById('cmd-k').click();
const host = await until(() => od.querySelector('.cmd-palette'), 4000);
const pf = host.querySelector('iframe').contentWindow;
await until(() => pf.Board && pf.Board.Terminal && pf.document.getElementById('tm-cmd') && !pf.document.getElementById('tm-palette').hidden, 20000);
const pd = pf.document, cmd = pd.getElementById('tm-cmd');
cmd.value = 'DECK ' + CODE.toLowerCase().replace(/-/g, ' ');
cmd.dispatchEvent(new pf.Event('input', { bubbles: true }));
const row = await until(() => pd.querySelector('[data-deck-row]'), 8000);
check('a deck code is a subject: one Deck row', !!row && pd.querySelectorAll('[data-deck-row]').length === 1);
check('…DECK · Night shift · Vesk\'s seat · can hold · 2 tabs · 8 cards', /^DECK · Night shift · Vesk’s seat · can hold · 2 tabs · 8 cards/.test(words(row)), words(row));
check('…↵ Add to My decks · ⌥↵ Open once', /↵Add to My decks/.test(words(row)) && /⌥↵Open once/.test(words(row)), words(row));
check('…Reads Vesk · 1-195 · read only · can hold, then the cards about Vesk', /Reads Vesk · 1-195 · read only · can hold · Power/.test(words(row.querySelector('.dk-l1'))), words(row.querySelector('.dk-l1')));
check('…Stays as named: the tabs and the named subjects', /^Stays as named · Overnight · Economy · Overnight · Kestrin · Ridgeline · 10-4$/.test(words(row.querySelector('.dk-l2'))), words(row.querySelector('.dk-l2')));
const rowEl = row.closest('.tm-suggest-row');
check('the row says it all to a screen reader', /^Deck Night shift, Vesk’s seat, can hold, 2 tabs, 8 cards\. Enter: Add to My decks\. Option Enter \(Alt Enter\): Open once\.$/.test(rowEl.getAttribute('aria-label')), rowEl.getAttribute('aria-label'));
cmd.dispatchEvent(new pf.KeyboardEvent('keydown', { key: 'Enter', altKey: true, bubbles: true, cancelable: true }));
await until(() => O.location.hash === '#/code/' + CODE && od.querySelector('#dk-head [data-seat]'), 8000);
check('⌥↵ opens it once: the deck, read only, on Vesk\'s seat', O.location.hash === '#/code/' + CODE && words(od.querySelector('#dk-head [data-seat]')) === 'Vesk’s seat · read only · can hold', words(od.getElementById('dk-head')));
check('…the palette closes', host.classList.contains('hidden'));
const strip = () => od.getElementById('cmd-status');
await until(() => /Vesk’s Orders 12 running/.test(words(strip())), 8000);
check('the strip is Vesk\'s: Vesk\'s Orders 12 running · 1 holding · 1 blocked by power (14 Orders: Keep me powered is Infuse\'s room rule)', words(strip().querySelector('[data-status="seat"]')) === 'Vesk’s Orders 12 running · 1 holding · 1 blocked by power', words(strip()));
const hold = () => od.getElementById('dk-seat-hold');
check('…ending in Hold ▾, "Hold Vesk\'s Orders, menu"', hold() && hold().getAttribute('aria-label') === 'Hold Vesk’s Orders, menu' && hold().getAttribute('aria-haspopup') === 'menu');
check('no plan, no Pause signer, no signed act on a seat', !od.querySelector('#dk-seat [data-plan]') && !/Pause signer/.test(words(od.body)));
check('the seat\'s cards about Vesk read Vesk, read only: Orders · Vesk, Power · Vesk … draw 92%', /Orders · Vesk/.test(words(od.getElementById('dk-seat'))) && /Power · Vesk\s*read only\s*\S+ of \S+ · draw 92%/.test(words(od.getElementById('dk-seat'))), words(od.getElementById('dk-seat')));

// ── Hold ▾ › Stand down (B13:4b) ──
console.log('— Hold ▾ › Stand down reaches Vesk\'s app, under Vesk\'s grant');
hold().click();
const menu = od.querySelector('#cmd-status [role=menu]');
check('Hold ▾ has two items: Stand down · 6 Orders, Hold all Orders · 14', menu && [...menu.querySelectorAll('[role=menuitem]')].map((b) => b.textContent).join('|') === 'Stand down · 6 Orders|Hold all Orders · 14', menu && words(menu));
menu.querySelector('[data-menu="stand_down"]').click();
const toastEl = await until(() => od.querySelector('#tk-float [data-seat-toast]'), 8000);
check('Orrin: ✓ Stood down 6 Orders on Vesk\'s seat · Orrin · until Vesk resumes + Resume 6', toastEl && said(toastEl.querySelector('[role=status]')) === '✓ Stood down 6 Orders on Vesk’s seat · Orrin · until Vesk resumes'
  && words(toastEl.querySelector('[data-act="seat-resume"]')) === 'Resume 6', words(toastEl));
check('…the toast takes focus', od.activeElement === toastEl);
check('…and the strip reads Vesk\'s Orders 6 running · 7 holding · 1 blocked by power', /^Vesk’s Orders 6 running · 7 holding · 1 blocked by power/.test(words(strip().querySelector('[data-status="seat"]'))), words(strip()));
const sentHold = calls(O, 'mcp_seat_hold')[0];
check('Orrin\'s app sent one act: {code, scope stand_down, owner 1-195}', sentHold && sentHold.args.code === CODE && sentHold.args.scope === 'stand_down' && sentHold.args.owner === '1-195', JSON.stringify(sentHold && sentHold.args));
const heldNow = VO.status().held;
check('Vesk\'s app held exactly the six that spend charge', heldNow.length === 6 && ['defend', 'response', 'raid', 'patrol', 'build', 'rebuild_losses'].every((id) => heldNow.includes(id)), heldNow.join(','));
check('…each held by Orrin (the row says who)', heldNow.every((id) => VO.row(id).hold.by === 'Orrin'));
const gl = VO.lines.filter((l) => l.actor === 'GUILD' && /stood down/.test(l.words));
check('Vesk\'s feed: GUILD Orrin stood down 6 Orders · Vesk\'s seat', gl.length === 1 && gl[0].words === 'Orrin stood down 6 Orders · Vesk’s seat' && gl[0].subject.id === '1-311', JSON.stringify(gl));

// Vesk's Activity: By Guild shows it.
V.location.hash = '#/orders/activity';
await until(() => vd.querySelector('#cmd-native-orders [role="radiogroup"]'), 15000);
const by = [...vd.querySelectorAll('#cmd-native-orders [role="radiogroup"] [role="radio"]')];
const guild = by.find((r) => /^Guild/.test(r.textContent));
check('Vesk\'s Activity counts it under By · Guild', guild && /^Guild 5$/.test(fold(guild.textContent)), by.map((r) => fold(r.textContent)).join('|'));
guild.click();
await until(() => /Orrin stood down 6 Orders/.test(words(vd.getElementById('cmd-native-orders'))), 8000);
const log = vd.querySelector('#cmd-native-orders [role="log"]');
check('…and draws the line: GUILD Orrin stood down 6 Orders · Vesk\'s seat', /GUILD\s*Orrin stood down 6 Orders · Vesk’s seat/.test(words(log)), words(log).slice(0, 200));

// ── Resume 6 from the seat: only what the seat held ──
console.log('— Resume 6 (the seat\'s own hold, while the code is live)');
toastEl.querySelector('[data-act="seat-resume"]').click();
await until(() => VO.status().held.length === 0, 8000);
check('Resume 6 resumes the six on Vesk\'s app', VO.status().held.length === 0);
check('…GUILD Orrin resumed 6 Orders · Vesk\'s seat', VO.lines.some((l) => l.actor === 'GUILD' && l.words === 'Orrin resumed 6 Orders · Vesk’s seat'));
await until(() => /Resumed 6 Orders on Vesk’s seat/.test(words(od.querySelector('#tk-float'))), 5000);
check('Orrin: ✓ Resumed 6 Orders on Vesk\'s seat', /✓\s*Resumed 6 Orders on Vesk’s seat/.test(words(od.querySelector('#tk-float'))), words(od.querySelector('#tk-float')));

// ── Refused: a spoofed sender, no grant, a read-only seat, a revoked code ──
console.log('— refused without the grant');
check('a frame from anyone but the grantee gets no answer and holds nothing', V.__HARNESS_SEAT__.receive({ v: 1, op: 'hold', code: CODE, owner: '1-195', scope: 'stand_down', sender: '1-666' }) === null && VO.status().held.length === 0);
check('a seat carries Hold only: no pause, no signed act', V.__HARNESS_SEAT__.receive({ v: 1, op: 'pause_signer', code: CODE, sender: '1-311' }).ok === false && VO.status().held.length === 0);
// Vesk revokes: ▲ Revoke code.
await V.StructsDecks.revoke(CODE);
hold().click();
od.querySelector('#cmd-status [role=menu] [data-menu="all"]').click();
await until(() => /not done/.test(words(od.querySelector('#tk-float'))), 8000);
check('after ▲ Revoke code: Hold all not done · code revoked', /Hold all not done · code revoked/.test(words(od.querySelector('#tk-float'))) && VO.status().held.length === 0, words(od.querySelector('#tk-float')));
// No grant at all: Vesk's app never answers.
VH.shares.length = 0;
hold().click();
od.querySelector('#cmd-status [role=menu] [data-menu="stand_down"]').click();
await until(() => /Stand down not done/.test(words(od.querySelector('#tk-float'))), 8000);
check('no grant in Vesk\'s app: no answer, nothing held (Stand down not done · Vesk\'s app did not answer)', /Stand down not done · Vesk’s app did not answer/.test(words(od.querySelector('#tk-float'))) && VO.status().held.length === 0, words(od.querySelector('#tk-float')));
check('Vesk\'s feed has no hold Orrin did not have the right to', VO.lines.filter((l) => l.actor === 'GUILD' && /stood down|held/.test(l.words)).length === 1);

vdom.window.close();
odom.window.close();
console.log(failures ? `\n${failures} FAILED` : '\nall ok');
process.exit(failures ? 1 : 0);
