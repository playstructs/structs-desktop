// Cluster: the appliance and the section (DESIGN §2 Shared PoW, §6 Cluster, §8
// Cluster, §8b; boards B9:1–5; P4-G).
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/cluster.test.mjs
//
// World: `?fixture=cluster` (in sync with Orbital Hydro cluster, 14 pherals, 2.1 of
// 12.4 MH/s, cap 17%, Cluster sign holding with 2 proofs waiting, owed 42 α to
// Quell 24 · Ilse 12 · Pike 6; &stance=me, &nostatus=1, &hostile=1). The writes
// compose the app's crew commands (recorded in __HARNESS_P4G__.calls).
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

const calls = (w) => w.__HARNESS_P4G__.calls.map((c) => c.cmd);
const status = (n) => words(n && n.querySelector('[role="status"]')).replace(/^✓\s?/, '');
async function holdPress(w, el) { key(el, ' '); await tick(1150); }

// ══════════════════════════════════════════════════════════════════════════
// B9:1 — the appliance, in sync
// ══════════════════════════════════════════════════════════════════════════
console.log('— the Cluster appliance (B9:1)');
let dom = await load('?fixture=cluster&view=appliance&kind=cluster');
let w = dom.window, d = w.document;
await until(() => d.querySelector('.apl [data-apl-big]') && d.querySelector('.clu-to'), 20000);
const apl = () => d.querySelector('.apl');
check('window bar H1 `Cluster`; `In sync` pill · Orbital Hydro cluster (a ref) · 14 pherals', words(d.querySelector('.win-bar h1')) === 'Cluster' && words(d.querySelector('.apl-pre')) === 'In sync Orbital Hydro cluster · 14 pherals'
  && !!d.querySelector('.apl-pre .pill') && !d.querySelector('.apl-pre .pill.warn') && !!d.querySelector('.apl-pre a.ref'), words(d.querySelector('.apl-pre')));
check('big `2.1` with `MH/s to the cluster`, text colour', words(d.querySelector('[data-apl-big]')) === '2.1 MH/s to the cluster' && !d.querySelector('[data-apl-big] .big.warn'), words(d.querySelector('[data-apl-big]')));
const meter = () => d.querySelector('[data-apl-meter]');
const segsOf = () => [...meter().querySelectorAll('.bar i')].map((i) => (i.className || 'you') + ':' + i.style.width);
check('the machine meter: `own 10.3` · `12.4 MH/s`; own neutral 83.1%, cluster teal 16.9%, the tick at the cap (83%)',
  words(meter().querySelector('.lab')) === 'own 10.312.4 MH/s' && segsOf().join(',') === 'n:83.1%,you:16.9%' && meter().querySelector('.bar b').style.left === '83%', segsOf().join(',') + ' tick ' + meter().querySelector('.bar b').style.left);
check('no Limit line while in sync', !d.querySelector('[data-limit]'));
const seg = () => d.querySelector('.clu-to [role="radiogroup"]');
check('Contribute to, in place: a radiogroup (Orbital Hydro cluster checked · A friend), labelled', [...seg().querySelectorAll('[role="radio"]')].map((b) => words(b) + ':' + b.getAttribute('aria-checked')).join(',') === 'Orbital Hydro cluster:true,A friend:false'
  && d.getElementById(seg().getAttribute('aria-labelledby')).textContent === 'Contribute to');
const friend = () => d.querySelector('[data-clu="friend"]');
check('…the friend picker is aria-disabled and out of the Tab order', friend().getAttribute('aria-disabled') === 'true' && friend().tabIndex === -1);
check('no plan button: the plan slot holds Contribute to, then ⋯', !d.querySelector('[data-apl="plan"]') && !!d.querySelector('[data-apl="state"] .clu-to') && !!d.querySelector('[data-apl="more"]'));
d.querySelector('[data-apl="more"]').click();
const menuWords = () => [...d.querySelectorAll('.apl-menu > *')].map((x) => x.getAttribute('role') === 'separator' ? '──' : (x.classList.contains('dz') ? '▲ ' : '') + words(x).replace(/ Press and hold.*$/, ''));
check('⋯ is a menu: Hold Cluster work · ── · ▲ Switch to me', menuWords().join(' | ') === 'Hold Cluster work | ── | ▲ Switch to me ▸', menuWords().join(' | '));
key(d.querySelector('.apl-menu'), 'Escape');
const auto = () => d.querySelector('.apl-auto');
check('AUTO: the Cluster work switch (on), `Auto · running · set by YOU`', auto().querySelector('[role="switch"]').getAttribute('aria-checked') === 'true' && words(auto().querySelector('.who a.t')) === 'Cluster work'
  && [...auto().querySelectorAll('.s2 > span')].map(words).join(' · ') === 'Auto · running · set by YOU');
const capBtn = () => d.querySelector('[data-apl="knob-0"]');
check('the cap is a knob, once: `Cap 17% ▾` named "Cluster work cap, 17 percent"', words(capBtn()) === 'Cap 17% ▾' && capBtn().getAttribute('aria-label') === 'Cluster work cap, 17 percent' && d.querySelectorAll('[data-apl^="knob"]').length === 1);
check('the bounty row and its plain ▸ Send', /owed 42 α · since 06:10/.test(words(d.querySelector('[data-clu="bounty"]'))) && words(d.querySelector('[data-clu="send-bounty"]')) === 'Send 42 α · Quell, Ilse, Pike ▸');
check('the last 3 lines; doors `Open in Command ›` and `4 need you ›`', d.querySelectorAll('.apl .feed .fl').length === 3 && /ORDER Cluster work finished mine on 2-6120 for Ilse/.test(words(d.querySelector('.apl .feed .fl')))
  && words(d.querySelector('[data-apl="door-command"]')) === 'Open in Command ›' && words(d.querySelector('[data-apl="door-needs"]')) === '4 need you ›');
check('Says: "… Cluster work, Running, cap 17 percent. 42 alpha owed."', /Cluster work, Running, cap 17 percent\. 42 alpha owed\.$/.test(apl().getAttribute('aria-description')), apl().getAttribute('aria-description'));

// B9:2 — Contribute to · A friend · Ilse (signs nothing)
console.log('— Contribute to a friend (B9:2)');
seg().querySelector('[data-to="friend"]').click();
await until(() => d.querySelector('.apl-menu'));
check('A friend: the picker joins the Tab order, takes focus and opens its menu', friend().getAttribute('aria-disabled') == null && friend().tabIndex === 0
  && [...d.querySelectorAll('.apl-menu [role="menuitem"]')].map(words).join(',') === 'Ilse · 1-874,Quell · 1-529,Pike · 1-640');
[...d.querySelectorAll('.apl-menu [role="menuitem"]')][0].click();
const res1 = await until(() => d.querySelector('[data-apl-slot] p.res[data-result="contribute"]'));
check('crew_help_player {playerId 1-874, openMyWork false}: nothing signed', JSON.stringify(w.__HARNESS_P4G__.calls[0]) === JSON.stringify({ cmd: 'crew_help_player', args: { playerId: '1-874', openMyWork: false } }) && w.__HARNESS_P4G__.signs.length === 0);
check('result `✓ Contributing to Ilse · 1-874 · 2.1 MH/s` + Undo, under the meter', status(res1) === 'Contributing to Ilse · 1-874 · 2.1 MH/s' && words(res1.querySelector('button.lb')) === 'Undo', words(res1));
await until(() => /to Ilse/.test(words(d.querySelector('[data-apl-big]'))));
check('the big number says to whom: `MH/s to Ilse`; the picker names Ilse', /MH\/s to Ilse/.test(words(d.querySelector('[data-apl-big]'))) && words(friend()) === 'Ilse · 1-874 ▾');
await until(() => d.activeElement === d.querySelector('[data-apl-slot] p.res'), 2000);
check('focus stays on the result line through the re-read', d.activeElement === d.querySelector('[data-apl-slot] p.res'));
d.querySelector('[data-apl-slot] p.res button.lb').click();
const res1u = await until(() => { const r = d.querySelector('[data-apl-slot] p.res'); return r && /Orbital Hydro cluster/.test(words(r)) ? r : null; });
check('Undo: crew_help_guild; `✓ Contributing to Orbital Hydro cluster · 2.1 MH/s` + Redo', calls(w).slice(-1)[0] === 'crew_help_guild' && /^Contributing to Orbital Hydro cluster/.test(status(res1u)) && words(res1u.querySelector('button.lb')) === 'Redo');

// B9:2r — the cap knob
console.log('— the cap knob (B9:2r)');
capBtn().click();
await until(() => d.querySelector('.apl-menu'));
check('Cap ▾ lists 10% · 17% · 25% · 50%', [...d.querySelectorAll('.apl-menu [role="menuitem"]')].map(words).join(',') === '10%,17%,25%,50%');
[...d.querySelectorAll('.apl-menu [role="menuitem"]')].find((b) => words(b) === '25%').click();
const res2 = await until(() => d.querySelector('[data-apl-slot] p.res[data-result="cap"]'));
check('the knob is local: crew_work_set {config:{…, cap_pct 25}}; `✓ Cluster work cap 17% → 25% · up to 3.1 MH/s, now 2.1` + Undo', w.__HARNESS_P4G__.calls.slice(-1)[0].cmd === 'crew_work_set' && w.__HARNESS_P4G__.calls.slice(-1)[0].args.config.cap_pct === 25 && w.__HARNESS_P4G__.calls.slice(-1)[0].args.config.enabled === true && w.__HARNESS_P4G__.signs.length === 0
  && status(res2) === 'Cluster work cap 17% → 25% · up to 3.1 MH/s, now 2.1' && words(res2.querySelector('button.lb')) === 'Undo', status(res2));
await until(() => words(capBtn()) === 'Cap 25% ▾');
check('the knob reads Cap 25%; the tick moves to 75%', words(capBtn()) === 'Cap 25% ▾' && meter().querySelector('.bar b').style.left === '75%');
// AUTO switch: Hold Cluster work (a local write, Orders)
auto().querySelector('[role="switch"]').click();
await until(() => /holding/.test(words(auto())));
check('the switch holds Cluster work: mcp_orders_hold {scope:{ids:[cluster_work]}}, `Auto · holding`', JSON.stringify(w.__HARNESS_P4G__.calls.slice(-1)[0]) === JSON.stringify({ cmd: 'mcp_orders_hold', args: { scope: { ids: ['cluster_work'] } } })
  && auto().querySelector('[role="switch"]').getAttribute('aria-checked') === 'false');
auto().querySelector('[role="switch"]').click();
await until(() => /running/.test(words(auto())));

// B9:4 — ▲ Switch to me
console.log('— ▲ Switch to me (B9:4, 4r)');
d.querySelector('[data-apl="more"]').click();
const sw = [...d.querySelectorAll('.apl-menu [role="menuitem"]')].find((b) => /Switch to me/.test(words(b)));
// Follow-up: a ▲ item that only opens a Ticket takes a plain click; the hold is on the Ticket's plan.
check('▲ Switch to me ▸ carries no hold of its own', !sw.querySelector('.sr[data-hold]'));
sw.click();
const t4 = await until(() => { const t = d.querySelector('.apl-tk section[data-ticket="switch_to_me"]'); return t && t.querySelector('[data-plan="switch_to_me"].dz') ? t : null; });
const eff = (t) => [...t.querySelectorAll('dl.eff > div')].map((x) => words(x.querySelector('dt')) + ': ' + words(x.querySelector('dd')));
check('the Ticket lists what stops, old → new', !!t4 && eff(t4).join(' | ') === 'Contribution: 2.1 → 0 MH/s | Hash right: Orbital Hydro → revoked | Pherals for you: 3 → 0 | My proxy: Quell · 1-529 → revoked | Still owed: 42 α | Signs: revoke 2 · 2 signatures', eff(t4).join(' | '));
check('header `Switch to me` · as Vesk · 1-195 · built at block 2,591,340', /^Switch to me.*as Vesk · 1-195 · built at block 2,591,340/.test(words(t4.querySelector('.pnl-h'))), words(t4.querySelector('.pnl-h')));
const dz = t4.querySelector('[data-plan="switch_to_me"]');
check('the plan is ▲ `Switch to me` (.btn.dz, the act alone, no keycap), focused; the plan slot steps aside', dz.classList.contains('dz') && !dz.querySelector('.kbd') && d.activeElement === dz && d.querySelector('.apl-body').classList.contains('hidden'));
key(dz, 'Enter', { metaKey: true }); key(dz, 'Enter', { metaKey: true, type: 'keyup' });
dz.dispatchEvent(new w.KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
await tick(200);
check('⌘↵ never signs a ▲ act (nothing revoked)', !calls(w).includes('crew_close_guild'));
await holdPress(w, dz);
const res4 = await until(() => d.querySelector('[data-apl-slot] p.res[data-result="switch_to_me"]'));
check('held 1 s: crew_close_guild, then crew_revoke Quell, then crew_work_set (enabled false); not mcp_ticket_sign',
  calls(w).slice(-3).join(',') === 'crew_close_guild,crew_revoke,crew_work_set' && w.__HARNESS_P4G__.calls.slice(-1)[0].args.config.enabled === false && w.__HARNESS_P4G__.signs.length === 0, calls(w).join(','));
check('result `✓ Switched to me · 2 rights revoked · 0 pherals on your proofs · block 2,591,350`, no inverse', status(res4) === 'Switched to me · 2 rights revoked · 0 pherals on your proofs · block 2,591,350' && !res4.querySelector('button'), status(res4));
await until(() => /me/.test(words(d.querySelector('.apl-pre .pill'))) && d.querySelector('[data-limit]'));
check('stance me: pill `me` (plain), big 0, meter all own, `Limit · stance · Orbital Hydro · me`', words(d.querySelector('.apl-pre .pill')) === 'me' && words(d.querySelector('[data-apl-big] .big')) === '0'
  && segsOf().join(',') === 'n:100%' && words(d.querySelector('[data-limit]')).indexOf('Limit · stance · Orbital Hydro · me') === 0, words(d.querySelector('[data-limit]')));
check('Follow-up: stance me draws its Limit plain, not amber (B9:4r)', !d.querySelector('[data-limit]').classList.contains('warn'));
const p4 = d.querySelector('[data-apl="plan"]');
check('plan slot `Rejoin Orbital Hydro cluster · 2 grants ▸` (plain, opens a Ticket); no AUTO row; bounty stays owed', words(p4) === 'Rejoin Orbital Hydro cluster · 2 grants ▸' && !p4.classList.contains('pri') && p4.getAttribute('data-key') === 'open'
  && !d.querySelector('.apl-auto') && /bounty · stays owed/.test(words(d.querySelector('[data-clu="bounty"]'))), words(p4));

// B9:5 — Rejoin
console.log('— Rejoin (B9:5)');
p4.click();
const t5 = await until(() => { const t = d.querySelector('.apl-tk section[data-ticket="rejoin"]'); return t && t.querySelector('[data-plan="rejoin"]') ? t : null; });
check('the Rejoin Ticket: Hash right → granted · My proxy → granted · Signs `grant hash right 1 · grant proxy 1 · 2 signatures`', eff(t5).join(' | ') === 'Hash right: Orbital Hydro → granted | My proxy: Quell · 1-529 → granted | Signs: grant hash right 1 · grant proxy 1 · 2 signatures', eff(t5).join(' | '));
const p5 = t5.querySelector('[data-plan="rejoin"]');
check('plan `Rejoin Orbital Hydro cluster · 2 grants ⌘↵` (no Undo returns a grant)', words(p5) === 'Rejoin Orbital Hydro cluster · 2 grants Cmd Enter' && p5.classList.contains('pri'), words(p5));
key(p5, 'Enter');
await tick(150);
check('Enter does not sign it', !calls(w).includes('crew_open_guild'));
key(p5, 'Enter', { metaKey: true });
const res5 = await until(() => d.querySelector('[data-apl-slot] p.res[data-result="rejoin"]'));
check('⌘↵: crew_open_guild {0-1, rank}, crew_grant {Quell}, crew_help_guild', calls(w).slice(-3).join(',') === 'crew_open_guild,crew_grant,crew_help_guild'
  && w.__HARNESS_P4G__.calls.slice(-3)[0].args.guildId === '0-1' && w.__HARNESS_P4G__.calls.slice(-2)[0].args.helperPlayerId === '1-529', calls(w).slice(-3).join(','));
check('`✓ Rejoined Orbital Hydro cluster · hash right, proxy Quell granted · block 2,591,351` + ⋯ (its ▲ Switch to me waits there)', status(res5) === 'Rejoined Orbital Hydro cluster · hash right, proxy Quell granted · block 2,591,351'
  && !!res5.querySelector('button.door.more') && !res5.querySelector('button.lb'), status(res5));
res5.querySelector('button.door.more').click();
check('…its menu: ▲ Switch to me', [...res5.querySelectorAll('.menu [role="menuitem"]')].map((b) => (b.classList.contains('dz') ? '▲ ' : '') + words(b).replace(/ Press and hold.*$/, '')).join(',') === '▲ Switch to me');
await until(() => words(d.querySelector('.apl-pre .pill')) === 'In sync');
check('in sync again: no Limit line, Contribute to back in the plan slot', !d.querySelector('[data-limit]') && !!d.querySelector('.clu-to'));
dom.window.close();

// The crew commands as the app answers them today (no `cluster` block, no `cap_pct`)
console.log('— the crew commands as they are today (&bare=1)');
dom = await load('?fixture=cluster&bare=1&view=appliance&kind=cluster');
w = dom.window; d = w.document;
await until(() => d.querySelector('.apl [data-apl-big]') && d.querySelector('[data-clu="bounty"]'), 20000);
check('stance from crew_links (helping), 14 pherals, the bounty owed 42 α (Quell 24 · Ilse 12 · Pike 6) from crew_ledger', /In sync .* · 14 pherals/.test(words(d.querySelector('.apl-pre'))) && /owed 42 α/.test(words(d.querySelector('[data-clu="bounty"]')))
  && words(d.querySelector('[data-clu="send-bounty"]')) === 'Send 42 α · Quell, Ilse, Pike ▸' && w.Cluster.state.model.composed === true);
check('…the machine from mcp_work (12.4 MH/s), no cap knob, no AUTO row without the Order\'s state', /12\.4 MH\/s/.test(words(d.querySelector('[data-apl-meter]'))) && !d.querySelector('[data-apl^="knob"]') && !d.querySelector('.apl-auto'));
dom.window.close();

// ══════════════════════════════════════════════════════════════════════════
// B9:3 — the Cluster section
// ══════════════════════════════════════════════════════════════════════════
console.log('— the Cluster section (B9:3)');
dom = await load('?fixture=cluster#/cluster');
w = dom.window; d = w.document;
const sec = () => d.getElementById('cmd-native-cluster');
await until(() => sec() && sec().querySelector('[data-card="proofs"] tbody tr'), 20000);
await until(() => d.querySelector('#cmd-status [data-status="cluster"]'), 3000);
check('the status strip says `Cluster in sync` (DESIGN §3)', words(d.querySelector('#cmd-status [data-status="cluster"]')) === 'Cluster in sync');
check('tabs Overview · Proofs · Signing · Pherals · Proxies · Bounty', [...d.querySelectorAll('#cmd-tabs [role="tab"]')].map(words).join(',') === 'Overview,Proofs,Signing,Pherals,Proxies,Bounty');
check('signing first, full-width proofs, then contributor and payment detail', [...sec().querySelectorAll('section.pnl h2')].map(words).join(',') === 'Cluster sign · 2 waiting,Proofs,Pherals for you,Proxies,Bounty');
const prow = [...sec().querySelectorAll('[data-card="proofs"] tbody tr')].map((r) => [...r.children].map(words).join(' | '));
check('Proofs keyed planet · kind · for · started; the running one is yours (teal)', prow.join(' // ') === '2-6120 · mine | Ilse | 06:52 | you 2.1 MH/s | running // 2-6120 · mine | Ilse | 06:14 | finished 06:28 | waits for Cluster sign // 2-4410 · refine | Quell | 06:40 | finished 07:02 | waits for Cluster sign // 2-4410 · mine | own work | — | your machine 10.3 | running'
  && !!sec().querySelector('[data-card="proofs"] td.you'), prow.join(' // '));
const proofSearch = sec().querySelector('.clu-filters input');
const proofState = sec().querySelector('.clu-filters select');
type(proofSearch, 'Quell');
check('proof search includes beneficiary names', sec().querySelectorAll('[data-proof]:not([hidden])').length === 1);
proofState.value = 'running'; proofState.dispatchEvent(new w.Event('change'));
check('proof state intersects search with visible empty state', sec().querySelectorAll('[data-proof]:not([hidden])').length === 0 && !sec().querySelector('.clu-empty').hidden);
type(proofSearch, ''); proofState.value = ''; proofState.dispatchEvent(new w.Event('change'));
check('clearing filters restores all observed proofs without issuing work commands', sec().querySelectorAll('[data-proof]:not([hidden])').length === 4 && calls(w).length === 0);
const signRow = () => sec().querySelector('[data-order="cluster_sign"]');
check('Cluster sign: holding · set by AGENT; its filled `Resume Cluster sign · 2 waiting Enter`', /holding · set by AGENT/.test(words(signRow())) && words(sec().querySelector('[data-clu="resume-sign"]')) === 'Resume Cluster sign · 2 waiting Enter'
  && sec().querySelector('[data-clu="resume-sign"]').classList.contains('pri') && sec().querySelectorAll('.btn.pri').length === 1);
const ph = [...sec().querySelectorAll('[data-card="pherals"] .row')].map((r) => words(r.querySelector('a.t')) + ' / ' + words(r.querySelector('.s2')));
check('Pherals for you: not hashing for you · 4.1 MH/s idle', ph[0] === 'Quell · 1-529 / not hashing for you · 4.1 MH/s idle' && ph.length === 3, ph.join(' | '));
check('Proxies: Quell My proxy (teal pill) · Ilse Their proxy', /My proxy/.test(words(sec().querySelector('[data-proxy="1-529"]'))) && !!sec().querySelector('[data-proxy="1-529"] .pill.you') && /Their proxy/.test(words(sec().querySelector('[data-proxy="1-874"]'))));
sec().querySelector('[data-proxy="1-529"] .door.more').click();
const pm = () => [...sec().querySelectorAll('[data-proxy="1-529"] .menu > *')].map((x) => x.getAttribute('role') === 'separator' ? '──' : (x.classList.contains('dz') ? '▲ ' : '') + words(x).replace(/ Press and hold.*$/, ''));
check('a proxy row\'s ⋯ is its bar: Send ▸ · Message · ── · ▲ Revoke', pm().join(' | ') === 'Send ▸ | Message | ── | ▲ Revoke', pm().join(' | '));
key(sec().querySelector('[data-proxy="1-529"] .menu'), 'Escape');
sec().querySelector('[data-proxy="1-874"] .door.more').click();
check('…their proxy: no Revoke (not ours to take back)', ![...sec().querySelectorAll('[data-proxy="1-874"] .menu > *')].some((x) => /Revoke/.test(words(x))));
key(sec().querySelector('[data-proxy="1-874"] .menu'), 'Escape');
check('Bounty: big 42 α · owed · since 06:10; Quell 24 α · Ilse 12 α · Pike 6 α', words(sec().querySelector('[data-card="bounty"] .big')) === '42 α' && words(sec().querySelector('[data-card="bounty"] .rowx .hint')) === 'owed · since 06:10'
  && [...sec().querySelectorAll('[data-card="bounty"] dt')].map((t) => words(t) + '=' + words(t.nextElementSibling)).join(',') === 'Quell · 1-529=24 α,Ilse · 1-874=12 α,Pike · 1-640=6 α');
sec().querySelector('[data-clu="resume-sign"]').click();
const r6 = await until(() => sec().querySelector('.clu-res p.res'));
check('Resume Cluster sign: mcp_orders_resume {ids:[cluster_sign]}; `✓ Resumed Order Cluster sign · 2 waiting` + Undo; the fill goes', JSON.stringify(w.__HARNESS_P4G__.calls.slice(-1)[0]) === JSON.stringify({ cmd: 'mcp_orders_resume', args: { ids: ['cluster_sign'] } })
  && status(r6) === 'Resumed Order Cluster sign · 2 waiting' && !!r6.querySelector('button.lb'), status(r6));
await until(() => !sec().querySelector('[data-clu="resume-sign"]'));
check('…the row now reads running', /running · set by YOU/.test(words(signRow())) && !sec().querySelector('[data-clu="resume-sign"]'));
sec().querySelector('[data-card="bounty"] [data-clu="send-bounty"]').click();
const t7 = await until(() => sec().querySelector('.clu-tk section[data-ticket="send"]'));
check('the Bounty\'s Send ▸ opens the one Send Ticket at the head of main (three To rows), the cards step aside', !!t7 && t7.querySelectorAll('[data-to]').length === 3 && sec().querySelector('.clu-cards').classList.contains('hidden'));
key(t7, 'Escape');
await until(() => !sec().querySelector('.clu-cards').classList.contains('hidden'));
check('Esc closes it; the cards come back', !sec().querySelector('.clu-tk section') && !sec().querySelector('.clu-cards').classList.contains('hidden'));
d.querySelector('#cmd-tabs [data-tab="proxies"]').click();
await until(() => sec().getAttribute('data-tab') === 'proxies');
check('a tab draws its one card (Proxies)', [...sec().querySelectorAll('section.pnl h2')].map(words).join(',') === 'Proxies');
check('the section registers through CommandNative.cluster; Appliance kind cluster registered', !!w.CommandNative.cluster && !!w.Appliance.kinds.cluster);
const originalInvoke = w.__TAURI__.core.invoke;
let ledgerMode = 'failed';
w.__TAURI__.core.invoke = (cmd, args) => cmd === 'crew_ledger' && ledgerMode !== 'normal'
  ? (ledgerMode === 'failed' ? Promise.reject(new Error('offline')) : Promise.resolve(ledgerMode === 'empty' ? { credits: [] } : {}))
  : originalInvoke(cmd, args);
await w.Cluster.read();
await w.Cluster.render(sec(), 'bounty');
check('unavailable ledger never claims zero owed or offers Send', /Amount owed is unknown/.test(words(sec())) && !/owed 0/.test(words(sec())) && !sec().querySelector('[data-clu="send-bounty"]'));
const compact = d.createElement('div');
w.Cluster.spec(w.Cluster.state.model).sections[0].render(compact);
check('compact Cluster also exposes unavailable ledger and retry', /Amount owed is unknown/.test(words(compact)) && !!compact.querySelector('[data-clu="retry-ledger"]'));
ledgerMode = 'malformed';
sec().querySelector('[data-clu="retry-ledger"]').click();
await tick(80);
check('malformed ledger remains unknown with retry available', /Amount owed is unknown/.test(words(sec())) && !sec().querySelector('[data-clu="retry-ledger"]').disabled);
ledgerMode = 'normal';
sec().querySelector('[data-clu="retry-ledger"]').click();
check('retry disables immediately while reading', sec().querySelector('[data-clu="retry-ledger"]').disabled);
await until(() => sec().querySelector('[data-clu="send-bounty"]'));
check('retry restores observed outstanding balance', words(sec().querySelector('.big')) === '42 α' && !sec().querySelector('[data-clu="retry-ledger"]'));
ledgerMode = 'empty';
await w.Cluster.read();
await w.Cluster.render(sec(), 'bounty');
check('successful empty ledger can report zero owed', /owed 0 α/.test(words(sec())) && !/unknown/.test(words(sec())));
w.__TAURI__.core.invoke = async (cmd, args) => {
  const result = await originalInvoke(cmd, args);
  if (cmd !== 'crew_ledger') return result;
  result.credits[0].paid_base = 6e6;
  result.credits[1].settled_at = Date.now();
  result.credits[1].settle_tx = 'paid-tx';
  result.unconfirmed = [{ id: 'pending-payment', helper_player: '1-529', room_id: '!helpers:example.org', amount_base: 18e6, denom: 'ualpha', state: 'open', ts_ms: Date.now(), tx: 'unresolved-tx', note: '<img src=x>' }];
  return result;
};
await w.Cluster.read();
await w.Cluster.render(sec(), 'bounty');
check('unconfirmed payment warns and disables duplicate bounty Send', /may already have been sent/.test(words(sec())) && sec().querySelector('[data-clu="send-bounty"]').disabled);
check('public Send entrypoint also refuses while payments are unconfirmed', await w.Cluster.sendBounty(d.createElement('div')) === null);
check('credits distinguish partial outstanding from settled payment', /18 α outstanding/.test(words(sec().querySelector('.clu-credit-list'))) && /Paid/.test(words(sec().querySelector('.clu-credit-list'))));
check('payment details preserve exact references as text', /unresolved-tx/.test(words(sec())) && /<img src=x>/.test(words(sec())) && !sec().querySelector('.clu-payments-pending img'));
const creditSearch = sec().querySelector('input[type="search"]');
creditSearch.value = 'paid-tx'; creditSearch.dispatchEvent(new w.Event('input'));
check('credit lookup searches payment transaction', sec().querySelectorAll('.clu-credit-list details').length === 1 && /1-874/.test(words(sec().querySelector('.clu-credit-list'))));
creditSearch.value = ''; creditSearch.dispatchEvent(new w.Event('input'));
const creditState = sec().querySelector('select'); creditState.value = 'owed'; creditState.dispatchEvent(new w.Event('change'));
check('outstanding filter omits settled credits', sec().querySelectorAll('.clu-credit-list details').length === 2 && !/1-874/.test(words(sec().querySelector('.clu-credit-list'))));
w.__TAURI__.core.invoke = originalInvoke;
[...sec().querySelectorAll('button')].find(b => words(b) === 'Refresh ledger').click();
await until(() => !sec().querySelector('.clu-payments-pending'));
check('refresh removes resolved payment warning and restores Send', !sec().querySelector('[data-clu="send-bounty"]').disabled);
w.__TAURI__.core.invoke = async (cmd, args) => cmd === 'crew_ledger' ? { credits: [{ helper_player: '1-529', amount_base: 1, paid_base: 0, denom: 'ualpha', ts_ms: Date.now() }], unconfirmed: [] } : originalInvoke(cmd, args);
await w.Cluster.read(); await w.Cluster.render(sec(), 'bounty');
check('one base unit stays visible instead of rounding to zero', words(sec().querySelector('.big')) === '0.000001 α');
w.__TAURI__.core.invoke = originalInvoke;



dom.window.close();

// Escaping: a friend's name is another player's words.
dom = await load('?fixture=cluster&hostile=1&view=appliance&kind=cluster');
w = dom.window; d = w.document;
await until(() => d.querySelector('.clu-to'), 20000);
d.querySelector('.clu-to [data-to="friend"]').click();
await until(() => d.querySelector('.apl-menu'));
check('a hostile friend name in the picker is text (no markup, no script)', !w.__PWN__ && !d.querySelector('.apl-menu img') && /<img src=x/.test(words(d.querySelector('.apl-menu'))));
const nameless = [...d.querySelectorAll('.apl-menu [role="menuitem"]')].map(words).filter((x) => /1-27[12]/.test(x));
check('a friend with no name (or the id as its name) shows the id once, never `1-271 · 1-271`', nameless.join(',') === '1-271,1-272', nameless.join(','));
[...d.querySelectorAll('.apl-menu [role="menuitem"]')].find((x) => words(x) === '1-271').click();
await until(() => /1-271/.test(words(friend())));
check('…and the picker reads `1-271 ▾`', words(friend()) === '1-271 ▾', words(friend()));
dom.window.close();

console.log(failures ? '\n' + failures + ' FAILED' : '\nall passed');
process.exit(failures ? 1 : 0);
