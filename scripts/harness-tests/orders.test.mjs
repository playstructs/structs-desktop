// Orders, Hold ▾ and Activity (DESIGN §1 rule 7, §2 Orders / Order states /
// Hold, §8c Orders strip · budgets · Activity; boards B5 1–4b, K0 parts 14, 21).
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/orders.test.mjs
//
// The world is `?fixture=orders` (scripts/make_harness.sh): B5's Orders at
// 07:13 in the shapes P3-R landed (P3R_REPORT), by room (r24 B2): 14 Orders
// (Industry 7 · Military 5 · System 2; Keep me powered is Infuse's room rule),
// `on`, `hold` and `room` on each row, the strip `Industry 5 running · 1 holding ·
// 1 blocked by power · Military 5 running` (Cluster sign switched off, not held;
// System is counted in Health), `Signing 3 queued` (one is Build's retry), the
// agent's acts as revisions (undo/redo name the row's own rev), Activity's
// hour 06:13–07:13, and `orders-changed` carrying `{reason}` only.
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
  for (;;) { let v = null; try { v = fn(); } catch (e) { v = null; } if (v) return v; if (Date.now() - t0 > ms) return null; await new Promise((r) => setTimeout(r, 25)); }
}
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const fold = (s) => String(s || '').replace(/[\s ]+/g, ' ').trim();
const words = (n) => fold(n && n.textContent);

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
const calls = (w, cmd) => w.__HARNESS_CALLS__.filter((c) => c.cmd === cmd);
const key = (w, k, o = {}) => w.dispatchEvent(new w.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, o)));

// ══════════════════════════════════════════════════════════════════════════
// B5:1 — 14 Orders by room, one row each, and the strip
// ══════════════════════════════════════════════════════════════════════════
console.log('— Orders (B5:1)');
let dom = await load('?fixture=orders#/orders');
let w = dom.window, d = w.document;
await until(() => w.Command && d.querySelector('#cmd-native-orders [data-order]'), 20000);
let O = w.Orders, W = w.__HARNESS_ORDERS__;
const host = () => d.getElementById('cmd-native-orders');
const rowsEl = () => [...host().querySelectorAll('[data-order]')];
const rowOf = (id) => host().querySelector('[data-order="' + id + '"]');
const s2Of = (id) => words(rowOf(id) && rowOf(id).querySelector('.s2'));
const strip = () => d.getElementById('cmd-status');
const ordersSeg = () => words(strip().querySelector('[data-status="orders"] > span'));
const signingSeg = () => words(strip().querySelector('[data-status="signing"]'));
const stripResume = () => strip().querySelector('[data-act="resume-held"]');
const tabWords = () => [...d.querySelectorAll('#cmd-tabs [role="tab"]')].map((t) => t.textContent).join(' | ');
/* The strip's counts are what each room's rows draw (System is Health's): the one
 * check every frame makes. */
function countsMatch(tag) {
  const part = (room, word) => {
    const st = [...host().querySelectorAll('section.pnl[data-room="' + room + '"] [data-order]')].map((r) => r.getAttribute('data-state'));
    const n = (s) => st.filter((x) => x === s).length;
    return word + ' ' + n('running') + ' running' + (n('holding') ? ' · ' + n('holding') + ' holding' : '') + (n('blocked') ? ' · ' + n('blocked') + ' blocked by power' : '');
  };
  const want = part('industry', 'Industry') + ' · ' + part('military', 'Military');
  check(tag + ': the strip counts the rows (' + want + ')', ordersSeg() === want, ordersSeg());
}

check('Command draws Orders itself: no deck frame', !!host() && !host().classList.contains('hidden') && !d.getElementById('cmd-deck'));
check('tabs: the room filter, All 14 · Industry 7 · Military 5 · System 2 · Activity (r24 B2)',
  tabWords() === 'All 14 | Industry 7 | Military 5 | System 2 | Activity', tabWords());
check('desktop Orders use aligned semantic tables', host().querySelectorAll('table.ord-table').length === 3 && host().querySelectorAll('table.ord-table tbody tr').length === 14);
const orderSearch = host().querySelector('.ord-filters input');
const orderState = host().querySelector('.ord-filters select');
if (orderSearch && orderState) {
  orderSearch.value = 'North Ring'; orderSearch.dispatchEvent(new w.Event('input', { bubbles: true }));
  check('Order search includes scope and reports the matching count', host().querySelectorAll('.ord-table tbody tr:not([hidden])').length === 1 && words(host().querySelector('.ord-filter-count')) === '1 matching Orders');
  orderSearch.value = ''; orderSearch.dispatchEvent(new w.Event('input', { bubbles: true }));
  orderState.value = 'blocked'; orderState.dispatchEvent(new w.Event('change', { bubbles: true }));
  check('state filter isolates the blocked Order without changing native state', host().querySelectorAll('.ord-table tbody tr:not([hidden])').length === 1 && host().querySelector('.ord-table tbody tr:not([hidden])').getAttribute('data-order') === 'replicate');
  orderState.value = 'all'; orderState.dispatchEvent(new w.Event('change', { bubbles: true }));
}
check('three cards, one per room, read in tab order', [...host().querySelectorAll('section.pnl h2')].map(words).join(',') === 'Industry,Military,System');
check('…each room holds its Orders in band order', ['industry', 'military', 'system'].map((k) => [...host().querySelectorAll('section.pnl[data-room="' + k + '"] [data-order]')].map((r) => r.getAttribute('data-order')).join(',')).join(' / ')
  === 'harvest,build,infuse,sweep,replicate,cluster_work,cluster_sign / defend,response,raid,patrol,rebuild_losses / delegation,damage_control');
check('one row per Order: 14, drawn from the data (no count is fixed); no Keep me powered row', rowsEl().length === 14 && rowsEl().length === W.status().orders.length && !rowOf('keep_powered') && !/Keep me powered/.test(words(host())), String(rowsEl().length));
check('each row: a switch named by its Order · the name a link · a lower-case state pill',
  rowsEl().every((r) => {
    const sw = r.querySelector('.tog[role="switch"]');
    const pill = r.querySelector('.chips .pill.st');
    return sw && sw.getAttribute('tabindex') === '0' && /^(true|false)$/.test(sw.getAttribute('aria-checked'))
      && r.querySelector('.who > a.t') && words(r.querySelector('a.t')).indexOf(sw.getAttribute('aria-label')) === 0
      && pill && /^(running|holding|blocked by [a-z]+)$/.test(words(pill)) && sw.getAttribute('aria-describedby') === pill.id;
  }));
check('row words (§8c values): Response', s2Of('response') === '2-4410 · auto · 03:12 destroyed Kestrin\'s Battleship · spends charge · 12 acts in 6 h', s2Of('response'));
check('…Raid carries its mode in the scope', words(rowOf('raid').querySelector('a.t')) === 'Raid · Opportunist' && s2Of('raid') === '⌘1 Raiders · auto · spends charge · 4 acts in 6 h', s2Of('raid'));
check('…Build: its refusal in amber, then its forecast', s2Of('build') === '07:12 not sent · spends charge · 90 acts in 6 h' && !!rowOf('build').querySelector('.s2 .warn'), s2Of('build'));
check('…Damage control', s2Of('damage_control') === '04:12 · sensor feed reconnected', s2Of('damage_control'));
check('…a struct is named by its type, its id only in the title (§2e)', !/5-3187|5-40210/.test(words(host())) && !!rowOf('response').querySelector('.sref[title="5-3187"]'));
check('…a planet scope is an id that never breaks', !!rowOf('response').querySelector('.s2 .id'));
check('budget per hour, in the band\'s units: Harvest 120/400 proofs/h, Response 0/12 shots/h, Cluster sign 0/30 signs/h',
  words(rowOf('harvest').querySelector('.chip')) === '120/400proofs/h' && words(rowOf('response').querySelector('.chip')) === '0/12shots/h' && words(rowOf('cluster_sign').querySelector('.chip')) === '0/30signs/h');
check('Replicate: blocked by power, amber row and pill, no budget chip', rowOf('replicate').classList.contains('warn') && !!rowOf('replicate').querySelector('.pill.st.warn')
  && words(rowOf('replicate').querySelector('.pill')) === 'blocked by power' && !rowOf('replicate').querySelector('.chip'));
check('Cluster sign: switched off (on:false, no hold): pill holding, switch off, no write on it, no "held by"', words(rowOf('cluster_sign').querySelector('.pill')) === 'holding'
  && rowOf('cluster_sign').querySelector('[role=switch]').getAttribute('aria-checked') === 'false' && rowOf('cluster_sign').querySelector('[role=switch]').getAttribute('aria-disabled') === 'true'
  && s2Of('cluster_sign') === 'Orbital Hydro');
check('the six that spend charge say so, and only they', rowsEl().filter((r) => /spends charge/.test(words(r))).map((r) => r.getAttribute('data-order')).join(',') === 'build,defend,response,raid,patrol,rebuild_losses');
check('card battery lines (B5:1): Vesk · charge 5 of 5 · ⌘1 · 38 ready · 104 refilling',
  [...host().querySelectorAll('.ord-bat')].map(words).join(' | ') === 'Vesk · charge 5 of 5 | ⌘1 · 38 ready · 104 refilling');
check('strip: per room, System left to Health: Industry 5 running · 1 holding · 1 blocked by power · Military 5 running (amber)', ordersSeg() === 'Industry 5 running · 1 holding · 1 blocked by power · Military 5 running'
  && words(strip().querySelector('[data-status="orders"] .warn')) === '1 blocked by power'
  && [...strip().querySelectorAll('[data-status="orders"] [data-room]')].map((x) => x.getAttribute('data-room')).join(',') === 'industry,military'
  && !/System|Delegation|Damage/.test(words(strip().querySelector('[data-status="orders"]'))), ordersSeg());
countsMatch('B5:1');
check('strip: Signing 3 queued, no Resume while nothing is held', signingSeg() === 'Signing 3 queued' && !stripResume(), signingSeg());
const holdBtn = () => d.getElementById('cmd-hold');
check('the strip ends in Hold ▾: a live line button, a menu, named "Hold, menu"', !!holdBtn() && holdBtn().classList.contains('lb') && !holdBtn().hasAttribute('aria-disabled')
  && holdBtn().getAttribute('aria-haspopup') === 'menu' && holdBtn().getAttribute('aria-label') === 'Hold, menu' && words(holdBtn()) === 'Hold ▾'
  && strip().lastElementChild === holdBtn());
check('no section draws its own stop: no Hold, Stand down or Pause in the section', ![...host().querySelectorAll('button')].some((b) => /^(Hold|Stand down|Pause)/.test(words(b))));

// ── The Order Dossier opens through Dossier ────────────────────────────────
rowOf('patrol').querySelector('a.t').click();
const pane = d.getElementById('dossier-pane');
await until(() => pane.getAttribute('data-dossier') === 'ready' && pane.getAttribute('data-kind') === 'order' && /Patrol/.test(words(pane.querySelector('.dos-h'))), 8000);
check('a row\'s name opens its Order Dossier (B5:4 pane): Patrol · Order · Military · ⌘1 Raiders', words(pane.querySelector('.dos-h h2')) === 'Patrol'
  && words(pane.querySelector('.dos-h .xs.hint')) === 'Order · Military · ⌘1 Raiders', words(pane.querySelector('.dos-h')));
check('…vitals: running · 2/10 raids/h · 06:40 last act · set by AGENT 06:22', [...pane.querySelectorAll('.dos-v [role=listitem]')].map(words).join(' | ') === 'running | 2/10raids/h | 06:40last act | set byAGENT 06:22',
  [...pane.querySelectorAll('.dos-v [role=listitem]')].map(words).join(' | '));
check('…its bar leads Hold · Edit · Log (§5b), Hold live', [...pane.querySelectorAll('.vbar > .btn')].map(words).slice(0, 3).join(',') === 'Hold,Edit,Log'
  && !pane.querySelector('.vbar > .btn[data-verb="hold"]').classList.contains('na'));
check('…the row is selected while its Dossier is open', rowOf('patrol').classList.contains('sel'));

// ══════════════════════════════════════════════════════════════════════════
// B5:2 — Hold ▾ open on Stand down: the preview
// ══════════════════════════════════════════════════════════════════════════
console.log('— Hold ▾ (B5:2)');
holdBtn().click();
await tick();
const menu = () => d.querySelector('.cmd-hold[role="menu"]');
const items = () => [...menu().querySelectorAll('[role="menuitem"]')];
check('Hold ▾ opens a menu named "Hold" and says it is open', !!menu() && menu().getAttribute('aria-label') === 'Hold' && holdBtn().getAttribute('aria-expanded') === 'true');
check('items: Stand down · 6 Orders · Hold all Orders · 14 Shift Cmd H · ── · Pause signer · 3 queued (game window still signs)',
  items().map((b) => fold(b.firstChild.firstChild.textContent) + (b.querySelector('.hint') ? ' / ' + words(b.querySelector('.hint')) : '')).join(' | ') === 'Stand down · 6 Orders / Response no reply · Defend · guards not kept | Hold all Orders · 14 / 2-4410 undefended · Damage control off | Pause signer · 3 queued / game window still signs'
  && words(items()[1].querySelector('.v-keys')) === 'Shift Cmd H' && !!menu().querySelector('.sep[role=separator]'), items().map(words).join(' | '));
check('each preview line is its item\'s description', items().slice(0, 2).every((b) => { const h = d.getElementById(b.getAttribute('aria-describedby')); return h && b.contains(h) && h.classList.contains('hint'); }));
check('…the planet in Hold all\'s line is an id', !!items()[1].querySelector('.hint .id'));
check('focus on the first item, Stand down', d.activeElement === items()[0] && items()[0].classList.contains('on'));
const preview = () => rowsEl().filter((r) => /→ 0 acts/.test(s2Of(r.getAttribute('data-order')))).map((r) => r.getAttribute('data-order'));
check('while Stand down has focus, exactly its six rows preview going to 0', preview().join(',') === 'build,defend,response,raid,patrol,rebuild_losses', preview().join(','));
check('…a defender names what it gives up: Defend 18 → 0 · guards not kept; Response 12 → 0 · no reply',
  /spends charge · 18 → 0 acts in 6 h · guards not kept$/.test(s2Of('defend')) && /spends charge · 12 → 0 acts in 6 h · no reply$/.test(s2Of('response')), s2Of('defend') + ' / ' + s2Of('response'));
check('…the rows still run until Enter', rowsEl().filter((r) => r.getAttribute('data-state') === 'running').length === 12 && calls(w, 'mcp_orders_hold').length === 0);
key(w, 'ArrowDown');
menu().dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
await tick();
check('↓ moves to Hold all Orders', d.activeElement === items()[1] && items()[1].classList.contains('on'));
menu().dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
await tick();
check('↑ back to Stand down', d.activeElement === items()[0]);
key(w, 'Escape');
await tick();
check('Esc closes it and returns to Hold ▾; the Dossier stays; the preview ends', !menu() && d.activeElement === holdBtn() && holdBtn().getAttribute('aria-expanded') === 'false'
  && !!w.Command.dossier && preview().length === 0);

// ══════════════════════════════════════════════════════════════════════════
// B5:2r — Stand down holds exactly six; the toast; Resume 6
// ══════════════════════════════════════════════════════════════════════════
console.log('— Stand down (B5:2r)');
const before = Object.fromEntries(rowsEl().map((r) => [r.getAttribute('data-order'), r.getAttribute('data-state')]));
holdBtn().click();
await tick();
items()[0].click();
const toastEl = await until(() => d.querySelector('#tk-float [data-orders-toast]'), 5000);
await until(() => /Military 0 running · 5 holding/.test(ordersSeg()), 3000);
const holds = calls(w, 'mcp_orders_hold');
check('Stand down sends one hold, scope stand_down', holds.length === 1 && holds[0].args.scope === 'stand_down', JSON.stringify(holds.map((c) => c.args)));
const after = Object.fromEntries(rowsEl().map((r) => [r.getAttribute('data-order'), r.getAttribute('data-state')]));
const changed = Object.keys(after).filter((k) => after[k] !== before[k]);
check('exactly six Orders change, all to holding: Build, Defend, Response, Raid, Patrol, Rebuild losses',
  changed.join(',') === 'build,defend,response,raid,patrol,rebuild_losses' && changed.every((k) => after[k] === 'holding'), changed.join(','));
check('…the rest keep running (Replicate still blocked by power, Cluster sign still holding)', after.harvest === 'running' && after.damage_control === 'running' && after.replicate === 'blocked' && after.cluster_sign === 'holding');
check('the toast (K0 part 14): ✓ Stood down 6 Orders · until you resume · 1 queued write dropped (what our gate dropped)',
  words(toastEl.querySelector('[role="status"]')) === '✓Stood down 6 Orders · until you resume · 1 queued write dropped', words(toastEl.querySelector('[role="status"]')));
check('…its status is polite words only; the toast takes focus', toastEl.querySelector('[role="status"]').querySelectorAll('button').length === 0 && d.activeElement === toastEl && toastEl.getAttribute('tabindex') === '-1');
check('…it ends on its one inverse, Resume 6 (label only)', words(toastEl.querySelector('.btns button.lb')) === 'Resume 6' && toastEl.querySelectorAll('button').length === 1);
check('…then one .s2: Still running · Harvest · Infuse · Sweep · Cluster work · Delegation · Damage control',
  words(toastEl.querySelector('.s2')) === 'Still running · Harvest · Infuse · Sweep · Cluster work · Delegation · Damage control', words(toastEl.querySelector('.s2')));
check('strip: Industry 4 running · 2 holding · 1 blocked by power · Military 0 running · 5 holding + Resume 6', ordersSeg() === 'Industry 4 running · 2 holding · 1 blocked by power · Military 0 running · 5 holding' && words(stripResume()) === 'Resume 6', ordersSeg());
countsMatch('B5:2r');
check('strip: Signing 2 queued (holding drops Build\'s queued retry)', signingSeg() === 'Signing 2 queued', signingSeg());
check('a held row (its `hold`) says who held it, and that it spends nothing now', s2Of('defend') === 'held by YOU 07:13 · 0 acts in 6 h' && rowOf('defend').querySelector('[role=switch]').getAttribute('aria-checked') === 'false'
  && !rowOf('defend').querySelector('[role=switch]').hasAttribute('aria-disabled') && !!O.find('defend').hold, s2Of('defend'));
check('…Cluster sign, off before the hold, still reads its scope', s2Of('cluster_sign') === 'Orbital Hydro');

// ══════════════════════════════════════════════════════════════════════════
// B5:3 — Response alone: Resume n counts what is still held
// ══════════════════════════════════════════════════════════════════════════
console.log('— Resume n (B5:3)');
rowOf('response').querySelector('a.t').click();
await until(() => pane.getAttribute('data-dossier') === 'ready' && words(pane.querySelector('.dos-h h2')) === 'Response', 8000);
check('Response\'s Dossier: Order · Military · 2-4410 · auto, holding, its slot reads Resume', words(pane.querySelector('.dos-h .xs.hint')) === 'Order · Military · 2-4410 · auto'
  && words(pane.querySelector('.dos-v .pill.st')) === 'holding' && words(pane.querySelector('.vbar > .btn')) === 'Resume', words(pane.querySelector('.dos-h')));
pane.querySelector('.vbar > .btn[data-verb="resume"]').click();
const res3 = await until(() => pane.querySelector('p.res[data-result="resume"]'), 5000);
check('Resume signs nothing: one mcp_orders_resume for Response alone', calls(w, 'mcp_orders_resume').length === 1 && JSON.stringify(calls(w, 'mcp_orders_resume')[0].args) === '{"ids":["response"]}');
check('the result under its vitals: ✓ Resumed Order Response + Undo, focused', !!res3 && words(res3.querySelector('[role=status]')) === '✓Resumed Order Response'
  && words(res3.querySelector('button.lb')) === 'Undo' && res3.querySelector('button.lb').getAttribute('aria-label') === 'Undo, resumed Response'
  && res3.previousElementSibling && res3.previousElementSibling.classList.contains('dos-v') && d.activeElement === res3);
check('…the Dossier re-read: running, its slot reads Hold again', words(pane.querySelector('.dos-v .pill.st')) === 'running' && words(pane.querySelector('.vbar > .btn')) === 'Hold');
await until(() => words(stripResume()) === 'Resume 5', 3000);
check('the strip\'s Resume 6 becomes Resume 5', words(stripResume()) === 'Resume 5' && ordersSeg() === 'Industry 4 running · 2 holding · 1 blocked by power · Military 1 running · 4 holding', words(stripResume()) + ' / ' + ordersSeg());
check('…and so does the stood-down toast\'s Resume', words(d.querySelector('#tk-float [data-orders-toast] [data-act="resume-held"]')) === 'Resume 5');
check('…the row: resumed by YOU 07:13 · spends charge · 12 acts in 6 h', s2Of('response') === 'resumed by YOU 07:13 · spends charge · 12 acts in 6 h', s2Of('response'));
countsMatch('B5:3');
// A row's switch: Space on Raid resumes it alone.
const raidSw = rowOf('raid').querySelector('[role=switch]');
raidSw.dispatchEvent(new w.KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
await until(() => words(stripResume()) === 'Resume 4', 3000);
check('Space on a row\'s switch resumes that Order alone: Resume 4', words(stripResume()) === 'Resume 4' && rowOf('raid').getAttribute('data-state') === 'running'
  && JSON.stringify(calls(w, 'mcp_orders_resume')[1].args) === '{"ids":["raid"]}');
check('…Space on the row\'s link does nothing', (() => { const n = calls(w, 'mcp_orders_resume').length; rowOf('patrol').querySelector('a.t').dispatchEvent(new w.KeyboardEvent('keydown', { key: ' ', bubbles: true })); return calls(w, 'mcp_orders_resume').length === n; })());
stripResume().click();
await until(() => !stripResume(), 3000);
const lastResume = calls(w, 'mcp_orders_resume').slice(-1)[0];
check('Resume 4 resumes exactly the four still held', JSON.stringify((lastResume.args.ids || []).slice().sort()) === JSON.stringify(['build', 'defend', 'patrol', 'rebuild_losses']), JSON.stringify(lastResume.args));
check('…back to Industry 5 running · 1 holding · 1 blocked by power · Military 5 running, no Resume', ordersSeg() === 'Industry 5 running · 1 holding · 1 blocked by power · Military 5 running' && !stripResume(), ordersSeg());
const t4 = d.querySelector('#tk-float [data-orders-toast]');
check('…its toast: ✓ Resumed 4 Orders + Undo', words(t4.querySelector('[role=status]')) === '✓Resumed 4 Orders' && words(t4.querySelector('button')) === 'Undo');
countsMatch('resumed');

// ══════════════════════════════════════════════════════════════════════════
// Hold all, ⇧⌘H
// ══════════════════════════════════════════════════════════════════════════
console.log('— Hold all · ⇧⌘H');
holdBtn().click();
await tick();
items()[1].click();
await until(() => /Industry 0 running · 7 holding/.test(ordersSeg()), 3000);
check('Hold all Orders holds every Order: scope all', calls(w, 'mcp_orders_hold').slice(-1)[0].args.scope === 'all' && ordersSeg() === 'Industry 0 running · 7 holding · Military 0 running · 5 holding', ordersSeg());
const tAll = d.querySelector('#tk-float [data-orders-toast]');
check('…✓ Held 14 Orders · until you resume + Resume all; no "Still running" line', words(tAll.querySelector('[role=status]')) === '✓Held 14 Orders · until you resume'
  && words(tAll.querySelector('button')) === 'Resume all' && !tAll.querySelector('.s2'), words(tAll));
check('…the strip: Resume all', words(stripResume()) === 'Resume all');
countsMatch('held all');
key(w, 'H', { metaKey: true, shiftKey: true });
await until(() => /Industry 5 running/.test(ordersSeg()), 3000);
check('⇧⌘H while everything is held resumes it: Industry 5 running · 1 holding · 1 blocked by power · Military 5 running (Cluster sign still off, Replicate blocked)',
  ordersSeg() === 'Industry 5 running · 1 holding · 1 blocked by power · Military 5 running' && rowOf('cluster_sign').getAttribute('data-state') === 'holding' && rowOf('cluster_sign').hasAttribute('data-off') && rowOf('replicate').getAttribute('data-state') === 'blocked', ordersSeg());
const nHold = calls(w, 'mcp_orders_hold').length;
key(w, 'h', { ctrlKey: true, shiftKey: true });
await until(() => /Industry 0 running · 7 holding/.test(ordersSeg()), 3000);
check('⇧⌘H (Ctrl Shift H) holds all at once', calls(w, 'mcp_orders_hold').length === nHold + 1 && calls(w, 'mcp_orders_hold').slice(-1)[0].args.scope === 'all');
d.querySelector('#tk-float [data-orders-toast] button').click();
await until(() => /Industry 5 running/.test(ordersSeg()), 3000);
check('the toast\'s Resume all resumes them', ordersSeg() === 'Industry 5 running · 1 holding · 1 blocked by power · Military 5 running' && !stripResume());
countsMatch('resumed all');

// ══════════════════════════════════════════════════════════════════════════
// Pause signer
// ══════════════════════════════════════════════════════════════════════════
console.log('— Pause signer');
holdBtn().click();
await tick();
items()[2].click();
await until(() => /paused/.test(signingSeg()), 3000);
check('Pause signer: mcp_signer_pause {paused:true}', JSON.stringify(calls(w, 'mcp_signer_pause').slice(-1)[0].args) === '{"paused":true}');
// Stand down dropped Build's retry: 2 writes wait now.
check('…strip: Signing paused · 2 wait + Resume signer', signingSeg() === 'Signing paused · 2 waitResume signer'
  && words(strip().querySelector('[data-status="signing"] button.lb')) === 'Resume signer', signingSeg());
const tP = d.querySelector('#tk-float [data-orders-toast]');
check('…✓ Paused signer · 2 wait + Resume signer; it says the game window still signs', words(tP.querySelector('[role=status]')) === '✓Paused signer · 2 wait' && words(tP.querySelector('button')) === 'Resume signer'
  && words(tP.querySelector('.s2')) === 'game window still signs');
check('…the Orders keep their state: a paused signer holds no Order', ordersSeg() === 'Industry 5 running · 1 holding · 1 blocked by power · Military 5 running');
holdBtn().click();
await tick();
check('…the menu\'s slot now reads Resume signer · 2 wait', words(items()[2]) === 'Resume signer · 2 wait');
key(w, 'Escape');
strip().querySelector('[data-status="signing"] button.lb').click();
await until(() => signingSeg() === 'Signing 2 queued', 3000);
check('Resume signer from the strip: {paused:false}, Signing 2 queued', JSON.stringify(calls(w, 'mcp_signer_pause').slice(-1)[0].args) === '{"paused":false}' && signingSeg() === 'Signing 2 queued');

// ══════════════════════════════════════════════════════════════════════════
// orders-changed: the event redraws rows and strip together; escaping
// ══════════════════════════════════════════════════════════════════════════
console.log('— orders-changed {reason} · feed-line inverses · escaping');
// Rust's event names only a reason; the page re-reads mcp_orders_status.
const harvest = W.row('harvest');
harvest.state = 'blocked'; harvest.blocked_by = 'charge';
W.rows.push({ id: 'evil', name: '<img src=x onerror="window.__PWN__=1">', group: 'Economy', room: 'industry', scope: '<b>x</b>', state: 'running', on: true, budget: { used: 0, limit: 1, unit: '<i>u</i>' },
  last_act: { t_ms: W.NOW, words: '<script>window.__PWN__=2</script>' }, set_by: { actor: 'YOU', at_ms: 0 }, spends_charge: false });
const reads = calls(w, 'mcp_orders_status').length;
w.__HARNESS_EMIT__('orders-changed', { reason: 'config' });
await until(() => rowOf('evil'), 3000);
check('orders-changed {reason} re-reads mcp_orders_status and redraws the rows', calls(w, 'mcp_orders_status').length > reads
  && rowOf('harvest').getAttribute('data-state') === 'blocked' && words(rowOf('harvest').querySelector('.pill')) === 'blocked by charge');
check('…the strip names no one cause when two differ: 2 blocked', ordersSeg() === 'Industry 5 running · 1 holding · 2 blocked · Military 5 running', ordersSeg());
check('…tab counts follow: All 15 · Industry 8', /^All 15 \| Industry 8 \| Military 5/.test(tabWords()), tabWords());
check('an Order\'s name, scope and words are text, never markup', !host().querySelector('img[src="x"], script') && !rowOf('evil').querySelector('img, b, script, .chip i') && w.__PWN__ === undefined
  && words(rowOf('evil').querySelector('a.t')) === '<img src=x onerror="window.__PWN__=1">');
check('…set_by at 0 prints no time', rowOf('evil').getAttribute('data-set-by') === 'YOU');
W.rows.pop();
harvest.state = 'running'; delete harvest.blocked_by;
w.__HARNESS_EMIT__('orders-changed', { reason: 'config' });
await until(() => !rowOf('evil'), 3000);
check('…and again when it changes back', !rowOf('evil') && rowOf('harvest').getAttribute('data-state') === 'running');
// A feed line's Orders inverse (P3R §6) goes to Orders' own commands, never mcp_struct_act.
const lineNode = (inv) => w.FeedLine.node({ id: 'x-' + inv.act, t_ms: W.NOW, actor: 'YOU', words: 'test', inverse: inv });
const press = async (inv, cmd) => { const n0 = calls(w, cmd).length; lineNode(inv).querySelector('.ctl button.lb').click(); await until(() => calls(w, cmd).length > n0, 3000); return calls(w, cmd).slice(-1)[0]; };
let c = await press({ label: 'Pause signer', act: 'signer_pause', args: { paused: true } }, 'mcp_signer_pause');
check('signer_pause from a feed line → mcp_signer_pause {paused:true}', c && c.args.paused === true);
c = await press({ label: 'Resume signer', act: 'signer_pause', args: { paused: false } }, 'mcp_signer_pause');
check('…and back {paused:false}', c && c.args.paused === false);
c = await press({ label: 'Undo', act: 'orders_hold', args: { scope: { ids: ['sweep'] } } }, 'mcp_orders_hold');
await until(() => rowOf('sweep').getAttribute('data-state') === 'holding', 3000);
check('orders_hold from a feed line → mcp_orders_hold {scope:{ids:[sweep]}}', c && JSON.stringify(c.args.scope) === '{"ids":["sweep"]}' && s2Of('sweep') === 'held by YOU 07:13');
c = await press({ label: 'Resume 1', act: 'orders_resume', args: { ids: ['sweep'] } }, 'mcp_orders_resume');
await until(() => rowOf('sweep').getAttribute('data-state') === 'running', 3000);
check('orders_resume from a feed line → mcp_orders_resume {ids:[sweep]}', c && JSON.stringify(c.args.ids) === '["sweep"]');
check('…none of them went to mcp_struct_act', calls(w, 'mcp_struct_act').length === 0);
check('no page errors', w.__HARNESS_ERRORS__.length === 0, w.__HARNESS_ERRORS__.join(' | '));
w.close();

// ══════════════════════════════════════════════════════════════════════════
// B5:4 — Activity: the actor filter, the agent's acts, the yield table
// ══════════════════════════════════════════════════════════════════════════
console.log('— Activity (B5:4, K0 part 21)');
dom = await load('?fixture=orders#/orders/activity');
w = dom.window; d = w.document;
await until(() => d.querySelector('#cmd-native-orders .ord-act .feed [data-rev]'), 20000);
O = w.Orders; W = w.__HARNESS_ORDERS__;
const act = () => d.querySelector('.ord-act');
const lines = () => [...act().querySelectorAll('.feed > .fl')];
const lineOf = (t) => lines().filter((l) => words(l.querySelector('.tm')) === t)[0];
const by = () => [...act().querySelectorAll('[role="radiogroup"] [role="radio"]')];
check('the Activity tab is selected', words(d.querySelector('#cmd-tabs [aria-selected="true"]')) === 'Activity');
check('By (K0 part 21): All 176 · You 0 · Agent 5 · Order 166 · Guild 4 · Them 0 · Registry 1',
  by().map(words).join(' · ') === 'All 176 · You 0 · Agent 5 · Order 166 · Guild 4 · Them 0 · Registry 1', by().map(words).join(' · '));
check('…a radiogroup labelled By, .seg.xs, Agent checked (Orders / Activity · Agent)', act().querySelector('[role=radiogroup]').classList.contains('xs')
  && words(d.getElementById(act().querySelector('[role=radiogroup]').getAttribute('aria-labelledby'))) === 'By'
  && by().filter((b) => b.getAttribute('aria-checked') === 'true').map(words).join() === 'Agent 5');
check('H2: Agent · 06:13–07:13 · 5 acts, its window Last hour ▾', words(act().querySelector('h2')) === 'Agent · 06:13–07:13 · 5 acts' && words(act().querySelector('.pnl-h .pick')) === 'Last hour ▾', words(act().querySelector('h2')));
check('the agent\'s five acts, newest first', lines().map((l) => words(l.querySelector('.tm'))).join(',') === '06:52,06:45,06:38,06:30,06:22');
check('…the night\'s 03:15 act is outside the hour', !lineOf('03:15'));
check('…each AGENT line ends with its value since (06:22 Net −250 α in amber)', words(lineOf('06:52').querySelector('.fl-w')) === 'AGENT raised Order Response budget 8 → 12 shots/h · local · 0 shots · 0 α'
  && words(lineOf('06:22').querySelector('.fl-w .warn')) === 'Net −250 α since 06:22', words(lineOf('06:52')));
check('…an Order is its ref (no door): Patrol is a link', !!lineOf('06:22').querySelector('a.ref') && words(lineOf('06:22').querySelector('a.ref')) === 'Patrol' && !lineOf('06:22').querySelector('a.door'));
const undo52 = () => lineOf('06:52').querySelector('.ctl > button.lb');
check('…each config act ends on Undo, named by its line', words(undo52()) === 'Undo' && undo52().getAttribute('aria-label') === 'Undo AGENT 06:52, raised Order Response budget 8 → 12 shots/h');
check('…the 06:30 post keeps its own inverse, Undo (Remove for everyone), Room › under its ⋯', words(lineOf('06:30').querySelector('.ctl > button.lb:last-child')) === 'Undo (Remove for everyone)'
  && !!lineOf('06:30').querySelector('.ctl button.door.more'));
check('focus lands on the newest agent act\'s Undo (06:52)', d.activeElement === undo52());
check('the log is named by its window', act().querySelector('.feed').getAttribute('role') === 'log' && act().querySelector('.feed').getAttribute('aria-label') === 'Agent · 06:13–07:13');
// The inspector exposes original records, preserving Undo independently.
O._state.act.revs.find(r => String(r.rev) === '44').changes = [{path:'budget',from:8,to:12}];
lineOf('06:52').querySelector('.ord-record').click();
let inspected = act().querySelector('.ord-record-panel');
check('record inspector keeps exact source data and receives focus', !!inspected.querySelector('pre') && /raised Order Response/.test(inspected.textContent) && d.activeElement === inspected);
check('exact revision exposes recorded before and after values', /budget/.test(inspected.querySelector('tbody').textContent) && /8/.test(inspected.querySelector('tbody').textContent) && /12/.test(inspected.querySelector('tbody').textContent));
check('record inspect does not remove the original Undo action', !!undo52());
inspected.querySelector('button').click();
check('closing inspector restores record-button focus', !act().querySelector('.ord-record-panel') && d.activeElement === lineOf('06:52').querySelector('.ord-record'));
const originalLines = O._state.act.lines;
O._state.act.lines = [{id:'test-no-link',subject:{kind:'struct',id:'5-123'},block:12345,actor:'AGENT',words:'<unsafe-record>',t_ms:O._state.act.to,more:{code:42,words:'<unsafe-refusal>',request_id:'armada-test-correlation'}}];
O.setBy('AGENT');
act().querySelector('[data-line="test-no-link"] .ord-record').click();
inspected = act().querySelector('.ord-record-panel');
check('no revision is inferred without an explicit reference', /No exact revision link/.test(inspected.textContent));
check('refusal details are safe text', inspected.textContent.includes('<unsafe-refusal>') && !inspected.querySelector('unsafe-refusal'));
const originalLookup=w.LabLookup;let lookupTarget;
w.LabLookup={open:(id,origin)=>{lookupTarget={id,origin};}};
inspected.querySelector('.ord-record-lookup').click();
check('activity lookup carries only the exact recorded subject and event context',JSON.stringify(lookupTarget)===JSON.stringify({id:'5-123',origin:{id:'test-no-link',block:12345}}));
w.LabLookup=originalLookup;

O._state.act.lines.push(
  {id:'request-start',actor:'YOU',words:'<request started>',t_ms:O._state.act.to-1000,more:{request_id:'armada-test-correlation'}},
  {id:'near-match',actor:'AGENT',words:'Unrelated',t_ms:O._state.act.to-500,more:{request_id:'armada-test-correlation-extra'}}
);
O.setBy('AGENT');
inspected=act().querySelector('.ord-record-panel');
let related=[...inspected.querySelectorAll('.ord-request-trace button')];
check('request trace matches exact IDs across actor filters in time order',related.length===2 && related[0].textContent==='<request started>' && related[1].getAttribute('aria-current')==='true');
check('request trace discloses loaded-history limit and safely renders record text',inspected.textContent.includes('do not prove completion') && !inspected.querySelector('request'));
related[0].click();
inspected=act().querySelector('.ord-record-panel');
check('related record opens original source and receives keyboard focus',inspected.querySelector('pre').textContent.includes('request-start') && d.activeElement===inspected);
O._state.act.lines=O._state.act.lines.slice(0,1);
inspected.querySelector('button').click();
const savedGo = w.Command.go; let activityRoute;
w.Command.go = (...args) => { activityRoute = args; };
O.findActivity('armada-test-correlation');
check('batch Activity entry uses an exact request ID and opens Lab', activityRoute.join('/')==='lab/activity' && lines().length===1 && lines()[0].getAttribute('data-line')==='test-no-link');
w.Command.go = savedGo;
O._state.act.query = '';
O._state.act.lines = originalLines; O.setBy('AGENT');
// The filter.
by()[3].click();
await tick();
check('Order: 166 lines, and a second row splits them: Harvest 120 · Build 37 · Cluster work 7 · Patrol 2', lines().length === 166
  && [...act().querySelectorAll('[role=group] button')].map(words).join(' · ') === 'Harvest 120 · Build 37 · Cluster work 7 · Patrol 2' && words(act().querySelector('h2')) === 'Order · 06:13–07:13 · 166 acts');
act().querySelector('[data-pick="Patrol"]').click();
await tick();
check('…pressing Patrol filters to its 2', lines().length === 2 && act().querySelector('[data-pick="Patrol"]').getAttribute('aria-pressed') === 'true' && lines().every((l) => /ORDER Patrol/.test(words(l))));
act().querySelector('[data-pick="Patrol"]').click();
await tick();
by()[3].dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
await tick();
check('→ moves the filter: Guild 4, focus with it', lines().length === 4 && d.activeElement === act().querySelector('[data-by="GUILD"]') && lines().every((l) => l.getAttribute('data-actor') === 'GUILD'));
by()[0].click();
await tick();
check('All: 176 lines', lines().length === 176 && words(act().querySelector('h2')) === 'All · 06:13–07:13 · 176 acts');
check('…the filter is remembered', w.localStorage.getItem('structs.orders.by') === '"ALL"');
by()[2].click();
await tick();
// Activity query intersects the actor selection and retains focus.
let activitySearch = act().querySelector('input[type=search]');
activitySearch.focus(); activitySearch.value = 'raised Order Response';
activitySearch.dispatchEvent(new w.Event('input', { bubbles:true }));
check('activity search narrows the selected actor by message', lines().length === 1 && /raised Order Response/.test(words(lines()[0])));
check('search keeps keyboard focus during redraw', d.activeElement === act().querySelector('input[type=search]'));
activitySearch = act().querySelector('input[type=search]');
activitySearch.value = '<no matching activity>'; activitySearch.dispatchEvent(new w.Event('input',{bubbles:true}));
check('unmatched activity has an explicit empty state', lines().length === 0 && /No activity matches/.test(act().textContent));
activitySearch = act().querySelector('input[type=search]');
activitySearch.value = ''; activitySearch.dispatchEvent(new w.Event('input',{bubbles:true}));
check('clearing activity search restores actor results', lines().length === 5);
const readInvoke = w.__TAURI__.core.invoke;
w.__TAURI__.core.invoke = (cmd,args) => cmd === 'mcp_orders_history' ? Promise.reject(new Error('offline')) : readInvoke(cmd,args);
await O.readActivity();
check('missing revision history is visibly distinguished from no revisions', /Revision history unavailable/.test(act().textContent) && !!act().querySelector('.ord-activity-note button'));
w.__TAURI__.core.invoke = readInvoke;
await O.readActivity();
check('successful reread removes the unavailable notice', !/Revision history unavailable/.test(act().textContent));
// The yield table.
const yt = d.querySelector('.ord-yield table');
const yrows = () => [...d.querySelectorAll('.ord-yield tbody tr')];
check('the yield table: seven named columns, sorted by Yield descending', [...yt.querySelectorAll('thead th')].map(words).join(',') === 'Order,Signed,Refused,Won,Cost,Yield,Budget'
  && yt.querySelector('th[aria-sort="descending"]') && words(yt.querySelector('th[aria-sort]')) === 'Yield' && yt.getAttribute('aria-label') === 'Orders, last hour');
check('…Build · Harvest · Cluster work · Patrol', yrows().map((r) => words(r.cells[0])).join(',') === 'Build,Harvest,Cluster work,Patrol');
check('…Build 37 · 1 · 1 Extractor · 600 α · 38 tx · 37 × 1 charge · 15.8 α/tx 16.2 α/charge · 38/60 signed/h',
  [...yrows()[0].cells].map(words).join(' | ') === 'Build | 37 | 1 | 1 Extractor · 600 α | 38 tx · 37 × 1 charge | 15.8 α/tx16.2 α/charge | 38/60 signed/h', [...yrows()[0].cells].map(words).join(' | '));
check('…Cluster work: 1 mine for Ilse · bounty 14 α', words(yrows()[2].cells[3]) === '1 mine for Ilse · bounty 14 α', words(yrows()[2].cells[3]));
check('…Patrol: what was lost on a second line, priced; −125 α/tx and −42 α/charge in amber', words(yrows()[3].cells[3]) === '1 PDC · 350 αlost 2 Starfighters · −600 α'
  && words(yrows()[3].cells[5]) === '−125 α/tx−42 α/charge' && yrows()[3].cells[5].querySelectorAll('.warn').length === 2, words(yrows()[3].cells[5]));
check('…Total · 166 · 1 · 1,374 α lost −600 α · 167 tx · 4.6 α/tx, Budget blank', [...yt.querySelectorAll('tfoot tr > *')].map(words).join(' | ') === 'Total | 166 | 1 | 1,374 αlost −600 α | 167 tx | 4.6 α/tx | ', [...yt.querySelectorAll('tfoot tr > *')].map(words).join(' | '));
check('…10 idle Orders › (14 − 4 drawn)', words(d.querySelector('.ord-yield .pnl-h a.door')) === '10 idle Orders ›');

// ══════════════════════════════════════════════════════════════════════════
// B5:4b — Undo on AGENT 06:52, then Redo (⇧⌘Z)
// ══════════════════════════════════════════════════════════════════════════
console.log('— Undo / Redo (B5:4b, 4a)');
undo52().click();
const r4b = await until(() => act().querySelector('.ord-res p.res[data-result="undo"]'), 5000);
check('Undo reverts its revision: mcp_orders_revert {rev:44}', JSON.stringify(calls(w, 'mcp_orders_revert').map((c) => c.args)) === '[{"rev":44}]');
check('the result: ✓ Order Response budget 12 → 8 shots/h · AGENT 06:52 undone', !!r4b && words(r4b.querySelector('[role=status]')) === '✓Order Response budget 12 → 8 shots/h · AGENT 06:52 undone', r4b && words(r4b));
const redoBtn = () => r4b.querySelector('button.lb');
check('…its own inverse, Redo (⇧⌘Z), named by what it does', words(redoBtn()) === 'Redo' && redoBtn().getAttribute('aria-keyshortcuts') === 'Shift+Meta+Z'
  && redoBtn().getAttribute('aria-label') === 'Redo AGENT 06:52, raised Order Response budget 8 → 12 shots/h');
check('…the result line takes focus; its status holds words only', d.activeElement === r4b && r4b.getAttribute('tabindex') === '-1' && !r4b.querySelector('[role=status] button'));
await until(() => /undone/.test(words(lineOf('06:52'))), 3000);
check('the 06:52 line keeps its words and value and ends: undone 07:13 by YOU, no inverse button', words(lineOf('06:52').querySelector('.fl-w')) === 'AGENT raised Order Response budget 8 → 12 shots/h · local · 0 shots · 0 α · undone 07:13 by YOU'
  && !lineOf('06:52').querySelector('button.lb'), words(lineOf('06:52')));
check('Response\'s budget is 8 again (the Order changed)', O.find('response').budget.limit === 8);
const pane4 = d.getElementById('dossier-pane');
await until(() => pane4.getAttribute('data-dossier') === 'ready' && words(pane4.querySelector('.dos-h h2')) === 'Response', 5000);
check('…Response\'s Dossier opens beside it: 0/8 shots/h, set by YOU', /0\/8shots\/h/.test([...pane4.querySelectorAll('.dos-v [role=listitem]')].map(words).join('|'))
  && /set byYOU/.test(words(pane4.querySelector('.dos-v'))), words(pane4.querySelector('.dos-v')));
check('…focus stays on the result', d.activeElement === r4b);
key(w, 'z', { metaKey: true, shiftKey: true });
const r4r = await until(() => act().querySelector('.ord-res p.res[data-result="redo"]'), 5000);
check('⇧⌘Z redoes it: mcp_orders_redo with the undo\'s own rev (45)', JSON.stringify(calls(w, 'mcp_orders_redo').map((c) => c.args)) === '[{"rev":45}]');
check('…✓ Order Response budget 8 → 12 shots/h · AGENT 06:52 redone + Undo', !!r4r && words(r4r.querySelector('[role=status]')) === '✓Order Response budget 8 → 12 shots/h · AGENT 06:52 redone'
  && words(r4r.querySelector('button.lb')) === 'Undo', r4r && words(r4r));
await until(() => !/undone/.test(words(lineOf('06:52'))), 3000);
check('…the 06:52 line no longer reads undone; Response 12 (its Undo now lives on the redo)', !/undone/.test(words(lineOf('06:52'))) && O.find('response').budget.limit === 12);
r4r.querySelector('button.lb').click();
await until(() => calls(w, 'mcp_orders_revert').length === 2 && O.find('response').budget.limit === 8, 3000);
await until(() => /undone/.test(words(lineOf('06:52'))), 3000);
check('the redo\'s Undo reverts it again (rev 46), named by that act; the 06:52 line reads undone again', JSON.stringify(calls(w, 'mcp_orders_revert')[1].args) === '{"rev":46}' && O.find('response').budget.limit === 8
  && /undone 07:13 by YOU$/.test(words(lineOf('06:52').querySelector('.fl-w')))
  && r4r.querySelector('button.lb').getAttribute('aria-label') === 'Undo AGENT 06:52, raised Order Response budget 8 → 12 shots/h');
// B5:4a — Undo on the 06:22 Patrol act removes the Order, not the hour.
lineOf('06:22').querySelector('.ctl > button.lb').click();
const r4a = await until(() => { const p = act().querySelector('.ord-res p.res'); return p && /Patrol removed/.test(words(p)) ? p : null; }, 5000);
check('B5:4a: ✓ Patrol removed · its 2 raids stay in the record · AGENT 06:22 undone + Redo', !!r4a && words(r4a) === '✓Patrol removed · its 2 raids stay in the record · AGENT 06:22 undone Redo', r4a && words(r4a));
await until(() => /^All 13/.test(tabWords()), 3000);
check('…13 Orders: All 13 · Industry 7 · Military 4', /^All 13 \| Industry 7 \| Military 4/.test(tabWords()), tabWords());
check('…strip: Industry 5 running · 1 holding · 1 blocked by power · Military 4 running', words(d.querySelector('#cmd-status [data-status="orders"] > span')) === 'Industry 5 running · 1 holding · 1 blocked by power · Military 4 running');
check('…the hour keeps what Patrol signed: its yield row stays, 10 idle Orders › (13 − 3)', [...d.querySelectorAll('.ord-yield tbody tr')].map((r) => words(r.cells[0])).join(',') === 'Build,Harvest,Cluster work,Patrol'
  && words(d.querySelector('.ord-yield .pnl-h a.door')) === '10 idle Orders ›');
r4a.querySelector('button.lb').click();
await until(() => /^All 14/.test(tabWords()), 3000);
check('Redo brings Patrol back: All 14', /^All 14 \| Industry 7 \| Military 5/.test(tabWords()) && !!O.find('patrol'));
check('no page errors', w.__HARNESS_ERRORS__.length === 0, w.__HARNESS_ERRORS__.join(' | '));
w.close();

// ══════════════════════════════════════════════════════════════════════════
// r24 B2 — CANON "Orders by room" at 07:13: the strip and each room's band
// ══════════════════════════════════════════════════════════════════════════
console.log('— Orders by room (CANON; M1 frame 4, I1)');
dom = await load('?fixture=orders&canon=1#/orders');
w = dom.window; d = w.document;
await until(() => w.Command && d.querySelector('#cmd-native-orders [data-order]'), 20000);
O = w.Orders; W = w.__HARNESS_ORDERS__;
check('the strip prints CANON: Industry 6 running · 1 blocked by power · Military 4 running · 1 holding',
  ordersSeg() === 'Industry 6 running · 1 blocked by power · Military 4 running · 1 holding', ordersSeg());
check('…System\'s two are not on the strip (Health counts them)', !/System/.test(words(strip().querySelector('[data-status="orders"]'))));
{
  // r24 S3: the whole strip, segment by segment, as N1:1 reads it.
  const host = d.createElement('footer');
  O.strip(host, { hashing: '12.4 MH/s' });
  const segs = [...host.children].map((n) => words(n)).filter(Boolean);
  check('Orders.strip draws `Industry … · Military … · Signing 3 queued · Work 12.4 MH/s · Hold ▾` (r24 S3; Work, never Hashing)',
    segs.join(' · ') === 'Industry 6 running · 1 blocked by power · Military 4 running · 1 holding · Signing 3 queued · Work 12.4 MH/s · Hold ▾' && !/Hashing/.test(host.textContent),
    segs.join(' · '));
  check('…each room\'s words in its own segment (data-room), System none', [...host.querySelectorAll('[data-room]')].map((n) => n.getAttribute('data-room')).join(',') === 'industry,military');
}
check('Orders.counts(room) per room: 6/0/1 · 4/1/0 · 2/0/0', ['industry', 'military', 'system'].map((r) => { const c = O.counts(r); return [c.running, c.holding, c.blocked].join('/'); }).join(' · ') === '6/0/1 · 4/1/0 · 2/0/0');
const bands = {};
['industry', 'military', 'system'].forEach((r) => { bands[r] = d.createElement('div'); d.body.appendChild(bands[r]); O.band(bands[r], r); });
const bandRows = (r) => [...bands[r].querySelectorAll('[data-order]')];
const bandRow = (r, id) => bands[r].querySelector('[data-order="' + id + '"]');
check('Industry band: its 7 Orders, one line each, in band order', bandRows('industry').map((x) => x.getAttribute('data-order')).join(',') === 'harvest,build,infuse,sweep,replicate,cluster_work,cluster_sign');
check('Military band: its 5 Orders', bandRows('military').map((x) => x.getAttribute('data-order')).join(',') === 'defend,response,raid,patrol,rebuild_losses');
check('System band: its 2', bandRows('system').length === 2);
check('…each band is a region named by its room', bands.military.getAttribute('role') === 'region' && bands.military.getAttribute('aria-label') === 'Military Orders');
check('…the band never shows fewer Orders than the strip counts', bandRows('industry').length >= 7 && bandRows('military').length >= 5);
const psw = bandRow('military', 'patrol').querySelector('[role=switch]');
check('held Patrol: its switch says it, `Patrol, on, held until you resume`, on, drawn held', psw.getAttribute('aria-label') === 'Patrol, on, held until you resume'
  && psw.getAttribute('aria-checked') === 'true' && psw.classList.contains('held'), psw.getAttribute('aria-label'));
check('…its state pill holding, its line held by YOU 06:31 · until you resume, and Resume in its own column',
  words(bandRow('military', 'patrol').querySelector('.pill.st')) === 'holding' && words(bandRow('military', 'patrol').querySelector('.s2')) === 'held by YOU 06:31 · until you resume'
  && words(bandRow('military', 'patrol').querySelector('button.lb[data-act="resume"]')) === 'Resume');
check('a running Order\'s switch is named by its Order alone', bandRow('military', 'defend').querySelector('[role=switch]').getAttribute('aria-label') === 'Defend');
check('the last hour in the band\'s units: Defend 4 of 20 guards/h · Raid 4 acts/h · Rebuild losses 1 of 6 builds/h · Harvest 38 proofs/h',
  ['defend', 'raid', 'rebuild_losses'].map((id) => words(bandRow('military', id).querySelector('.ord-rate'))).join(' · ') === '4 of 20 guards/h · 4 acts/h · 1 of 6 builds/h'
  && words(bandRow('industry', 'harvest').querySelector('.ord-rate')) === '38 proofs/h');
check('Replicate: blocked by power in amber', words(bandRow('industry', 'replicate').querySelector('.pill.st.warn')) === 'blocked by power' && bandRow('industry', 'replicate').classList.contains('warn'));
check('…its last act: last 07:02 rebuild started · Vant-21\'s Command Ship', words(bandRow('military', 'rebuild_losses').querySelector('.s2')) === 'last 07:02 rebuild started · Vant-21\'s Command Ship', words(bandRow('military', 'rebuild_losses').querySelector('.s2')));
// A hostile Order name is text in the band.
W.rows.push({ id: 'evil', name: '<img src=x onerror="window.__PWN2__=1">', group: 'Combat', room: 'military', scope: '', state: 'running', on: true, budget: { used: 1, limit: null, unit: '<i>u</i>' },
  last_act: { t_ms: W.NOW, words: '<script>window.__PWN2__=2</script>' }, set_by: { actor: 'YOU', at_ms: 0 }, spends_charge: false });
w.__HARNESS_EMIT__('orders-changed', { reason: 'config' });
await until(() => bandRow('military', 'evil'), 3000);
check('a hostile Order\'s name and words are text in the band, never markup', !!bandRow('military', 'evil') && !bandRow('military', 'evil').querySelector('img, script, .ord-rate i, .s2 i') && !bands.military.querySelector('img[src="x"], script') && w.__PWN2__ === undefined
  && words(bandRow('military', 'evil').querySelector('a.t')) === '<img src=x onerror="window.__PWN2__=1">');
W.rows.pop();
w.__HARNESS_EMIT__('orders-changed', { reason: 'config' });
await until(() => !bandRow('military', 'evil'), 3000);
bandRow('military', 'patrol').querySelector('button.lb[data-act="resume"]').click();
await until(() => bandRow('military', 'patrol') && bandRow('military', 'patrol').getAttribute('data-state') === 'running', 3000);
check('Resume on the band resumes Patrol alone: one mcp_orders_resume {ids:[patrol]}', JSON.stringify(calls(w, 'mcp_orders_resume').slice(-1)[0].args) === '{"ids":["patrol"]}');
check('…the band and the strip move together: Military 5 running', ordersSeg() === 'Industry 6 running · 1 blocked by power · Military 5 running'
  && bandRow('military', 'patrol').querySelector('[role=switch]').getAttribute('aria-label') === 'Patrol', ordersSeg());
check('no page errors', w.__HARNESS_ERRORS__.length === 0, w.__HARNESS_ERRORS__.join(' | '));
w.close();

// ══════════════════════════════════════════════════════════════════════════
// mcp_orders_status does not answer → `Orders not read · Retry`, never the
// old Terminal cards
// ══════════════════════════════════════════════════════════════════════════
console.log('— mcp_orders_status does not answer');
dom = await load('#/orders');
w = dom.window; d = w.document;
await until(() => w.Command && d.querySelector('#cmd-down:not(.hidden)') && d.querySelector('#cmd-status button.lb'), 20000);
await tick(200);
const down = d.querySelector('#cmd-down:not(.hidden)');
check('Orders says it was not read, with Retry: no deck frame, no native host', !d.getElementById('cmd-deck') && !d.getElementById('cmd-native-orders') && w.Orders.live() === false
  && down && words(down.querySelector('[role=alert]')) === 'Orders not read' && words(down.querySelector('button.lb')) === 'Retry', down && words(down));
check('…and Hold ▾ waits (aria-disabled), as before', d.querySelector('#cmd-status button.lb').getAttribute('aria-disabled') === 'true');
const pre = w.__HARNESS_CALLS__.filter((c) => c.cmd === 'mcp_orders_hold').length;
key(w, 'H', { metaKey: true, shiftKey: true });
await tick();
check('…⇧⌘H does nothing', w.__HARNESS_CALLS__.filter((c) => c.cmd === 'mcp_orders_hold').length === pre);
w.close();

console.log(failures ? `\n${failures} FAILED` : '\nall ok');
process.exit(failures ? 1 : 0);
