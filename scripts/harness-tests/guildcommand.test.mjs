// r24 6E · Guild command (board C1 frames 1–5): the guild you serve opens on it.
//
//   bash scripts/make_harness.sh && node scripts/harness-tests/guildcommand.test.mjs
//
// `?fixture=guilds&command=1` (make_harness.sh's r24 6E block): Vesk · 1-195,
// rank 3 of Orbital Hydro 0-1, at 07:13; Grell raids Mirelle's 2-6377; 26 of
// the 40 run the app. Checks C1's words: the wall's counts, Rally ▸ (guild room
// and Mirelle only, never an object room; `26 members get it as Needs you`), the
// rally card's tally (members only; Can't unnamed), the Needs-you rows' doors
// (Raid ▸ is a claim; `taken by Pike`), Direct ▸, the War plan and Adopt
// (`Adopt 4 settings`), Ranks, the Log, and a hostile name drawn as text.
import { JSDOM } from 'jsdom';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const harness = resolve(repo, 'frontend', '_harness_command.html');
if (!existsSync(harness)) { console.error('missing frontend/_harness_command.html — run: bash scripts/make_harness.sh'); process.exit(2); }
if (!existsSync(resolve(repo, 'frontend', '_fixtures_guildcmd.js'))) { console.error('the harness has no r24 6E block — rerun: bash scripts/make_harness.sh'); process.exit(2); }
const src = (p) => readFileSync(resolve(repo, p), 'utf8');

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
const words = (n) => fold(n && n.textContent);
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
      const desc = Object.getOwnPropertyDescriptor(w.HTMLIFrameElement.prototype, 'src');
      Object.defineProperty(w.HTMLIFrameElement.prototype, 'src', { configurable: true, get: desc.get, set() {} });
      w.open = () => null;
    },
  });
}
const key = (el, k, o = {}) => el.dispatchEvent(new el.ownerDocument.defaultView.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, o)));
const click = (el) => el.dispatchEvent(new el.ownerDocument.defaultView.MouseEvent('click', { bubbles: true, cancelable: true }));
const eff = (t) => [...t.querySelectorAll('dl.eff > div')].map((x) => words(x.querySelector('dt')) + ': ' + words(x.querySelector('dd')));
async function openServed(w, d) {
  await until(() => w.RoomGuilds && w.GuildCommand && w.Command);
  w.RoomGuilds.open('0-1');
  return until(() => d.querySelector('[data-guild-command="0-1"] .gc-body[data-tab="members"] .gc-members'));
}
async function tab(w, d, k) {
  click(d.querySelector('[data-guild-command="0-1"] [data-gctab="' + k + '"]'));
  return until(() => d.querySelector('[data-guild-command="0-1"] .gc-body[data-tab="' + k + '"] .gc-main .pnl') && d.querySelector('[data-guild-command="0-1"] .gc-body[data-tab="' + k + '"]'));
}

// ══ C1:1 Members ═════════════════════════════════════════════════════════
console.log('— C1:1 · Members');
{
  const dom = await load('?fixture=guilds&command=1#/guild');
  const w = dom.window, d = w.document;
  const mem = await openServed(w, d);
  check('the guild you serve opens on Guild command, Members selected', !!mem);
  const tabs = [...d.querySelectorAll('[data-guild-command="0-1"] .gc-tabs [role=tab]')].map(words);
  check('its tabs: Overview · Members · Cluster · War plan · Ranks · Log', tabs.join(' · ') === 'Overview · Members · Cluster · War plan · Ranks · Log', tabs.join(' · '));
  check('Members · 40', words(mem.querySelector('h2')) === 'Members · 40', words(mem.querySelector('h2')));
  const lg = [...mem.querySelectorAll('.gc-legend li')].map(words).join(' · ');
  check('the legend counts the cells it draws: 13 in sync · 17 online only · 1 under attack · 2 dark · 7 offline', lg === '13 in sync · 17 online only · 1 under attack · 2 dark · 7 offline', lg);
  check('the totals as text: 31 online · 14 in sync (Fenwick is in sync but dark)', words(mem.querySelector('.gc-totals')) === '31 online · 14 in sync', words(mem.querySelector('.gc-totals')));
  const wall = mem.querySelector('.gc-wall');
  check('the wall is one image with one count for eye and ear', !!wall && wall.getAttribute('role') === 'img'
    && wall.getAttribute('aria-label') === '40 members: 31 online, of whom 14 in sync; 2 dark; 7 offline; 1 under attack, Mirelle', wall && wall.getAttribute('aria-label'));
  check('…one cell per member, in the kit\'s marks (rects only)', !!wall && wall.querySelectorAll('rect').length >= 40 && !wall.querySelector('circle, path'));
  const groups = [...mem.querySelectorAll('tbody:not([hidden]) tr.gc-grp th')].map(words);
  check('table groups: Needs the guild · 3, Officers · 5', groups.join(' | ') === 'Needs the guild · 3 | Officers · 5', groups.join(' | '));
  const heads = [...mem.querySelectorAll('thead th')].map(words).join(' · ');
  check('…heads Member · Rank · Now · Armada · Cluster, fixed layout', heads === 'Member · Rank · Now · Armada · Cluster' && mem.querySelector('table.gc-tbl') && /table-layout:fixed/.test(src('frontend/guild-command.css')), heads);
  const row = (id) => [...mem.querySelectorAll('tr[data-player="' + id + '"] td')].map(words);
  check('Mirelle: 101 · under attack ▸ Grell · 0 · own work', row('1-3371').join(' | ') === 'Mirelle · 1-3371 | 101 | under attack ▸ Grell | 0 | own work', row('1-3371').join(' | '));
  check('Fenwick: dark North Ring · 4 · 0 ready · guild · 0', row('1-208').join(' | ') === 'Fenwick · 1-208 | 5 | dark North Ring | 4 · 0 ready | guild · 0', row('1-208').join(' | '));
  check('Vesk: 412 · 140 ready · guild · 7', row('1-195').join(' | ') === 'Vesk · 1-195 | 3 | online | 412 · 140 ready | guild · 7', row('1-195').join(' | '));
  check('the Cluster column never says "me"', ![...mem.querySelectorAll('tbody td:last-child')].some((td) => /\bme\b/.test(words(td))));
  const fb = mem.querySelector('.gc-fold');
  check('the rest fold by rank: Members · 31 at rank 5 · Recruits · 4 at rank 101 ›', words(fb) === 'Members · 31 at rank 5 · Recruits · 4 at rank 101 ›' && fb.getAttribute('aria-expanded') === 'false', words(fb));
  const pane = d.querySelector('[data-guild-command="0-1"] .gc-pane');
  check('the Dossier opens on the member who needs the guild: Mirelle, Under attack', /^Dossier: Mirelle 1-3371$/.test(pane.getAttribute('aria-label') || '') && /Under attack/.test(words(pane)), pane.getAttribute('aria-label'));
  check('…Grell · 1-2788 raiding 2-6377; his home 2-5851', /Grell · 1-2788 raiding 2-6377/.test(words(pane.querySelector('.gc-raid'))) && /home 2-5851/.test(words(pane)), words(pane));
  const search = mem.querySelector('.gc-filters input'), selects = mem.querySelectorAll('.gc-filters select');
  const hiddenMember = mem.querySelector('tbody[data-group=Members] tr[data-player]');
  search.value = hiddenMember.dataset.player; search.dispatchEvent(new w.Event('input', { bubbles:true }));
  check('member search finds exact IDs inside the folded roster', mem.querySelectorAll('tr[data-player]:not([hidden])').length === 1 && !hiddenMember.hidden && mem.querySelector('.gc-fold').hidden);
  check('filtering retains the exact open member with a visibility explanation', pane.getAttribute('aria-label') === 'Dossier: Mirelle 1-3371' && /outside these filters/.test(words(mem.querySelector('.gc-filter-count'))));
  search.value = ''; search.dispatchEvent(new w.Event('input', { bubbles:true }));
  selects[0].value = 'dark'; selects[0].dispatchEvent(new w.Event('change', { bubbles:true }));
  check('state filter finds both dark members without changing guild totals', mem.querySelectorAll('tr[data-player]:not([hidden])').length === 2 && /40 members/.test(wall.getAttribute('aria-label')));
  selects[1].value = '101'; selects[1].dispatchEvent(new w.Event('change', { bubbles:true }));
  check('combined member filters expose zero matches honestly', /0 matching/.test(words(mem.querySelector('.gc-filter-count'))));
  selects[0].value = ''; selects[1].value = ''; selects[0].dispatchEvent(new w.Event('change', { bubbles:true }));
  const rb = pane.querySelector('[data-act="rally"]');
  check('…Rally ▸ (Vesk is rank 3; a rally needs rank 5 and better)', !!rb && words(rb) === 'Rally ▸' && rb.classList.contains('pri'));

  // ── C1:2 Rally ▸ ──
  console.log('— C1:2 · Rally ▸');
  click(rb);
  const t = await until(() => d.querySelector('section[data-ticket="rally"] [data-plan]') && d.querySelector('section[data-ticket="rally"]'));
  check('Rally ▸ opens one Ticket: Rally · Mirelle\'s 2-6377', !!t && words(t.querySelector('h2')) === 'Rally · Mirelle’s 2-6377', t && words(t.querySelector('h2')));
  const asks = [...t.querySelectorAll('.gc-ask label')].map(words);
  check('Ask for: Raid Grell\'s home · 2-5851 · Contribute · Watch, each described by what it adds', asks.length === 3 && /^Raid|^Grell’s home · 2-5851/.test(asks[0]) && /adds a Raid button: a claim on its one slot/.test(asks[0]) && /^Contribute/.test(asks[1]) && /^Watch/.test(asks[2]), asks.join(' | '));
  check('…each checkbox is described (aria-describedby)', [...t.querySelectorAll('.gc-ask input')].every((c) => c.getAttribute('aria-describedby') && d.getElementById(c.getAttribute('aria-describedby'))));
  check('Post in: Orbital Hydro · members only · always (a fixed line)', words(t.querySelector('.gc-fixed')) === 'Orbital Hydro · members only · always', words(t.querySelector('.gc-fixed')));
  check('…Direct · Mirelle, checked, also sends it to Mirelle directly', !!t.querySelector('input[data-direct]') && t.querySelector('input[data-direct]').checked && /Direct · Mirelle · also sends it to Mirelle directly/.test(words(t.querySelector('.gc-postin'))));
  check('…and never the planet\'s room: not the planet\'s room: public, Grell is in it', words(t.querySelector('.gc-never')) === 'not the planet’s room: public, Grell is in it');
  check('…no room picker at all (a rally never resolves an object room)', !t.querySelector('.pg-room, select[data-room], [data-room]'));
  const E = eff(t);
  check('Effect: 26 members get it as Needs you, rank 101 included, each with what they can do · 14 read it in the room',
    E.some((x) => x === 'Effect: 26 members get it as Needs you, rank 101 included, each with what they can do · 14 read it in the room'), E.join(' / '));
  check('Raid ▸ is a claim on 2-5851\'s one visitor slot', E.some((x) => /^Raid ▸: a claim: the first armada with a fleet ready takes 2-5851’s one visitor slot$/.test(x)), E.join(' / '));
  check('Signs as: none · posts as Vesk · rank 3 · posting a rally: rank 5 and better', E.includes('Signs as: none · posts as Vesk · rank 3 · posting a rally: rank 5 and better'), E.join(' / '));
  check('Signs: 2 posts · 0 signatures', E.includes('Signs: 2 posts · 0 signatures'), E.join(' / '));
  const plan = t.querySelector('[data-plan]');
  check('plan: Rally guild room, Mirelle · Enter', words(plan) === 'Rally guild room, Mirelle Enter' && plan.getAttribute('data-key') === 'enter', words(plan));
  const note = t.querySelector('input.gc-note');
  note.value = 'Grell on Mirelle. His home is open.';
  note.dispatchEvent(new w.Event('input', { bubbles: true }));
  key(note, 'Enter');
  const H = w.__HARNESS_GC__;
  await until(() => H.rallies.length === 1);
  const a = (H.rallies[0] || {}).args || {};
  check('Enter posts one rally: 2-6377, Mirelle, Grell\'s fleet and home, the three asks, Direct, the Note',
    a.planet === '2-6377' && a.member === '1-3371' && a.attacker === '1-2788' && a.fleet === '9-2788' && a.home === '2-5851'
    && (a.asks || []).join() === 'raid,contribute,watch' && a.direct === true && a.words === 'Grell on Mirelle. His home is open.', JSON.stringify(a));
  check('…it hands over no room: Rust posts to the guild room and her DM only', !('room' in a) && !('rooms' in a));
  const res = await until(() => d.querySelector('[data-guild-command="0-1"] .gc-res p.res'));
  check('✓ Rallied in Orbital Hydro and Mirelle directly · 07:13, with Undo (Remove for everyone)', !!res && /Rallied in Orbital Hydro and Mirelle directly/.test(words(res)) && words(res.querySelector('button[data-inverse="undo"]')) === 'Undo (Remove for everyone)', res && words(res));
  // Below the ladder (a rank-101 poster) Rally ▸ is dim and says the ladder.
  H.me = { player: '1-195', rank: 101, rights: { rally: false, direct: false, publish: false, set_ladder: false } };
  w.GuildCommand.state.sel = '1-3371';
  w.GuildCommand.page(d.querySelector('[data-guild-command="0-1"]'), '0-1', w.GuildCommand.state.o);
  const dim = await until(() => d.querySelector('[data-guild-command="0-1"] .gc-pane [data-act="rally"]'));
  check('a poster below the ladder: Rally ▸ is dim and says posting a rally: rank 5 and better', !!dim && dim.getAttribute('aria-disabled') === 'true' && /posting a rally: rank 5 and better/.test(words(dim.closest('.gc-pane'))), dim && words(dim.closest('.gc-pane')));
  click(dim);
  await tick(60);
  check('…and pressing it opens no Ticket', !d.querySelector('section[data-ticket="rally"]'));
  w.close();
}

// ══ C1:2c The rally card · tally (members only; Can't unnamed) ═══════════
console.log('— C1:2c · the rally card and its tally');
{
  const dom = await load('?fixture=guilds&command=1#/guild');
  const w = dom.window, d = w.document;
  await until(() => w.StructsPing && w.StructsPing.rallyCard);
  const m = { event_id: '$rally1', sender: '@1-195:h', sender_name: 'Vesk', player_id: '1-195', ts: Date.now(), self: true, kind: 'text', body: 'Rally · 2-6377, 2-5851 · Grell on Mirelle. His home is open.',
    reactions: [{ key: ':contributing:', count: 5, mine: true, who: ['Ilse', 'Quell', 'Hollis', 'Vesk', 'Grell'] }, { key: ':cant:', count: 2, mine: false, who: ['Orrin', 'Fenwick'] }],
    ping: { v: 1, kind: 'rally', raid: { planet: '2-6377', member: '1-3371', attacker: '1-2788', fleet: '9-2788' }, home: '2-5851', asks: ['raid', 'contribute', 'watch'], direct: true, note: 'Grell on Mirelle. <img src=x onerror="window.__pwnCard=1">' } };
  const card = w.StructsPing.card(m, { roomId: '!oh:h', render() {} });
  d.body.appendChild(card);
  await until(() => card.querySelector('[data-answer=":cant:"] .chat-reaction-count') && words(card.querySelector('[data-answer=":cant:"] .chat-reaction-count')));
  check('the card is a Rally article in the guild room (data-ping=rally)', card.getAttribute('data-ping') === 'rally' && card.getAttribute('role') === 'article' && words(card.querySelector('.chat-ping-kind')) === 'Rally');
  check('asks: Raid 2-5851 (a claim) · Contribute · Watch', words(card.querySelector('.chat-ping-asks')) === 'asks: Raid 2-5851 (a claim) · Contribute · Watch', words(card.querySelector('.chat-ping-asks')));
  const said = (k) => words(card.querySelector('[data-answer="' + k + '"] + .chat-ping-tally'));
  check('the tally counts members only: Contributing 4 so far: Hollis, Ilse, Quell, Vesk (Grell\'s reaction is not counted)', said(':contributing:') === '4 so far: Hollis, Ilse, Quell, Vesk' && !/Grell/.test(said(':contributing:')), said(':contributing:'));
  check('Can\'t is a count with no names: 2 so far', said(':cant:') === '2 so far', said(':cant:'));
  check('Defending and Raiding are posted by their acts: Mirelle; Pike, holds the slot', said(':defending:') === '1 so far: Mirelle, posted by the act' && said(':raiding:') === '1 so far: Pike, holds the slot, posted by the act', said(':defending:') + ' | ' + said(':raiding:'));
  const contrib = card.querySelector('[data-answer=":contributing:"]');
  check('Contributing and Can\'t are buttons named by their action, described by their tally', contrib.getAttribute('role') === 'button' && contrib.getAttribute('aria-label') === 'Answer Contributing' && contrib.getAttribute('aria-pressed') === 'true'
    && card.querySelector('[data-answer=":cant:"]').getAttribute('aria-label') === 'Answer Can’t' && !!d.getElementById(contrib.getAttribute('aria-describedby')));
  check('…Defending and Raiding are not buttons', !card.querySelector('[data-answer=":defending:"][role=button], [data-answer=":raiding:"][role=button]'));
  const tog = card.querySelector('.chat-ping-whobtn');
  click(tog);
  const who = [...card.querySelectorAll('.chat-ping-who li')].map(words);
  check('Who answered ▴ lists a count per answer and names only those who acted', tog.getAttribute('aria-expanded') === 'true'
    && who.join(' | ') === 'Defending 1 Mirelle | Raiding 1 Pike, holds the slot | Contributing 4 Hollis, Ilse, Quell, Vesk | Can’t 2', who.join(' | '));
  check('the Note is text, never markup', !card.querySelector('img[src="x"]') && !w.__pwnCard && /<img src=x/.test(words(card.querySelector('.chat-ping-note'))));
  click(card.querySelector('[data-answer=":cant:"]'));
  await until(() => w.__HARNESS_GC__.answers.length === 1);
  check('Answer Can\'t posts the :cant: reaction on this rally', JSON.stringify(w.__HARNESS_GC__.answers[0]) === JSON.stringify({ eventId: '$rally1', answer: ':cant:', on: true }), JSON.stringify(w.__HARNESS_GC__.answers));
  w.close();
}

// ══ C1:2m / 2h The rally as Needs you; Raid ▸ is a claim ═════════════════
console.log('— C1:2m · Needs you: Raid ▸ is a claim; taken by Pike');
for (const taken of [false, true]) {
  const dom = await load('?fixture=guilds&command=1' + (taken ? '&taken=1' : '') + '#/guild');
  const w = dom.window, d = w.document;
  await until(() => w.GuildCommand && w.FeedLine && w.StructsNeeds);
  const raids = [];
  w.War = Object.assign(w.War || {}, { raid: (o) => { raids.push(o); return null; } });
  const row = { key: 'rally:$rally1', kind: 'rally', room: 'military', subject: { kind: 'planet', id: '2-6377', label: 'Mirelle\'s 2-6377' },
    title: 'Rally · Mirelle\'s 2-6377', reason: 'Grell raiding · from Vesk · rank 3 · 07:13 · “Grell on Mirelle. His home is open.” · your Cluster, in sync, takes the hash ask by itself',
    plan: { label: 'Raid Grell · 2-5851 · claims the slot · your home opens', act: 'rally_claim', key: 'open',
      args: { guild: '0-1', room: '!oh:h', event_id: '$rally1', planet: '2-6377', home: '2-5851', attacker: '1-2788',
        doors: [{ label: 'Contribute', act: 'rally_answer', answer: ':contributing:', dim: 'once a raid is claimed' }, { label: 'Watch', act: 'map', planet: '2-6377' }, { label: 'Can\'t', act: 'rally_answer', answer: ':cant:', pressed: false }] } } };
  const n = w.FeedLine.need(row, {});
  d.body.appendChild(n);
  if (!taken) {
    const btns = [...n.querySelectorAll('.pg button')].map(words).filter((x) => x !== '⋯');
    check('Pike\'s row offers only what he can do: Raid Grell · 2-5851 ▸ · Contribute · Watch › · Can\'t', btns.join(' | ') === 'Raid Grell · 2-5851 · claims the slot · your home opens ▸ | Contribute | Watch › | Can\'t', btns.join(' | '));
    const c = n.querySelector('[data-door=":contributing:"]');
    check('…Contribute waits for a claim: dim, described "once a raid is claimed"', c.getAttribute('aria-disabled') === 'true' && words(d.getElementById(c.getAttribute('aria-describedby'))) === 'once a raid is claimed');
    check('…Can\'t is a toggle, not pressed', n.querySelector('[data-door=":cant:"]').getAttribute('aria-pressed') === 'false');
    check('…the row is counted in Military (room from Rust)', w.StructsNeeds.room(row) === 'military');
  }
  click(n.querySelector('[data-plan]'));
  await until(() => w.__HARNESS_GC__.claims.length === 1 && (taken ? words(n.querySelector('.gc-said')) : raids.length));
  if (!taken) {
    check('Raid ▸ claims the slot first (mcp_rally_claim on this rally), then opens his own Raid Ticket on 2-5851', w.__HARNESS_GC__.claims[0].eventId === '$rally1' && raids.length === 1 && raids[0].planet === '2-5851', JSON.stringify(raids));
    check('…and says so: Claimed · answered Raiding on the rally', words(n.querySelector('.gc-said')) === 'Claimed · answered Raiding on the rally', words(n.querySelector('.gc-said')));
  } else {
    check('first claim wins: a second claimer reads taken by Pike, and no Raid Ticket opens', words(n.querySelector('.gc-said')) === 'taken by Pike' && raids.length === 0, words(n.querySelector('.gc-said')));
    check('…the Raid button goes dim', n.querySelector('[data-plan]').getAttribute('aria-disabled') === 'true');
  }
  w.close();
}
{
  // Hollis (rank 101): the rally reaches him; the raid is taken; Contribute is his act.
  const dom = await load('?fixture=guilds&command=1#/guild');
  const w = dom.window, d = w.document;
  await until(() => w.GuildCommand && w.FeedLine);
  const row = { key: 'rally:$rally1', kind: 'rally', room: 'military', subject: { kind: 'planet', id: '2-6377' }, title: 'Rally · Mirelle\'s 2-6377', reason: 'Grell raiding · raid taken by Pike · from Vesk · 07:13',
    plan: { label: 'Contribute · hashes Pike\'s raid proof on 2-5851', act: 'rally_answer', key: 'open', args: { guild: '0-1', event_id: '$rally1', answer: ':contributing:', planet: '2-6377', home: '2-5851',
      doors: [{ label: 'Watch', act: 'map', planet: '2-6377' }, { label: 'Can\'t', act: 'rally_answer', answer: ':cant:' }] } } };
  const n = w.FeedLine.need(row, {});
  d.body.appendChild(n);
  check('Hollis (rank 101) gets the row: raid taken by Pike; Contribute hashes Pike\'s raid proof', /raid taken by Pike/.test(words(n)) && /Contribute · hashes Pike's raid proof on 2-5851/.test(words(n.querySelector('[data-plan]'))), words(n));
  click(n.querySelector('[data-plan]'));
  await until(() => w.__HARNESS_GC__.answers.length === 1);
  check('…Contribute posts Contributing', w.__HARNESS_GC__.answers[0].answer === ':contributing:');
  // The War plan row: Adopt 1 setting ▸ · Decline.
  const wp = { key: 'war-plan:0-1:3', kind: 'war_plan', room: 'military', subject: { kind: 'guild', id: '0-1', label: 'Orbital Hydro' }, title: 'War plan v3 · Orbital Hydro', reason: 'from Vesk · rank 3 · 07:13 · 1 of 5 settings applies to you',
    plan: { label: 'Adopt 1 setting', act: 'war_plan_adopt', key: 'open', args: { guild: '0-1', version: 3, event_id: '$w3', doors: [{ label: 'Decline', act: 'war_plan_decline' }] } } };
  const n2 = w.FeedLine.need(wp, {});
  d.body.appendChild(n2);
  check('War plan notice has one review action', /1 of 5 settings applies to you/.test(words(n2)) && [...n2.querySelectorAll('.pg button')].map(words).join(' | ') === 'Review plan ▸ | ⋯');
  const opened=[];
  Object.defineProperty(w.__HARNESS_FIXTURES__,'open_console_window',{configurable:true,value:args=>{opened.push(args.route);return {ok:true};}});
  click(n2.querySelector('[data-plan]'));
  await until(()=>opened.length);
  check('Review opens the exact plan in the replacement workspace',opened[0]==='guild/0-1/defence/plan/%24w3');
  check('Opening the plan sent no response',!w.__HARNESS_GC__.declined.length&&!w.__HARNESS_GC__.adopted.length);
  w.close();
}

// ══ C1:3 Cluster · 3t Direct ▸ ════════════════════════════════════════════
console.log('— C1:3 · Cluster priority; Direct ▸');
{
  const dom = await load('?fixture=guilds&command=1#/guild');
  const w = dom.window, d = w.document;
  await openServed(w, d);
  const body = await tab(w, d, 'cluster');
  const pr = body.querySelector('.gc-priority');
  check('Priority · 2 · 1 asked, members\' own mine and refine', words(pr.querySelector('h2')) === 'Priority · 2 · 1 asked' && /members’ own mine and refine/.test(words(pr.querySelector('.pnl-h'))), words(pr.querySelector('.pnl-h')));
  const items = [...pr.querySelectorAll('.gc-prio li')].map(words);
  check('1 Refine · Hollis · 180 ore … set by Ilse; 2 Mine · Tobin … set by Vesk; asked: Refine · Pike · 880 ore', /^1 Refine · Hollis · 180 ore · their own · set by Ilse/.test(items[0]) && /^2 Mine · Tobin · their own · set by Vesk/.test(items[1]) && /^Refine · Pike · 880 ore · asked/.test(items[2]), items.join(' | '));
  check('Synchronized · 14', words(body.querySelector('.gc-sync h2')) === 'Synchronized · 14');
  const dir = pr.querySelector('[data-act="direct"]');
  check('Direct Pike\'s refine first ▸ (Vesk may direct: rank 3)', words(dir) === 'Direct Pike’s refine first ▸', words(dir));
  click(dir);
  const t = await until(() => d.querySelector('section[data-ticket="direct"] [data-plan]') && d.querySelector('section[data-ticket="direct"]'));
  check('Direct the Cluster: Put first opens on Pike\'s 880 ore', !!t && words(t.querySelector('h2')) === 'Direct the Cluster' && /Refine · Pike · 880 ore · asked/.test(words(t.querySelector('.gc-put option:checked'))));
  const until3 = [...t.querySelectorAll('.gc-until [role=radio]')];
  check('Until: a stacked radiogroup of 3, one checked, one Tab stop', until3.length === 3 && until3.filter((r) => r.getAttribute('aria-checked') === 'true').length === 1 && until3.filter((r) => r.tabIndex === 0).length === 1 && /until I change it/.test(words(until3[2])) && !/refined/.test(words(t.querySelector('.gc-until'))));
  const E = eff(t);
  check('Effect: from the next round (60 blocks): Pike\'s refine leads the order · own work still comes first', E.some((x) => /^Effect: from the next round \(60 blocks\): Pike’s refine leads the order · .* · own work still comes first$/.test(x)), E.join(' / '));
  check('Order after: 1 Refine · Pike … 2 Refine · Hollis … 3 Mine · Tobin', E.some((x) => /^Order after: 1 Refine · Pike · 880 ore · 2 Refine · Hollis · 180 ore · 3 Mine · Tobin$/.test(x)), E.join(' / '));
  check('Signs as: none · posts as Vesk · rank 3 · directing the Cluster: rank 3 and better; Signs: 1 post · 0 signatures', E.includes('Signs as: none · posts as Vesk · rank 3 · directing the Cluster: rank 3 and better') && E.includes('Signs: 1 post · 0 signatures'), E.join(' / '));
  key(t.querySelector('[data-plan]'), 'Enter');
  await until(() => w.__HARNESS_GC__.priority.length === 1);
  const p = (w.__HARNESS_GC__.priority[0] || {}).item || {};
  check('Enter posts the priority: Pike\'s own refine first', p.task === 'refine' && p.player === '1-640' && p.ore === 880, JSON.stringify(w.__HARNESS_GC__.priority[0]));
  w.close();
}

// ══ r24 G11 · your replicants' work for the guild (C1 item 10) ═══════════
console.log('— G11 · your replicants\' work');
{
  const dom = await load('?fixture=guilds&command=1#/guild');
  const w = dom.window, d = w.document;
  await openServed(w, d);
  const body = await tab(w, d, 'cluster');
  const rw = await until(() => body.querySelector('.gc-repwork tbody tr') && body.querySelector('.gc-repwork'));
  check('Your replicants\' work · 23 · 2,990 ore waiting to refine', !!rw && words(rw.querySelector('h2')) === 'Your replicants’ work · 23' && /2,990 ore waiting to refine/.test(words(rw.querySelector('.pnl-h'))), rw && words(rw.querySelector('.pnl-h')));
  const rows = [...rw.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map(words).join(' | '));
  check('most ore first: Vant-21 1,920 own work · Kade-17 640 open · Tollan-3 430 not read (never a guessed state)', rows[0] === 'Vant-21 · 1-3410 | 1,920 | own work' && rows[1] === 'Kade-17 · 1-3411 | 640 | open to the guild' && rows[2] === 'Tollan-3 · 1-3412 | 430 | not read', rows.join(' / '));
  check('…and the 20 shown say how many more hold less', /the 3 holding most · 20 more hold less/.test(words(rw)));
  const ob = rw.querySelector('[data-act="repwork-open"]');
  check('Open 1 to the guild ▸ (only the one read shut) and Close 1 ▸', words(ob) === 'Open 1 to the guild ▸' && words(rw.querySelector('[data-act="repwork-close"]')) === 'Close 1 ▸');
  click(ob);
  const t = await until(() => d.querySelector('section[data-ticket="replicant_work"] [data-plan]') && d.querySelector('section[data-ticket="replicant_work"]'));
  const E = eff(t);
  check('the Ticket: helpers may grind and submit their mine and refine · 1,920 ore; Billed to you; Signs 1 grant · 1 signature', E.some((x) => /^Effect: helpers in .* may grind and submit these replicants’ mine and refine · 1,920 ore waiting$/.test(x)) && E.some((x) => /^Billed: a helper’s proof on them is billed to you/.test(x)) && E.includes('Signs: 1 grant · 1 signature') && E.includes('Signs as: each replicant, for itself'), E.join(' / '));
  // Close undoes it, so the key is Enter (§5c Keys: an act with an Undo).
  key(t.querySelector('[data-plan]'), 'Enter');
  await until(() => w.__HARNESS_GC__.repCalls.length === 1);
  check('Enter opens Vant-21 (mcp_replicant_work_open)', JSON.stringify(w.__HARNESS_GC__.repCalls[0]) === JSON.stringify({ open: true, players: ['1-3410'] }), JSON.stringify(w.__HARNESS_GC__.repCalls));
  const after = await until(() => { const r = d.querySelector('.gc-repwork tbody tr[data-rep="1-3410"]'); return r && /open to the guild/.test(words(r)) ? r : null; });
  check('…the panel re-reads: Vant-21 open to the guild', !!after);
  const res = await until(() => [...d.querySelectorAll('[role="status"]')].find((x) => /Opened 1 of 1 replicant’s work/.test(words(x))));
  check('…result: Opened 1 of 1 replicant\'s work, with Undo', !!res);
  w.close();
}

// ══ C1:4 War plan · 4a Adopt ══════════════════════════════════════════════
console.log('— C1:4 · War plan v3; 4a · Adopt 4 settings');
{
  const dom = await load('?fixture=guilds&command=1#/guild');
  const w = dom.window, d = w.document;
  await openServed(w, d);
  const body = await tab(w, d, 'warplan');
  const plan = body.querySelector('.gc-plan');
  check('War plan · v3 draft', words(plan.querySelector('h2')) === 'War plan · v3 draft');
  check('…its versions: v2 by Ilse · … · v1 by Corvane · …', /^v2 by Ilse · .* · v1 by Corvane · /.test(words(plan.querySelector('.pnl-h .hint'))), words(plan.querySelector('.pnl-h .hint')));
  const lines = [...plan.querySelectorAll('.gc-lines li')].map(words);
  check('five lines, each its loop then its words; Rival + Patrol hunts them first is one line', lines.length === 5 && lines[0] === 'Patrol Rekt Gang 0-12 · Rival · Patrol hunts them first · their replicants' && lines[1] === 'Raid · Patrol Lumen Accord 0-21 · Partner · never picked', lines.join(' | '));
  check('…Grell\'s line is new in v3', /^Raid Grell 1-2788 · Rival until \w+ \d+ · Raid takes Rivals first new in v3$/.test(lines[2]) && plan.querySelectorAll('.gc-new').length === 1, lines[2]);
  check('your standings now: Rivals 3 · 1 guild (Rekt Gang) · 2 players (Kestrin, Vell) · Partners 1', words(plan.querySelector('.gc-stand')) === 'your standings now: Rivals 3 · 1 guild (Rekt Gang) · 2 players (Kestrin, Vell) · Partners 1');
  check('v2: 17 posted “adopted v2” in the guild room · 3 declined · 6 no answer · of 26 · 14 read it in the room', words(plan.querySelector('.gc-reach')) === 'v2: 17 posted “adopted v2” in the guild room · 3 declined · 6 no answer · of 26 · 14 read it in the room', words(plan.querySelector('.gc-reach')));
  const pub = await until(() => body.querySelector('section[data-ticket="publish"] [data-plan]') && body.querySelector('section[data-ticket="publish"]'));
  check('Publish War plan v3 sits in the pane beside the plan', !!pub && words(pub.querySelector('h2')) === 'Publish War plan v3' && !!pub.closest('.gc-pane'));
  const E = eff(pub);
  check('Changes: + Grell 1-2788 · Rival until … · Raid takes Rivals first', E.some((x) => /^Changes: \+ Grell 1-2788 · Rival until \w+ \d+ · Raid takes Rivals first$/.test(x)), E.join(' / '));
  check('To: Orbital Hydro · guild room · members only; Effect: 26 members get v3 as Needs you · 14 read it in the room · nothing changes in an armada until its owner adopts',
    E.includes('To: Orbital Hydro · guild room · members only') && E.some((x) => /^Effect: 26 members get v3 as Needs you · 14 read it in the room · nothing changes in an armada until its owner adopts/.test(x)), E.join(' / '));
  check('Signs as: none · posts as Vesk · rank 3 · publishing: rank 3 and better; plan Publish v3 · guild room · Enter', E.includes('Signs as: none · posts as Vesk · rank 3 · publishing: rank 3 and better') && words(pub.querySelector('[data-plan]')) === 'Publish v3 · guild room Enter', words(pub.querySelector('[data-plan]')));
  key(pub.querySelector('[data-plan]'), 'Enter');
  await until(() => w.__HARNESS_GC__.published.length === 1);
  const lp = (w.__HARNESS_GC__.published[0] || {}).lines || [];
  check('Enter publishes the five lines as frames (Grell\'s a player_rival with an expiry)', lp.length === 5 && lp[2].kind === 'player_rival' && lp[2].player === '1-2788' && lp[2].until_ms > 0, JSON.stringify(lp[2]));
  // 4a: Pike's view.
  const host = d.createElement('div');
  d.body.appendChild(host);
  await w.GuildCommand.adopt(host, 3, { host: host, slot: host });
  const a = await until(() => host.querySelector('section[data-ticket="adopt"] [data-plan]') && host.querySelector('section[data-ticket="adopt"]'));
  check('Adopt opens War plan v3 · Orbital Hydro, from Vesk', !!a && /^War plan v3 · /.test(words(a.querySelector('h2'))) && /from Vesk/.test(words(a)));
  const boxes = [...a.querySelectorAll('.gc-adopt input[type=checkbox]')];
  check('each line a checkbox described by what it changes; the floor he already has is dimmed', boxes.length === 5 && boxes.filter((b) => b.disabled).length === 1
    && words(d.getElementById(boxes[3].getAttribute('aria-describedby'))) === 'already yours: 1,000' && words(d.getElementById(boxes[4].getAttribute('aria-describedby'))) === 'Cluster work: 100% → 30% spare');
  check('Adopt 4 settings (Effect: changes 4 settings from War plan v3; Signs: none · your own settings)', words(a.querySelector('[data-plan]')) === 'Adopt 4 settings Enter' && eff(a).includes('Effect: changes 4 settings from War plan v3') && eff(a).includes('Signs: none · your own settings'), words(a.querySelector('[data-plan]')) + ' / ' + eff(a).join(' / '));
  check('…the arrow inside an English phrase sits in a bdi (RTL keeps its sense)', !!a.querySelector('.gc-adopt bdi.gc-words'));
  key(a.querySelector('[data-plan]'), 'Enter');
  await until(() => w.__HARNESS_GC__.adopted.length === 1);
  check('Enter adopts the four lines that change his settings, as one act', JSON.stringify(w.__HARNESS_GC__.adopted[0]) === JSON.stringify({ version: 3, lines: [0, 1, 2, 4] }), JSON.stringify(w.__HARNESS_GC__.adopted[0]));
  w.close();
}

// ══ C1:5 Ranks · Log ═════════════════════════════════════════════════════
console.log('— C1:5 · Ranks; the Log');
{
  const dom = await load('?fixture=guilds&command=1#/guild');
  const w = dom.window, d = w.document;
  await openServed(w, d);
  const body = await tab(w, d, 'ranks');
  const r = body.querySelector('.gc-rights');
  check('Ranks and what they can do · rank 1 leads · 101 is new · buy rank off', words(r.querySelector('h2')) === 'Ranks and what they can do' && words(r.querySelector('.pnl-h .hint')) === 'rank 1 leads · 101 is new · buy rank off', words(r.querySelector('.pnl-h')));
  const heads = [...r.querySelectorAll('thead th')].map((th) => th.getAttribute('abbr')).filter(Boolean);
  check('one column per rank (abbr Rank n): 1, 2, 3, 5, 101', heads.join() === 'Rank 1,Rank 2,Rank 3,Rank 5,Rank 101', heads.join());
  const rowOf = (w0) => { const tr = [...r.querySelectorAll('tbody tr')].find((x) => words(x.querySelector('th')) === w0); return tr ? [...tr.querySelectorAll('td')].map(words).join(' ') : ''; };
  check('Post a rally: yes yes yes yes no (rank gates posting; 101 still receives)', rowOf('Post a rally') === 'yes yes yes yes no', rowOf('Post a rally'));
  check('Direct the Cluster / Publish the War plan: yes yes yes no no', rowOf('Direct the Cluster') === 'yes yes yes no no' && rowOf('Publish the War plan') === 'yes yes yes no no', rowOf('Direct the Cluster'));
  check('Set the ladder, Mint, Set ranks: Corvane\'s only', rowOf('Set the ladder') === 'yes no no no no' && rowOf('Mint') === 'yes no no no no' && rowOf('Set ranks') === 'yes no no no no');
  check('Send from the treasury / Admit members at rank 3 and better (the chain\'s rank grant)', rowOf('Send from the treasury') === 'yes yes yes no no' && rowOf('Admit members') === 'yes yes yes no no', rowOf('Send from the treasury'));
  check('cells are words, never glyphs with aria-labels', ![...r.querySelectorAll('td')].some((td) => td.hasAttribute('aria-label')));
  const log = await tab(w, d, 'log');
  const lrows = [...log.querySelectorAll('.gc-loglist li')].map(words);
  check('the Log: the guild\'s acts, newest first; it scrolls (role=log, focusable)', lrows.length === 3 && /Vesk published War plan v3$/.test(lrows[0]) && /Ilse published War plan v2$/.test(lrows[2])
    && log.querySelector('.gc-loglist').getAttribute('role') === 'log' && log.querySelector('.gc-loglist').tabIndex === 0, lrows.join(' | '));
  w.close();
}

// ══ Hostile names; source guards ═════════════════════════════════════════
console.log('— hostile names; sources');
{
  const dom = await load('?fixture=guilds&command=1&hostile=1#/guild');
  const w = dom.window, d = w.document;
  const mem = await openServed(w, d);
  click(mem.querySelector('.gc-fold'));
  const row = await until(() => d.querySelector('[data-guild-command="0-1"] tr[data-player="1-4400"]'));
  check('a hostile member name is drawn as text', !!row && /<img src=x onerror=/.test(words(row)) && !d.querySelector('[data-guild-command="0-1"] img[src="x"]') && !w.__pwnGC, row && words(row));
  w.close();
}
{
  const gc = src('frontend/guild-command.js');
  check('guild-command.js builds with textContent (no innerHTML)', !/innerHTML/.test(gc));
  check('…writes no room ROOMS/SECTIONS (command.js owns routes)', !/\bROOMS\b|\bSECTIONS\b/.test(gc));
  check('…no var(--x, #fallback) and no raw colour in its CSS', !/var\(--[a-z0-9-]+,/.test(src('frontend/guild-command.css')) && !/#[0-9a-f]{3,6}\b/i.test(src('frontend/guild-command.css')));
  check('command.js moves #/guild/command to Your guilds (5X: routes live in ROOMS)', /'guild\/command': 'guild\/yours'/.test(src('frontend/command.js')));
  const rs = src('src-tauri/src/matrix/ping.rs');
  check('ping.rs: a rally refuses an object room', /a rally never posts in an object room/.test(rs) && /fn rally_rooms/.test(rs));
  const gr = src('src-tauri/src/mcp/guild_command.rs');
  { // Adopt's writes run inside order_revisions::without_revision, so the Orders
    // observer never records them as a second YOU/AGENT doctrine version.
    const body = gr.slice(gr.indexOf('pub fn apply_adopt('), gr.indexOf('fn doctrine_version(') > gr.indexOf('pub fn apply_adopt(') ? gr.length : gr.length);
    const fn = body.slice(0, body.indexOf('\n}\n') + 3);
    check('Adopt writes inside without_revision (one version, never a second revision)', /order_revisions::without_revision\(/.test(fn) && fn.indexOf('without_revision(') < fn.indexOf('auto_raid::set(') && fn.indexOf('crew_work::set(') < fn.indexOf('doctrine_version(&words'));
  }
  check('guild_command.rs: Adopt saves ONE doctrine version, by GUILD, through 6D\'s record_version', (gr.match(/doctrine_versions::record_version\(/g) || []).length === 1 && /Source::guild\(/.test(gr) && !/PENDING 6D/.test(gr));
}

console.log(failures ? '\n' + failures + ' FAILED' : '\nall ok');
process.exit(failures ? 1 : 0);
