// Sitrep, the feed line and Needs you (DESIGN §1 rule 6, §2e, §3a; boards B2
// 1–6, K0 parts 7 and 23): one count on every surface, one line on every
// surface, the raid fold and its pin, the actor filter, other players' words
// kept as text.
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/sitrep.test.mjs
//
// The world is `?fixture=sitrep` (scripts/make_harness.sh): §8c's night as
// FeedLines, §3a's four Needs-you rows, the clock pinned at 07:13 and you left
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
check('…tabs Now · Stream, Now open', [...d.querySelectorAll('#cmd-tabs [role="tab"]')].map((t) => t.textContent + ':' + t.getAttribute('aria-selected')).join(',') === 'Now:true,Stream:false');

const needsCard = () => sitrep.querySelector('.sitrep-needs');
const h2 = () => fold(needsCard().querySelector('h2').textContent);
check('the Needs you card: H2 "Needs you · 4" (a card H2 joins its count with " · ")', h2() === 'Needs you · 4', h2());
const rows = () => [...needsCard().querySelectorAll('[role="list"][aria-label="Needs you"] > .row')];
check('…one row per act, a list of 4', rows().length === 4 && rows().every((r) => r.getAttribute('role') === 'listitem'));
check('…titles, reasons and plans read §3a, struct ids named by type (§2e)',
  rows().map((r) => fold(r.querySelector('.t').textContent)).join(' | ') === 'Command Ship | Power · Vesk · 1-195 | Saltglass · 1-3402 | North Ring · 4-7'
  && fold(rows()[0].querySelector('.s2').textContent) === 'unguarded · HP 4 of 6 · Kestrin can hit 2-4410 · Starfighter ready'
  && fold(rows()[0].querySelector('[data-plan]').textContent) === 'Guard Command Ship with Starfighter charge Vesk 5 → 0↵',
  rows().map((r) => fold(r.textContent)).join(' | '));
check('…no struct id is drawn as words in a row (only in the title attribute)', rows().every((r) => !/5-90(21|40)/.test(r.textContent))
  && rows()[0].querySelector('.sref[title="5-9021"]') && rows()[0].querySelector('.sref[title="5-9040"]'));
const filled = () => needsCard().querySelectorAll('.btn.pri');
check('only the selected row\'s plan is filled, keyed ↵ (Guard: an Undo returns it)', filled().length === 1 && rows()[0].classList.contains('sel')
  && rows()[0].querySelector('.btn.pri .kbd').textContent === '↵');
check('…the others are plain: Infuse with no keycap, Approve ending ▸ (opens its Ticket)',
  !rows()[1].querySelector('.kbd') && rows()[2].querySelector('[data-plan]').lastElementChild.lastElementChild.className === 'opn'
  && rows()[2].querySelector('[data-plan] .opn').textContent === '▸');
check('…and Infuse keeps α and kW in their own case inside the caps button', [...rows()[1].querySelectorAll('[data-plan] .cur')].map((c) => c.textContent).join(',') === 'α,kW');
check('Command opens on Sitrep with the top row\'s object in the Dossier pane (B2:1)', C.dossier && C.dossier.kind === 'struct' && C.dossier.id === '5-9021');

// ── One count: Sitrep's H2, the rail, the ⌘K field ──────────────────────
const railBadges = () => Object.fromEntries([...d.querySelectorAll('#cmd-rail a[data-section]')].filter((a) => a.querySelector('.badge'))
  .map((a) => [a.getAttribute('data-section'), Number(a.querySelector('.badge').textContent)]));
const railSum = () => Object.values(railBadges()).reduce((a, b) => a + b, 0);
const kBadge = () => { const b = d.querySelector('#cmd-k .badge'); return b ? Number(b.textContent) : 0; };
check('the rail\'s violet badges sit on the acts\' sections (War 1 · Power 1 · Guild 2)', JSON.stringify(railBadges()) === JSON.stringify({ war: 1, power: 1, guild: 2 }), JSON.stringify(railBadges()));
check('…violet: a plain .badge, never amber or gold (red never counts)', [...d.querySelectorAll('#cmd-rail .badge')].every((b) => b.className === 'badge'));
check('…named for what waits ("War, 1 waiting")', d.querySelector('#cmd-rail a[data-section="war"]').getAttribute('aria-label') === 'War, 1 waiting'
  && d.querySelector('#cmd-rail a[data-section="guild"]').getAttribute('aria-label') === 'Guild, 2 waiting');
check('the ⌘K field carries the count, hidden from AX, and its name says it', kBadge() === 4 && d.querySelector('#cmd-k .badge').getAttribute('aria-hidden') === 'true'
  && d.getElementById('cmd-k').getAttribute('aria-label') === 'Search or command. Command palette, 4 need you');
check('H2 = rail sum = ⌘K badge = StructsNeeds.count()', h2() === 'Needs you · ' + railSum() && railSum() === kBadge() && kBadge() === N.count() && N.count() === 4);

// ── Since you left (§8c: 6 lines; Sitrep draws 4, then 2 more) ──────────
const since = () => sitrep.querySelector('.sitrep-since');
const sinceLines = () => [...since().querySelectorAll('.feed[role="list"] > .fl')];
check('Since you left · 22:40 to 07:13 (a range ends at the frame\'s clock)', fold(since().querySelector('h2').textContent) === 'Since you left · 22:40 to 07:13', fold(since().querySelector('h2').textContent));
const RAID = '03:10–03:14 THEM Kestrin raided 2-4410 · your Command Ship · HP 6 → 4 · 0 ore taken Show 4 lines Map ›';
check('the raid on 2-4410 is ONE line, stamped with its span, pinned on top (gold edge)',
  sinceLines().length === 4 && sinceLines()[0].classList.contains('pin') && lineText(sinceLines()[0]) === RAID, lineText(sinceLines()[0] && sinceLines()[0]));
check('…then newest first: 06:58 GUILD Saltglass, 06:40 REGISTRY North Ring, 06:40 ORDER Replicate (§8c)',
  sinceLines().slice(1).map((l) => lineText(l)).join(' | ')
  === '06:58 GUILD Saltglass · 1-3402 asked to join | 06:40 REGISTRY North Ring · 4-7 share 1.5 kW · Fenwick, Orrin + 4 replicants offline | 06:40 ORDER Replicate · blocked by power · North Ring',
  sinceLines().slice(1).map((l) => lineText(l)).join(' | '));
check('…then the one cut rule: "2 more since 22:40 ›"', fold(since().querySelector('a.door[data-more]').textContent) === '2 more since 22:40 ›');
check('a line\'s parts: time · dot · actor word · words · its door; the inverse last', (() => {
  const l = sinceLines()[0];
  return l.children[0].className === 'tm' && /^ic /.test(l.children[1].className) && l.children[2].firstChild.className === 'them'
    && l.querySelector('.ctl').lastElementChild.matches('a.door') && l.querySelector('.ctl .opn').textContent === '›';
})());
check('…actor colours (§2b): THEM red, a REGISTRY line in trouble amber, ORDER and GUILD text colour',
  sinceLines()[0].querySelector('.fl-w > .them').textContent === 'THEM' && sinceLines()[2].querySelector('.warn').textContent === 'REGISTRY'
  && sinceLines()[3].querySelector('.act').textContent === 'ORDER' && sinceLines()[1].querySelector('.act').textContent === 'GUILD'
  && sinceLines()[2].querySelector('.ic').classList.contains('w'));
check('…names are links to their Dossier (a.ref); a struct is its icon and type, "your" from ACTING AS',
  [...sinceLines()[0].querySelectorAll('a.ref')].map((a) => a.textContent + ':' + a.getAttribute('data-kind')).join(',') === 'Kestrin:player'
  && fold(sinceLines()[0].querySelector('.sown').textContent) === 'your Command Ship' && !/5-9021/.test(sinceLines()[0].textContent));
check('…an Order is named as a ref, no ‹Order› › door', sinceLines()[3].querySelector('a.ref[data-kind="order"]').textContent === 'Replicate' && !sinceLines()[3].querySelector('a.door'));
check('…and a line\'s own ids stay ids (1-3402 is not inside 1-34020)', sinceLines()[1].querySelector('.id').textContent === '1-3402');

// ══════════════════════════════════════════════════════════════════════════
console.log('\n— ⌘K empty in Command: the same count, the same rows, the same lines');
const P = await openPalette(w);
let groups = paletteGroups(P.pd);
check('the empty palette leads with "Needs you · 4", then Since you left (B1:2)', groups[0] && groups[0].group === 'Needs you · 4' && groups[1] && groups[1].group === 'Since you left',
  groups.map((g) => g.group).join(','));
check('…3 of the 4 rows, then "All 4 in Sitrep ›" (a row is hidden)', groups[0].rows.length === 4 && groups[0].rows.slice(0, 3).every((r) => r.querySelector('.row'))
  && fold(groups[0].rows[3].textContent) === 'All 4 in Sitrep ›');
const sitrepRowText = rows().slice(0, 3).map((r) => fold(r.textContent));
const paletteRowText = groups[0].rows.slice(0, 3).map((r) => fold(r.querySelector('.row').textContent));
check('Needs-you rows read word for word as in Sitrep (title · reason · plan, the selected one filled)', JSON.stringify(sitrepRowText) === JSON.stringify(paletteRowText),
  JSON.stringify(paletteRowText));
check('…only the first is filled here too', groups[0].rows.filter((r) => r.querySelector('.btn.pri')).length === 1 && groups[0].rows[0].querySelector('.btn.pri'));
check('Since you left: 2 lines, then "4 more since 22:40 ›" (§8c: ⌘K 2 + 4 more)', groups[1].rows.length === 3 && fold(groups[1].rows[2].textContent) === '4 more since 22:40 ›');
check('…the raid line reads word for word as in Sitrep', lineText(groups[1].rows[0].querySelector('.fl')) === RAID && groups[1].rows[0].querySelector('.fl.pin'),
  fold(groups[1].rows[0].textContent));
check('…and so does 06:58', lineText(groups[1].rows[1].querySelector('.fl')) === lineText(sinceLines()[1]));
check('the palette read Command\'s own copy: no extra read of either source', (w.__HARNESS_CALLS__ || []).filter((c) => c.cmd === 'mcp_needs_you').length === 1
  && (w.__HARNESS_CALLS__ || []).filter((c) => c.cmd === 'mcp_feed_lines' && !(c.args && c.args.subject)).length === 1,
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
check('…the rail drops War\'s badge (Power 1 · Guild 2)', JSON.stringify(railBadges()) === JSON.stringify({ power: 1, guild: 2 }) && !d.querySelector('#cmd-rail a[data-section="war"]').hasAttribute('aria-label'));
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
  check('Enter presses the selected row\'s plan through Ticket.press, keyed "enter"', presses.length === 1 && presses[0].plan.act === 'infuse' && presses[0].how === 'enter'
    && presses[0].plan.subject && presses[0].plan.subject.id === '1-195', JSON.stringify(presses.map((p) => [p.plan.act, p.how])));
  check('…its Ticket and result draw in the card\'s own slot', presses[0] && presses[0].opts.host && presses[0].opts.host.hasAttribute('data-ticket-slot') && presses[0].opts.form === 'res');
  list.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true }));
  check('…⌘↵ arrives as "cmd-enter" (Infuse: no Undo returns it)', presses[1] && presses[1].how === 'cmd-enter');
  list.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  check('↓ moves the fill: Saltglass selected, its ▸ plan filled with no keycap', rows()[1].classList.contains('sel') && filled().length === 1
    && rows()[1].querySelector('.btn.pri') && !rows()[1].querySelector('.kbd'));
  list.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true }));
  check('⇧↵ opens the selected row\'s Dossier', C.dossier && C.dossier.id === '1-3402');
  rows()[2].querySelector('[data-plan]').click();
  check('a click on any row\'s plan presses it ("click")', presses[2] && presses[2].plan.act === 'feed' && presses[2].how === 'click');
  // needs_you.rs speaks mcp_struct_act's `defend`; the Ticket's act is `guard`.
  N.press({ key: 'unguarded:5-9021', subject: { kind: 'struct', id: '5-9021' }, plan: { label: 'Guard 5-9021 with 5-9040 · charge Vesk 5 → 0', act: 'defend',
    args: { player: '1-195', defender_id: '5-9040', protected_id: '5-9021' }, key: 'enter' } }, { how: 'enter' });
  check('…a `defend` plan reaches the Ticket as Guard, its args intact', presses[3] && presses[3].plan.act === 'guard' && presses[3].plan.args.protected_id === '5-9021'
    && presses[3].plan.args.defender_id === '5-9040', JSON.stringify(presses[3] && presses[3].plan));
  w.Ticket = realTicket;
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
  check('redrawn, it sorts by its last line (03:14): 06:58 leads, nothing is pinned', lineText(sinceLines()[0]).indexOf('06:58') === 0
    && !sinceLines().some((l) => l.classList.contains('pin')), sinceLines().map((l) => l.querySelector('.tm').textContent).join(','));

  // A new THEM act on you pins above newer routine lines until opened.
  const hit = { id: 'hit-0500', t_ms: WORLD.at(5, 0), actor: 'THEM', subject: { kind: 'player', id: '1-2207', label: 'Kestrin' },
    refs: [{ kind: 'struct', id: '5-9034', type: 'Ore Refinery', owner: '1-195' }], words: 'Kestrin hit 5-9034 · HP 6 → 5', pinned: true, severity: 'important', door: { label: 'Map', kind: 'map', id: '2-4410' } };
  w.__HARNESS_EMIT__('feed-line', hit);
  await until(() => sinceLines()[0] && sinceLines()[0].getAttribute('data-line') === 'hit-0500', 3000);
  check('a THEM line arriving (AppEvent FeedLine) pins above newer lines, gold edge', sinceLines()[0].getAttribute('data-line') === 'hit-0500' && sinceLines()[0].classList.contains('pin')
    && lineText(sinceLines()[0]) === '05:00 THEM Kestrin hit your Refinery · HP 6 → 5 Map ›', lineText(sinceLines()[0]));
  check('…while 06:58 (newer, routine) follows it', lineText(sinceLines()[1]).indexOf('06:58') === 0);
}

// ══════════════════════════════════════════════════════════════════════════
console.log('\n— Stream: the whole feed, by actor (K0 part 21)');
{
  C.go('sitrep', 'stream');
  await until(() => sitrep.querySelector('.sitrep-stream'), 3000);
  const seg = () => sitrep.querySelector('.sitrep-stream [role="radiogroup"]');
  const lines = () => [...sitrep.querySelectorAll('.sitrep-stream .pnl-b > .feed[role="list"] > .fl')];
  const top = F.lines();
  const count = (a) => top.filter((l) => l.actor === a).length;
  const words = [...seg().querySelectorAll('[role="radio"]')].map((b) => b.textContent);
  check('the actor filter: All first, then You · Agent · Order · Guild · Them · Registry, each counted', words.join(',') === ['All ' + top.length, 'You ' + count('YOU'), 'Agent ' + count('AGENT'),
    'Order ' + count('ORDER'), 'Guild ' + count('GUILD'), 'Them ' + count('THEM'), 'Registry ' + count('REGISTRY')].join(','), words.join(','));
  check('…a radiogroup labelled By, one checked', d.getElementById(seg().getAttribute('aria-labelledby')).textContent === 'By'
    && seg().querySelectorAll('[aria-checked="true"]').length === 1 && seg().querySelector('[aria-checked="true"]').getAttribute('data-by') === 'ALL');
  check('All: every line, pinned first then newest first', lines().length === top.length && lines()[0].getAttribute('data-line') === 'hit-0500', lines().length + ' of ' + top.length + ', first ' + (lines()[0] && lines()[0].getAttribute('data-line')));
  seg().querySelector('[data-by="ORDER"]').click();
  await tick(30);
  check('Order: only ORDER lines, as many as its count', lines().length === count('ORDER') && lines().every((l) => l.getAttribute('data-actor') === 'ORDER'));
  check('…its segment checked, and remembered for this viewer', seg().querySelector('[data-by="ORDER"]').getAttribute('aria-checked') === 'true' && w.localStorage.getItem('structs.sitrep.by') === 'ORDER');
  seg().querySelector('[data-by="ORDER"]').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  await tick(30);
  check('→ moves to Guild: GUILD lines only, each with its door (Room ›) or none', seg().querySelector('[aria-checked="true"]').getAttribute('data-by') === 'GUILD'
    && lines().length === count('GUILD') && lines().every((l) => l.getAttribute('data-actor') === 'GUILD'));
  seg().querySelector('[data-by="AGENT"]').click();
  await tick(30);
  check('Agent: each AGENT act ends on its inverse, the line\'s last control', lines().length === count('AGENT') && lines().every((l) => l.querySelector('.ctl') && l.querySelector('.ctl').lastElementChild.matches('button.lb')));
  const ping = lines().find((l) => l.getAttribute('data-line') === 'agent-ping');
  check('…a post\'s door waits under its ⋯, the inverse last (06:30 PING · Undo (Remove for everyone))', !!ping && ping.querySelector('.ctl').firstElementChild.querySelector('button.door.more')
    && ping.querySelector('.ctl').lastElementChild.textContent === 'Undo (Remove for everyone)' && !ping.querySelector('.ctl > a.door'));
  check('…a local write keeps `local` as a log tag', /· local$/.test(fold(lines().find((l) => l.getAttribute('data-line') === 'agent-patrol').querySelector('.fl-w').textContent)));
  seg().querySelector('[data-by="ALL"]').click();
  await tick(30);
  check('All again: the whole feed', lines().length === top.length);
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
  await until(() => sitrep.querySelector('[data-line="evil-1"]') && sitrep.querySelector('[data-need="evil-join"]'), 4000);
  const line = sitrep.querySelector('[data-line="evil-1"]');
  const row = sitrep.querySelector('[data-need="evil-join"]');
  check('a hostile name and message in a feed line are text: no element, nothing ran', !!line && !line.querySelector('img[src="x"], script, b') && line.textContent.indexOf('<img src=x') >= 0
    && line.textContent.indexOf('<script>') >= 0 && w.__PWN__ === undefined);
  check('…the name is still its link, by its text', line.querySelector('a.ref') && line.querySelector('a.ref').textContent === EVIL && line.querySelector('a.ref').getAttribute('data-id') === '1-666');
  check('a hostile Needs-you row is text in title, reason and plan', !!row && !row.querySelector('img[src="x"], b') && row.textContent.indexOf('<b>asks</b>') >= 0 && w.__PWN__ === undefined);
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
  check('every cleared line keeps its words, drops its amber and ends with its resolution', lineText(lines2[1]) === '06:58 GUILD Saltglass · 1-3402 asked to join · approved 07:14'
    && /· fed 07:14$/.test(lineText(lines2[2])) && /· running 07:14$/.test(lineText(lines2[3])) && !lines2.slice(1).some((l) => l.querySelector('.ic.w, .warn')),
    lines2.map((l) => lineText(l)).join(' | '));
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
console.log('\n— before the app has the sources');
{
  const dom3 = await load('#/sitrep');
  const w3 = dom3.window, d3 = w3.document;
  await until(() => w3.Command && d3.getElementById('cmd-deck'), 20000);
  check('Sitrep stays the Terminal deck it was (mcp_needs_you / mcp_feed_lines not answered)', !!d3.getElementById('cmd-deck') && !d3.querySelector('#cmd-sitrep:not(.hidden)')
    && /ws=cmd-sitrep-now$/.test(d3.getElementById('cmd-deck').getAttribute('src')));
  check('…no badge anywhere, and the ⌘K name says nothing needs you', !d3.querySelector('#cmd-rail .badge') && !d3.querySelector('#cmd-k .badge'));
  dom3.window.close();
}

console.log(failures ? `\n${failures} failed` : '\nall ok');
process.exit(failures ? 1 : 0);
