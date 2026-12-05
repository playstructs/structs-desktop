// The appliance template (frontend/appliance.js; DESIGN §6, §5d Appliance,
// §5c Keys; boards B8:1, B9, B10:1; K0 part 8). One template for Power,
// Replicate and Cluster: H1 · big · one meter · Limit only while it binds ·
// result slot · plan slot + ▾ + ⋯ · AUTO + knobs · rows · last 3 lines · doors.
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/appliance.test.mjs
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
const words = (n) => String((n && n.textContent) || '').replace(/[\s ]+/g, ' ').trim();
const errors = [];
const dom = await JSDOM.fromFile(harness, {
  url: pathToFileURL(harness).href + '?fixture=power#/sitrep', runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
  beforeParse(w) { w.focus = () => {}; w.addEventListener('error', (e) => errors.push(String(e.message))); },
});
const w = dom.window, d = w.document;
await until(() => w.Appliance && w.Command, 20000);
const keyOn = (el, k, o = {}) => el.dispatchEvent(new w.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, o)));
const calls = (cmd) => w.__HARNESS_CALLS__.filter((c) => c.cmd === cmd);

const A = w.Appliance;
check('the API: draw · register · kinds · page · open · needsWords · menu · parts', ['draw', 'register', 'page', 'open', 'needsWords', 'menu', 'parts'].every((k) => typeof A[k] === 'function') && typeof A.kinds === 'object');
check('power.js and replicate.js register their appliances', !!A.kinds.power && !!A.kinds.replicate && A.kinds.power.title === 'Power' && A.kinds.replicate.title === 'Replicate');

const pressed = [];
const host = d.body.appendChild(d.createElement('div'));
host.className = 's';
const HOSTILE = '<img src=x onerror="window.__PWN__=1">Kes';
function spec(over) {
  return Object.assign({
    title: 'Gauge', key: 'gauge',
    big: { value: '412', hint: ['of 500 ceiling'], warn: true },
    meter: { left: [['room 0'], ['41 waiting']], fill: 0, tick: 1, warn: true, zero: true, name: 'Room 0, 41 births waiting' },
    chips: [{ parts: [{ val: '1.5', unit: 'kW' }, ' free'], warn: true }],
    limit: { what: 'power', where: { label: 'North Ring', kind: 'substation', id: '4-7' }, state: ['share ', { val: '1.5 of 1.8', unit: 'kW' }], says: 'Limited by power: North Ring, share 1.5 of 1.8 kilowatts' },
    plan: { parts: [['Feed North Ring ', { val: '+90.6', unit: 'kW' }], [{ val: '8', unit: 'kW' }, ' Dockside']], key: 'cmd-enter', press: (how) => pressed.push('plan:' + how) },
    alts: [{ parts: ['Replicate +1 · Night Raider'], press: () => pressed.push('alt1') }, { parts: ['Choose behaviour'], opens: true, press: () => pressed.push('alt2') }],
    more: [{ parts: ['Hold Gauge'], press: () => pressed.push('hold') }, { sep: true }, { parts: ['Defuse'], dz: true, press: () => pressed.push('dz') }],
    auto: { id: 'replicate', name: 'Replicate', on: true, sub: ['Auto', 'blocked by power', 'set by YOU'], toggle: (on) => pressed.push('auto:' + on),
      knobs: [{ kind: 'stepper', key: 'ceiling', label: 'Ceiling', value: [{ val: '500' }], down: { name: 'Ceiling down', describe: 'Ceiling 500 → 490', press: () => pressed.push('down') }, up: { name: 'Ceiling up', press: () => pressed.push('up') } },
        { kind: 'pick', parts: ['Cap 17%'], name: 'Cluster work cap, 17%', press: () => pressed.push('pick') }] },
    sections: [{ key: 'rows', label: 'Sources', render: (box) => { const r = box.appendChild(d.createElement('div')); r.className = 'row'; r.setAttribute('role', 'listitem'); r.textContent = HOSTILE; } }],
    lines: [1, 2, 3, 4].map((i) => ({ id: 'l' + i, t_ms: Date.now() - i * 60e3, actor: 'ORDER', order: 'Replicate', words: '· line ' + i + ' ' + HOSTILE })),
    doors: { command: () => pressed.push('command'), needs: 4, needsPress: () => pressed.push('needs') },
    says: 'Gauge. 412 replicants.',
  }, over || {});
}
const h = A.draw(host, spec());
const r = h.root;
const q = (s) => r.querySelector(s);
check('draw → handle {root, slot, ticketHost, update, focusTitle, spec}', h.root && h.slot && h.ticketHost && typeof h.update === 'function' && typeof h.focusTitle === 'function' && h.spec.title === 'Gauge');
check('the H1 is the title, focusable (tabindex −1)', words(q('h1')) === 'Gauge' && q('h1').getAttribute('tabindex') === '-1');
h.focusTitle();
check('focusTitle() focuses the H1', d.activeElement === q('h1'));
check('big number with its hint, in its chip\'s state colour', words(q('[data-apl-big]')) === '412 of 500 ceiling' && !!q('[data-apl-big] .big.warn'));
check('ONE meter (the binding quantity); a .segs label; .meter.zero at room 0; the bar is role=img with its name',
  r.querySelectorAll('[data-apl-meter]').length === 1 && q('[data-apl-meter]').classList.contains('zero') && [...q('[data-apl-meter] .segs').children].map(words).join(' · ') === 'room 0 · 41 waiting'
    && q('[data-apl-meter] .bar').getAttribute('role') === 'img' && q('[data-apl-meter] .bar').getAttribute('aria-label') === 'Room 0, 41 births waiting');
check('the chip carries its value and unit (units never uppercase: .cur)', words(q('.apl-top .pill.warn')) === '1.5 kW free' && !!q('.apl-top .pill .val .cur'));
const lim = q('[data-limit]');
check('`Limit · power · North Ring · share 1.5 of 1.8 kW`, North Ring a Dossier ref; Says as a state; the meter\'s description',
  words(lim.querySelector('[data-limit-words]')) === 'Limit · power · North Ring · share 1.5 of 1.8 kW' && lim.querySelector('a.ref') && words(lim.querySelector('[data-says]')) === 'Limited by power: North Ring, share 1.5 of 1.8 kilowatts'
    && lim.querySelector('[data-limit-words]').getAttribute('aria-hidden') === 'true' && q('[data-apl-meter]').getAttribute('aria-describedby') === lim.id);
const plan = q('[data-apl="plan"]');
check('the plan slot: filled (.btn.pri.lg.wrap), phrases in one .segs, keycaps Cmd Enter (r24 K3: words), named by its phrases',
  plan.classList.contains('pri') && plan.classList.contains('lg') && plan.classList.contains('wrap') && plan.querySelectorAll('.segs > .pl').length === 2 && words(plan.querySelector('.v-keys')) === 'Cmd Enter'
    && plan.getAttribute('aria-label') === 'Feed North Ring +90.6 kW, 8 kW Dockside' && plan.querySelector('.segs > .pl:last-child .kbd'));
keyOn(plan, 'Enter');
keyOn(plan, 'Enter', { metaKey: true });
plan.click();
check('key policy: a ⌘↵ plan ignores Enter; ⌘↵ and a click press it', pressed.join(',') === 'plan:cmd-enter,plan:click', pressed.join(','));
pressed.length = 0;
const alts = q('[data-apl="alts"]'), more = q('[data-apl="more"]');
check('▾ and ⋯ are menu buttons named `‹title›, alternatives` / `‹title›, more`',
  alts.getAttribute('aria-haspopup') === 'menu' && alts.getAttribute('aria-label') === 'Gauge, alternatives' && more.getAttribute('aria-label') === 'Gauge, more' && alts.getAttribute('aria-expanded') === 'false');
alts.click();
let m = q('.menu[role="menu"]');
check('▾ opens a role=menu of menuitems (a choice left ends ▸); focus on the first', m && [...m.querySelectorAll('[role="menuitem"]')].map(words).join(' | ') === 'Replicate +1 · Night Raider | Choose behaviour ▸' && d.activeElement === m.querySelector('[role="menuitem"]') && alts.getAttribute('aria-expanded') === 'true');
keyOn(m.querySelector('[role="menuitem"]'), 'End');
check('End / Home move within the menu', d.activeElement === m.querySelectorAll('[role="menuitem"]')[1]);
d.activeElement.click();
check('a menu item acts and the menu closes', pressed[0] === 'alt2' && !q('.menu'));
more.click();
m = q('.menu[role="menu"]');
check('⋯ holds the rest; ▲ last, under a rule, press and hold', m && m.querySelector('[role="separator"]') && m.querySelector('button.dz') && words(m.querySelector('button.dz')).indexOf('Defuse') === 0 && !!m.querySelector('button.dz .sr[data-hold]'));
keyOn(m.querySelector('[role="menuitem"]'), 'Escape');
check('Esc in a menu closes it back to its button (and does not close the window)', !q('.menu') && d.activeElement === more && !A.escaped);
const sw = q('[data-apl="auto"]');
check('AUTO: a role=switch named by its Order, described by its state words', sw.getAttribute('role') === 'switch' && sw.getAttribute('aria-label') === 'Replicate' && sw.getAttribute('aria-checked') === 'true'
  && [...d.getElementById(sw.getAttribute('aria-describedby')).children].map(words).join(' · ') === 'Auto · blocked by power · set by YOU');
keyOn(sw, ' ');
check('Space flips the switch through its Order', pressed.indexOf('auto:false') >= 0);
const stp = q('.inp.stp[data-knob="ceiling"]');
const dn = stp.querySelector('[aria-label="Ceiling down"]');
check('a stepper knob: − + line buttons, each described by its preview (aria-describedby)', dn && words(d.getElementById(dn.getAttribute('aria-describedby'))) === 'Ceiling 500 → 490' && !!stp.querySelector('[aria-label="Ceiling up"]'));
keyOn(stp, 'ArrowUp', { altKey: true });
keyOn(stp, 'ArrowDown', { altKey: true });
check('⌥↑ / ⌥↓ on the stepper', pressed.slice(-2).join(',') === 'up,down', pressed.join(','));
const pick = q('.apl-auto button.pick');
check('a picker knob is button.pick ending ▾ (its menu its own)', pick && words(pick) === 'Cap 17% ▾' && pick.getAttribute('aria-label') === 'Cluster work cap, 17%');
check('rows sit in a list named by their section', q('[data-apl-sec="rows"]').getAttribute('role') === 'list' && q('[data-apl-sec="rows"]').getAttribute('aria-label') === 'Sources');
const log = q('.feed[role="log"]');
check('the last 3 lines only, in a log named `‹title› log`', log && log.getAttribute('aria-label') === 'Gauge log' && log.querySelectorAll('.fl').length === 3);
check('doors: `Open in Command ›` and `4 need you ›`', words(q('[data-apl="door-command"]')) === 'Open in Command ›' && words(q('[data-apl="door-needs"]')) === '4 need you ›');
check('needsWords: `1 needs you ›` singular, else `N need you ›`', A.needsWords(1) === '1 needs you ›' && A.needsWords(4) === '4 need you ›');
check('escaping: a player-supplied name in rows and lines is text, never markup', !w.__PWN__ && !r.querySelector('img') && words(q('[data-apl-sec="rows"]')).indexOf('<img src=x') === 0 && words(log).indexOf('<img src=x') > 0);
check('the root carries its open announcement', r.getAttribute('aria-description') === 'Gauge. 412 replicants.');

// The plan slot's other forms (§6): the Order's state, a plain first alternative.
const line = h.slot.appendChild(d.createElement('p'));
line.className = 'res'; line.textContent = '✓ Fed North Ring'; line.tabIndex = -1; line.focus();
h.update(spec({ limit: null, meter: { left: [['room 41'], ['41 waiting'], ['5 a round']], fill: 1, tick: 1 }, big: { value: '412', hint: ['of 500 ceiling'] },
  plan: { state: ['Auto · running · 41 births waiting · next Night Raider'] } }));
check('no Limit line once nothing binds; the meter loses .zero', !q('[data-limit]') && !q('[data-apl-meter]').classList.contains('zero') && !q('[data-apl-meter]').getAttribute('aria-describedby'));
check('while its AUTO Order does the act, the slot prints that state with no button', words(q('[data-apl="state"]')) === 'Auto · running · 41 births waiting · next Night Raider' && !q('[data-apl="plan"]') && !!q('[data-apl="alts"]'));
check('the result line survives a redraw (it lives until the next act) and keeps focus', h.slot.contains(line) && line.isConnected && d.activeElement === line);
pressed.length = 0;
h.update(spec({ plan: { parts: ['Sell power'], key: 'open', plain: true, press: (how) => pressed.push('open:' + how) } }));
const p2 = q('[data-apl="plan"]');
check('a plain first alternative ends ▸, no fill, no keycap', !p2.classList.contains('pri') && words(p2) === 'Sell power ▸' && !p2.querySelector('.kbd') && p2.getAttribute('data-key') === 'open');
keyOn(p2, 'Enter');
check('Enter on a ▸ plan opens its Ticket', pressed[0] === 'open:enter');
h.update(spec({ plan: { parts: ['Raid 2-8812'], key: 'enter', plain: true, press: (how) => pressed.push('plain:' + how) } }));
keyOn(q('[data-apl="plan"]'), 'Enter');
check('a plain plan (no ▸) is no Enter target', pressed.indexOf('plain:enter') < 0 && q('[data-apl="plan"]').getAttribute('data-key') === 'none');
// A Ticket in place hides the body; its absence shows it again.
h.ticketHost.appendChild(d.createElement('section'));
h.update(spec());
check('an open Ticket in place covers the plan slot and the rows', q('.apl-body').classList.contains('hidden'));
h.ticketHost.textContent = '';
h.update(spec());
check('…and the body comes back once it closes', !q('.apl-body').classList.contains('hidden'));
// Esc returns to the game.
keyOn(r, 'Escape');
check('Esc on the appliance returns to the game (closes its window)', A.escaped === 1, String(A.escaped));
let esc = 0;
h.update(spec({ onEscape: () => { esc++; } }));
keyOn(r, 'Escape');
check('…or runs the spec\'s onEscape', esc === 1);

// Appliance.open: the appliance window, else the card window it stood in for.
await A.open('power');
check('Appliance.open asks mcp_appliance_window first, then falls back to the legacy card (energy)',
  calls('mcp_appliance_window').length === 1 && calls('mcp_appliance_window')[0].args.kind === 'power' && calls('open_terminal_card_new').some((c) => c.args.kind === 'energy'));
await A.open('replicate');
check('…replicate → replication', calls('open_terminal_card_new').some((c) => c.args.kind === 'replication'));

// ── Follow-ups: limit.plain · a ▲ item that only opens · Ticket.chain dz · plan parts are copied ──
console.log('— follow-ups');
const h2 = A.draw(d.body.appendChild(d.createElement('div')), { title: 'Cluster', key: 'cluster',
  limit: { what: 'stance', where: { label: 'Orbital Hydro' }, state: ['me'], says: 'Limited by stance: Orbital Hydro, me', plain: true },
  more: [{ sep: true }, { parts: ['Switch to me'], dz: true, opens: true, press: () => pressed.push('opens') }] });
check('limit.plain draws the Limit line plain (not amber)', !!h2.root.querySelector('[data-limit]') && !h2.root.querySelector('[data-limit]').classList.contains('warn'));
h2.root.querySelector('[data-apl="more"]').click();
const opensItem = await until(() => d.querySelector('.apl-menu button.dz'));
check('a ▲ item that only opens a Ticket carries no hold of its own', !!opensItem && !opensItem.querySelector('.sr[data-hold]'));
opensItem.click();
check('…and opens on a plain click', pressed.includes('opens'));
const T = w.Ticket;
const keep = d.body.appendChild(d.createElement('p'));
const idNode = keep.appendChild(d.createElement('span'));
idNode.className = 'id';
idNode.textContent = '5-40213';
const tkHost = d.body.appendChild(d.createElement('div'));
let held = 0;
const t = await T.chain(tkHost, { act: 'switch_to_me', key: 'open', dz: true, title: 'Switch to me',
  preview: () => Promise.resolve({ effect: [], signs: [], plan: [['Switch to me'], ['from ', idNode]] }),
  args: () => ({}), result: () => ({ words: ['done'] }) });
t.press = () => { held++; return Promise.resolve(null); };
const dzPlan = tkHost.querySelector('[data-plan="switch_to_me"]');
check('Ticket.chain spec.dz: the plan is .btn.dz, no keycap, keyed hold', !!dzPlan && dzPlan.classList.contains('dz') && !dzPlan.classList.contains('pri') && !dzPlan.querySelector('.kbd') && dzPlan.getAttribute('data-key') === 'hold');
check('a multi-phrase plan copies the caller\'s node: it stays where it was, and the plan holds its copy', idNode.parentNode === keep && dzPlan.querySelectorAll('.pl .id').length === 1
  && dzPlan.getAttribute('aria-label') === 'Switch to me, from 5-40213', dzPlan.getAttribute('aria-label'));
dzPlan.click();
await tick(50);
check('…a click alone does not press a ▲ plan', held === 0);
t.close();

check('no page errors', errors.length === 0, errors.join(' | '));

console.log(failures ? failures + ' failing check(s)' : 'all checks passed');
process.exit(failures ? 1 : 0);
