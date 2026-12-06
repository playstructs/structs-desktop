// Sitrep, the feed line and Needs you (DESIGN §1 rule 6, §2e, §3a; boards B2
// 1–6, K0 parts 7 and 23): one count on every surface, one line on every
// surface, the raid fold and its pin, the actor filter, other players' words
// kept as text.
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/sitrep.test.mjs
//
// The world is `?fixture=sitrep` (scripts/make_harness.sh): §8c's night as
// FeedLines, CANON's four Needs-you rows (Guard · Feed · Saltglass · Wren; Power
// is an uncounted status line, sign-off polish), the clock pinned at 07:13 and you left
// at 22:40. `&needs=0` is the calm morning at 2,591,353 (B2:6, K0 part 23).
import { JSDOM } from 'jsdom';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync } from 'node:fs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const harness = resolve(repo, 'frontend', '_harness_command.html');
if (!existsSync(harness)) { console.error('missing frontend/_harness_command.html — run: bash scripts/make_harness.sh'); process.exit(2); }

let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ok ' : 'FAIL ') + name + (ok || detail == null ? '' : ' — ' + detail));
  if (!ok) failures++;
}
async function until(fn, ms = 15000) {
  const t0 = Date.now();
  for (;;) { let v = null; try { v = fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t0 > ms) return null; await new Promise((r) => setTimeout(r, 50)); }
}
const tick = (ms) => new Promise((r) => setTimeout(r, ms));
const fold = (s) => String(s || '').replace(/[\s ]+/g, ' ').trim();
// A feed line reads cell by cell: time, words, then each control (the cells are
// columns, so textContent alone runs them together).
const lineText = (n) => {
  if (!n) return '';
  const parts = [];
  [...n.children].forEach((c) => { if (c.classList.contains('ctl')) [...c.children].forEach((k) => parts.push(k.textContent)); else parts.push(c.textContent); });
  return fold(parts.join(' '));
};
// A row reads title, reason, plan.
const rowText = (r) => (r ? fold([r.querySelector('.t'), r.querySelector('.s2'), r.querySelector('[data-plan]')].filter(Boolean).map((x) => x.textContent).join(' ')) : '');

function memStorage(w) {
  const mem = new Map();
  Object.defineProperty(w, 'localStorage', { configurable: true, value: {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); },
    removeItem: (k) => { mem.delete(k); }, clear: () => mem.clear(),
  } });
}
function load(query) {
  return JSDOM.fromFile(harness, {
    url: pathToFileURL(harness).href + query, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) {
      memStorage(w);
      w.focus = () => {};
      // Each framed window posts to a parent that names it as the source
      // (jsdom's postMessage carries none): the lever command.test uses.
      const desc = Object.getOwnPropertyDescriptor(w.HTMLIFrameElement.prototype, 'src');
      Object.defineProperty(w.HTMLIFrameElement.prototype, 'src', {
        configurable: true, get: desc.get,
        set(v) {
          desc.set.call(this, v);
          const fw = this.contentWindow;
          if (!fw) return;
          memStorage(fw);
          fw.focus = () => {};
          const parent = new Proxy(w, {
            get(t, p) {
              if (p === 'postMessage') return (m) => w.dispatchEvent(new w.MessageEvent('message', { data: m, origin: '', source: fw }));
              const v2 = Reflect.get(t, p);
              return typeof v2 === 'function' ? v2.bind(t) : v2;
            },
          });
          Object.defineProperty(fw, 'parent', { configurable: true, get: () => parent });
        },
      });
    },
  });
}
async function openPalette(w) {
  const d = w.document;
  w.Command.openPalette();
  const host = await until(() => d.querySelector('.cmd-palette'), 4000);
  const pf = host.querySelector('iframe').contentWindow;
  await until(() => pf.Board && pf.Board.Terminal && pf.document.getElementById('tm-cmd') && !pf.document.getElementById('tm-palette').hidden, 20000);
  const pd = pf.document;
  const cmd = pd.getElementById('tm-cmd');
  const type = async (v) => { cmd.value = v; cmd.dispatchEvent(new pf.Event('input', { bubbles: true })); await tick(40); };
  await type('');
  return { pf, pd, cmd, type, host };
}
// The palette menu as [{group, rows:[el]}].
function paletteGroups(pd) {
  const out = [];
  [...pd.querySelector('.tm-suggest').children].forEach((n) => {
    if (n.classList.contains('tm-suggest-group')) out.push({ group: n.textContent, rows: [] });
    else if (out.length) out[out.length - 1].rows.push(n);
  });
  return out;
}

// ══════════════════════════════════════════════════════════════════════════
// The night (§8c at 07:13): Needs you · 4, Since you left, the Stream
// ══════════════════════════════════════════════════════════════════════════
console.log('— Sitrep · Now (B2:1)');
const dom = await load('?fixture=sitrep#/sitrep');
const w = dom.window, d = w.document;
await until(() => w.Command && d.querySelector('#cmd-sitrep [data-need]'), 20000);
const C = w.Command, N = w.StructsNeeds, F = w.StructsFeed, FL = w.FeedLine, WORLD = w.__HARNESS_SITREP__;
const sitrep = d.getElementById('cmd-sitrep');
check('Command draws Sitrep itself once its sources answer: no deck frame', !!sitrep && !sitrep.classList.contains('hidden') && !d.getElementById('cmd-deck'));
check('…tabs Now · Log (r24 S4: the Log replaces Stream), Now open', [...d.querySelectorAll('#cmd-tabs [role="tab"]')].map((t) => t.textContent + ':' + t.getAttribute('aria-selected')).join(',') === 'Now:true,Log:false');
check('…but N1 draws no tab row over Now: the room says so (command.js ROOMS `bare`), no CSS hack', d.getElementById('cmd-tabs').classList.contains('hidden')
  && !d.getElementById('cmd-tabs').hasAttribute('data-now'));

const needsCard = () => sitrep.querySelector('.sitrep-needs');
const h2 = () => fold(needsCard().querySelector('h2').textContent);
check('the Needs you card: H2 "Needs you · 4" (a card H2 joins its count with " · ")', h2() === 'Needs you · 4', h2());
const rows = () => [...needsCard().querySelectorAll('[role="list"][aria-label="Needs you"] > .row')];
check('…one row per act, a list of 4', rows().length === 4 && rows().every((r) => r.getAttribute('role') === 'listitem'));
check('…titles, reasons and plans read CANON\'s four (no Power row), struct ids named by type (§2e)',
  rows().map((r) => fold(r.querySelector('.t').textContent)).join(' | ') === 'Command Ship | North Ring · 4-7 | Saltglass · 1-3402 | Wren · 1-6011'
  && fold(rows()[0].querySelector('.s2').textContent) === 'unguarded · HP 4 of 6 · Kestrin can hit 2-4410 · Starfighter ready'
  && fold(rows()[0].querySelector('[data-plan]').textContent) === 'Guard Command Ship with Starfighter charge Vesk 5 → 0 Enter',
  rows().map((r) => fold(r.textContent)).join(' | '));
check('…no struct id is drawn as words in a row (only in the title attribute)', rows().every((r) => !/5-90(21|40)/.test(r.textContent))
  && rows()[0].querySelector('.sref[title="5-9021"]') && rows()[0].querySelector('.sref[title="5-9040"]'));
const filled = () => needsCard().querySelectorAll('.btn.pri');
check('only the selected row\'s plan is filled, keyed ↵ (Guard: an Undo returns it)', filled().length === 1 && rows()[0].classList.contains('sel')
  && rows()[0].querySelector('.btn.pri .kbd').textContent === 'Enter');
check('…the others are plain: Feed with no keycap, Approve ending ▸ (opens its Ticket)',
  !rows()[1].querySelector('.kbd') && rows()[2].querySelector('[data-plan]').lastElementChild.lastElementChild.className === 'opn'
  && rows()[2].querySelector('[data-plan] .opn').textContent === '▸');
check('…and Feed keeps kW and α in their own case inside the caps button', [...rows()[1].querySelectorAll('[data-plan] .cur')].map((c) => c.textContent).join(',') === 'kW,α',
  [...rows()[1].querySelectorAll('[data-plan] .cur')].map((c) => c.textContent).join(','));
// B13 + A6: rooms come from Rust (NeedRow.room), never guessed in JS.
check('rooms read from the rows: Now 0 · Industry 1 · Military 1 · Guilds & Galaxy 2 · System 0 (4 = 1 + 1 + 2)',
  JSON.stringify(N.byRoom()) === JSON.stringify({ now: 0, industry: 1, military: 1, galaxy: 2, system: 0 }), JSON.stringify(N.byRoom()));
check('…Power is a status line, not a row: uncounted, its door Power ›', N.count() === 4 && N.status().length === 1
  && N.status()[0].words === '92% used · 42 α under reserve' && N.status()[0].door.label === 'Power' && !N.rows().some((r) => /^power:/.test(r.key)));
check('…a row with no room is Now\'s (no JS guess from its act)', N.room({ plan: { act: 'infuse' } }) === 'now' && N.room({ room: 'military' }) === 'military');
check('Now opens with no Dossier pane (N1:1 draws none; B2:1\'s auto-open is gone)', !C.dossier);

// ── One count: Sitrep's H2, the rail, the ⌘K field ──────────────────────
const railBadges = () => Object.fromEntries([...d.querySelectorAll('#cmd-rail a[data-room]')].filter((a) => a.querySelector('.badge'))
  .map((a) => [a.getAttribute('data-room'), Number(a.querySelector('.badge').textContent)]));
const railSum = () => Object.values(railBadges()).reduce((a, b) => a + b, 0);
const kBadge = () => { const b = d.querySelector('#cmd-k .badge'); return b ? Number(b.textContent) : 0; };
check('the rail\'s violet badges sit on the rooms (r24 S1): Now 0 · Industry 1 · Military 1 · Guilds & Galaxy 2 · System 0', JSON.stringify(railBadges()) === JSON.stringify({ industry: 1, military: 1, galaxy: 2 }), JSON.stringify(railBadges()));
check('…violet: a plain .badge, never amber or gold (red never counts)', [...d.querySelectorAll('#cmd-rail .badge')].every((b) => b.className === 'badge'));
check('…named for what waits ("Military, 1 waiting", "Guilds and Galaxy, 2 waiting")', d.querySelector('#cmd-rail a[data-room="military"]').getAttribute('aria-label') === 'Military, 1 waiting'
  && d.querySelector('#cmd-rail a[data-room="galaxy"]').getAttribute('aria-label') === 'Guilds and Galaxy, 2 waiting' && !d.querySelector('#cmd-rail a[data-room="now"]').hasAttribute('aria-label'));
check('the ⌘K field carries the count, hidden from AX, and its name says it', kBadge() === 4 && d.querySelector('#cmd-k .badge').getAttribute('aria-hidden') === 'true'
  && d.getElementById('cmd-k').getAttribute('aria-label') === 'Search or command. Command palette, 4 need you');
check('H2 = rail sum = ⌘K badge = StructsNeeds.count()', h2() === 'Needs you · ' + railSum() && railSum() === kBadge() && kBadge() === N.count() && N.count() === 4);

// ── Since you left (r24 S4: what mattered leads; §8c's 6 lines: 1 + 5 more) ──
const since = () => sitrep.querySelector('.sitrep-since');
const sinceLines = () => [...since().querySelectorAll('.feed[role="list"] > .fl')];
check('Since you left, its anchor 22:40 beside it (N1:1); its whole name "Since you left, 22:40, what mattered first"',
  fold(since().querySelector('h2').textContent) === 'Since you left, 22:40, what mattered first' && fold(since().querySelector('.pnl-h .hint').textContent) === '22:40'
  && since().querySelector('.pnl-h .hint').getAttribute('aria-hidden') === 'true' && fold(since().querySelector('h2 .sr').textContent) === ', 22:40, what mattered first', fold(since().querySelector('h2').textContent));
const RAID_PAL = '03:10–03:14 THEM Kestrin raided 2-4410 · your Command Ship · HP 6 → 4 · 0 ore taken Show 4 lines Map ›';
// N1 note 7: a line that mattered leads with its kind in the tag face; the actor stays in its spoken name.
const RAID = '03:10–03:14 RAID ON YOU, THEM, Kestrin raided 2-4410 · your Command Ship · HP 6 → 4 · 0 ore taken Show 4 lines Record ›';
check('the raid on 2-4410 is ONE line, stamped with its span, pinned on top (gold edge), its door Record ›',
  sinceLines().length >= 1 && sinceLines()[0].classList.contains('pin') && lineText(sinceLines()[0]) === RAID, lineText(sinceLines()[0] && sinceLines()[0]));
check('…it alone mattered here (no loss, no landing): routine lines are not led with',
  sinceLines().length === 1, sinceLines().map((l) => lineText(l)).join(' | '));
check('…then the one cut rule: "3 more in the Log ›" (Saltglass and North Ring wait in Needs you, so they show there, not here: N1 note 7)',
  fold(since().querySelector('a.door[data-more]').textContent) === '3 more in the Log ›' && since().querySelector('a.door[data-more]').getAttribute('aria-label') === '3 more in the Log, since 22:40'
  && !sinceLines().some((l) => /^(join-1-3402|dark-4-7)$/.test(l.getAttribute('data-line'))), fold(since().querySelector('a.door[data-more]').textContent));
check('a line\'s parts: time · dot · actor word · words · its door; the inverse last', (() => {
  const l = sinceLines()[0];
  return l.children[0].className === 'tm' && /^ic /.test(l.children[1].className) && l.children[2].firstChild.className === 'them'
    && l.querySelector('.ctl').lastElementChild.matches('a.door') && l.querySelector('.ctl .opn').textContent === '›';
})());
// The folded lines draw with the same renderer (the Log): read them as FeedLine draws them.
const drawn = (id) => { const l = F.since().find((x) => x.id === id); return l ? FL.list([l], { arranged: true, nav: () => {} }).querySelector('.fl') : null; };
check('…actor colours (§2b): THEM red, a REGISTRY line in trouble amber, ORDER and GUILD text colour',
  sinceLines()[0].querySelector('.fl-w > .them').textContent === 'RAID ON YOU' && sinceLines()[0].querySelector('.fl-w > .sr').textContent === ', THEM,' && drawn('dark-4-7').querySelector('.warn').textContent === 'REGISTRY'
  && drawn('replicate-blocked').querySelector('.act').textContent === 'ORDER' && drawn('join-1-3402').querySelector('.act').textContent === 'GUILD'
  && drawn('dark-4-7').querySelector('.ic').classList.contains('w'));
check('…names are links to their Dossier (a.ref); a struct is its icon and type, "your" from ACTING AS',
  [...sinceLines()[0].querySelectorAll('a.ref')].map((a) => a.textContent + ':' + a.getAttribute('data-kind')).join(',') === 'Kestrin:player'
  && fold(sinceLines()[0].querySelector('.sown').textContent) === 'your Command Ship' && !/5-9021/.test(sinceLines()[0].textContent));
check('…an Order is named as a ref, no ‹Order› › door', drawn('replicate-blocked').querySelector('a.ref[data-kind="order"]').textContent === 'Replicate' && !drawn('replicate-blocked').querySelector('a.door'));
check('…and a line\'s own ids stay ids (1-3402 is not inside 1-34020)', drawn('join-1-3402').querySelector('.id').textContent === '1-3402');

// ══════════════════════════════════════════════════════════════════════════
console.log('\n— ⌘K empty in Command: the same count, the same rows, the same lines');
const P = await openPalette(w);
let groups = paletteGroups(P.pd);
check('the empty palette leads with "Needs you · 4", then Since you left (B1:2)', groups[0] && groups[0].group === 'Needs you · 4' && groups[1] && groups[1].group === 'Since you left',
  groups.map((g) => g.group).join(','));
check('…3 of the 4 rows, then "All 4 in Now ›" (a row is hidden; r24: Sitrep is Now)', groups[0].rows.length === 4 && groups[0].rows.slice(0, 3).every((r) => r.querySelector('.row'))
  && fold(groups[0].rows[3].textContent) === 'All 4 in Now ›');
const sitrepRowText = rows().slice(0, 3).map((r) => fold(r.textContent));
const paletteRowText = groups[0].rows.slice(0, 3).map((r) => fold(r.querySelector('.row').textContent));
check('Needs-you rows read word for word as in Sitrep (title · reason · plan, the selected one filled)', JSON.stringify(sitrepRowText) === JSON.stringify(paletteRowText),
  JSON.stringify(paletteRowText));
check('…only the first is filled here too', groups[0].rows.filter((r) => r.querySelector('.btn.pri')).length === 1 && groups[0].rows[0].querySelector('.btn.pri'));
check('Since you left: 2 lines, then "4 more since 22:40 ›" (§8c: ⌘K 2 + 4 more)', groups[1].rows.length === 3 && fold(groups[1].rows[2].textContent) === '4 more since 22:40 ›');
check('…the raid line reads word for word as in Now (its own door: Map ›)', lineText(groups[1].rows[0].querySelector('.fl')) === RAID_PAL && groups[1].rows[0].querySelector('.fl.pin'),
  fold(groups[1].rows[0].textContent));
check('…and so does 06:58', lineText(groups[1].rows[1].querySelector('.fl')) === lineText(drawn('join-1-3402')));
// (Now's own Since you left reads the scope's ids: mcp_feed_lines {scope}; the store is read once.)
check('the palette read Command\'s own copy: no extra read of either source', (w.__HARNESS_CALLS__ || []).filter((c) => c.cmd === 'mcp_needs_you').length === 1
  && (w.__HARNESS_CALLS__ || []).filter((c) => c.cmd === 'mcp_feed_lines' && !(c.args && (c.args.subject || c.args.scope))).length === 1,
  (w.__HARNESS_CALLS__ || []).filter((c) => /needs|feed/.test(c.cmd)).map((c) => c.cmd).join(','));
check('the group counts the acts: H2 = ⌘K group = rail = keycap',
  groups[0].group === h2() && railSum() === 4 && kBadge() === 4);
{
  // ⇧↵ on a Needs-you row is its Dossier; Tab lists its verbs (one grammar, §4).
  const T = P.pf.Board.Terminal;
  check('…a Needs-you row is a subject row too: ⌥1–⌥3 are its kind\'s first verbs', T.emptyRows()[0].keys && T.emptyRows()[0].subject.id === '5-9021');
}

// ── The count follows the source (AppEvent NeedsYouChanged) ──────────────
WORLD.NEEDS.rows.shift();
WORLD.NEEDS.count = 3;
w.__HARNESS_EMIT__('needs-you-changed', { count: 3 });
await until(() => h2() === 'Needs you · 3', 4000);
await tick(80);
groups = paletteGroups(P.pd);
check('a NeedsYouChanged re-reads: Sitrep "Needs you · 3"', h2() === 'Needs you · 3');
check('…the rail drops Military\'s badge (Industry 1 · Guilds & Galaxy 2)', JSON.stringify(railBadges()) === JSON.stringify({ industry: 1, galaxy: 2 }) && !d.querySelector('#cmd-rail a[data-room="military"]').hasAttribute('aria-label'));
check('…the ⌘K keycap says 3', kBadge() === 3 && /3 need you$/.test(d.getElementById('cmd-k').getAttribute('aria-label')));
check('…and the open palette redraws: "Needs you · 3", all three shown, no Sitrep door', groups[0].group === 'Needs you · 3' && groups[0].rows.length === 3
  && groups[0].rows.every((r) => r.querySelector('.row')), groups.map((g) => g.group + ':' + g.rows.length).join(','));
check('…one count everywhere', Number(h2().split('· ')[1]) === railSum() && railSum() === kBadge() && kBadge() === Number(groups[0].group.split('· ')[1]));

// ── A row's plan presses its Ticket (ticket.js, Ticket.press) ────────────
{
  const presses = [];
  const realTicket = w.Ticket;
  w.Ticket = { press: (plan, how, opts) => { presses.push({ plan, how, opts }); return Promise.resolve(null); }, current: null, handles: () => true };
  rows()[0].focus();
  const list = needsCard().querySelector('[role="list"]');
  list.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  check('Enter presses the selected row\'s plan through Ticket.press, keyed "enter"', presses.length === 1 && presses[0].plan.act === 'feed' && presses[0].how === 'enter'
    && presses[0].plan.subject && presses[0].plan.subject.id === '4-7', JSON.stringify(presses.map((p) => [p.plan.act, p.how])));
  check('…its Ticket and result draw in the card\'s own slot', presses[0] && presses[0].opts.host && presses[0].opts.host.hasAttribute('data-ticket-slot') && presses[0].opts.form === 'res');
  list.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true }));
  check('…⌘↵ arrives as "cmd-enter" (Feed: no Undo returns it)', presses[1] && presses[1].how === 'cmd-enter');
  list.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  check('↓ moves the fill: Saltglass selected, its ▸ plan filled with no keycap', rows()[1].classList.contains('sel') && filled().length === 1
    && rows()[1].querySelector('.btn.pri') && !rows()[1].querySelector('.kbd'));
  list.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true }));
  check('⇧↵ opens the selected row\'s Dossier', C.dossier && C.dossier.id === '1-3402');
  rows()[2].querySelector('[data-plan]').click();
  check('a click on any row\'s plan presses it ("click")', presses[2] && presses[2].plan.act === 'approve' && presses[2].plan.args.guild_id === '0-18' && presses[2].how === 'click');
  // needs_you.rs speaks mcp_struct_act's `defend`; the Ticket's act is `guard`.
  N.press({ key: 'unguarded:5-9021', subject: { kind: 'struct', id: '5-9021' }, plan: { label: 'Guard 5-9021 with 5-9040 · charge Vesk 5 → 0', act: 'defend',
    args: { player: '1-195', defender_id: '5-9040', protected_id: '5-9021' }, key: 'enter' } }, { how: 'enter' });
  check('…a `defend` plan reaches the Ticket as Guard, its args intact', presses[3] && presses[3].plan.act === 'guard' && presses[3].plan.args.protected_id === '5-9021'
    && presses[3].plan.args.defender_id === '5-9040', JSON.stringify(presses[3] && presses[3].plan));
  w.Ticket = realTicket;
}

// ══════════════════════════════════════════════════════════════════════════
// r24 C4: Wren's row on Ashfall 0-18 opens its Approve Ticket, which signs as
// the founder that holds Admit there (needs_you.rs: plan.args.guild).
// ══════════════════════════════════════════════════════════════════════════
{
  console.log('\n— r24 C4 · Approve as the founder, from Needs you');
  const Fx = w.__HARNESS_FIXTURES__;
  const realPv = Fx.mcp_ticket_preview, realSg = Fx.mcp_ticket_sign;
  const founder = { label: 'Ashfall Ops', id: '1-5124', index: 3015, kind: 'founder', right: 'Admit', via: 'guild_owner', words: 'Ashfall Ops · 1-5124 · your founder account · Admit' };
  const pvs = [], sgs = [];
  Fx.mcp_ticket_preview = (a) => {
    pvs.push(JSON.parse(JSON.stringify(a || {})));
    const g = (a && a.args) || {};
    if (!(a && a.act === 'approve' && g.guild === '0-18')) return {};
    return { act: 'approve', plan: { label: 'Approve Wren · Ashfall Yard · 4-31', key: 'cmd-enter' },
      effect: [{ label: 'Ashfall Yard · 4-31', value: '9 → 10 connections · share 2.0 → 1.8 kW' }, { label: 'Members', value: '+1' }],
      signs: [{ msg: 'approve', count: 1 }], signs_words: 'approve 1 · 1 signature', signatures: 1, steps: [{ msg: 'approve', done: false, signs_as: founder }],
      signs_as: founder, signs_as_list: [founder], built_at_block: 2591340 };
  };
  Fx.mcp_ticket_sign = (a) => {
    sgs.push(JSON.parse(JSON.stringify(a || {})));
    return { ok: true, key: 'approve-1', result: { words: 'Approved Wren on Ashfall Yard · 4-31', block: 2591341, signed_at_block: 2591341 }, steps: [{ msg: 'approve', done: true }] };
  };
  // A Ticket may mount in a host's shadow root.
  const findAll = (sel) => {
    const out = [...d.querySelectorAll(sel)];
    d.querySelectorAll('*').forEach((n) => { if (n.shadowRoot) out.push(...n.shadowRoot.querySelectorAll(sel)); });
    return out;
  };
  const wren = rows().find((r) => /Wren/.test(r.querySelector('.t').textContent));
  check('Wren\'s row carries guild 0-18 (the guild whose answerer signs)', N.rows().some((r) => r.key === 'join:0-18' && r.plan.args.guild === '0-18'));
  wren.querySelector('[data-plan]').click();
  const tk = await until(() => findAll('section[data-ticket="approve"]').find((s) => s.querySelector('.btns > .btn[data-plan]')), 8000);
  check('…its plan opens the Approve Ticket on 0-18 (the app\'s preview, asked with guild 0-18)', !!tk && pvs.some((p) => p.act === 'approve' && p.args.guild === '0-18' && p.args.requests.join() === '1-6011'),
    JSON.stringify(pvs));
  const eff = tk ? [...tk.querySelectorAll('dl.eff > div')].map((x) => fold(x.querySelector('dt').textContent) + ': ' + fold(x.querySelector('dd').textContent)) : [];
  check('…Signs as: Ashfall Ops · 1-5124 · your founder account · Admit', eff.includes('Signs as: Ashfall Ops · 1-5124 · your founder account · Admit'), eff.join(' / '));
  tk && tk.querySelector('.btns > .btn[data-plan]').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  const sg = await until(() => sgs[0], 6000);
  check('…and signs with guild 0-18, held to the founder it showed (expect_signer 1-5124)',
    sg && sg.act === 'approve' && sg.args.guild === '0-18' && sg.args.expect_signer === '1-5124' && sg.args.requests.join() === '1-6011' && sg.args.substation === '4-31', JSON.stringify(sg));
  Fx.mcp_ticket_preview = realPv; Fx.mcp_ticket_sign = realSg;
  await tick(60);
}

// ══════════════════════════════════════════════════════════════════════════
console.log('\n— fold and pin (§1.6)');
{
  const raid = () => sinceLines().find((l) => l.getAttribute('data-line') === 'raid-2-4410-0310');
  const btn = raid().querySelector('button[data-fold]');
  check('the fold is a disclosure line button named by its act', btn.textContent === 'Show 4 lines' && btn.getAttribute('aria-expanded') === 'false' && btn.classList.contains('lb'));
  btn.click();
  await tick(30);
  const open = raid();
  const nested = open.nextElementSibling && open.nextElementSibling.querySelector('.feed[role="list"]');
  check('opened: "Hide 4 lines", aria-expanded', open.querySelector('button[data-fold]').textContent === 'Hide 4 lines' && open.querySelector('button[data-fold]').getAttribute('aria-expanded') === 'true');
  check('…its 4 lines follow as a nested list, newest first, named for the raid', !!nested && nested.getAttribute('aria-label') === 'Kestrin raided 2-4410 · your Command Ship · HP 6 → 4 · 0 ore taken, 4 lines'
    && [...nested.querySelectorAll('.fl')].map((l) => l.querySelector('.tm').textContent).join(',') === '03:14,03:12,03:10,03:10',
    nested && [...nested.querySelectorAll('.fl')].map((l) => lineText(l)).join(' | '));
  check('…REGISTRY credits what held it; the Response lines name both structs', nested && lineText(nested.querySelectorAll('.fl')[0]) === '03:14 REGISTRY Raid 2-4410 · attacker left · 0 ore taken · shields up · Kestrin\'s Battleship destroyed'
    && lineText(nested.querySelectorAll('.fl')[1]) === '03:12 ORDER Response · your Starfighter destroyed Kestrin\'s Battleship',
    nested && lineText(nested.querySelectorAll('.fl')[1]));
  check('…and it loses its gold edge: opened, it is not pinned', !open.classList.contains('pin') && F.isOpened('raid-2-4410-0310'));
  check('…and the app is told (mcp_feed_open {id}), so every window drops the pin', (w.__HARNESS_CALLS__ || []).some((c) => c.cmd === 'mcp_feed_open' && c.args && c.args.id === 'raid-2-4410-0310'));
  C.go('sitrep', 'stream'); await tick(40); C.go('sitrep', 'now'); await tick(40);
  check('redrawn, it still leads (it mattered: a raid on us), but nothing is pinned', sinceLines()[0].getAttribute('data-line') === 'raid-2-4410-0310'
    && !sinceLines().some((l) => l.classList.contains('pin')), sinceLines().map((l) => l.querySelector('.tm').textContent).join(','));

  // A new THEM act on you pins above newer routine lines until opened.
  const hit = { id: 'hit-0500', t_ms: WORLD.at(5, 0), actor: 'THEM', subject: { kind: 'player', id: '1-2207', label: 'Kestrin' },
    refs: [{ kind: 'struct', id: '5-9034', type: 'Ore Refinery', owner: '1-195' }], words: 'Kestrin hit 5-9034 · HP 6 → 5', pinned: true, severity: 'important', door: { label: 'Map', kind: 'map', id: '2-4410' } };
  WORLD.LINES.unshift(hit);
  w.__HARNESS_EMIT__('feed-line', hit);
  await until(() => sinceLines()[0] && sinceLines()[0].getAttribute('data-line') === 'hit-0500', 3000);
  check('a THEM line arriving (AppEvent FeedLine) leads as the newest raid on us, pinned, gold edge, Record ›', sinceLines()[0].getAttribute('data-line') === 'hit-0500' && sinceLines()[0].classList.contains('pin')
    && lineText(sinceLines()[0]) === '05:00 RAID ON YOU, THEM, Kestrin hit your Refinery · HP 6 → 5 Record ›', lineText(sinceLines()[0]));
  await tick(900);
  check('…and the older raid folds into the Log (4 more), after the scope\'s read too', sinceLines().length === 1 && sinceLines()[0].getAttribute('data-line') === 'hit-0500'
    && fold(since().querySelector('a.door[data-more]').textContent) === '4 more in the Log ›', fold(since().textContent));
}

// ══════════════════════════════════════════════════════════════════════════
console.log('\n— Log: the night by watch (r24 6A: H1:1 replaces the Stream, CANON r7)');
{
  C.go('sitrep', 'stream');
  await until(() => sitrep.querySelector('.hist-logcard .hist-watch .fl'), 5000);
  check('the Log draws its tab row (Now · Log) so you can come back', !d.getElementById('cmd-tabs').classList.contains('hidden')
    && d.querySelector('#cmd-tabs [data-tab="stream"]').getAttribute('aria-selected') === 'true');
  const seg = sitrep.querySelector('.hist-logcard .hist-win [role="radiogroup"]');
  const radios = seg ? [...seg.querySelectorAll('[role="radio"]')] : [];
  check('…its Window: Since you left · 24h · 7d · 14d, Since you left checked (no actor filter: H1 draws Names)',
    radios.map((b) => b.textContent).join(',') === 'Since you left,24h,7d,14d' && radios[0].getAttribute('aria-checked') === 'true' && !sitrep.querySelector('[data-by]'),
    radios.map((b) => b.textContent).join(','));
  const lines = () => [...sitrep.querySelectorAll('.hist-logcard .hist-watch .fl')];
  check('…lines sit under their watch, each watch headed by its clock times', lines().length > 0
    && [...sitrep.querySelectorAll('.hist-logcard .hist-watch h3')].every((h) => /^\d\d:\d\d–\d\d:\d\d$/.test(h.textContent)));
  const ping = lines().find((l) => l.getAttribute('data-line') === 'agent-ping');
  check('…an AGENT post stays in view; its door waits under its ⋯, the inverse last (06:30 PING · Undo (Remove for everyone))', !!ping && ping.querySelector('.ctl').firstElementChild.querySelector('button.door.more')
    && ping.querySelector('.ctl').lastElementChild.textContent === 'Undo (Remove for everyone)' && !ping.querySelector('.ctl > a.door'));
  const patrol = lines().find((l) => l.getAttribute('data-line') === 'agent-patrol');
  check('…a local write keeps `local` as a log tag', !!patrol && /· local$/.test(fold(patrol.querySelector('.fl-w').textContent)));
}

// ══════════════════════════════════════════════════════════════════════════
console.log('\n— one line, word for word: Sitrep, ⌘K, a Dossier\'s Activity, a result line');
{
  // Vesk guards 5-9021 with 5-9040 at 07:14 (B1:5): the act lands as a YOU line.
  const guard = { id: 'you-guard-344', t_ms: WORLD.at(7, 14), block: 2591344, actor: 'YOU', subject: { kind: 'struct', id: '5-9021', type: 'Command Ship', owner: '1-195' },
    refs: [{ kind: 'struct', id: '5-9040', type: 'Starfighter', slot: 0, owner: '1-195' }], words: 'guarded 5-9021 with Starfighter 5-9040', severity: 'notice',
    inverse: { label: 'Undo (Clear guard)', act: 'defense_clear', args: { player: '1-195', defender_id: '5-9040' }, charge: 1, until_block: 2591345 } };
  WORLD.LINES.unshift(guard);
  w.__HARNESS_EMIT__('feed-line', guard);
  await until(() => sitrep.querySelector('[data-line="you-guard-344"]'), 3000);
  const inStream = fold(sitrep.querySelector('[data-line="you-guard-344"] .fl-w').textContent);
  check('the act lands in the Stream as YOU (B1:6): "YOU guarded your Command Ship with your Starfighter"', inStream === 'YOU guarded your Command Ship with your Starfighter', inStream);

  C.go('sitrep', 'now'); await tick(40);
  P.cmd.value = 'x'; await P.type('');
  const pal = [...P.pd.querySelectorAll('.tm-kit .fl')];
  const palGuard = pal.find((l) => l.getAttribute('data-line') === 'you-guard-344');
  const palRaid = pal.find((l) => l.getAttribute('data-line') === 'hit-0500');
  check('…⌘K\'s Since you left draws it with the same words', !!palGuard && fold(palGuard.querySelector('.fl-w').textContent) === inStream, palGuard && lineText(palGuard));

  // A Dossier's Activity: the struct's, and the planet's (raid lines).
  const host = d.createElement('aside'); host.className = 'side dos'; d.body.appendChild(host);
  await w.Dossier.render(host, 'struct', '5-9021', { where: 'pane', tab: 'activity' });
  await until(() => host.querySelector('[role="tabpanel"] .fl[data-line="you-guard-344"]'), 4000);
  const dosGuard = host.querySelector('[role="tabpanel"] .fl[data-line="you-guard-344"]');
  check('…the Command Ship\'s Dossier · Activity draws it with the same words (mcp_feed_lines by subject)', !!dosGuard && fold(dosGuard.querySelector('.fl-w').textContent) === inStream);
  check('…the whole line, time and inverse included, is one string on all three',
    lineText(dosGuard) === lineText(palGuard) && lineText(palGuard) === lineText(sitrep.ownerDocument.defaultView.FeedLine.node(guard, { block: 2591344 })),
    lineText(dosGuard) + ' ≠ ' + lineText(palGuard));
  const asked = (w.__HARNESS_CALLS__ || []).filter((c) => c.cmd === 'mcp_feed_lines' && c.args && c.args.subject);
  check('…asked by subject {kind, id}', asked.some((c) => c.args.subject.kind === 'struct' && c.args.subject.id === '5-9021'));
  const res = FL.node(guard, { result: true, block: 2591344 });
  check('…as a result line (.fl.sel, role=status on the words): the same words', res.classList.contains('sel') && res.querySelector('.fl-w').getAttribute('role') === 'status'
    && fold(res.querySelector('.fl-w').textContent) === inStream && FL.words(guard) === inStream);
  check('…its inverse is the line\'s last control, dim with its block while the battery can\'t pay (§5c)',
    res.querySelector('.ctl').lastElementChild.matches('button.lb.na[aria-disabled="true"]') && fold(res.querySelector('.ctl').lastElementChild.textContent) === 'Undo (Clear guard) · at block 2,591,345'
    && fold(FL.node(guard, { block: 2591345 }).querySelector('.ctl').lastElementChild.textContent) === 'Undo (Clear guard)');

  // A refusal: the act's own voice on the line, the chain's code and words only under its ⋯.
  const refused = FL.node({ id: 'ref-1', t_ms: WORLD.at(7, 12), actor: 'ORDER', order: 'Build', words: '· Extractor on Tamsin-30 not sent · Tamsin-30 charge 0 of 5',
    door: { label: 'Log', kind: 'log', id: 'Build' }, more: { code: 2021, words: 'charge already used this block' }, severity: 'important' });
  check('a refusal\'s chain code and words wait under the line\'s ⋯, never on the line', !/2021|already used/.test(refused.querySelector('.fl-w').textContent)
    && !!refused.querySelector('.ctl button.door.more[aria-haspopup="menu"]') && (() => {
      refused.querySelector('.ctl button.door.more').click();
      const item = refused.querySelector('.menu [role="menuitem"]');
      return item && item.textContent === 'Copy code 2021 · charge already used this block';
    })());

  host.innerHTML = '';
  await w.Dossier.render(host, 'planet', '2-4410', { where: 'pane', tab: 'activity' });
  await until(() => host.querySelector('[role="tabpanel"] .fl[data-line="raid-2-4410-0310"]'), 4000);
  const dosRaid = host.querySelector('[role="tabpanel"] .fl[data-line="raid-2-4410-0310"]');
  const sitRaidNode = FL.node(F.lines().find((l) => l.id === 'raid-2-4410-0310'));
  check('…the raid line reads the same in Planet 2-4410\'s Activity as in Sitrep and ⌘K', !!dosRaid && fold(dosRaid.querySelector('.fl-w').textContent) === fold(sitRaidNode.querySelector('.fl-w').textContent)
    && fold(dosRaid.querySelector('.fl-w').textContent) === 'THEM Kestrin raided 2-4410 · your Command Ship · HP 6 → 4 · 0 ore taken', dosRaid && fold(dosRaid.textContent));
  check('…and ⌘K drew that new pin first', !!palRaid && pal[0] === palRaid);
  host.remove();
}

// ══════════════════════════════════════════════════════════════════════════
console.log('\n— other players\' words stay text');
{
  const EVIL = '<img src=x onerror="window.__PWN__=9">';
  const bad = { id: 'evil-1', t_ms: WORLD.at(7, 14) + 30e3, actor: 'GUILD', subject: { kind: 'player', id: '1-666', label: EVIL },
    words: EVIL + ' in Orbital Hydro: "<script>window.__PWN__=8</script>" · 1-666', door: { label: 'Room', kind: 'room', id: '0-1' }, severity: 'notice' };
  WORLD.LINES.unshift(bad);
  w.__HARNESS_EMIT__('feed-line', bad);
  WORLD.NEEDS.rows.unshift({ key: 'evil-join', subject: { kind: 'player', id: '1-666', label: EVIL }, title: EVIL + ' · 1-666', reason: '"><b>asks</b> to join',
    plan: { label: 'Approve ' + EVIL, act: 'approve', args: {}, key: 'open' } });
  WORLD.NEEDS.count = 4;
  w.__HARNESS_EMIT__('needs-you-changed', { count: 4 });
  await until(() => sitrep.querySelector('[data-need="evil-join"]'), 4000);
  const row = sitrep.querySelector('[data-need="evil-join"]');
  // A GUILD notice is not what mattered (r24 S4): it is read in the Log.
  C.go('sitrep', 'stream');
  await until(() => sitrep.querySelector('[data-line="evil-1"]'), 4000);
  const line = sitrep.querySelector('[data-line="evil-1"]');
  check('a hostile name and message in a feed line are text: no element, nothing ran', !!line && !line.querySelector('img[src="x"], script, b') && line.textContent.indexOf('<img src=x') >= 0
    && line.textContent.indexOf('<script>') >= 0 && w.__PWN__ === undefined);
  check('…the name is still its link, by its text', line.querySelector('a.ref') && line.querySelector('a.ref').textContent === EVIL && line.querySelector('a.ref').getAttribute('data-id') === '1-666');
  check('a hostile Needs-you row is text in title, reason and plan', !!row && !row.querySelector('img[src="x"], b') && row.textContent.indexOf('<b>asks</b>') >= 0 && w.__PWN__ === undefined);
  C.go('sitrep', 'now'); await tick(40);
  P.cmd.value = 'x'; await P.type('');
  const pl = P.pd.querySelector('.tm-kit [data-need="evil-join"]');
  const pline = P.pd.querySelector('.tm-kit [data-line="evil-1"]');
  check('…and in ⌘K', !!pl && !pl.querySelector('img[src="x"], b') && !!pline && !pline.querySelector('img[src="x"], script') && P.pf.__PWN__ === undefined && w.__PWN__ === undefined,
    [!!pl, !!pline, P.pf.__PWN__, w.__PWN__, paletteGroups(P.pd).map((g) => g.group + ':' + g.rows.length).join(',')].join(' / '));
  check('…where it is still one count with Sitrep and the rail', Number(paletteGroups(P.pd)[0].group.split('· ')[1]) === N.count() && railSum() === N.count() && h2() === 'Needs you · ' + N.count());
}

// ── Leaving marks the moment (mcp_feed_mark_seen) ────────────────────────
w.dispatchEvent(new w.Event('pagehide'));
await tick(30);
check('leaving the window after Since you left was drawn marks it read (mcp_feed_mark_seen {at_ms})', (w.__HARNESS_CALLS__ || []).some((c) => c.cmd === 'mcp_feed_mark_seen' && c.args && typeof c.args.at_ms === 'number'));
dom.window.close();

// ══════════════════════════════════════════════════════════════════════════
console.log('\n— the calm morning (2,591,353: B2:6, K0 part 23)');
{
  const dom2 = await load('?fixture=sitrep&needs=0#/sitrep');
  const w2 = dom2.window, d2 = w2.document;
  await until(() => w2.Command && d2.querySelector('#cmd-sitrep .sitrep-needs'), 20000);
  const card2 = d2.querySelector('#cmd-sitrep .sitrep-needs');
  check('Needs you keeps its card at 0: H2 "Needs you · 0"', fold(card2.querySelector('h2').textContent) === 'Needs you · 0');
  check('…one line of what was cleared, in block order', fold(card2.querySelector('.segs').textContent) === 'clearedGuard 344Approve 345Infuse 348Feed 352'
    || [...card2.querySelectorAll('.segs > span')].map((s) => s.textContent).join('|') === 'cleared|Guard 344|Approve 345|Infuse 348|Feed 352');
  const g = card2.querySelector('[role="group"]');
  check('…then a plain Next group (labelled, not a heading), never filled', !!g && d2.getElementById(g.getAttribute('aria-labelledby')).textContent === 'Next'
    && g.querySelectorAll('.row').length === 2 && !g.querySelector('.btn.pri, .kbd') && [...g.querySelectorAll('[data-plan]')].every((b) => b.querySelector('.opn')));
  check('…Next reads K0 part 23 word for word', [...g.querySelectorAll('.row')].map(rowText).join(' | ')
    === 'Halcyon · 2-8812 Net ~2,220 α · top of Targets Raid 2-8812 ▸ | Bounty · Quell, Ilse, Pike owed 42 α · since 06:10 Send 42 α · Quell, Ilse, Pike ▸',
    [...g.querySelectorAll('.row')].map(rowText).join(' | '));
  check('no badge on the rail or the ⌘K keycap; its name says nothing needs you', !d2.querySelector('#cmd-rail .badge') && !d2.querySelector('#cmd-k .badge')
    && d2.getElementById('cmd-k').getAttribute('aria-label') === 'Search or command. Command palette, nothing needs you');
  const lines2 = [...d2.querySelectorAll('#cmd-sitrep .sitrep-since .feed[role="list"] > .fl')];
  const drawn2 = (id) => { const l = w2.StructsFeed.since().find((x) => x.id === id); return l ? w2.FeedLine.list([l], { arranged: true, nav: () => {} }).querySelector('.fl') : null; };
  const cl = ['join-1-3402', 'dark-4-7', 'replicate-blocked'].map(drawn2);
  check('every cleared line keeps its words, drops its amber and ends with its resolution', lineText(cl[0]) === '06:58 GUILD Saltglass · 1-3402 asked to join · approved 07:14'
    && /· fed 07:14$/.test(lineText(cl[1])) && /· running 07:14$/.test(lineText(cl[2])) && !cl.some((l) => l.querySelector('.ic.w, .warn')),
    cl.map((l) => lineText(l)).join(' | '));
  check('…the raid stays pinned until opened', lines2[0].classList.contains('pin'));
  const P2 = await openPalette(w2);
  const gr = paletteGroups(P2.pd);
  check('⌘K empty draws no Needs you group: it leads with the same plain Next, then Since you left (K0 part 23)', gr[0].group === 'Next' && gr[1] && gr[1].group === 'Since you left'
    && gr[0].rows.length === 2 && !gr.some((x) => /^Needs you/.test(x.group)), gr.map((x) => x.group).join(','));
  check('…its rows are Sitrep\'s Next rows, plain, the first one the active option',
    gr[0].rows.map((r) => fold(r.querySelector('.row').textContent)).join(' | ') === [...g.querySelectorAll('.row')].map((r) => fold(r.textContent)).join(' | ')
    && gr[0].rows[0].classList.contains('is-on') && !gr[0].rows.some((r) => r.querySelector('.btn.pri')));
  dom2.window.close();
}

// ══════════════════════════════════════════════════════════════════════════
console.log('\n— r24 S4 · CANON 07:13: Since you left leads with what mattered');
{
  const dom4 = await load('?fixture=sitrep&canon=1#/sitrep');
  const w4 = dom4.window, d4 = w4.document;
  await until(() => w4.Command && d4.querySelector('#cmd-sitrep .sitrep-since .fl'), 20000);
  const since4 = d4.querySelector('#cmd-sitrep .sitrep-since');
  const lead = [...since4.querySelectorAll('.feed > .fl')];
  check('it leads with 03:10 (the raid on us), 06:40 (the loss), 04:40 (the landing), in that order',
    lead.map((l) => l.querySelector('.tm').textContent.slice(0, 5)).join(',') === '03:10,06:40,04:40', lead.map((l) => lineText(l)).join(' | '));
  check('…each with a Record › door', lead.every((l) => { const a = [...l.querySelectorAll('.ctl a.door')].pop(); return a && fold(a.textContent) === 'Record ›'; }),
    lead.map((l) => fold([...l.querySelectorAll('.ctl a.door')].map((a) => a.textContent).join('/'))).join(' | '));
  check('…then `10 more in the Log ›` (the grudge line and Patrol\'s 06:31 hold among them; no hint explains the order)',
    fold(since4.querySelector('a.door[data-more]').textContent) === '10 more in the Log ›' && !since4.querySelector('.hint:not(.xs)'), fold(since4.querySelector('a.door[data-more]').textContent));
  const F4 = w4.StructsFeed;
  const rest = F4.lead(F4.since()).rest.map((l) => l.id);
  check('…the older landing (01:12), the 00:20 raid repelled and the 23:45 defeat fold, as does YOU held Patrol',
    ['raid-landed-0112', 'raid-repelled-0020', 'raid-defeated-2345', 'you-hold-patrol', 'agent-rival'].every((id) => rest.includes(id)), rest.join(','));
  check('…what mattered is read from the line, never from its time: a loss is `lost`, a landing an Order\'s `landed`',
    F4.mattered({ actor: 'ORDER', words: '· 2 Starfighters lost' }) === 'loss' && F4.mattered({ actor: 'ORDER', words: '· landed on 2-1' }) === 'landing'
    && F4.mattered({ actor: 'THEM', words: 'x' }) === 'on_us' && F4.mattered({ actor: 'GUILD', words: 'landed' }) === null);
  check('…the store is untouched (the Record door is on a copy)', !F4.since().some((l) => l.door && l.door.label === 'Record'));
  lead[2].querySelector('.ctl a.door').click();
  await until(() => /#\/war\//.test(w4.location.hash), 3000);
  // r24 6A (P1:3): Record › is the raid's After action, in Military › Raids.
  check('Record › opens the raid\'s After action at its planet (04:40 → 2-5893, Military › Raids)', w4.Payoff.pending() && w4.Payoff.pending().planet === '2-5893' && /#\/war\/(after|raids)$/.test(w4.location.hash), w4.location.hash);
  // Needs you under SCOPE Armada: every row, in-scope first, heads count both.
  const card4 = d4.querySelector('#cmd-sitrep .sitrep-needs');
  check('Needs you · 4 under Scope Armada: `now · 2 in Armada · 2 outside Armada`, two lists, no row dropped',
    fold(card4.querySelector('.pnl-h').textContent) === 'Needs you · 4now · 2 in Armada · 2 outside Armada'
    && [...card4.querySelectorAll('[role="list"]')].map((l) => l.getAttribute('aria-label')).join(' | ') === 'Needs you, in Armada, 2 | Needs you, outside Armada, 2'
    && card4.querySelectorAll('[role="list"] > .row').length === 4, fold(card4.querySelector('.pnl-h').textContent));
  dom4.window.close();
}

// ══════════════════════════════════════════════════════════════════════════
// r24 5N · the Now room (board N1, frames 1–5): the Day card from viz_day on the
// kit, the one live count, Power's status line, Scope Ashfall's collapse, and
// Wren's Approve Ticket, the one G1 opens.
// ══════════════════════════════════════════════════════════════════════════
console.log('\n— r24 5N · N1:1 the Day card, the live count, Power\'s status line');
{
  const dom5 = await load('?fixture=sitrep&canon=1#/sitrep');
  const w5 = dom5.window, d5 = w5.document;
  await until(() => w5.Command && d5.querySelector('#cmd-sitrep .now-day .v-ch[data-chart="day"] .v-hit') && w5.NowRoom.block, 20000);
  const host5 = d5.getElementById('cmd-sitrep');
  const day = () => host5.querySelector('.now-day');
  const calls = () => (w5.__HARNESS_CALLS__ || []);
  // r25 A (canvas N2, "Alerts at the edge"): the head's one sentence, the page on the
  // left (the window's numbers, your machines), the alerts at the right edge, the Day under.
  const room = host5.querySelector('.now-a');
  const shape = room ? [...room.children].map((c) => c.className + (c.classList.contains('now-cols') ? '[' + [...c.children].map((k) => k.className).join(', ') + ']' : '')).join(' | ') : '';
  check('Now lays out r25 A: the head, then the page beside the alerts, then the Day across the room',
    shape === 'now-head | now-cols[now-main, now-alerts] | pnl span3 now-day', shape);
  check('…the alerts are Needs you, then Since you left, at the right edge (an aside named Alerts)',
    [...room.querySelectorAll('.now-alerts > section')].map((c) => c.className.replace(/^pnl /, '')).join(' | ') === 'span2 sitrep-needs | sitrep-since'
    && room.querySelector('.now-alerts').getAttribute('aria-label') === 'Alerts');
  const head5 = () => fold(room.querySelector('.now-head h2').textContent);
  console.log('   head:', head5(), '/', fold(room.querySelector('.now-head .now-sub').textContent));
  check('…the head is one sentence: what needs you, then the one machine that cannot run, by name', head5() === '4 things need you. Replicating is blocked by power.', head5());
  check('…under it the block, the time, how long you were away', /^Block 2,591,340 · \d\d:\d\d · you were away \d+ (hours|minutes)$/.test(fold(room.querySelector('.now-head .now-sub').textContent)),
    fold(room.querySelector('.now-head .now-sub').textContent));
  const tiles5 = () => [...room.querySelectorAll('.now-tile')].map((t) => [...t.children].map((c) => fold(c.textContent)).join(' '));
  check('…the window\'s three numbers on the game\'s ladders: ore and α net from the Day\'s read, the armada\'s power used and free',
    JSON.stringify(tiles5()) === JSON.stringify(['Ore held +1.95Kg', 'Alpha +140α', 'Power used 90% 2KW free']), JSON.stringify(tiles5()));
  check('…headed by the Day\'s window (Last 24 hours)', fold(room.querySelector('.now-main .now-lbl').textContent) === 'Last 24 hours');
  const mach5 = () => [...room.querySelectorAll('.now-m')].map((m) => m.getAttribute('data-tone') + ':' + [...m.children].map((c) => fold(c.textContent)).filter(Boolean).join(' '));
  check('…your machines: each Order in a player\'s words, one state each, System\'s left to Health',
    mach5().includes('warn:Replicating blocked by power') && mach5().includes('off:Patrolling held until you resume') && mach5()[0] === 'ok:Mining running'
    && !mach5().some((m) => /Delegat|Damage/.test(m)), JSON.stringify(mach5()));
  const NR = w5.NowRoom;
  check('the head\'s sentence (pure): a raid on you leads, then what needs you, else Quiet; then blocked machines, else replicants working',
    NR.headline({ onUs: 1, needs: 4 }) === 'A raid on you is live.' && NR.headline({ needs: 1, running: 3 }) === 'One thing needs you. 3 machines running.'
    && NR.headline({ needs: 0, running: 12, replicants: 3038 }) === 'Quiet. 3,038 replicants working.' && NR.headline({ blocked: 2, running: 5 }) === 'Quiet. 2 machines are stuck.'
    && NR.headline({}) === 'Quiet.' && NR.headline({ blocked: 1, stuck: { name: 'Raiding', words: 'blocked by raids' } }) === 'Quiet. Raiding is blocked by raids.');
  check('a machine line (pure): proofs an hour from its budget, waiting in its own words, a switched-off Order absent',
    NR.machineOf({ id: 'harvest', room: 'industry', on: true, state: 'running', budget: { used: 357, unit: 'proofs/h' } }).words === '357 proofs an hour'
    && NR.machineOf({ id: 'build', room: 'industry', on: true, state: 'running', budget: { used: 1, unit: 'signed/h' } }).words === '1 build an hour'
    && NR.machineOf({ id: 'raid', room: 'military', on: true, state: 'running', waits: 'no planet worth the trip' }).words === 'waiting: no planet worth the trip'
    && NR.machineOf({ id: 'sweep', room: 'industry', on: false, state: 'holding' }) === null
    && NR.machineOf({ id: 'delegation', room: 'system', on: true, state: 'running' }) === null);
  check('…the Day is read from viz_day for the scope and window (Armada · 24h)', calls().some((c) => c.cmd === 'viz_day' && c.args.scope === 'armada' && c.args.window === '24h'));
  check('…its head: `Day · Armada`, the window it covers, `you left 22:40`, the ladder on 24h, Table',
    fold(day().querySelector('.pnl-h h2').textContent) === 'Day · Armada' && /^\w{3} \d+ 07:13 – \w{3} \d+ 07:13$/.test(fold(day().querySelector('.pnl-h > .hint').textContent))
    && fold(day().querySelector('.pnl-h .v-lg').textContent) === 'you left 22:40'
    && day().querySelector('.pnl-h [role="radiogroup"] [aria-checked="true"]').textContent === '24h' && !!day().querySelector('.pnl-h > button.lb'),
    fold(day().querySelector('.pnl-h').textContent));
  const rds = () => [...day().querySelectorAll('.v-ch .v-rd')].map((r) => [...r.children].map((c) => fold(c.textContent)).join(' '));
  check('…net ore +1,946 (held · net · 24 h) and α +140 (net · 24 h) at the now end', JSON.stringify(rds()) === JSON.stringify(['+1,946 ore held · net · 24 h', '+140 α net · 24 h']), JSON.stringify(rds()));
  check('…the panes are labelled Net · ore and Net · α, scaled +2,000 ore and +200 α',
    ['Net · ore', 'Net · α', '+2,000 ore', '+200 α'].every((t) => [...day().querySelectorAll('.v-lab')].some((l) => fold(l.textContent) === t)));
  check('…three lanes, By us · On us · Hulls (no You lane on Now)', ['By us', 'On us', 'Hulls'].every((t) => [...day().querySelectorAll('.v-lab')].some((l) => fold(l.textContent) === t))
    && ![...day().querySelectorAll('.v-lab')].some((l) => fold(l.textContent) === 'You'));
  const hits = () => [...day().querySelectorAll('.v-hit')];
  const at = (b) => b.getAttribute('aria-label').slice(0, 5);
  const by = (g) => hits().filter((b) => b.getAttribute('data-glyph') === g).map(at).sort().join(',');
  check('markers per CANON\'s event table: landed 08:05 · 12:30 · 16:55 · 20:20 · 01:12 · 04:40',
    by('landed') === ['01:12', '04:40', '08:05', '12:30', '16:55', '20:20'].join(','), by('landed'));
  check('…defeated 10:10 · 23:45, voided 14:30, repelled 09:40 · 18:05 · 00:20', by('defeated') === '10:10,23:45' && by('voided') === '14:30' && by('repelled') === '00:20,09:40,18:05');
  check('…left 06:41 (Oriel-88) and 03:10 (Kestrin, attacker left): one glyph', by('left') === '03:10,06:41'
    && hits().filter((b) => b.getAttribute('data-glyph') === 'left').map((b) => b.getAttribute('data-lane')).sort().join(',') === 'by_us,on_us');
  check('…Hulls: hit 03:10, lost 10:10 · 23:45 · 06:40 (both hulls one mark), rebuild started 07:02', by('hit') === '03:10' && by('lost') === '06:40,10:10,23:45' && by('building') === '07:02');
  check('…no mark later than now, none for Patrol\'s hold (06:31 is in the Log, not on Now\'s day)', hits().length === 19 && !hits().some((b) => /^06:31/.test(b.getAttribute('aria-label'))), hits().length);
  const lg = fold(day().querySelector('.v-lg[aria-label="Markers"]').textContent);
  check('…the legend: one swatch per outcome, counted (lost · 4 counts both 06:40 hulls)',
    lg === 'landed · 6defeated · 2voided · 1repelled · 3left · 2hit · 1lost · 4rebuild started · 1', lg);
  const px = (b, k) => parseFloat(b.style[k]);
  const m0640 = hits().find((b) => /^06:40/.test(b.getAttribute('aria-label')));
  const m0702 = hits().find((b) => /^07:02/.test(b.getAttribute('aria-label')));
  check('markers are 20 px marks on 24 px targets that stack, never shrink: 07:02 takes the Hulls lane\'s second row under 06:40',
    w5.PixelKit.MARK === 10 && w5.PixelKit.LANE === 12 && px(m0702, 'top') - px(m0640, 'top') === 24 && Math.abs(px(m0702, 'left') - px(m0640, 'left')) < 24);
  check('…each marker sits on its own minute: 03:10\'s On us and Hulls marks share one column', (() => {
    const two = hits().filter((b) => /^03:10/.test(b.getAttribute('aria-label')));
    return two.length === 2 && px(two[0], 'left') === px(two[1], 'left') && px(two[0], 'top') !== px(two[1], 'top');
  })());
  check('…one roving tab stop over the markers', hits().filter((b) => b.tabIndex === 0).length === 1);
  check('a marker is named by its feed line (06:40: ORDER Raid · Oriel-88 at Calder\'s 2-5307 …)', /^06:40, ORDER Raid · Oriel-88 at Calder's 2-5307 · 2 hulls lost .* · left 06:41, hull lost, 2$/.test(m0640.getAttribute('aria-label')), m0640.getAttribute('aria-label'));

  // ── N1:2 · hover a marker → its feed line in the readout row under the axis ──
  const rdo = () => day().querySelector('.v-tip');
  check('the readout row waits under the axis, out of the way until a marker is hovered', rdo().hidden && rdo().previousElementSibling.classList.contains('v-brk'));
  m0640.dispatchEvent(new w5.MouseEvent('mouseenter'));
  const store = w5.StructsFeed.lines().find((l) => l.id === 'raid-loss-0640');
  const rline = rdo().querySelector('.fl');
  check('hover 06:40 → the same feed line, word for word, in the readout row (N1:2)', !rdo().hidden && rline.getAttribute('data-line') === 'raid-loss-0640'
    && fold(rline.querySelector('.fl-w').textContent) === w5.FeedLine.words(store) && fold(rline.querySelector('.fl-w').textContent) === "ORDER Raid · Oriel-88 at Calder's 2-5307 · 2 hulls lost (Oriel-88's Starfighter, Oriel-88's Stealth Bomber) · left 06:41",
    rline && fold(rline.textContent));
  check('…with its own door (Map ›), not Record ›', fold([...rline.querySelectorAll('.ctl a.door')].map((a) => a.textContent).join()) === 'Map ›');
  check('…and the values at that column: 06:40 · ore net +1,946 · α net +140.0 · hulls 4 lost · 0 rebuilt · 0 building',
    [...rdo().querySelectorAll('.v-tipv > span')].map((x) => fold(x.textContent)).join(' | ') === '06:40 | ore net +1,946 | α net +140.0 | hulls 4 lost · 0 rebuilt · 0 building',
    [...rdo().querySelectorAll('.v-tipv > span')].map((x) => fold(x.textContent)).join(' | '));
  check('…the marker is described by the readout (aria-describedby), the row a polite status', m0640.getAttribute('aria-describedby') === rdo().id && rdo().getAttribute('role') === 'status');
  check('…the line in the Since you left list and the readout are one line (one renderer)', fold(host5.querySelector('.sitrep-since .fl[data-line="raid-loss-0640"] .fl-w').textContent).replace(/^LOSS, ORDER, /, 'ORDER ')
    === fold(rline.querySelector('.fl-w').textContent), fold(host5.querySelector('.sitrep-since .fl[data-line="raid-loss-0640"] .fl-w').textContent));
  const m0310 = hits().find((b) => b.getAttribute('data-glyph') === 'hit');
  m0310.dispatchEvent(new w5.MouseEvent('mouseenter'));
  check('hover 03:10\'s hit → Kestrin\'s raid line; ore net +1,573 there (V1:2); the two defeats\' Command Ships already lost', rdo().querySelector('.fl').getAttribute('data-line') === 'raid-2-4410-0310'
    && [...rdo().querySelectorAll('.v-tipv > span')].map((x) => fold(x.textContent)).join(' | ') === '03:10 | ore net +1,573 | α net +188.0 | hulls 2 lost · 0 rebuilt · 0 building',
    [...rdo().querySelectorAll('.v-tipv > span')].map((x) => fold(x.textContent)).join(' | '));
  m0640.focus();
  m0640.dispatchEvent(new w5.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  check('→ walks time across lanes: 06:40 → 06:41 (Oriel-88 left, By us)', /^06:41/.test(d5.activeElement.getAttribute('aria-label')) && d5.activeElement.tabIndex === 0
    && rdo().querySelector('.fl').getAttribute('data-line') === 'raid-loss-0640');
  d5.activeElement.dispatchEvent(new w5.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  check('↓ changes lane to the nearest mark in time (On us · 03:10)', /^03:10/.test(d5.activeElement.getAttribute('aria-label')) && d5.activeElement.getAttribute('data-lane') === 'on_us');
  d5.activeElement.dispatchEvent(new w5.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  check('Enter pins the readout; Esc unpins', rdo().hasAttribute('data-pinned') && (d5.activeElement.dispatchEvent(new w5.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })), !rdo().hasAttribute('data-pinned')));

  // ── the live count (CANON: one rule, raids involving our armada, by us or on us) ──
  const live = () => day().querySelector('a.door[data-live]');
  check('`0 live ›` at the lanes\' now end: the one stranger raid is not ours', !!live() && fold(live().textContent) === '0 live ›' && live().getAttribute('data-live') === '0');
  check('…named "0 live, raids involving our armada, by us or on us, at block 2,591,340, Map"; its › unspoken',
    live().getAttribute('aria-label') === '0 live, raids involving our armada, by us or on us, at block 2,591,340, Map' && live().querySelector('.opn').getAttribute('aria-hidden') === 'true',
    live().getAttribute('aria-label'));
  live().click();
  await tick(30);
  check('…it opens the Map (none live: at your own planet, 2-4410)', w5.__HARNESS_NOW__.opened.length === 1 && w5.__HARNESS_NOW__.opened[0].planetId === '2-4410');
  check('liveCount is the one rule: Me / Armada by our side, a guild by its members, Galaxy every live raid; ids whole',
    w5.NowRoom.liveCount([{ live: true, our_side: 'attacker', attacker: '1-195' }, { live: true, our_side: 'none', attacker: '1-1950', defender: '1-7' }, { live: false, our_side: 'defender', defender: '1-195' }], 'armada') === 1
    && w5.NowRoom.liveCount([{ live: true, our_side: 'none', attacker: '1-1950' }], 'me', { me: '1-195' }) === 0
    && w5.NowRoom.liveCount([{ live: true, attacker: '1-60011' }, { live: true, defender: '1-6001' }], 'guild:0-18', { members: ['1-6001'] }) === 1
    && w5.NowRoom.liveCount([{ live: true, our_side: 'none' }], 'galaxy') === 1 && w5.NowRoom.liveCount(null, 'armada') === null
    && w5.NowRoom.liveCount([], 'guild:0-18', {}) === null);

  // ── the ladder and the Table ──
  day().querySelector('.pnl-h [data-rung="8h"]').click();
  await until(() => day() && /· 8 h$/.test(rds()[1] || ''), 4000);
  check('the ladder re-reads: 8h asks viz_day {window: 8h}; the readouts are the 8 h\'s (+649 ore · +14 α)', calls().some((c) => c.cmd === 'viz_day' && c.args.window === '8h')
    && day().querySelector('.pnl-h [aria-checked="true"]').textContent === '8h' && rds().join(' / ') === '+649 ore held · net · 8 h / +14 α net · 8 h', rds().join(' / '));
  day().querySelector('.pnl-h [data-rung="24h"]').click();
  await until(() => /· 24 h$/.test(rds()[1] || ''), 4000);
  await tick(30);
  const tb = day().querySelector('.pnl-h > button.lb');
  tb.click();
  check('Table swaps the chart for its table: one row per bin (145)', tb.getAttribute('aria-pressed') === 'true' && day().querySelector('.v-brk').hidden
    && !day().querySelector('table.v-table').hidden && day().querySelectorAll('table.v-table tbody tr').length === 145);
  tb.click();

  // ── Power's status line (CANON sign-off polish; B13) ──
  const needs5 = host5.querySelector('.sitrep-needs');
  const st = needs5.querySelector('.sitrep-status');
  check('Power is a status line under the Needs-you lists, after the last list, uncounted', !!st && st.previousElementSibling && st.previousElementSibling.getAttribute('role') === 'list'
    && !st.hasAttribute('role') && fold(needs5.querySelector('h2').textContent) === 'Needs you · 4' && w5.StructsNeeds.count() === 4);
  check('…in its own words: `Power · Vesk · 1-195` · `92% used · 42 α under reserve`, no plan', fold(st.querySelector('.t').textContent) === 'Power · Vesk · 1-195'
    && fold(st.querySelector('.s2').textContent) === '92% used · 42 α under reserve' && !st.querySelector('[data-plan], .btn'));
  const pdoor = st.querySelector('a.door');
  check('…its door `Power ›`, named "Power, in Industry, Vesk"', fold(pdoor.textContent) === 'Power ›' && pdoor.getAttribute('aria-label') === 'Power, in Industry, Vesk');

  // ── ⌘K's own Since you left, in Now's order (S4) ──
  const P5 = await openPalette(w5);
  const g5 = paletteGroups(P5.pd).find((g) => g.group === 'Since you left');
  check('⌘K\'s Since you left leads as Now does: 03:10 (the raid on us), then 06:40 (the loss), not newest first',
    !!g5 && g5.rows.slice(0, 2).map((r) => r.querySelector('.fl') && r.querySelector('.fl').getAttribute('data-line')).join(',') === 'raid-2-4410-0310,raid-loss-0640',
    g5 && g5.rows.map((r) => fold(r.textContent).slice(0, 30)).join(' | '));
  check('…each keeps its own door there (Map ›)', !!g5 && /Map ›$/.test(fold(g5.rows[1].textContent)));
  w5.Command.closePalette && w5.Command.closePalette();
  pdoor.click();
  await tick(60);
  check('…Power › opens Power in Industry', /^#\/power/.test(w5.location.hash), w5.location.hash);
  dom5.window.close();
}

console.log('\n— r24 5N · N1:4 Scope Ashfall: readouts and the one event; requests lead');
{
  const dom6 = await load('?fixture=sitrep&canon=1#/sitrep');
  const w6 = dom6.window, d6 = w6.document;
  await until(() => w6.Command && d6.querySelector('#cmd-sitrep .now-day .v-hit') && w6.StructsScope.guilds().length, 20000);
  const host6 = d6.getElementById('cmd-sitrep');
  w6.StructsScope.set('guild:0-18');
  await until(() => host6.querySelector('.now-day[data-collapsed][data-scope="guild:0-18"] .now-rds') && /Nothing/.test(host6.querySelector('.sitrep-since').textContent), 6000);
  await tick(60);
  const card6 = host6.querySelector('.sitrep-needs');
  check('Needs you · 4 · `now · 1 in Ashfall · 3 outside Ashfall` (the count never changes with the lens)', fold(card6.querySelector('.pnl-h').textContent) === 'Needs you · 4now · 1 in Ashfall · 3 outside Ashfall',
    fold(card6.querySelector('.pnl-h').textContent));
  const rows6 = [...card6.querySelectorAll('[data-need]')];
  check('Wren leads and is selected: `Approve Wren · Ashfall Yard ▸` filled, no keycap (a choice is left)', rows6[0].getAttribute('data-need') === 'join:0-18' && rows6[0].classList.contains('sel')
    && rows6[0].querySelector('.btn.pri') && !rows6[0].querySelector('.kbd') && rows6[0].querySelector('[data-plan] .opn').textContent === '▸');
  check('…Guard keeps its plan and loses its keycap (only the selected row is keyed)', /Guard/i.test(rows6[1].querySelector('[data-plan]').textContent) && !rows6[1].querySelector('.kbd, .btn.pri'));
  check('…focus goes to the selected row\'s plan', d6.activeElement === rows6[0].querySelector('[data-plan]'));
  check('Since you left splits by scope (mcp_feed_lines {scope: guild:0-18}): Wren waits in Needs you, so nothing else',
    (w6.__HARNESS_CALLS__ || []).some((c) => c.cmd === 'mcp_feed_lines' && c.args && c.args.scope === 'guild:0-18' && c.args.since_ms != null)
    && fold(host6.querySelector('.sitrep-since .sitrep-none').textContent) === 'Nothing else in Ashfall since 22:40' && !host6.querySelector('.sitrep-since .fl'));
  const day6 = host6.querySelector('.now-day');
  check('the Day collapses to its readouts (G1\'s rule for a flat Treasury): no net chart, no By us lanes', !day6.querySelector('[data-chart="day"]') && !!day6.querySelector('[data-chart="requests"]'));
  check('…its head reads `Day · Ashfall` over the same 24 h', fold(day6.querySelector('h2').textContent) === 'Day · Ashfall' && calls6(w6).some((c) => c.cmd === 'viz_day' && c.args.scope === 'guild:0-18'));
  const rd6 = [...day6.querySelectorAll('.now-rd')].map((r) => fold(r.textContent));
  check('…9 members · all day · 40 α vault · all day · 60 tokens · 1.00 α per token · 1 join request · 06:51 · 0 raids by or on Ashfall · none live',
    JSON.stringify(rd6) === JSON.stringify(['9members · all day', '40 αvault · all day · 60 tokens · 1.00 α per token', '1join request · 06:51', '0raids by or on Ashfall · none live']), JSON.stringify(rd6));
  const one = day6.querySelectorAll('.v-hit');
  check('…and the one event: Wren\'s request at 06:51 on the Requests lane, `join request · 1`', one.length === 1 && /^06:51, GUILD Wren · 1-6011 asked to join Ashfall$/.test(one[0].getAttribute('aria-label'))
    && fold(day6.querySelector('.v-lg').textContent) === 'join request · 1', one[0] && one[0].getAttribute('aria-label'));
  one[0].dispatchEvent(new w6.MouseEvent('mouseenter'));
  check('…hover it → the same GUILD line in the readout row', day6.querySelector('.v-tip .fl').getAttribute('data-line') === 'join-1-6011');
  // N1:5 · Enter on Wren's plan: the Approve Ticket opens in place, under Wren's row.
  const Fx = w6.__HARNESS_FIXTURES__, sgs = [];
  const realSg = Fx.mcp_ticket_sign;
  Fx.mcp_ticket_sign = (a) => { sgs.push(JSON.parse(JSON.stringify(a || {}))); return { ok: true, key: 'approve-1', result: { words: 'Approved Wren on Ashfall Yard · 4-31', block: 2591341 }, steps: [{ msg: 'approve', done: true }] }; };
  card6.querySelector('[role="list"]').dispatchEvent(new w6.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  const findAll = (root, sel) => { const out = [...root.querySelectorAll(sel)]; root.querySelectorAll('*').forEach((n) => { if (n.shadowRoot) out.push(...n.shadowRoot.querySelectorAll(sel)); }); return out; };
  const norm = (n) => { const ids = new Map(); return n.outerHTML.replace(/(\b(?:id|for|aria-labelledby|aria-describedby|aria-controls)=")([^"]*)"/g, (m, a, v) => a + v.split(' ').map((x) => { if (!ids.has(x)) ids.set(x, 'ID' + ids.size); return ids.get(x); }).join(' ') + '"'); };
  const tkNow = await until(() => findAll(host6, 'section[data-ticket="approve"]').find((x) => x.querySelector('.btns > .btn[data-plan]') && /Signs as/.test(x.textContent)), 8000);
  const slot6 = host6.querySelector('[data-ticket-slot]');
  check('Enter opens the Approve Ticket in place, right under Wren\'s row, as an item of the list (N1:5)', !!tkNow && slot6.previousElementSibling && slot6.previousElementSibling.getAttribute('data-need') === 'join:0-18'
    && slot6.getAttribute('role') === 'listitem' && slot6.contains(tkNow) || (slot6.shadowRoot && slot6.shadowRoot.contains(tkNow)));
  const eff6 = tkNow ? [...tkNow.querySelectorAll('dl.eff > div')].map((x) => fold(x.querySelector('dt').textContent) + ': ' + fold(x.querySelector('dd').textContent)) : [];
  check('…Signs as `Ashfall Ops · 1-5124 · your founder account · Admit` (signer_for, 1B/1E)', eff6.includes('Signs as: Ashfall Ops · 1-5124 · your founder account · Admit'), eff6.join(' / '));
  // G1's Approve: the same opener guild.js registers, asked as G1's inbox asks it.
  const nowHtml = tkNow ? norm(tkNow) : null;
  tkNow && tkNow.querySelector('.btns > .btn[data-plan]').dispatchEvent(new w6.MouseEvent('click', { bubbles: true }));
  const sg6 = await until(() => sgs[0], 6000);
  check('…its plan signs as the founder it named, for guild 0-18, on Ashfall Yard', sg6 && sg6.act === 'approve' && sg6.args.guild === '0-18' && sg6.args.expect_signer === '1-5124' && sg6.args.substation === '4-31', JSON.stringify(sg6));
  Fx.mcp_ticket_sign = realSg;
  await tick(60);
  const hostG = d6.createElement('div');
  hostG.setAttribute('data-ticket-slot', '');
  d6.body.appendChild(hostG);
  w6.Ticket.openers.approve({ act: 'approve', args: { guild: '0-18', guild_id: '0-18', player_ids: ['1-6011'], substation_id: '4-31' } }, 'click', { host: hostG, slot: hostG });
  const tkG = await until(() => findAll(hostG, 'section[data-ticket="approve"]').find((x) => x.querySelector('.btns > .btn[data-plan]') && /Signs as/.test(x.textContent)), 8000);
  check('…and Now\'s Approve Ticket is G1\'s byte for byte in the DOM (ids aside)', !!nowHtml && !!tkG && nowHtml === norm(tkG),
    nowHtml && tkG ? nowHtml.length + ' vs ' + norm(tkG).length : 'missing');
  // Galaxy: the stranger's live raid counts there.
  w6.StructsScope.set('galaxy');
  await until(() => host6.querySelector('.now-day[data-scope="galaxy"] a.door[data-live]'), 6000);
  check('Scope Galaxy: `1 live ›` (the stranger\'s raid), the Day not collapsed', fold(host6.querySelector('.now-day a.door[data-live]').textContent) === '1 live ›'
    && !host6.querySelector('.now-day').hasAttribute('data-collapsed'));
  dom6.window.close();
}
function calls6(w) { return w.__HARNESS_CALLS__ || []; }

console.log('\n— r24 5N · a hostile guild name stays text on Now');
{
  const dom7 = await load('?fixture=sitrep&canon=1&hostile=1#/sitrep');
  const w7 = dom7.window, d7 = w7.document;
  await until(() => w7.Command && d7.querySelector('#cmd-sitrep .now-day .v-hit') && w7.StructsScope.guilds().length, 20000);
  const EVIL = '<img src=x onerror="window.__pwnScope=1">';
  w7.StructsScope.set('guild:0-18');
  const host7 = d7.getElementById('cmd-sitrep');
  await until(() => host7.querySelector('.now-day[data-collapsed] .now-rds') && host7.querySelector('.sitrep-none'), 6000);
  await tick(60);
  check('the Day\'s head, its readouts and Since you left say the name as text: no element, nothing ran',
    fold(host7.querySelector('.now-day h2').textContent) === 'Day · ' + EVIL && fold(host7.querySelector('.sitrep-none').textContent) === 'Nothing else in ' + EVIL + ' since 22:40'
    && [...host7.querySelectorAll('.now-rd')].some((r) => fold(r.textContent) === '0raids by or on ' + EVIL + ' · none live')
    && !host7.querySelector('img[src="x"]') && w7.__pwnScope === undefined, fold(host7.querySelector('.now-day').textContent).slice(0, 200));
  const req = host7.querySelector('.now-day .v-hit');
  req.dispatchEvent(new w7.MouseEvent('mouseenter'));
  check('…and in the request\'s name and its readout line', req.getAttribute('aria-label').indexOf(EVIL) >= 0 && host7.querySelector('.now-day .v-tip .fl').textContent.indexOf(EVIL) >= 0
    && !host7.querySelector('img[src="x"]') && w7.__pwnScope === undefined);
  dom7.window.close();
}

// ══════════════════════════════════════════════════════════════════════════
console.log('\n— the sources do not answer');
{
  const dom3 = await load('#/sitrep');
  const w3 = dom3.window, d3 = w3.document;
  await until(() => w3.Command && d3.querySelector('#cmd-down:not(.hidden)'), 20000);
  const down = d3.querySelector('#cmd-down:not(.hidden)');
  check('Sitrep says it was not read, with Retry, never the old Terminal cards (mcp_needs_you / mcp_feed_lines not answered)',
    !d3.getElementById('cmd-deck') && !d3.querySelector('#cmd-sitrep:not(.hidden)')
    && down && down.textContent.replace(/\s+/g, ' ').trim() === 'Now not read Retry', down && down.textContent);
  check('…no badge anywhere, and the ⌘K name says nothing needs you', !d3.querySelector('#cmd-rail .badge') && !d3.querySelector('#cmd-k .badge'));
  dom3.window.close();
}

console.log(failures ? `\n${failures} failed` : '\nall ok');
process.exit(failures ? 1 : 0);
