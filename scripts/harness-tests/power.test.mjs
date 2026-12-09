// Power and Replicate (DESIGN §6 Power + Replicate, §5c Sell / Rent / Feed
// Tickets + Feed sizing, §8a, §8c; boards B8:1–5r, B10:1–3r, K0 parts 8, 19).
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/power.test.mjs
//
// The world is `?fixture=power` (scripts/make_harness.sh): §8's one story at
// 07:13 (block 2,591,340) in the shapes P4-R landed (mcp/ticket_acts.rs:
// mcp_ticket_preview / mcp_ticket_sign / `ticket-progress`; auto_replicate.rs:
// mcp_replicate_status). Each signed act changes the next read: Infuse 348 →
// 19.8 kW, 85%; Sell 349–352 → 18.8 kW, 90%; Withdraw 353; Feed 352 → room 41.
import { JSDOM } from 'jsdom';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';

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
const tick = (ms = 40) => new Promise((r) => setTimeout(r, ms));
const fold = (s) => String(s || '').replace(/[\s ]+/g, ' ').trim();
const words = (n) => fold(n && n.textContent).replace(/^✓(?=\S)/, '✓ ');
/* A row's words as a reader meets them: title, subtitle and chip apart. */
const rowWords = (n) => [...n.querySelectorAll('.t, .s2, .chip')].map(words).join(' | ');
/* A section row: title · subtitle (a .segs reads with its dots) · its button. */
const segs = (n) => n && n.classList.contains('segs') ? [...n.children].map(words).join(' · ') : words(n);
const readRow = (n) => [...n.querySelectorAll(':scope > .who > .t, :scope > .who > .s2, :scope > .chips > button, :scope > .chips > .pill')].map(segs).join(' | ');
function memStorage(w) {
  const mem = new Map();
  Object.defineProperty(w, 'localStorage', { configurable: true, value: {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); },
    removeItem: (k) => { mem.delete(k); }, clear: () => mem.clear(),
  } });
}
const errors = [];
function load(query) {
  return JSDOM.fromFile(harness, {
    url: pathToFileURL(harness).href + query, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) {
      memStorage(w);
      w.focus = () => {};
      w.addEventListener('error', (e) => errors.push(String(e.message)));
      const desc = Object.getOwnPropertyDescriptor(w.HTMLIFrameElement.prototype, 'src');
      Object.defineProperty(w.HTMLIFrameElement.prototype, 'src', { configurable: true, get: desc.get, set(v) { desc.set.call(this, v); const fw = this.contentWindow; if (fw) { memStorage(fw); fw.focus = () => {}; } } });
    },
  });
}
const calls = (w, cmd) => w.__HARNESS_CALLS__.filter((c) => c.cmd === cmd);
const signs = (w, act) => calls(w, 'mcp_ticket_sign').filter((c) => c.args && c.args.act === act);
const keyOn = (w, el, k, o = {}) => el.dispatchEvent(new w.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, o)));
const effOf = (root) => [...root.querySelectorAll('dl.eff > div')].map((d) => words(d.querySelector('dt')) + ': ' + words(d.querySelector('dd')));

// ══════════════════════════════════════════════════════════════════════════
// B8:1 — the Power appliance at 07:13
// ══════════════════════════════════════════════════════════════════════════
console.log('— Power appliance (B8:1)');
let dom = await load('?fixture=power&view=appliance&kind=power');
let w = dom.window, d = w.document;
const apl = () => d.querySelector('.apl[data-appliance="power"]');
await until(() => apl() && apl().querySelector('[data-apl="plan"]'), 20000);
let A = apl();
const big = () => apl().querySelector('[data-apl-big]');
const meterLab = () => [...apl().querySelectorAll('[data-apl-meter] .lab > span')].map(words);
const plan = () => apl().querySelector('[data-apl="plan"]');
check('the window is the appliance: its H1 in the window bar, focused on open', words(d.querySelector('.win-bar h1')) === 'Power' && d.activeElement === d.querySelector('.win-bar h1'), d.activeElement && d.activeElement.outerHTML.slice(0, 80));
check('big `16.9` `of 18.4KW`, amber (its chip is amber at 92%)', words(big()) === '16.9KW of 18.4KW' && big().querySelector('.big.warn'), words(big()));
check('one meter, the binding quantity: `draw` · `92%` (labels never repeat the big number)', meterLab().join('|') === 'draw|92%' && apl().querySelectorAll('[data-apl-meter]').length === 1, meterLab().join('|'));
check('the meter is amber with its tick at capacity', !!apl().querySelector('[data-apl-meter] .bar i.w') && !!apl().querySelector('[data-apl-meter] .bar b'));
check('chip `1.5 kW free` (amber)', words(apl().querySelector('.apl-top .pill.warn')) === '1.5KW free');
check('no Limit line (no rental runs: nothing binds)', !apl().querySelector('[data-limit]'));
check('the plan slot is filled: `Infuse 1.5 α → +1.4 kW Cmd Enter` (Infuse leads the fix, §8d 41; r24 K3 word caps)',
  plan().classList.contains('pri') && fold(words(plan())) === 'Infuse 1.5α → +1.4KW Cmd Enter' && plan().getAttribute('data-key') === 'cmd-enter', words(plan()));
// ▾ and ⋯
apl().querySelector('[data-apl="alts"]').click();
await tick();
let menu = apl().querySelector('.menu[aria-label="Power, alternatives"]');
check('▾ is a menu: both Rents with their totals, then `Sell power ▸`',
  menu && [...menu.querySelectorAll('[role="menuitem"]')].map(words).join(' | ') === 'Rent 1KW · Ridgeline · 600 blocks · 600α | Rent 1KW · Vantage · 600 blocks · 1.2Kα | Sell power ▸',
  menu && [...menu.querySelectorAll('[role="menuitem"]')].map(words).join(' | '));
check('focus moves into the menu; ↓ walks it; Esc closes back to ▾', (() => {
  const items = [...menu.querySelectorAll('[role="menuitem"]')];
  if (d.activeElement !== items[0]) return false;
  keyOn(w, items[0], 'ArrowDown');
  if (d.activeElement !== items[1]) return false;
  keyOn(w, items[1], 'Escape');
  return !apl().querySelector('.menu') && d.activeElement === apl().querySelector('[data-apl="alts"]') && apl().querySelector('[data-apl="alts"]').getAttribute('aria-expanded') === 'false';
})());
apl().querySelector('[data-apl="more"]').click();
await tick();
menu = apl().querySelector('.menu[aria-label="Power, more"]');
check('⋯ holds Hold Infuse (no ▲ on the ▾; Keep me powered is Infuse\'s room rule, r24 B1)', menu && words(menu) === 'Hold Infuse');
menu.querySelector('button').click();
await tick(60);
check('Hold Infuse holds that Order', calls(w, 'mcp_orders_hold').some((c) => JSON.stringify(c.args.scope) === JSON.stringify({ ids: ['infuse'] })));
A = apl();
const auto = A.querySelector('.apl-auto');
check('AUTO: the Infuse switch, `Auto · running · set by YOU`, its knob `Target 3 builds`',
  auto && auto.querySelector('[role="switch"][aria-label="Infuse"][aria-checked="true"]') && /Auto.*running.*set by YOU/.test(words(auto.querySelector('.s2'))),
  auto && words(auto));
check('no Keep me powered row or switch is left in the appliance', !/Keep me powered/.test(words(A)), words(A));
check('the Target stepper: − + line buttons named by the knob', !!auto.querySelector('[aria-label="Infuse target down"]') && !!auto.querySelector('[aria-label="Infuse target up"]') && /Target 3 builds/.test(words(auto.querySelector('.inp.stp'))));
auto.querySelector('[aria-label="Infuse target up"]').click();
await tick(60);
check('the knob writes Infuse\'s config (target 4, the rest of it kept)', calls(w, 'mcp_config_set').some((c) => c.args.payload && c.args.payload.loop === 'infuse' && c.args.payload.config.target_builds === 4
  && c.args.payload.config.keep_grams === 5 && c.args.payload.config.enabled === true));
const src = [...apl().querySelectorAll('[data-apl-sec="sources"] [data-source]')].map(rowWords);
check('rows: Own `infused · Reactor 3-14 · 17.6 α` 16.9 kW · Shared `North Ring · 4-7 · guild · 1,250 α` 1.5 kW (no Rented row; A9: the stakes the app read)',
  src.length === 2 && src[0] === 'Own | infused · Reactor 3-14 · 17.6α | 16.9KW' && src[1] === 'Shared | North Ring · 4-7 · guild · 1.25Kα | 1.5KW', src.join(' / '));
// A9: power.js prints no hard-coded `0 α`; a stake the app did not read is not drawn.
check('power.js carries no literal `0 α`', !/['"][^'"]*\b0 α/.test(readFileSync(resolve(repo, 'frontend', 'power.js'), 'utf8')));
const log = apl().querySelector('.feed[role="log"]');
check('the last 3 lines, newest first (06:55 Infuse\'s room rule · 06:40 North Ring · 05:10 Infuse)',
  log && [...log.querySelectorAll('.fl .tm')].map(words).join(',') === '06:55,06:40,05:10' && /ORDER Infuse infused 1.50 α into reactor 3-14 · room for 3 builds/.test(words(log)), log && words(log));
check('doors: `Open in Command ›` and `4 need you ›`', words(apl().querySelector('[data-apl="door-command"]')) === 'Open in Command ›' && words(apl().querySelector('[data-apl="door-needs"]')) === '4 need you ›');
apl().querySelector('[data-apl="door-command"]').click();
await tick();
check('Open in Command › opens the board window', calls(w, 'open_board_window').length >= 1);
check('focus order H1 → plan → ▾ → ⋯ → AUTO → knobs → rows → lines → doors (DOM order)', (() => {
  const order = ['[data-apl="plan"]', '[data-apl="alts"]', '[data-apl="more"]', '[data-apl="auto"]', '[data-apl="knob-0-down"]', '[data-apl-sec="sources"]', '.feed[role="log"]', '[data-apl="door-command"]'];
  const els = order.map((s) => apl().querySelector(s));
  return els.every(Boolean) && els.every((e, i) => i === 0 || (els[i - 1].compareDocumentPosition(e) & 4));
})());

// ⌘↵ signs Infuse in place (no Undo returns it); Enter does nothing.
keyOn(w, plan(), 'Enter');
await tick(80);
check('Enter on a ⌘↵ plan signs nothing', signs(w, 'infuse').length === 0);
keyOn(w, plan(), 'Enter', { metaKey: true });
await until(() => apl().querySelector('[data-apl-slot] .res [role="status"]'), 5000);
let res = apl().querySelector('[data-apl-slot] .res');
check('⌘↵ signs Infuse 1.5 α as the plan said (one mcp_ticket_sign, re-checked by a preview first)',
  signs(w, 'infuse').length === 1 && signs(w, 'infuse')[0].args.args.alpha === 1.5 && signs(w, 'infuse')[0].args.args.amount_ualpha === 1500000
    && calls(w, 'mcp_ticket_preview').some((c) => c.args.act === 'infuse'), JSON.stringify(signs(w, 'infuse')[0] && signs(w, 'infuse')[0].args));
check('B8:1a result under the meter: `✓ Infused 1.5 α · +1.4 kW · block 2,591,348`, no inverse (the line ends at its block)',
  res && words(res.querySelector('[role="status"]')) === '✓ Infused 1.5 α · +1.4 kW · block 2,591,348' && !res.querySelector('button'), res && words(res));
check('the line takes focus (tabindex −1); the status span holds words only', res.getAttribute('tabindex') === '-1' && d.activeElement === res && !res.querySelector('[role="status"] button'));
await until(() => words(big()) === '16.9KW of 19.84KW', 5000);
check('B8:1a after: big `16.9 of 19.8 kW` in text colour, `85%`, `2.9 kW free`', words(big()) === '16.9KW of 19.84KW' && !big().querySelector('.warn') && meterLab()[1] === '85%' && words(apl().querySelector('.apl-top .pill')) === '2.94KW free', words(big()) + ' ' + meterLab().join('|'));
check('the plan slot is plain `Sell power ▸` (nothing filled for the act just signed)', !plan().classList.contains('pri') && words(plan()) === 'Sell power ▸' && plan().getAttribute('data-key') === 'open', words(plan()));
check('Own reads 18.3 kW (1.5 α × 0.96 = 1.44 kW)', /\| 18\.34KW$/.test(rowWords(apl().querySelector('[data-source="own"]'))), rowWords(apl().querySelector('[data-source="own"]')));
check('the result line stays under the meter after the re-read', !!apl().querySelector('[data-apl-slot] .res [role="status"]'));
check('`1 needs you ›` (singular; Guard, Approve and Infuse are signed)', words(apl().querySelector('[data-apl="door-needs"]')) === '1 needs you ›', words(apl().querySelector('[data-apl="door-needs"]')));

// ══════════════════════════════════════════════════════════════════════════
// B8:4a / 4g / 4 / 4w — Sell (Who can buy), its sequence, Undo (Withdraw)
// ══════════════════════════════════════════════════════════════════════════
console.log('— Sell Ticket (B8:4a, 4g, 4, 4w)');
plan().click();
await until(() => apl().querySelector('.apl-tk section[data-ticket="sell"] [data-plan]'), 5000);
let tk = apl().querySelector('.apl-tk section[data-ticket="sell"]');
check('Sell power ▸ opens the Sell Ticket in place (it covers the plan slot and the rows)', tk && apl().querySelector('.apl-body').classList.contains('hidden'));
check('header `Sell · as Vesk · 1-195 · built at block 2,591,348 · N s`', words(tk.querySelector('.pnl-h h2')) === 'Sell' && /^as Vesk · 1-195 · built at block 2,591,348 · \d+ s$/.test(words(tk.querySelector('.pnl-h .hint'))), words(tk.querySelector('.pnl-h')));
const fld = (label) => [...tk.querySelectorAll('.fld')].filter((f) => words(f.querySelector('label')) === label)[0];
check('Amount `1.0 kW` · `of your 2.9 kW free` (a spinbutton with − + line buttons, 1 kW minimum)',
  fld('Amount') && fld('Amount').querySelector('input').value === '1KW' && words(fld('Amount').querySelector('.s2')) === 'of your 2.94KW free'
    && fld('Amount').querySelector('[aria-label="Amount down, 1 kilowatt minimum"]') && fld('Amount').querySelector('input').getAttribute('role') === 'spinbutton');
check('Rate `1 α/kW·block` · `≈ 16,302 α/kW·day · market 1–2`', fld('Rate').querySelector('input').value === '1 α/kW·block' && words(fld('Rate').querySelector('.s2')) === '≈ 16,302 α/kW·day · market 1–2', words(fld('Rate')));
check('Days `1 to 3 d`', fld('Days').querySelector('input').value === '1 to 3 d');
const who = () => tk.querySelector('[role="radiogroup"]');
check('Who can buy: a radio group `Anyone` (checked) · `Orbital Hydro members, any rank`',
  who() && [...who().querySelectorAll('[role="radio"]')].map(words).join(' | ') === 'Anyone | Orbital Hydro members, any rank' && who().querySelector('[aria-checked="true"]').textContent === 'Anyone');
check('Effect as the app returns it: Your power used 85% → 90% (amber) · Free 2.9 → 1.9 kW · Earns 16,302 α a day while rented · Penalties none · Signs `allocate 1 · substation 1 · provider 1 · 3 signatures · 3 blocks`',
  effOf(tk).join(' | ') === 'Your power used: 85% → 90% | Free: 2.9 → 1.9 kW | Earns: 16,302 α a day while rented | Penalties: none | Signs: allocate 1 · substation 1 · provider 1 · 3 signatures · 3 blocks'
    && !!tk.querySelector('dl.eff .val.warn'), effOf(tk).join(' | '));
let sp = () => tk.querySelector('[data-plan="sell"]');
check('the plan is PLAIN (its Effect adds amber, §5c): no fill, no keycap, words `Sell 1.0 kW · open market · 1 α/kW·block`',
  !sp().classList.contains('pri') && !sp().querySelector('.kbd') && [...sp().querySelectorAll('.pl')].map(words).join(' · ') === 'Sell 1KW · open market · 1 α/kW·block', words(sp()));
check('focus starts on Amount', d.activeElement === fld('Amount').querySelector('input'));
keyOn(w, sp(), 'Enter');
await tick(60);
check('a plain plan is no Enter target', signs(w, 'sell').length === 0 && !!apl().querySelector('.apl-tk section'));
// 4g: Orbital Hydro
keyOn(w, who().querySelector('[aria-checked="true"]'), 'ArrowRight');
await until(() => /guild access 1/.test(effOf(tk).join('|')), 3000);
check('4g: → picks Orbital Hydro; Buyers `Orbital Hydro members` (the app\'s `0-1 members`, named here); Signs `… · guild access 1 · 4 signatures · 4 blocks`',
  words(who().querySelector('[aria-checked="true"]')) === 'Orbital Hydro members, any rank' && effOf(tk).indexOf('Buyers: Orbital Hydro members') >= 0
    && effOf(tk).slice(-1)[0] === 'Signs: allocate 1 · substation 1 · provider 1 · guild access 1 · 4 signatures · 4 blocks', effOf(tk).join(' | '));
check('4g plan `Sell 1.0 kW · Orbital Hydro only · 1 α/kW·block` (plain)', [...sp().querySelectorAll('.pl')].map(words).join(' · ') === 'Sell 1KW · Orbital Hydro only · 1 α/kW·block' && !sp().classList.contains('pri'));
check('the plan\'s phrases sit in one .segs (the kit draws the dots, never one alone on a line)', !!sp().querySelector('.segs > .pl') && sp().getAttribute('aria-label') === 'Sell 1KW, Orbital Hydro only, 1 α/kW·block', sp().getAttribute('aria-label'));
const progress = [];
const slotEl = apl().querySelector('[data-apl-slot]');
const mo = new w.MutationObserver(() => { const p = slotEl.querySelector('[data-progress] [role="status"]'); if (p) { const t = words(p); if (progress[progress.length - 1] !== t) progress.push(t); } });
mo.observe(slotEl, { subtree: true, childList: true, characterData: true });
sp().click();
await until(() => apl().querySelector('[data-apl-slot] .res [data-inverse]'), 5000);
mo.disconnect();
const sellArgs = signs(w, 'sell')[0] && signs(w, 'sell')[0].args.args;
check('Space/click signs the Sell with `access: guild`, 1.0 kW, rate 1, a day to 3 d (watts 1000, 48,906 blocks)',
  sellArgs && sellArgs.access === 'guild' && sellArgs.watts === 1000 && sellArgs.rate === 1 && sellArgs.duration_blocks === 48906, JSON.stringify(sellArgs));
check('while it signs the slot reads `Sell · n of 4 signed · block N`, one step at a time (349 → 352)',
  progress.length >= 2 && progress.every((p) => /^Sell · \d of 4 signed · block 2,591,3\d\d$/.test(p)) && progress.indexOf('Sell · 4 of 4 signed · block 2,591,352') >= 0, progress.join(' / '));
res = apl().querySelector('[data-apl-slot] .res');
check('B8:4 `✓ Offering 1.0 kW · Orbital Hydro only · 1 α/kW·block · block 2,591,352` + `Undo (Withdraw)` (never `Selling`)',
  words(res.querySelector('[role="status"]')) === '✓ Offering 1.0 kW · Orbital Hydro only · 1 α/kW·block · block 2,591,352' && words(res.querySelector('[data-inverse]')) === 'Undo (Withdraw)', words(res));
check('the inverse is the line\'s last control, named by its act', res.lastElementChild === res.querySelector('[data-inverse]') && /^Undo \(Withdraw\), Offering 1\.0 kW/.test(res.querySelector('[data-inverse]').getAttribute('aria-label')));
await until(() => words(big()) === '16.9KW of 18.84KW', 5000);
check('the offered 1.0 kW leaves your capacity: `16.9 of 18.8 kW` · `90%` amber · `1.9 kW free`', words(big()) === '16.9KW of 18.84KW' && meterLab()[1] === '90%' && !!big().querySelector('.warn'), words(big()) + ' ' + meterLab().join('|'));
check('Power used reached 90% again, so Infuse leads the plan slot again', /^Infuse/.test(words(plan())) && plan().classList.contains('pri'), words(plan()));
apl().querySelector('[data-apl-slot] [data-inverse]').click();
await until(() => /Withdrew/.test(words(apl().querySelector('[data-apl-slot] .res'))), 5000);
res = apl().querySelector('[data-apl-slot] .res');
check('B8:4w Undo (Withdraw) signs `withdraw_offer`: `✓ Withdrew offer · 1.0 kW · block 2,591,353`, no inverse',
  signs(w, 'withdraw_offer').length === 1 && words(res.querySelector('[role="status"]')) === '✓ Withdrew offer · 1.0 kW · block 2,591,353' && !res.querySelector('button'), words(res));
await until(() => words(big()) === '16.9KW of 19.84KW', 5000);
check('the 1.0 kW comes back: `16.9 of 19.8 kW` · `85%`', words(big()) === '16.9KW of 19.84KW' && meterLab()[1] === '85%');

// A half-built Sell resumes from its missing step.
w.__HARNESS_POWER__.provider = null;
w.__HARNESS_POWER__.failAt = { sell: 2 };
await w.Appliance.current.refresh();
plan().click();
await until(() => apl().querySelector('.apl-tk section[data-ticket="sell"] [data-plan]'), 5000);
tk = apl().querySelector('.apl-tk section[data-ticket="sell"]');
tk.querySelector('[data-plan="sell"]').click();
await until(() => apl().querySelector('[data-apl-slot] [data-partial]'), 5000);
res = apl().querySelector('[data-apl-slot] [data-partial]');
check('a Sell stopped after 2 of 3: the app\'s words `Sell stopped at provider · 2 of 3 signed · …` (role=alert) + `Resume`',
  /^Sell stopped at provider · 2 of 3 signed · the substation was signed/.test(words(res.querySelector('[role="alert"]'))) && words(res.querySelector('[data-retry]')) === 'Resume', words(res));
res.querySelector('[data-retry]').click();
await until(() => /Offering/.test(words(apl().querySelector('[data-apl-slot] .res'))), 5000);
check('Resume signs the same Sell again; the app resumes it, the line becomes its result', signs(w, 'sell').length === 3 && /^✓ Offering 1\.0 kW · open market/.test(words(apl().querySelector('[data-apl-slot] .res [role="status"]'))), words(apl().querySelector('[data-apl-slot] .res')));

// A refusal in the act's voice, with Retry.
w.__HARNESS_POWER__.fail = { rent: 'Rent not sent · 4,180 α held, 600 α needed' };
apl().querySelector('[data-apl="alts"]').click();
await tick();
[...apl().querySelectorAll('.menu [role="menuitem"]')].filter((b) => /Ridgeline/.test(words(b)))[0].click();
await until(() => apl().querySelector('[data-apl-slot] [data-refusal="rent"]'), 5000);
res = apl().querySelector('[data-apl-slot] [data-refusal="rent"]');
check('▾ Rent signs in place; a refusal speaks in the act\'s voice (role=alert) with `Retry`, focused',
  words(res.querySelector('[role="alert"]')) === 'Rent not sent · 4,180 α held, 600 α needed' && words(res.querySelector('button')) === 'Retry' && d.activeElement === res, words(res));
check('the Rent signed as the menu said: Ridgeline 10-4 · 1.0 kW · 600 blocks', signs(w, 'rent')[0] && signs(w, 'rent')[0].args.args.provider === '10-4' && signs(w, 'rent')[0].args.args.watts === 1000 && signs(w, 'rent')[0].args.args.duration_blocks === 600);
w.__HARNESS_POWER__.fail = {};
res.querySelector('button').click();
await until(() => /Rented/.test(words(apl().querySelector('[data-apl-slot] .res'))), 5000);
check('Retry signs again: `✓ Rented 1.0 kW · Ridgeline · 10-4 · 600 blocks to 08:06 · 600 α · into North Ring · block 2,591,349` (end time and name added to the app\'s words)',
  /^✓ Rented 1\.0 kW · Ridgeline · 10-4 · 600 blocks to 08:\d\d · 600 α · into North Ring · block 2,591,349$/.test(words(apl().querySelector('[data-apl-slot] .res [role="status"]'))), words(apl().querySelector('[data-apl-slot] .res')));
keyOn(w, apl(), 'Escape');
check('Esc returns to the game (closes the appliance window)', w.Appliance.escaped === 1, String(w.Appliance.escaped));
check('no page errors (Power appliance)', errors.length === 0, errors.join(' | '));
dom.window.close();

// ══════════════════════════════════════════════════════════════════════════
// Words the frontend prices itself (no app rows): the same plan on every surface
// ══════════════════════════════════════════════════════════════════════════
console.log('— Local pricing (no preview rows, no result words)');
dom = await load('?fixture=power&view=appliance&kind=power');
w = dom.window; d = w.document;
await until(() => apl() && apl().querySelector('[data-apl="plan"]'), 20000);
w.__HARNESS_POWER__.local = true;
w.__HARNESS_POWER__.words = false;
apl().querySelector('[data-apl="alts"]').click();
await tick();
[...apl().querySelectorAll('.menu [role="menuitem"]')].filter((b) => /Sell power/.test(words(b)))[0].click();
await until(() => apl().querySelector('.apl-tk section[data-ticket="sell"] [data-plan]'), 5000);
tk = apl().querySelector('.apl-tk section[data-ticket="sell"]');
check('local Sell Effect at 92%: Penalties · Your power used 92% → 97% (amber) · Free 1.5 → 0.5 kW · Earns · Signs 3 · 3 blocks',
  effOf(tk).join(' | ') === 'Penalties: none | Your power used: 92% → 97% | Free: 1.5 → 0.5KW | Earns: 16.3Kα a day while rented | Signs: allocate 1 · substation 1 · provider 1 · 3 signatures · 3 blocks', effOf(tk).join(' | '));
tk.querySelector('.btns .btn:not([data-plan])').click();
await tick();
check('Cancel closes the Ticket; the plan slot and rows come back', !apl().querySelector('.apl-tk section') && !apl().querySelector('.apl-body').classList.contains('hidden'));
keyOn(w, plan(), 'Enter', { metaKey: true });
await until(() => apl().querySelector('[data-apl-slot] .res [role="status"]'), 5000);
check('the frontend\'s own result words read the same: `✓ Infused 1.5 α · +1.4 kW · block 2,591,348`', words(apl().querySelector('[data-apl-slot] .res [role="status"]')) === '✓ Infused 1.5α · +1.44KW · block 2,591,348', words(apl().querySelector('[data-apl-slot] .res')));
dom.window.close();

// ══════════════════════════════════════════════════════════════════════════
// B10:1 → 3r — the Replicate appliance; the Feed sized to the births
// ══════════════════════════════════════════════════════════════════════════
console.log('— Replicate appliance (B10:1, 3, 3r)');
dom = await load('?fixture=power&view=appliance&kind=replicate');
w = dom.window; d = w.document;
const rp = () => d.querySelector('.apl[data-appliance="replicate"]');
await until(() => rp() && rp().querySelector('[data-apl="plan"]'), 20000);
const rbig = () => rp().querySelector('[data-apl-big]');
check('big `412` amber · `of 500 ceiling` (no separate ceiling chip)', words(rbig()) === '412 of 500 ceiling' && !!rbig().querySelector('.big.warn'), words(rbig()));
const rm = rp().querySelector('[data-apl-meter]');
check('room meter at room 0: `.meter.zero` (an amber track), `room 0 · 41 waiting` as one .segs at the line start',
  rm.classList.contains('zero') && [...rm.querySelectorAll('.lab .segs > span')].map(words).join(' · ') === 'room 0 · 41 waiting', words(rm));
check('the bar is named `Room 0, 41 births waiting`', rm.querySelector('.bar').getAttribute('aria-label') === 'Room 0, 41 births waiting');
const lim = rp().querySelector('[data-limit]');
check('`Limit · power · North Ring · share 1.5 of 1.8 kW` (North Ring a ref), only while it binds',
  lim && words(lim.querySelector('[data-limit-words]')) === 'Limit · power · North Ring · share 1.5 of 1.8 kW' && !!lim.querySelector('a.ref'), lim && words(lim));
check('Says speaks the Limit as a state; it is the meter\'s description',
  words(lim.querySelector('[data-says]')) === 'Limited by power: North Ring, share 1.5 of 1.8 kilowatts' && rm.getAttribute('aria-describedby') === lim.id);
const rplan = () => rp().querySelector('[data-apl="plan"]');
check('the Limit\'s fix fills the slot: `Feed North Ring +90.6 kW · 8 kW Dockside · 86 α from you ⌘↵`',
  rplan().classList.contains('pri') && [...rplan().querySelectorAll('.pl')].map(words).join(' · ') === 'Feed North Ring +90.56KW · 8KW Dockside · 86α from you Cmd Enter' && rplan().getAttribute('data-key') === 'cmd-enter',
  [...rplan().querySelectorAll('.pl')].map(words).join(' · '));
rp().querySelector('[data-apl="alts"]').click();
await tick();
check('▾ `+8 kW · Dockside only · 0 α · Replicate stays blocked by power` · `Replicate +1 · Night Raider` · `Queue +10` · `Choose behaviour ▸`',
  [...rp().querySelectorAll('.menu [role="menuitem"]')].map(words).join(' | ') === '+8KW · Dockside only · 0α · Replicate stays blocked by power | Replicate +1 · Night Raider | Queue +10 | Choose behaviour ▸',
  [...rp().querySelectorAll('.menu [role="menuitem"]')].map(words).join(' | '));
keyOn(w, rp().querySelector('.menu [role="menuitem"]'), 'Escape');
rp().querySelector('[data-apl="more"]').click();
await tick();
check('⋯ `Change amount ▸` · `Hold Replicate`', [...rp().querySelectorAll('.menu [role="menuitem"]')].map(words).join(' | ') === 'Change amount ▸ | Hold Replicate');
keyOn(w, rp().querySelector('.menu [role="menuitem"]'), 'Escape');
const rauto = rp().querySelector('.apl-auto');
check('AUTO: Replicate switch, `Auto · blocked by power · North Ring · set by YOU`, `Ceiling 500` stepper',
  rauto.querySelector('[role="switch"][aria-label="Replicate"][aria-checked="true"]') && [...rauto.querySelectorAll('.s2 > span')].map(words).join(' · ') === 'Auto · blocked by power · North Ring · set by YOU'
    && /Ceiling 500/.test(words(rauto.querySelector('.inp.stp'))), [...rauto.querySelectorAll('.s2 > span')].map(words).join(' · '));
const quota = (id) => rp().querySelector('[data-quota="' + id + '"]');
const desc = (id, dir) => { const b = quota(id).querySelector('[data-step="' + id + ':' + dir + '"]'); const x = b && d.getElementById(b.getAttribute('aria-describedby')); return words(x); };
check('quota rows as meters: `Decoy · 34 · 8% · 7 under · next after Night Raider` · `Night Raider · 0 · 0% · 41 under`',
  words(quota('decoy').querySelector('.lab > span')) === 'Decoy · 34 · 8% · 7 under · next after Night Raider' && words(quota('night_raider').querySelector('.lab > span')) === 'Night Raider · 0 · 0% · 41 under',
  words(quota('decoy').querySelector('.lab > span')) + ' / ' + words(quota('night_raider').querySelector('.lab > span')));
check('Night Raider + is described by its knock-on: `Night Raider 10 → 15% · Raider 25 → 20% · births waiting 41 → 62 · Feed +90.6 → +132.8 kW · 86 → 130 α from you`',
  desc('night_raider', 'up') === 'Night Raider 10 → 15% · Raider 25 → 20% · births waiting 41 → 62 · Feed +90.56KW → +132.8KW · 86α → 130α from you', desc('night_raider', 'up'));
check('Night Raider −: `… Decoy 10 → 15% · births waiting 41 → 21 · Feed +90.6 → +50.2 kW · 86 → 44 α from you`',
  desc('night_raider', 'down') === 'Night Raider 10 → 5% · Decoy 10 → 15% · births waiting 41 → 21 · Feed +90.56KW → +50.24KW · 86α → 44α from you', desc('night_raider', 'down'));
check('Decoy +: `Decoy 10 → 15% · Raider 25 → 20% · Decoy 7 → 28 under, after Night Raider · births waiting 41, unchanged · Feed +90.6 kW`',
  desc('decoy', 'up') === 'Decoy 10 → 15% · Raider 25 → 20% · Decoy 7 → 28 under, after Night Raider · births waiting 41, unchanged · Feed +90.56KW', desc('decoy', 'up'));
check('Productive − and Raider − take the offset to Night Raider; Productive + from Raider',
  /^Productive 55 → 50% · Night Raider 10 → 15%/.test(desc('productive', 'down')) && /^Raider 25 → 20% · Night Raider 10 → 15%/.test(desc('raider', 'down')) && /^Productive 55 → 60% · Raider 25 → 20% · births waiting 41, unchanged/.test(desc('productive', 'up')));
quota('night_raider').querySelector('[data-step="night_raider:up"]').click();
await tick(80);
const wsets = (w.__HARNESS_POWER__.sets || []).filter((x) => x.domain === 'profile').map((x) => x.payload.id + '=' + x.payload.weight).sort().join(',');
check('a quota step writes both weights (the quotas keep 100%)', wsets === 'night_raider=15,raider=20', wsets);
// ⋯ Change amount ▸ → the Feed Ticket in place (B10:3), Your births on.
rp().querySelector('[data-apl="more"]').click();
await tick();
rp().querySelector('.menu [role="menuitem"]').click();
await until(() => rp().querySelector('.apl-tk section[data-ticket="feed"] [data-plan]'), 5000);
tk = rp().querySelector('.apl-tk section[data-ticket="feed"]');
check('B10:3 the Feed Ticket in place: `Feed · North Ring · 4-7`', words(tk.querySelector('h2')) === 'Feed · North Ring · 4-7', words(tk.querySelector('h2')));
dom.window.close();

// The Feed from Replicate's plan slot, ⌘↵ in place (B10:1 → 3r).
dom = await load('?fixture=power&view=appliance&kind=replicate');
w = dom.window; d = w.document;
await until(() => rp() && rp().querySelector('[data-apl="plan"].pri'), 20000);
keyOn(w, rplan(), 'Enter');
await tick(60);
check('Enter on the ⌘↵ Feed plan signs nothing', signs(w, 'feed').length === 0);
keyOn(w, rplan(), 'Enter', { metaKey: true });
await until(() => rp().querySelector('[data-apl-slot] .res [role="status"]'), 5000);
const feedArgs = signs(w, 'feed')[0] && signs(w, 'feed')[0].args.args;
check('⌘↵ signs the Feed sized by §5c: allocate+connect 8 kW from Dockside, and your births 86 α',
  feedArgs && feedArgs.substation === '4-7' && JSON.stringify(feedArgs.sources) === JSON.stringify([{ from: '4-9', kw: 8 }]) && feedArgs.births && feedArgs.births.alpha === 86 && feedArgs.births.player === '1-195', JSON.stringify(feedArgs));
res = rp().querySelector('[data-apl-slot] .res');
check('B10:3r `✓ Fed North Ring · 4-7 +90.6 kW · 8 kW from Dockside · infused 86 α from you · block 2,591,352` + ⋯ (▲ Revoke allocation under it)',
  words(res.querySelector('[role="status"]')) === '✓ Fed North Ring · 4-7 +90.6 kW · 8 kW from Dockside · infused 86 α from you · block 2,591,352' && res.querySelector('button.more[aria-haspopup="menu"]') && !res.querySelector('[data-inverse]'), words(res));
res.querySelector('button.more').click();
await tick();
check('the line\'s ⋯: `Share` · separator · ▲ `Revoke allocation` (press and hold)',
  [...res.querySelectorAll('.menu > *')].map((x) => x.getAttribute('role') === 'separator' ? '──' : words(x).replace(/Press and hold.*$/, '').trim()).join(' | ') === 'Share | ── | Revoke allocation'
    && res.querySelector('.menu button.dz .sr[data-hold]'), [...res.querySelectorAll('.menu > *')].map(words).join(' | '));
await until(() => !rp().querySelector('[data-limit]') && words(rp().querySelector('[data-apl="state"]')), 5000);
check('B10:3r after: big `412` in text colour, meter `room 41 · 41 waiting · 5 a round`, no Limit line',
  !rbig().querySelector('.warn') && [...rp().querySelectorAll('[data-apl-meter] .lab .segs > span')].map(words).join(' · ') === 'room 41 · 41 waiting · 5 a round' && !rp().querySelector('[data-apl-meter]').classList.contains('zero') && !rp().querySelector('[data-limit]'),
  words(rp().querySelector('[data-apl-meter]')));
check('the plan slot prints the Order\'s state, no button: `Auto · running · 41 births waiting · next Night Raider`',
  words(rp().querySelector('[data-apl="state"]')) === 'Auto · running · 41 births waiting · next Night Raider' && !rp().querySelector('[data-apl="plan"]'), words(rp().querySelector('[data-apl="state"]')));
check('nothing is filled after the result', !rp().querySelector('.btn.pri'));
check('no page errors (Replicate)', errors.length === 0, errors.join(' | '));
dom.window.close();

// ══════════════════════════════════════════════════════════════════════════
// B8:2, B8:5, B8:5r — the Power section: Market Rent | Sell, the Feed Ticket in main
// ══════════════════════════════════════════════════════════════════════════
// r24 5I: Power's section is the Industry room (industry.test.mjs covers its
// Flow); power.js draws its Market and Power tabs, tested here (r24 Phase 7
// retired the old rail these once ran on).
console.log('— Power section (B8:2, B8:3, B8:5)');
dom = await load('?fixture=power#/power/market');
w = dom.window; d = w.document;
const host = () => d.getElementById('cmd-native-power');
// Your Power card (power.js): the panel with the meter and the kv rows.
const powerCard = () => host() && [...host().querySelectorAll('section.pnl')].find((x) => x.querySelector('.meter') && x.querySelector('dl.kv'));
await until(() => host() && host().querySelector('[data-card="market"] [data-offer]'), 20000);
const tabWords = () => [...d.querySelectorAll('#cmd-tabs [role="tab"]')].map((t) => words(t)).join(' | ');
check('Industry draws Power\'s tabs: Flow · Harvest · Alpha · Power · Market · Workforce', tabWords() === 'Overview | Flow | Harvest | Alpha | Power | Market | Workforce' && !d.getElementById('cmd-deck'), tabWords());
const mk = () => host().querySelector('[data-card="market"]');
check('Market offers separate provider, rate and reference cost in readable columns',
  words(mk().querySelector('h2')) === 'Market' && /1.0 kW for 600 blocks/.test(words(mk().querySelector('.energy-market-example')))
    && words(mk().querySelector('[data-offer="10-4"] .offer-rate')) === '1'
    && words(mk().querySelector('[data-offer="10-4"] .offer-cost')) === '600α'
    && words(mk().querySelector('[data-offer="10-11"] .offer-cost')) === '1.2Kα'
    && mk().querySelectorAll('thead th[scope="col"]').length === 6);
check('Rent ▸ named `Rent from Ridgeline 10-4`; Market\'s Rent · Sell is a radio group', mk().querySelector('[data-offer="10-4"] button').getAttribute('aria-label') === 'Rent from Ridgeline 10-4' && mk().querySelector('[role="radiogroup"][aria-label="Market"]'));
mk().querySelector('[data-offer="10-4"] button').click();
await until(() => host().querySelector('.pw-tk section[data-ticket="rent"] [data-plan]'), 5000);
tk = host().querySelector('.pw-tk section[data-ticket="rent"]');
check('B8:3 the Rent Ticket in main: Provider `Ridgeline · 10-4 · 1 α/kW·block · cheapest of 2 ▾`, Amount `1.0 kW`, Blocks `600 · ~53 min`',
  words(tk.querySelector('.pick')) === 'Ridgeline · 10-4 · 1 α/kW·block · cheapest of 2 ▾' && tk.querySelectorAll('.fld input')[0].value === '1KW' && tk.querySelectorAll('.fld input')[1].value === '600 · ~53 min', words(tk.querySelector('.pick')));
check('the app\'s rows: Cost `1.0 kW × 600 blocks × 1 = 600 α` (no second Cost) · Lands on `North Ring · share 1.5 → 1.54 kW` · power 92% → 92% · You · Signs `rent 1 · connect 1 · 2 signatures`',
  effOf(tk).join(' | ') === 'Cost: 1.0 kW × 600 blocks × 1 = 600 α | Lands on: North Ring · share 1.5 → 1.54 kW | Your power used: 92% → 92% | You: 4,820 → 4,220 α | Signs: rent 1 · connect 1 · 2 signatures', effOf(tk).join(' | '));
let rplanB = tk.querySelector('[data-plan="rent"]');
check('filled `Rent 1.0 kW · Ridgeline · 600 blocks · 600 α ⌘↵` (no Undo returns a Rent)',
  rplanB.classList.contains('pri') && [...rplanB.querySelectorAll('.pl')].map(words).join(' · ') === 'Rent 1KW · Ridgeline · 600 blocks · 600α Cmd Enter', words(rplanB));
check('the cards stand aside while the Ticket is open (one fill per window)', host().querySelector('.pw-body').classList.contains('hidden') && d.querySelectorAll('.btn.pri').length === 1);
keyOn(w, tk, 'Escape');
await tick();
check('Esc closes the Ticket; the section returns', !host().querySelector('.pw-tk section') && !host().querySelector('.pw-body').classList.contains('hidden'));
// Market Sell mode (B8:4w row shape)
mk().querySelector('[role="radio"]:not([aria-checked="true"])').click();
await tick();
check('Sell mode preserves your offer controls and comparable provider rates without rental buttons',
  readRow(mk().querySelector('[data-offer="mine"]')) === 'Vesk · 1-195 | your offer · none | Sell ▸'
    && !mk().querySelector('[data-offer="10-4"] button')
    && words(mk().querySelector('[data-offer="10-4"] .offer-rate')) === '1');
// Substations → Feed ▸ → the Feed Ticket in main (B8:5); the old route lands on Industry › Power.
w.location.hash = '#/power/substations';
await until(() => host().querySelector('[data-substation="4-7"] [data-act="feed"]') && powerCard(), 8000);
const pc = powerCard();
check('the Power card: `16.9 of 18.4 kW`, draw 92%, `1.5 kW free`, Capacity 18.4 kW · Allocated out 2 kW (the grid load, not an offer)',
  words(pc.querySelector('.rowx')) === '16.9KW of 18.4KW' && [...pc.querySelectorAll('.meter .lab span')].map(words).join('|') === 'draw|92%' && words(pc.querySelector('.pill.warn')) === '1.5KW free'
    && [...pc.querySelectorAll('dl.kv > *')].map(words).join('|') === 'Capacity|18.4KW|Allocated out|2KW', [...pc.querySelectorAll('dl.kv > *')].map(words).join('|'));
check('Substations: North Ring · 4-7 with its reason and `Feed ▸` (named, opens Ticket)',
  readRow(host().querySelector('[data-substation="4-7"]')) === 'North Ring · 4-7 | share 1.5 kW · Fenwick, Orrin + 4 replicants dark · pinged 06:46 | Feed ▸' && host().querySelector('[data-substation="4-7"] [data-act="feed"]').getAttribute('aria-label') === 'Feed North Ring · 4-7, opens Ticket',
  readRow(host().querySelector('[data-substation="4-7"]')));
host().querySelector('[data-substation="4-7"] [data-act="feed"]').click();
await until(() => host().querySelector('.pw-tk section[data-ticket="feed"] [data-plan]'), 5000);
tk = host().querySelector('.pw-tk section[data-ticket="feed"]');
check('B8:5 H2 `Feed · North Ring · 4-7`, header `as Vesk · 1-195 · built at block …`', words(tk.querySelector('h2')) === 'Feed · North Ring · 4-7' && /^as Vesk · 1-195 · built at block 2,591,340 · \d+ s$/.test(words(tk.querySelector('.pnl-h .hint'))), words(tk.querySelector('.pnl-h')));
const needed = [...tk.querySelectorAll('dl.eff[aria-label="Needed"] > div')].map((x) => words(x.querySelector('dt')) + ': ' + words(x.querySelector('dd')));
check('Needed, two read rows: `Dark · North Ring · 6 of 24 dark · need 1.8 kW · share 1.5 kW · guild` · `Your births · 41 waiting · room 0 · min share 1.8 kW`',
  needed.join(' | ') === 'Dark: North Ring · 6 of 24 dark · need 1.8KW · share 1.5KW · guild | Your births: 41 waiting · room 0 · min share 1.8KW', needed.join(' | '));
const lines = () => [...tk.querySelectorAll('.ckl')];
check('Amount, two `.ck` lines naming their payers: `8 kW · 6 dark · from Dockside · 0 α` (on) · `82.6 kW · your 41 births waiting · 86 α from you · ~2.1 α a birth` (on)',
  lines().length === 2 && /^8KW · 6 dark · from Dockside · 0α/.test(words(lines()[0])) && /^82\.56KW · your 41 births waiting · 86α from you · ~2\.1α a birth/.test(words(lines()[1]))
    && lines().every((l) => l.querySelector('[role="checkbox"]').getAttribute('aria-checked') === 'true'), lines().map(words).join(' | '));
check('focus lands on the first Amount line', d.activeElement === lines()[0].querySelector('[role="checkbox"]'));
check('Dark from ▾ `Dockside · 4-9 · share 2.5 → 2.0 kW ▾`', words(tk.querySelector('.fld .pick')) === 'Dockside · 4-9 · share 2.5 → 2KW ▾', words(tk.querySelector('.fld .pick')));
check('Effect (both lines) and Signs `infuse 1 · allocate 2 · connect 2 · 5 signatures`',
  effOf(tk).filter((x) => !/^(Dark|Your births):/.test(x)).join(' | ') === 'Effect: North Ring share 1.5 → 2.5 kW (cap) · room 41 | Back online: Fenwick, Orrin + 4 replicants | Dockside · 4-9: share 2.5 → 2.0 kW | Your power: 85% → 81% | You: 4,778.5 → 4,692.5 α | Signs: infuse 1 · allocate 2 · connect 2 · 5 signatures',
  effOf(tk).join(' | '));
let fp = () => tk.querySelector('[data-plan="feed"]');
check('filled `Feed North Ring +90.6 kW · 8 kW Dockside · 86 α from you ⌘↵`', fp().classList.contains('pri') && [...fp().querySelectorAll('.pl')].map(words).join(' · ') === 'Feed North Ring +90.56KW · 8KW Dockside · 86α from you Cmd Enter', words(fp()));
tk.querySelector('.fld .pick').click();
await tick();
check('Dark from\'s menu lists the treasury second (for an officer holding the Treasury right): `Orbital Hydro treasury · infuse 9 α → 8.6 kW`',
  [...tk.querySelectorAll('.menu [role="menuitem"]')].map(words).join(' | ') === 'Dockside · 4-9 · share 2.5 → 2KW | Orbital Hydro treasury · infuse 9α → 8.64KW', [...tk.querySelectorAll('.menu [role="menuitem"]')].map(words).join(' | '));
keyOn(w, tk.querySelector('.menu [role="menuitem"]'), 'Escape');
keyOn(w, lines()[1].querySelector('[role="checkbox"]'), ' ');
lines()[1].querySelector('[role="checkbox"]').click();
await until(() => /^Feed North Ring \+8KW · from Dockside/.test([...fp().querySelectorAll('.pl')].map(words).join(' · ')), 3000);
check('unchecking Your births: the dark-only plan `Feed North Ring +8 kW · from Dockside ⌘↵`, Signs `allocate 1 · connect 1 · 2 signatures`',
  [...fp().querySelectorAll('.pl')].map(words).join(' · ') === 'Feed North Ring +8KW · from Dockside Cmd Enter' && effOf(tk).slice(-1)[0] === 'Signs: allocate 1 · connect 1 · 2 signatures', [...fp().querySelectorAll('.pl')].map(words).join(' · ') + ' / ' + effOf(tk).slice(-1)[0]);
lines()[1].querySelector('[role="checkbox"]').click();
await until(() => /86α/.test(words(fp())), 3000);
keyOn(w, fp(), 'Enter');
await tick(60);
check('Enter does not sign a Feed (no Undo returns it)', signs(w, 'feed').length === 0);
keyOn(w, fp(), 'Enter', { metaKey: true });
await until(() => host().querySelector('.pw-res .res [role="status"]'), 5000);
res = host().querySelector('.pw-res .res');
check('⌘↵ signs; B8:5r `✓ Fed North Ring · 4-7 +90.6 kW · 8 kW from Dockside · infused 86 α from you · block 2,591,352` + ⋯',
  signs(w, 'feed').length === 1 && words(res.querySelector('[role="status"]')) === '✓ Fed North Ring · 4-7 +90.6 kW · 8 kW from Dockside · infused 86 α from you · block 2,591,352' && !!res.querySelector('button.more'), words(res));
await until(() => !host().querySelector('[data-substation="4-7"].warn'), 5000);
check('main returns to the section, re-read: North Ring no longer dark (its Feed ▸ row gone)', !host().querySelector('.pw-tk section') && !host().querySelector('[data-substation="4-7"] [data-act="feed"]'));
check('no page errors (section)', errors.length === 0, errors.join(' | '));
dom.window.close();

// ══════════════════════════════════════════════════════════════════════════
// Needs you · ⌘K · the Dossier: the same plan, the same result line
// ══════════════════════════════════════════════════════════════════════════
console.log('— the same acts from Needs you, ⌘K and the Dossier');
dom = await load('?fixture=power#/sitrep');
w = dom.window; d = w.document;
await until(() => w.StructsNeeds && w.StructsNeeds.count() === 4 && w.Ticket && w.Ticket.openers.infuse, 20000);
const rows = w.StructsNeeds.rows();
const powerRow = rows.filter((r) => r.plan.act === 'infuse')[0];
const box = d.body.appendChild(d.createElement('div'));
box.className = 'tk-root';
w.StructsNeeds.press(powerRow, { how: 'enter', host: box, slot: box });
await tick(100);
check('the Power row\'s Infuse is ⌘↵: Enter signs nothing', signs(w, 'infuse').length === 0);
w.StructsNeeds.press(powerRow, { how: 'cmd-enter', host: box, slot: box });
await until(() => box.querySelector('.res [role="status"]'), 5000);
check('⌘↵ on the Needs-you row signs Infuse in place: the same result line as the appliance',
  signs(w, 'infuse').length === 1 && words(box.querySelector('.res [role="status"]')) === '✓ Infused 1.5 α · +1.4 kW · block 2,591,348', words(box));
const darkRow = rows.filter((r) => r.plan.act === 'feed')[0];
box.textContent = '';
w.StructsNeeds.press(darkRow, { how: 'enter', host: box, slot: box });
await until(() => box.querySelector('section[data-ticket="feed"] [data-plan]'), 5000);
check('the North Ring row (▸) opens the one Feed Ticket in its host: same H2, same plan',
  words(box.querySelector('section[data-ticket="feed"] h2')) === 'Feed · North Ring · 4-7' && [...box.querySelectorAll('[data-plan="feed"] .pl')].map(words).join(' · ') === 'Feed North Ring +90.56KW · 8KW Dockside · 86α from you Cmd Enter');
w.Ticket.current && w.Ticket.current.close('cancel');
// The Dossier's bar (Ticket.open routes a chain act to its opener).
box.textContent = '';
await w.Ticket.open(box, { act: 'feed', subject: { kind: 'substation', id: '4-7' }, slot: box });
await until(() => box.querySelector('section[data-ticket="feed"] [data-plan]'), 5000);
check('Ticket.open(feed) from a substation Dossier draws the same Feed Ticket', words(box.querySelector('section[data-ticket="feed"] h2')) === 'Feed · North Ring · 4-7');
w.Ticket.current && w.Ticket.current.close('cancel');
check('the verb table makes the Power acts live (StructsVerbs.LIVE)', ['infuse', 'rent', 'sell', 'withdraw', 'feed'].every((k) => w.StructsVerbs.live(k)) && ['infuse', 'rent', 'sell', 'withdraw_offer', 'feed', 'withdraw'].every((k) => w.Ticket.handles(k)));
check('no page errors (Needs you)', errors.length === 0, errors.join(' | '));
dom.window.close();

// An energy card without `load_mw`: no Allocated out row (never a made-up 0).
console.log('— no load_mw');
dom = await load('?fixture=power&noload=1#/power/power');
w = dom.window; d = w.document;
await until(() => powerCard(), 20000);
{
  const kv = [...powerCard().querySelectorAll('dl.kv > *')].map(words).join('|');
  check('no load_mw: the Power card draws Capacity alone, no Allocated out row', kv === 'Capacity|18.4KW', kv);
}
dom.window.close();

// Escaping: a hostile provider name and guild name reach the page as text.
console.log('— escaping');
dom = await load('?fixture=power#/power/market');
w = dom.window; d = w.document;
await until(() => w.__HARNESS_FIXTURES__ && w.__HARNESS_POWER__, 10000);
const base = w.__HARNESS_FIXTURES__.terminal_energy;
w.__HARNESS_FIXTURES__.terminal_energy = function () { const e = base(); e.offers[0].owner = '<img src=x onerror="window.__PWN__=1">Ridge'; return e; };
await until(() => host() && host().querySelector('[data-card="market"] [data-offer]'), 20000);
await w.Power.render(host(), 'market');
await tick(200);
check('a provider name with markup is drawn as text, never as an element', !w.__PWN__ && !host().querySelector('[data-card="market"] img') && /<img src=x/.test(words(host().querySelector('[data-card="market"]'))));
// Incomplete observations must not imply free power or no agreements.
w.__HARNESS_FIXTURES__.terminal_energy = function () {
  const e = base(); delete e.offers[0].rate_ualpha_per_mw_block; delete e.rentals; return e;
};
await w.Power.render(host(), 'market');
check('unknown rate is unavailable and cannot open a misleading zero-price rental',
  words(host().querySelector('[data-offer="10-4"] .offer-rate')) === 'Unavailable'
    && host().querySelector('[data-offer="10-4"] [data-act="rent"]').disabled);
check('missing rental observations are distinguished from no active agreements', /Agreement observations unavailable/.test(words(host().querySelector('[data-card="agreements"]'))));
w.__HARNESS_FIXTURES__.terminal_energy = function () {
  const e = base(); e.selling = { provider_id: '10-8', offered_mw: 1000000, access: 'open', rate: 1 }; return e;
};
await w.Power.render(host(), 'market');
[...host().querySelectorAll('[role="radio"]')].find(b => b.textContent === 'Sell').click();
const withdrawal = host().querySelector('[data-act="withdraw_offer"]');
check('an active offer exposes withdrawal review', !!withdrawal);
if (withdrawal) {
  withdrawal.click();
  await until(() => host().querySelector('[data-ticket="withdraw_offer"]'), 5000);
  check('withdrawal uses the existing native Ticket', !!host().querySelector('[data-ticket="withdraw_offer"]'));
}
dom.window.close();

console.log(failures ? failures + ' failing check(s)' : 'all checks passed');
process.exit(failures ? 1 : 0);
