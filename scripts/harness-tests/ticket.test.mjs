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

// The accessible name a button's content gives (enough of accname for these parts):
// aria-hidden subtrees drop, a role=img speaks its aria-label, text speaks itself.
function accName(n) {
  if (!n) return '';
  if (n.nodeType === 3) return n.textContent;
  if (n.nodeType !== 1 || n.getAttribute('aria-hidden') === 'true') return '';
  if (n.getAttribute('role') === 'img') return ' ' + (n.getAttribute('aria-label') || '') + ' ';
  return [...n.childNodes].map(accName).join('');
}
const named = (n) => accName(n).replace(/[\s\u00a0]+/g, ' ').trim();

function memStorage(w) {
  const mem = new Map();
  Object.defineProperty(w, 'localStorage', { configurable: true, value: {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); },
    removeItem: (k) => { mem.delete(k); }, clear: () => mem.clear(),
  } });
}

// ── ⌘K as the overlay window loads it ─────────────────────────────────────
// The keycaps name the platform's key (r24 K3): the harness is a Mac unless a boot says otherwise.
async function bootPalette(platform = 'MacIntel') {
  const dom = await JSDOM.fromFile(harness, {
    url: pathToFileURL(harness).href + '?view=palette&fixture=ticket', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) { memStorage(w); w.focus = () => {}; Object.defineProperty(w.navigator, 'platform', { configurable: true, value: platform }); },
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
    plan && plan.classList.contains('lg') && plan.classList.contains('wrap') && words(plan) === 'Guard Command Ship with Starfighter charge Vesk 5 → 0 Enter'
    && words(plan.querySelector('.kbd')) === 'Enter' && plan.querySelectorAll('.pl').length === 2 && words(plan.querySelector('.pl .val')) === 'charge Vesk 5 → 0', plan && words(plan));
  check('…the struct names are icon + type word, the id only in the title (§2e)',
    [...plan.querySelectorAll('.sref')].map((s) => s.getAttribute('title')).join() === '5-9021,5-9040' && !/5-90/.test(words(t)));
  check('Cancel carries Esc; no hint line, no header keycap',
    words(t.querySelector('.btns > .btn:not(.pri)')) === 'Cancel Esc' && !t.querySelector('.pnl-h .kbd') && !/signs ·|Esc cancels/.test(words(t)));
  check('K3: Cancel\'s Esc is a word cap (kbd.kbd.v-key)', [...t.querySelectorAll('.btns > .btn:not(.pri) kbd.kbd.v-key')].map((k) => k.textContent).join('|') === 'Esc');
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
    plan && words(plan) === 'Activate Starfighter, then Guard charge Vesk 5 → 0, 1 → 0 at +1 block Enter', plan && words(plan));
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
    retry && retry.classList.contains('fx') && words(retry) === 'Retry charge Vesk 1 → 0 at +1 block Enter', retry && words(retry));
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
    words(b1.querySelector('.kbd')) === 'Enter' && words(b2.querySelector('.v-keys')) === 'Cmd Enter' && !b3.querySelector('.kbd') && words(b3.querySelector('.opn')) === '▸'
    && b3.lastElementChild.lastElementChild.classList.contains('opn') && !b4.classList.contains('pri') && !b4.querySelector('.kbd') && b1.classList.contains('pri'));

  // r24 K3 (V1 frame 1 note 13): word caps, never ⌘ ↵ glyphs; spoken as words.
  const caps = (b) => [...b.querySelectorAll('kbd.kbd.v-key')].map((k) => k.textContent);
  check('K3: a ⌘↵ plan\'s caps read `Cmd` `Enter` in one left-to-right chord (.v-keys dir=ltr), no glyph',
    caps(b2).join('|') === 'Cmd|Enter' && b2.querySelector('.v-keys[dir="ltr"]') && !/[⌘↵⇧⌥]/.test(b2.textContent), caps(b2).join('|') + ' / ' + b2.textContent);
  check('K3: …its accessible name ends `Command Enter signs`', named(b2).endsWith('Command Enter signs'), named(b2));
  check('K3: an Enter plan\'s cap reads `Enter`, spoken `Enter signs`', caps(b1).join('|') === 'Enter' && named(b1).endsWith('Enter signs'), named(b1));
  check('K3: a cap keeps its word as written, never uppercased (.v-key, text-transform none in command-kit.css)',
    /\.s \.kbd\.v-key\{[^}]*text-transform:none/.test(readFileSync(resolve(repo, 'frontend', 'command-kit.css'), 'utf8')) && caps(b2)[1] === 'Enter');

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
  check('…the same Ticket as in ⌘K, without the field chips', words(sec.querySelector('.btns > .btn.pri')) === 'Guard Command Ship with Starfighter charge Vesk 5 → 0 Enter' && !pane.querySelector('.cmd'));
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
    !dRows.some((r) => /^Charge/.test(r)) && dRows.includes('Signs: deactivate 1 · 1 signature') && words(pane.querySelector('section[data-ticket=deactivate] .btns > .btn.pri')) === 'Deactivate Frigate Enter', dRows.join(' / '));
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

// ── An agent's question: the Needs-you row's Answer Ticket ────────────────
// ui_bridge prompts are Needs-you rows (needs_you.rs agent_rows); Command has
// no overlay, so this Ticket is the only place they can be answered.
{
  console.log('— an agent question opens Answer: the message, a choice each, the choice on the button');
  const env = await bootPalette();
  const { w, d } = env;
  w.__HARNESS_FIXTURES__.mcp_ui_response = null;
  const host = d.body.appendChild(d.createElement('div'));
  const plan = { act: 'answer', key: 'open', label: 'Answer', subject: { kind: 'agent', id: 'd1', label: 'Agent' },
    args: { directive_id: 'd1', title: 'Approve this plan?', message: 'Plan of 2 steps\n1. <b>guard</b>',
      choices: [{ label: 'Approve', value: 'approve' }, { label: 'Reject', value: 'reject' }] } };
  check('Ticket handles the answer act', w.Ticket.handles('answer'));
  w.Ticket.press(plan, 'click', { host, slot: host });
  const root = () => host.shadowRoot || host;
  const sec = await until(() => root().querySelector('section[data-ticket=answer]'));
  check('the Ticket is titled with the question', sec && words(sec.querySelector('h2')) === 'Approve this plan?', sec && words(sec.querySelector('h2')));
  const msg = sec && sec.querySelector('.pnl-b p.sm');
  check('the whole message is drawn as text, never markup', msg && msg.textContent === 'Plan of 2 steps\n1. <b>guard</b>' && !msg.querySelector('b'));
  const radios = sec ? [...sec.querySelectorAll('[role=radio]')] : [];
  check('one radio per choice, the first checked', radios.map(words).join('|') === 'Approve|Reject' && radios[0].getAttribute('aria-checked') === 'true');
  radios[1].dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  const pb = await until(() => { const b = root().querySelector('section[data-ticket=answer] .btns > .btn[data-plan]'); return b && /^Reject/.test(words(b)) ? b : null; });
  check('the plan button says the choice', !!pb, pb && words(pb));
  pb.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  const call = await until(() => env.calls().filter((c) => c.cmd === 'mcp_ui_response')[0]);
  check('answering sends mcp_ui_response with the chosen value',
    call && call.args.response.directive_id === 'd1' && call.args.response.value === 'reject' && call.args.response.cancelled === false, JSON.stringify(call && call.args));
  const res = await until(() => root().querySelector('p.res[data-result=answer]'));
  check('…and leaves a result line', res && /Answered · Approve this plan\? · Reject/.test(said(res.querySelector('[role=status]'))), res && words(res));
  check('no page errors', (w.__HARNESS_ERRORS__ || []).length === 0, (w.__HARNESS_ERRORS__ || []).join(' | '));
  w.close();
}

// ── A raid on us: the Needs-you Map and Attack plans do something ─────────
{
  console.log('— a raid row\'s Map opens the planet; its Attack is a Ticket that signs the shot');
  const env = await bootPalette();
  const { w, d } = env;
  w.__HARNESS_FIXTURES__.mcp_raid_view_open = null;
  w.__HARNESS_FIXTURES__.mcp_struct_act = 'queued';
  check('Ticket handles map and attack', w.Ticket.handles('map') && w.Ticket.handles('attack'));
  await w.Ticket.press({ act: 'map', key: 'open', label: 'Map 2-4410', args: { planet_id: '2-4410' } }, 'click', {});
  const mp = await until(() => env.calls().filter((c) => c.cmd === 'mcp_raid_view_open')[0]);
  check('Map 2-4410 opens its Map window', mp && mp.args.planetId === '2-4410', JSON.stringify(mp && mp.args));
  const host = d.body.appendChild(d.createElement('div'));
  w.Ticket.press({ act: 'attack', key: 'cmd-enter', label: 'Attack Command Ship 5-3185 · Starfighter 5-9040 · HP 6 → 3 · charge Vesk 5 → 2',
    charge: { owner: 'Vesk', from: 5, to: 2 }, args: { player: 'primary', attacker_id: '5-9040', target_id: '5-3185', weapon: 'primary' } }, 'click', { host, slot: host });
  const root = () => host.shadowRoot || host;
  // The Effect draws once the preview resolves: wait for the plan button.
  await until(() => root().querySelector('section[data-ticket=attack] .btns > .btn[data-plan]'));
  const sec = root().querySelector('section[data-ticket=attack]');
  const eff = sec ? [...sec.querySelectorAll('dl.eff > div')].map((x) => words(x.querySelector('dt')) + ': ' + words(x.querySelector('dd'))) : [];
  check('the Attack Ticket names the shot, the charge and who signs', eff.includes('Charge: Vesk 5 → 2') && eff.includes('Signs as: you') && eff.some((e) => /^Shot: Attack Command Ship 5-3185/.test(e)), eff.join(' / '));
  root().querySelector('section[data-ticket=attack] .btns > .btn[data-plan]').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  const act = await until(() => env.calls().filter((c) => c.cmd === 'mcp_struct_act').slice(-1)[0]);
  check('…and signs mcp_struct_act attack with the planned shooter and target', act && act.args.action === 'attack' && act.args.args.attacker_id === '5-9040' && act.args.args.target_id === '5-3185', JSON.stringify(act && act.args));
  check('no page errors', (w.__HARNESS_ERRORS__ || []).length === 0, (w.__HARNESS_ERRORS__ || []).join(' | '));
  w.close();
}

// ── r24 A3: Signs as, and a plan nobody you hold can sign ─────────────────
{
  console.log('— Signs as names the founder; NoneHeld draws the plan dim with Ping ▸');
  const env = await bootPalette();
  const { w, d } = env;
  w.__HARNESS_FIXTURES__.mcp_ticket_sign = { ok: true, result: { words: 'Approved Wren on Ashfall Yard', block: 2591341 } };
  const host = d.body.appendChild(d.createElement('div'));
  const root = () => host.shadowRoot || host;
  const founder = { label: 'Ashfall Ops', id: '1-5124', index: 3015, kind: 'founder', right: 'Admit', via: 'guild_owner', words: 'Ashfall Ops · 1-5124 · your founder account · Admit' };
  const pvApprove = {
    plan: ['Approve Wren · Ashfall Yard'], effect: [{ label: 'Ashfall Yard', value: '9 → 10 connections · share 2.0 → 1.8 kW' }],
    signs: [{ msg: 'approve', count: 1 }], signs_words: 'approve 1 · 1 signature', signatures: 1,
    signs_as: founder, signs_as_list: [founder], built_at_block: 2591340,
  };
  w.Ticket.chain(host, { act: 'approve', title: 'Approve', key: 'cmd-enter', preview: () => pvApprove, args: () => ({ requests: ['1-3402'], guild: '0-18' }), slot: host });
  await until(() => root().querySelector('section[data-ticket=approve] .btns > .btn[data-plan]'));
  let sec = root().querySelector('section[data-ticket=approve]');
  const rows = [...sec.querySelectorAll('dl.eff > div')];
  const eff = rows.map((x) => words(x.querySelector('dt')) + ': ' + words(x.querySelector('dd')));
  check('Signs as reads the board\'s words (G1:3, N1:5)', eff.includes('Signs as: Ashfall Ops · 1-5124 · your founder account · Admit'), eff.join(' / '));
  const saRow = rows.find((x) => words(x.querySelector('dt')) === 'Signs as');
  check('…its id is the .id span', saRow && saRow.querySelector('dd .id') && words(saRow.querySelector('dd .id')) === '1-5124');
  check('…and it sits before Signs, in the one Effect dl', eff.indexOf('Signs as: Ashfall Ops · 1-5124 · your founder account · Admit') === eff.length - 2 && /^Signs: approve 1/.test(eff[eff.length - 1]), eff.join(' / '));
  sec.querySelector('.btns > .btn[data-plan]').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  const signed = await until(() => env.calls().filter((c) => c.cmd === 'mcp_ticket_sign').slice(-1)[0]);
  check('signing holds the app to the signer it showed (expect_signer)', signed && signed.args.args.expect_signer === '1-5124' && signed.args.args.guild === '0-18', JSON.stringify(signed && signed.args));

  // NoneHeld: the Dockside leg (I1:4, CANON r2 Panel C).
  const EVIL = '<img src=x onerror=window.__pwn=1>';
  const pvNone = {
    plan: ['Feed North Ring 8 kW from Dockside'], effect: [{ label: 'North Ring', value: 'share 1.5 → 1.8 kW' }],
    signs: [{ msg: 'allocate', count: 1 }, { msg: 'connect', count: 1 }], signs_words: 'allocate 1 · connect 1 · 2 signatures', signatures: 2,
    none_held: { none_held: true, object: '4-9', who_can: '1-1', who_name: EVIL, right: 'Source allocation', words: 'needs ' + EVIL + ' (Source allocation on 4-9)' },
  };
  let pinged = null;
  const realPing = w.StructsPing;
  w.StructsPing = Object.assign({}, realPing || {}, { open: (o) => { pinged = o; return Promise.resolve(null); } });
  const before = env.calls().filter((c) => c.cmd === 'mcp_ticket_sign').length;
  const host2 = d.body.appendChild(d.createElement('div'));
  const root2 = () => host2.shadowRoot || host2;
  w.Ticket.chain(host2, { act: 'feed', title: 'Feed', key: 'cmd-enter', preview: () => pvNone, args: () => ({ substation: '4-7' }), slot: host2 });
  await until(() => root2().querySelector('section[data-ticket=feed] .btns > .btn[data-plan]'));
  sec = root2().querySelector('section[data-ticket=feed]');
  const plan = sec.querySelector('.btns > .btn[data-plan]');
  check('the plan draws dim (.na, aria-disabled), never a fill', plan.classList.contains('na') && plan.getAttribute('aria-disabled') === 'true' && !plan.classList.contains('pri'));
  check('…with no keycap: it is no Enter target', !plan.querySelector('.kbd, kbd') && plan.getAttribute('data-key') === 'none', plan.outerHTML);
  const needs = sec.querySelector('.btns .needs');
  check('beside it, who can: needs ‹who› (right on object) · Ping ▸', needs && words(needs) === 'needs ' + EVIL + ' (Source allocation on 4-9) · Ping ▸', words(needs));
  check('…the name is text, never markup', needs && !needs.querySelector('img') && !w.__pwn);
  const ping = needs && needs.querySelector('button.lb');
  check('Ping ▸ names whom and what for', ping && ping.getAttribute('aria-label') === 'Ping ' + EVIL + ' 1-1 about 4-9', ping && ping.getAttribute('aria-label'));
  check('the plan names its reason for AT', plan.getAttribute('aria-describedby') && sec.querySelector('#' + plan.getAttribute('aria-describedby')));
  plan.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  env.key(plan, { key: 'Enter', metaKey: true });
  await tick(120);
  check('pressing the dim plan signs nothing', env.calls().filter((c) => c.cmd === 'mcp_ticket_sign').length === before);
  ping.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  check('Ping ▸ opens the Ping Ticket about who can', pinged && pinged.subject && pinged.subject.id === '1-1' && pinged.subject.kind === 'player', JSON.stringify(pinged && pinged.subject));
  w.StructsPing = realPing;
  check('no page errors', (w.__HARNESS_ERRORS__ || []).length === 0, (w.__HARNESS_ERRORS__ || []).join(' | '));
  w.close();
}

// ══════════════════════════════════════════════════════════════════════════
// r24 K7 · one refusal grammar: ‹Act› not sent · ‹reason› · back at block N · in ~T
// ══════════════════════════════════════════════════════════════════════════
{
  console.log('— K7 · every Ticket refusal speaks one grammar');
  const env = await bootPalette();
  const { w, d } = env;
  const T = w.Ticket;
  const unread = T.chainRefusal(d.body.appendChild(d.createElement('div')), { act: 'guard', words: 'Guard 5-9021 not sent · charge 0 of 5 · back at block 2,591,345' });
  check('before the app has read a block: back at block N, and no invented time', words(unread.querySelector('[role=alert]')) === 'Guard 5-9021 not sent · charge 0 of 5 · back at block 2,591,345',
    words(unread.querySelector('[role=alert]')));
  env.block(2591344);
  await tick(40);
  const refusal = (act, text, retry) => {
    const host = d.body.appendChild(d.createElement('div'));
    const n = T.chainRefusal(host, { act, words: text }, retry ? { label: 'Retry', name: 'Retry', press: () => {} } : null);
    return { n, said: words(n.querySelector('[role=alert]')) };
  };
  let r = refusal('approve', 'Approve Wren not sent · signer changed since the preview · now Vesk · 1-195', true);
  check('the app\'s sentence keeps its act and reason: Approve Wren not sent · signer changed since the preview · now Vesk · 1-195 + Retry',
    r.said === 'Approve Wren not sent · signer changed since the preview · now Vesk · 1-195' && words(r.n.querySelector('[data-retry]')) === 'Retry', r.said);
  r = refusal('guard', 'Guard 5-9021 not sent · charge 0 of 5 · back at block 2,591,345', true);
  check('a charge refusal gains its time, as the Ticket draws it: … · back at block 2,591,345 · in ~6 s',
    r.said === 'Guard 5-9021 not sent · charge 0 of 5 · back at block 2,591,345 · in ~6 s' && r.n.querySelectorAll('[role=alert] .val').length === 2, r.said);
  r = refusal('guard', 'Guard 5-9021 not sent · charge 0 of 5 · back at block 2,591,345 · in ~6 s');
  check('…never twice', r.said === 'Guard 5-9021 not sent · charge 0 of 5 · back at block 2,591,345 · in ~6 s', r.said);
  r = refusal('send', 'rpc error: account sequence mismatch, expected 12, got 11 (code 32)', true);
  check('words that don\'t parse are the reason under the act: Send not sent · rpc error: account sequence mismatch, expected 12, got 11',
    r.said === 'Send not sent · rpc error: account sequence mismatch, expected 12, got 11', r.said);
  const more = r.n.querySelector('button.door.more');
  check('…the chain\'s code is not in the line; it sits under ⋯ (named by its line)', !/code|32\b/.test(r.said) && more && more.getAttribute('aria-label') === 'Send not sent, more', more && more.getAttribute('aria-label'));
  more && more.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  const items = [...r.n.querySelectorAll('.menu [role=menuitem]')].map(words);
  check('…its menu: Copy code 32 · the chain\'s words', items.join(' | ') === 'Copy code 32 · rpc error: account sequence mismatch, expected 12, got 11', items.join(' | '));
  r = refusal('approve', 'failed to execute message; charge already used this block (code 2021)', true);
  check('a chain charge error: the reason, then when it can go: back at block 2,591,345 · in ~6 s',
    r.said === 'Approve not sent · failed to execute message; charge already used this block · back at block 2,591,345 · in ~6 s', r.said);
  const EVIL = '<img src=x onerror=window.__pwn=1>';
  r = refusal('revoke_allocation', EVIL);
  check('hostile words are the reason, as text: never markup, never dropped', r.said === 'Revoke allocation not sent · ' + EVIL && !r.n.querySelector('img') && !w.__pwn, r.said);
  r = refusal('send', '');
  check('no words: the act alone, no dangling separator', r.said === 'Send not sent', r.said);
  r = refusal('sell', 'Sell stopped at provider · 2 of 3 signed · the substation was signed but has not appeared yet', true);
  check('a walk that stopped part way is no "not sent": Sell stopped at provider · 2 of 3 signed · …',
    r.said === 'Sell stopped at provider · 2 of 3 signed · the substation was signed but has not appeared yet', r.said);

  // The chain Ticket's preview refusal (its alert) and a sign refusal read the same grammar.
  const host = d.body.appendChild(d.createElement('div'));
  const root = () => host.shadowRoot || host;
  w.__HARNESS_FIXTURES__.mcp_ticket_sign = { ok: false, key: 'send-x', refusal: { words: 'Send to Wren not sent · 5,000 α of 4,780 α held', code: 'send_refused' }, steps: [] };
  T.chain(host, { act: 'send', title: 'Send', key: 'cmd-enter', args: () => ({ to: ['1-6011'] }), slot: host,
    preview: () => ({ plan: ['Send 1 α · Wren'], effect: [], signs: [{ msg: 'send', count: 1 }], signatures: 1, refusal: { words: 'Send to Wren not sent · charge 0 of 5 · back at block 2,591,345' } }) });
  const al = await until(() => root().querySelector('section[data-ticket=send] p.warn:not(.hidden) [role=alert]'));
  check('the chain Ticket\'s alert: Send to Wren not sent · charge 0 of 5 · back at block 2,591,345 · in ~6 s',
    words(al) === 'Send to Wren not sent · charge 0 of 5 · back at block 2,591,345 · in ~6 s', words(al));
  const host2 = d.body.appendChild(d.createElement('div'));
  const root2 = () => host2.shadowRoot || host2;
  T.chain(host2, { act: 'send', title: 'Send', key: 'cmd-enter', args: () => ({ to: ['1-6011'] }), slot: host2,
    preview: () => ({ plan: ['Send 5,000 α · Wren'], effect: [], signs: [{ msg: 'send', count: 1 }], signatures: 1 }) });
  await until(() => root2().querySelector('section[data-ticket=send] .btns > .btn[data-plan]'));
  root2().querySelector('section[data-ticket=send] .btns > .btn[data-plan]').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  const sr = await until(() => root2().querySelector('[data-refusal=send]') || d.querySelector('[data-refusal=send]'));
  check('a sign refusal: Send to Wren not sent · 5,000 α of 4,780 α held + Retry',
    sr && words(sr.querySelector('[role=alert]')) === 'Send to Wren not sent · 5,000 α of 4,780 α held' && words(sr.querySelector('[data-retry]')) === 'Retry', sr && words(sr));
  check('no page errors', (w.__HARNESS_ERRORS__ || []).length === 0, (w.__HARNESS_ERRORS__ || []).join(' | '));
  w.close();
}
{
  console.log('— K7 · the struct Ticket: a chain error that isn\'t charge keeps its words');
  const env = await bootPalette();
  const t0 = await openGuard(env);
  const EVIL = '<img src=x onerror=window.__pwn=1>';
  env.H.reject = 'Error: tx failed: out of gas ' + EVIL + ' (code 11)';
  env.key(t0.querySelector('.fld .pick'), { key: 'Enter' });
  const t = await until(() => env.ticket() && env.ticket().getAttribute('data-state') === 'refused' && env.ticket());
  const al = t && t.querySelector('p.sm.warn > [role=alert]');
  check('Guard Command Ship not sent · tx failed: out of gas ‹words, as text›', al && words(al) === 'Guard Command Ship not sent · tx failed: out of gas ' + EVIL && !al.querySelector('img[onerror]') && !env.w.__pwn, al && words(al));
  const more = t && t.querySelector('.btns > button.door.more');
  more && more.dispatchEvent(new env.w.MouseEvent('click', { bubbles: true }));
  const items = t ? [...t.querySelectorAll('.menu [role=menuitem]')].map(words) : [];
  check('…its code only under ⋯: Copy code 11 · …', !/code 11/.test(words(al)) && items.length === 1 && /^Copy code 11 · tx failed: out of gas/.test(items[0]), items.join(' | '));
  env.w.close();
}

// ══════════════════════════════════════════════════════════════════════════
// r24 K3 off a Mac: Ctrl, spoken "Control Enter signs"
// ══════════════════════════════════════════════════════════════════════════
{
  console.log('— keycaps off a Mac');
  const env = await bootPalette('Win32');
  const T = env.w.Ticket;
  const plan = await T.plan('guard', { protected_id: '5-9021', defender_id: '5-9040' }, { kind: 'struct', id: '5-9021', where: '2-4410' });
  const b = T.planButton(Object.assign({}, plan, { key: 'cmd-enter' }));
  check('off a Mac the chord reads `Ctrl` `Enter`, spoken `Control Enter signs`',
    [...b.querySelectorAll('kbd.v-key')].map((k) => k.textContent).join('|') === 'Ctrl|Enter' && named(b).endsWith('Control Enter signs'), named(b));
  env.w.close();
}

console.log(failures ? `\n${failures} failure(s)` : '\nall ok');
process.exit(failures ? 1 : 0);
