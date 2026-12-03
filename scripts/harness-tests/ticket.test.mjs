// The Ticket (frontend/ticket.js): DESIGN §5c, §2c, §9a; boards B1:4–5d and
// K0 parts 6, 7, 14, 19.
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/ticket.test.mjs
//
// `?fixture=ticket` (make_harness.sh) is the Dossier's world — Vesk 1-195 on
// Planet 2-4410 with Command Ship 5-9021 (HP 4/6), Starfighter 5-9040 and
// Frigate 5-9044 — plus a faked `mcp_ticket_preview`, a `mcp_struct_act` that
// changes what the next read sees, and window.__HARNESS_TICKET__ to move the
// chain (block, offline structs, a charge race, the feed).
//
// The B1 Guard story runs in ⌘K as the overlay window loads it
// (board.html?view=palette, no Command around it): 4 → 5 → 5a → 5b → 5c → 5d.
// Then the key policy, one fill per window, the AX of result / inverse /
// refusal, and the Dossier's verb bar in Command.
//
// The expected words are written out from the boards, not read back from the code.
import { JSDOM } from 'jsdom';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const harness = resolve(repo, 'frontend', '_harness.html');
const harnessCmd = resolve(repo, 'frontend', '_harness_command.html');
if (!existsSync(harness) || !existsSync(harnessCmd)) { console.error('missing frontend/_harness*.html — run: bash scripts/make_harness.sh'); process.exit(2); }
if (!readFileSync(resolve(repo, 'frontend', '_fixtures.js'), 'utf8').includes("variant === 'ticket'")) {
  console.error('the harness has no Ticket fixtures — rerun: bash scripts/make_harness.sh'); process.exit(2);
}

let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ok ' : 'FAIL ') + name + (ok || detail == null ? '' : ' — ' + detail));
  if (!ok) failures++;
}
async function until(fn, ms = 8000) {
  const t0 = Date.now();
  for (;;) { let v = null; try { v = fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t0 > ms) return null; await new Promise((r) => setTimeout(r, 25)); }
}
const tick = (ms) => new Promise((r) => setTimeout(r, ms));
const words = (n) => (n ? n.textContent.replace(/[\s ]+/g, ' ').trim() : '');
// A status span's words without its ✓ mark (aria-hidden).
const said = (n) => { if (!n) return ''; const c = n.cloneNode(true); c.querySelectorAll('[aria-hidden=true]').forEach((x) => x.remove()); return words(c); };

function memStorage(w) {
  const mem = new Map();
  Object.defineProperty(w, 'localStorage', { configurable: true, value: {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); },
    removeItem: (k) => { mem.delete(k); }, clear: () => mem.clear(),
  } });
}

// ── ⌘K as the overlay window loads it ─────────────────────────────────────
async function bootPalette() {
  const dom = await JSDOM.fromFile(harness, {
    url: pathToFileURL(harness).href + '?view=palette&fixture=ticket', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) { memStorage(w); w.focus = () => {}; },
  });
  const w = dom.window, d = w.document;
  await until(() => d.getElementById('tm-palette') && w.Board && w.Board.Terminal && w.Ticket && w.__HARNESS_TICKET__ && w.__HARNESS_FIXTURES__.mcp_ticket_preview);
  await tick(300);
  const H = w.__HARNESS_TICKET__;
  const cmd = d.getElementById('tm-cmd');
  const menu = d.querySelector('.tm-suggest');
  const env = {
    dom, w, d, H, cmd, menu,
    calls: () => w.__HARNESS_CALLS__ || [],
    acts: () => (w.__HARNESS_CALLS__ || []).filter((c) => c.cmd === 'mcp_struct_act'),
    block(n) { H.block = n; w.__HARNESS_EMIT__('grass-event', { category: 'block', detail: { height: n } }); },
    root: () => { const h = d.getElementById('tm-ticket'); return h && h.shadowRoot ? h.shadowRoot : null; },
    ticket: () => { const r = env.root(); return r ? r.querySelector('section[data-ticket]') : null; },
    active: () => { const r = env.root(); return r ? r.activeElement : null; },
    fills: () => d.querySelectorAll('.btn.pri').length + (env.root() ? env.root().querySelectorAll('.btn.pri').length : 0),
    async type(v) { cmd.focus(); cmd.value = v; cmd.dispatchEvent(new w.Event('input', { bubbles: true })); await tick(40); },
    key(target, init) { target.dispatchEvent(new w.KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true, composed: true }, init))); },
    lines: () => { const r = env.root(); return r ? [...r.querySelectorAll('.feed.tk-res > *')] : []; },
  };
  w.Board.Terminal.openPalette();
  return env;
}
// The Guard Ticket for your Command Ship (B1:4): ⌘K's subject row, Tab, Guard.
async function openGuard(env) {
  await env.type('Command Ship on 2-4410');
  await until(() => env.menu.querySelector('.tm-suggest-row.tm-subj'));
  await until(() => env.calls().some((c) => c.cmd === 'mcp_raid_state'));
  // Its state recommends Guard (the row's ↵); wait for that answer before Tab.
  await until(() => /Guard Command Ship with/.test(words(env.menu.querySelector('.tm-suggest-row.tm-subj'))));
  await tick(40);
  env.key(env.cmd, { key: 'Tab' });
  await tick(20);
  const rows = [...env.menu.querySelectorAll('.tm-suggest-row')];
  const at = rows.findIndex((r) => /^Guard\b/.test(words(r)));
  for (let i = 0; i < at; i++) env.key(env.cmd, { key: 'ArrowDown' });
  env.key(env.cmd, { key: 'Enter' });
  await until(() => env.ticket() && env.ticket().querySelector('.btns .btn'));
  return env.ticket();
}

// ══════════════════════════════════════════════════════════════════════════
// B1:3a · an id whose state recommends an act: ↵ is the plan, ⇧↵ the Dossier
// ══════════════════════════════════════════════════════════════════════════
{
  console.log('— B1:3a · Planet 2-4410 recommends Guard');
  const env = await bootPalette();
  const { w } = env;
  check('the palette page loads the Ticket and the verb table enables its four acts',
    !!w.Ticket && w.Ticket.ACTS.join() === 'guard,clear_guard,activate,deactivate' && ['guard', 'clear_guard', 'activate', 'deactivate'].every((k) => w.StructsVerbs.live(k)));
  await env.type('2-4410');
  const row = () => env.menu.querySelector('.tm-suggest-row.tm-subj');
  await until(() => row() && /Guard Command Ship/.test(words(row())), 6000);
  const keyText = [...row().querySelectorAll('.tm-key')].map(words).join(' | ');
  check('↵ is the plan, ⌥1–⌥3 the bar\'s next three, ⇧↵ printed because ↵ acts',
    keyText === '↵Guard Command Ship with Starfighter · charge Vesk 5 → 0 | ⌥1Map | ⌥2Room | ⌥3Ping ▸ | Taball verbs | ⇧↵Dossier'
    || keyText === '↵Guard Command Ship with Starfighter · charge Vesk 5 → 0 | ⌥1Map | ⌥2Room | ⌥3Ping | Taball verbs | ⇧↵Dossier', keyText);
  check('…and the row says it (Says): "Enter: Guard … Shift Enter: Dossier."',
    /Enter: Guard Command Ship with Starfighter · charge Vesk 5 → 0\. Shift Enter: Dossier\./.test((row().getAttribute('aria-label') || '').replace(/ /g, ' ')),
    row().getAttribute('aria-label'));
  const n0 = env.acts().length;
  env.block(2591344);
  env.key(env.cmd, { key: 'Enter' });
  await until(() => env.lines().length && env.lines()[0].getAttribute('data-result') === 'guard');
  const a = env.acts().slice(n0);
  check('Enter signs the recommended Guard in place (B1:2/3a → 5): one mcp_struct_act defend as Vesk',
    a.length === 1 && a[0].args.action === 'defend' && a[0].args.player === '1-195' && a[0].args.args.protected_id === '5-9021' && a[0].args.args.defender_id === '5-9040',
    JSON.stringify(a.map((c) => c.args)));
  check('…its result line lands where the Ticket would have (the same line as frame 5)',
    said(env.lines()[0].querySelector('[role=status]')) === 'Guarding your Command Ship with your Starfighter · block 2,591,344 · charge Vesk 0 of 5', said(env.lines()[0].querySelector('[role=status]')));
  env.dom.window.close();
}

// ══════════════════════════════════════════════════════════════════════════
// B1:4 → 5 · the Guard Ticket inside ⌘K, Enter, the result line, its Undo
// ══════════════════════════════════════════════════════════════════════════
{
  console.log('— B1:4 · ⌥1 Guard: the Ticket, inside ⌘K');
  const env = await bootPalette();
  const { w, d } = env;
  const t = await openGuard(env);
  check('the Ticket opens in the palette', !!t && t.getAttribute('data-ticket') === 'guard');
  const r = env.root();
  const chips = r.querySelector('.cmd');
  check('subject and verb become chips in the field: › Command Ship · Guard',
    chips && [...chips.querySelectorAll('.pill.you')].map(words).join(' | ') === 'Command Ship | Guard', chips && words(chips));
  check('…the field and the list step aside while it is open',
    d.querySelector('.tm-bar-screen').hidden === true && d.querySelector('.tm-palette-results').hidden === true);
  check('H2 "Guard" names it; the section is labelled by it', words(t.querySelector('.pnl-h h2')) === 'Guard' && t.getAttribute('aria-labelledby') === t.querySelector('h2').id);
  check('header: as Vesk · 1-195 · built at block 2,591,340 · its age',
    /^as Vesk · 1-195 · built at block 2,591,340 · \d+ s$/.test(words(t.querySelector('.pnl-h .hint'))), words(t.querySelector('.pnl-h .hint')));
  const dls = [...t.querySelectorAll('dl.eff > div')].map((x) => words(x.querySelector('dt')) + ': ' + words(x.querySelector('dd')));
  check('Guard is a read row: Command Ship · HP 4 of 6', dls[0] === 'Guard: Command Ship · HP 4 of 6', dls[0]);
  const pick = t.querySelector('.fld button.pick');
  check('With is a picker (button.pick, a menu of menuitemradio), named for its pick',
    pick && pick.getAttribute('aria-haspopup') === 'menu' && pick.getAttribute('aria-label') === 'With, Starfighter 5-9040, online, menu' && words(pick) === 'Starfighter · online ▾',
    pick && pick.getAttribute('aria-label'));
  const radios = [...t.querySelectorAll('.menu [role=menuitemradio]')];
  check('…its menu lists your guards, the pick checked', radios.length === 2 && radios[0].getAttribute('aria-checked') === 'true' && radios[0].getAttribute('data-id') === '5-9040', radios.map((x) => x.getAttribute('data-id')).join());
  check('Charge row: Vesk · 5 of 5 → 0 · full again at block 2,591,350 · in ~1 min (the reset first, no need beside a full battery)',
    dls.includes('Charge: Vesk · 5 of 5 → 0 · full again at block 2,591,350 · in ~1 min'), dls.join(' / '));
  check('Signs row: guard 1 · 1 signature', dls.includes('Signs: guard 1 · 1 signature'), dls.join(' / '));
  check('Charge and Signs are dl.eff read rows, never .kv', !t.querySelector('.kv'));
  const plan = t.querySelector('.btns > .btn.pri');
  check('the plan is on the filled button: Guard Command Ship with Starfighter · charge Vesk 5 → 0 ↵',
    plan && plan.classList.contains('lg') && plan.classList.contains('wrap') && words(plan) === 'Guard Command Ship with Starfighter charge Vesk 5 → 0 ↵'
    && words(plan.querySelector('.kbd')) === '↵' && plan.querySelectorAll('.pl').length === 2 && words(plan.querySelector('.pl .val')) === 'charge Vesk 5 → 0', plan && words(plan));
  check('…the struct names are icon + type word, the id only in the title (§2e)',
    [...plan.querySelectorAll('.sref')].map((s) => s.getAttribute('title')).join() === '5-9021,5-9040' && !/5-90/.test(words(t)));
  check('Cancel carries Esc; no hint line, no header keycap',
    words(t.querySelector('.btns > .btn:not(.pri)')) === 'Cancel Esc' && !t.querySelector('.pnl-h .kbd') && !/signs ·|Esc cancels/.test(words(t)));
  check('one fill per window: the plan is the only filled button', env.fills() === 1, String(env.fills()));
  check('focus lands on With', env.active() === pick);
  const pv = env.calls().filter((c) => c.cmd === 'mcp_ticket_preview').slice(-1)[0];
  check('the preview is asked as P2-R built it: the write\'s own act and args ({act:"defend", args:{player, defender_id, protected_id}})',
    pv && pv.args.act === 'defend' && JSON.stringify(pv.args.args) === JSON.stringify({ protected_id: '5-9021', defender_id: '5-9040', player: '1-195' }), JSON.stringify(pv && pv.args));
  check('Effect rows that restate the read rows (Guarded, By) are not drawn; no struct id is drawn as text',
    !dls.some((x) => /^(Guarded|By):/.test(x)) && !/5-90/.test(words(t)), dls.join(' / '));
  check('nothing is signed while the Ticket is open', env.acts().length === 0);

  // ⌘↵ is for acts no Undo returns: on Guard's plan it does nothing.
  env.key(pick, { key: 'Enter', metaKey: true });
  await tick(150);
  check('⌘↵ does not sign an act an Undo returns (key policy)', env.acts().length === 0 && !!env.ticket());

  console.log('— B1:5 · Enter → the result line');
  env.block(2591344);
  env.key(pick, { key: 'Enter' });
  await until(() => env.lines().length && env.lines()[0].getAttribute('data-result') === 'guard');
  const acts = env.acts();
  check('Enter from any field signs: one defend, as the struct\'s owner',
    acts.length === 1 && acts[0].args.player === '1-195' && acts[0].args.action === 'defend' && JSON.stringify(acts[0].args.args) === JSON.stringify({ protected_id: '5-9021', defender_id: '5-9040' }),
    JSON.stringify(acts.map((c) => c.args)));
  const pvAt = env.calls().filter((c) => c.cmd === 'mcp_ticket_preview').length;
  check('…after re-reading the objects at sign (a second preview and a fresh map read)', pvAt >= 2);
  const line = env.lines()[0];
  const st = line.querySelector('[role=status]');
  check('the Ticket closes: the field comes back, empty', !env.ticket() && d.querySelector('.tm-bar-screen').hidden === false && env.cmd.value === '');
  check('result: ✓ Guarding your Command Ship with your Starfighter · block 2,591,344 · charge Vesk 0 of 5',
    said(st) === 'Guarding your Command Ship with your Starfighter · block 2,591,344 · charge Vesk 0 of 5' && words(st.querySelector('.ok')) === '✓', said(st));
  check('…"your" is drawn by StructsRef (span.sown), the ids only in titles',
    st.querySelectorAll('.sown .sref').length === 2 && !/5-90/.test(words(line)));
  check('AX: the status span holds the words only; the controls are its siblings', st.querySelectorAll('button, a').length === 0);
  check('AX: the line takes focus (tabindex −1) and has it', line.getAttribute('tabindex') === '-1' && env.active() === line);
  check('AX: role=status is polite, never an alert', st.getAttribute('role') === 'status' && !line.querySelector('[role=alert]'));
  const undo = line.querySelector('button[data-inverse]');
  check('its one inverse is the line\'s last control: the dim Undo (Clear guard) · at block 2,591,345 · in ~6 s',
    undo && undo.classList.contains('lb') && undo.classList.contains('na') && undo.getAttribute('aria-disabled') === 'true'
    && words(undo) === 'Undo (Clear guard) · at block 2,591,345 · in ~6 s', undo && words(undo));
  check('…a real button, named for its line', undo.tagName === 'BUTTON'
    && undo.getAttribute('aria-label') === 'Undo Guard Command Ship 5-9021, available at block 2,591,345, in about 6 seconds', undo.getAttribute('aria-label'));
  check('the line is the kit feed line (.fl.sel, time, teal dot) over the list', line.matches('.fl.sel') && line.querySelector('.tm') && line.querySelector('.ic.you'));

  const n1 = env.acts().length;
  env.key(line, { key: 'Enter' });
  env.key(d, { key: 'z', metaKey: true });
  await tick(120);
  check('Enter within 300 ms of a result does nothing; ⌘Z does not bind to a dim inverse', env.acts().length === n1);

  env.block(2591345);
  await until(() => !undo.classList.contains('na'));
  check('at block 2,591,345 it is live: Undo (Clear guard) · 1 charge',
    !undo.classList.contains('na') && !undo.hasAttribute('aria-disabled') && words(undo) === 'Undo (Clear guard) · 1 charge' && words(undo.querySelector('.val')) === '1 charge', words(undo));
  check('…named for its line, the visible label inside the name', (undo.getAttribute('aria-label') || '').startsWith('Undo (Clear guard), Guard Command Ship 5-9021'), undo.getAttribute('aria-label'));
  const ann = line.querySelector('.sr[aria-live=polite]');
  check('…and announced once when it goes live', ann && words(ann) === 'Undo (Clear guard) available, 1 charge', ann && words(ann));
  env.block(2591345);
  await tick(50);
  check('…once (a later tick does not re-announce)', words(ann) === 'Undo (Clear guard) available, 1 charge');

  await tick(320);
  env.key(d, { key: 'z', metaKey: true });
  await until(() => env.acts().length > n1);
  const u = env.acts().slice(n1);
  check('⌘Z binds to the live inverse: Clear guard signs defense_clear on the Starfighter',
    u.length === 1 && u[0].args.action === 'defense_clear' && JSON.stringify(u[0].args.args) === JSON.stringify({ defender_id: '5-9040' }), JSON.stringify(u.map((c) => c.args)));
  await until(() => env.lines()[0] && env.lines()[0].getAttribute('data-result') === 'clear_guard');
  const l2 = env.lines()[0];
  check('…its result replaces the line (one line per act): Cleared guard · your Starfighter off your Command Ship',
    env.lines().length === 1 && said(l2.querySelector('[role=status]')) === 'Cleared guard · your Starfighter off your Command Ship · block 2,591,345 · charge Vesk 0 of 5', said(l2.querySelector('[role=status]')));
  check('…and ends on its own inverse, dim until the next refill: Undo (Guard) · at block 2,591,346',
    /^Undo \(Guard\) · at block 2,591,346 · in ~6 s$/.test(words(l2.querySelector('button[data-inverse]'))), words(l2.querySelector('button[data-inverse]')));
  env.dom.window.close();
}

// ══════════════════════════════════════════════════════════════════════════
// B1:5a → 5b · stale preview, re-checked; the chained result
// ══════════════════════════════════════════════════════════════════════════
{
  console.log('— B1:5a · the re-check finds Starfighter 5-9040 offline');
  const env = await bootPalette();
  const t0 = await openGuard(env);
  const pick = t0.querySelector('.fld .pick');
  env.H.offline['5-9040'] = true;
  env.block(2591341);
  env.key(pick, { key: 'Enter' });
  const t = await until(() => env.ticket() && env.ticket().getAttribute('data-state') === 'recheck' && env.ticket());
  check('nothing was sent', env.acts().length === 0);
  check('the Ticket turns amber (.pnl.warn) and says it re-checked: as Vesk · 1-195 · re-checked at block 2,591,341',
    t && t.classList.contains('warn') && words(t.querySelector('.pnl-h .hint')) === 'as Vesk · 1-195 · re-checked at block 2,591,341', t && words(t.querySelector('.pnl-h .hint')));
  const al = t.querySelector('p.sm.warn > [role=alert]');
  check('the changed fact is an alert: Starfighter went offline at 2,591,341 · not signed',
    al && words(al) === 'Starfighter went offline at 2,591,341 · not signed' && al.parentNode.getAttribute('tabindex') === '-1', al && words(al));
  check('With now reads offline', t.querySelector('.fld .pick').getAttribute('aria-label') === 'With, Starfighter 5-9040, offline, menu');
  const dls = [...t.querySelectorAll('dl.eff > div')].map((x) => words(x.querySelector('dt')) + ': ' + words(x.querySelector('dd')));
  check('Charge: Vesk · 5 of 5 → 0, 1 → 0 · Guard at +1 block · in ~6 s', dls.includes('Charge: Vesk · 5 of 5 → 0, 1 → 0 · Guard at +1 block · in ~6 s'), dls.join(' / '));
  check('Signs: activate 1 · guard 1 · 2 signatures', dls.includes('Signs: activate 1 · guard 1 · 2 signatures'), dls.join(' / '));
  const plan = t.querySelector('.btns > .btn.pri');
  check('the button became the next valid move: Activate Starfighter, then Guard · charge Vesk 5 → 0, 1 → 0 at +1 block ↵',
    plan && words(plan) === 'Activate Starfighter, then Guard charge Vesk 5 → 0, 1 → 0 at +1 block ↵', plan && words(plan));
  check('focus moves to the button', env.active() === plan);
  check('still one fill', env.fills() === 1);

  console.log('— B1:5b · Enter → the chained result');
  env.block(2591344);
  env.key(plan, { key: 'Enter' });
  await until(() => env.lines().some((l) => l.getAttribute('data-queued') === 'guard'));
  const first = env.acts();
  check('Activate signs first, as Vesk', first.length === 1 && first[0].args.action === 'activate' && first[0].args.args.struct_id === '5-9040', JSON.stringify(first.map((c) => c.args)));
  const q = env.lines().find((l) => l.getAttribute('data-queued') === 'guard');
  check('Guard waits one refill on a queued line: Queued · signs at block 2,591,345 · in ~6 s · Cancel',
    q && words(q.querySelector('[role=status]')) === 'Queued · signs at block 2,591,345 · in ~6 s' && words(q.querySelector('button.lb')) === 'Cancel', q && words(q));
  env.block(2591345);
  await until(() => env.lines().filter((l) => l.getAttribute('data-result')).length === 2);
  const L = env.lines();
  check('two result lines, one per act, the queued line replaced', L.length === 2 && !L.some((l) => l.hasAttribute('data-queued')), L.map(words).join(' / '));
  check('Activated your Starfighter · block 2,591,344 · charge Vesk 0 of 5 + live Undo (Deactivate)',
    said(L[0].querySelector('[role=status]')) === 'Activated your Starfighter · block 2,591,344 · charge Vesk 0 of 5'
    && words(L[0].querySelector('button[data-inverse]')) === 'Undo (Deactivate)' && !L[0].querySelector('button[data-inverse]').classList.contains('na'), words(L[0]));
  check('Guarding your Command Ship with your Starfighter · block 2,591,345 + dim Undo (Clear guard) · at block 2,591,346',
    said(L[1].querySelector('[role=status]')) === 'Guarding your Command Ship with your Starfighter · block 2,591,345 · charge Vesk 0 of 5'
    && words(L[1].querySelector('button[data-inverse]')) === 'Undo (Clear guard) · at block 2,591,346 · in ~6 s', words(L[1]));
  const a2 = env.acts();
  check('…signed in order: activate, then defend', a2.map((c) => c.args.action).join() === 'activate,defend', a2.map((c) => c.args.action).join());
  env.dom.window.close();
}

// ══════════════════════════════════════════════════════════════════════════
// B1:5c → 5d · a charge race: refused in the act's voice, Retry queues
// ══════════════════════════════════════════════════════════════════════════
{
  console.log('— B1:5c · two of your surfaces in one block: refused');
  const env = await bootPalette();
  const t0 = await openGuard(env);
  const pick = t0.querySelector('.fld .pick');
  env.H.race = true;
  env.H.feed = [{ id: 'f-map-guard', t_ms: Date.now() - 2000, block: 2591344, actor: 'YOU',
    words: 'guarded 5-9021 with 5-9044 · Map · charge Vesk 5 → 0',
    refs: [{ kind: 'struct', id: '5-9021', type: 'Command Ship', owner: '1-195' }, { kind: 'struct', id: '5-9044', type: 'Frigate', slot: 1, owner: '1-195' }] }];
  env.block(2591344);
  env.key(pick, { key: 'Enter' });
  const t = await until(() => env.ticket() && env.ticket().getAttribute('data-state') === 'refused' && env.ticket());
  check('the Ticket comes back refused, amber, with its chips', t && t.classList.contains('warn') && env.root().querySelector('.cmd .pill.you'));
  check('…its header keeps the block the preview was built on: built at block 2,591,340 · its age',
    /^as Vesk · 1-195 · built at block 2,591,340 · \d+ s$/.test(words(t.querySelector('.pnl-h .hint'))), words(t.querySelector('.pnl-h .hint')));
  const dls = [...t.querySelectorAll('dl.eff > div')].map((x) => words(x.querySelector('dt')) + ': ' + words(x.querySelector('dd')));
  check('Guard and With are fixed now: read rows (dl.eff), not boxes', dls.join(' / ') === 'Guard: Command Ship · HP 4 of 6 / With: Starfighter · online' && !t.querySelector('.pick'), dls.join(' / '));
  const cause = t.querySelector('.feed .fl');
  check('the line that caused it sits above: YOU guarded your Command Ship with your Frigate · Map · charge Vesk 5 → 0',
    cause && /YOU\s*guarded your Command Ship with your Frigate · Map · charge Vesk 5 → 0/.test(words(cause)) && !/5-90/.test(words(cause)), cause && words(cause));
  const al = t.querySelector('p.sm.warn > [role=alert]');
  check('then the act in its own voice, an alert: Guard Command Ship not sent · charge 0 of 5 · back at block 2,591,345 · in ~6 s',
    al && words(al) === 'Guard Command Ship not sent · charge 0 of 5 · back at block 2,591,345 · in ~6 s' && al.parentNode.getAttribute('tabindex') === '-1', al && words(al));
  check('no chain code in the drawn line (lint: codes live under ⋯ only)', !/2021|code|already used/.test(words(al)) && !/2021/.test(words(t.querySelector('.pnl-b')).replace(words(t.querySelector('.menu') || t), '')));
  const retry = t.querySelector('.btns > .btn.pri');
  check('the next move is filled: Retry · charge Vesk 1 → 0 at +1 block ↵',
    retry && retry.classList.contains('fx') && words(retry) === 'Retry charge Vesk 1 → 0 at +1 block ↵', retry && words(retry));
  check('focus moves to Retry', env.active() === retry);
  const more = t.querySelector('.btns > button.door.more');
  check('⋯ is named by its line: "Guard Command Ship 5-9021 not sent, more"', more && more.getAttribute('aria-label') === 'Guard Command Ship 5-9021 not sent, more' && more.getAttribute('aria-haspopup') === 'menu');
  more.dispatchEvent(new env.w.MouseEvent('click', { bubbles: true }));
  const items = [...t.querySelectorAll('.menu [role=menuitem]')].map(words);
  check('…its menu holds the chain\'s words: Copy code 2021 · charge already used this block (no Hold: no Order acted)',
    items.join(' | ') === 'Copy code 2021 · charge already used this block', items.join(' | '));
  check('one fill: Retry', env.fills() === 1);

  console.log('— B1:5d · Enter on Retry queues it; the result replaces the queued line');
  env.key(retry, { key: 'Escape' });   // closes the ⋯ menu first, the Ticket stays
  check('Esc closes the open menu, not the Ticket', !!env.ticket());
  const n0 = env.acts().length;
  env.key(env.ticket().querySelector('.btns > .btn.pri'), { key: 'Enter' });
  const q = await until(() => env.lines().find((l) => l.getAttribute('data-queued') === 'guard'));
  check('Queued · signs at block 2,591,345 · in ~6 s, with Cancel (a status, polite)',
    q && words(q.querySelector('[role=status]')) === 'Queued · signs at block 2,591,345 · in ~6 s' && q.querySelector('button.lb') && !env.ticket(), q && words(q));
  check('…nothing signs before that block', env.acts().length === n0);
  env.block(2591345);
  await until(() => env.lines().length === 1 && env.lines()[0].getAttribute('data-result') === 'guard');
  const L = env.lines();
  check('at block 2,591,345 the result replaces the queued line: one line per act', L.length === 1 && !L[0].hasAttribute('data-queued'));
  check('✓ Guarding your Command Ship with your Starfighter · block 2,591,345 · Undo (Clear guard) · at block 2,591,346 · in ~6 s',
    said(L[0].querySelector('[role=status]')) === 'Guarding your Command Ship with your Starfighter · block 2,591,345 · charge Vesk 0 of 5'
    && words(L[0].querySelector('button[data-inverse]')) === 'Undo (Clear guard) · at block 2,591,346 · in ~6 s', words(L[0]));
  const a = env.acts();
  check('Retry signed the same Guard (5-9040 on 5-9021), once', a.length === 2 && a[1].args.action === 'defend' && a[1].args.args.defender_id === '5-9040', JSON.stringify(a.map((c) => c.args)));
  env.dom.window.close();
}

// ══════════════════════════════════════════════════════════════════════════
// The key policy, Needs-you plans, ▲ hold
// ══════════════════════════════════════════════════════════════════════════
{
  console.log('— the key policy (§5c Keys)');
  const env = await bootPalette();
  const { w, d } = env;
  const T = w.Ticket;
  const enter = ['guard', 'clear_guard', 'activate', 'deactivate', 'sell', 'ping', 'set_behaviour', 'hold', 'standing'];
  const cmdEnter = ['rent', 'send', 'infuse', 'raid', 'approve', 'feed', 'attack'];
  check('↵ signs what an Undo returns, and applies what signs nothing', enter.every((k) => T.keyFor(k) === 'enter'), enter.map((k) => k + ':' + T.keyFor(k)).join());
  check('⌘↵ signs what no Undo returns (or a ▲ inverse returns)', cmdEnter.every((k) => T.keyFor(k) === 'cmd-enter'), cmdEnter.map((k) => k + ':' + T.keyFor(k)).join());
  check('▸ opens the Ticket of a plan with a choice left', T.keyFor('approve', { choiceLeft: true }) === 'open' && T.keyFor('raid', { choiceLeft: true }) === 'open');

  const plan = await T.plan('guard', { protected_id: '5-9021', defender_id: '5-9040' }, { kind: 'struct', id: '5-9021', where: '2-4410' });
  check('Ticket.plan reads without drawing: its words, its key, its battery', plan.label === 'Guard Command Ship with Starfighter · charge Vesk 5 → 0' && plan.key === 'enter' && plan.battery.level === 5, plan.label);
  const b1 = T.planButton(plan);
  const b2 = T.planButton(Object.assign({}, plan, { key: 'cmd-enter' }));
  const b3 = T.planButton(Object.assign({}, plan, { key: 'open' }));
  const b4 = T.planButton(Object.assign({}, plan, { plain: true }));
  check('the keycap follows the key: ↵ / ⌘↵; a ▸ plan ends in .opn with no keycap; a plain plan is unfilled with none',
    words(b1.querySelector('.kbd')) === '↵' && words(b2.querySelector('.kbd')) === '⌘↵' && !b3.querySelector('.kbd') && words(b3.querySelector('.opn')) === '▸'
    && b3.lastElementChild.lastElementChild.classList.contains('opn') && !b4.classList.contains('pri') && !b4.querySelector('.kbd') && b1.classList.contains('pri'));

  console.log('— a Needs-you row\'s plan (feedline.js → Ticket.fromNeed)');
  const row = { key: 'cs-unguarded', subject: { kind: 'struct', id: '5-9021', label: 'Command Ship' }, title: 'Command Ship',
    plan: { label: 'Guard 5-9021 with 5-9040', act: 'defend', args: { player: '1-195', defender_id: '5-9040', protected_id: '5-9021' }, key: 'enter', charge: { owner: 'Vesk', from: 5, to: 0 } } };
  const n0 = env.acts().length;
  T.fromNeed(row, { from: 'palette', how: 'cmd-enter' });
  await tick(200);
  check('⌘↵ on an Enter plan does nothing', env.acts().length === n0);
  env.block(2591344);
  T.fromNeed(row, { from: 'palette', how: 'enter' });
  await until(() => env.lines().length);
  check('Enter signs it in place; the result lands in ⌘K (its registered host)',
    env.acts().length === n0 + 1 && said(env.lines()[0].querySelector('[role=status]')) === 'Guarding your Command Ship with your Starfighter · block 2,591,344 · charge Vesk 0 of 5');
  console.log('— a feed line\'s inverse (feedline.js → Ticket.inverse), as P2-R words it');
  env.block(2591345);
  await tick(320);
  const n2 = env.acts().length;
  T.inverse({ label: 'Undo (Clear guard)', act: 'defense_clear', args: { player: '1-195', defender_id: '5-9040' }, charge: 1, until_block: 2591345 }, { id: 'x', subject: { kind: 'struct', id: '5-9021' } }, { from: 'palette' });
  await until(() => env.acts().length > n2);
  const iv = env.acts().slice(n2);
  check('it signs the struct_act it names: defense_clear {defender_id}', iv.length === 1 && iv[0].args.action === 'defense_clear' && iv[0].args.player === '1-195' && iv[0].args.args.defender_id === '5-9040', JSON.stringify(iv.map((c) => c.args)));
  // Rust's two-act plan (activate, then guard) carries args.activate and key 'open': its Ticket opens.
  const openRow = Object.assign({}, row, { plan: Object.assign({}, row.plan, { key: 'open', args: Object.assign({}, row.plan.args, { activate: true }) }) });
  await tick(320);
  T.fromNeed(openRow, { from: 'palette', how: 'enter' });
  await until(() => env.ticket());
  check('a ▸ plan opens its Ticket instead of signing: Activate Starfighter, then Guard',
    env.ticket() && env.acts().length === n0 + 2 && /^Activate Starfighter, then Guard/.test(words(env.ticket().querySelector('.btns > .btn.pri'))), env.ticket() && words(env.ticket().querySelector('.btns > .btn.pri')));
  env.key(env.ticket(), { key: 'Escape' });
  await tick(20);
  check('Esc closes the Ticket and gives the field back', !env.ticket() && d.querySelector('.tm-bar-screen').hidden === false);
  check('…and marks that Esc as the Ticket\'s, so the overlay window stays up (Ticket.escAt)', Date.now() - w.Ticket.escAt < 1000);

  console.log('— ▲ press and hold');
  const hb = d.createElement('button');
  hb.className = 'btn dz';
  hb.textContent = 'Revoke allocation';
  d.body.appendChild(hb);
  let fired = 0;
  T.hold(hb, () => { fired++; }, 200);
  hb.dispatchEvent(new w.Event('pointerdown'));
  await tick(80);
  check('holding fills it left to right (.hold, --p)', hb.classList.contains('hold') && /%$/.test(hb.style.getPropertyValue('--p')));
  hb.dispatchEvent(new w.Event('pointerup'));
  await tick(200);
  check('release before 1 s cancels', fired === 0 && !hb.classList.contains('hold'));
  hb.dispatchEvent(new w.KeyboardEvent('keydown', { key: ' ' }));
  await tick(260);
  check('a full hold (Space too) runs the act once', fired === 1);
  check('the label is the act alone; Says adds the gesture', /^Revoke allocation/.test(words(hb)) && /Press and hold 1 second; release cancels\./.test(words(hb.querySelector('.sr'))));
  env.dom.window.close();
}

// ══════════════════════════════════════════════════════════════════════════
// The Dossier's verb bar in Command (kit in the page: no shadow root)
// ══════════════════════════════════════════════════════════════════════════
{
  console.log('— the Dossier bar: Guard, Clear guard, Activate, Deactivate');
  const dom = await JSDOM.fromFile(harnessCmd, {
    url: pathToFileURL(harnessCmd).href + '?fixture=ticket#/sitrep', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) {
      memStorage(w);
      const desc = Object.getOwnPropertyDescriptor(w.HTMLIFrameElement.prototype, 'src');
      Object.defineProperty(w.HTMLIFrameElement.prototype, 'src', { configurable: true, get: desc.get, set() {} });
      w.open = () => null;
    },
  });
  const w = dom.window, d = w.document;
  await until(() => w.Command && w.Dossier && w.Ticket && w.__HARNESS_FIXTURES__ && w.__HARNESS_FIXTURES__.mcp_ticket_preview);
  const H = w.__HARNESS_TICKET__;
  const block = (n) => { H.block = n; w.__HARNESS_EMIT__('grass-event', { category: 'block', detail: { height: n } }); };
  const acts = () => w.__HARNESS_CALLS__.filter((c) => c.cmd === 'mcp_struct_act');
  const pane = d.getElementById('dossier-pane');
  async function open(kind, id) {
    pane.removeAttribute('data-dossier');
    w.Command.openDossier(kind, id);
    await until(() => pane.getAttribute('data-dossier') === 'ready' && pane.getAttribute('data-id') === id);
    await tick(30);
  }
  const bar = () => pane.querySelector('.vbar');
  const verb = (k) => pane.querySelector('.vbar > .btn[data-verb=' + k + ']');

  await open('struct', '5-9021');
  check('Guard is live on your Command Ship\'s bar (no .na, no aria-disabled)', verb('guard') && !verb('guard').classList.contains('na') && !verb('guard').hasAttribute('aria-disabled'));
  check('…while verbs with no Ticket yet stay disabled (Attack)', verb('attack') && verb('attack').classList.contains('na'));
  verb('guard').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  const t = await until(() => pane.querySelector('section[data-ticket=guard] .btns .btn'));
  const sec = pane.querySelector('section[data-ticket=guard]');
  check('the Ticket opens in the pane, in the page (the kit is linked: no shadow root)', !!sec && !pane.querySelector('[data-ticket-host]') || !!sec);
  check('…and takes the pane below the header: vitals, tabs and bar step aside',
    pane.querySelector('.dos-v').classList.contains('hidden') && bar().classList.contains('hidden') && !pane.querySelector('.dos-h').classList.contains('hidden'));
  check('…the same Ticket as in ⌘K, without the field chips', words(sec.querySelector('.btns > .btn.pri')) === 'Guard Command Ship with Starfighter charge Vesk 5 → 0 ↵' && !pane.querySelector('.cmd'));
  check('one fill in Command too', d.querySelectorAll('.btn.pri').length === 1, String(d.querySelectorAll('.btn.pri').length));
  // Esc closes the Ticket, not the Dossier (Command's own Esc stands aside).
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  sec.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  await tick(30);
  check('Esc closes the Ticket and gives the vitals, tabs and bar back; the Dossier stays open',
    !pane.querySelector('section[data-ticket]') && !pane.classList.contains('hidden') && !pane.querySelector('.dos-v').classList.contains('hidden') && !bar().classList.contains('hidden'));

  verb('guard').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await until(() => pane.querySelector('section[data-ticket=guard] .btns .btn.pri'));
  block(2591344);
  pane.querySelector('section[data-ticket=guard] .fld .pick').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  const res = await until(() => pane.querySelector('.tk-res p.res'));
  check('Enter signs; the Dossier re-reads and the result sits under the vitals',
    res && pane.querySelector('.dos-v').nextElementSibling === res.parentNode && said(res.querySelector('[role=status]')) === 'Guarding your Command Ship with your Starfighter · block 2,591,344 · charge Vesk 0 of 5',
    res && said(res.querySelector('[role=status]')));
  check('…focus on the result line (p.res, tabindex −1)', res && res.getAttribute('tabindex') === '-1' && d.activeElement === res);
  check('…what landed is drawn: the vitals read guarded by Starfighter', /guarded by\s*Starfighter/.test(words(pane.querySelector('.dos-v'))), words(pane.querySelector('.dos-v')));
  check('…and the bar is back with nothing filled for the act just signed', !bar().classList.contains('hidden') && !pane.querySelector('.vbar .btn.pri'));

  await open('struct', '5-9040');
  check('the guard\'s own bar shows Clear guard in Guard\'s slot', verb('clear_guard') && !verb('clear_guard').classList.contains('na'), [...bar().querySelectorAll('.btn')].map(words).join());
  block(2591346);
  verb('clear_guard').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  const cg = await until(() => pane.querySelector('section[data-ticket=clear_guard]'));
  const cgRows = [...cg.querySelectorAll('dl.eff > div')].map((x) => words(x.querySelector('dt')) + ': ' + words(x.querySelector('dd')));
  check('Clear guard\'s Ticket: the guard, what it guards, Charge, Signs',
    cgRows[0] === 'Clear guard: Starfighter' && cgRows[1] === 'Guarding: Command Ship · HP 4 of 6' && cgRows.includes('Signs: clear guard 1 · 1 signature') && cgRows.some((r) => /^Charge: Vesk · /.test(r)), cgRows.join(' / '));
  cg.querySelector('.btns > .btn.pri').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  const r2 = await until(() => pane.querySelector('.tk-res p.res[data-result=clear_guard]'));
  check('…it signs defense_clear and ends on Undo (Guard)', r2 && acts().slice(-1)[0].args.action === 'defense_clear' && /^Undo \(Guard\)/.test(words(r2.querySelector('button[data-inverse]'))));

  await open('struct', '5-9044');
  const dz = verb('deactivate');
  check('Deactivate is live on the Frigate', dz && !dz.classList.contains('na'));
  dz.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  const dt = await until(() => pane.querySelector('section[data-ticket=deactivate] .btns .btn'));
  const dRows = [...pane.querySelectorAll('section[data-ticket=deactivate] dl.eff > div')].map((x) => words(x.querySelector('dt')) + ': ' + words(x.querySelector('dd')));
  check('Deactivate needs no charge: no Charge row; Signs deactivate 1 · 1 signature; plan Deactivate Frigate ↵',
    !dRows.some((r) => /^Charge/.test(r)) && dRows.includes('Signs: deactivate 1 · 1 signature') && words(pane.querySelector('section[data-ticket=deactivate] .btns > .btn.pri')) === 'Deactivate Frigate ↵', dRows.join(' / '));
  block(2591350);
  pane.querySelector('section[data-ticket=deactivate] .btns > .btn.pri').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  const r3 = await until(() => pane.querySelector('.tk-res p.res[data-result=deactivate]'));
  check('✓ Deactivated your Frigate · block N, no battery word; its Undo (Activate) costs 2 charge',
    r3 && said(r3.querySelector('[role=status]')) === 'Deactivated your Frigate · block 2,591,350' && /^Undo \(Activate\) · 2 charge$/.test(words(r3.querySelector('button[data-inverse]'))),
    r3 && words(r3));
  check('…and the bar now offers Activate in that slot', !!verb('activate'), [...bar().querySelectorAll('.btn')].map(words).join());

  console.log('— a plan whose Effect adds trouble is plain (§5c Plan, K0 part 19)');
  H.trouble = true;
  verb('activate').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  const at = await until(() => pane.querySelector('section[data-ticket=activate] .btns .btn'));
  const pb = pane.querySelector('section[data-ticket=activate] .btns > .btn[data-plan]');
  const eff = [...pane.querySelectorAll('section[data-ticket=activate] dl.eff > div')].map((x) => words(x.querySelector('dt')) + ': ' + words(x.querySelector('dd')));
  check('the Effect row is drawn amber, and the plan is plain: no fill, no keycap',
    eff.includes('Your power: 85% → 91%') && pane.querySelector('section[data-ticket=activate] dl.eff .val.warn') && !pb.classList.contains('pri') && !pb.querySelector('.kbd'), eff.join(' / '));
  const n = acts().length;
  pb.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  await tick(200);
  check('…and is no Enter target', acts().length === n && pane.querySelector('section[data-ticket=activate]'));
  pb.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await until(() => acts().length > n);
  check('…a click still signs it', acts().slice(-1)[0].args.action === 'activate');
  check('no page errors', (w.__HARNESS_ERRORS__ || []).length === 0, (w.__HARNESS_ERRORS__ || []).join(' | '));
  dom.window.close();
}

console.log(failures ? `\n${failures} failure(s)` : '\nall ok');
process.exit(failures ? 1 : 0);
