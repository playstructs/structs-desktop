// System and Ledger / Signing (DESIGN §2 "System infra", §8c System and Ledger
// rows; boards B14:2 and B14:4; P6-S).
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/system.test.mjs
//
// World: `?fixture=system` (07:13, block 2,591,340): relay 2 skipped after a
// failover, signer link answered 1 s ago, three queued signs, Damage control's
// three overnight lines, the Results hour (You 3 · Order 166), P5-R's prices.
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
// Leaf texts joined by a space: how a reader hears a row of cells.
const spaced = (n) => { if (!n) return ''; const out = []; (function walk(x) { if (x.nodeType === 3) { if (x.data.trim()) out.push(x.data.trim()); return; } x.childNodes.forEach(walk); })(n); return fold(out.join(' ')); };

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
        set(v) { desc.set.call(this, v); const fw = this.contentWindow; if (fw) { memStorage(fw); fw.focus = () => {}; } },
      });
    },
  });
}
const key = (el, k, o = {}) => el.dispatchEvent(new el.ownerDocument.defaultView.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, o)));

// ══════════════════════════════════════════════════════════════════════════
console.log('— SystemSection.health (pure)');
let dom = await load('?fixture=system#/system/health');
let w = dom.window, d = w.document;
await until(() => w.SystemSection);
const SS = w.SystemSection;
const H0 = { chain: { live_head: 2591340, lag: 0, stalled: false }, verify: { source: 'guild' }, guild_api_requests: { this_minute: 4 },
  grass: { connected: true, last_msg_age_s: 3 }, signing_bridge: { down: false, silent_ms: 1000, ever_responded: true }, agent: { last_call_ms: null } };
let m = SS.health({ health: H0, tx: { queue: { action_queue: [{}, {}] } }, now: Date.now() });
check('a healthy part has no state word', m.degraded === 0 && m.cards[0].rows.every((r) => !r.degraded));
check('the hint counts parts OK', m.ok === m.of && m.of === 7, m.ok + ' of ' + m.of);
check('Relay 1 is the node: blocks behind', m.cards[0].rows[1].part === 'Relay 1' && m.cards[0].rows[1].detail[0] === '0 blocks behind');
check('Relay 2 is the guild server', m.cards[0].rows[2].part === 'Relay 2' && /reads this minute/.test(m.cards[0].rows[2].detail[0]));
check('signer link OK', m.signer_ok === true);
check('the Agent row says no call yet', m.cards[2].rows.some((r) => r.part === 'Agent' && r.detail[0] === 'no call yet'));
m = SS.health({ health: Object.assign({}, H0, { chain: { live_head: 1, lag: 40, stalled: true }, signing_bridge: { down: true, silent_ms: 95000 }, grass: { connected: false } }), now: Date.now() });
check('a stalled relay, a silent link and a silent feed are degraded', m.degraded === 3, m.degraded);
check('the signer link hint turns', m.signer_ok === false);
check('Traffic is never drawn (the app counts no bytes per day)', !m.cards.some((c) => c.rows.some((r) => r.part === 'Traffic')));
check('no retired infra word in a part (GRASS, node, bridge, Live)', !m.cards.some((c) => c.rows.some((r) => /GRASS|\bnode\b|bridge|\bLive\b|reactor/i.test(r.part + ' ' + r.detail.join(' ')))));

// ══════════════════════════════════════════════════════════════════════════
console.log('— System / Health (B14:4)');
const host = () => d.getElementById('cmd-native-system');
await until(() => host() && host().querySelector('.grid3 [data-part="relay2"]'));
let h = host();
check('the section draws natively', !!h && h.getAttribute('data-tab') === 'health');
check('H1 System', words(h.querySelector('h1')) === 'System');
check('the pill counts the degraded parts', words(h.querySelector('.rowx .pill.warn')) === '1 degraded', words(h.querySelector('.rowx .pill.warn')));
check('the hint reads `N of M OK · signer link OK`', /^\d+ of \d+ OK · signer link OK$/.test(words(h.querySelector('.rowx .hint'))), words(h.querySelector('.rowx .hint')));
const cards = [...h.querySelectorAll('.grid3 > section.pnl')].map((c) => words(c.querySelector('h2')));
check('three cards then Damage control', JSON.stringify(cards) === JSON.stringify(['Clock and relays', 'Writes and work', 'Uplink', 'Damage control']), JSON.stringify(cards));
const r2 = h.querySelector('[data-part="relay2"]');
check('Relay 2 skipped, amber, its pill Degraded', r2.classList.contains('warn') && words(r2.querySelector('.pill')) === 'Degraded' && /skipped/.test(words(r2)), words(r2));
check('a sick row speaks its state', /^Relay 2, degraded, /.test(r2.getAttribute('aria-label')), r2.getAttribute('aria-label'));
check('a healthy row has a blank state cell', [...h.querySelectorAll('.grid3 [data-part]')].filter((r) => !r.classList.contains('warn')).every((r) => !r.querySelector('.pill')));
check('Clock: block and time', /^Clock block 2,591,340 07:13/.test(spaced(h.querySelector('[data-part="clock"]'))), spaced(h.querySelector('[data-part="clock"]')));
check('Sensor feed: last frame 3 s ago', words(h.querySelector('[data-part="sensor"] .s2')) === 'last frame 3 s ago');
check('Signer: 3 queued', words(h.querySelector('[data-part="signer"] .s2')) === '3 queued');
check('Signer link: answered 1 s ago', words(h.querySelector('[data-part="link"] .s2')) === 'answered 1 s ago');
check('Hashing: 12.4 MH/s', /^12\.4 MH\/s/.test(words(h.querySelector('[data-part="hashing"] .s2'))));
check('Comms: connected as Vesk', words(h.querySelector('[data-part="comms"] .s2')) === 'connected as Vesk');
check('Agent: last call 07:13', words(h.querySelector('[data-part="agent"] .s2')) === 'last call 07:13');
check('Command build: current', words(h.querySelector('[data-part="build"] .s2')) === 'current');
check('Uplink has no Traffic row', !h.querySelector('[data-part="traffic"]'));
const dc = h.querySelector('[data-card="damage"]');
check('Damage control is its Order\'s log (3 lines)', dc && dc.querySelectorAll('.fl').length === 3, dc && dc.querySelectorAll('.fl').length);
check('Damage control names the relay it moved', /relay 2 stalled · reads moved to relay 1/.test(words(dc)));
check('the Damage control title opens the Order', !!dc.querySelector('h2 a.ref'));
check('no door into a log (no `Logs ›`)', !/Logs ›|Copy diagnostics|Diagnostics/.test(words(h)));

// Copy systems log, under ⋯
const more = h.querySelector('.rowx .door.more');
check('⋯ is named', more.getAttribute('aria-label') === 'System, more');
more.click();
await tick();
const item = [...h.querySelectorAll('[role="menuitem"]')].find((b) => words(b) === 'Copy systems log');
check('⋯ holds Copy systems log', !!item);
item.click();
await until(() => w.__HARNESS_SYSTEM__.exports === 1 && h.querySelector('.sys-res [role="status"]'));
check('Copy systems log exports the bundle once', w.__HARNESS_SYSTEM__.exports === 1);
check('its result line', /Copied systems log · 23\.4 MB/.test(words(host().querySelector('.sys-res'))), words(host().querySelector('.sys-res')));

// ══════════════════════════════════════════════════════════════════════════
console.log('— System tabs');
const tabs = [...d.querySelectorAll('#cmd-tabs [role="tab"]')].map((b) => words(b));
check('System\'s tabs', JSON.stringify(tabs) === JSON.stringify(['Health', 'Notifications', 'Settings', 'Prices', 'Engine', 'Access', 'Doctrine', 'Systems log', 'Telemetry']), JSON.stringify(tabs));
w.location.hash = '#/system/log';
await until(() => host() && host().getAttribute('data-tab') === 'log' && host().querySelector('.fl'));
check('Systems log: the lines and Copy systems log', host().querySelectorAll('.fl').length === 3 && !!host().querySelector('[data-sys="copy-log"]'));
w.location.hash = '#/system/engine';
await until(() => d.getElementById('cmd-deck') && !d.getElementById('cmd-deck').classList.contains('hidden'));
check('Engine stays its Terminal deck', !!d.getElementById('cmd-deck') && host().classList.contains('hidden'));

// Settings / Input
w.location.hash = '#/system/settings';
await until(() => host() && host().querySelector('[data-hold-mode]') && !host().classList.contains('hidden'));
const modes = [...host().querySelectorAll('[data-hold-mode]')];
check('Input: Press-and-hold acts, two choices', modes.map(words).join(' | ') === 'Press and hold 1 s | Press, then confirm');
check('default is Press and hold 1 s', modes[0].getAttribute('aria-checked') === 'true');
modes[1].click();
await tick();
check('choosing Press, then confirm is kept', w.localStorage.getItem('structs.input.hold') === 'confirm');
check('Ticket.inputMode follows it', w.Ticket.inputMode() === 'confirm');
check('the result says what changed, with Undo', /Press-and-hold acts · Press, then confirm/.test(words(host().querySelector('.sys-res'))) && !!host().querySelector('.sys-res [data-inverse="undo"]'));
// A ▲ act under confirm: first press arms, second press runs.
let ran = 0;
const b = d.createElement('button');
d.body.appendChild(b);
w.Ticket.hold(b, () => { ran++; });
b.click();
check('first press arms (`· confirm`)', ran === 0 && /· confirm/.test(words(b)));
b.click();
check('second press runs the act once', ran === 1 && !/· confirm/.test(words(b)));
host().querySelector('.sys-res [data-inverse="undo"]').click();
await tick();
check('Undo returns to Press and hold 1 s', w.localStorage.getItem('structs.input.hold') == null && w.Ticket.inputMode() === 'hold');

// Prices
w.location.hash = '#/system/prices';
await until(() => host() && host().querySelector('[data-item="struct:3"]') && !host().classList.contains('hidden'));
const pr = (it) => host().querySelector('[data-item="' + it + '"]');
check('Prices · 4', words(host().querySelector('h2')) === 'Prices · 4');
check('ore costs 1 α from the chain', /^Ore 1 α chain · one refine/.test(spaced(pr('ore'))), spaced(pr('ore')));
check('an unpriced hull names its gap, no number', !/\d+ α/.test(words(pr('struct:1'))) && /no chain price/.test(words(pr('struct:1'))));
check('charge is not settable', !pr('charge').querySelector('input'));
const inp = pr('struct:3').querySelector('input');
inp.value = '350';
pr('struct:3').querySelector('button').click();
await until(() => w.__HARNESS_SYSTEM__.prices.length === 1 && /Starfighter priced 350 α/.test(words(host().querySelector('.sys-res'))));
check('Set signs nothing: mcp_board_prices_set {item, alpha}', JSON.stringify(w.__HARNESS_SYSTEM__.prices[0]) === JSON.stringify({ item: 'struct:3', alpha: 350 }));
check('the row reads the new price', /350 α set by YOU/.test(spaced(pr('struct:3'))), spaced(pr('struct:3')));
host().querySelector('.sys-res [data-inverse="undo"]').click();
await until(() => w.__HARNESS_SYSTEM__.prices.length === 2);
check('Undo restores 300 α', w.__HARNESS_SYSTEM__.prices[1].alpha === 300);

// ══════════════════════════════════════════════════════════════════════════
console.log('— Ledger / Signing (B14:2)');
w.location.hash = '#/ledger/signing';
const lh = () => d.getElementById('cmd-native-ledger');
await until(() => lh() && lh().getAttribute('data-tab') === 'signing' && lh().querySelector('[data-card="results"] .fl'));
const q = lh().querySelector('[data-card="queue"]');
check('Queue · 3', words(q.querySelector('h2')) === 'Queue · 3');
const heads = [...q.querySelectorAll('thead th')].map(words);
check('Queue columns', heads.slice(0, 5).join('|') === '#|Plan|Actor|Signs as|State', heads.join('|'));
const qr = [...q.querySelectorAll('tbody tr')];
check('the in-flight row signs, with no controls', /signing/.test(words(qr[0])) && !qr[0].querySelector('button'));
check('actors are their Orders', words(qr[0].children[2]) === 'ORDER Harvest' && words(qr[2].children[2]) === 'ORDER Build');
check('Signs as names the player with the id', words(qr[0].children[3]) === 'Brask-14 · 1-4127', words(qr[0].children[3]));
check('a retried row says so', /queued · retry 1/.test(words(qr[2])));
check('reorder buttons are named', !!q.querySelector('[aria-label="Move Sweep 30 α from Oriel-88 down"]'));
check('no stop control in the section (no Pause signer)', !/Pause signer|Hold/.test(words(lh())));
q.querySelector('[aria-label="Move Extractor on Tamsin-30 up"]').click();
await until(() => w.__HARNESS_SYSTEM__.mutates.length === 1);
check('↑ is mcp_tx_mutate move_up', JSON.stringify(w.__HARNESS_SYSTEM__.mutates[0]) === JSON.stringify({ op: 'move_up', id: 'tx-3' }));
await until(() => /Extractor/.test(words(lh().querySelectorAll('[data-card="queue"] tbody tr')[1])));
check('the next read shows the new order', /Extractor/.test(words(lh().querySelectorAll('[data-card="queue"] tbody tr')[1])));

const res = lh().querySelector('[data-card="results"]');
check('Results · signed with its window', /^Results · signed 06:13–07:13/.test(spaced(res.querySelector('.pnl-h'))), spaced(res.querySelector('.pnl-h')));
check('Last hour ▾', /Last hour ▾/.test(words(res.querySelector('.pick'))));
const by = [...res.querySelectorAll('[role="radiogroup"] [role="radio"]')].map(words);
check('By counts signed acts only: All 169 · You 3 · Order 166', by.join(' · ') === 'All 169 · You 3 · Order 166', by.join(' · '));
check('a refusal and the agent\'s local acts are not results', !/not sent|set Patrol budget/.test(words(res)));
check('Order splits into its Orders', [...res.querySelectorAll('[data-pick]')].map(words).join(' · ') === 'Harvest 120 · Build 37 · Cluster work 7 · Patrol 2');
check('five lines, the newest selected', res.querySelectorAll('.fl').length === 5 && res.querySelector('.fl').classList.contains('sel') && /sent 40 α to Orrin/.test(words(res.querySelector('.fl'))));
check('164 more ›', words(res.querySelector('[data-more]')) === '164 more ›', words(res.querySelector('[data-more]')));
const you = res.querySelector('[data-by="YOU"]');
key(res.querySelector('[data-by="ALL"]'), 'ArrowRight');
await tick();
check('← → moves By; it is remembered', w.localStorage.getItem('structs.ledger.by') === 'YOU' && lh().querySelectorAll('[data-card="results"] .fl').length === 3);
lh().querySelector('[data-by="ALL"]').click();
await tick();
lh().querySelector('[data-pick="Build"]').click();
await tick();
check('an Order toggle filters to that Order', lh().querySelector('[data-by="ORDER"]').getAttribute('aria-checked') === 'true' && /Build/.test(words(lh().querySelector('[data-card="results"] .fl'))));
w.location.hash = '#/ledger/balances';
await until(() => lh().classList.contains('hidden'));
check('Balances stays its deck', lh().classList.contains('hidden'));
w.close();

// ══════════════════════════════════════════════════════════════════════════
console.log('— escaping');
dom = await load('?fixture=system&hostile=1#/system/health');
w = dom.window; d = w.document;
await until(() => d.getElementById('cmd-native-system') && d.getElementById('cmd-native-system').querySelector('[data-part="relay2"]'));
w.location.hash = '#/system/prices';
await until(() => d.getElementById('cmd-native-system').querySelector('[data-item="struct:3"]'));
w.location.hash = '#/ledger/signing';
await until(() => d.getElementById('cmd-native-ledger') && d.getElementById('cmd-native-ledger').querySelector('[data-card="queue"] tbody tr'));
await tick(100);
check('no markup from the app ran', !w.__PWN__);
check('a hostile plan is text', /<b onclick/.test(words(d.getElementById('cmd-native-ledger').querySelector('[data-card="queue"]'))));
w.close();

// ══════════════════════════════════════════════════════════════════════════
console.log('— lint');
for (const f of ['system.js', 'ledger.js']) {
  const src = readFileSync(resolve(repo, 'frontend', f), 'utf8');
  check(f + ': no innerHTML / insertAdjacentHTML', !/innerHTML|insertAdjacentHTML/.test(src));
  check(f + ': no var() fallback', !/var\(--[a-z0-9-]+\s*,/.test(src));
  check(f + ': no xs icon', !/icon-xs|sui-icon-xs/.test(src));
}

console.log(failures ? `\n${failures} FAILED` : '\nall ok');
process.exit(failures ? 1 : 0);
