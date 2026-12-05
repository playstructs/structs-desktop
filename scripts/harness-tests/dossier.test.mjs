// The Dossier (frontend/dossier.js) and the one verb table (frontend/verbs.js),
// in Command's pane and popped out, against the harness's Dossier world.
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/dossier.test.mjs
//
// `?fixture=dossier` is DESIGN §8's cast, one object per kind (make_harness.sh):
// Vesk 1-195 is the acting player and an officer of Orbital Hydro 0-1. 1-666
// and 0-66 carry hostile names and a hostile portrait.
//
// The expected bars and tabs below are written out from DESIGN §5/§5b/§5d, not
// read back from the code, so a table that drifts from the spec fails here.
import { JSDOM } from 'jsdom';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const harness = resolve(repo, 'frontend', '_harness_command.html');
if (!existsSync(harness)) { console.error('missing frontend/_harness_command.html — run: bash scripts/make_harness.sh'); process.exit(2); }
if (!readFileSync(resolve(repo, 'frontend', '_fixtures.js'), 'utf8').includes("variant === 'dossier'")) {
  console.error('the harness has no Dossier fixtures — rerun: bash scripts/make_harness.sh'); process.exit(2);
}

let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ok ' : 'FAIL ') + name + (ok || detail == null ? '' : ' — ' + detail));
  if (!ok) failures++;
}
async function until(fn, ms = 15000) {
  const t0 = Date.now();
  for (;;) { let v = null; try { v = fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t0 > ms) return null; await new Promise((r) => setTimeout(r, 30)); }
}
const tick = (ms) => new Promise((r) => setTimeout(r, ms));
const words = (n) => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');

function load(query = '') {
  return JSDOM.fromFile(harness, {
    url: pathToFileURL(harness).href + query,
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) {
      const mem = new Map();
      Object.defineProperty(w, 'localStorage', { configurable: true, value: {
        getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); },
        removeItem: (k) => { mem.delete(k); }, clear: () => mem.clear(),
      } });
      // The deck frames board.html; this test does not need it to boot.
      const desc = Object.getOwnPropertyDescriptor(w.HTMLIFrameElement.prototype, 'src');
      Object.defineProperty(w.HTMLIFrameElement.prototype, 'src', { configurable: true, get: desc.get, set() {} });
      w.open = () => null;
    },
  });
}

// ── What DESIGN says each Dossier is ───────────────────────────────────────
const ALL5 = ['Overview', 'Activity', 'Map', 'Power', 'Record'];
const CASES = [
  // kind, id, role, tabs, the bar's words (§5d), ⋯ verbs, ▲ verbs
  ['player', '1-2207', 'other', ALL5, ['Raid', 'Standing', 'Send', 'Map'], ['Message', 'Ping ▸'], []],
  ['player', '1-311', 'guildmate', ALL5, ['Standing', 'Send', 'Map', 'Message'], ['Ping ▸'], []],
  ['player', '1-195', 'you', ALL5, ['Rent', 'Infuse', 'Sell', 'Send'], ['Map', 'Room'], []],
  ['replicant', '1-4127', 'you', ALL5, ['Set behaviour', 'Act as', 'Send', 'Map'], ['Room'], []],
  ['guild', '0-1', 'officer', ALL5, ['Approve', 'Send', 'Map', 'Room'], ['Ping ▸'], ['Remove from guild']],
  // r24 6B (D1:3): a guild that is not yours leads Target · Trade · Talk · Standing.
  ['guild', '0-12', 'spectator', ALL5, ['Target ▸', 'Trade ▸', 'Talk ▸', 'Standing ▾'], ['Join', 'Send', 'Map', 'Room', 'Ping ▸'], []],
  ['planet', '2-4410', 'you', ALL5, ['Guard', 'Map', 'Room', 'Ping ▸'], [], []],
  ['planet', '2-8812', 'other', ALL5, ['Raid', 'Map', 'Room', 'Ping ▸'], ['Simulate'], []],
  ['fleet', '9-195', 'you', ALL5, ['Move', 'Raid', 'Map', 'Room'], [], []],
  ['struct', '5-9021', 'you', ALL5, ['Guard', 'Attack', 'Move'], ['Deactivate', 'Map'], ['Destroy']],
  ['struct', '5-9040', 'you', ALL5, ['Guard', 'Attack', 'Deactivate'], ['Map'], ['Destroy']],
  ['struct', '5-3185', 'other', ALL5, ['Attack', 'Map'], [], []],
  ['substation', '4-7', 'member', ALL5, ['Feed', 'Move', 'Rent', 'Allocate'], ['Connect', 'Map', 'Ping ▸'], []],
  ['reactor', '3-14', 'member', ['Overview', 'Activity', 'Power', 'Record'], ['Infuse', 'Allocate', 'Map'], [], ['Defuse']],
  ['provider', '10-11', 'other', ['Overview', 'Activity', 'Power', 'Record'], ['Rent', 'Message'], [], []],
  ['provider', '10-20', 'you', ['Overview', 'Activity', 'Power', 'Record'], ['Withdraw', 'Map'], [], []],
  ['agreement', '11-82', 'you', ['Overview', 'Activity', 'Power', 'Record'], ['Extend', 'Map'], [], ['Close']],
  ['raid', '2-4410', 'defender', ['Overview', 'Activity', 'Map'], ['Map'], ['Ping ▸', 'Room'], []],
  ['raid', '2-8812', 'attacker', ['Overview', 'Activity', 'Map'], ['Map', 'Ping ▸', 'Room', 'Simulate'], [], ['Call off']],
  ['order', 'raid', 'you', ['Overview', 'Activity', 'Record'], ['Hold', 'Edit', 'Log', 'Delete'], [], []],
  ['behaviour', 'bh-raider', 'you', ['Overview', 'Activity', 'Record'], ['Set on', 'Copy', 'Edit', 'Map'], ['Delete'], []],
];
const KINDS13 = ['player', 'replicant', 'guild', 'planet', 'fleet', 'struct', 'substation', 'reactor', 'provider', 'agreement', 'raid', 'order', 'behaviour'];
// A verb that writes is drawn disabled in Phase 1; these never write.
const READS = new Set(['Map', 'Room', 'Message', 'Simulate', 'Log', 'Trade ▸', 'Talk ▸']);   // r24 6B: a guild's Trade ▸ and Talk ▸ open a place, never write
// Phase 2 (P2-T): these four open their Ticket (ticket.js); ticket.test.mjs covers them.
// Live verbs: the struct acts' Ticket (P2-T) and a replicant's Set behaviour (Armada's Ticket, P3).
const TICKETED = new Set(['Guard', 'Clear guard', 'Activate', 'Deactivate', 'Set behaviour', 'Ping ▸',   // P6-C: Ping ▸ opens its Ticket
  'Infuse', 'Rent', 'Sell', 'Withdraw', 'Feed', 'Send', 'Approve',
  'Raid',   // P5-W: Raid opens the Raid Ticket (war.js)
  'Target ▸', 'Standing ▾']);   // r24 6B: a guild's Target and Standing open Diplomacy's menus (diplomacy.js)   // P4-P: the Phase 4 chain acts open their Ticket (Ticket.chain)

async function open(w, kind, id) {
  const pane = w.document.getElementById('dossier-pane');
  pane.removeAttribute('data-dossier');
  w.Command.openDossier(kind, id);
  const ok = await until(() => pane.getAttribute('data-dossier') === 'ready' && pane.getAttribute('data-id'), 8000);
  await tick(20);
  return ok ? pane : null;
}
const barWords = (pane) => [...pane.querySelectorAll('.vbar > .btn')].map((b) => words(b));
// P5-W: a live ▲ item carries the press-and-hold words for a reader (.sr); the label is the act alone.
const menuWords = (pane) => [...pane.querySelectorAll('.menu > button[role=menuitem]')].map((b) => { const c = b.cloneNode(true); c.querySelectorAll('.sr').forEach((x) => x.remove()); return words(c).replace(/\s+·\s+.*$/, ''); });

// ── The verb table on its own ──────────────────────────────────────────────
console.log('— StructsVerbs');
{
  const dom = await load('?fixture=dossier#/sitrep');
  const w = dom.window;
  await until(() => w.StructsVerbs && w.Dossier && w.Command);
  const V = w.StructsVerbs;
  check('StructsVerbs covers the 13 kinds in §5a order', JSON.stringify(V.KINDS) === JSON.stringify(KINDS13), JSON.stringify(V.KINDS));
  check('every kind has a table row', KINDS13.every((k) => Array.isArray(V.TABLE[k]) && V.TABLE[k].length));
  check('Dossier knows the same 13 kinds', KINDS13.every((k) => w.Dossier.TABS[k]), Object.keys(w.Dossier.TABS).join(','));
  // Inverse pairs share one slot (§1.3).
  check('Guard ↔ Clear guard share a slot', V.bar('struct', { role: 'you', state: { guarding: true } }).slots[0].label === 'Clear guard');
  check('Deactivate ↔ Activate share a slot',
    V.bar('struct', { role: 'you', state: { online: false } }).slots.map((e) => e.label).join() === 'Guard,Attack,Activate');
  check('Hold ↔ Resume share a slot', V.bar('order', { state: { holding: true } }).slots[0].label === 'Resume');
  // Dim by state, with the reason; omit by role.
  const dz = V.bar('struct', { role: 'you', state: { online: false }, readOnly: false });
  check('a deactivated struct dims Guard and Attack with one reason', JSON.stringify(dz.dimr) === JSON.stringify(['Guard, Attack · deactivated']), JSON.stringify(dz.dimr));
  check('Activate stays live when nothing blocks it', dz.slots[2].na === false);
  const short = V.bar('struct', { role: 'you', state: { charge: 0, chargeWho: 'Vesk' }, readOnly: false });
  check('a battery short of the cost dims, in the act\'s words', short.dimr.join() === 'Guard, Attack · charge Vesk 0 of 5', short.dimr.join());
  check('a guildmate never sees Raid (omitted, not dimmed)', !V.forKind('player', { role: 'guildmate' }).some((e) => e.key === 'raid'));
  check('a member never sees Approve or Remove from guild',
    !V.forKind('guild', { role: 'member' }).some((e) => e.key === 'approve' || e.key === 'remove_from_guild'));
  check('▲ verbs are never on the bar', KINDS13.every((k) => (V.ROLES[k] || []).every((r) => V.bar(k, { role: r }).slots.every((e) => !e.dz))));
  check('⋯ never repeats a bar verb', KINDS13.every((k) => (V.ROLES[k] || []).every((r) => {
    const b = V.bar(k, { role: r }); const on = new Set(b.slots.map((e) => e.key));
    return b.more.concat(b.dz).every((e) => !on.has(e.key));
  })));
  check('a bar holds at most 4 verbs (a struct 3)', KINDS13.every((k) => (V.ROLES[k] || []).every((r) => V.bar(k, { role: r }).slots.length <= (k === 'struct' ? 3 : 4))));
  // Phase 1: everything that writes is disabled, without a reason.
  const ro = V.bar('player', { role: 'other' });
  check('Standing is drawn disabled; Raid (P5-W) and Send (P4-P) are live, their Tickets exist', ro.slots[0].label === 'Raid' && !ro.slots[0].na && ro.slots[1].na && !ro.slots[1].reason && ro.slots[2].label === 'Send' && !ro.slots[2].na);
  check('Phase 1: Map stays live', ro.slots[3].label === 'Map' && !ro.slots[3].na);
  // ⌘K reads the same data (§5d: ↵ Dossier · ⌥1 Raid · ⌥2 Standing · ⌥3 Send).
  const pal = V.palette('player', { role: 'other' });
  check('⌘K row: ↵ Dossier, ⌥1–⌥3 = the bar\'s first three', pal.enter === 'dossier' && pal.alt.map((e) => e.label).join() === 'Raid,Standing,Send');
  check('⌘K struct row: ⌥1 Guard · ⌥2 Attack · ⌥3 Deactivate', V.palette('struct', { role: 'you' }).alt.map((e) => e.label).join() === 'Guard,Attack,Deactivate');
  const rec = V.bar('guild', { role: 'officer', recommend: { verb: 'approve', label: 'Approve · Dockside' }, readOnly: false });
  check('a recommended act is first and filled, in its verb\'s slot', rec.slots[0].key === 'approve' && rec.slots[0].pri && rec.slots[0].plan === 'Approve · Dockside');
  check('inverses per §5c', V.inverse('guard').label === 'Undo (Clear guard)' && V.inverse('feed').dz && V.inverse('send') === null && V.inverse('sell').label === 'Undo (Withdraw)');
  check('roleOf: a player\'s own id is "you"', V.roleOf('player', { id: '1-195', me: ['1-195'] }) === 'you');
  check('roleOf: ids match whole, never by prefix', V.roleOf('planet', { owner: '1-1950', me: ['1-195'] }) === 'other');
  check('roleOf: same guild is guildmate', V.roleOf('player', { id: '1-311', me: '1-195', myGuild: '0-1', guild: '0-1' }) === 'guildmate');
  w.close();
}

// ── Every kind in the pane ─────────────────────────────────────────────────
console.log('— the pane, 13 kinds');
{
  const dom = await load('?fixture=dossier#/sitrep');
  const w = dom.window;
  await until(() => w.Command && w.Dossier && w.StructsVerbs && w.Command.state.me);
  const seen = new Set();
  for (const [kind, id, role, tabs, bar, more, dzs] of CASES) {
    const tag = kind + ' ' + id + ' (' + role + ')';
    const pane = await open(w, kind, id);
    if (!pane) { check(tag + ': renders', false, 'never ready'); continue; }
    seen.add(kind);
    const shown = pane.getAttribute('data-kind');
    check(tag + ': drawn as its kind', shown === kind, shown);
    // Header: art · name · id with Copy id.
    const h = pane.querySelector('.dos-h');
    const hn = h && h.querySelector('h2.lbl');
    check(tag + ': header has art and a name', !!(h && (h.querySelector('img.sprite') || h.querySelector('.pfp')) && hn && words(hn)));
    if (kind !== 'order' && kind !== 'behaviour') {
      check(tag + ': the id is in the header, with Copy id', words(hn.querySelector('.id')) === id
        && pane.querySelector('.dos-h button.lb.cp[aria-label="Copy id ' + id + '"]'));
    }
    // Vitals: a list of state.
    const vit = pane.querySelector('.dos-v[role=list]');
    const items = vit ? vit.querySelectorAll('[role=listitem]') : [];
    check(tag + ': vitals are a list with items', items.length >= 1, String(items.length));
    // Tabs.
    const t = [...pane.querySelectorAll('.tabs.sm[role=tablist] > button[role=tab]')].map(words);
    check(tag + ': tabs ' + tabs.join(' · '), JSON.stringify(t) === JSON.stringify(tabs), t.join(' · '));
    check(tag + ': one tab selected, its panel drawn', pane.querySelectorAll('[role=tab][aria-selected=true]').length === 1 && pane.querySelector('[role=tabpanel]'));
    check(tag + ': Room is never a tab', !t.includes('Room'));
    // The bar = the table, for this kind and role.
    const vb = pane.querySelector('.vbar[role=toolbar]');
    check(tag + ': the bar reads the viewer\'s role', vb && vb.getAttribute('data-role') === role, vb && vb.getAttribute('data-role'));
    const got = barWords(pane);
    check(tag + ': bar ' + bar.join(' · '), JSON.stringify(got) === JSON.stringify(bar), got.join(' · '));
    const model = await w.Dossier.read(kind, id);
    const table = w.StructsVerbs.bar(model.kind, { role: model.verbs.role, state: model.verbs.state });
    check(tag + ': bar = StructsVerbs.bar', JSON.stringify(got) === JSON.stringify(table.slots.map((e) => e.label + (e.mark ? ' ' + e.mark : ''))));
    const mw = menuWords(pane);
    const wantMenu = table.more.map((e) => e.label + (e.mark ? ' ' + e.mark : ''));
    check(tag + ': ⋯ = the overflow in table order, then ▲', JSON.stringify(mw.slice(0, wantMenu.length)) === JSON.stringify(wantMenu)
      && JSON.stringify(mw.slice(mw.length - table.dz.length)) === JSON.stringify(table.dz.map((e) => e.label)), mw.join(' · '));
    check(tag + ': ⋯ ' + (more.join(' · ') || 'nothing') + ' ── ▲ ' + (dzs.join(' · ') || 'none'),
      JSON.stringify(table.more.map((e) => e.label + (e.mark ? ' ' + e.mark : ''))) === JSON.stringify(more)
      && JSON.stringify(table.dz.map((e) => e.label)) === JSON.stringify(dzs));
    check(tag + ': ▲ only under ⋯, each a rose item', pane.querySelectorAll('.menu > button.dz').length === dzs.length);
    // Phase 1: verbs that write are present and disabled, no explainer.
    const btns = [...pane.querySelectorAll('.vbar > .btn')];
    const writes = btns.filter((b) => !READS.has(words(b)) && !TICKETED.has(words(b)));
    check(tag + ': every writing verb is disabled (.na, aria-disabled)', writes.every((b) => b.classList.contains('na') && b.getAttribute('aria-disabled') === 'true'));
    check(tag + ': no explainer text in the bar', ![...pane.querySelectorAll('.dimr')].some((d) => /phase|soon|coming|not yet|read.only/i.test(words(d))));
    check(tag + ': the ⋯ button is named "‹name›, more"', /, more$/.test(pane.querySelector('.vbar > button.door.more').getAttribute('aria-label') || ''));
    // A struct is named by icon + type: outside the header no struct id is drawn as text.
    const outside = [...pane.querySelectorAll(':scope > :not(.dos-h)')].map((n) => {
      const c = n.cloneNode(true); c.querySelectorAll('.sref, [title]').forEach((x) => x.removeAttribute('title')); return c.textContent;
    }).join(' ');
    check(tag + ': no bare struct id outside the header', !/(^|[^0-9])5-\d+/.test(outside), (outside.match(/5-\d+/) || [])[0]);
  }
  check('all 13 kinds drawn', KINDS13.every((k) => seen.has(k)), KINDS13.filter((k) => !seen.has(k)).join(','));

  // State, drawn as state.
  let pane = await open(w, 'provider', '10-20');
  check('Withdraw dims while an agreement is open, with its reason', words(pane.querySelector('.dimr')).startsWith('Withdraw · 1 agreement · ends ~'), words(pane.querySelector('.dimr')));
  pane = await open(w, 'player', '1-2207');
  const vk = [...pane.querySelectorAll('.dos-v [role=listitem]')].map(words);
  check('Kestrin\'s vitals: ore · charge · online · Reach · vs you (§5a)', vk.length === 5 && /310\s*ore/.test(vk[0]) && /^charge 5 of 5$/.test(vk[1])
    && /of \d+\s*online/.test(vk[2]) && /^Reach · reaches space$/.test(vk[3].replace(/\u00a0/g, ' ')) && /^vs you · 1 raid · \d\d:\d\d$/.test(vk[4].replace(/\u00a0/g, ' ')), vk.join(' | '));
  check('Kestrin is in Rekt Gang, a link to its Dossier', pane.querySelector('.dos-h a.ref[data-kind=guild][data-id="0-12"]'));
  // Every name opens the next Dossier; Back walks the trail.
  pane.querySelector('.dos-h a.ref[data-id="0-12"]').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await until(() => pane.getAttribute('data-id') === '0-12' && pane.getAttribute('data-dossier') === 'ready');
  const back = pane.querySelector('.pnl-h button.lb');
  check('a ref opens its Dossier, with Back named for where it goes', back && back.getAttribute('aria-label').replace(/\u00a0/g, ' ') === 'Back to Kestrin · 1-2207, ⌘[', back && back.getAttribute('aria-label'));
  back.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await until(() => pane.getAttribute('data-id') === '1-2207' && pane.getAttribute('data-dossier') === 'ready');
  check('Back returns to Kestrin', pane.getAttribute('data-id') === '1-2207');

  // The planet: You, the Room door with its unread, the map tab.
  pane = await open(w, 'planet', '2-4410');
  check('your planet: the You pill', words(pane.querySelector('.dos-h .pill.fill-you')) === 'You');
  const room = pane.querySelector('.dos-h a.door[aria-label^="Room"]');
  check('Comms unread: the Room door carries a gold count', room && words(room.querySelector('.badge.gold')) === '1' && room.getAttribute('aria-label') === 'Room Planet 2-4410, 1 unread', room && room.getAttribute('aria-label'));
  const pv = [...pane.querySelectorAll('.dos-v [role=listitem]')].map(words).join(' | ');
  check('planet vitals: shield · ore · gate · raid state · defenders', /25\s*shield/.test(pv) && /1,240\s*ore/.test(pv) && /shields up/.test(pv) && /No raid/.test(pv) && /0\s*defenders/.test(pv), pv);
  pane.querySelector('[role=tab][data-tab=map]').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await until(() => pane.querySelector('[role=tabpanel] .planet[role=grid]'));
  const grid = pane.querySelector('[role=tabpanel] .planet[role=grid]');
  check('Map tab: one grid, a row per band', grid && grid.querySelectorAll('[role=row]').length === 4);
  const cs = grid && grid.querySelector('[role=gridcell][title="5-9021"]');
  check('a slot is named by the §2e template', cs && cs.getAttribute('aria-label') === 'Command Ship, 5-9021, yours, Space, HP 4 of 6', cs && cs.getAttribute('aria-label'));
  check('the grid is one tab stop', grid && grid.querySelectorAll('[role=gridcell][tabindex="0"]').length === 1);
  check('a tab never changes the bar', JSON.stringify(barWords(pane)) === JSON.stringify(['Guard', 'Map', 'Room', 'Ping ▸']));
  // A look verb works; a signing verb does nothing.
  const calls = w.__HARNESS_CALLS__;
  const n0 = calls.length;
  pane.querySelector('.vbar > .btn[data-verb=map]').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  pane.querySelector('.vbar > .btn[data-verb=guard]').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await tick(50);
  const after = calls.slice(n0).map((c) => c.cmd);
  check('Map opens the planet\'s Map window', calls.slice(n0).some((c) => c.cmd === 'mcp_raid_view_open' && c.args && c.args.planetId === '2-4410'), after.join(','));
  // P2-T: Guard opens its Ticket; nothing signs until its plan is pressed.
  check('Guard signs nothing until its Ticket\'s plan is pressed', !after.some((c) => /struct_act|mcp_action|tx/.test(c)), after.join(','));

  // A struct: the id only in the header; vitals per §5a.
  pane = await open(w, 'struct', '5-9040');
  const sv = [...pane.querySelectorAll('.dos-v [role=listitem]')].map(words).join(' | ');
  check('struct vitals: ambit · HP · per shot · state · guarded by', /^space \| HP 3 of 3 \| 3\s*per shot \| Online \| guarded by —$/.test(sv), sv);
  check('the struct\'s ⋯ carries Copy id', menuWords(pane).includes('Copy id'));
  pane = await open(w, 'struct', '5-9021');
  check('a Command Ship moves: Guard · Attack · Move', JSON.stringify(barWords(pane)) === JSON.stringify(['Guard', 'Attack', 'Move']));

  // The order and the behaviour are named, not numbered.
  pane = await open(w, 'order', 'raid');
  check('Order: its state is a lower-case state pill', words(pane.querySelector('.dos-v .pill.st')) === 'running');
  pane = await open(w, 'guild', '0-1');
  check('officer: Requests carries its count', /Requests\s*1/.test(words(pane.querySelector('.dos-v'))));
  w.close();
}

// ── Escaping: other players' words reach the page as text ──────────────────
console.log('— escaping');
{
  const dom = await load('?fixture=dossier#/sitrep');
  const w = dom.window;
  await until(() => w.Command && w.Dossier && w.Command.state.me);
  const EVIL = '<img src=x onerror="window.__PWN__=1">\'"';
  const EVIL_G = '"><script>window.__PWN__=2</script>\'';
  for (const [kind, id] of [['player', '1-666'], ['planet', '2-666'], ['guild', '0-66']]) {
    const pane = await open(w, kind, id);
    for (const tab of [...pane.querySelectorAll('[role=tab]')].map((b) => b.getAttribute('data-tab'))) {
      pane.querySelector('[role=tab][data-tab=' + tab + ']').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
      await tick(60);
      check(kind + ' ' + id + ' / ' + tab + ': no element made from a name', !pane.querySelector('img[onerror], script, [onerror], [onclick]'));
    }
  }
  let pane = await open(w, 'player', '1-666');
  check('a hostile name is drawn as its own words', words(pane.querySelector('.dos-h h2')).startsWith(EVIL.replace(/\s+/g, ' ')), words(pane.querySelector('.dos-h h2')));
  check('…and escaped in the markup (<, ", \')', pane.querySelector('.dos-h h2').innerHTML.includes('&lt;img src=x onerror="window.__PWN__=1"&gt;\'"'), pane.querySelector('.dos-h h2').innerHTML.slice(0, 120));
  check('the hostile name in the aria-label stays one attribute', (pane.getAttribute('aria-label') || '').includes(EVIL), pane.getAttribute('aria-label'));
  const imgs = [...pane.querySelectorAll('.dos-h .pfp img')].map((i) => i.getAttribute('src'));
  check('a hostile portrait never reaches an image path', imgs.length >= 1 && imgs.every((s) => !/\.\.|onerror|"/.test(s)), imgs.join(','));
  check('the guild\'s hostile name is text', words(pane.querySelector('.dos-h a.ref[data-kind=guild]')).includes(EVIL_G.replace(/\s+/g, ' ')));
  pane = await open(w, 'guild', '0-66');
  check('a hostile guild name heads its Dossier as text', words(pane.querySelector('.dos-h h2')).startsWith(EVIL_G), words(pane.querySelector('.dos-h h2')));
  check('…and the ⋯ menu\'s name holds it whole', (pane.querySelector('.menu').getAttribute('aria-label') || '').startsWith(EVIL_G));
  await tick(200);
  check('nothing hostile ran', w.__PWN__ === undefined, String(w.__PWN__));
  w.close();
}

// ── The popped-out Dossier ─────────────────────────────────────────────────
console.log('— the pop-out view');
for (const [kind, id, title] of [['planet', '2-4410', 'Dossier · Planet 2-4410'], ['player', '1-2207', 'Dossier · Player Kestrin'], ['substation', '4-7', 'Dossier · Substation 4-7'], ['order', 'raid', 'Dossier · Order Raid']]) {
  const dom = await load('?fixture=dossier&view=dossier&kind=' + kind + '&id=' + id);
  const w = dom.window;
  const d = w.document;
  const pane = await until(() => { const p = d.getElementById('dossier-pane'); return p && p.getAttribute('data-dossier') === 'ready' ? p : null; });
  if (!pane) { check(kind + ' pop-out renders', false, 'never ready'); w.close(); continue; }
  check(kind + ' pop-out: the page is the Dossier view', d.documentElement.getAttribute('data-view') === 'dossier');
  check(kind + ' pop-out: window bar "' + title + '"', words(d.getElementById('cmd-title')).replace(/\u00a0/g, ' ') === title, words(d.getElementById('cmd-title')));
  check(kind + ' pop-out: Pop in is the bar\'s line button', [...d.querySelectorAll('#cmd-bar-doors button.lb')].some((b) => words(b) === 'Pop in'));
  check(kind + ' pop-out: the name is the window\'s H1', pane.querySelector('.dos-h h1.lbl'));
  check(kind + ' pop-out: no pane head (Pop out / Esc)', !pane.querySelector('.pnl-h'));
  check(kind + ' pop-out: no rail, strip or deck', !d.getElementById('cmd-rail') && !d.getElementById('cmd-strip') && !d.getElementById('cmd-deckhost'));
  check(kind + ' pop-out: the same tabs and bar', pane.querySelector('.tabs.sm[role=tablist]') && pane.querySelectorAll('.vbar > .btn').length >= 1);
  w.close();
}

// ── r24 C6: a guild you own through a founder is yours ─────────────────────
console.log('— a guild a held founder owns');
{
  const dom = await load('?fixture=dossier#/sitrep');
  const w = dom.window;
  await until(() => w.Command && w.Dossier && w.StructsVerbs && w.Command.state.me);
  const V = w.StructsVerbs;
  check('roleOf: an owned guild is "owner", before officer or member', V.roleOf('guild', { id: '0-12', owned: true, officer: false, member: false }) === 'owner');
  check('an owner is never offered Join; Approve and Remove are its', !V.forKind('guild', { role: 'owner' }).some((e) => e.key === 'join')
    && V.forKind('guild', { role: 'owner' }).some((e) => e.key === 'approve') && V.forKind('guild', { role: 'owner' }).some((e) => e.key === 'remove_from_guild'));
  const EVIL = '<img src=x onerror=window.__pwn=1>';
  let prefs = { show_accounts: false };
  w.__HARNESS_FIXTURES__.mcp_ui_prefs = () => prefs;
  w.__HARNESS_FIXTURES__.mcp_signer_for = (a) => (a && a.object === '0-12'
    ? { held: true, label: EVIL, id: '1-5124', index: 3015, kind: 'founder', right: 'Admit', via: 'guild_owner', words: EVIL + ' · 1-5124 · your founder account · Admit' }
    : { none_held: true, object: a && a.object, who_can: '1-1', right: 'Admit', words: 'needs Corvane (Admit on 0-1)' });
  let pane = await open(w, 'guild', '0-12');
  const bar = barWords(pane);
  check('Rekt Gang, owned through a founder, reads as owner', pane.querySelector('.vbar').getAttribute('data-role') === 'owner', pane.querySelector('.vbar').getAttribute('data-role'));
  check('…its bar offers Approve, never Join', bar.includes('Approve') && !bar.includes('Join'), bar.join(' · '));
  const hint = () => words(pane.querySelector('.dos-h .xs.hint'));
  check('…the header says owner, and keeps the account out of the way', hint() === 'owner', hint());
  prefs = { show_accounts: true };
  pane = await open(w, 'guild', '0-1');
  pane = await open(w, 'guild', '0-12');
  check('Show accounts names the founder account beside owner', hint() === 'owner · ' + EVIL + ' · 1-5124', hint());
  check('…as text, never markup', !pane.querySelector('.dos-h img[src=x]') && !w.__pwn);
  check('no page errors', (w.__HARNESS_ERRORS__ || []).length === 0, (w.__HARNESS_ERRORS__ || []).join(' | '));
  w.close();
}

console.log(failures ? `\n${failures} failing check(s)` : '\nall checks passed');
process.exit(failures ? 1 : 0);
