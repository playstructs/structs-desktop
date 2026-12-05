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
// r24 Phase 7 retired guild.js's own Requests and Power views (the room's one
// inbox and Industry replace them); Members is Guild command's Overview, drawn
// here straight into a host of its own. The Approve Ticket opens the way the app
// opens it: Ticket.openers.approve (a Needs-you row, the room's inbox).
async function view(query, tab) {
  const dom = await load(query + '#/guild/yours');
  const w = dom.window, d = w.document;
  await until(() => w.GuildSection && w.Command && w.Ticket && d.getElementById('cmd-main'), 20000);
  const h = d.getElementById('cmd-main').appendChild(d.createElement('div'));
  h.id = 'gld-view';
  h.className = 'cmd-native';
  w.GuildSection.render(h, tab, { command: w.Command });
  return dom;
}
function approveOpen(w, ids) {
  return w.Ticket.openers.approve({ act: 'approve', args: { guild_id: '0-1', player_ids: ids } }, 'enter', {});
}
console.log('— Requests: the section view is retired (r24 Phase 7)');
let dom = await view('?fixture=guild', 'requests');
let w = dom.window, d = w.document;
const sec = () => d.getElementById('gld-view');
await until(() => sec() && sec().querySelector('[data-show]'), 20000);
check('guild.js draws Members whatever tab is asked (Requests and Power are gone)', !!sec().querySelector('[data-card="members"]') && !sec().querySelector('[data-card="requests"], [data-card="needs"], [data-card="subs"]'));
check('…and registers no section of its own', !w.CommandNative.guild);

// B11:2 (one request): the Approve Ticket in the guild's Dossier pane
console.log('— the Approve Ticket (B11:2, 2r)');
approveOpen(w, ['1-3402']);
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
res.querySelector('button.door.more').click();
const mi = () => [...res.querySelectorAll('.menu [role="menuitem"]')];
check('the result\'s ⋯: ▲ Remove from guild · Saltglass (press and hold)', mi().map((b) => (b.classList.contains('dz') ? '▲ ' : '') + words(b).replace(/ Press and hold.*$/, '')).join(',') === '▲ Remove from guild · Saltglass');
key(mi()[0], ' ');
await tick(1150);
await until(() => signs(w).length === 2);
check('held: mcp_ticket_sign {act:guild_kick, args:{player 1-3402}}', signs(w)[1] && signs(w)[1].act === 'guild_kick' && signs(w)[1].args.player === '1-3402', JSON.stringify(signs(w)));
dom.window.close();

// B11:2 — two requests, one Ticket
console.log('— two requests, one Approve (B11:2)');
dom = await load('?fixture=guild&requests=2#/guild/yours');
w = dom.window; d = w.document;
await until(() => w.Ticket && w.Ticket.openers && w.Ticket.openers.approve && w.StructsNeeds && w.StructsNeeds.rows().some((r) => r.plan && r.plan.act === 'approve'), 20000);
approveOpen(w, ['1-3402', '1-3419']);
const tk2 = await until(() => { const t = d.getElementById('dossier-pane').querySelector('section[data-ticket="approve"]'); return t && t.querySelector('[data-plan="approve"]') ? t : null; }, 6000);
check('`Approve 2`: Dockside 12 → 14 connections · share 2.5 kW · Saltglass 1.4 kW · Lumen 1.2 kW · online · approve 2 · 2 signatures', eff(tk2).join(' | ') === 'Effect: Dockside · 4-9 · 12 → 14 connections · share 2.5 kW | Members: Saltglass 1.4 kW · Lumen 1.2 kW · online | Signs: approve 2 · 2 signatures', eff(tk2).join(' | '));
check('…the Power from line: `North Ring · 4-7 · share 1.5 → 1.38 kW`', words(tk2.querySelector('.fld .warn')) === 'North Ring · 4-7 · share 1.5 → 1.38 kW');
tk2.querySelector('[data-gld="power-from"]').click();
const nr = await until(() => [...tk2.querySelectorAll('.menu [role="menuitem"]')].find((b) => /North Ring/.test(words(b))));
nr.click();
await until(() => /North Ring/.test(eff(tk2)[0]));
check('Power from North Ring: 24 → 26 connections · share 1.38 kW, Members dark (amber): the plan draws plain', /North Ring · 4-7 · 24 → 26 connections · share 1\.4 kW|North Ring · 4-7 · 24 → 26 connections · share 1\.38 kW/.test(eff(tk2)[0]) && /dark$/.test(eff(tk2)[1])
  && !tk2.querySelector('[data-plan="approve"]').classList.contains('pri'), eff(tk2).join(' | '));
key(tk2, 'Escape');
await until(() => !d.getElementById('dossier-pane').querySelector('section[data-ticket="approve"]'));
check('Esc closes it', !d.getElementById('dossier-pane').querySelector('section[data-ticket="approve"]'));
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
dom = await view('?fixture=guild', 'members');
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
dom.window.close();

// Follow-up: the Rank field (B11:2), once the app takes approve's rank.
console.log('— Approve · Rank (B11:2, follow-up)');
dom = await load('?fixture=guild&rank=1#/guild/yours');
w = dom.window; d = w.document;
await until(() => w.Ticket && w.Ticket.openers && w.Ticket.openers.approve, 20000);
approveOpen(w, ['1-3402']);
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
dom = await view('?fixture=guild&hostile=1', 'members');
w = dom.window; d = w.document;
await until(() => sec() && sec().querySelector('[data-show]'), 20000);
approveOpen(w, ['1-666']);
await until(() => d.querySelector('section[data-ticket="approve"] [data-plan="approve"]'), 6000);
await tick(300);
check('a hostile request name is text in the Approve Ticket', !w.__PWN__ && !d.querySelector('img[src="x"]') && /<img src=x/.test(words(d.querySelector('section[data-ticket="approve"]'))));
w.GuildSection.render(sec(), 'members', { command: w.Command });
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
