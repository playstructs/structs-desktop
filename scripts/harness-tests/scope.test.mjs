// SCOPE ▾ (r24 S2; frontend/scope.js in command.html's strip): Me · Armada ·
// Guild ‹each› · Galaxy. It filters which rows a view shows, never a row's
// plan or who signs it, never the count; it is kept in this browser.
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/scope.test.mjs
//
// The world is `?fixture=sitrep&canon=1`: CANON's four Needs-you rows with
// Rust's scope tags (needs_you.rs RowScope: Guard Me+Armada · Feed North Ring
// Armada+Orbital Hydro · Saltglass Orbital Hydro · Wren Ashfall).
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
const fold = (t) => String(t || '').replace(/[\s ]+/g, ' ').trim();

function load(query, mem) {
  return JSDOM.fromFile(harness, {
    url: pathToFileURL(harness).href + query, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) {
      Object.defineProperty(w, 'localStorage', { configurable: true, value: {
        getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); },
        removeItem: (k) => { mem.delete(k); }, clear: () => mem.clear(),
      } });
      w.focus = () => {};
    },
  });
}

const mem = new Map();
const dom = await load('?fixture=sitrep&canon=1#/sitrep', mem);
const w = dom.window, d = w.document;
await until(() => w.Command && w.StructsScope && d.querySelector('#cmd-sitrep [data-need]') && d.getElementById('cmd-scope'), 20000);
const Sc = w.StructsScope, N = w.StructsNeeds;

console.log('— the control');
check('SCOPE ▾ sits in the strip where ACTING AS was, Armada by default', !d.getElementById('cmd-as') && Sc.get() === 'armada' && fold(d.getElementById('cmd-scope').textContent) === 'Armada ▾');
check('mcp_needs_you is asked with the scope (needs_you.rs `scope` param)', (w.__HARNESS_CALLS__ || []).some((c) => c.cmd === 'mcp_needs_you' && c.args && c.args.scope === 'armada'));
check('feedArgs() carries it for mcp_feed_lines and viz_* (feed.rs `scope` param)', JSON.stringify(Sc.feedArgs()) === '{"scope":"armada"}');
d.getElementById('cmd-scope').click();
await until(() => d.querySelector('.v-scope [data-scope="guild:0-18"]'), 6000);
const menu = d.querySelector('.v-scope');
check('the menu is a role=menu of menuitemradio, Armada checked', menu.getAttribute('role') === 'menu' && d.querySelector('.v-scope [aria-checked="true"]').getAttribute('data-scope') === 'armada'
  && [...menu.querySelectorAll('button')].every((b) => b.getAttribute('role') === 'menuitemradio'));
check('…Me · Armada · Guild ‹each› · Galaxy, guilds under their own head', [...menu.querySelectorAll('[role=menuitemradio]')].map((b) => b.getAttribute('data-scope')).join(',')
  === 'me,armada,guild:0-1,guild:0-16,guild:0-17,guild:0-18,galaxy' && fold(menu.querySelector('.grp').textContent) === 'Guild');
check('…Armada names the armada (Vesk + 412 replicants)', fold(menu.querySelector('[data-scope="armada"] .hint').textContent) === 'Vesk + 412 replicants');
check('…each option is named with what waits there ("Guild Ashfall 0-18, owner, 1 waiting")', menu.querySelector('[data-scope="guild:0-18"]').getAttribute('aria-label') === 'Guild Ashfall 0-18, owner, 1 waiting');
check('…the focus is on the checked option; ↓ moves it', d.activeElement && d.activeElement.getAttribute('data-scope') === 'armada'
  && (d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })), d.activeElement.getAttribute('data-scope') === 'guild:0-1'));
w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
check('Esc closes it, focus back on the pick', !d.querySelector('.v-scope') && d.activeElement === d.getElementById('cmd-scope'));

// ══════════════════════════════════════════════════════════════════════════
console.log('\n— it filters rows: Me · Armada · Guild · Galaxy');
const keysIn = (k) => Sc.split(N.rows(), k).in.map((r) => r.key).join(',');
check('Me: the Command Ship only', keysIn('me') === 'unguarded:5-9021', keysIn('me'));
check('Armada: and North Ring', keysIn('armada') === 'unguarded:5-9021,dark:4-7', keysIn('armada'));
check('Guild Orbital Hydro: North Ring and Saltglass', keysIn('guild:0-1') === 'dark:4-7,join:0-1', keysIn('guild:0-1'));
check('Guild Ashfall: Wren', keysIn('guild:0-18') === 'join:0-18', keysIn('guild:0-18'));
check('Galaxy: every row', keysIn('galaxy') === N.rows().map((r) => r.key).join(','));
check('a row with no tags (an older app) is in every scope', Sc.rowIn({ key: 'x' }, 'me') && Sc.rowIn({ key: 'x' }, 'guild:0-1'));
check('counts() are the menu\'s badges: Me 1 · Armada 2 · Galaxy 4 · 0-1 2 · 0-18 1', JSON.stringify(Sc.counts(N.rows())) === JSON.stringify({ me: 1, armada: 2, galaxy: 4, guilds: { '0-1': 2, '0-18': 1 } }), JSON.stringify(Sc.counts(N.rows())));
check('an unknown scope is refused', Sc.set('guild:abc') === false && Sc.set('everyone') === false && Sc.get() === 'armada');

// ══════════════════════════════════════════════════════════════════════════
console.log('\n— a row\'s plan and signer are the same under every scope');
const card = () => d.querySelector('#cmd-sitrep .sitrep-needs');
// A plan's words, without the keycap: only the selected row is keyed, and a scope
// pick selects its first row (N1:4: "Guard keeps its plan but loses its keycap").
const planWords = (b) => { const c = b.cloneNode(true); c.querySelectorAll('.v-keys, .kbd').forEach((k) => k.remove()); return fold(c.textContent); };
const drawnPlans = () => Object.fromEntries([...card().querySelectorAll('[data-need]')].map((r) => [r.getAttribute('data-need'), [planWords(r.querySelector('[data-plan]')), r.querySelector('[data-plan]').getAttribute('aria-label') || '']]).sort((x, y) => (x[0] < y[0] ? -1 : 1)));
const sourcePlans = () => JSON.stringify(N.rows().map((r) => [r.key, r.plan]));
const presses = [];
const realPress = w.Ticket.press;
w.Ticket.press = (plan) => { presses.push({ scope: Sc.get(), key: plan.subject && plan.subject.id, plan: JSON.stringify({ act: plan.act, args: plan.args, label: plan.label, key: plan.key }) }); return Promise.resolve(null); };
const base = { drawn: drawnPlans(), src: sourcePlans() };
const heads = {};
for (const k of ['me', 'armada', 'guild:0-1', 'guild:0-18', 'galaxy']) {
  Sc.set(k);
  await tick(60);
  heads[k] = fold(card().querySelector('.pnl-h .hint').textContent);
  check('Scope ' + Sc.word() + ': Needs you still counts 4 and draws all 4 rows', fold(card().querySelector('h2').textContent) === 'Needs you · 4' && card().querySelectorAll('[data-need]').length === 4
    && Number(d.querySelector('#cmd-k .badge').textContent) === 4);
  check('…every plan reads as before (words and its name, the signer in it)', JSON.stringify(drawnPlans()) === JSON.stringify(base.drawn), JSON.stringify(drawnPlans()) + ' VS ' + JSON.stringify(base.drawn));
  check('…and the rows Rust sent are untouched', sourcePlans() === base.src);
  // Press each row's plan: what reaches the Ticket is the row's own plan.
  for (const r of N.rows()) N.press(r, { how: 'click' });
}
const byRow = {};
presses.forEach((p) => { (byRow[p.key] = byRow[p.key] || new Set()).add(p.plan); });
check('pressing each row under each of the five scopes hands the Ticket one identical plan per row (args.player, held_by)', Object.keys(byRow).length === 4 && Object.values(byRow).every((s) => s.size === 1)
  && presses.length === 20, JSON.stringify(Object.fromEntries(Object.entries(byRow).map(([k, v]) => [k, v.size]))));
check('…Wren\'s Approve signs as Ashfall\'s founder under Scope Me as under Ashfall', [...byRow['1-6011']][0].indexOf('"held_by":"1-5124"') >= 0);
w.Ticket.press = realPress;
check('the heads say what is in and outside: Me `1 in Me · 3 outside Me` · Ashfall `1 in Ashfall · 3 outside Ashfall` · Galaxy `now`',
  heads.me === 'now · 1 in Me · 3 outside Me' && heads['guild:0-18'] === 'now · 1 in Ashfall · 3 outside Ashfall' && heads.armada === 'now · 2 in Armada · 2 outside Armada' && heads.galaxy === 'now',
  JSON.stringify(heads));
Sc.set('guild:0-18');
await tick(60);
check('under Ashfall, Wren leads (requests lead), the others follow in one outside list', [...card().querySelectorAll('[data-need]')].map((r) => r.getAttribute('data-need')).join(',') === 'join:0-18,unguarded:5-9021,dark:4-7,join:0-1'
  && card().querySelector('.v-outl[role="list"]').getAttribute('aria-label') === 'Needs you, outside Ashfall, 3');

// ══════════════════════════════════════════════════════════════════════════
console.log('\n— kept in this browser');
check('the choice is stored (structs.command.scope)', mem.get('structs.command.scope') === 'guild:0-18');
dom.window.close();
{
  const dom2 = await load('?fixture=sitrep&canon=1#/sitrep', mem);
  const w2 = dom2.window, d2 = w2.document;
  await until(() => w2.StructsScope && d2.getElementById('cmd-scope') && /Ashfall/.test(d2.getElementById('cmd-scope').textContent), 20000);
  check('a new window opens on it: Ashfall ▾', w2.StructsScope.get() === 'guild:0-18' && fold(d2.getElementById('cmd-scope').textContent) === 'Ashfall ▾');
  dom2.window.close();
}

// ══════════════════════════════════════════════════════════════════════════
console.log('\n— a hostile guild name is text');
{
  const mem3 = new Map([['structs.command.scope', 'guild:0-18']]);
  const dom3 = await load('?fixture=sitrep&canon=1&hostile=1#/sitrep', mem3);
  const w3 = dom3.window, d3 = w3.document;
  await until(() => w3.StructsScope && d3.getElementById('cmd-scope') && /<img/.test(d3.getElementById('cmd-scope').textContent), 20000);
  const pick = d3.getElementById('cmd-scope');
  check('the pick shows the name as text', fold(pick.textContent).indexOf('<img src=x') === 0 && !pick.querySelector('img') && !w3.__pwnScope);
  pick.click();
  await until(() => d3.querySelector('.v-scope [data-scope="guild:0-18"]'), 4000);
  const it = d3.querySelector('.v-scope [data-scope="guild:0-18"]');
  check('…the menu too (its icon is the only image)', it.querySelectorAll('img').length === 1 && !it.querySelector('img[src="x"]') && fold(it.querySelector('.v-sn').textContent).indexOf('<img') === 0 && !w3.__pwnScope);
  const card3 = d3.querySelector('#cmd-sitrep .sitrep-needs');
  check('…and the Needs you heads', !!card3 && /in <img src=x/.test(fold(card3.querySelector('.pnl-h .hint').textContent)) && !card3.querySelector('.pnl-h img') && !w3.__pwnScope);
  dom3.window.close();
}

console.log(failures ? `\n${failures} failed` : '\nall ok');
process.exit(failures ? 1 : 0);
