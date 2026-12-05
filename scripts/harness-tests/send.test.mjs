// Send: the one Send Ticket (DESIGN §2 "Send", §5c Signs / Inverses / Keys; boards
// B14:1 Ledger / Send, B14:1b three To rows, B9:1 the Cluster's bounty; P4-G).
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/send.test.mjs
//
// Worlds: `?fixture=guild#/ledger/send` (Vesk 4,820 α · Hydro token 300 · ore
// 1,240 on 2-4410; Recent Orrin · Orbital Hydro · Fenwick) and
// `?fixture=cluster&view=appliance&kind=cluster` (the bounty: Quell 24 · Ilse 12 ·
// Pike 6 α). mcp_ticket_preview / mcp_ticket_sign answer in P4-R's shapes
// (ticket_acts.rs: Send to one signs one vault send; to several ONE transaction,
// `send to n · 1 signature`).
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

// ══════════════════════════════════════════════════════════════════════════
// B14:1 — Ledger / Send: Balances and Recent beside the one Send Ticket
// ══════════════════════════════════════════════════════════════════════════
console.log('— Ledger / Send (B14:1)');
let dom = await load('?fixture=guild#/ledger/send', { 'structs.send.recent.1-195': RECENT });
let w = dom.window, d = w.document;
const host = () => d.getElementById('cmd-native-ledger');
const tk = () => host() && host().querySelector('section.pnl[data-ticket="send"]');
await until(() => tk() && tk().querySelector('.fld .pick') && /Orrin/.test(words(tk())), 20000);
check('History draws Send itself: its one tab is Send (Balances → Industry › Alpha, History → System › Signing; r24 Phase 7)', [...d.querySelectorAll('#cmd-tabs [role="tab"]')].map(words).join(',') === 'Send'
  && d.querySelector('#cmd-tabs [data-tab="send"]').getAttribute('aria-selected') === 'true' && !host().classList.contains('hidden'));
const bal = host().querySelector('[data-card="balances"]');
const kvs = [...bal.querySelectorAll('dt')].map((t) => words(t) + '=' + words(t.nextElementSibling));
check('Balances: Alpha 4,820 α · Hydro token 300 · Ore · 2-4410 1,240 (drawn, off: ore can never be sent)',
  kvs.join(' | ') === 'Alpha=4,820 α | Hydro token=300 | Ore · 2-4410=1,240' && !!bal.querySelector('dd.off') && !!bal.querySelector('dt .id'), kvs.join(' | '));
const recent = host().querySelector('[data-card="recent"]');
check('Recent: Orrin · 1-311 (selected), Orbital Hydro · 0-1, Fenwick · 1-208', [...recent.querySelectorAll('[data-recent]')].map(words).join(' | ') === 'Orrin · 1-311 | Orbital Hydro · 0-1 | Fenwick · 1-208'
  && recent.querySelector('[data-recent="1-311"]').classList.contains('sel'));
await until(() => /built at block/.test(words(tk().querySelector('.pnl-h'))), 3000);
check('the Send Ticket: H2 Send, as Vesk · 1-195 · built at block 2,591,340', words(tk().querySelector('h2')) === 'Send' && /as Vesk · 1-195 · built at block 2,591,340/.test(words(tk().querySelector('.pnl-h'))), words(tk().querySelector('.pnl-h')));
const picks = [...tk().querySelectorAll('.fld .pick')];
const toIn = () => tk().querySelector('input.snd-find');
const card = () => tk().querySelector('.snd-found .row');
await until(() => card() && /Player/.test(words(card())), 3000);
check('From ▾ Vesk · 1-195; To is a lookup field holding Orrin, its card `Orrin · 1-311` · `Player · Orbital Hydro · vault …`',
  words(picks[0]) === 'Vesk · 1-195 ▾' && picks.length === 1 && toIn().value === 'Orrin' && words(card().querySelector('.t')) === 'Orrin · 1-311' && !!card().querySelector('.t .id')
  && /^Player · Orbital Hydro · vault structs1s4m9…3mdjur$/.test(words(card().querySelector('.s2'))) && !!card().querySelector('.pfp'), words(card()));
check('the To field is a labelled combobox', toIn().getAttribute('role') === 'combobox' && d.querySelector('label[for="' + toIn().id + '"]') && words(d.querySelector('label[for="' + toIn().id + '"]')) === 'To');
check('Asset is a radiogroup: Alpha (checked) · Hydro token; ore is not a choice', [...tk().querySelectorAll('.fld [role="radiogroup"]')[0].querySelectorAll('[role="radio"]')].map((b) => words(b) + ':' + b.getAttribute('aria-checked')).join(',') === 'Alpha:true,Hydro token:false');
check('Amount: an input and 10 · 100 · 1,000 · All; Memo', !!tk().querySelector('input.snd-amt') && [...tk().querySelectorAll('.fld [role="radiogroup"]')[1].querySelectorAll('[role="radio"]')].map(words).join(',') === '10,100,1,000,All'
  && !!tk().querySelector('input[id^="snd-memo"]'));
let plan = () => tk() && tk().querySelector('[data-plan="send"]');
check('no amount yet: the plan reads No change (dim, no fill, no keycap)', words(plan()) === 'No change' && plan().getAttribute('aria-disabled') === 'true' && !plan().classList.contains('pri'));
check('focus starts on From', d.activeElement === picks[0]);
type(tk().querySelector('input.snd-amt'), '40');
await until(() => /Send 40 α to Orrin/.test(words(plan())));
const eff = () => [...tk().querySelectorAll('dl.eff > div')].map((x) => words(x.querySelector('dt')) + ': ' + words(x.querySelector('dd')));
check('typed 40: Available 4,820 α · After 4,780 α · Signs send 1 · 1 signature', eff().join(' | ') === 'Available: 4,820 α | After: 4,780 α | Signs: send 1 · 1 signature', eff().join(' | '));
check('filled plan `Send 40 α to Orrin · 1-311 ⌘↵` (no Undo returns a Send)', words(plan()) === 'Send 40 α to Orrin · 1-311 Cmd Enter' && plan().classList.contains('pri') && plan().getAttribute('data-key') === 'cmd-enter'
  && !!plan().querySelector('.val .cur'), words(plan()));
type(tk().querySelector('input[id^="snd-memo"]'), 'for Dockside');
key(tk().querySelector('input.snd-amt'), 'Enter');
await tick(200);
check('Enter in a field signs nothing (⌘↵ signs a Send)', signs(w).length === 0);
key(tk().querySelector('input.snd-amt'), 'Enter', { metaKey: true });
const res = await until(() => host().querySelector('.snd-res p.res[data-result="send"]'));
check('⌘↵: mcp_ticket_sign {act:send, args:{from 1-195, denom ualpha, to:[Orrin 40 α = 40,000,000], memo}}', signs(w).length === 1
  && JSON.stringify(signs(w)[0]) === JSON.stringify({ act: 'send', args: { from: '1-195', denom: 'ualpha', to: [{ player: '1-311', alpha: 40, amount: 40000000 }], memo: 'for Dockside' } }), JSON.stringify(signs(w)));
check('result `✓ Sent 40 α to Orrin · block 2,591,347` (the app\'s words): role=status on the words, no inverse (Send has none)', !!res && words(res.querySelector('[role="status"]')).replace(/^✓\s?/, '') === 'Sent 40 α to Orrin · block 2,591,347'
  && !res.querySelector('button.lb'), words(res));
await until(() => d.activeElement === res && tk() && tk().querySelector('input.snd-amt'), 4000);
check('focus lands on the result line; the Send opens again for the next transfer', d.activeElement === res && !!tk());
check('Recent remembers Orrin first (local, per account)', JSON.parse(w.localStorage.getItem('structs.send.recent.1-195'))[0].player === '1-311');
// Over what you hold: the refusal in the act's voice; nothing signs.
type(tk().querySelector('input.snd-amt'), '5000');
await until(() => tk().querySelector('p.warn [role="alert"]'));
check('5,000 α: After in amber, the plan plain, `Send not sent · 5,000 α of 4,780 α held` (role=alert)', /After: -?220 α/.test(eff().join('|')) && !plan().classList.contains('pri')
  && words(tk().querySelector('p.warn [role="alert"]')) === 'Send not sent · 5,000 α of 4,780 α held', words(tk().querySelector('p.warn')));
plan().click();
await tick(200);
check('…a click re-checks and signs nothing', signs(w).length === 1);
// Recent picks the To and opens its Dossier beside the Ticket (B14:1 note 2).
host().querySelector('[data-recent="1-208"]').click();
await until(() => card() && /Fenwick · 1-208/.test(words(card())));
check('a Recent row sets To and opens its Dossier in the pane', toIn().value === 'Fenwick' && /Fenwick · 1-208/.test(words(card())) && d.getElementById('dossier-pane').getAttribute('data-id') === '1-208');
// The quick amounts.
tk().querySelectorAll('.fld [role="radiogroup"]')[1].querySelector('[data-value="100"]').click();
await until(() => /Send 100 α to Fenwick/.test(words(plan())));
check('100 sets the amount and the plan', tk().querySelector('input.snd-amt').value === '100 α' && /Send 100 α to Fenwick · 1-208/.test(words(plan())), tk().querySelector('input.snd-amt').value);
check('Ticket.openers.send is registered (a Needs-you / ⌘K plan lands in this Ticket)', typeof w.Ticket.openers.send === 'function');

// ── To takes anything a recipient can be (mcp_send_lookup) ──
console.log('— To: a name, an id, an address, a vault');
const menu = () => tk().querySelector('.snd-pk > .menu');
const opts = () => [...menu().querySelectorAll('[role="option"]')].map(words);
toIn().focus();
type(toIn(), '');
await until(() => !menu().classList.contains('hidden') && opts().length === 3);
check('an empty field lists Recent: Orrin, Orbital Hydro, Fenwick', opts().join(' | ') === 'Orrin · 1-311Recent | Orbital Hydro · 0-1Recent | Fenwick · 1-208Recent', opts().join(' | '));
check('…and with no To the plan reads No change', words(plan()) === 'No change', words(plan()));
type(toIn(), 'or');
await until(() => opts().length === 2 && /Orbital/.test(opts()[0]));
check('a name lists what matches: the guild and the player (each says what it is)', opts().join(' | ') === 'Orbital Hydro · 0-1Guild | Orrin · 1-311Player', opts().join(' | '));
key(toIn(), 'ArrowDown'); key(toIn(), 'ArrowDown');
check('↓ moves the highlight (aria-activedescendant)', toIn().getAttribute('aria-activedescendant') === menu().querySelectorAll('[role="option"]')[1].id);
key(toIn(), 'Enter');
await until(() => card() && /Orrin · 1-311/.test(words(card())) && menu().classList.contains('hidden') && /Send 100 α to Orrin/.test(words(plan())));
check('Enter takes the highlighted hit; the plan names it', /Send 100 α to Orrin · 1-311/.test(words(plan())), words(plan()));
type(toIn(), '0-1');
await until(() => card() && /Guild/.test(words(card())));
check('a guild id needs no menu: `Orbital Hydro · 0-1` · `Guild · [OH] · vault …`', menu().classList.contains('hidden') && words(card().querySelector('.t')) === 'Orbital Hydro · 0-1'
  && /^Guild · \[OH\] · vault structs1tzsn…52l5aa$/.test(words(card().querySelector('.s2'))) && !card().querySelector('.pfp'), words(card()));
type(toIn(), 'structs1124vaskly5vns6vac5286z0qgafe993gn9aw65c'.replace('structs11', 'structs1'));
await until(() => card() && /found by its vault/.test(words(card())));
check('a player\'s vault address finds its owner: `Fenwick · 1-208` · `found by its vault`', /^Fenwick · 1-208$/.test(words(card().querySelector('.t'))) && /^Player · Orbital Hydro · found by its vault$/.test(words(card().querySelector('.s2'))), words(card()));
await until(() => /Send 100 α to Fenwick/.test(words(plan())));
check('…and Send pays the owner (vault → vault)', /Send 100 α to Fenwick · 1-208/.test(words(plan())), words(plan()));
type(toIn(), 'structs1lxavphjzwxw5uzkjs9wuzyysq0xczntwxeuh4s');
await until(() => card() && /found by its address/.test(words(card())));
check('a registered signing address finds its player', /^Orrin · 1-311$/.test(words(card().querySelector('.t'))), words(card()));
const EXT = 'structs1gamp2x60t82e5z76e3vss40x86agfdk9dd4alh';
type(toIn(), EXT);
await until(() => card() && /not a player or guild/.test(words(card())));
check('an outside address: `structs1gamp…dd4alh` · `Address · not a player or guild`', words(card().querySelector('.t')) === 'structs1gamp…dd4alh' && words(card().querySelector('.s2')) === 'Address · not a player or guild', words(card()));
type(tk().querySelector('input.snd-amt'), '2');
await until(() => /Send 2 α to structs1gamp/.test(words(plan())));
const before = signs(w).length;
key(tk().querySelector('input.snd-amt'), 'Enter', { metaKey: true });
await until(() => signs(w).length === before + 1);
check('⌘↵ signs to the address itself', signs(w)[before].args.to[0].player === EXT, JSON.stringify(signs(w)[before]));
await until(() => tk() && toIn(), 4000);
type(toIn(), '1-9999');
await until(() => menu() && /no player 1-9999 on chain/.test(words(menu())));
check('an unknown id says so in the menu (role=status), and nothing is picked', /no player 1-9999 on chain/.test(words(menu().querySelector('[role="status"]'))) && !card());
type(toIn(), 'zzz');
await until(() => /nobody named zzz/.test(words(menu())));
check('a name with no match: `nobody named zzz`', /nobody named zzz/.test(words(menu())));
key(toIn(), 'Escape');
check('Escape closes the menu', menu().classList.contains('hidden'));
// A token Send carries its denom and base units (the Rust act signs THAT denom).
type(toIn(), '1-311');
await until(() => card() && /Orrin · 1-311/.test(words(card())));
tk().querySelectorAll('.fld [role="radiogroup"]')[0].querySelector('[role="radio"]:not([aria-checked="true"])').click();
type(tk().querySelector('input.snd-amt'), '10');
await until(() => !/No change/.test(words(plan())) && /Orrin/.test(words(plan())));
const b2 = signs(w).length;
key(tk().querySelector('input.snd-amt'), 'Enter', { metaKey: true });
await until(() => signs(w).length === b2 + 1);
check('a Hydro token Send signs denom uguild.0-1 and the token\'s base units (10 → 10,000,000); Rust signs THAT denom (ticket_acts send_rows)',
  JSON.stringify(signs(w)[b2].args) === JSON.stringify({ from: '1-195', denom: 'uguild.0-1', to: [{ player: '1-311', alpha: 10, amount: 10000000 }] }), JSON.stringify(signs(w)[b2]));
dom.window.close();

// ══════════════════════════════════════════════════════════════════════════
// B14:1b — the Cluster's bounty: one Send, three To rows
// ══════════════════════════════════════════════════════════════════════════
console.log('— the bounty, three To rows (B9:1, B14:1b)');
dom = await load('?fixture=cluster&view=appliance&kind=cluster');
w = dom.window; d = w.document;
await until(() => d.querySelector('[data-clu="send-bounty"]'), 20000);
const bountyBtn = d.querySelector('[data-clu="send-bounty"]');
check('the bounty row: `owed 42 α · since 06:10` · `Send 42 α · Quell, Ilse, Pike ▸` (plain: a choice is left)', /owed 42 α · since 06:10/.test(words(d.querySelector('[data-clu="bounty"]')))
  && words(bountyBtn) === 'Send 42 α · Quell, Ilse, Pike ▸' && !bountyBtn.classList.contains('pri') && !!bountyBtn.querySelector('.opn'), words(bountyBtn));
bountyBtn.click();
const t2 = await until(() => d.querySelector('section[data-ticket="send"][data-send="many"]'));
check('opens in place (the appliance\'s Ticket host); the plan slot and rows step aside', !!t2 && !!t2.closest('.apl-tk') && d.querySelector('.apl-body').classList.contains('hidden'));
const toRows = () => [...t2.querySelectorAll('[data-to]')];
check('To · 3: Quell · 1-529 proxy 24 · Ilse · 1-874 pheral 12 · Pike · 1-640 pheral 6', words(t2.querySelector('.fld [role="group"]').previousSibling) === 'To · 3'
  && toRows().map((r) => words(r.querySelector('.who')) + '=' + r.querySelector('input').value).join(' | ') === 'Quell · 1-529proxy=24 | Ilse · 1-874pheral=12 | Pike · 1-640pheral=6', toRows().map((r) => words(r)).join(' | '));
check('each amount is labelled for its row ("Quell, amount in alpha"); each row has − named "Remove Quell"', toRows().every((r) => {
  const i = r.querySelector('input'); const l = t2.querySelector('label[for="' + i.id + '"]');
  return l && /^.+, amount in alpha$/.test(words(l)) && r.querySelector('button.lb.op').getAttribute('aria-label') === 'Remove ' + words(r.querySelector('a.t')).split(' · ')[0];
}));
check('focus starts on the first amount (Quell)', d.activeElement === toRows()[0].querySelector('input'));
const eff2 = () => [...t2.querySelectorAll('dl.eff > div')].map((x) => words(x.querySelector('dt')) + ': ' + words(x.querySelector('dd')));
plan = () => t2.querySelector('[data-plan="send"]');
await until(() => /send to 3/.test(eff2().join('|')));
check('Total 42 α · After 4,778 α · Signs `send to 3 · 1 signature` (one transaction carries all three)', eff2().join(' | ') === 'Total: 42 α | After: 4,778 α | Signs: send to 3 · 1 signature', eff2().join(' | '));
check('plan `Send 42 α · Quell, Ilse, Pike ⌘↵`', words(plan()) === 'Send 42 α · Quell, Ilse, Pike Cmd Enter' && plan().classList.contains('pri'), words(plan()));
type(toRows()[1].querySelector('input'), '10');
await until(() => /Total: 40 α/.test(eff2().join('|')));
check('Ilse 12 → 10: Total 40 α, the plan follows', /Send 40 α · Quell, Ilse, Pike/.test(words(plan())));
toRows()[2].querySelector('button.lb.op').click();
await until(() => toRows().length === 2 && /Quell, Ilse Cmd Enter$/.test(words(plan())));
check('− removes Pike: To · 2, `Send 34 α · Quell, Ilse`, focus back on the + To control', words(t2.querySelector('.fld [role="group"]').previousSibling) === 'To · 2' && words(plan()) === 'Send 34 α · Quell, Ilse Cmd Enter'
  && d.activeElement && words(d.activeElement) === '+ To', words(plan()));
t2.querySelector('.btns .lb').click();
const newTo = await until(() => t2.querySelector('.snd-new input.snd-find'));
type(newTo, '1-640');
await until(() => toRows().length === 3);
check('+ To takes the same lookup (a player id): a third row, focus in its amount', toRows()[2].getAttribute('data-to') === '1-640' && d.activeElement === toRows()[2].querySelector('input'));
await until(() => words(plan()) === 'No change', 2000);
check('…an empty amount reads No change until it is filled', words(plan()) === 'No change', words(plan()));
toRows()[2].querySelector('button.lb.op').click();
await until(() => toRows().length === 2 && /Quell, Ilse/.test(words(plan())));
await until(() => /send to 2/.test(eff2().join('|')));
check('two To rows: Signs `send to 2 · 1 signature`', /Signs: send to 2 · 1 signature$/.test(eff2().join(' | ')), eff2().join(' | '));
key(plan(), 'Enter');
await tick(150);
check('Enter on the plan does not sign a ⌘↵ plan', signs(w).length === 0);
key(plan(), 'Enter', { metaKey: true });
const r2 = await until(() => d.querySelector('[data-apl-slot] p.res[data-result="send"]'));
check('⌘↵ signs ONE act: send {to: Quell 24, Ilse 10}', signs(w).length === 1 && JSON.stringify(signs(w)[0].args.to) === JSON.stringify([{ player: '1-529', alpha: 24, amount: 24000000 }, { player: '1-874', alpha: 10, amount: 10000000 }]), JSON.stringify(signs(w)));
check('one signature: no `n of m signed` progress line was drawn', !d.querySelector('[data-apl-slot] [role="status"][aria-label*=" of 2 signed"]') && !/of 2 signed/.test(words(d.querySelector('[data-apl-slot]'))));
check('result `✓ Sent 34 α to Quell, Ilse · block 2,591,347` under the meter, no inverse', !!r2 && words(r2.querySelector('[role="status"]')).replace(/^✓\s?/, '') === 'Sent 34 α to Quell, Ilse · block 2,591,347' && !r2.querySelector('button.lb'), words(r2));
await until(() => !d.querySelector('.apl-body').classList.contains('hidden') && /owed 6 α/.test(words(d.querySelector('[data-clu="bounty"]'))), 4000);
check('the appliance re-reads: the plan slot is back and the bounty owes Pike 6 α', /owed 6 α/.test(words(d.querySelector('[data-clu="bounty"]'))) && /Send 6 α · Pike ▸/.test(words(d.querySelector('[data-clu="send-bounty"]'))));
// A Needs-you / Next plan lands here (Ticket.openers.send, needs_you.rs shapes).
const slot = d.createElement('div'); d.body.appendChild(slot);
w.Ticket.press({ act: 'send', args: { to: ['1-529', '1-874'], names: ['Quell', 'Ilse'], split: [24, 12] }, key: 'open' }, 'click', { host: slot, slot: slot });
const t3 = await until(() => slot.querySelector('section[data-ticket="send"]'));
check('Ticket.press({act:send, args:{to, split}, key:open}) opens the Send with its To rows', !!t3 && [...t3.querySelectorAll('[data-to]')].map((r) => r.getAttribute('data-to') + '=' + r.querySelector('input').value).join(',') === '1-529=24,1-874=12');
t3.querySelector('.btns > .btn:not([data-plan])').click();
await tick(50);
// Escaping: a recipient's name is other players' words.
const slot2 = d.createElement('div'); d.body.appendChild(slot2);
await w.Send.open(slot2, { to: [{ player: '1-666', name: '<img src=x onerror="window.__PWN__=1">Rogue', alpha: 1 }, { player: '1-529', name: 'Quell', alpha: 1 }] });
await tick(100);
check('a hostile name is drawn as text (no markup, no script)', !w.__PWN__ && !slot2.querySelector('img[src="x"]') && /<img src=x/.test(words(slot2)));
dom.window.close();

// ══════════════════════════════════════════════════════════════════════════
// The live shapes: mcp_inventory's `amount` is BASE units (ualpha, no amount_p),
// and the roster holds a stale primary row first, the real one named "primary".
// ══════════════════════════════════════════════════════════════════════════
console.log('\n— base units and the stale primary row');
dom = await load('?fixture=guild&stale=1&wallet=192301.039988#/ledger/send', { 'structs.send.recent.1-195': RECENT });
w = dom.window; d = w.document;
await until(() => tk() && tk().querySelector('.fld .pick') && /Orrin/.test(words(tk())), 20000);
{
  const bal2 = host().querySelector('[data-card="balances"]');
  const kv2 = [...bal2.querySelectorAll('dt')].map((t) => words(t) + '=' + words(t.nextElementSibling));
  check('Balances: 192,301,039,988 ualpha reads Alpha 192,301.04 α; 300,000,000 uhydro reads Hydro token 300', kv2.slice(0, 2).join(' | ') === 'Alpha=192,301.04 α | Hydro token=300', kv2.join(' | '));
  const picks2 = [...tk().querySelectorAll('.fld .pick')];
  check('From ▾ Vesk · 1-195: the live primary (no err, fresh), named by chain_name, not "primary"', words(picks2[0]) === 'Vesk · 1-195 ▾', words(picks2[0]));
  // r24 S2: ACTING AS left the strip; the primary Command reads (SCOPE ▾'s Me) is still the live one.
  check('the primary is Vesk · 1-195, never the stale Trainee · 1-90001', !!w.Command.state.me && w.Command.state.me.player_id === '1-195' && !d.getElementById('cmd-as'), JSON.stringify(w.Command.state.me));
  check('the stale primary row is not a From choice', !/1-90001|Trainee/.test(tk().innerHTML));
  type(tk().querySelector('input.snd-amt'), '3');
  await until(() => /Send 3 α to Orrin/.test(words(plan())));
  check('typed 3: Available 192,301.04 α · After 192,298.04 α', /^Available: 192,301\.04 α \| After: 192,298\.04 α/.test(eff().join(' | ')), eff().join(' | '));
  key(tk().querySelector('input.snd-amt'), 'Enter', { metaKey: true });
  await until(() => signs(w).length === 1);
  check('⌘↵ signs amount 3,000,000 (base units) for 3 α typed, from 1-195', signs(w).length === 1 && signs(w)[0].args.from === '1-195'
    && JSON.stringify(signs(w)[0].args.to) === JSON.stringify([{ player: '1-311', alpha: 3, amount: 3000000 }]), JSON.stringify(signs(w)));
}
dom.window.close();

// ══════════════════════════════════════════════════════════════════════════
// r24 C1 — From lists every purse you can spend; a treasury signs `guild_send`
// ══════════════════════════════════════════════════════════════════════════
console.log('— From: every purse you can spend (r24 C1, I1:7)');
dom = await load('?fixture=power&industry=1#/ledger/send');
w = dom.window; d = w.document;
await until(() => tk() && tk().querySelector('.fld .pick'), 20000);
{
  tk().querySelector('.fld .pick').click();
  await tick();
  const items = [...tk().querySelectorAll('.menu [role="menuitemradio"]')];
  const said = items.map((x) => words(x));
  check('From ▾ lists your vault first, your replicants, then each guild treasury you hold a right on',
    said[0] === 'Vesk · 1-195' && said.some((x) => /^R-0 · 1-4000$/.test(x)) && said.slice(-4).join(' / ') === 'Lantern treasury · 0-17 / Ashfall treasury · 0-18 / Tidewright treasury · 0-16 / Orbital Hydro treasury · 0-1', said.join(' / '));
  tk().querySelector('.menu [data-value="guild:0-1"]').click();
  await until(() => words(tk().querySelector('.fld .pick')) === 'Orbital Hydro treasury · 0-1 ▾', 3000);
  w.Send.ledger.h.setTo({ player: '1-311', name: 'Orrin' });
  type(tk().querySelector('input.snd-amt'), '40');
  await until(() => /2,360/.test(words(tk())) && /Signs as/.test(words(tk())), 5000);
  check('picking the treasury: the act is guild_send, its vault moves `2,400 → 2,360 α`, Orrin +40 α, Signs as the app\'s `Vesk · 1-195 · Treasury · Orbital Hydro rank 3`',
    !!tk().querySelector('[data-plan="guild_send"]') && eff().join(' | ') === 'Orbital Hydro treasury: 2,400 → 2,360 α | Orrin · 1-311: +40 α | Signs as: Vesk · 1-195 · Treasury · Orbital Hydro rank 3 | Signs: send 1 · 1 signature', eff().join(' | '));
  const gplan = tk().querySelector('[data-plan="guild_send"]');
  check('…the plan says where it comes from: `Send 40 α to Orrin · 1-311 from Orbital Hydro treasury Cmd Enter`', [...gplan.querySelectorAll('.pl')].map(words).join(' · ') === 'Send 40 α to Orrin · 1-311 from Orbital Hydro treasury Cmd Enter', words(gplan));
  tk().querySelector('.fld .pick').click();
  await tick();
  tk().querySelector('.menu [data-value="1-195"]').click();
  await until(() => tk().querySelector('[data-plan="send"]') && /^Available/.test(eff()[0] || ''), 5000);
  check('back to your own vault: the act is send again, with Available / After, signed as `Vesk · 1-195 · your vault`', !!tk().querySelector('[data-plan="send"]') && /^Available: [0-9,.]+ α$/.test(eff()[0]) && /Signs as: Vesk · 1-195 · your vault/.test(eff().join(" | ")), eff().join(' | '));
}
dom.window.close();
dom = await load('?fixture=power&industry=1&dimtreasury=1#/ledger/send');
w = dom.window; d = w.document;
await until(() => tk() && tk().querySelector('.fld .pick'), 20000);
{
  tk().querySelector('.fld .pick').click();
  await tick();
  const it = tk().querySelector('.menu [data-value="guild:0-1"]');
  check('a treasury nobody you hold can spend: in the list, dim, `needs Corvane (Treasury on 0-1)`, and not pickable',
    it && it.getAttribute('aria-disabled') === 'true' && /needs Corvane \(Treasury on 0-1\)$/.test(words(it)) && (it.click(), words(tk().querySelector('.fld .pick')) === 'Vesk · 1-195 ▾'), it && words(it));
}
dom.window.close();

// r24 Phase 5 (5G → 5I): Guilds & Galaxy's Send ▸ opens From that guild's treasury.
dom = await load('?fixture=power&industry=1#/ledger/send');
w = dom.window; d = w.document;
await until(() => tk() && tk().querySelector('.fld .pick'), 20000);
{
  const box = d.body.appendChild(d.createElement('div'));
  const h = await w.Send.open(box, { from: { kind: 'guild', guild: '0-18', name: 'Ashfall' }, to: [] });
  const t = () => box.querySelector('section[data-send]');
  await until(() => t() && t().querySelector('.fld .pick'), 5000);
  check('opts.from {kind: guild} (G1\'s Send ▸): From opens on that treasury, named as the From list names it; the act is guild_send', words(t().querySelector('.fld .pick')) === 'Ashfall treasury · 0-18 ▾'
    && t().getAttribute('data-ticket') === 'guild_send', t() && words(t().querySelector('.fld .pick')));
  h.setTo({ player: '1-311', name: 'Orrin' });
  type(t().querySelector('input.snd-amt'), '10');
  await until(() => t().querySelector('[data-plan="guild_send"]') && /40 → 30/.test(words(t())), 5000);
  const e2 = [...t().querySelectorAll('dl.eff > div')].map((x) => words(x.querySelector('dt')) + ': ' + words(x.querySelector('dd'))).join(' | ');
  check('…its Effect moves Ashfall\'s vault, Signs as its founder: `Ashfall treasury: 40 → 30 α | Orrin · 1-311: +10 α | Signs as: Ashfall Ops · 1-5124 · …`', !!t().querySelector('[data-plan="guild_send"]')
    && /^Ashfall treasury: 40 → 30 α \| Orrin · 1-311: \+10 α \| Signs as: Ashfall Ops · 1-5124 · your founder account · Treasury/.test(e2), e2);
  if (h.close) h.close('cancel');
}
dom.window.close();

// ⌘K: the palette routes Send to this Ticket (board.html loads send.js; board-terminal.js's marked route).
const bh = readFileSync(resolve(repo, 'frontend/board.html'), 'utf8');
const bt = readFileSync(resolve(repo, 'frontend/board-terminal.js'), 'utf8');
check('⌘K: board.html loads send.js after ticket.js; Terminal.openTicket routes Send to Send.open', bh.indexOf('src="send.js"') > bh.indexOf('src="ticket.js"') && /verb\.key === 'send' && window\.Send/.test(bt));

console.log(failures ? '\n' + failures + ' FAILED' : '\nall passed');
process.exit(failures ? 1 : 0);
