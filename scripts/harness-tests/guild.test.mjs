// Guild: Command's Guild section (DESIGN §2 Offline members, §3a rows 3–4, §5c
// Approve, §8 Members, §8a, §8b "Approve carries the substation"; boards B11:1–3; P4-G).
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/guild.test.mjs
//
// World: `?fixture=guild` (Orbital Hydro 0-1: 40 members, 4 officers, Fenwick and
// Orrin offline on North Ring 4-7 since 06:40; North Ring share 1.5 kW · 6 dark,
// Dockside 4-9 share 2.5 kW at cap; Saltglass asks to join, &requests=2 adds Lumen;
// &hostile=1 adds a request and a member whose names are markup). Approve signs
// through mcp_ticket_sign in P4-R's shapes.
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
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const fold = (s) => String(s || '').replace(/[\s ]+/g, ' ').trim();
const words = (n) => fold(n && n.textContent);
const RECENT = JSON.stringify([{ player: '1-311', name: 'Orrin' }, { player: '0-1', name: 'Orbital Hydro' }, { player: '1-208', name: 'Fenwick' }]);

function memStorage(w, seed) {
  const mem = new Map(Object.entries(seed || {}));
  Object.defineProperty(w, 'localStorage', { configurable: true, value: {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); },
    removeItem: (k) => { mem.delete(k); }, clear: () => mem.clear(),
  } });
}
function load(query, seed) {
  return JSDOM.fromFile(harness, {
    url: pathToFileURL(harness).href + query, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) {
      memStorage(w, seed);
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
const key = (el, k, o = {}) => el.dispatchEvent(new el.ownerDocument.defaultView.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, o)));
function type(inp, v) { inp.value = v; inp.dispatchEvent(new inp.ownerDocument.defaultView.Event('input', { bubbles: true })); }
const signs = (w) => w.__HARNESS_P4G__.signs;

const status = (n) => words(n && n.querySelector('[role="status"]')).replace(/^✓\s?/, '');
const eff = (t) => [...t.querySelectorAll('dl.eff > div')].map((x) => words(x.querySelector('dt')) + ': ' + words(x.querySelector('dd')));

// ══════════════════════════════════════════════════════════════════════════
// B11:1 — Requests
// ══════════════════════════════════════════════════════════════════════════
console.log('— Requests (B11:1)');
let dom = await load('?fixture=guild&rooms=0#/guild/requests');
let w = dom.window, d = w.document;
const sec = () => d.getElementById('cmd-native-guild');
await until(() => sec() && sec().querySelector('[data-card="requests"] [data-request]') && sec().querySelector('[data-card="needs"]'), 20000);
const tabs = () => [...d.querySelectorAll('#cmd-tabs [role="tab"]')];
check('tabs Members · Requests · Power · Ranks · Treasury; Requests carries its violet badge 1 ("Requests, 1 waiting")', tabs().map((t) => t.firstChild.textContent).join(',') === 'Members,Requests,Power,Ranks,Treasury'
  && words(d.querySelector('#cmd-tabs [data-tab="requests"] .badge')) === '1' && d.querySelector('#cmd-tabs [data-tab="requests"]').getAttribute('aria-label') === 'Requests, 1 waiting');
const req = () => sec().querySelector('[data-request="1-3402"]');
check('one request: H2 Requests; Saltglass · 1-3402 (Dossier link), `asks to join · 06:58 · needs 1.4 kW`', words(sec().querySelector('[data-card="requests"] h2')) === 'Requests'
  && words(req().querySelector('a.t')) === 'Saltglass · 1-3402' && words(req().querySelector('.s2')) === 'asks to join · 06:58 · needs 1.4 kW' && !!req().querySelector('.lead .pfp'));
const ap = () => sec().querySelector('[data-gld="approve"]');
check('the selected row\'s filled `Approve · Dockside ▸` (a choice is left: no keycap), then ⋯', req().classList.contains('sel') && words(ap()) === 'Approve · Dockside ▸' && ap().classList.contains('pri') && !ap().querySelector('.kbd')
  && ap().getAttribute('aria-label') === 'Approve, Dockside. Opens Ticket.' && !!req().querySelector('.pg .door.more'), words(ap()));
const needRow = () => sec().querySelector('[data-card="needs"] [data-need="dark:4-7"]');
check('Needs you · Guild · 1: North Ring · 4-7 (amber), its reason + `since 06:40`, plain Feed plan, ▾, ⋯', words(sec().querySelector('[data-card="needs"] h2')) === 'Needs you · Guild · 1'
  && needRow().classList.contains('warn') && /share 1\.5 kW · Fenwick, Orrin \+ 4 replicants dark · pinged 06:46 · since 06:40/.test(words(needRow().querySelector('.s2')))
  && /^Feed North Ring \+90\.6 kW/.test(words(needRow().querySelector('.pg .btn'))) && !needRow().querySelector('.pg .btn.pri') && !!needRow().querySelector('[data-gld="feed-alts"]'));
check('one fill in view (the Approve)', sec().querySelectorAll('.btn.pri').length === 1);
const kv = [...sec().querySelectorAll('[data-card="guild"] dt')].map((t) => words(t) + '=' + words(t.nextElementSibling));
check('Orbital Hydro · 0-1: Members 40 · 31 online · Power 80 kW in · 2 substations · Token · Requests 1 · Treasury · You officer · rank 3',
  kv.join(' | ') === 'Members=40 · 31 online | Power=80 kW in · 2 substations | Token=0.40 α per token | Requests=1 | Treasury=2,400 α · Vesk holds the right | You=officer · rank 3', kv.join(' | '));
const subs = [...sec().querySelectorAll('[data-card="subs"] .meter')].map((m) => words(m.querySelector('.lab')) + (m.querySelector('.lab .warn') ? ' [warn]' : ''));
check('Substations: North Ring share 1.5 kW · cap 2.5 kW · 6 dark (amber) · Dockside share 2.5 kW · at cap', subs.join(' | ') === 'North Ring · 4-7share 1.5 kW · cap 2.5 kW · 6 dark [warn] | Dockside · 4-9share 2.5 kW · at cap', subs.join(' | '));

// B11:2 (one request): the Approve Ticket in the guild's Dossier pane
console.log('— the Approve Ticket (B11:2, 2r)');
ap().click();
const pane = () => d.getElementById('dossier-pane');
const tk = await until(() => { const t = pane().querySelector('section[data-ticket="approve"]'); return t && t.querySelector('[data-plan="approve"]') ? t : null; }, 6000);
check('it opens in the guild\'s Dossier (Approve is a Guild verb): header and vitals stay, tabs and bar step aside', !!tk && pane().getAttribute('data-id') === '0-1' && !pane().querySelector('.dos-v').classList.contains('hidden')
  && [...pane().children].filter((c) => c.querySelector && (c.querySelector('[role="tab"]') || c.classList.contains('vbar'))).every((c) => c.classList.contains('hidden')));
check('header `Approve 1` · as Vesk · 1-195 · built at block 2,591,340', /^Approve 1.*as Vesk · 1-195 · built at block 2,591,340/.test(words(tk.querySelector('.pnl-h'))), words(tk.querySelector('.pnl-h')));
const pf = () => tk.querySelector('[data-gld="power-from"]');
check('Power from ▾ `Dockside · 4-9 · share 2.5 kW` (the first with room); described by why not the entry: `North Ring · 4-7 · share 1.5 → 1.44 kW`',
  words(pf()) === 'Dockside · 4-9 · share 2.5 kW ▾' && words(d.getElementById(pf().getAttribute('aria-describedby'))) === 'North Ring · 4-7 · share 1.5 → 1.44 kW', words(pf()) + ' / ' + words(tk.querySelector('.fld .warn')));
check('Effect · Members · Signs (Members from the request\'s own need)', eff(tk).join(' | ') === 'Effect: Dockside · 4-9 · 12 → 13 connections · share 2.5 kW | Members: Saltglass 1.4 kW · online | Signs: approve 1 · 1 signature', eff(tk).join(' | '));
const plan = () => tk.querySelector('[data-plan="approve"]');
check('plan `Approve 1 · Saltglass · Dockside · 4-9 ⌘↵` (three phrases; no Undo returns an approval)', [...plan().querySelectorAll('.pl')].map(words).join(' / ') === 'Approve 1 / Saltglass / Dockside · 4-9 Cmd Enter'
  && plan().classList.contains('pri') && plan().getAttribute('aria-label') === 'Approve 1, Saltglass, Dockside · 4-9', [...plan().querySelectorAll('.pl')].map(words).join(' / ') + ' | ' + plan().getAttribute('aria-label'));
check('focus lands on Power from', d.activeElement === pf());
check('main shows where the request would draw (`Where Saltglass draw`): North Ring amber, Dockside chosen', words(sec().querySelector('[data-card="where"] h2')) === 'Where Saltglass draw'
  && sec().querySelector('[data-where="4-7"]').classList.contains('warn') && sec().querySelector('[data-where="4-9"]').classList.contains('sel')
  && /share 1\.5 → 1\.44 kW/.test(words(sec().querySelector('[data-where="4-7"] .lab'))) && /need 1\.8 kW · 6 dark/.test(words(sec().querySelector('[data-where="4-7"] .lab'))));
key(plan(), 'Enter');
await tick(150);
check('Enter does not sign it', signs(w).length === 0);
key(plan(), 'Enter', { metaKey: true });
const res = await until(() => pane().querySelector('p.res[data-result="approve"]'), 6000);
check('⌘↵: mcp_ticket_sign {act:approve, args:{guild_id 0-1, requests [1-3402], substation 4-9}}', JSON.stringify(signs(w)) === JSON.stringify([{ act: 'approve', args: { guild_id: '0-1', requests: ['1-3402'], substation: '4-9' } }]), JSON.stringify(signs(w)));
check('`✓ Approved Saltglass on Dockside · 4-9 · block 2,591,345` (text-only status) + ⋯; no rose control on the line', status(res) === 'Approved Saltglass on Dockside · 4-9 · block 2,591,345' && !!res.querySelector('button.door.more') && !res.querySelector('.dz, button.lb'), status(res));
await until(() => pane().querySelector('.gld-took'));
check('under it, the substation that took them: `Dockside · 4-9 · 13 connections · share 2.5 kW`', words(pane().querySelector('.gld-took')) === 'Dockside · 4-9 · 13 connections · share 2.5 kW', words(pane().querySelector('.gld-took')));
check('the line sits under the vitals', (() => { const v = pane().querySelector('.dos-v'); let n = v; while (n && !(n.contains && n.contains(res))) n = n.nextElementSibling; return !!n; })());
await until(() => !d.querySelector('#cmd-tabs [data-tab="requests"] .badge') && !sec().querySelector('[data-card="requests"]'));
check('the request resolves: the Requests tab drops its badge; the Guild section counts 1 (the rail, `?rooms=0`)', !d.querySelector('#cmd-tabs [data-tab="requests"] .badge') && words(d.querySelector('#cmd-rail [data-section="guild"] .badge')) === '1');
res.querySelector('button.door.more').click();
const mi = () => [...res.querySelectorAll('.menu [role="menuitem"]')];
check('the result\'s ⋯: ▲ Remove from guild · Saltglass (press and hold)', mi().map((b) => (b.classList.contains('dz') ? '▲ ' : '') + words(b).replace(/ Press and hold.*$/, '')).join(',') === '▲ Remove from guild · Saltglass');
key(mi()[0], ' ');
await tick(1150);
await until(() => signs(w).length === 2);
check('held: mcp_ticket_sign {act:guild_kick, args:{player 1-3402}}', signs(w)[1] && signs(w)[1].act === 'guild_kick' && signs(w)[1].args.player === '1-3402', JSON.stringify(signs(w)));
dom.window.close();

// B11:1b / B11:2 — two requests, one Ticket
console.log('— two requests, one Approve (B11:1b, B11:2)');
dom = await load('?fixture=guild&rooms=0&requests=2#/guild/requests');
w = dom.window; d = w.document;
await until(() => sec() && sec().querySelectorAll('[data-card="requests"] [data-request]').length === 2, 20000);
const all = () => sec().querySelector('[data-gld="all"]');
check('`Requests · 2` with Select all in the header (checked, "Select all, 2"); each row a checkbox "Select ‹name›"', words(sec().querySelector('[data-card="requests"] h2')) === 'Requests · 2' && all().getAttribute('aria-checked') === 'true'
  && all().getAttribute('aria-label') === 'Select all, 2' && [...sec().querySelectorAll('[data-request] .ck')].map((c) => c.getAttribute('aria-label') + ':' + c.getAttribute('aria-checked')).join(',') === 'Select Saltglass:true,Select Lumen:true');
const hint2 = words(sec().querySelector('[data-card="requests"] p.hint'));
check('the tab badge counts its rows (2); one plan `Approve 2 · Dockside ▸` with the row\'s reason', words(d.querySelector('#cmd-tabs [data-tab="requests"] .badge')) === '2' && words(sec().querySelector('[data-gld="approve"]')) === 'Approve 2 · Dockside ▸'
  && hint2 === 'Saltglass, Lumen · ask to join · North Ring 6 dark · 06:58, 07:14', hint2 + ' / ' + words(d.querySelector('#cmd-tabs [data-tab="requests"]')));
sec().querySelector('[data-request="1-3419"] .ck').click();
await tick(50);
check('unchecking Lumen: Select all reads mixed; the plan is `Approve · Dockside ▸` for the other', all().getAttribute('aria-checked') === 'mixed' && words(sec().querySelector('[data-gld="approve"]')) === 'Approve · Dockside ▸');
all().click();
await tick(50);
check('Select all checks both again', all().getAttribute('aria-checked') === 'true' && words(sec().querySelector('[data-gld="approve"]')) === 'Approve 2 · Dockside ▸');
sec().querySelector('[data-gld="approve"]').click();
const tk2 = await until(() => { const t = d.getElementById('dossier-pane').querySelector('section[data-ticket="approve"]'); return t && t.querySelector('[data-plan="approve"]') ? t : null; }, 6000);
check('`Approve 2`: Dockside 12 → 14 connections · share 2.5 kW · Saltglass 1.4 kW · Lumen 1.2 kW · online · approve 2 · 2 signatures', eff(tk2).join(' | ') === 'Effect: Dockside · 4-9 · 12 → 14 connections · share 2.5 kW | Members: Saltglass 1.4 kW · Lumen 1.2 kW · online | Signs: approve 2 · 2 signatures', eff(tk2).join(' | '));
check('…the Power from line: `North Ring · 4-7 · share 1.5 → 1.38 kW`; main: `Where Saltglass and Lumen draw`', words(tk2.querySelector('.fld .warn')) === 'North Ring · 4-7 · share 1.5 → 1.38 kW' && words(sec().querySelector('[data-card="where"] h2')) === 'Where Saltglass and Lumen draw');
tk2.querySelector('[data-gld="power-from"]').click();
const nr = await until(() => [...tk2.querySelectorAll('.menu [role="menuitem"]')].find((b) => /North Ring/.test(words(b))));
nr.click();
await until(() => /North Ring/.test(eff(tk2)[0]));
check('Power from North Ring: 24 → 26 connections · share 1.38 kW, Members dark (amber): the plan draws plain', /North Ring · 4-7 · 24 → 26 connections · share 1\.4 kW|North Ring · 4-7 · 24 → 26 connections · share 1\.38 kW/.test(eff(tk2)[0]) && /dark$/.test(eff(tk2)[1])
  && !tk2.querySelector('[data-plan="approve"]').classList.contains('pri') && sec().querySelector('[data-where="4-7"]').classList.contains('sel'), eff(tk2).join(' | '));
key(tk2, 'Escape');
await until(() => !d.getElementById('dossier-pane').querySelector('section[data-ticket="approve"]'));
check('Esc closes it: the pane gets its tabs back, main its cards', !sec().querySelector('[data-card="where"]') && !!sec().querySelector('[data-card="guild"]'));
// A Needs-you row's `Approve 2 · Dockside ▸` lands in the same Ticket (Ticket.openers.approve).
const row = w.StructsNeeds.rows().find((r) => r.plan && r.plan.act === 'approve');
const slot = d.createElement('div'); d.body.appendChild(slot);
w.StructsNeeds.press(row, { how: 'enter', host: slot, slot: slot });
const tk3 = await until(() => { const t = slot.querySelector('section[data-ticket="approve"]'); return t && t.querySelector('[data-plan="approve"]') ? t : null; });
check('the Needs-you row (needs_you.rs: player_ids, substation_id) opens the one Approve Ticket on its substation', !!tk3 && tk3.getAttribute('data-approve') === '1-3402,1-3419' && /Dockside · 4-9/.test(words(tk3.querySelector('[data-gld="power-from"]'))));
key(tk3, 'Escape');
dom.window.close();

// ══════════════════════════════════════════════════════════════════════════
// B11:3 — Members → Offline members
// ══════════════════════════════════════════════════════════════════════════
console.log('— Members (B11:3)');
dom = await load('?fixture=guild&rooms=0#/guild/members');
w = dom.window; d = w.document;
await until(() => sec() && sec().querySelector('[data-show]'), 20000);
const showW = () => [...sec().querySelectorAll('[data-show]')].map((b) => words(b) + ':' + b.getAttribute('aria-checked')).join(',');
check('Show: All 40 · Offline 2 · Officers 4 (a radiogroup labelled Show); Group by: None ▾', showW() === 'All 40:true,Offline 2:false,Officers 4:false'
  && d.getElementById(sec().querySelector('[role="radiogroup"]').getAttribute('aria-labelledby')).textContent === 'Show' && words(sec().querySelector('[data-gld="group"]')) === 'Group by: None ▾', showW());
check('All: 40 member rows', sec().querySelectorAll('[data-member]').length === 40);
key(sec().querySelector('[data-show="all"]'), 'ArrowRight');
await tick(30);
check('→ moves to Offline 2 (and keeps focus on it)', showW().indexOf('Offline 2:true') >= 0 && d.activeElement === sec().querySelector('[data-show="offline"]'));
const offCard = () => sec().querySelector('[data-card="members"]');
check('`Offline members` (amber card): Fenwick and Orrin', words(offCard().querySelector('h2')) === 'Offline members' && offCard().classList.contains('warn')
  && [...offCard().querySelectorAll('[data-member]')].map((r) => r.getAttribute('data-member')).join(',') === '1-208,1-311');
const orr = offCard().querySelector('[data-member="1-311"]');
check('a row: `rank 10 · North Ring · 4-7 · planet 2-5130 · offline since 06:40`, the Offline pill (amber), its Room ›', words(orr.querySelector('.s2')) === 'rank 10 · North Ring · 4-7 · planet 2-5130 · offline since 06:40'
  && words(orr.querySelector('.pill.warn')) === 'Offline' && words(orr.querySelector('a.door')) === 'Room ›', words(orr.querySelector('.s2')));
const cause = offCard().querySelector('[data-gld="cause"]');
check('the shared cause once: `Both on` · `North Ring · 4-7 ›` · `share 1.5 kW · 6 dark` (amber pill)', !!cause && words(cause.querySelector('.t')) === 'Both on' && words(cause.querySelector('a.door')) === 'North Ring · 4-7 ›'
  && words(cause.querySelector('.pill.warn')) === 'share 1.5 kW · 6 dark');
cause.querySelector('a.door').click();
check('…its door opens North Ring\'s Dossier', d.getElementById('dossier-pane').getAttribute('data-id') === '4-7');
orr.querySelector('a.door').click();
await tick(30);
check('Room › opens the member\'s room (matrix_open)', w.__HARNESS_P4G__.calls.some((c) => c.cmd === 'matrix_open' && c.args.subject === '1-311'));
const act = [...sec().querySelectorAll('[data-card="activity"] .fl')].map(words);
check('Guild activity: 4 lines, GUILD and REGISTRY, newest first', act.length === 4 && /^06:58 ?GUILD Saltglass/.test(act[0]) && /REGISTRY North Ring/.test(act[3]), act.join(' | '));
sec().querySelector('[data-show="officers"]').click();
await tick(30);
check('Officers: 4 rows', words(sec().querySelector('[data-card="members"] h2')) === 'Officers' && sec().querySelectorAll('[data-member]').length === 4);
sec().querySelector('[data-show="all"]').click();
await tick(20);
sec().querySelector('[data-gld="group"]').click();
await until(() => sec().querySelector('.menu'));
[...sec().querySelectorAll('.menu [role="menuitem"]')].find((b) => words(b) === 'Substation').click();
await tick(30);
check('Group by Substation: headings per substation', [...sec().querySelectorAll('[data-card="members"] h3')].map(words).join(',') === 'North Ring · 4-7,Dockside · 4-9' && words(sec().querySelector('[data-gld="group"]')) === 'Group by: Substation ▾');

// Power: the Feed from Guild (power.js's Feed Ticket, P4-P)
console.log('— Power: Feed from Guild (B11:4)');
let fed = null;
w.Power.feed = (subject, opts) => { fed = { subject, opts }; return Promise.resolve(null); };
d.querySelector('#cmd-tabs [data-tab="power"]').click();
await until(() => sec().getAttribute('data-tab') === 'power' && sec().querySelector('[data-gld="feed-alts"]'));
check('Power: the guild\'s Feed row and the substations', !!sec().querySelector('[data-need="dark:4-7"]') && !!sec().querySelector('[data-card="subs"]'));
sec().querySelector('[data-gld="feed-alts"]').click();
const ch = await until(() => [...sec().querySelectorAll('.menu [role="menuitem"]')].find((b) => /Change amount/.test(words(b))));
check('▾ holds `Change amount ▸`', words(ch) === 'Change amount ▸');
ch.click();
await tick(30);
check('…which opens the Feed Ticket in main on North Ring, Your births on (Power.feed)', !!fed && fed.subject.substation === '4-7' && fed.opts.births === true && fed.opts.host === sec().querySelector('.gld-tk'));
d.querySelector('#cmd-tabs [data-tab="ranks"]').click();
await until(() => d.getElementById('cmd-deck') && !d.getElementById('cmd-deck').classList.contains('hidden'));
check('Ranks stays the deck: the native host steps aside (owns() = Members, Requests, Power)', sec().classList.contains('hidden') && !d.getElementById('cmd-deck').classList.contains('hidden'));
dom.window.close();

// Follow-up: the Rank field (B11:2), once the app takes approve's rank.
console.log('— Approve · Rank (B11:2, follow-up)');
dom = await load('?fixture=guild&rooms=0&rank=1#/guild/requests');
w = dom.window; d = w.document;
await until(() => sec() && sec().querySelector('[data-gld="approve"]'), 20000);
sec().querySelector('[data-gld="approve"]').click();
const tkr = await until(() => { const t = d.querySelector('section[data-ticket="approve"]'); return t && t.querySelector('[data-plan="approve"]') && t.querySelector('[data-gld="rank"]') ? t : null; }, 6000);
const rk = () => tkr.querySelector('[data-gld="rank"]');
const pickOrder = tkr ? [...tkr.querySelectorAll('.fld .pick')].map((x) => x.getAttribute('data-gld')).join(',') : '';
check('Rank draws after Power from, on the entry rank: `Entry · rank 101 ▾`; Signs approve 1 · 1 signature', !!tkr && pickOrder === 'power-from,rank' && words(rk()) === 'Entry · rank 101 ▾'
  && /Signs: approve 1 · 1 signature$/.test(eff(tkr).join(' | ')), pickOrder + ' / ' + (tkr ? words(rk()) : ''));
rk().click();
const rkItems = await until(() => { const m = [...d.querySelectorAll('.apl-menu [role="menuitem"]')]; return m.length ? m : null; });
check('Rank ▾ lists the entry rank, then the ranks members hold (numbers only)', !!rkItems && rkItems.map(words).join(',') === 'Entry · rank 101,rank 1,rank 2,rank 3,rank 10', rkItems && rkItems.map(words).join(','));
rkItems.find((b) => words(b) === 'rank 10').click();
await until(() => /rank 2 · 2 signatures/.test(eff(tkr).join(' | ')) || /rank 1 · 2 signatures/.test(eff(tkr).join(' | ')));
check('rank 10: the args carry it; Signs `approve 1 · rank 1 · 2 signatures`; the plan adds `rank 10`', words(rk()) === 'rank 10 ▾' && /Signs: approve 1 · rank 1 · 2 signatures$/.test(eff(tkr).join(' | '))
  && /rank 10/.test(words(tkr.querySelector('[data-plan="approve"]'))), eff(tkr).join(' | ') + ' / ' + words(tkr.querySelector('[data-plan="approve"]')));
dom.window.close();

// Escaping: names are other players' words.
dom = await load('?fixture=guild&rooms=0&hostile=1#/guild/requests');
w = dom.window; d = w.document;
await until(() => sec() && sec().querySelectorAll('[data-request]').length === 2, 20000);
check('a hostile request name is text', !w.__PWN__ && !sec().querySelector('[data-card="requests"] img[src="x"]') && /<img src=x/.test(words(sec().querySelector('[data-request="1-666"]'))));
sec().querySelector('[data-gld="approve"]').click();
await until(() => sec().querySelector('[data-card="where"]'));
await tick(300);
check('…and in the Where card and the Ticket', !w.__PWN__ && !d.querySelector('img[src="x"]'));
d.querySelector('#cmd-tabs [data-tab="members"]').click();
await until(() => sec().querySelector('[data-show]'));
sec().querySelector('[data-show="offline"]').click();
await tick(30);
check('a hostile member name in Offline members is text', !w.__PWN__ && /<img src=x/.test(words(sec().querySelector('[data-member="1-666"]'))));
dom.window.close();

// ══════════════════════════════════════════════════════════════════════════
// r24 5G — in the room, the guild you serve opens on this section's view
// ══════════════════════════════════════════════════════════════════════════
console.log('— The guild you serve, inside Guilds & Galaxy (r24 5G)');
dom = await load('?fixture=guild#/guild');
w = dom.window; d = w.document;
const row01 = await until(() => d.querySelector('.rg-tbl tr[data-guild="0-1"]'), 20000);
check('rooms on: #/guild is the room, Orbital Hydro one of Your guilds', !!row01 && !d.getElementById('cmd-parts'));
key(row01, 'Enter');
const gc = await until(() => d.querySelector('.rg-guild[data-open="0-1"][data-guild-command="0-1"] [data-gctab="members"][aria-selected="true"]'), 20000);
check('Enter on the guild you serve opens Guild command in the room (r24 6E; owner question 13)', !!gc && w.StructsScope.get() === 'guild:0-1');
key(gc, 'ArrowLeft');
const inRoom = await until(() => d.querySelector('.rg-guild[data-open="0-1"] [data-card="members"] [data-member]'), 20000);
check('…its Overview tab is this section\'s Members view', !!inRoom);
dom.window.close();

console.log(failures ? '\n' + failures + ' FAILED' : '\nall passed');
process.exit(failures ? 1 : 0);
