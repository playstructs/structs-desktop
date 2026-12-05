// ⌘K as the Command palette (DESIGN §4, CODEMAP §1.2): subject rows, the verb
// table they share with the Dossier bar, ordinal and id subjects, retired
// words, the empty state, and where Enter goes — the Dossier in Command, the
// card it always opened everywhere else.
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/commandk.test.mjs
//
// Two hosts, because the same palette page runs under both:
//   the palette FRAME alone (board.html?view=palette, as over the game)
//   the palette framed by COMMAND (command.html), where a subject is a Dossier
import { JSDOM } from 'jsdom';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync } from 'node:fs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const harness = resolve(repo, 'frontend', '_harness.html');
const harnessCmd = resolve(repo, 'frontend', '_harness_command.html');
if (!existsSync(harness) || !existsSync(harnessCmd)) { console.error('missing frontend/_harness*.html — run: bash scripts/make_harness.sh'); process.exit(2); }

let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ok ' : 'FAIL ') + name + (ok || detail == null ? '' : ' — ' + detail));
  if (!ok) failures++;
}
async function until(fn, ms = 6000) {
  const t0 = Date.now();
  for (;;) { let v = null; try { v = fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t0 > ms) return null; await new Promise((r) => setTimeout(r, 50)); }
}
const tick = (ms) => new Promise((r) => setTimeout(r, ms));

/* Two Starfighters of one owner in one place, at slots 0 and 2: the ordinal is
 * the chain's slot + 1, so they are Starfighter 1 and Starfighter 3, with a gap
 * where a dead one was (DESIGN §2e). The Command Ship is never numbered. */
const PLACE = {
  planet_id: '2-8812', owner: '1-2207', owner_name: 'Kestrin', raider_id: '1-194', raiding_fleet: '9-194',
  structs: [
    { id: '5-40211', type_name: 'Starfighter', category: 'fleet', ambit: 'space', slot: 0, online: true, side: 'defender' },
    { id: '5-40213', type_name: 'Starfighter', category: 'fleet', ambit: 'space', slot: 2, online: true, side: 'defender' },
    { id: '5-40200', type_name: 'Command Ship', category: 'fleet', ambit: 'space', slot: 0, online: true, is_command: true, side: 'defender' },
    { id: '5-40300', type_name: 'Ore Extractor', category: 'planet', ambit: 'land', slot: 1, online: true, side: 'defender' },
    // The raider's own Starfighter, at the same slot number: told apart by owner.
    { id: '5-50001', type_name: 'Starfighter', category: 'fleet', ambit: 'space', slot: 2, online: true, side: 'attacker' },
    { id: '5-50002', type_name: 'Starfighter', category: 'fleet', ambit: 'space', slot: 0, online: true, side: 'attacker' },
  ],
};
function fixturesHook(w) {
  let F = null;
  Object.defineProperty(w, '__HARNESS_FIXTURES__', {
    configurable: true, get: () => F,
    set(v) {
      F = v;
      Object.defineProperty(F, 'mcp_raid_state', { configurable: true, writable: true,
        value: (a) => (a && a.planetId === '2-8812' ? { snapshot: PLACE } : { snapshot: null, reason: 'nothing there' }) });
    },
  });
}
function memStorage(w) {
  const mem = new Map();
  Object.defineProperty(w, 'localStorage', { configurable: true, value: {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); },
    removeItem: (k) => { mem.delete(k); }, clear: () => mem.clear(),
  } });
}

// ══════════════════════════════════════════════════════════════════════════
// The frame alone (⌘K over the game, the Terminal): subjects open CARDS
// ══════════════════════════════════════════════════════════════════════════
{
  console.log('— the palette frame, no Command');
  const dom = await JSDOM.fromFile(harness, {
    url: pathToFileURL(harness).href + '?view=palette', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) { memStorage(w); fixturesHook(w); w.focus = () => {}; },
  });
  const w = dom.window, d = w.document;
  await until(() => d.getElementById('tm-palette') && w.Board && w.Board.Terminal);
  await tick(600);
  const T = w.Board.Terminal, V = w.StructsVerbs, R = w.StructsRef;
  const calls = () => (w.__HARNESS_CALLS__ || []);
  check('the frame loads the one verb table and the struct namer', !!V && typeof V.palette === 'function' && !!R && typeof R.ordinal === 'function');
  check('…and still boots asking the app for nothing (the empty state reads no app)', calls().length === 0, calls().map((c) => c.cmd).join(','));
  check('no Command here, so nothing is a Dossier', T.commandHost() === null);

  // ── Verb-table parity: a subject row's keys ARE the Dossier bar ─────────
  const SAMPLE = { player: '1-2207', replicant: '1-271', guild: '0-12', planet: '2-4410', fleet: '9-4219', struct: '5-9021',
    substation: '4-7', reactor: '3-1', provider: '10-3', agreement: '11-4', raid: '2-4410', order: 'Patrol', behaviour: 'bh-1' };
  const keys = (arr) => arr.map((v) => v.key).join(',');
  const parity = V.KINDS.map((kind) => {
    const subject = { kind, id: SAMPLE[kind] };
    const ctx = T.verbCtx(subject);
    const k = T.keysFor(subject);
    const bar = V.bar(kind, ctx).slots.slice(0, 3);
    return { kind, ok: keys(k.alt.map((a) => a.verb)) === keys(bar) && keys(k.all) === keys(V.forKind(kind, ctx)) && k.alt.length === Math.min(3, bar.length),
      got: keys(k.alt.map((a) => a.verb)), want: keys(bar) };
  });
  check('for all 13 kinds, ⌥1–⌥3 are the Dossier bar\'s first three verbs and Tab is the kind\'s whole table',
    parity.length === 13 && parity.every((p) => p.ok), JSON.stringify(parity.filter((p) => !p.ok)));
  check('…labels too, word for word (Player · other: Raid · Standing · Send)',
    T.keysFor({ kind: 'player', id: '1-2207' }).alt.map((a) => a.verb.label).join(' · ') === 'Raid · Standing · Send',
    T.keysFor({ kind: 'player', id: '1-2207' }).alt.map((a) => a.verb.label).join(' · '));
  check('…and ↵ is the Dossier: in Phase 1 no act is filled, because every act that writes is read-only',
    V.KINDS.every((kind) => T.keysFor({ kind, id: SAMPLE[kind] }).enter === 'Dossier'));
  check('Raid is live (its Ticket exists, P5-W); Map and Room are',
    T.keysFor({ kind: 'planet', id: '2-4410' }).alt.map((a) => a.verb.key + ':' + a.live).join(',') === 'raid:true,map:true,room:true',
    T.keysFor({ kind: 'planet', id: '2-4410' }).alt.map((a) => a.verb.key + ':' + a.live).join(','));

  // ── Id subjects ──────────────────────────────────────────────────────────
  const cmd = d.getElementById('tm-cmd');
  const menu = d.querySelector('.tm-suggest');
  const type = async (v) => { cmd.value = v; cmd.dispatchEvent(new w.Event('input', { bubbles: true })); await tick(30); };
  const key = (init) => cmd.dispatchEvent(new w.KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true }, init)));

  await type('2-4410');
  const row = () => menu.querySelector('.tm-suggest-row.tm-subj');
  check('an id is its subject row, first and active', !!row() && row().classList.contains('is-on') && menu.querySelector('.tm-suggest-group').textContent === 'Planets',
    menu.textContent.slice(0, 120));
  check('…the id search marks the matched id on the row', row().querySelector('mark.tm-match') && row().querySelector('mark.tm-match').textContent === '2-4410');
  /* Asked once, on the first subject typed — never at boot. */
  await until(() => calls().some((c) => c.cmd === 'mcp_roster'));
  await tick(60);
  const keyText = () => [...row().querySelectorAll('.tm-key')].map((k) => k.textContent).join(' ');
  check('…its keys: ↵ Dossier, ⌥1–⌥3 the bar, Tab all verbs', keyText() === '↵Dossier ⌥1Raid ⌥2Map ⌥3Room Taball verbs', keyText());
  check('…no key is dim (Raid\'s Ticket exists, P5-W), and no explainer', row().querySelectorAll('.tm-key.is-na').length === 0 && !/phase|later|soon|disabled/i.test(row().textContent));
  check('…and the row says its keys (AX "Says")', /^Planet 2-4410\. Enter: Dossier\. Option 1 \(Alt 1\): Raid\. Option 2 \(Alt 2\): Map\. Option 3 \(Alt 3\): Room\. Tab: all verbs\.$/.test(row().getAttribute('aria-label')),
    row().getAttribute('aria-label'));
  check('…while the card words still follow, filed under Cards', [...menu.querySelectorAll('.tm-suggest-group')].map((g) => g.textContent).join(',') === 'Planets,Cards');

  // Your own planet is Guard, not Raid (the roster names your planets).
  await type('2-194');
  check('your planet\'s row reads Guard (role from the roster, via StructsVerbs.roleOf)', /⌥1Guard/.test(keyText()), keyText());
  await type('1-194');
  check('…your own player id is Player · you: Rent · Infuse · Sell', /⌥1Rent ⌥2Infuse ⌥3Sell/.test(keyText()), keyText());
  await type('1-271');
  check('…and one of your replicants is a Replicant', menu.querySelector('.tm-suggest-group').textContent === 'Players' && T.subjectRows('1-271')[0].subject.kind === 'replicant' && /⌥1Set behaviour/.test(keyText()), keyText());

  // ⌥2 Map runs (a look); ⌥1 Raid opens the Raid Ticket (P5-W, war.js), checked after.
  await type('2-4410');
  let before = calls().length;
  key({ key: '™', code: 'Digit2', altKey: true });
  await until(() => calls().some((c) => c.cmd === 'mcp_raid_view_open' && c.args.planetId === '2-4410'));
  check('⌥2 Map opens the map at the subject', calls().some((c) => c.cmd === 'mcp_raid_view_open' && c.args.planetId === '2-4410'));
  // P5-W: ⌥1 Raid opens the Raid Ticket (war.js's opener; the same Ticket as War and the Dossier).
  w.Board.Terminal.openPalette();
  await type('2-4410');
  before = calls().length;
  key({ key: '¡', code: 'Digit1', altKey: true });
  await until(() => calls().slice(before).some((c) => c.cmd === 'mcp_ticket_preview' && c.args && c.args.act === 'raid'), 8000);
  check('⌥1 Raid opens its Ticket (previews act raid for 2-4410)', calls().slice(before).some((c) => c.cmd === 'mcp_ticket_preview' && c.args.act === 'raid' && c.args.args.planet === '2-4410'),
    JSON.stringify(calls().slice(before).map((c) => c.cmd)));
  if (w.Ticket && w.Ticket.current) w.Ticket.current.close('cancel');

  // Tab: every verb, then Pin. Tab again goes back.
  w.Board.Terminal.openPalette();
  await type('2-4410');
  key({ key: 'Tab' });
  const verbRows = () => [...menu.querySelectorAll('.tm-suggest-row')].map((r) => r.querySelector('.tm-help-words').textContent);
  const all = V.forKind('planet', T.verbCtx({ kind: 'planet', id: '2-4410' })).map((v) => v.label + (v.mark ? ' ' + v.mark : ''));
  check('Tab lists every verb of the kind, in table order, then Pin', verbRows().join(',') === all.concat(['Pin']).join(','), verbRows().join(','));
  // P6-C: Map, Room and Ping ▸ (its Ticket) run; P5-W: Raid too; the rest dim.
  check('…writing verbs dim, looks live', menu.querySelectorAll('.tm-suggest-row.is-na').length === all.length - 4, String(menu.querySelectorAll('.tm-suggest-row.is-na').length));
  key({ key: 'Tab' });
  check('…and Tab again is the subject row', !!row());
  key({ key: 'Tab' });
  for (let i = 0; i < all.length; i++) key({ key: 'ArrowDown' });
  key({ key: 'Enter' });
  await tick(30);
  check('Pin keeps the subject (local, like the Dossier\'s ⋯ Pin)', T.pinned().map((s) => s.id).join(',') === '2-4410', JSON.stringify(T.pinned()));

  // Enter outside Command: the card it always opened.
  await type('2-4410');
  before = calls().length;
  key({ key: 'Enter' });
  await until(() => calls().slice(before).some((c) => c.cmd === 'open_terminal_card_new'));
  check('Enter on an id, with no Command, opens the card as today (palette over the game: a card window)',
    calls().slice(before).some((c) => c.cmd === 'open_terminal_card_new' && c.args.kind === 'planet' && c.args.params.id === '2-4410'),
    JSON.stringify(calls().slice(before)));
  w.Board.Terminal.openPalette();
  await type('9-4219');
  before = calls().length;
  key({ key: 'Enter', shiftKey: true });
  await until(() => calls().slice(before).some((c) => c.cmd === 'open_terminal_card_new'));
  check('…⇧↵ too (the Dossier\'s stand-in outside Command)', calls().slice(before).some((c) => c.cmd === 'open_terminal_card_new' && c.args.kind === 'map' && c.args.params.id === '9-4219'));
  check('the grammar is unchanged outside Command: a bare id still parses to its card', T.parse('2-4410').kind === 'card' && T.parse('2-4410').type === 'planet');

  // ── Name subjects: the search hits are subject rows, grouped by kind ─────
  w.Board.Terminal.openPalette();
  await type('jpe');
  await until(() => menu.querySelector('.tm-subj'), 3000);
  const groups = () => [...menu.querySelectorAll('.tm-suggest-group')].map((g) => g.textContent);
  check('a name lists its player, their planet and their fleet as subjects, grouped by kind', groups().join(',') === 'Players,Planets,Fleets', groups().join(','));
  check('…the player row named, with its id', /^JPEG · 1-61/.test(menu.querySelector('.tm-subj .tm-help-words').textContent), menu.querySelector('.tm-subj .tm-help-words').textContent);
  check('…a name match marks no id (only an id search does)', !menu.querySelector('mark.tm-match'));
  await type('1-');
  check('half an id is no subject', !menu.querySelector('.tm-subj'));

  // ── Ordinal subjects: slot + 1 through StructsRef.ordinal ───────────────
  await type('Starfighter 3 on 2-8812');
  await until(() => menu.querySelector('.tm-subj'), 3000);
  check('an ordinal subject reads the structs at that place, once', calls().filter((c) => c.cmd === 'mcp_raid_state' && c.args.planetId === '2-8812').length === 1);
  const ord = T.subjectRows('Starfighter 3 on 2-8812', { places: { '2-8812': PLACE } });
  check('Starfighter 3 on 2-8812 is slot 2 (slot + 1), for each owner there — told apart by owner',
    ord.map((r) => r.subject.id).join(',') === '5-40213,5-50001', ord.map((r) => r.subject.id + ' ' + r.words).join(' | '));
  check('…named by StructsRef, "your" for yours, its place after it, and the id only in the title', ord[0].words === 'Starfighter 3 on 2-8812' && ord[1].words === 'your Starfighter 3 · 9-194'
    && menu.querySelector('.tm-subj .sref').getAttribute('title') === '5-40213' && !/5-40213/.test(menu.querySelector('.tm-subj').textContent), ord.map((r) => r.words).join(' | '));
  check('…the gap stays a gap: there is no Starfighter 2', T.subjectRows('Starfighter 2 on 2-8812', { places: { '2-8812': PLACE } }).length === 0);
  check('…its ordinal agrees with StructsRef.ordinal', R.ordinal(Object.assign({}, PLACE.structs[1], { owner: '1-2207', locationId: '2-8812' }), T.placeStructs({ snapshot: PLACE }, '2-8812')) === 3);
  check('…a struct alone of its type there answers to its slot', T.subjectRows('Extractor 2 on 2-8812', { places: { '2-8812': PLACE } }).map((r) => r.subject.id).join() === '5-40300');
  check('…a Command Ship is never numbered', T.subjectRows('Command Ship on 2-8812', { places: { '2-8812': PLACE } }).map((r) => r.subject.id + ':' + r.words).join() === '5-40200:Command Ship on 2-8812'
    || T.subjectRows('Command Ship on 2-8812', { places: { '2-8812': PLACE } }).map((r) => r.subject.id + ':' + r.words).join() === '5-40200:Command Ship',
    T.subjectRows('Command Ship on 2-8812', { places: { '2-8812': PLACE } }).map((r) => r.subject.id + ':' + r.words).join());
  check('…and its verbs are the struct bar for its owner: Kestrin\'s is Attack · Map', keyText() === '↵Dossier ⌥1Attack ⌥2Map Taball verbs', keyText());
  check('…your own is Guard · Attack · Deactivate', T.keysFor(ord[1].subject).alt.map((a) => a.verb.label).join(' · ') === 'Guard · Attack · Deactivate',
    T.keysFor(ord[1].subject).alt.map((a) => a.verb.label).join(' · '));
  before = calls().length;
  key({ key: 'Enter' });
  await until(() => calls().slice(before).some((c) => c.cmd === 'open_terminal_card_new'));
  check('Enter on it, outside Command, opens that struct\'s card (by id)', calls().slice(before).some((c) => c.cmd === 'open_terminal_card_new' && c.args.params.id === '5-40213'),
    JSON.stringify(calls().slice(before)));

  // ── Retired words answer with their new name ─────────────────────────────
  w.Board.Terminal.openPalette();
  await type('energy');
  const first = () => menu.querySelector('.tm-suggest-row');
  check('ENERGY answers "→ Power", first', /ENERGY.*→ Power/.test(first().textContent) && menu.querySelector('.tm-suggest-group').textContent === 'Places', first().textContent);
  check('…and outside Command still runs what it ran (the energy card)', T.retiredRows('energy')[0].line === 'ENERGY' && T.parse('ENERGY').type === 'energy');
  check('…every retired word names its successor', ['ENERGY', 'FLEET', 'PAY', 'CREW', 'WATCH'].every((wd) => T.retiredRows(wd).length === 1 && T.retiredRows(wd)[0].alias === T.RETIRED[wd].to)
    && T.RETIRED.FLEET.to === 'Armada / Structs' && T.RETIRED['TEAM OPS'].to === 'Command' && T.RETIRED.AGENT.to === 'Orders / Activity');
  check('…a Command-only place is not offered where it cannot go', T.retiredRows('TEAM OPS').length === 0 && T.retiredRows('agent').length === 0);
  check('…while FLEET with an id is still the fleet', T.parse('FLEET 9-12').type === 'map');
  // r24 S1: two more retired words (Command places only), and the rooms' names.
  check('…LEDGER → History and SITREP → Now (Command places only: not offered here)', T.RETIRED.LEDGER.to === 'History' && T.RETIRED.SITREP.to === 'Now'
    && T.retiredRows('ledger').length === 0 && T.retiredRows('sitrep').length === 0);
  check('…a room\'s name is no command outside Command (INDUSTRY parses to nothing, offers nothing)', T.parse('INDUSTRY') === null && T.roomRows('industry').length === 0 && T.parse('NOW') === null);

  // ── The empty state ──────────────────────────────────────────────────────
  await type('');
  const emptyGroups = groups();
  check('the empty palette: Next (nothing needs you yet), Recent, Pinned, then the card menu',
    emptyGroups.slice(0, 3).join(',') === 'Next,Recent,Pinned', emptyGroups.slice(0, 4).join(','));
  check('…Recent holds what was opened, newest first, the kind once', T.recent().map((s) => s.id).slice(0, 3).join(',') === '5-40213,9-4219,2-4410', T.recent().map((s) => s.id).join(','));
  check('…Pinned holds the pin', [...menu.querySelectorAll('.tm-suggest-group')].find((g) => g.textContent === 'Pinned').nextSibling.textContent.indexOf('2-4410') >= 0);
  T.rowSources.needs = () => [{ line: 'NEXT', words: 'Command Ship', what: 'unguarded', run: true }];
  await type('');
  check('…and when something needs you it leads, counted, in place of Next', groups()[0] === 'Needs you · 1' && groups().indexOf('Next') < 0, groups().join(','));
  T.rowSources.needs = () => [];
  check('suggestFor(\'\') is still exactly the card menu (palette.test pins it)', !T.suggestFor('').some((r) => r.subject || r.group === 'Recent' || r.group === 'Next'));
  dom.window.close();
}

// ══════════════════════════════════════════════════════════════════════════
// Framed by Command: a subject is its Dossier
// ══════════════════════════════════════════════════════════════════════════
{
  console.log('\n— the palette in Command');
  const dom = await JSDOM.fromFile(harnessCmd, {
    url: pathToFileURL(harnessCmd).href + '#/sitrep', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) {
      memStorage(w);
      fixturesHook(w);
      w.focus = () => {};
      // Each framed window posts to a parent that names it as the source
      // (jsdom's postMessage carries none); the same lever command.test uses.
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
  const w = dom.window, d = w.document;
  await until(() => w.Command && d.getElementById('cmd-k'), 15000);
  const C = w.Command;
  const opened = [];
  const real = C.openDossier.bind(C);
  C.openDossier = (kind, id, opts) => { opened.push({ kind, id }); return real(kind, id, opts); };

  d.getElementById('cmd-k').click();
  const host = await until(() => d.querySelector('.cmd-palette'), 4000);
  const pf = host.querySelector('iframe').contentWindow;
  await until(() => pf.Board && pf.Board.Terminal && pf.document.getElementById('tm-cmd') && !pf.document.getElementById('tm-palette').hidden, 15000);
  const T = pf.Board.Terminal, pd = pf.document;
  check('the framed palette knows Command is its host', !!T.commandHost() && T.commandHost().framed === true);
  check('…so a bare id parses to its Dossier', T.parse('2-4410').kind === 'dossier' && T.parse('2-4410').subject === 'planet' && T.parse('bh-7').subject === 'behaviour');
  const cmd = pd.getElementById('tm-cmd');
  const type = async (v) => { cmd.value = v; cmd.dispatchEvent(new pf.Event('input', { bubbles: true })); await tick(30); };
  const key = (init) => cmd.dispatchEvent(new pf.KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true }, init)));

  await type('2-4410');
  check('typing an id shows its subject row in Command too', !!pd.querySelector('.tm-subj.is-on'));
  key({ key: 'Enter' });
  await until(() => C.dossier && C.dossier.id === '2-4410', 3000);
  check('Enter on a subject opens Command.openDossier (by the framed dossier message)',
    opened.length === 1 && opened[0].kind === 'planet' && opened[0].id === '2-4410' && C.dossier.kind === 'planet', JSON.stringify(opened));
  check('…and the palette closes over it', host.classList.contains('hidden'));

  C.openPalette();
  await until(() => !pd.getElementById('tm-palette').hidden, 3000);
  await type('Starfighter 3 on 2-8812');
  await until(() => pd.querySelector('.tm-subj'), 4000);
  key({ key: 'Enter' });
  await until(() => C.dossier && C.dossier.id === '5-40213', 3000);
  check('an ordinal subject opens that struct\'s Dossier', !!C.dossier && C.dossier.kind === 'struct' && C.dossier.id === '5-40213', JSON.stringify(C.dossier));

  C.openPalette();
  await until(() => !pd.getElementById('tm-palette').hidden, 3000);
  await type('jpe');
  await until(() => pd.querySelectorAll('.tm-subj').length >= 3, 3000);
  key({ key: 'ArrowDown' });
  key({ key: 'Enter', shiftKey: true });
  await until(() => C.dossier && C.dossier.id === '2-9462', 3000);
  check('⇧↵ on a name\'s second row opens that planet\'s Dossier', !!C.dossier && C.dossier.kind === 'planet' && C.dossier.id === '2-9462', JSON.stringify(C.dossier));

  C.openPalette();
  await until(() => !pd.getElementById('tm-palette').hidden, 3000);
  await type('energy');
  check('a retired word is a place in Command (ENERGY → Power)', T.parse('energy').kind === 'place' && T.parse('energy').section === 'power');
  key({ key: 'Enter' });
  await until(() => /#\/power/.test(w.location.hash), 3000);
  check('…Enter goes there', /#\/power/.test(w.location.hash) && host.classList.contains('hidden'), w.location.hash);
  C.openPalette();
  await until(() => !pd.getElementById('tm-palette').hidden, 3000);
  await type('team ops');
  check('…TEAM OPS → Command and AGENT → Orders / Activity are offered here', T.retiredRows('team ops').length === 1 && T.retiredRows('agent').length === 1
    && /TEAM OPS.*→ Command/.test(pd.querySelector('.tm-suggest-row').textContent));
  key({ key: 'Escape' });

  // r24 S1: Ledger is History; the rooms are places by name.
  C.openPalette();
  await until(() => !pd.getElementById('tm-palette').hidden, 3000);
  await type('ledger');
  check('LEDGER answers with its new name, "→ History", a place', /LEDGER.*→ History/.test(pd.querySelector('.tm-suggest-row').textContent) && T.parse('ledger').kind === 'place' && T.parse('ledger').section === 'ledger',
    pd.querySelector('.tm-suggest-row') && pd.querySelector('.tm-suggest-row').textContent);
  key({ key: 'Enter' });
  await until(() => /#\/ledger/.test(w.location.hash), 3000);
  check('…Enter goes to History, in Industry', /#\/ledger/.test(w.location.hash) && d.querySelector('#cmd-rail a.on').getAttribute('data-room') === 'industry', w.location.hash);
  C.openPalette();
  await until(() => !pd.getElementById('tm-palette').hidden, 3000);
  await type('military');
  check('a room\'s name resolves in Command: MILITARY → Military, a place (room military)', T.parse('military').kind === 'place' && T.parse('military').room === 'military'
    && /MILITARY.*→ Military/.test(pd.querySelector('.tm-suggest-row').textContent) && pd.querySelector('.tm-suggest-group').textContent === 'Places');
  key({ key: 'Enter' });
  await until(() => /#\/war/.test(w.location.hash) && d.querySelector('#cmd-rail a.on') && d.querySelector('#cmd-rail a.on').getAttribute('data-room') === 'military' && host.classList.contains('hidden'), 3000);
  check('…Enter opens the room on its part (War)', /#\/war/.test(w.location.hash) && d.querySelector('#cmd-rail a.on').getAttribute('data-room') === 'military' && host.classList.contains('hidden'), w.location.hash);
  check('…every room answers by name, Guilds & Galaxy as typed', ['now', 'industry', 'military', 'guilds & galaxy', 'guilds', 'galaxy', 'system'].every((wd) => T.parse(wd) && T.parse(wd).kind === 'place')
    && T.parse('guilds & galaxy').room === 'galaxy' && T.parse('Industry').to === 'Industry');
  C.openPalette();
  await until(() => !pd.getElementById('tm-palette').hidden, 3000);
  await type('sitrep');
  check('SITREP answers "→ Now"', /SITREP.*→ Now/.test(pd.querySelector('.tm-suggest-row').textContent));
  key({ key: 'Escape' });

  C.openPalette();
  await until(() => !pd.getElementById('tm-palette').hidden, 3000);
  await type('');
  const recent = T.recent().map((s) => s.kind + ':' + s.id);
  check('Recent remembers the subjects opened in Command, newest first', recent.slice(0, 3).join(',') === 'planet:2-9462,struct:5-40213,planet:2-4410', recent.join(','));
  const firstRecent = [...pd.querySelectorAll('.tm-suggest-group')].find((g) => g.textContent === 'Recent');
  check('…drawn as subject rows under Recent', !!firstRecent && firstRecent.nextSibling.classList.contains('tm-subj'));
  check('the empty palette leads with Next (Needs you is a placeholder source, empty)', pd.querySelector('.tm-suggest-group').textContent === 'Next');
  key({ key: 'Enter' });
  await until(() => /#\/sitrep/.test(w.location.hash), 3000);
  check('…a place row: Enter goes to Sitrep in Command', /#\/sitrep/.test(w.location.hash) && host.classList.contains('hidden'), w.location.hash);
  dom.window.close();
}

console.log(failures ? `\n${failures} failed` : '\nall ok');
process.exit(failures ? 1 : 0);
