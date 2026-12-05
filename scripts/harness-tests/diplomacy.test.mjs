// Diplomacy (r24 Phase 6B; board D1 frames 1–4): diplomacy.js in the Guilds &
// Galaxy room, its Standing ▾ writing the combat lists (B5/B7), Target ▸ and
// Patrol, the between-us chart over the pair rollup, the war account, and the
// guild Dossier's Target · Trade · Talk · Standing.
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/diplomacy.test.mjs
//
// World: `?fixture=guilds&diplomacy=1` (make_harness.sh, r24 6B) over G1's: Lumen
// Accord 0-21 a Partner; Rekt Gang 0-12 a Rival guild (Kestrin and Vell Rival
// players); Bad Kids 0-9 met in raids. The pair rollup began Nov 18 00:00, so
// the 14 d window opens on the "no record" gap. Patrol is held (its list waits
// in the hold); `&patrol=run` runs it. `&hostile=1` names Bad Kids with markup.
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
// Words without an svg's <title> (a mark's name is its aria-label).
const said = (n) => { if (!n) return ''; const c = n.cloneNode(true); c.querySelectorAll('title').forEach((t) => t.remove()); return fold(c.textContent); };

function load(query) {
  return JSDOM.fromFile(harness, {
    url: pathToFileURL(harness).href + query, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    beforeParse(w) {
      const mem = new Map();
      Object.defineProperty(w, 'localStorage', { configurable: true, value: {
        getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); },
        removeItem: (k) => { mem.delete(k); }, clear: () => mem.clear(),
      } });
      w.focus = () => {};
    },
  });
}
const key = (el, k, o = {}) => el.dispatchEvent(new el.ownerDocument.defaultView.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, o)));
const click = (el) => el.dispatchEvent(new el.ownerDocument.defaultView.MouseEvent('click', { bubbles: true, cancelable: true }));
const host = (d) => d.getElementById('cmd-native-guild');
const card = (d, gid) => d.querySelector('.dp-pres[data-guild="' + gid + '"]');
const group = (d, k) => d.querySelector('.dp-col[data-group="' + k + '"]');
async function room(query) {
  const dom = await load(query);
  const w = dom.window, d = w.document;
  const ok = await until(() => host(d) && host(d).querySelector('.dp-g4 .dp-pres[data-guild="0-12"]'));
  return { dom, w, d, ok };
}

// ══════════════════════════════════════════════════════════════════════════
// D1:1 — the guilds around you
// ══════════════════════════════════════════════════════════════════════════
console.log('— the list (D1:1)');
{
  const { w, d, ok } = await room('?fixture=guilds&diplomacy=1#/guild/diplomacy');
  check('the Diplomacy tab draws the presence cards', !!ok);
  const H = w.__HARNESS_DIP__;
  check('the tab row reads Your guilds · Diplomacy · Galaxy, Diplomacy selected', /Diplomacy/.test(words(d.querySelector('#cmd-tabs [aria-selected="true"]'))));
  check('the overview reads the pair rollup over 14 d with the guilds you hold', H.calls.length >= 1 && H.calls[0].window === '14d' && !H.calls[0].guild
    && ['0-1', '0-16', '0-17', '0-18'].every((g) => (H.calls[0].yours || []).includes(g)), JSON.stringify(H.calls[0]));
  const heads = [...d.querySelectorAll('.dp-col > .pnl-h h2')].map(words);
  check('four groups: Yours 4 · Partners 1 · Rival guilds 1 · Met in raids 1', JSON.stringify(heads) === JSON.stringify(['Yours · 4', 'Partners · 1', 'Rival guilds · 1', 'Met in raids · 1']), heads.join(' | '));
  check('the counts say what they count: Yours 4 · Allies 0 · Partners 1 · Rivals 3 · 1 guild · 2 players',
    words(d.querySelector('[data-counts]')) === 'Yours 4 · Allies 0 · Partners 1 · Rivals 3 · 1 guild · 2 players', words(d.querySelector('[data-counts]')));
  const yours = [...group(d, 'yours').querySelectorAll('[role=listitem]')].map((r) => r.getAttribute('data-guild'));
  check('Yours: Orbital Hydro (Guild) and the three you own (Yours)', JSON.stringify(yours) === JSON.stringify(['0-1', '0-16', '0-17', '0-18'])
    && words(group(d, 'yours').querySelector('[data-guild="0-1"] .pill')) === 'Guild' && words(group(d, 'yours').querySelector('[data-guild="0-18"] .pill')) === 'Yours', yours.join(','));
  check('…with the Allies line', words(group(d, 'yours').querySelector('.dp-allied')) === 'Allies 0 · Partners 1');

  const rg = card(d, '0-12');
  check('Rekt Gang: a Rival card in its column', group(d, 'rivals').contains(rg) && words(rg.querySelector('.pill')) === 'Rival');
  check('Rival on a guild: `Patrol hunts them first`, and `Patrol holding` while Patrol is held',
    words(rg.querySelector('.dp-facts')) === '14 members · 9 online · Rival: Patrol hunts them first · Patrol holding', words(rg.querySelector('.dp-facts')));
  check('its place while the contest runs (contest part)', words(rg.querySelector('.dp-sb[data-ctx="contest"]')) === '1st · 1,200 · leads 44, 127');
  const rows = [...rg.querySelectorAll('.dp-form [role=listitem]')];
  check('the form guide: On us 4 · By us 2', rows.length === 2 && said(rows[0]).startsWith('On us') && words(rows[0].querySelector('.dp-n')) === '4'
    && said(rows[1]).startsWith('By us') && words(rows[1].querySelector('.dp-n')) === '2', rows.map(said).join(' | '));
  const marks = [...rows[0].querySelectorAll('svg.dp-mk')];
  check('each mark is an image named by date, actor and outcome', marks.length === 4 && marks.every((m) => m.getAttribute('role') === 'img')
    && /Kestrin, repelled on 2-5602$/.test(marks[1].getAttribute('aria-label')) && /Kestrin, attacker left on 2-4410$/.test(marks[3].getAttribute('aria-label')),
    marks.map((m) => m.getAttribute('aria-label')).join(' | '));
  check('a mark older than the record (7 d) is the rollup\'s: date and outcome, no name', /^\w{3} \d+, a raid on us, landed$/.test(marks[0].getAttribute('aria-label')), marks[0].getAttribute('aria-label'));
  check('the glyphs: landed on us, repelled, repelled, attacker left', marks.map((m) => m.getAttribute('data-mark')).join() === 'on:landed,on:repelled,on:repelled,on:attacker_left');
  check('what it came to: took 410 ore · set your mining back ~11 h 49 m · we took 0', words(rg.querySelector('.dp-sum')) === 'took 410 ore · set your mining back ~11 h 49 m · we took 0', words(rg.querySelector('.dp-sum')));
  check('Target sits under its reason (the best planet in reach), never alone', words(rg.querySelector('.dp-why')) === 'Quillon · 2-6604 · 1,450 ore · shut'
    && rg.querySelector('.dp-why').nextElementSibling === rg.querySelector('.dp-acts') && words(rg.querySelector('[data-act=target]')) === 'Target Rekt Gang ▸');
  check('…then Talk ▸ and Standing ▾', words(rg.querySelector('[data-act=talk]')) === 'Talk ▸' && words(rg.querySelector('[data-act=standing]')) === 'Standing ▾'
    && rg.querySelector('[data-act=standing]').getAttribute('aria-label') === 'Standing of Rekt Gang, menu');

  const la = card(d, '0-21');
  check('Lumen Accord: a Partner, never picked, paid for power, Trade ▸ (no Target)', group(d, 'partners').contains(la) && words(la.querySelector('.pill')) === 'Partner'
    && /^Partner since \w{3} \d+ · never picked$/.test(words(la.querySelector('.dp-why'))) && words(la.querySelector('.dp-sum')) === 'you paid them 2,400 α'
    && !!la.querySelector('[data-act=trade]') && !la.querySelector('[data-act=target]'), words(la));
  check('…its raids: none either way, 0', /^Raids\s*none either way\s*0$/.test(said(la.querySelector('.dp-form'))), said(la.querySelector('.dp-form')));
  check('…owner not met: the guild mark stands in, said in words', la.querySelector('.dp-ban img.dp-gm') && /the guild mark, owner not met/.test(la.querySelector('.dp-ban').getAttribute('aria-label')));
  check('Rekt Gang\'s banner is Kestrin\'s face (his on-chain portrait)', rg.querySelectorAll('.dp-ban .dp-pf img.pfp-viewer-layer').length === 5 && /owner Kestrin/.test(rg.querySelector('.dp-ban').getAttribute('aria-label')));

  const bk = card(d, '0-9');
  check('Bad Kids: met in raids, by us 3, on us none', group(d, 'met').contains(bk) && words(bk.querySelector('[data-side=by] .dp-n')) === '3' && /none in 14 d/.test(said(bk.querySelector('[data-side=on]'))));
  check('…we took 140 ore and set back ~10 h 46 m of theirs', words(bk.querySelector('.dp-sum')) === 'we took 140 ore · set back ~10 h 46 m of theirs · they took 0', words(bk.querySelector('.dp-sum')));
  check('…a hull of theirs is not a raid mark on the card', [...bk.querySelectorAll('svg.dp-mk')].every((m) => !/destroyed$/.test(m.getAttribute('data-mark'))));
  check('Halcyon is the reason under Target Bad Kids ▸', words(bk.querySelector('.dp-why')) === 'Halcyon · 2-8812 · 3,900 ore · window open');

  // Compare: two boxes put Compare 2 ▸ on the head line.
  check('no Compare 2 ▸ before two are checked', !d.querySelector('[data-act=compare]'));
  click(card(d, '0-12').querySelector('[data-compare]'));
  await until(() => card(d, '0-12') && card(d, '0-12').classList.contains('sel'));
  click(card(d, '0-9').querySelector('[data-compare]'));
  const cmp = await until(() => d.querySelector('[data-act=compare]'));
  check('two checked: Compare 2 ▸, named for both', cmp && words(cmp) === 'Compare 2 ▸' && cmp.getAttribute('aria-label') === 'Compare 2: Rekt Gang and Bad Kids', cmp && cmp.getAttribute('aria-label'));
  check('…each checked card is drawn selected, its box checked', card(d, '0-9').classList.contains('sel') && card(d, '0-9').querySelector('[data-compare]').getAttribute('aria-checked') === 'true');
  w.close();
}

// ══════════════════════════════════════════════════════════════════════════
// D1:2 — Compare
// ══════════════════════════════════════════════════════════════════════════
console.log('— Compare (D1:2)');
{
  const { w, d } = await room('?fixture=guilds&diplomacy=1#/guild/diplomacy');
  w.Diplomacy.compare(['0-9', '0-12']);
  const box = await until(() => d.querySelector('.dp-compare .dp-h2h'));
  check('Compare draws the two side by side, then Head to head', !!box && d.querySelectorAll('.dp-cmp2 > section[data-guild]').length === 2);
  const [a, b] = [...d.querySelectorAll('.dp-cmp2 > section[data-guild]')];
  check('Bad Kids: 12 of 18 online · 240 kW in · never raided us', /12 of 18 online · 240 kW in · never raided us/.test(words(a)), words(a));
  check('…its reason, then the Raid plan (filled: Halcyon\'s window is open)', /Halcyon · 2-8812 · 3,900 ore · window open · 0 defenders/.test(words(a))
    && words(a.querySelector('[data-act=raid]')) === 'Raid Halcyon · 2-8812 ▸' && a.querySelector('[data-act=raid]').classList.contains('pri'));
  check('Rekt Gang: Rival · Patrol hunts them first · Patrol holding; Raid Quillon · 2-6604 ▸', /Rival: Patrol hunts them first · Patrol holding/.test(words(b))
    && words(b.querySelector('[data-act=raid]')) === 'Raid Quillon · 2-6604 ▸');
  const row = (k) => d.querySelector('.dp-h2h [data-row="' + k + '"]');
  check('Raids on us: 0 · 4 · landed 1 · repelled 2 · left 1', /Raids on us\s*0\s*4 · landed 1 · repelled 2 · left 1/.test(words(row('raids_on'))), words(row('raids_on')));
  check('Ore they took from us: 0 · 410', /Ore they took from us\s*0\s*410/.test(words(row('ore_lost'))));
  check('Ore we took from them: 140 · 0', /Ore we took from them\s*140\s*0/.test(words(row('ore_taken'))));
  check('each row\'s chart is an image named with both values', row('ore_lost').querySelector('[role=img]').getAttribute('aria-label') === 'Ore they took from us: Bad Kids 0; Rekt Gang 410');
  check('a zero is its words, no bar', !row('ore_lost').querySelector('[role=img] > span:first-child svg'));
  const tb = d.querySelector('.dp-h2h > table');
  check('Table toggles the rows as a table', tb && tb.hidden === true);
  click(d.querySelector('.dp-h2h .pnl-h .lb'));
  check('…pressed, the table shows', tb.hidden === false && d.querySelector('.dp-h2h .pnl-h .lb').getAttribute('aria-pressed') === 'true');
  const raided = [];
  w.War = Object.assign(w.War || {}, { raid: (o) => { raided.push(o); return Promise.resolve(null); } });
  click(a.querySelector('[data-act=raid]'));
  check('Raid ▸ opens the one Raid Ticket on that planet', raided.length === 1 && raided[0].planet === '2-8812');
  key(d.querySelector('.dp-compare'), 'Escape');
  await until(() => d.querySelector('.dp-g4'));
  check('Esc returns to Diplomacy with both boxes checked', !!d.querySelector('.dp-g4') && !!d.querySelector('[data-act=compare]'));
  w.close();
}

// ══════════════════════════════════════════════════════════════════════════
// Standing ▾ (B5): Partner = the allied veto + its label; counts; Undo
// ══════════════════════════════════════════════════════════════════════════
console.log('— Standing ▾ Partner (B5)');
{
  const { w, d } = await room('?fixture=guilds&diplomacy=1#/guild/diplomacy');
  const H = w.__HARNESS_DIP__;
  const sb = card(d, '0-9').querySelector('[data-act=standing]');
  click(sb);
  const menu = await until(() => d.querySelector('.dp-menu[role=menu]'));
  const items = [...menu.querySelectorAll('[role=menuitemradio]')];
  check('a menu of radios: No standing · Rival · Ally · Partner', items.map((i) => words(i.querySelector('.t'))).join() === 'No standing,Rival,Ally,Partner', items.map(words).join(' | '));
  check('…No standing checked, each radio described by what it does', items[0].getAttribute('aria-checked') === 'true'
    && words(d.getElementById(items[0].getAttribute('aria-describedby'))) === 'Raid and Patrol may pick them'
    && words(d.getElementById(items[1].getAttribute('aria-describedby'))) === 'Patrol hunts them first · Patrol holding'
    && words(d.getElementById(items[3].getAttribute('aria-describedby'))) === 'never picked · shown as Partner');
  check('…named for the guild, the button expanded', menu.getAttribute('aria-label') === 'Standing of Bad Kids' && sb.getAttribute('aria-expanded') === 'true');
  check('…focus on the checked radio; ↓ moves', d.activeElement === items[0] && (key(items[0], 'ArrowDown'), d.activeElement === items[1]));
  click(items[3]);
  const res = await until(() => d.querySelector('.dp-res [data-result="standing"]'));
  const set = H.sets.filter((s) => s.domain === 'combat_lists').pop() || {};
  check('Partner writes the guild standing through the combat lists', set.payload && set.payload.action === 'set' && set.payload.kind === 'guild' && set.payload.id === '0-9' && set.payload.standing === 'partner', JSON.stringify(set));
  check('…the allied veto holds Bad Kids, labelled Partner', H.lists.allied.some((a) => a.guild_id === '0-9' && a.kind === 'partner'));
  check('the result: set to Partner · never picked · on our side only, counts updated', res && /^✓ ?Bad Kids set to Partner · Raid and Patrol never pick them · on our side only · Yours 4 · Allies 0 · Partners 2 · Rivals 3 · 1 guild · 2 players/.test(words(res)), words(res));
  await until(() => card(d, '0-9') && group(d, 'partners').contains(card(d, '0-9')));
  check('Bad Kids moves to Partners · 2; Met in raids · 0', words(group(d, 'partners').querySelector('h2')) === 'Partners · 2' && words(group(d, 'met').querySelector('h2')) === 'Met in raids · 0'
    && group(d, 'partners').contains(card(d, '0-9')));
  check('…the head\'s counts read Partners 2', /Partners 2/.test(words(d.querySelector('[data-counts]'))));
  check('…its card says Partner, never picked, and offers Trade ▸', words(card(d, '0-9').querySelector('.pill')) === 'Partner' && /never picked/.test(words(card(d, '0-9').querySelector('.dp-why')))
    && !!card(d, '0-9').querySelector('[data-act=trade]'));
  const undo = await until(() => d.querySelector('.dp-res [data-inverse="undo"]'));
  check('the result offers Undo', !!undo && /^Undo, bad kids set to partner/i.test(undo.getAttribute('aria-label')), undo && undo.getAttribute('aria-label'));
  click(undo);
  await until(() => group(d, 'met') && group(d, 'met').contains(card(d, '0-9')));
  const back = H.sets.filter((s) => s.domain === 'combat_lists').pop() || {};
  check('Undo sets the standing it replaced (no standing)', back.payload && back.payload.id === '0-9' && back.payload.standing === 'none');
  check('…the veto no longer holds Bad Kids; Partners · 1 again', !H.lists.allied.some((a) => a.guild_id === '0-9') && words(group(d, 'partners').querySelector('h2')) === 'Partners · 1'
    && /Partners 1/.test(words(d.querySelector('[data-counts]'))));
  check('…and says so, with Redo', /Bad Kids back to no standing/.test(words(d.querySelector('.dp-res'))) && !!d.querySelector('.dp-res [data-inverse="redo"]'), words(d.querySelector('.dp-res')));
  w.close();
}

// ══════════════════════════════════════════════════════════════════════════
// Rival (B7): Patrol hunts them FIRST (never only); held, it waits in the hold
// ══════════════════════════════════════════════════════════════════════════
console.log('— Rival on a guild (B7)');
{
  const { w, d } = await room('?fixture=guilds&diplomacy=1#/guild/diplomacy');
  const H = w.__HARNESS_DIP__;
  click(card(d, '0-9').querySelector('[data-act=standing]'));
  const menu = await until(() => d.querySelector('.dp-menu[role=menu]'));
  click(menu.querySelector('[data-item=rival]'));
  const res = await until(() => d.querySelector('.dp-res [data-result="standing"]'));
  check('held Patrol: `Patrol hunts them first · Patrol holding`, the change in its hold', res && /Bad Kids set to Rival · Patrol hunts them first · Patrol holding · the change waits in its hold/.test(words(res)), words(res));
  await until(() => group(d, 'rivals').contains(card(d, '0-9')));
  check('…Bad Kids is a Rival guild now: Rival guilds · 2', words(group(d, 'rivals').querySelector('h2')) === 'Rival guilds · 2');
  check('…its card says Patrol holding', /Rival: Patrol hunts them first · Patrol holding/.test(words(card(d, '0-9').querySelector('.dp-facts'))));
  check('…first in the hold\'s list, the live list untouched', H.stash[0] === '0-9' && H.stash.includes('0-12') && H.hunt.length === 0, JSON.stringify([H.stash, H.hunt]));
  check('…counts: Rivals 4 · 2 guilds · 2 players', /Rivals 4 · 2 guilds · 2 players/.test(words(d.querySelector('[data-counts]'))));
  const text = words(host(d));
  check('first, never "only" (no only-a-guild wording anywhere)', !/\bonly\b/i.test(text.replace(/on our side only/g, '')), (text.match(/.{30}\bonly\b.{20}/i) || [''])[0]);
  w.close();
}
{
  const { w, d } = await room('?fixture=guilds&diplomacy=1&patrol=run#/guild/diplomacy');
  const H = w.__HARNESS_DIP__;
  check('running Patrol: a Rival card says Patrol hunts them first, no holding', words(card(d, '0-12').querySelector('.dp-facts')) === '14 members · 9 online · Rival: Patrol hunts them first');
  // Target ▸ on a guild that is not a Rival: Patrol on them first, their replicants.
  const tg = card(d, '0-9').querySelector('[data-act=target]');
  click(tg);
  const menu = await until(() => d.querySelector('.dp-menu[role=menu]'));
  const items = [...menu.querySelectorAll('[role=menuitem]')].map((i) => words(i.querySelector('.t')));
  check('Target ▸: `Patrol: hunt Bad Kids first · their replicants` · Targets ›', JSON.stringify(items) === JSON.stringify(['Patrol: hunt Bad Kids first · their replicants', 'Targets ›']), items.join(' | '));
  click(menu.querySelector('[data-item=patrol]'));
  const res = await until(() => d.querySelector('.dp-res [data-result="standing"]'));
  const set = H.sets.filter((s) => s.domain === 'combat_lists').pop() || {};
  check('…it is the Rival standing (one setting)', set.payload && set.payload.standing === 'rival' && set.payload.id === '0-9');
  check('…Patrol hunts them first: the live list leads with Bad Kids, Rekt Gang kept', H.hunt[0] === '0-9' && H.hunt.includes('0-12'), JSON.stringify(H.hunt));
  check('…no "only": the write sets no only-list and no rest lift', !JSON.stringify(H.sets).includes('only') && !JSON.stringify(H.sets).includes('skips_rest'));
  check('…the result reads Patrol hunts them first, nothing held', res && /Bad Kids set to Rival · Patrol hunts them first/.test(words(res)) && !/holding/.test(words(res)), words(res));
  // Targets › opens Military's Targets.
  const gone = [];
  w.Command.go = (r, t) => { gone.push([r, t]); };
  click(card(d, '0-12').querySelector('[data-act=target]'));
  const m2 = await until(() => d.querySelector('.dp-menu[role=menu]'));
  check('on a Rival with Patrol running, its Patrol item is the state, not an act', m2.querySelector('[data-item=patrol]').getAttribute('aria-disabled') === 'true');
  click(m2.querySelector('[data-item=targets]'));
  check('Targets › opens Military › Targets', gone.length && gone[0][0] === 'military' && gone[0][1] === 'targets', JSON.stringify(gone));
  w.close();
}

// ══════════════════════════════════════════════════════════════════════════
// D1:3/4 — a guild open: the between-us chart, the war account
// ══════════════════════════════════════════════════════════════════════════
console.log('— a guild open (D1:3, D1:4)');
{
  const { w, d } = await room('?fixture=guilds&diplomacy=1#/guild/diplomacy');
  const H = w.__HARNESS_DIP__;
  click(card(d, '0-12').querySelector('.dp-nmt'));
  const box = await until(() => d.querySelector('.dp-open[data-open="0-12"] .dp-acc .dp-pr') && d.querySelector('.dp-open .dp-chron'));
  check('Enter on a presence opens our own record of that guild', !!box && words(d.getElementById('dp-open-h')) === 'Rekt Gang · 0-12');
  const call = H.calls.filter((c) => c.guild === '0-12').pop() || {};
  check('the 14 d chart reads the pair rollup for that guild', call.window === '14d' && call.guild === '0-12', JSON.stringify(call));
  const head = d.querySelector('.dp-open .dp-hdp');
  check('the header: Rival guild since … · Patrol hunts them first · 14 members · 9 online', /^Rival guild since \w{3} \d+ · Patrol hunts them first · 14 members · 9 online$/.test(words(head.querySelector('.dp-standing'))), words(head.querySelector('.dp-standing')));
  const bar = [...head.querySelectorAll('[role=toolbar] > button')].map((b) => words(b));
  check('the bar: Target ▸ · Talk ▸ · Resume Patrol · Rekt Gang first ▸ · Standing ▾ · ⋯', JSON.stringify(bar) === JSON.stringify(['Target Rekt Gang ▸', 'Talk ▸', 'Resume Patrol · Rekt Gang first ▸', 'Standing ▾', '⋯']), bar.join(' | '));
  const rs = head.querySelector('[data-act=resume]');
  check('…Resume is described by its state: Patrol holding · on Resume, hunts their replicants first',
    words(d.getElementById(rs.getAttribute('aria-describedby'))) === 'Patrol holding · on Resume, hunts their replicants first');
  check('…Standing ▾ is named with the standing', head.querySelector('[data-act=standing]').getAttribute('aria-label') === 'Standing of Rekt Gang: Rival, menu');

  const ch = d.querySelector('.dp-between .v-ch');
  const svg = ch && ch.querySelector('svg[role=img]');
  check('the chart is one image named with every value', svg && /Ore taken: they took 410; we took 0\./.test(svg.getAttribute('aria-label'))
    && /Mining hours erased by fire: ~11 h 49 m of ours; 0 of theirs\./.test(svg.getAttribute('aria-label')), svg && svg.getAttribute('aria-label').slice(0, 220));
  const nr = d.querySelector('.dp-between [data-norecord]');
  check('the gap before the rollup\'s first day: `no record before …`', nr && /^no record before \w{3} \d+$/.test(words(nr)), words(nr));
  const gapRects = svg ? [...svg.querySelectorAll('rect')].filter((r) => /^url\(/.test(r.getAttribute('fill') || '') && r.getAttribute('x') === '44') : [];
  check('…drawn as V1\'s no-record dither from the chart\'s first slot', gapRects.length >= 2, String(gapRects.length));
  check('running sums break at a gap and go on from what was known', JSON.stringify(w.Diplomacy.running([null, null, 1, null, 2])) === '[null,null,1,null,3]'
    && JSON.stringify(w.Diplomacy.running([null, null])) === '[null,null]');
  const ro = d.getElementById('dp-between-ro');
  check('the readout row reads now: they took 410, we took 0 · ~11 h 49 m of ours', /now · \w{3} \d+ 07:13 · ore: they took 410, we took 0 · by fire: ~11 h 49 m of ours, 0 of theirs/.test(words(ro)), words(ro));
  ch.focus && ch.focus();
  for (let i = 0; i < 70; i++) key(ch, 'ArrowLeft');
  check('← to the first slot: `no record` (never 0)', /no record$/.test(words(ro)), words(ro));
  check('the ladder: 1h · 8h · 24h dim (kept in 6-hour slots) · 7d · 14d · 30d, 14d checked',
    [...d.querySelectorAll('.dp-between [data-rung]')].map((b) => b.getAttribute('data-rung') + (b.getAttribute('aria-disabled') === 'true' ? '-' : '') + (b.getAttribute('aria-checked') === 'true' ? '*' : '')).join(' ') === '1h- 8h- 24h- 7d 14d* 30d');
  const lanes = [...ch.querySelectorAll('.v-lab')].map(words);
  check('lanes: By us · On us · Hulls ours · Hulls theirs', ['Ore taken', 'Mining hours erased by fire', 'By us', 'On us', 'Hulls ours', 'Hulls theirs'].every((l) => lanes.includes(l)), lanes.join(' | '));

  const acc = (k) => d.querySelector('.dp-acc [data-row="' + k + '"]');
  check('By fire · 14 d', words(d.getElementById('dp-acc-h')) === 'By fire · 14 d');
  check('Ore taken: by us 0 · by them 410', /^Ore taken\s*0\s*410$/.test(words(acc('ore'))), words(acc('ore')));
  check('Mining hours erased: 0 · ~11 h 49 m, 7,210 blocks', /^Mining hours erased\s*7,210 blocks\s*0\s*~11 h 49 m$/.test(words(acc('hours'))), words(acc('hours')));
  check('Hulls destroyed: 1 · 3', /^Hulls destroyed\s*1\s*3$/.test(words(acc('hulls'))), words(acc('hulls')));
  check('Raids: 2 · landed 0 · 4 · landed 1', /^Raids\s*2 · landed 0\s*4 · landed 1$/.test(words(acc('raids'))), words(acc('raids')));
  check('Sector Blitz (while the contest runs): 1,000 · 2nd · 1,200 · 1st', /^Sector Blitz\s*1,000 · 2nd\s*1,200 · 1st$/.test(words(acc('contest'))) && acc('contest').getAttribute('data-ctx') === 'contest', words(acc('contest')));
  check('…each row an image named by both sides', acc('hulls').querySelector('[role=img]').getAttribute('aria-label') === 'Hulls destroyed: by us 1; by Rekt Gang 3');
  check('by their own acts: none either way', words(d.querySelector('.dp-acc .dp-own')) === 'by their own acts: none either way');
  check('no power row (nothing measures power knocked out)', !acc('power') && !/Power knocked out/.test(words(d.querySelector('.dp-acc'))));

  const reach = d.querySelector('.dp-reach');
  check('Their planets in reach · 2 · Targets ›', /^Their planets in reach · 2/.test(words(reach.querySelector('h2'))));
  check('Quillon carries Raid ▸ named for its target; resting Calder none', reach.querySelector('[data-planet="2-6604"] [data-act=raid]').getAttribute('aria-label') === 'Raid Quillon, 2-6604'
    && !reach.querySelector('[data-planet="2-5307"] [data-act=raid]') && /resting/.test(words(reach.querySelector('[data-planet="2-5307"]'))));
  const people = [...d.querySelectorAll('.dp-people [data-player]')].map((r) => r.getAttribute('data-player'));
  check('People you know: who a raid or a kill between us named', people.includes('1-2207') && people.includes('1-3366') && people.includes('1-2604'), people.join(','));
  const chron = d.querySelector('.dp-chron');
  check('the chronicle keeps only lines about them (whole ids)', /Kestrin raided 2-4410/.test(words(chron)) && !/Harvest wave/.test(words(chron)), words(chron).slice(0, 200));

  // 30d re-reads the rollup; Resume Patrol; Esc goes back.
  click(d.querySelector('.dp-between [data-rung="30d"]'));
  await until(() => H.calls.some((c) => c.guild === '0-12' && c.window === '30d') && d.querySelector('.dp-between [data-rung="30d"][aria-checked="true"]'));
  check('30d asks the rollup for 30 days', H.calls.some((c) => c.guild === '0-12' && c.window === '30d'));
  click(d.querySelector('.dp-open [data-act=resume]'));
  await until(() => H.resumed === 1 && d.querySelector('.dp-res [data-result="resume"]'));
  check('Resume Patrol resumes the held Order; its list restored, Rekt Gang first', H.resumed === 1 && H.hunt[0] === '0-12' && /Resumed Patrol · Rekt Gang first/.test(words(d.querySelector('.dp-res'))));
  await until(() => d.querySelector('.dp-open') && !d.querySelector('.dp-open [data-act=resume]'));
  check('…running, the header has no Resume and no holding line', !d.querySelector('.dp-open [data-act=resume]') && !d.querySelector('.dp-open .dp-held'));
  key(d.querySelector('.dp-open'), 'Escape');
  await until(() => d.querySelector('.dp-g4'));
  check('Esc goes back to the list', !!d.querySelector('.dp-g4'));
  w.close();
}

// ══════════════════════════════════════════════════════════════════════════
// The guild Dossier's verbs (verbs.js · dossier.js)
// ══════════════════════════════════════════════════════════════════════════
console.log('— the guild Dossier (Target · Trade · Talk · Standing)');
{
  const { w, d } = await room('?fixture=guilds&diplomacy=1#/guild/diplomacy');
  const H = w.__HARNESS_DIP__;
  const V = w.StructsVerbs;
  const b = V.bar('guild', { role: 'spectator' });
  check('the table: a guild not yours leads Target ▸ · Trade ▸ · Talk ▸ · Standing ▾', b.slots.map((e) => e.label + (e.mark ? ' ' + e.mark : '')).join(' · ') === 'Target ▸ · Trade ▸ · Talk ▸ · Standing ▾');
  check('…Join, Send, Map, Room, Ping under ⋯', b.more.map((e) => e.label).join(',') === 'Join,Send,Map,Room,Ping');
  check('…an officer\'s bar is unchanged', V.bar('guild', { role: 'officer' }).slots.map((e) => e.label).join(',') === 'Approve,Send,Map,Room');
  check('a player\'s Standing keeps its own (no ▾)', V.bar('player', { role: 'other' }).slots.filter((e) => e.key === 'standing').every((e) => !e.mark));
  const pane = d.getElementById('dossier-pane');
  w.Command.openDossier('guild', '0-9');
  await until(() => pane.getAttribute('data-dossier') === 'ready' && pane.getAttribute('data-id') === '0-9' && pane.querySelector('.vbar'));
  await tick(60);
  const words2 = [...pane.querySelectorAll('.vbar > .btn')].map(words);
  check('the Dossier bar: Target ▸ · Trade ▸ · Talk ▸ · Standing ▾, live', JSON.stringify(words2) === JSON.stringify(['Target ▸', 'Trade ▸', 'Talk ▸', 'Standing ▾'])
    && [...pane.querySelectorAll('.vbar > .btn')].every((x) => !x.classList.contains('na')), words2.join(' | '));
  check('vitals: vs us · 3 by us · 0 on us', [...pane.querySelectorAll('.dos-v [role=listitem]')].some((x) => words(x) === 'vs us · 3 by us · 0 on us'));
  check('Overview: Standing none', /Standing\s*none/.test(words(pane.querySelector('dl.kv'))), words(pane.querySelector('dl.kv')));
  click(pane.querySelector('.vbar [data-verb=standing]'));
  const menu = await until(() => pane.querySelector('.dp-menu[role=menu]'));
  check('Standing ▾ opens the menu in the Dossier', !!menu && menu.querySelectorAll('[role=menuitemradio]').length === 4);
  click(menu.querySelector('[data-item=ally]'));
  await until(() => pane.querySelector('.tk-res [data-result="standing"]') && pane.getAttribute('data-dossier') === 'ready');
  await until(() => /Standing\s*Ally · never picked/.test(words(pane.querySelector('dl.kv'))));
  const set = H.sets.filter((s) => s.domain === 'combat_lists').pop() || {};
  check('Ally writes the guild standing', set.payload && set.payload.id === '0-9' && set.payload.standing === 'ally');
  check('…the result sits under the vitals, with Undo', /Bad Kids set to Ally · Raid and Patrol never pick them · on our side only/.test(words(pane.querySelector('.tk-res')))
    && !!pane.querySelector('.tk-res [data-inverse="undo"]') && pane.querySelector('.dos-v').nextElementSibling === pane.querySelector('.tk-res'), words(pane.querySelector('.tk-res')));
  check('…and the Dossier re-read: Standing Ally · never picked', /Standing\s*Ally · never picked/.test(words(pane.querySelector('dl.kv'))));
  click(pane.querySelector('.vbar [data-verb=talk]'));
  await until(() => H.opened.length);
  check('Talk ▸ opens their room', H.opened.length === 1 && H.opened[0].subject === '0-9');
  w.close();
}

// ══════════════════════════════════════════════════════════════════════════
// A hostile guild name is text
// ══════════════════════════════════════════════════════════════════════════
console.log('— a hostile guild name');
{
  const { w, d, ok } = await room('?fixture=guilds&diplomacy=1&hostile=1#/guild/diplomacy');
  check('the room draws with a hostile name in the world', !!ok);
  const EVIL = '<img src=x onerror="window.__pwnDip=1">Bad Kids';
  const bk = card(d, '0-9');
  check('the card names it as its own words', words(bk.querySelector('.dp-nmt')).startsWith(EVIL), words(bk.querySelector('.dp-nmt')));
  check('…escaped in the markup', bk.querySelector('.dp-nmt').innerHTML.includes('&lt;img src=x onerror="window.__pwnDip=1"&gt;'));
  check('…its Target and Standing name it whole', words(bk.querySelector('[data-act=target]')).startsWith('Target ' + EVIL) && bk.querySelector('[data-act=standing]').getAttribute('aria-label') === 'Standing of ' + EVIL + ', menu');
  click(bk.querySelector('[data-act=standing]'));
  const menu = await until(() => d.querySelector('.dp-menu[role=menu]'));
  check('…the menu\'s name holds it whole', menu.getAttribute('aria-label') === 'Standing of ' + EVIL);
  click(menu.querySelector('[data-item=partner]'));
  await until(() => d.querySelector('.dp-res [data-result="standing"]'));
  check('…the result line says it as text', words(d.querySelector('.dp-res')).includes(EVIL + ' set to Partner'));
  w.Diplomacy.open('0-9');
  await until(() => d.querySelector('.dp-open[data-open="0-9"] .dp-chron'));
  check('…its own record heads with it as text', words(d.getElementById('dp-open-h')).startsWith(EVIL));
  w.Diplomacy.compare(['0-9', '0-12']);
  await until(() => d.querySelector('.dp-compare .dp-h2h'));
  check('…Compare names it in each image as text', (d.querySelector('.dp-h2h [data-row="ore_lost"] [role=img]').getAttribute('aria-label') || '').includes(EVIL));
  await tick(200);
  check('no element was made from a name', !host(d).querySelector('img[onerror], script, [onerror], [onmouseover]'));
  check('nothing hostile ran', w.__pwnDip === undefined, String(w.__pwnDip));
  w.close();
}

// ══════════════════════════════════════════════════════════════════════════
// Source guards
// ══════════════════════════════════════════════════════════════════════════
console.log('— source');
{
  const src = read('frontend/diplomacy.js');
  check('diplomacy.js never writes markup from a string', !/innerHTML\s*=|insertAdjacentHTML|outerHTML\s*=/.test(src.replace(/\/\/.*$/gm, '')));
  check('diplomacy.js never touches the rooms table', !/\bROOMS\b|\bSECTIONS\b/.test(src.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')));
  check('ids are matched whole (no indexOf on an id string)', !/str\(\w+\)\.indexOf\(gid\)|\.includes\(gid\)/.test(src));
  check('no var(--x, fallback)', !/var\(--[a-z0-9-]+\s*,/.test(read('frontend/diplomacy.css')));
  check('room-guilds draws the tab through Diplomacy.render', /Diplomacy\.render|Dp\.render/.test(read('frontend/room-guilds.js')) && !/Rivals & allies/.test(read('frontend/room-guilds.js')));
  check('command.html loads diplomacy.js and its css', /<script src="diplomacy\.js"><\/script>/.test(read('frontend/command.html')) && /href="diplomacy\.css"/.test(read('frontend/command.html')));
}

console.log(failures ? `\n${failures} FAILED` : '\nall ok');
process.exit(failures ? 1 : 0);
