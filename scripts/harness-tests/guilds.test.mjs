// The Guilds & Galaxy room (r24 Phase 5G; board G1 frames 1–6 and 6n, plus
// Telemetry): room-guilds.js over guild.js's multi-guild models, the Mint (C2)
// and Fund (C3) Tickets, the contest's pure pieces and its flag (K4).
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/guilds.test.mjs
//
// World: `?fixture=guilds` (make_harness.sh, r24 5G): Vesk · 1-195 is rank 3 of
// Orbital Hydro 0-1 (Corvane owns it; Treasury and Admit; buy rank off) and owns
// Tidewright 0-16, Lantern 0-17 and Ashfall 0-18 through founders. Saltglass asks
// to join Orbital Hydro, Wren Ashfall. Sector Blitz runs; `&contest=0` is a day
// with none. `&hostile=1` names Ashfall and Wren with markup.
import { JSDOM } from 'jsdom';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const harness = resolve(repo, 'frontend', '_harness_command.html');
if (!existsSync(harness)) { console.error('missing frontend/_harness_command.html — run: bash scripts/make_harness.sh'); process.exit(2); }
const read = (p) => readFileSync(resolve(repo, p), 'utf8');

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
const fold = (s) => String(s || '').replace(/[\s ]+/g, ' ').trim();
const words = (n) => fold(n && n.textContent);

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
const click = (el) => el.dispatchEvent(new el.ownerDocument.defaultView.MouseEvent('click', { bubbles: true, cancelable: true }));
function type(inp, v) { inp.value = v; inp.dispatchEvent(new inp.ownerDocument.defaultView.Event('input', { bubbles: true })); }
const eff = (t) => [...t.querySelectorAll('dl.eff > div')].map((x) => words(x.querySelector('dt')) + ': ' + words(x.querySelector('dd')));
const host = (d) => d.getElementById('cmd-native-guild') || d.getElementById('cmd-native-galaxy');
const SCOPE = 'structs.command.scope';

// ══════════════════════════════════════════════════════════════════════════
// G1:1 — Your guilds
// ══════════════════════════════════════════════════════════════════════════
console.log('— Your guilds (G1:1)');
let dom = await load('?fixture=guilds#/guild');
let w = dom.window, d = w.document;
let tbl = await until(() => d.querySelector('.rg-tbl tbody tr[data-guild="0-18"]') && d.querySelector('.rg-tbl'));
check('the room draws Your guilds', !!tbl);
const tabs = [...d.querySelectorAll('#cmd-tabs [role="tab"]')].map((b) => b.getAttribute('data-tab'));
check('Guild tabs: Your guilds · Diplomacy', tabs.join() === 'yours,diplomacy', tabs.join());
check('the parts row (Guild · Galaxy) is gone', !d.getElementById('cmd-parts'));
check('the tab row is the room\'s, named Guilds and Galaxy', d.querySelector('#cmd-tabs [role="tablist"]').getAttribute('aria-label') === 'Guild');
const yt = d.querySelector('#cmd-tabs [data-tab="yours"]');
check('Your guilds carries the inbox badge: 2', words(yt.querySelector('.badge')) === '2' && yt.getAttribute('aria-label') === 'Your guilds, 2 waiting');
const rows = [...tbl.querySelectorAll('tbody tr')];
check('one row per guild, the guild you serve first', rows.map((r) => r.getAttribute('data-guild')).join() === '0-1,0-16,0-17,0-18');
check('the head says Your guilds · 4', /Your guilds · 4/.test(words(d.querySelector('[data-card="yours"] h2'))));
check('columns: Guild · You · Members · Treasury · Spend', [...tbl.querySelectorAll('thead th')].map(words).join() === 'Guild,You,Members,Treasury,Spend');
const cells = (r) => [...r.children].map(words);
const oh = cells(rows[0]);
check('Orbital Hydro: owner Corvane · 1-1, Guild', /Orbital Hydro · 0-1/.test(oh[0]) && /owner Corvane · 1-1/.test(oh[0]) && /Guild/.test(oh[0]), oh[0]);
check('guild roster keeps full width above a separate requests inbox', !d.querySelector('.rg-yours').classList.contains('grid2') && !!d.querySelector('[data-card="requests"]'));
check('Orbital Hydro: member · rank 3 · Treasury · Admit · buy rank off', oh[1] === 'member · rank 3Treasury · Admit · buy rank off', oh[1]);
check('Orbital Hydro: 40 members · 1 request; 2,400 α', oh[2] === '401 request' && oh[3] === '2,400 α', oh[2] + ' | ' + oh[3]);
check('Orbital Hydro: Send ▸, and Mint · Corvane only with its Ping', /^Send ▸/.test(oh[4]) && /Mint · Corvane only · Ping/.test(oh[4]) && !rows[0].querySelector('[data-spend="mint"]'), oh[4]);
const ping = rows[0].querySelector('.spend button.lb');
check('Ping is the reason\'s link, at hint size', ping && ping.getAttribute('aria-label') === 'Ping Corvane about Mint');
const tw = cells(rows[1]);
check('Tidewright: owner · 3 · 0 α 1 token · Fund ▸ · Send, Mint · 0 α in it', tw[1] === 'owner' && tw[2] === '3' && tw[3] === '0 α1 token' && /^Fund ▸/.test(tw[4]) && /Send, Mint · 0 α in it/.test(tw[4]), tw.join(' | '));
const ln = cells(rows[2]);
check('Lantern: owner · 1 · 250 α 1 token · Send ▸ Mint ▸', ln[1] === 'owner' && ln[2] === '1' && ln[3] === '250 α1 token' && ln[4] === 'Send ▸Mint ▸', ln.join(' | '));
const ash = cells(rows[3]);
check('Ashfall: owner · 9 · 1 request · 40 α 60 tokens · Send ▸ Mint ▸', ash[1] === 'owner' && ash[2] === '91 request' && ash[3] === '40 α60 tokens' && ash[4] === 'Send ▸Mint ▸', ash.join(' | '));
check('owned guilds pill Yours, the guild you serve pills Guild', ['0-16', '0-17', '0-18'].every((g) => words(tbl.querySelector('tr[data-guild="' + g + '"] .pill')) === 'Yours') && words(rows[0].querySelector('.pill')) === 'Guild');
check('money split by whose it is: 290 α = 0 + 250 + 40; Orbital Hydro\'s apart', words(d.querySelector('.rg-money')) === 'Your guilds hold 290 α · Orbital Hydro treasury 2,400 α · Treasury right', words(d.querySelector('.rg-money')));
const main = words(host(d));
check('no account names in the opening view', !/Ashfall Ops|Tidewright Ops|Lantern Ops|founder|replicant/.test(main), main.match(/Ops|founder|replicant/));
check('Found ▸ in the head', !!d.querySelector('[data-rg="found"]'));
check('a row says its guild in words', rows[3].getAttribute('aria-label') === 'Ashfall 0-18. Owner. 9 members, 1 join request. Treasury 40 alpha, 60 tokens.', rows[3].getAttribute('aria-label'));
check('rows are a roving list: the first takes Tab', rows[0].tabIndex === 0 && rows.slice(1).every((r) => r.tabIndex === -1));
key(rows[0], 'ArrowDown');
check('↓ moves to the next guild', d.activeElement === rows[1] && rows[1].tabIndex === 0);

// Filtering does not change the all-guild decision inbox or the active scope.
const guildSearch = d.querySelector('.guild-filters input');
guildSearch.value = '0-18'; guildSearch.dispatchEvent(new w.Event('input'));
check('guild ID filtering keeps only its exact matching row visible', rows.filter(r => !r.hidden).map(r => r.dataset.guild).join() === '0-18');
check('filtering preserves the two pending membership requests', words(d.querySelector('[data-card="requests"] h2')) === 'Requests · 2');
guildSearch.value = ''; guildSearch.dispatchEvent(new w.Event('input'));
const relationship = d.querySelector('.guild-filters select');
relationship.value = 'member'; relationship.dispatchEvent(new w.Event('change'));
check('relationship filtering preserves only served guilds', rows.filter(r => !r.hidden).map(r => r.dataset.guild).join() === '0-1');
relationship.value = 'all'; relationship.dispatchEvent(new w.Event('change'));
// ── One inbox across every guild ──
const inbox = d.querySelector('[data-card="requests"]');
check('Requests · 2 · all your guilds', inbox && /Requests · 2/.test(words(inbox.querySelector('h2'))) && /All your guilds/.test(words(inbox.querySelector('.pnl-h'))));
const asks = [...inbox.querySelectorAll('[data-ask]')];
check('Wren appears once, in one inbox across guilds', asks.filter((a) => a.getAttribute('data-ask') === '1-6011').length === 1 && asks.length === 2);
check('newest first: Saltglass 06:58, then Wren 06:51', asks.map((a) => a.getAttribute('data-ask')).join() === '1-3402,1-6011');
check('N1\'s words: asks to join Ashfall · needs 1.1 kW · 06:51', words(asks[1].querySelector('.s2')) === 'asks to join Ashfall · needs 1.1 kW · 06:51', words(asks[1].querySelector('.s2')));
const wrenPlan = asks[1].querySelector('[data-gld="ask"]');
const phr = (b) => [...b.querySelectorAll('.pl')].map(words).join(' | ');
check('the plan leads with the person: APPROVE in caps, Wren · Ashfall Yard in the body face ▸', phr(wrenPlan) === 'Approve | Wren · Ashfall Yard' && !!wrenPlan.querySelector('.pl.ob') && /▸$/.test(words(wrenPlan)), phr(wrenPlan));
click(wrenPlan);
let tk = await until(() => d.querySelector('[data-ticket="approve"]'));
check('Wren\'s plan opens the Approve Ticket on Ashfall', !!tk);
const prev = (w.__HARNESS_CALLS__ || []).filter((c) => c.cmd === 'mcp_ticket_preview' && c.args.act === 'approve').slice(-1)[0];
check('…asking the app\'s preview with guild 0-18', prev && prev.args.args.guild === '0-18', prev && JSON.stringify(prev.args));
await until(() => /Signs as/.test(words(tk)));
check('…Signs as Ashfall Ops · 1-5124 · your founder account · Admit', eff(tk).some((x) => x === 'Signs as: Ashfall Ops · 1-5124 · your founder account · Admit'), eff(tk).join(' | '));
key(tk.querySelector('section') || tk, 'Escape');
{
  // Nothing waiting (the live install, 15 guilds and no requests): one column, the table the whole width.
  await until(() => !w.Ticket || !w.Ticket.current);
  w.GuildSection.inbox = () => [];
  await w.RoomGuilds.draw();
  const y = await until(() => d.querySelector('.rg-yours .rg-tbl') && d.querySelector('.rg-yours'));
  check('with no requests, Your guilds is one column (no empty half beside it)', y && !y.classList.contains('grid2') && !d.querySelector('[data-card="requests"]'), y && y.className);
  // A guild with no name of its own reads its id once, not "0-1 · 0-1"; so does its owner.
  const m0 = w.RoomGuilds.state.models[0];
  m0.name = m0.id; m0.owner_name = m0.owner;
  await w.RoomGuilds.draw();
  await until(() => d.querySelector('.rg-yours .rg-tbl'));
  const c0 = words(d.querySelector('.rg-tbl tbody tr').children[0]);
  check('…a guild named by its id reads it once, and so does its owner', /^0-1\s*owner 1-1(?!\d)/.test(c0) && !/0-1 · 0-1|1-1 · 1-1/.test(c0), c0);
}
dom.window.close();

// ══════════════════════════════════════════════════════════════════════════
// G1:2 — Ashfall open; G1:4 — Mint; G1:5 — Fund
// ══════════════════════════════════════════════════════════════════════════
console.log('— Ashfall open (G1:2)');
dom = await load('?fixture=guilds#/guild');
w = dom.window; d = w.document;
await until(() => d.querySelector('.rg-tbl tr[data-guild="0-18"]'));
key(d.querySelector('.rg-tbl tr[data-guild="0-18"]'), 'Enter');
let pg = await until(() => d.querySelector('[data-guild-page="0-18"] [data-card="treasury"]') && d.querySelector('[data-guild-page="0-18"]'));
check('Enter on Ashfall opens it here and sets Scope Ashfall', !!pg && w.StructsScope.get() === 'guild:0-18' && w.localStorage.getItem(SCOPE) === 'guild:0-18');
{
  const invoke = w.__TAURI__.core.invoke, sent = [];
  w.__TAURI__.core.invoke = (name, args) => { if (name === 'matrix_open') { sent.push(args); return Promise.reject('offline'); } return invoke(name, args); };
  const comms = [...d.querySelectorAll('.guild-context-actions button')].find(b => b.textContent === 'Open guild Comms');
  comms.click(); await tick();
  check('guild Comms preserves exact guild and never inserts a draft', sent.length === 1 && sent[0].subject === '0-18' && sent[0].draft === null);
  check('failed guild Comms open shows feedback and permits retry', /could not open/.test(words(d.querySelector('.guild-context-actions [role="status"]'))) && !comms.disabled);
  w.__TAURI__.core.invoke = invoke;
}
check('the tab stays Your guilds', d.querySelector('#cmd-tabs [data-tab="yours"]').getAttribute('aria-selected') === 'true');
check('the header: Ashfall · 0-18 · owner · 9 members · all online · 1 request', words(pg.querySelector('.gld-head h2')) === 'Ashfall · 0-18' && words(pg.querySelector('.gld-head .hint')) === 'owner · 9 members · all online · 1 request', words(pg.querySelector('.gld-head')));
const tre = pg.querySelector('[data-card="treasury"]');
const rd = [...tre.querySelectorAll('.gld-rd')].map(words);
check('Treasury readouts: 40 α treasury · 60 tokens in it · 60 α collateral · 60 supply · 1.00 α per token', rd.join(' | ') === '40 α treasury | 60 tokens in it | 60 α collateral | 60 supply | 1.00 α per token', rd.join(' | '));
const lad = tre.querySelector('[role="radiogroup"][aria-label="Window"]');
const oneH = lad && lad.querySelector('[data-rung="1h"]');
check('the window ladder: 7d checked, 1h disabled with its reason as its description', lad && lad.querySelector('[data-rung="7d"]').getAttribute('aria-checked') === 'true'
  && oneH.getAttribute('aria-disabled') === 'true' && words(d.getElementById(oneH.getAttribute('aria-describedby'))) === 'sampled hourly, so no 1h');
const sp = tre.querySelector('.gld-chart svg');
check('the treasury chart draws the vault series, the days before the ring a no-record gap', !!sp && /Treasury α, 7d, latest recorded 40 α/.test(sp.getAttribute('aria-label') || ''), sp && sp.getAttribute('aria-label'));
check('the last-act line: no mint or redeem in 7 d', words(tre.querySelector('.gld-last')) === 'no mint or redeem in 7 d');
check('Mint ▸ · Send ▸ · Fund ▸', [...tre.querySelectorAll('.btns > .btn')].map(words).join() === 'Mint ▸,Send ▸,Fund ▸');
const who = pg.querySelector('[data-card="who"]');
check('Who can: yours, as owner · Treasury Mint Infuse Admit Grant', /yours, as owner/.test(words(who)) && [...who.querySelectorAll('.pill')].map(words).join() === 'Treasury,Mint,Infuse,Admit,Grant');
const mem = pg.querySelector('[data-card="members"]');
check('Members · 9: Wren with Approve Wren · Ashfall Yard ▸; 9 members · all online · Wren waiting', /Members · 9/.test(words(mem.querySelector('h2'))) && phr(mem.querySelector('[data-gld="ask"]')) === 'Approve | Wren · Ashfall Yard' && /9 members · all online · Wren waiting/.test(words(mem)), words(mem));
check('Power: Ashfall Yard · 4-31 · entry · 9 connections · share 2.0 kW', /Ashfall Yard · 4-31entry · 9 connections · share 2.0 kW/.test(words(pg.querySelector('[data-card="power"]'))), words(pg.querySelector('[data-card="power"]')));
check('no account named on the page', !/Ashfall Ops|founder/.test(words(pg)));

console.log('— Mint ▸ (G1:4, C2)');
click(tre.querySelector('[data-gld="mint"]'));
tk = await until(() => { const t = d.querySelector('[data-ticket="mint"]'); return t && /Signs as/.test(words(t)) ? t : null; });
check('Mint opens the Mint Ticket in main', !!tk);
check('its title: Mint · Ashfall · 0-18', tk && words(tk.querySelector('h2')) === 'Mint · Ashfall · 0-18');
check('the guild\'s Dossier opens beside it', w.Command.dossier && w.Command.dossier.id === '0-18');
const ai = tk.querySelector('input[data-gld="alpha"]'), to = tk.querySelector('input[data-gld="tokens"]');
check('Alpha in 20 of 40 α in the Ashfall treasury; Tokens out 20 at 1.00 α per token', ai.value === '20' && to.value === '20'
  && words(d.getElementById(ai.getAttribute('aria-describedby'))) === 'of 40 α in the Ashfall treasury' && words(d.getElementById(to.getAttribute('aria-describedby'))) === 'at 1.00 α per token · to the treasury');
const me = eff(tk);
check('Effect: vault 40 → 20 α · 60 → 80 tokens', me.includes('Ashfall treasury: 40 → 20 α · 60 → 80 tokens'), me.join(' | '));
check('Effect: collateral 60 → 80 α · supply 60 → 80 · 1.00 → 1.00', me.includes('Collateral: 60 → 80 α') && me.includes('Supply: 60 → 80') && me.includes('Price: 1.00 → 1.00 α per token'), me.join(' | '));
check('Signs as reads Ashfall Ops', me.includes('Signs as: Ashfall Ops · 1-5124 · your founder account · Mint, Treasury'), me.join(' | '));
check('Signs: mint 1 · 1 signature', me.includes('Signs: mint 1 · 1 signature'));
const mp = tk.querySelector('[data-plan="mint"]');
check('the plan: MINT · 20 Ashfall tokens · 20 α from the treasury (α in the body face), ⌘↵', mp && phr(mp) === 'Mint | 20 Ashfall tokens | 20 α from the treasury Cmd Enter' && mp.querySelectorAll('.ob').length === 2 && mp.getAttribute('data-key') === 'cmd-enter', mp && phr(mp));
const mprev = (w.__HARNESS_CALLS__ || []).filter((c) => c.cmd === 'mcp_ticket_preview' && c.args.act === 'mint').slice(-1)[0];
check('the preview carries guildId 0-18', mprev && mprev.args.args.guild === '0-18' && mprev.args.args.alpha === 20 && mprev.args.args.tokens === 20, mprev && JSON.stringify(mprev.args));
type(to, '40');
await until(() => eff(tk).some((x) => /Price: 1.00 → 0.80 α per token/.test(x)));
check('a pair that moves the price turns α per token amber and the plan plain', !!tk.querySelector('dl.eff dd .warn') && !tk.querySelector('[data-plan="mint"]').classList.contains('pri'));
type(to, '20');
await until(() => tk.querySelector('[data-plan="mint"].pri'));
key(tk.querySelector('[data-plan="mint"]'), 'Enter', { metaKey: true });
await until(() => w.__HARNESS_GUILDS__.signs.some((s) => s.act === 'mint'));
const ms = w.__HARNESS_GUILDS__.signs.filter((s) => s.act === 'mint')[0];
check('⌘↵ signs act mint with guild 0-18, 20 α, 20 tokens, as the Ticket showed', ms && ms.args.guild === '0-18' && ms.args.alpha === 20 && ms.args.tokens === 20 && ms.args.expect_signer === '1-5124', ms && JSON.stringify(ms.args));

console.log('— Fund ▸ (G1:5, C3)');
w.RoomGuilds.open('0-16');
pg = await until(() => d.querySelector('[data-guild-page="0-16"] [data-gld="fund"]') && d.querySelector('[data-guild-page="0-16"]'));
check('Tidewright opens on its page', !!pg && w.StructsScope.get() === 'guild:0-16');
const tw2 = pg.querySelector('[data-card="treasury"]');
check('Send and Mint dim with the reason 0 α in it', ['mint', 'send'].every((k) => { const b = tw2.querySelector('[data-gld="' + k + '"]'); return b.getAttribute('aria-disabled') === 'true' && words(d.getElementById(b.getAttribute('aria-describedby'))) === 'Send, Mint · 0 α in it'; }));
click(tw2.querySelector('[data-gld="fund"]'));
tk = await until(() => { const t = d.querySelector('[data-ticket="fund"]'); return t && t.querySelectorAll('[role="radio"]').length ? t : null; });
check('Fund opens with its From radiogroup', !!tk);
const radios = [...tk.querySelectorAll('[role="radiogroup"] [role="radio"]')];
check('From lists every purse that can pay: your vault, Orbital Hydro, Lantern, Ashfall', radios.map((r) => r.getAttribute('data-from')).join() === '1-195,0-1,0-17,0-18', radios.map((r) => r.getAttribute('data-from')).join());
check('…4 can pay', words(d.getElementById(tk.querySelector('[role="radiogroup"]').getAttribute('aria-describedby'))) === '4 can pay');
check('your vault is the pick (a treasury is never the default)', radios[0].getAttribute('aria-checked') === 'true' && radios.slice(1).every((r) => r.getAttribute('aria-checked') === 'false'));
check('each source says who signs', words(radios[0]) === 'Your vault · Vesk · 1-1954,820 α · you sign' && /250 α · your founder Lantern Ops signs/.test(words(radios[2])), words(radios[0]) + ' | ' + words(radios[2]));
check('Orbital Hydro\'s row says whose money it is, in amber', /2,400 α · you sign · Treasury right/.test(words(radios[1])) && words(radios[1].querySelector('.warn')) === 'Corvane\'s guild → a guild you own', words(radios[1]));
type(tk.querySelector('input[data-gld="amount"]'), '100');
await until(() => eff(tk).some((x) => x === 'Tidewright treasury: 0 → 100 α'));
let fe = eff(tk);
check('Effect: Tidewright treasury 0 → 100 α · You 4,820 → 4,720 α', fe.includes('Tidewright treasury: 0 → 100 α') && fe.includes('You: 4,820 → 4,720 α'), fe.join(' | '));
check('Signs as Vesk · 1-195 · your vault · send 1 · 1 signature', fe.includes('Signs as: Vesk · 1-195 · your vault') && fe.includes('Signs: send 1 · 1 signature'), fe.join(' | '));
check('the plan: FUND · Tidewright 100 α · from your vault', /^Fund \| Tidewright 100 α \| from your vault/.test(phr(tk.querySelector('[data-plan="fund"]'))), phr(tk.querySelector('[data-plan="fund"]')));
key(tk.querySelector('[role="radiogroup"] [aria-checked="true"]'), 'ArrowDown');
await until(() => eff(tk).some((x) => /^Moves:/.test(x)));
fe = eff(tk);
check('arrows move the choice; Effect and Signs as follow: Orbital Hydro money, Corvane sees it', tk.querySelector('[data-from="0-1"]').getAttribute('aria-checked') === 'true'
  && fe.includes('Moves: Orbital Hydro money to a guild you own · Corvane sees it in the treasury log') && fe.includes('Signs as: Vesk · 1-195 · Treasury · Orbital Hydro rank 3'), fe.join(' | '));
check('…and the plan draws plain', !tk.querySelector('[data-plan="fund"]').classList.contains('pri'));
click(tk.querySelector('[data-from="0-17"]'));
await until(() => eff(tk).some((x) => x === 'Lantern treasury: 250 → 150 α'));
fe = eff(tk);
check('Lantern\'s treasury: Signs as Lantern Ops, Effect drops You', fe.includes('Signs as: Lantern Ops · 1-5130 · your founder account · Treasury') && !fe.some((x) => /^You:/.test(x)), fe.join(' | '));
key(tk.querySelector('[data-plan="fund"]'), 'Enter', { metaKey: true });
await until(() => w.__HARNESS_GUILDS__.signs.some((s) => s.act === 'fund'));
const fs = w.__HARNESS_GUILDS__.signs.filter((s) => s.act === 'fund')[0];
check('⌘↵ signs act fund: guild 0-16, from 0-17, 100 α, held to Lantern Ops', fs && fs.args.guild === '0-16' && fs.args.from === '0-17' && fs.args.alpha === 100 && fs.args.expect_signer === '1-5130', fs && JSON.stringify(fs.args));

console.log('— Send ▸ (C1 door) and back');
w.RoomGuilds.open('0-18');
pg = await until(() => d.querySelector('[data-guild-page="0-18"] [data-gld="send"]') && d.querySelector('[data-guild-page="0-18"]'));
const opened = [];
const realOpen = w.Send.open;
w.Send.open = function (h, o) { opened.push(o); return realOpen.call(w.Send, h, o); };
click(pg.querySelector('[data-gld="send"]'));
await until(() => opened.length);
check('Send ▸ opens the one Send Ticket through send.js\'s opener, From the treasury', opened[0] && opened[0].from && opened[0].from.kind === 'guild' && opened[0].from.guild === '0-18');
await until(() => w.Ticket.current && w.Ticket.current.root && w.Ticket.current.root.getAttribute('data-ticket') === 'send', 4000);
if (w.Ticket.current) w.Ticket.current.close('cancel');
await tick(60);
key(d.querySelector('.rg-guild'), 'Escape');   // the first Esc closes the Dossier Send opened beside it
await tick(60);
if (!d.querySelector('.rg-tbl')) key(d.querySelector('.rg-guild'), 'Escape');
await until(() => d.querySelector('.rg-tbl'));
check('Esc goes back to Your guilds and Scope Armada', !!d.querySelector('.rg-tbl') && w.StructsScope.get() === 'armada');
w.RoomGuilds.open('0-1');
const served = await until(() => d.querySelector('.rg-guild[data-open="0-1"][data-guild-command="0-1"] [data-gctab="members"][aria-selected="true"]'));
check('the guild you serve opens on Guild command, Members (r24 6E; owner question 13)', !!served && !d.querySelector('[data-guild-page="0-1"]'));
const ov = d.querySelector('[data-guild-command="0-1"] [data-gctab="overview"]');
click(ov);
const sect = await until(() => d.querySelector('.rg-guild[data-open="0-1"] .gld-body'));
check('…its Overview tab is the guild\'s section view', !!sect);
dom.window.close();

// ══════════════════════════════════════════════════════════════════════════
// G1:6 — Galaxy, while a contest runs; 6n — none
// ══════════════════════════════════════════════════════════════════════════
console.log('— Galaxy (G1:6)');
dom = await load('?fixture=guilds#/guild/galaxy');
w = dom.window; d = w.document;
let gal = await until(() => d.querySelector('.rg-galaxy [data-card="standings"] tbody tr') && d.querySelector('.rg-galaxy'));
check('Galaxy is a tab of the room', !!gal && d.querySelector('#cmd-tabs [data-tab="galaxy"]').getAttribute('aria-selected') === 'true');
const race = gal.querySelector('[data-card="race"]');
check('desktop contest chart scales to its workspace and labels each series', race.querySelector('.v-ch').style.width === '100%' && race.querySelector('.analytics-legend').children.length === 4);
gal.querySelector('.analytics-tools button').click();
await tick(20);
check('Custom chart opens the native chart editor', (w.__HARNESS_CALLS__ || []).some(c => c.cmd === 'open_terminal_card_new' && c.args.kind === 'chart'));
{
  const native = w.__TAURI__.core.invoke, opened = [];
  const params = {series:'[{"source":"market","metric":"best"}]', window:'604800', scale:'log'};
  w.__TAURI__.core.invoke = (cmd,args) => cmd === 'terminal_charts' ? Promise.resolve([{name:'Market trend',word:'TREND',params},{name:'<img src=x>',params:{}}]) : cmd === 'open_terminal_card_new' ? (opened.push(args),Promise.resolve({})) : native(cmd,args);
  gal.querySelector('.analytics-saved-head button').click();
  await until(()=>gal.querySelectorAll('.analytics-saved-row').length === 2);
  const search = gal.querySelector('.analytics-saved input'); search.value = 'trend'; search.dispatchEvent(new w.Event('input'));
  check('saved charts filter by name or command word and escape names', gal.querySelectorAll('.analytics-saved-row').length === 1 && !gal.querySelector('.analytics-saved img'));
  gal.querySelector('.analytics-saved-row button').click(); await tick(20);
  check('opening a saved chart preserves its series, range and scale', opened[0]?.kind === 'chart' && opened[0]?.params.series === params.series && opened[0]?.params.window === '604800' && opened[0]?.params.scale === 'log');
  w.__TAURI__.core.invoke = (cmd,args) => cmd === 'terminal_charts' ? Promise.reject(new Error('offline')) : native(cmd,args);
  gal.querySelector('.analytics-saved-head button').click(); await tick(20);
  check('saved-chart read failure remains visible and retry is enabled', /offline/.test(gal.querySelector('.analytics-saved [role=status]').textContent) && !gal.querySelector('.analytics-saved-head button').disabled);
  w.__TAURI__.core.invoke = native;
}


{
  const native=w.__TAURI__.core.invoke,opened=[];let finish;
  w.__TAURI__.core.invoke=(cmd,args)=>cmd==='open_terminal_card_new'?(opened.push(args),new Promise(resolve=>{finish=resolve;})):native(cmd,args);
  const box=gal.querySelector('.analytics-records'),form=box.querySelector('form'),input=form.querySelector('input'),family=form.querySelector('select');
  input.value='2-123';form.dispatchEvent(new w.Event('submit',{cancelable:true}));
  check('player records reject non-player subjects without native handoff',opened.length===0 && /Enter a player ID/.test(box.textContent));
  input.value='1-195';input.dispatchEvent(new w.Event('input'));family.value='econ';family.dispatchEvent(new w.Event('change'));
  form.dispatchEvent(new w.Event('submit',{cancelable:true}));form.dispatchEvent(new w.Event('submit',{cancelable:true}));
  input.value='1-999';
  check('achievement handoff captures exact player and family once',opened.length===1 && opened[0].kind==='record' && opened[0].params.id==='1-195' && opened[0].params.family==='econ');
  finish({});await tick();
  check('handoff feedback retains submitted player after editing',/Opened achievements for 1-195/.test(box.textContent));
  form.querySelector('[type=button]').click();
  check('hull tally uses exact player without an achievement-family filter',opened[1]?.kind==='tally' && opened[1]?.params.id==='1-999' && !opened[1]?.params.family);
  finish({});await tick();
  w.__TAURI__.core.invoke=(cmd,args)=>cmd==='open_terminal_card_new'?Promise.reject(new Error('window unavailable')):native(cmd,args);
  form.dispatchEvent(new w.Event('submit',{cancelable:true}));await tick();
  check('record handoff failure preserves controls and selection for retry',/window unavailable/.test(box.textContent) && input.value==='1-999' && family.value==='econ' && !form.querySelector('[type=submit]').disabled);
  w.__TAURI__.core.invoke=native;
}

check('the contest race is a contest part, drawn while a contest runs', race && race.getAttribute('data-ctx') === 'contest' && !!race.querySelector('svg'));
check('its readout: now · Rekt Gang 1,200 · Orbital Hydro 1,000 · Bad Kids 600 · Ashfall 100', / now · Rekt Gang 1,200 · Orbital Hydro 1,000 · Bad Kids 600 · Ashfall 100$/.test(words(race.querySelector('.rg-readout'))), words(race.querySelector('.rg-readout')));
check('…in contest time (day 8 of the contest)', /^day 8 of the contest/.test(words(race.querySelector('.rg-readout'))), words(race.querySelector('.rg-readout')));
const st = gal.querySelector('[data-card="standings"]');
const srows = [...st.querySelectorAll('tbody tr')].map((r) => [...r.children].map(words).join(' | '));
check('Standings rank by sectors led, then points', srows.join(' / ') === '1 | Rekt Gang | 2 · 44, 127 | 1,200 / 2 | Orbital HydroGuild | 1 · 999 | 1,000 / 3 | Bad Kids | 0 | 600 / 4 | AshfallYours | 0 | 100 / 5 | TidewrightYours | 0 | 0 / 5 | LanternYours | 0 | 0', srows.join(' / '));
check('Guilds and Members radios; Guilds is a contest part', [...st.querySelectorAll('[role="radio"]')].map(words).join() === 'Guilds,Members' && st.querySelector('[data-by="guilds"]').getAttribute('data-ctx') === 'contest');
const sec = gal.querySelector('[data-card="sectors"]');
check('Sectors: each scoring sector names its leader and its cells', sec && sec.getAttribute('data-ctx') === 'contest' && [...sec.querySelectorAll('.rg-sector .t')].map(words).join(' / ') === '44 Rekt Gang 600 / 127 Rekt Gang 600 / 999 Orbital Hydro 700', sec && [...sec.querySelectorAll('.rg-sector .t')].map(words).join(' / '));
check('…one cell a hundred points: 44 = 6 + 3 + 3', sec.querySelector('[data-sector="44"] .rg-cells').children.length === 12 && /cell = 100 points/.test(words(sec)));
const toks = gal.querySelector('[data-card="tokens"]');
check('Guild tokens: Orbital Hydro 0.40 α per token · you hold 300 · 120 α', toks && /Orbital Hydro0\.40 α per token · you hold 300 · 120 α/.test(words(toks)), toks && words(toks));
dom.window.close();

console.log('— Galaxy with no contest (G1:6n)');
dom = await load('?fixture=guilds&contest=0#/guild/galaxy');
w = dom.window; d = w.document;
gal = await until(() => d.querySelector('.rg-galaxy [data-card="standings"] tbody tr') && d.querySelector('.rg-galaxy'));
check('no contest: the race is absent', !!gal && !gal.querySelector('[data-card="race"]') && !d.querySelector('[data-ctx="contest"]'));
check('…the Sectors panel and the Guilds radio are absent', !gal.querySelector('[data-card="sectors"]') && !gal.querySelector('[role="radio"]'));
const st2 = gal.querySelector('[data-card="standings"]');
check('Standings is by members, the panel\'s sub-head', /by members/.test(words(st2.querySelector('.pnl-h'))) && [...st2.querySelectorAll('thead th')].map(words).join() === 'Rank,Guild,Members');
const m2 = [...st2.querySelectorAll('tbody tr')].map((r) => [...r.children].map(words).join(' | '));
check('…Orbital Hydro 40, Lumen Accord 22, Bad Kids 18, Rekt Gang 14, Ashfall 9, Tidewright 3, Lantern 1', m2.join(' / ') === '1 | Orbital HydroGuild | 40 / 2 | Lumen Accord | 22 / 3 | Bad Kids | 18 / 4 | Rekt Gang | 14 / 5 | AshfallYours | 9 / 6 | TidewrightYours | 3 / 7 | LanternYours | 1', m2.join(' / '));
check('no word about the missing contest', !/contest/i.test(words(gal)));
dom.window.close();

// ══════════════════════════════════════════════════════════════════════════
// Diplomacy, Telemetry, the old rail
// ══════════════════════════════════════════════════════════════════════════
console.log('— Diplomacy · Telemetry · the retired rail');
dom = await load('?fixture=guilds&diplomacy=1#/guild/diplomacy');
w = dom.window; d = w.document;
// r24 6B: diplomacy.js draws the tab (D1:1); diplomacy.test.mjs covers it.
const dip = await until(() => host(d).querySelector('.dp-g4 .dp-pres'));
check('Diplomacy draws the guilds around you (diplomacy.js)', !!dip && host(d).getAttribute('data-tab') === 'diplomacy');
w.location.hash = '#/guild/telemetry';
const fr = await until(() => d.querySelector('iframe.rg-telemetry'));
check('Telemetry frames the Telemetry card\'s deck', fr && /ws=cmd-system-telemetry/.test(fr.getAttribute('src') || ''));
check('Lab names all five AARRR stages and scopes its frame skin', /Acquisition, Activation, Retention, Referral, Revenue/.test(d.querySelector('.lab-tools').textContent) && /skin=console/.test(fr.src));
check('Lab provides direct tools and a labelled object lookup', d.querySelectorAll('.lab-actions > button').length === 4 && !!d.querySelector('.lab-lookup label input'));
{
  const invoke = w.__TAURI__.core.invoke, calls = [];
  w.__TAURI__.core.invoke = (name, args) => { if (name === 'open_terminal_card_new') { calls.push(args); return Promise.reject('window unavailable'); } return invoke(name, args); };
  const sound = [...d.querySelectorAll('.lab-actions > button')].find(b => b.textContent === 'Sound editor');
  sound.click(); await tick();
  check('Lab opens the native sound editor with retryable failure feedback', calls.length === 1 && calls[0].kind === 'sounds' && !sound.disabled && /could not open/.test(words(d.querySelector('.lab-tools [role=alert]'))));
  w.__TAURI__.core.invoke = invoke;
}
const lay = await w.Command.route('terminal_layout_get', { workspace: 'cmd-system-telemetry' });
check('…whose layout is the Telemetry card', lay && lay.cards.length === 1 && lay.cards[0].type === 'onboarding');
{
  // jsdom does no layout, so ask the stylesheets: a frame with no height rule keeps the browser's 150 px and cut the card after its filter row.
  const grows = (el) => [...d.styleSheets].some((ss) => { try { return [...ss.cssRules].some((r) => r.style && /1 1 auto/.test(r.style.flex || '') && r.selectorText && el.matches(r.selectorText)); } catch (e) { return false; } });
  const chain = [fr, fr && fr.parentElement, fr && fr.parentElement && fr.parentElement.parentElement];
  check('…and the frame and its two columns grow to fill the room (not a 150 px frame)', chain.every((el) => el && grows(el)), chain.map((el) => el && el.className).join(' < '));
}
dom.window.close();
// r24 Phase 7: `?rooms=0` is gone; the old Ranks and Treasury deck tabs land on Your guilds.
dom = await load('?fixture=guilds&rooms=0#/guild/treasury');
w = dom.window; d = w.document;
await until(() => d.querySelector('.rg-body'));
check('?rooms=0 is ignored and #/guild/treasury lands on Your guilds', !!d.querySelector('.rg-body') && /#\/guild\/yours$/.test(w.location.hash), w.location.hash);
dom.window.close();

// ══════════════════════════════════════════════════════════════════════════
// Hostile names
// ══════════════════════════════════════════════════════════════════════════
console.log('— Hostile names');
dom = await load('?fixture=guilds&hostile=1#/guild');
w = dom.window; d = w.document;
await until(() => d.querySelector('.rg-tbl tr[data-guild="0-18"]') && d.querySelector('[data-ask="1-6011"]'));
const h0 = host(d);
check('a guild named with markup draws as text in the table', /<img src=x onerror=/.test(words(h0.querySelector('tr[data-guild="0-18"]'))) && !h0.querySelector('tr[data-guild="0-18"] img'));
check('a player named with markup draws as text in the inbox', /<b onmouseover=/.test(words(h0.querySelector('[data-ask="1-6011"]'))) && !h0.querySelector('[data-ask="1-6011"] b'));
w.RoomGuilds.open('0-18');
await until(() => d.querySelector('[data-guild-page="0-18"] [data-card="treasury"]'));
check('…and on its page', /<img src=x/.test(words(d.querySelector('[data-guild-page="0-18"] .gld-head h2'))) && !d.querySelector('[data-guild-page="0-18"] img[src="x"]'));
w.location.hash = '#/guild/galaxy';
await until(() => d.querySelector('.rg-galaxy [data-card="standings"] tbody tr'));
check('…and in the Galaxy\'s standings', [...d.querySelectorAll('.rg-galaxy [data-card="standings"] a.ref')].some((a) => /<img src=x/.test(a.textContent)) && !d.querySelector('.rg-galaxy img[src="x"]'));
await tick(200);
check('no markup ran', !w.__pwnGuilds);
dom.window.close();

// Failed history is distinct from a confirmed empty history; retry rereads both sources.
dom = await load('?fixture=guilds#/guild'); w=dom.window; d=w.document;
await until(()=>d.querySelector('.rg-tbl tr[data-guild="0-18"]'));
const nativeHistoryInvoke=w.__TAURI__.core.invoke;
w.__TAURI__.core.invoke=(name,args)=>/^(terminal_guild_banks|terminal_guild_bank_history)$/.test(name)?Promise.reject('offline'):nativeHistoryInvoke(name,args);
w.RoomGuilds.open('0-18');
await until(()=>d.querySelector('.gld-retry'));
check('failed treasury read is unavailable, not empty history', /Treasury history unavailable/.test(words(d.querySelector('.gld-chart'))) && !d.querySelector('.gld-chart svg'));
check('failed token history does not claim no activity', words(d.querySelector('.gld-last'))==='Token movement history unavailable.');
w.__TAURI__.core.invoke=nativeHistoryInvoke;
d.querySelector('.gld-retry').click();
await until(()=>d.querySelector('.gld-chart svg'));
check('retry restores history and removes retry', !d.querySelector('.gld-retry') && /hourly samples recorded/.test(words(d.querySelector('.gld-coverage'))));
check('treasury chart exposes units and time boundaries', /Treasury · α/.test(words(d.querySelector('.gld-chart'))) && /7d ago/.test(words(d.querySelector('.gld-chart'))));
dom.window.close();

// ── Source guards ──
const room = read('frontend/room-guilds.js');
check('room-guilds.js never writes innerHTML', !/innerHTML/.test(room));
check('no command in room-guilds.js signs', !/mcp_ticket_sign|mcp_struct_act|mcp_action/.test(room));
check('command.html loads the room after guild.js', (() => { const h = read('frontend/command.html'); return h.indexOf('guild.js') < h.indexOf('room-guilds.js') && h.indexOf('board-terminal-contest.js') < h.indexOf('room-guilds.js'); })());

console.log(failures ? `\n${failures} FAILED` : '\nall passed');
process.exit(failures ? 1 : 0);
