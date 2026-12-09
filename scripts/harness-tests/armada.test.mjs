// The Armada (DESIGN §5b Group, §8c Behaviours + Armada structs; board B4 frames
// 1–5h, 5a, 5g): the dense replicant grid and its keys, ⌘1–⌘9 groups saved and
// restored per account, the Set behaviour Ticket (Ticket.local) with its Effect
// from mcp_behaviour_preview and a plain plan while Net falls, the armada-wide
// struct table (HP share sort, Filter over ids, paging, the muted Id column, no
// ordinals), and Guard / Deactivate from a struct row through the Ticket.
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/armada.test.mjs
//
// The world is `?fixture=armada` (scripts/make_harness.sh): Vesk 1-195 and 412
// replicants (Productive 236 · Raider 142 · Decoy 34), ⌘1 Raiders · ⌘2 Miners ·
// ⌘3 Decoys seeded into the browser (`&groups=0`: none), 1,248 structs.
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
const tick = (ms) => new Promise((r) => setTimeout(r, ms));
const fold = (s) => String(s || '').replace(/[\s ]+/g, ' ').trim();
const NB = ' ';
// A result line's words, its ✓ (aria-hidden) left out.
const said = (line) => fold(line && line.querySelector('[role="status"]').textContent).replace(/^✓\s*/, '');

function memStorage(w, seed) {
  const mem = new Map(Object.entries(seed || {}));
  Object.defineProperty(w, 'localStorage', { configurable: true, value: {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); },
    removeItem: (k) => { mem.delete(k); }, clear: () => mem.clear(), _mem: mem,
  } });
}
function load(query, seed) {
  return JSDOM.fromFile(harness, {
    url: pathToFileURL(harness).href + query, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) { memStorage(w, seed); w.focus = () => {}; },
  });
}
const calls = (w, cmd) => (w.__HARNESS_CALLS__ || []).filter((c) => c.cmd === cmd);
function key(w, target, k, init = {}) {
  const e = new w.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, init));
  target.dispatchEvent(e);
  return e;
}

// ══════════════════════════════════════════════════════════════════════════
console.log('— Replicants: the grid (B4:1)');
// r24 Phase 7: the Armada is Military › Force's (the old rail is gone); an
// `#/armada/‹view›` route opens Force on that view.
const armHost = (doc) => { const h = doc.querySelector('#cmd-native-war .mil-armada'); return h && h.querySelector('table[role="grid"] tbody tr') ? h : null; };
const dom = await load('?fixture=armada#/armada/replicants');
const w = dom.window, d = w.document;
const host = await until(() => armHost(d), 20000);
check('Military › Force draws the Armada (armada.js): no deck frame', !!host && !host.classList.contains('hidden') && !d.getElementById('cmd-deck') && /#\/war\/force$/.test(w.location.hash), w.location.hash);
const H = w.__HARNESS_ARMADA__, A = w.Armada;
const tabs = () => [...d.querySelectorAll('.mil-views [role="radio"]')].map((t) => t.textContent + ':' + t.getAttribute('aria-checked')).join(',');
check('Force views Hangar · Replicants · Behaviours · Structs · Groups, Replicants on', tabs() === 'Hangar:false,Replicants:true,Behaviours:false,Structs:false,Groups:false', tabs());
const grid = () => host.querySelector('table[role="grid"][aria-label="Replicants"]');
check('a grid "Replicants", 413 rows by aria-rowcount (412 + the header), multiselectable', grid() && grid().getAttribute('aria-rowcount') === '413' && grid().getAttribute('aria-multiselectable') === 'true');
check('…its own .tbl.dense.fit', grid().classList.contains('tbl') && grid().classList.contains('dense') && grid().classList.contains('fit'));
const heads = [...grid().querySelectorAll('thead th')];
check('headers ✓ (a .sr "Select") · Replicant · Behaviour · Power · Charge · Doing',
  heads.map((h) => h.textContent).join('|') === 'Select|Replicant|Behaviour|Power|Charge|Doing' && heads[0].querySelector('.sr') && heads[0].classList.contains('ckc'));
check('…header widths are B4:1\'s (32 · 168 · 140 · 88 · 100 · rest)',
  ['arm-w168', 'arm-w140', 'arm-w88', 'arm-w100'].every((c, i) => heads[i + 1].classList.contains(c)) && !heads[5].className);
const rows = () => [...grid().querySelectorAll('tbody tr')];
const names = () => rows().map((r) => r.querySelector('a.ref').firstChild.textContent.replace(/ · $/, '').replace(/ · $/, '').trim());
check('12 rows, B4:1\'s order', names().join(',') === 'Brask-14,Tollan-3,Oriel-88,Tamsin-30,Kade-17,Marek-9,Ivo-61,Quill-5,Sorrel-12,Dace-7,Pim-33,Wren-40', names().join(','));
const cells = (r) => [...r.children].map((c) => fold(c.textContent));
check('Brask-14: Productive · Power blank · 4 of 5 · Harvest · signing', cells(rows()[0]).slice(1).join('|') === 'Brask-14 · 1-4127|Productive||4 of 5|Harvest · signing', cells(rows()[0]).join('|'));
check('…its name a ref with the id in .id', rows()[0].querySelector('a.ref .id').textContent === '1-4127');
check('Charge is blank at 5 of 5; Power blank while online', rows().slice(1, 11).every((r) => !fold(r.children[3].textContent) && !fold(r.children[4].textContent)));
const wren = rows()[11];
check('Wren-40: an amber Offline pill on Power; Doing idle · North Ring dark', wren.querySelector('td:nth-child(4) .pill.warn').textContent === 'Offline' && fold(wren.children[5].textContent) === 'idle · North Ring dark');
check('Tamsin-30: Build · the failure amber (B4:1)', fold(rows()[3].children[5].textContent) === 'Build · Extractor not sent 07:12' && rows()[3].querySelector('td:last-child .warn').textContent === 'Extractor not sent 07:12');
const strip = () => host.querySelector('.arm-roster .strip');
check('footer `1–12 of 412` and `Idle 7` with its . keycap (aria-keyshortcuts ".")', fold(strip().querySelector('.arm-range').textContent) === '1–12 of 412'
  && fold(strip().querySelector('[data-act="idle"]').textContent) === 'Idle 7 .' && strip().querySelector('[data-act="idle"]').getAttribute('aria-keyshortcuts') === '.');
check('one tab stop: the selected row (Brask-14), aria-selected; checkboxes out of the tab order',
  rows().filter((r) => r.tabIndex === 0).length === 1 && rows()[0].tabIndex === 0 && rows()[0].getAttribute('aria-selected') === 'true'
  && rows().every((r) => r.querySelector('.ck').tabIndex === -1));
check('…each checkbox named "Select ‹name›", role checkbox, not checked', rows()[0].querySelector('.ck').getAttribute('aria-label') === 'Select Brask-14'
  && rows()[0].querySelector('.ck').getAttribute('role') === 'checkbox' && rows()[0].querySelector('.ck').getAttribute('aria-checked') === 'false');
check('row Says (B4:1 AX): "Brask-14, not checked, Productive, charge 4 of 5, Harvest, signing"',
  rows()[0].getAttribute('aria-label') === 'Brask-14, not checked, Productive, charge 4 of 5, Harvest, signing', rows()[0].getAttribute('aria-label'));
check('…aria-rowindex counts from the header', rows()[0].getAttribute('aria-rowindex') === '2' && rows()[11].getAttribute('aria-rowindex') === '13');
const groupBtns = () => [...host.querySelectorAll('.arm-groups > button[data-group]')];
// r24 K3: the group keycaps are words (`Cmd 1`), a chord of two caps.
check('group buttons Cmd 1 Raiders 142 · Cmd 2 Miners 236 · Cmd 3 Decoys 34, then + Group ›',
  groupBtns().map((b) => fold(b.textContent)).join(',') === 'Cmd 1Raiders 142,Cmd 2Miners 236,Cmd 3Decoys 34' || groupBtns().map((b) => fold(b.textContent)).join(',') === 'Cmd 1 Raiders 142,Cmd 2 Miners 236,Cmd 3 Decoys 34',
  groupBtns().map((b) => fold(b.textContent)).join(','));
check('…each its keycap first and aria-keyshortcuts Meta+n', groupBtns().every((b, i) => b.firstChild.classList.contains('v-keys') && fold(b.firstChild.textContent) === 'Cmd ' + (i + 1) && b.getAttribute('aria-keyshortcuts') === 'Meta+' + (i + 1))
  && fold(host.querySelector('[data-act="add-group"]').textContent) === '+ Group ›');
check('the filter row: View: All ▾ · Behaviour: Any ▾ · Filter 412', [...host.querySelectorAll('.arm-roster .rowx .pick')].map((p) => fold(p.textContent)).join(',') === 'View: All ▾,Behaviour: Any ▾'
  && host.querySelector('[data-filter="replicants"]').placeholder === 'Filter 412');
check('no behaviour chips, no Alpha column (Alpha lives in the Dossier)', !grid().querySelector('.chip') && !/Alpha/.test(grid().textContent));

console.log('— the grid\'s keys (B4:1 AX)');
rows()[0].focus();
key(w, rows()[0], 'ArrowDown');
check('↓ moves the selection and the tab stop to Tollan-3, focus follows', rows()[1].getAttribute('aria-selected') === 'true' && rows()[1].tabIndex === 0 && rows()[0].tabIndex === -1 && d.activeElement === rows()[1]);
key(w, d.activeElement, ' ');
check('Space checks the row\'s .ck; the selection bar says `1 selected`', rows()[1].querySelector('.ck').getAttribute('aria-checked') === 'true'
  && fold(host.querySelector('.arm-selbar .pill.fill-you').textContent) === '1 selected' && d.activeElement === rows()[1]);
key(w, d.activeElement, 'ArrowDown', { shiftKey: true });
key(w, d.activeElement, 'ArrowDown', { shiftKey: true });
check('⇧↓ ⇧↓ checks the range from the anchor: Tollan-3 · Oriel-88 · Tamsin-30', Object.keys(A.state.checked).sort().join(',') === '1-4219,1-4266,1-4390' && rows()[3].getAttribute('aria-selected') === 'true');
key(w, d.activeElement, 'End');
check('End → the last row (page 35, `409–412 of 412`, aria-rowindex 413)', fold(host.querySelector('.arm-range').textContent) === '409–412 of 412' && d.activeElement.getAttribute('aria-rowindex') === '413');
key(w, d.activeElement, 'Home');
check('Home → Brask-14 on page 1', fold(host.querySelector('.arm-range').textContent) === '1–12 of 412' && d.activeElement === rows()[0]);
key(w, d.activeElement, 'PageDown');
check('PageDown → `13–24 of 412`, focus on the page\'s row', fold(host.querySelector('.arm-range').textContent) === '13–24 of 412' && d.activeElement.getAttribute('aria-rowindex') === '14');
key(w, d.activeElement, 'PageUp');
check('PageUp → back', fold(host.querySelector('.arm-range').textContent) === '1–12 of 412' && d.activeElement === rows()[0]);
key(w, d.activeElement, 'Enter');
check('Enter opens the replicant\'s Dossier (Brask-14)', w.Command.dossier && w.Command.dossier.kind === 'replicant' && w.Command.dossier.id === '1-4127', JSON.stringify(w.Command.dossier));
rows()[0].focus();
key(w, d.activeElement, '.');
check('"." cycles to the next idle replicant (Tollan-3) and opens it with its blocker', A.state.sel === '1-4219' && w.Command.dossier.id === '1-4219' && d.activeElement === rows()[1]);
host.querySelector('[data-act="idle"]').click();
check('…Idle 7 does the same from the footer (Kade-17)', A.state.sel === '1-4281' && w.Command.dossier.id === '1-4281');
w.Command.closeDossier();
const before = A.state.checked;
key(w, rows()[0], 'a', { metaKey: true });
check('⌘A checks every row in view (412)', Object.keys(A.state.checked).length === 412 && fold(host.querySelector('.arm-selbar .pill').textContent) === '412 selected');
A.state.checked = {}; A.state.active = null;
const scopeInput = host.querySelector('[data-filter="replicants"]');
scopeInput.value = 'wren'; scopeInput.dispatchEvent(new w.Event('input', { bubbles: true })); await tick(120);
host.querySelector('[data-act="select-matching"]').click();
check('visible select-matching captures only current results', Object.keys(A.state.checked).length === 1 && A.state.checked['1-4302']);
const nextFilter = host.querySelector('[data-filter="replicants"]');
nextFilter.value = '1-4390'; nextFilter.dispatchEvent(new w.Event('input', { bubbles: true })); await tick(120);
check('selection survives filtering with an explicit outside-filter count', /1 matching · 1 selected · 1 selected outside/.test(host.querySelector('.arm-selection-summary').textContent));
host.querySelector('[data-act="clear-selection"]').click();
check('visible clear-selection removes hidden selections too', Object.keys(A.state.checked).length === 0);
A.state.filter = ''; await A.render(host, 'replicants');
host.querySelector('[data-page="next"]').click();
check('visible Next advances through the roster', /13–24 of 412/.test(host.querySelector('.arm-range').textContent));
host.querySelector('[data-page="previous"]').click();
A.state.checked = {}; A.state.active = null;
const filt = host.querySelector('[data-filter="replicants"]');
filt.value = 'wren'; filt.dispatchEvent(new w.Event('input', { bubbles: true }));
await tick(120);
check('Filter narrows by name: wren → Wren-40 alone', names().join(',') === 'Wren-40' && fold(host.querySelector('.arm-range').textContent) === '1–1 of 1');
filt.value = '1-4390'; filt.dispatchEvent(new w.Event('input', { bubbles: true }));
await tick(120);
check('…and by id: 1-4390 → Oriel-88', names().join(',') === 'Oriel-88');
filt.value = ''; filt.dispatchEvent(new w.Event('input', { bubbles: true }));
await tick(120);
const behPick = [...host.querySelectorAll('.arm-roster .pick')][1];
behPick.click();
const decoy = behPick.parentNode.querySelector('[role="menuitemradio"][data-value="bait"]');
check('Behaviour ▾ is a menu of menuitemradio with counts (Decoy 34)', behPick.getAttribute('aria-expanded') === 'true' && fold(decoy.textContent) === 'Decoy 34');
decoy.click();
check('…Decoy: 34 rows, `1–12 of 34`, the picker says it', fold(host.querySelector('.arm-range').textContent) === '1–12 of 34' && fold([...host.querySelectorAll('.arm-roster .pick')][1].textContent) === 'Behaviour: Decoy ▾');
[...host.querySelectorAll('.arm-roster .pick')][1].click();
host.querySelector('.arm-roster [role="menuitemradio"][data-value="any"]').click();

// ══════════════════════════════════════════════════════════════════════════
console.log('— ⌘1–⌘9 groups, saved per account');
rows()[0].focus();
key(w, d.activeElement, '1', { metaKey: true, code: 'Digit1' });
await tick(40);
const bar = () => { const b = host.querySelector('.arm-selbar'); return b ? [b.querySelector('.pill.fill-you'), b.querySelector('.v-keys'), b.querySelector('.v-keys') && b.querySelector('.v-keys').nextSibling].map((x) => fold(x && x.textContent)).join(' ') : ''; };
check('⌘1 recalls Raiders: 142 checked, the bar `142 selected Cmd 1 Raiders`', Object.keys(A.state.checked).length === 142 && bar() === '142 selected Cmd 1 Raiders', bar());
check('…the group button pressed, focus kept in the table', groupBtns()[0].getAttribute('aria-pressed') === 'true' && !!d.activeElement.closest('table[role="grid"]'));
await tick(40);
check('…announced politely: "142 selected, group Raiders"', fold(host.querySelector('.sr[role="status"]').textContent) === '142 selected, group Raiders', host.querySelector('.sr[role="status"]').textContent);
check('…every Raider is in it and nobody else', A.state.rows.filter((r) => A.state.checked[r.player_id]).every((r) => r.role === 'raider'));
key(w, d.activeElement, '3', { ctrlKey: true, code: 'Digit3' });
check('Ctrl 3 (Windows) recalls Decoys: 34', Object.keys(A.state.checked).length === 34 && A.state.active === '3');
A.state.checked = { '1-4127': true, '1-4337': true }; A.state.active = null;
A.reload && null;
key(w, d.body, '4', { metaKey: true, shiftKey: true, code: 'Digit4' });
const stored = JSON.parse(w.localStorage.getItem('structs.armada.groups.1-195'));
check('⇧⌘4 saves the checked replicants as ⌘4, in this browser for this account (structs.armada.groups.1-195)',
  stored && stored.groups && stored.groups['4'] && stored.groups['4'].ids.sort().join(',') === '1-4127,1-4337' && stored.groups['4'].name === 'Group 4', JSON.stringify(stored && stored.groups['4']));
check('…its button joins the row: Cmd 4 Group 4 2', fold(groupBtns()[3] && groupBtns()[3].textContent) === 'Cmd 4Group 4 2' || fold(groupBtns()[3] && groupBtns()[3].textContent) === 'Cmd 4 Group 4 2', fold(groupBtns()[3] && groupBtns()[3].textContent));
check('Armada.groupOf names a replicant\'s group (the first that holds it)', A.groupOf('1-4219') === 1 && A.groupOf('1-4290') === 3 && A.groups()['4'].ids.indexOf('1-4337') >= 0);
check('no other key was written', [...w.localStorage._mem.keys()].filter((k) => /armada/.test(k)).join(',') === 'structs.armada.groups.1-195');
const mem = Object.fromEntries(w.localStorage._mem);

console.log('— …restored in a new window');
const dom2 = await load('?fixture=armada&groups=0#/armada/replicants', mem);
const w2 = dom2.window, d2 = w2.document;
const host2 = await until(() => armHost(d2), 20000);
const gb2 = () => [...host2.querySelectorAll('.arm-groups > button[data-group]')].map((b) => fold(b.textContent).replace(/^Cmd (\d)\s*/, 'Cmd $1 ')).join(',');
check('the saved groups come back: Cmd 1 Raiders 142 · Cmd 2 Miners 236 · Cmd 3 Decoys 34 · Cmd 4 Group 4 2', gb2() === 'Cmd 1 Raiders 142,Cmd 2 Miners 236,Cmd 3 Decoys 34,Cmd 4 Group 4 2', gb2());
key(w2, d2.body, '4', { metaKey: true, code: 'Digit4' });
check('…⌘4 recalls the same two', Object.keys(w2.Armada.state.checked).sort().join(',') === '1-4127,1-4337');
const dom3 = await load('?fixture=armada&groups=0#/armada/replicants', {});
const host3 = await until(() => armHost(dom3.window.document), 20000);
check('a browser with nothing saved has no groups (only + Group ›)', host3.querySelectorAll('.arm-groups > button[data-group]').length === 0 && !!host3.querySelector('[data-act="add-group"]'));
dom3.window.close();
// another account on the same browser keeps its own
check('groups are kept per account: the key names the primary', /^structs\.armada\.groups\.1-195$/.test(Object.keys(mem).filter((k) => /armada/.test(k))[0] || ''));
dom2.window.close();

console.log('— Drop and Rename (⋯, plain, local · Undo)');
key(w, d.body, '4', { metaKey: true, code: 'Digit4' });
const more = host.querySelector('.arm-selbar .door.more');
check('the bar\'s ⋯ is named for the group', more.getAttribute('aria-label') === '⌘4 Group 4, more');
more.click();
const items = [...more.parentNode.querySelectorAll('[role="menuitem"]')].map((b) => b.textContent);
check('…Rename ⌘4 · Drop ⌘4 · Clear selection', items.join(',') === 'Rename ⌘4,Drop ⌘4,Clear selection', items.join(','));
[...more.parentNode.querySelectorAll('[role="menuitem"]')][1].click();
const dropLine = await until(() => host.querySelector('.arm-res .res'));
check('Drop ⌘4: gone from the row, the result `✓ Dropped ⌘4 Group 4 · Undo`', !A.groups()['4'] && said(dropLine) === 'Dropped ⌘4 Group 4' && dropLine.querySelector('[data-inverse="undo"]'));
dropLine.querySelector('[data-inverse="undo"]').click();
await until(() => A.groups()['4']);
check('…Undo returns it exactly, and the line offers Redo', A.groups()['4'] && A.groups()['4'].ids.sort().join(',') === '1-4127,1-4337' && host.querySelector('.arm-res [data-inverse="redo"]'));
A.rename(4, 'Miners B');
check('Rename keeps the members and saves', A.groups()['4'].name === 'Miners B' && JSON.parse(w.localStorage.getItem('structs.armada.groups.1-195')).groups['4'].name === 'Miners B');
A.drop(4);

// ══════════════════════════════════════════════════════════════════════════
console.log('— Set behaviour (B4:2): ⌘1 → the Ticket, its Effect, a plain plan');
key(w, d.body, '1', { metaKey: true, code: 'Digit1' });
host.querySelector('.arm-selbar [data-act="set_behaviour"]').click();
const tk = await until(() => host.querySelector('.arm-tk section[data-ticket="set_behaviour"] [data-plan]') && host.querySelector('.arm-tk section[data-ticket="set_behaviour"]'));
check('the Ticket opens in main (`.pnl.you`), the roster steps aside', !!tk && tk.classList.contains('pnl') && tk.classList.contains('you') && host.querySelector('.arm-roster').classList.contains('hidden'));
check('…the selection bar stays: `142 selected ⌘1 Raiders`, Set behaviour ▸ expanded', host.querySelector('.arm-selbar [data-act="set_behaviour"]').getAttribute('aria-expanded') === 'true');
check('H2 `Set behaviour · ⌘1 Raiders`, header `as Vesk · 1-195`', fold(tk.querySelector('h2').textContent) === 'Set behaviour · ⌘1 Raiders' && /^as Vesk · 1-195/.test(fold(tk.querySelector('.pnl-h .hint').textContent)), fold(tk.querySelector('.pnl-h').textContent));
check('…labelled by its H2; fields left, Effect right (.grid2)', tk.getAttribute('aria-labelledby') === tk.querySelector('h2').id && tk.querySelector('.grid2 > .col') && tk.querySelector('.grid2 > dl.eff'));
const pick = tk.querySelector('.fld .pick');
check('Replicants: `⌘1 Raiders · 142 of 142 ▾`, a captured-target disclosure labelled by its label and value', fold(pick.textContent) === '⌘1 Raiders · 142 of 142 ▾'
  && pick.getAttribute('aria-expanded') === 'false' && pick.getAttribute('aria-labelledby').split(' ').length === 2);
pick.click();
check('the review discloses all 142 captured identities', tk.querySelectorAll('.arm-captured-targets tbody tr').length === 142 && pick.getAttribute('aria-expanded') === 'true');
pick.click();
const radios = () => [...tk.querySelectorAll('[role="radiogroup"] [role="radio"]')];
check('To: a radiogroup, every option with its count; Night Raider checked `0 → 142`',
  radios().map((r) => fold(r.textContent) + (r.getAttribute('aria-checked') === 'true' ? '*' : '')).join(',') === 'Productive · 236,Raider · 142,Decoy · 34,Night Raider · 0 → 142*',
  radios().map((r) => fold(r.textContent)).join(','));
check('…labelled To, described by the Effect, focus on the checked radio (B4:2 AX)', tk.querySelector('[role="radiogroup"]').getAttribute('aria-labelledby')
  && tk.querySelector('[role="radiogroup"]').getAttribute('aria-describedby') === tk.querySelector('dl.eff').id && d.activeElement === radios()[3]);
const qf = tk.querySelector('.ck[aria-label="Quotas follow"]');
check('Quotas follow: a checked .ck, `Quotas follow · Raider 25 → 0% · Night Raider 10 → 35%`', qf.getAttribute('aria-checked') === 'true' && qf.getAttribute('role') === 'checkbox'
  && fold(qf.nextSibling.textContent) === 'Quotas follow · Raider 25 → 0% · Night Raider 10 → 35%', fold(qf.nextSibling.textContent));
check('…the meter: `Night Raider 142 of 412 · 34%` against `quota 35%`', fold(tk.querySelector('.meter .lab').textContent) === 'Night Raider 142 of 412 · 34%quota 35%'
  && tk.querySelector('.meter .bar i').style.width === '34%' && tk.querySelector('.meter .bar b').style.left === '35%');
const pv = calls(w, 'mcp_behaviour_preview').slice(-1)[0];
check('Effect priced by mcp_behaviour_preview({ids: the 142, behaviour: night-raider}) (armada.rs: ⌘ groups send ids)',
  pv && pv.args.ids.length === 142 && pv.args.behaviour === 'night-raider' && Object.keys(pv.args).sort().join(',') === 'behaviour,ids', JSON.stringify(pv && Object.assign({}, pv.args, { ids: pv.args.ids.length })));
const eff = () => [...tk.querySelectorAll('dl.eff > div')].map((x) => fold(x.querySelector('dt').textContent) + ': ' + fold(x.querySelector('dd').textContent));
const EFF = [
  'Behaviours: Night Raider 0 → 142 · Raider 142 → 0',
  'Raids: ~15 → ~15 a hour · raiders 142 → 142',
  'Charged acts freed: none',
  'Replicate: next +1 · Night Raider → Decoy',
  'Signs: none',
];
check('Effect: only the rows the preview returns, label over value, ending `Signs · none`', eff().join(' | ') === EFF.join(' | '), eff().join(' | '));
check('…what it cannot price (its gaps) is not drawn: no placeholder, no number, no explainer', !/Expected ore|Expected losses|Net by|Power|gap|Hours|Births/i.test(tk.querySelector('dl.eff').textContent));
const plan = () => tk.querySelector('[data-plan="set_behaviour"]');
check('no Net, so the plan is plain (§5c, as when Net falls): no fill, no keycap, Enter not bound', !plan().classList.contains('pri') && !plan().querySelector('.kbd') && plan().getAttribute('data-key') === 'none');
check('…its words: `Set 142 to Night Raider`, no Net phrase', [...plan().querySelectorAll('.pl')].map((p) => fold(p.textContent)).join(' · ') === 'Set 142 to Night Raider');
check('…a .btn.wrap.lg beside Cancel Esc', plan().classList.contains('wrap') && fold(tk.querySelector('.btns > .btn:not([data-plan])').textContent) === 'Cancel Esc');
const sets0 = H.sets.length;
key(w, plan(), 'Enter');
key(w, radios()[3], 'Enter');
await tick(60);
check('Enter on the plain plan (or anywhere in the Ticket) writes nothing', H.sets.length === sets0 && !!host.querySelector('.arm-tk section[data-ticket]'));
qf.click();
await tick(60);
check('Quotas follow unchecked: the words stay, the meter keeps Night Raider\'s own quota (10%)', qf.getAttribute('aria-checked') === 'false' && fold(tk.querySelector('.meter .lab').textContent) === 'Night Raider 142 of 412 · 34%quota 10%');
tk.querySelector('.ck[aria-label="Quotas follow"]').click();
await tick(60);
H.net = { label: 'Net by 06:00', from: '~4,400', to: '~4,900', falls: false };
key(w, d.activeElement && d.activeElement.getAttribute('role') === 'radio' ? d.activeElement : radios()[3], 'ArrowLeft');
await until(() => calls(w, 'mcp_behaviour_preview').slice(-1)[0].args.behaviour === 'bait' && plan() && plan().classList.contains('pri'));
check('← moves To to Decoy (radio keys) and prices it again', radios()[2].getAttribute('aria-checked') === 'true' && d.activeElement === radios()[2]
  && fold(radios()[2].textContent) === 'Decoy · 34 → 176' && eff()[0] === 'Behaviours: Bait 34 → 176 · Raider 142 → 0', eff()[0]);
check('…a Net that does not fall (a later build) fills the plan: its Net phrase, ↵ keycap, Enter its key', plan().classList.contains('pri') && plan().querySelector('.kbd').textContent === 'Enter' && plan().getAttribute('data-key') === 'enter'
  && fold(plan().textContent) === 'Set 142 to Decoy Net by 06:00 ~4,400 → ~4,900 Enter', fold(plan().textContent));
check('one fill per window while the Ticket is open', d.querySelectorAll('.btn.pri').length === 1, d.querySelectorAll('.btn.pri').length);
H.net = { label: 'Net by 06:00', from: '~4,400', to: '~1,550', falls: true };
key(w, radios()[2], 'ArrowRight');
await until(() => calls(w, 'mcp_behaviour_preview').slice(-1)[0].args.behaviour === 'night-raider' && plan() && !plan().classList.contains('pri'));
check('→ Night Raider with a Net that falls: plain again, the Net on the plan', radios()[3].getAttribute('aria-checked') === 'true' && !plan().classList.contains('pri')
  && fold(plan().textContent) === 'Set 142 to Night Raider Net by 06:00 ~4,400 → ~1,550');
H.net = null;
key(w, tk, 'Escape');
await tick(30);
check('Esc cancels: the Ticket is gone, the roster is back, nothing written', !host.querySelector('.arm-tk section[data-ticket]') && !host.querySelector('.arm-roster').classList.contains('hidden') && H.sets.length === sets0 && !w.Ticket.current);

console.log('— …pressed: the result, attributed, with its Undo (B4:4)');
host.querySelector('.arm-selbar [data-act="set_behaviour"]').click();
const tk2 = await until(() => host.querySelector('.arm-tk section[data-ticket="set_behaviour"] [data-plan]') && host.querySelector('.arm-tk section[data-ticket="set_behaviour"]'));
tk2.querySelector('[data-plan]').click();
const res = await until(() => host.querySelector('.arm-res .res[data-result="set_behaviour"]'));
const assigns = H.sets.filter((s) => s.action === 'assign');
check('a click applies it: 142 `profile assign` → night-raider (mcp_config_set, local, signs nothing)', assigns.length === 142 && assigns.every((s) => s.id === 'night-raider') && !calls(w, 'mcp_struct_act').length);
check('…the quotas follow in the same act: Raider 25 → 0, Night Raider 10 → 35', JSON.stringify(H.weights) === JSON.stringify({ raider: 0, 'night-raider': 35 }) || (H.weights.raider === 0 && H.weights['night-raider'] === 35), JSON.stringify(H.weights));
check('the result: `✓ Set 142 to Night Raider · quotas follow` on a status, then Undo', said(res) === 'Set 142 to Night Raider · quotas follow'
  && fold(res.querySelector('[data-inverse="undo"]').textContent) === 'Undo');
check('…Undo named "Undo, set 142 to Night Raider"; the line holds focus (tabindex −1)', res.querySelector('[data-inverse="undo"]').getAttribute('aria-label') === 'Undo, set 142 to Night Raider' && res.tabIndex === -1 && d.activeElement === res);
check('…the Ticket closed, the roster is back and reads Night Raider for the Raiders', !host.querySelector('.arm-tk section') && !host.querySelector('.arm-roster').classList.contains('hidden')
  && fold(rows()[1].children[2].textContent) === 'Night Raider' && fold(rows()[0].children[2].textContent) === 'Productive');
w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'z', metaKey: true, bubbles: true, cancelable: true }));
const undone = await until(() => { const r = host.querySelector('.arm-res .res'); return r && /undone/.test(r.textContent) ? r : null; });
const back = H.sets.filter((s) => s.action === 'assign').slice(142);
check('⌘Z undoes it exactly: 142 back to their role\'s behaviour, the quotas back', back.length === 142 && back.every((s) => s.id === '') && H.weights.raider === 25 && H.weights['night-raider'] === 10, JSON.stringify(H.weights));
check('…a new line `✓ Set 142 to Night Raider · quotas follow · undone` whose inverse is Redo', said(undone) === 'Set 142 to Night Raider · quotas follow · undone'
  && fold(undone.querySelector('[data-inverse="redo"]').textContent) === 'Redo' && fold(rows()[1].children[2].textContent) === 'Raider');
w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'z', metaKey: true, shiftKey: true, bubbles: true, cancelable: true }));
const redone = await until(() => { const r = host.querySelector('.arm-res .res'); return r && !/undone/.test(r.textContent) && r.querySelector('[data-inverse="undo"]') ? r : null; });
check('⇧⌘Z redoes it (and offers Undo again)', !!redone && H.sets.filter((s) => s.action === 'assign').length === 426 && fold(rows()[1].children[2].textContent) === 'Night Raider');
redone.querySelector('[data-inverse="undo"]').click();
await until(() => fold(rows()[1].children[2].textContent) === 'Raider');


// ══════════════════════════════════════════════════════════════════════════
console.log('— Behaviours (B4:3)');
w.location.hash = '#/armada/behaviours';
const bq = await until(() => host.querySelector('.meter[data-behaviour]') && host);
const meters = () => [...host.querySelectorAll('.meter[data-behaviour]')].map((m) => fold(m.querySelector('.lab').textContent));
check('quota meters: Productive 236 · 57% quota 55% · Raider 142 · 34% quota 25% · Decoy 34 · 8% … 7 under · next after Night Raider',
  meters().slice(0, 3).join(' | ') === 'Productive 236 · 57%quota 55% | Raider 142 · 34%quota 25% | Decoy 34 · 8%quota 10% · 7 under · next after Night Raider', meters().join(' | '));
check('…Night Raider is the next +1, in the teal-edged row: `quota 10% · 41 under · next +1`', meters()[3] === 'Night Raider 0 · 0%quota 10% · 41 under · next +1' && host.querySelector('.row.mine .meter[data-behaviour="night-raider"]'));
const behaviourTools = [...host.querySelectorAll('.arm-behaviour-tools button')];
behaviourTools.find(b => b.textContent === 'Edit Behaviours').click();
await until(() => calls(w, 'open_terminal_card_new').some(c => c.args.kind === 'page' && c.args.params.page === 'config:profiles'));
check('Behaviour editing opens the native profile editor', calls(w, 'open_terminal_card_new').some(c => c.args.kind === 'page' && c.args.params.page === 'config:profiles'));
behaviourTools.find(b => b.textContent === 'Replication limits').click();
await until(() => calls(w, 'open_terminal_card_new').some(c => c.args.kind === 'replication'));
check('Replication limits opens the existing replication controls', calls(w, 'open_terminal_card_new').some(c => c.args.kind === 'replication'));
const capacityInvoke = w.__TAURI__.core.invoke;
let capacityMode = 'known';
w.__TAURI__.core.invoke = (cmd, args) => cmd === 'terminal_replication'
  ? (capacityMode === 'failed' ? Promise.reject(new Error('capacity offline')) : Promise.resolve(capacityMode === 'known' ? {room_now:2,queue:7,config:{ceiling:500},room_reason:'energy'} : {queue:0, config:{ceiling:0}, room_reason:null}))
  : capacityInvoke(cmd, args);
const capacity = () => host.querySelector('.arm-replication-summary');
await until(() => !capacity().querySelector('button').disabled);
capacity().querySelector('button').click();
await until(() => /500/.test(capacity().textContent));
check('Behaviour capacity shows native room, queue, ceiling and limit', [...capacity().querySelectorAll('dd')].map(x=>x.textContent).join('|') === '2|7|500|Energy');
capacityMode = 'failed'; capacity().querySelector('button').click();
await until(() => /capacity offline/.test(capacity().textContent));
check('failed capacity refresh clears old values and allows retry', capacity().querySelectorAll('dd').length === 0 && !capacity().querySelector('button').disabled);
capacityMode = 'missing'; capacity().querySelector('button').click();
await until(() => capacity().querySelectorAll('dd').length);
check('missing room stays unknown while zero ceiling means unlimited and null reason means no extra limit', [...capacity().querySelectorAll('dd')].map(x=>x.textContent).join('|') === 'Unknown|0|Unlimited|No additional limit');
w.__TAURI__.core.invoke = capacityInvoke;

const brows = [...host.querySelectorAll('table[aria-label="Behaviours"] tbody tr')].map((r) => [...r.children].map((c) => fold(c.textContent)).join(' | '));
check('the Behaviours table: Behaviour · Kind · Now · Quota · Build order · Runs', brows.join(' // ') === [
  'Productive | built-in | 236 | 55% | Extractor, Refinery | Harvest · Build · Defend',
  'Raider | built-in | 142 | 25% | Starfighter ×2, Frigate | Harvest · Build · Raid · Patrol · Defend',
  'Decoy | built-in | 34 | 10% | PDC | Harvest · Build · Defend',
  'Night Raider | copy of Raider | 0 | 10% | Starfighter ×2, Frigate | Raid · Patrol 22:00–06:00 · Defend always'].join(' // '), brows.join(' // '));
host.querySelector('table[aria-label="Behaviours"] tbody tr:last-child a.ref').click();
check('a behaviour opens its Dossier (bh-night-raider)', w.Command.dossier && w.Command.dossier.kind === 'behaviour' && w.Command.dossier.id === 'bh-night-raider');
w.Command.closeDossier();

console.log('— Groups tab');
w.location.hash = '#/armada/groups';
await until(() => host.querySelector('table[aria-label="Groups"] tbody tr[data-group]'));
const grows = [...host.querySelectorAll('table[aria-label="Groups"] tbody tr')].map((r) => [...r.children].slice(0, 3).map((c) => fold(c.textContent)).join(' | '));
check('one row a group: Cmd 1 Raiders 142 Raider 142 …', grows[0] === 'Cmd 1 Raiders | 142 | Raider 142' && grows[1] === 'Cmd 2 Miners | 236 | Productive 236' && grows.length === 3, grows.join(' // '));

// ══════════════════════════════════════════════════════════════════════════
console.log('— Structs across the armada (B4:5)');
w.location.hash = '#/armada/structs';
const st = await until(() => host.querySelector('table.arm-st tbody tr[data-id]') && host.querySelector('table.arm-st'));
// r24 5M: the wall beside the Replicants table reads the weakest-first page (500); the table its own.
check('the wall read the weakest-first page: mcp_armada_structs({sort: hp_share, page: 0, page_size: 500})', calls(w, 'mcp_armada_structs').some((c) => c.args.sort === 'hp_share' && c.args.page_size === 500));
const sc0 = calls(w, 'mcp_armada_structs').filter((c) => c.args.page_size !== 500)[0];
check('read from mcp_armada_structs({sort: hp_share, filter: "", page: 0, page_size: 15}) (armada.rs\'s args)',
  sc0 && sc0.args.sort === 'hp_share' && sc0.args.filter === '' && sc0.args.page === 0 && sc0.args.page_size === 15 && Object.keys(sc0.args).sort().join(',') === 'filter,page,page_size,sort', JSON.stringify(sc0 && sc0.args));
check('a grid named "Structs, Vesk and 412 replicants", 1,249 rows by aria-rowcount', st.getAttribute('role') === 'grid' && st.getAttribute('aria-label') === 'Structs, Vesk and 412 replicants' && st.getAttribute('aria-rowcount') === '1249');
const sh = [...st.querySelectorAll('thead th')];
check('headers Struct · Id · Owner · Ambit · HP share ↑ · Per shot · State', sh.map((h) => fold(h.textContent)).join('|') === 'Struct|Id|Owner|Ambit|HP share ↑|Per shot|State', sh.map((h) => fold(h.textContent)).join('|'));
check('…aria-sort on the key\'s header (ascending), named for the key; Id sortable (none), both header buttons', sh[4].getAttribute('aria-sort') === 'ascending' && sh[1].getAttribute('aria-sort') === 'none'
  && sh[4].querySelector('button.sortb') && sh[1].querySelector('button.sortb') && sh[1].classList.contains('idc'));
const srows = () => [...st.ownerDocument.querySelectorAll('table.arm-st tbody tr[data-id]')];
const scell = (r) => [...r.children].map((c, i) => (i === 0 ? fold(c.querySelector('a.ref').textContent) : fold(c.textContent)));
check('15 rows; Oriel-88\'s Starfighter HP 1 of 3 and Vesk\'s Command Ship HP 4 of 6 lead', srows().length === 15
  && scell(srows()[0]).join('|') === 'Starfighter|5-43903|Oriel-88|space|1 of 3|3|' && scell(srows()[1]).join('|') === 'Command Ship|5-9021|Vesk|space|4 of 6|3|', scell(srows()[0]).join('|') + ' / ' + scell(srows()[1]).join('|'));
check('…then full rows (5-9040 · 5-9044 · Tollan-3\'s 5-40211 …), planet structs `6 of 6` on land, Per shot `none`',
  srows().slice(2, 5).map((r) => r.getAttribute('data-id')).join(',') === '5-9040,5-9044,5-40211' && scell(srows()[8]).join('|') === 'Extractor|5-9033|Vesk|land|6 of 6|none|');
check('HP in one form: `1 of 3` amber below full, never 1/3', srows()[0].children[4].classList.contains('warn') && !srows()[2].children[4].classList.contains('warn') && !/\d\/\d/.test(st.textContent));
const s0 = srows()[0].querySelector('td:first-child .sref');
check('the Struct cell is icon + plain type (no ordinal), the id its title (§2e, DESIGN r21)', s0 && s0.textContent === 'Starfighter' && s0.getAttribute('title') === '5-43903' && s0.querySelector('img')
  && srows().every((r) => !/\d/.test(r.querySelector('td:first-child a.ref').textContent)));
check('the muted Id column is td.idc and the only place the id is drawn as text in the row (beside the 200% line)', srows().every((r) => r.querySelector('td.idc').textContent === r.getAttribute('data-id')));
check('Owner: a replicant is a ref, Vesk (you) plain', srows()[0].children[2].querySelector('a.ref') && !srows()[1].children[2].querySelector('a'));
check('State blank while online', srows().every((r) => !fold(r.children[6].textContent)));
check('row Says: "Starfighter 5-43903, Oriel-88\'s, space, HP 1 of 3, 3 per shot, online"', srows()[0].getAttribute('aria-label') === 'Starfighter 5-43903, Oriel-88\'s, space, HP 1 of 3, 3 per shot, online', srows()[0].getAttribute('aria-label'));
check('…one tab stop on the selected row', srows().filter((r) => r.tabIndex === 0).length === 1 && srows()[0].getAttribute('aria-selected') === 'true');
const sstrip = () => fold(host.querySelector('.arm-structs .strip').textContent);
check('the strip names the scope and the page: `Vesk + 412 replicants · any ambit · any state` · `1–15 of 1,248 ›`', sstrip() === 'Vesk + 412 replicants · any ambit · any state1–15 of 1,248 ›', sstrip());
const statePick = [...host.querySelectorAll('.arm-structs .rowx .pick')][2];
statePick.click();
check('State ▾ offers the chain\'s states: Any · Online · Offline · Building', [...statePick.parentNode.querySelectorAll('[role="menuitemradio"]')].map((b) => b.textContent).join(',') === 'Any,Online,Offline,Building');
statePick.click();
check('the pickers Scope ▾ · Ambit ▾ · State ▾ and `Filter 1,248`', [...host.querySelectorAll('.arm-structs .rowx .pick')].map((p) => fold(p.textContent)).join(',') === 'Scope: Vesk + 412 replicants ▾,Ambit: Any ▾,State: Any ▾'
  && host.querySelector('[data-filter="structs"]').placeholder === 'Filter 1,248');
check('200% line: Owner · Ambit · Per shot · the id under the name (hidden at 1× by CSS)', fold(srows()[0].querySelector('.arm-sub').textContent) === 'Oriel-88 · space · 3 per shot · 5-43903');

console.log('— …paging, sort, filter');
host.querySelector('.arm-structs .strip [data-page="next"]').click();
await until(() => /16–30 of 1,248/.test(sstrip()));
check('› the next page: page 1, `16–30 of 1,248 ›`, a ‹ back', calls(w, 'mcp_armada_structs').slice(-1)[0].args.page === 1 && /‹16–30 of 1,248 ›/.test(sstrip()), sstrip());
key(w, host.querySelector('table.arm-st tr[tabindex="0"]'), 'PageDown');
await until(() => /31–45 of 1,248/.test(sstrip()));
check('PageDown → `31–45`', /31–45 of 1,248/.test(sstrip()));
key(w, host.querySelector('table.arm-st tr[tabindex="0"]'), 'PageUp');
await until(() => /16–30/.test(sstrip()));
host.querySelector('.arm-structs .strip [data-page="prev"]').click();
await until(() => /^.*1–15 of 1,248/.test(sstrip()) && !/‹/.test(sstrip()));
check('‹ back to the first page', calls(w, 'mcp_armada_structs').slice(-1)[0].args.page === 0);
host.querySelector('table.arm-st thead th.arm-hp .sortb').click();
await until(() => host.querySelector('table.arm-st thead th.arm-hp').getAttribute('aria-sort') === 'descending');
check('HP share again: descending (aria-sort, the arrow, the call `-hp_share`)', calls(w, 'mcp_armada_structs').slice(-1)[0].args.sort === '-hp_share' && fold(host.querySelector('table.arm-st thead th.arm-hp').textContent) === 'HP share ↓'
  && !srows()[0].children[4].classList.contains('warn'), JSON.stringify(calls(w, 'mcp_armada_structs').slice(-1)[0].args) + ' ' + srows()[0].children[4].className);
host.querySelector('table.arm-st thead th.idc .sortb').click();
await until(() => host.querySelector('table.arm-st thead th.idc').getAttribute('aria-sort') === 'ascending');
check('Id sorts: ascending by id, HP share back to none', calls(w, 'mcp_armada_structs').slice(-1)[0].args.sort === 'id' && host.querySelector('table.arm-st thead th.arm-hp').getAttribute('aria-sort') === 'none'
  && srows()[0].getAttribute('data-id') === '5-9021');
host.querySelector('table.arm-st thead th.arm-hp .sortb').click();
await until(() => host.querySelector('table.arm-st thead th.arm-hp').getAttribute('aria-sort') === 'ascending');
const sf = () => host.querySelector('[data-filter="structs"]');
sf().value = '5-43903'; sf().dispatchEvent(new w.Event('input', { bubbles: true }));
await until(() => srows().length === 1);
check('Filter searches ids: 5-43903 → that one row, `1–1 of 1`, the filter keeps focus-free value', calls(w, 'mcp_armada_structs').slice(-1)[0].args.filter === '5-43903' && srows()[0].getAttribute('data-id') === '5-43903' && /1–1 of 1$/.test(sstrip()));
sf().value = 'frigate oriel'; sf().dispatchEvent(new w.Event('input', { bubbles: true }));
await until(() => srows().length === 1 && srows()[0].getAttribute('data-id') === '5-43904');
check('…and type and owner: "frigate oriel" → Oriel-88\'s Frigate 5-43904', srows()[0].getAttribute('data-id') === '5-43904');
sf().value = ''; sf().dispatchEvent(new w.Event('input', { bubbles: true }));
await until(() => srows().length === 15);
const scope = host.querySelector('.arm-structs .rowx .pick');
scope.click();
const sItems = [...scope.parentNode.querySelectorAll('[role="menuitemradio"]')].map((b) => b.textContent);
check('Scope ▾: Vesk · Vesk + 412 replicants (checked) · ⌘1 Raiders · ⌘2 Miners · ⌘3 Decoys', sItems.join(',') === 'Vesk,Vesk + 412 replicants,⌘1 Raiders,⌘2 Miners,⌘3 Decoys', sItems.join(','));
scope.parentNode.querySelector('[data-value="me"]').click();
await until(() => /^Vesk · any ambit/.test(sstrip()));
check('…Vesk alone: filter {owner: 1-195} in Rust, 12 structs', JSON.stringify(calls(w, 'mcp_armada_structs').slice(-1)[0].args.filter) === '{"owner":"1-195"}' && /1–12 of 12$/.test(sstrip()), sstrip());
host.querySelector('.arm-structs .rowx .pick').click();
host.querySelector('.arm-structs [data-value="g1"]').click();
await until(() => /^⌘1 Raiders · any ambit/.test(sstrip()));
const raiderStructs = calls(w, 'mcp_armada_structs').slice(-3);
check('…⌘1 Raiders: many owners page here over the whole sorted list (page_size 500), Raiders\' structs only',
  raiderStructs.every((c) => c.args.page_size === 500) && srows().every((r) => ['Oriel-88', 'Tollan-3', 'Kade-17'].indexOf(r.children[2].textContent) >= 0 || /^[A-Z][a-z]+-\d+$/.test(r.children[2].textContent))
  && srows()[0].getAttribute('data-id') === '5-43903' && /1–15 of [\d,]+ ›$/.test(sstrip()), sstrip());
const ambit = [...host.querySelectorAll('.arm-structs .rowx .pick')][1];
ambit.click();
ambit.parentNode.querySelector('[data-value="land"]').click();
await until(() => /· land ·/.test(sstrip()));
check('Ambit ▾ land: the filter object carries it', calls(w, 'mcp_armada_structs').slice(-1)[0].args.filter.ambit === 'land' && srows().every((r) => r.children[3].textContent === 'land'));
[...host.querySelectorAll('.arm-structs .rowx .pick')][1].click();
host.querySelector('.arm-structs [data-value="any"]').click();
await until(() => /any ambit/.test(sstrip()));
host.querySelector('.arm-structs .rowx .pick').click();
host.querySelector('.arm-structs [data-value="all"]').click();
await until(() => /1–15 of 1,248/.test(sstrip()));
srows()[0].click();
key(w, d.activeElement, 'ArrowDown');
check('↓ moves the selection (Vesk\'s Command Ship), the bar follows it', srows()[1].getAttribute('aria-selected') === 'true' && d.activeElement === srows()[1]
  && srows()[1].nextSibling && srows()[1].nextSibling.classList.contains('arm-rbar'));
key(w, d.activeElement, 'Enter');
check('Enter opens the struct\'s Dossier', w.Command.dossier && w.Command.dossier.kind === 'struct' && w.Command.dossier.id === '5-9021');
w.Command.closeDossier();
key(w, d.activeElement || srows()[1], 'ArrowUp');

// ══════════════════════════════════════════════════════════════════════════
console.log('— Guard from a row (B4:5h → 5g)');
const rbar = await until(() => { const b = host.querySelector('table.arm-st tr.arm-rbar'); return b && b.querySelector('[data-plan="guard"]') ? b : null; });
check('the selected row\'s bar rides under it: role none, a region "Dossier: Starfighter 5-43903" with its .sr H2',
  rbar && rbar.getAttribute('role') === 'none' && rbar.previousSibling.getAttribute('data-id') === '5-43903' && rbar.querySelector('[role="region"]').getAttribute('aria-label') === 'Dossier: Starfighter 5-43903'
  && fold(rbar.querySelector('h2.sr').textContent) === 'Starfighter 5-43903');
const gp = rbar.querySelector('[data-plan="guard"]');
check('…Guard\'s plan filled: `Guard Starfighter with Frigate · charge Oriel-88 5 → 0 ↵` (Ticket.plan)', gp.classList.contains('pri') && fold(gp.textContent) === 'Guard Starfighter with Frigate charge Oriel-88 5 → 0 Enter'
  && gp.getAttribute('data-key') === 'enter', fold(gp.textContent));
check('…then Attack (no Ticket yet: dim) · Deactivate · ⋯ (Copy id)', [...rbar.querySelectorAll('[data-verb]')].map((b) => b.getAttribute('data-verb')).join(',') === 'guard,attack,deactivate'
  && rbar.querySelector('[data-verb="attack"]').getAttribute('aria-disabled') === 'true' && rbar.querySelector('.door.more').getAttribute('aria-label') === 'Starfighter 5-43903, more');
gp.click();
const gt = await until(() => host.querySelector('.arm-tk section[data-ticket="guard"] [data-plan]') && host.querySelector('.arm-tk section[data-ticket="guard"]'));
check('the plan opens Guard\'s Ticket where the pane stacks; the table steps aside', !!gt && host.querySelector('.arm-structs').classList.contains('hidden'));
check('…as Oriel-88 · 1-4390, Guard Starfighter HP 1 of 3, With Frigate, Signs guard 1 · 1 signature',
  /^as Oriel-88 · 1-4390/.test(fold(gt.querySelector('.pnl-h .hint').textContent)) && /HP 1 of 3/.test(fold(gt.textContent)) && /guard 1 · 1 signature/.test(fold(gt.textContent)), fold(gt.textContent));
key(w, gt.querySelector('[data-plan]'), 'Enter');
const gres = await until(() => host.querySelector('.arm-res .res[data-result="guard"]'));
const act = calls(w, 'mcp_struct_act').slice(-1)[0];
check('Enter signs defend as Oriel-88: protected 5-43903, defender 5-43904', act && act.args.player === '1-4390' && act.args.action === 'defend'
  && act.args.args.protected_id === '5-43903' && act.args.args.defender_id === '5-43904', JSON.stringify(act && act.args));
check('…the result line under the tabs, `✓ Guarding … · block 2,591,341` with Undo (Clear guard); the table is back',
  !!gres && /^Guarding/.test(said(gres)) && /block 2,591,341/.test(gres.textContent) && /Undo \(Clear guard\)/.test(gres.textContent)
  && !host.querySelector('.arm-structs').classList.contains('hidden'), gres && fold(gres.textContent));

console.log('— Deactivate from a row (B4:5a)');
const frig = await until(() => host.querySelector('table.arm-st tr[data-id="5-9044"]'));
frig.click();
const dv = await until(() => host.querySelector('table.arm-st tr.arm-rbar [data-verb="deactivate"]'));
dv.click();
const dt = await until(() => host.querySelector('.arm-tk section[data-ticket="deactivate"] [data-plan]'));
dt.click();
await until(() => host.querySelector('.arm-res .res[data-result="deactivate"]'));
const dres = host.querySelector('.arm-res .res[data-result="deactivate"]');
await until(() => { const r = host.querySelector('table.arm-st tr[data-id="5-9044"]'); return r && fold(r.children[6].textContent) === 'Offline'; });
check('deactivate signs; the grid re-reads and the Frigate\'s row shows its state pill (the chain says offline)', calls(w, 'mcp_struct_act').slice(-1)[0].args.action === 'deactivate'
  && host.querySelector('table.arm-st tr[data-id="5-9044"] td:last-child .pill.warn').textContent === 'Offline');
check('…its result offers Undo (Activate) · 2 charge', /Undo \(Activate\)/.test(dres.textContent) && /2 charge/.test(dres.textContent));
const fr = host.querySelector('table.arm-st tr.arm-rbar');
check('…and the row\'s bar has Activate in Deactivate\'s slot, Guard dim (deactivated)', fr && fr.querySelector('[data-verb="activate"]') && !fr.querySelector('[data-verb="deactivate"]'));

console.log('— ⌘1 from another tab jumps back with the group recalled');
key(w, d.body, '2', { metaKey: true, code: 'Digit2' });
await until(() => d.querySelector('.mil-views [data-view="replicants"][aria-checked="true"]') && host.querySelector('.arm-selbar'));
check('⌘2 on Structs → Replicants, Miners recalled', !!d.querySelector('.mil-views [data-view="replicants"][aria-checked="true"]') && Object.keys(A.state.checked).length === 236 && A.state.active === '2');

// ══════════════════════════════════════════════════════════════════════════
// r24 5M · the Military room's Force (M1:5): the Armada, its wall beside the table
console.log('— Military › Force (r24 5M)');
{
  const domF = await load('?fixture=armada#/armada');
  const wf = domF.window, df = wf.document;
  // Armada opens on the roster; Hangar remains an explicit view.
  const fh0 = await until(() => { const h = df.getElementById('cmd-native-war'); return h && h.querySelector('.mil-armada table[role=grid]') ? h : null; }, 20000);
  check('#/armada lands on Military › Force (the room replaces the parts row)', !!fh0 && /#\/war\/force$/.test(wf.location.hash) && !df.getElementById('cmd-parts') && fh0.getAttribute('data-tab') === 'force', wf.location.hash);
  check('…the rail marks Military; the window bar reads Command · Armada', df.querySelector('#cmd-rail a.on') && df.querySelector('#cmd-rail a.on').getAttribute('data-room') === 'military' && fold(df.getElementById('cmd-title').textContent) === 'Command · Armada');
  const views = fh0 ? [...fh0.querySelectorAll('.mil-views [role=radio]')].map((b) => fold(b.textContent) + (b.getAttribute('aria-checked') === 'true' ? '*' : '')) : [];
  check('Force\'s views: Hangar · Replicants* · Behaviours · Structs · Groups (S2:1, then the Armada\'s own)', views.join('|') === 'Hangar|Replicants*|Behaviours|Structs|Groups', views.join('|'));
  fh0.querySelector('.mil-views [data-view=replicants]').click();
  const fh = await until(() => { const h = df.getElementById('cmd-native-war'); return h && h.querySelector('.mil-armada table[role="grid"] tbody tr') && h.querySelector('[data-wall=hulls] .v-wallg') ? h : null; }, 20000);
  check('…Replicants draws the Armada and hides the hangar', !!fh && fh.querySelector('.mil-hangar').classList.contains('hidden') && !fh.querySelector('.mil-armada').classList.contains('hidden'));
  const wall = fh && fh.querySelector('[data-wall=hulls]');
  const split = wall && wall.parentNode;
  check('hull readiness is available in a disclosure above the full-width roster', split && split.matches('details.arm-hull-disclosure') && !split.open && fh.querySelector('.arm-roster-table table[role="grid"]'));
  split.open = true;
  const groupsF = wall ? [...wall.querySelectorAll('.v-wallg')] : [];
  check('…a wall per group: Vesk, then Productive · Raiders · Decoys, each 33 cells wide', groupsF.length >= 4 && groupsF.every((g) => g.getAttribute('data-cols') === '33')
    && groupsF.every((g) => { const sv = g.querySelector('svg'); return sv && Number(sv.getAttribute('width')) === 2 * (33 * 5 + 1); }), groupsF.map((g) => g.getAttribute('aria-label')).join(' / '));
  check('…named by name with its ⌘n hint (Raiders, Cmd 1)', groupsF.some((g) => /^Raiders, 142 planets/.test(g.getAttribute('aria-label')) && g.getAttribute('aria-keyshortcuts') === 'Meta+1'), groupsF.map((g) => g.getAttribute('aria-label') + ' ' + g.getAttribute('aria-keyshortcuts')).join(' / '));
  const lg = wall ? [...wall.querySelectorAll('.v-lg [role=listitem]')].map((x) => fold(x.textContent)).join('|') : '';
  check('…the weakest-hull legend: full · ≥ ⅔ · ≥ ½ · ≥ ⅓ · less · dark', lg === 'full|≥ ⅔|≥ ½|≥ ⅓|less|dark', lg);
  const rg = groupsF.find((g) => /^Raiders/.test(g.getAttribute('aria-label')));
  rg.focus();
  key(wf, rg, 'ArrowRight');
  await tick(50);
  check('arrows move by cell and the readout says it (role=status)', /, Raider/.test(fold(wall.querySelector('.v-tip.st').textContent)), fold(wall.querySelector('.v-tip.st') && wall.querySelector('.v-tip.st').textContent));
  key(wf, rg, 'Enter');
  await tick(50);
  check('Enter opens that player\'s Dossier', wf.Command.dossier && wf.Command.dossier.kind === 'replicant', JSON.stringify(wf.Command.dossier));
  fh.querySelector('.mil-views [data-view=behaviours]').click();
  await until(() => fh.querySelector('.mil-armada').getAttribute('data-tab') === 'behaviours');
  check('Behaviours is a view of Force', fh.querySelector('.mil-armada').getAttribute('data-tab') === 'behaviours');
  // ⌘1 from another tab lands on Force with the group recalled.
  wf.location.hash = '#/war/record';
  await until(() => fh.getAttribute('data-tab') === 'record');
  key(wf, df.body, '1', { metaKey: true, code: 'Digit1' });
  await until(() => /#\/war\/force$/.test(wf.location.hash) && wf.Armada.state.active === '1', 10000);
  check('⌘1 elsewhere in the room → Force, Raiders recalled', /#\/war\/force$/.test(wf.location.hash) && wf.Armada.state.active === '1' && Object.keys(wf.Armada.state.checked).length === 142, wf.location.hash + ' ' + wf.Armada.state.active);
  domF.window.close();
}

console.log('— partial Behaviour batch outcomes');
{
  const partial = await load('?fixture=armada#/armada/replicants');
  const pw = partial.window, pd = pw.document;
  await until(() => armHost(pd));
  const ph = armHost(pd), pa = pw.Armada;
  const ids = pa.state.rows.filter(r => r.role === 'raider').slice(0, 30).map(r => r.player_id);
  const invoke = pw.__TAURI__.core.invoke, attempted = [], weights = [];
  pw.__TAURI__.core.invoke = (cmd, args) => {
    if (cmd === 'mcp_config_set' && args.payload.action === 'assign') {
      const persisted = JSON.parse(pw.localStorage.getItem('structs.armada.batches.' + pa.state.me.player_id));
      const storedRow = persisted.reports[0].rows.find(r => r.id === args.payload.player);
      check('request identity and uncertainty saved before dispatch', storedRow.requestId === args.payload.request_id && storedRow.state === 'Unconfirmed');
      attempted.push(args.payload.player);
      if (args.payload.player === ids[1]) return Promise.reject('<img src=x> response lost');
    }
    if (cmd === 'mcp_config_set' && args.payload.action === 'weight') weights.push(args);
    if (cmd === 'mcp_config_set' && args.payload.action === 'assign') return Promise.resolve(invoke(cmd,args)).then(result=>Object.assign({},result,{activity:{id:'native-'+args.payload.request_id,more:{request_id:args.payload.request_id}}}));
    return invoke(cmd, args);
  };
  await pa.setBehaviour(ids);
  const ticket = ph.querySelector('[data-ticket="set_behaviour"]');
  pa.state.checked = { '1-4127': true }; // Live selection changes cannot expand the captured request.
  ticket.querySelector('[data-plan]').click();
  await until(() => ph.querySelector('.arm-batch-report') && /unconfirmed/.test(ticket.textContent));
  const report = pa.state.batchReport;
  check('a failing response retains every outcome in the in-flight chunk', report.rows.filter(r => r.state === 'Confirmed').length === 23 && report.rows.filter(r => r.state === 'Unconfirmed').length === 1);
  check('every attempted target has a distinct correlation ID', new Set(report.rows.filter(r=>r.requestId).map(r=>r.requestId)).size===24);
  check('confirmed native activity is retained separately from uncertain outcomes', report.rows[0].activity.more.request_id===report.rows[0].requestId && !report.rows[1].activity && !report.rows[24].requestId);
  let traced;
  const findActivity = pw.Orders.findActivity;
  pw.Orders.findActivity = id => {traced=id;};
  const traceButton=[...ph.querySelectorAll('[data-batch-player]')[1].querySelectorAll('button')].find(b=>b.textContent==='Activity');
  traceButton.click();
  check('uncertain responses can open Activity using their exact request ID', traced===report.rows[1].requestId);
  pw.Orders.findActivity=findActivity;
  check('later chunks are not attempted and quotas stay unchanged', report.rows.filter(r => r.state === 'Not attempted').length === 6 && attempted.length === 24 && weights.length === 0);
  check('partial batches initially surface only targets needing review', [...ph.querySelectorAll('[data-batch-player]')].filter(r => !r.hidden).length === 7);
  const outcomeFilter = ph.querySelector('.arm-outcome-filter input'); outcomeFilter.checked = false; outcomeFilter.dispatchEvent(new pw.Event('change'));
  check('all confirmed outcomes remain available for inspection', [...ph.querySelectorAll('[data-batch-player]')].filter(r => !r.hidden).length === 30);
  const reportSearch = ph.querySelector('.arm-report-controls input');
  reportSearch.value = 'response lost'; reportSearch.dispatchEvent(new pw.Event('input'));
  check('batch report search combines response text and outcomes', [...ph.querySelectorAll('[data-batch-player]')].filter(r=>!r.hidden).length === 1);
  let copied = '', finishCopy;
  Object.defineProperty(pw.navigator, 'clipboard', {configurable:true,value:{writeText:text=>{copied=text; return new Promise(resolve=>{finishCopy=resolve;});}}});
  const copy = [...ph.querySelectorAll('.arm-report-controls button')].find(b=>b.textContent==='Copy report JSON');
  copy.click(); await tick(5);
  check('copy report waits for clipboard completion', copy.disabled && !/Report copied/.test(ph.querySelector('.arm-report-controls').textContent));
  const exported = JSON.parse(copied);
  check('export includes hidden outcomes and exact operator, not only filtered rows', exported.assignments.length===30 && exported.operator===pa.state.me.player_id && exported.assignments[1].error==='<img src=x> response lost');
  finishCopy(); await tick(5);
  check('clipboard completion is visible', !copy.disabled && /Report copied/.test(ph.querySelector('.arm-report-controls').textContent));
  pw.navigator.clipboard.writeText = () => Promise.reject(new Error('clipboard denied'));
  copy.click(); await tick(5);
  check('clipboard failure permits retry and does not claim a saved report', !copy.disabled && /Could not copy report/.test(ph.querySelector('.arm-report-controls').textContent));
  reportSearch.value=''; reportSearch.dispatchEvent(new pw.Event('input'));
  const beforeVerify = pw.__TAURI__.core.invoke;
  let finishVerify, reads = 0;
  pw.__TAURI__.core.invoke = (cmd,args) => cmd==='mcp_profiles_get' ? (++reads,new Promise(resolve=>{finishVerify=resolve;})) : beforeVerify(cmd,args);
  const verify = ph.querySelector('.arm-report-verify'); verify.click(); verify.click();
  check('configuration checks deduplicate pending reads', reads===1 && ph.querySelector('.arm-report-verify').disabled);
  finishVerify({profiles:[],assignments:[{player_id:ids[0],profile:report.rows[0].target},{player_id:ids[1],profile:report.rows[1].target},{player_id:ids[2],profile:null}]});
  await tick(10);
  check('current matches do not rewrite original uncertain responses', report.rows[1].state==='Unconfirmed' && report.rows[1].observed.comparison==='Matches request');
  check('different and absent configuration remain distinct', report.rows[2].observed.comparison==='Different now' && report.rows[24].observed.label==='Unavailable');
  const reviewNow=ph.querySelector('.arm-outcome-filter input'); reviewNow.checked=true; reviewNow.dispatchEvent(new pw.Event('change'));
  check('review filter includes current differences even after a confirmed response', !ph.querySelector('[data-batch-player="'+ids[2]+'"]').hidden && ph.querySelector('[data-batch-player="'+ids[0]+'"]').hidden);
  reviewNow.checked=false; reviewNow.dispatchEvent(new pw.Event('change'));
  const checkedAt=report.checkedAt;
  pw.__TAURI__.core.invoke = (cmd,args) => cmd==='mcp_profiles_get' ? Promise.reject('read unavailable') : beforeVerify(cmd,args);
  ph.querySelector('.arm-report-verify').click(); await tick(10);
  check('failed reread keeps prior observations with a stale notice', report.checkedAt===checkedAt && /Showing the previous check/.test(ph.querySelector('.arm-batch-report').textContent));
  pw.__TAURI__.core.invoke = beforeVerify;

  check('live selection never changes the captured batch targets', attempted.every(id => ids.includes(id)) && !attempted.includes('1-4127'));
  check('untrusted failure text is displayed as text', /<img src=x> response lost/.test(ph.querySelector('.arm-batch-report').textContent) && !ph.querySelector('.arm-batch-report img'));
  ticket.querySelector('[data-plan]').click(); await tick(50);
  check('a second click cannot replay the partially applied batch', attempted.length === 24);
  key(pw, ticket, 'Escape'); await tick(50);
  check('closing the review retains the per-target report', !!ph.querySelector('.arm-batch-report [data-batch-player]'));
  const first = ph.querySelector('.arm-batch-report [data-batch-player]');
  first.querySelector('button').click();
  check('batch inspection opens the exact Replicant', pw.Command.dossier && pw.Command.dossier.id === ids[0]);
  pw.__TAURI__.core.invoke = (cmd, args) => {
    if (cmd === 'mcp_config_set' && args.payload.action === 'weight' && args.payload.id === 'raider') return Promise.reject('quota response lost');
    return invoke(cmd, args);
  };
  await pa.setBehaviour(ids.slice(24));
  const quotaTicket = ph.querySelector('[data-ticket="set_behaviour"]');
  quotaTicket.querySelector('[data-plan]').click();
  await until(() => pa.state.batchReport.weights && pa.state.batchReport.weights.some(r => r.error));
  check('quota failure retains confirmed assignments and separate quota outcomes', pa.state.batchReport.rows.every(r => r.state === 'Confirmed') && pa.state.batchReport.weights.some(r => r.id === 'raider' && r.state === 'Unconfirmed') && pa.state.batchReport.weights.some(r => r.state === 'Confirmed'));
  const history = ph.querySelector('.arm-report-history');
  check('new batches retain earlier reports in this session', history && history.options.length===2);
  history.value='1'; history.dispatchEvent(new pw.Event('change'));
  check('history inspection retains original uncertainty without replaying actions', ph.querySelectorAll('[data-batch-player]').length===30 && /response lost/.test(ph.querySelector('.arm-batch-report').textContent) && attempted.length===24);
  const player = pa.state.me.player_id;
  const batchStorageKey = 'structs.armada.batches.' + player;
  const saved = pw.localStorage.getItem(batchStorageKey);
  const savedReports = JSON.parse(saved).reports;
  check('durable reports preserve assignment and quota outcomes', savedReports.length === 2 && savedReports[0].weights.some(r => r.error) && savedReports[1].rows.some(r => r.state === 'Not attempted'));
  partial.window.close();
  const restored = await load('?fixture=armada#/armada/replicants', { [batchStorageKey]: saved });
  await until(() => armHost(restored.window.document));
  check('reopened window restores reports without replaying writes', restored.window.Armada.state.batchHistory.length === 2 && calls(restored.window, 'mcp_config_set').length === 0);
  restored.window.close();
  const foreign = await load('?fixture=armada#/armada/replicants', { [batchStorageKey]: JSON.stringify({version:1,reports:[Object.assign({},savedReports[0],{operator:'another-player'})]}) });
  await until(() => armHost(foreign.window.document));
  check('saved reports cannot cross player identity', foreign.window.Armada.state.batchHistory.length === 0);
  foreign.window.close();
  const corrupt = await load('?fixture=armada#/armada/replicants', { [batchStorageKey]: '{broken' });
  await until(() => armHost(corrupt.window.document));
  check('unreadable storage has explicit recovery notice', !!corrupt.window.document.querySelector('.arm-report-storage-error') && corrupt.window.localStorage.getItem(batchStorageKey) === '{broken');
  corrupt.window.localStorage.setItem(batchStorageKey, saved);
  [...corrupt.window.document.querySelectorAll('button')].find(b => b.textContent === 'Retry saved reports').click();
  check('saved reports retry restores history', corrupt.window.Armada.state.batchHistory.length === 2);
  corrupt.window.close();
}

console.log('— hygiene');
check('no page errors', (w.__HARNESS_ERRORS__ || []).length === 0, JSON.stringify(w.__HARNESS_ERRORS__));
check('no struct id as text in any Struct cell, no ordinals (B4:5, §2e r21)', [...d.querySelectorAll('table.arm-st tbody tr[data-id] td:first-child a.ref')].every((a) => !/\d/.test(a.textContent)));
check('names reach the page as text: no element built from a name', !d.querySelector('#cmd-native-war .mil-armada script, #cmd-native-war .mil-armada img[onerror]'));

dom.window.close();
console.log(failures ? `\n${failures} FAILED` : '\nall armada checks passed');
process.exit(failures ? 1 : 0);
