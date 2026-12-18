// Simulator challenges in Comms, and Comms in the simulator.
//
//   node scripts/harness-tests/simchat.test.mjs
//
// 1. Rust and the simulator agree on the rules revision a ladder groups by.
// 2. The challenge card (frontend/simcard.js): row, card, result row, the
//    battle in miniature, in every state the canvas named.
// 3. The timeline wiring (frontend/chat-sim.js): a challenge's thread folds
//    into its card; only a run that took first place reaches the room.
// 4. The simulator window (simulator.html + simulator.js + simulator-social.js)
//    against a stub Tauri: the real map's frame between two SUI panels — what
//    it is served and what is heard from it — setup, battle, pause, pop-out,
//    debrief; a challenge opens locked with its panel, a best posts itself
//    into the thread, a battle addressed to a player is sent to them, Post
//    to… lists rooms and posts by codes alone, Play live opens a match with a
//    player or in a room, a live battle from both seats (a draw offered and
//    agreed), and raid mode on a planet as it stands.
import { JSDOM, ResourceLoader } from 'jsdom';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(resolve(repo, p), 'utf8');
let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ok ' : 'FAIL ') + name + (ok || detail == null ? '' : ' — ' + detail));
  if (!ok) failures++;
}
const text = (n) => (n ? n.textContent.replace(/\s+/g, ' ').trim() : '');
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

/* ── 1. One rules revision ─────────────────────────────────────────────── */
{
  console.log('\n— the rules revision');
  const rs = /pub const RULES_REVISION: u8 = (\d+);/.exec(read('src-tauri/src/matrix/sim.rs'));
  const js = /var RULES_REVISION = (\d+);/.exec(read('frontend/simcode.js'));
  check('matrix/sim.rs and simcode.js rank on the same rules revision', rs && js && rs[1] === js[1], (rs && rs[1]) + ' vs ' + (js && js[1]));
  check('…and post the same site', /pub const SITE: &str = "https:\/\/structs\.app\/sim\/";/.test(read('src-tauri/src/matrix/sim.rs'))
    && /var BASE = 'https:\/\/structs\.app\/sim\/';/.test(read('frontend/simcode.js')));
}

/* ── 2. The card ───────────────────────────────────────────────────────── */
const dom = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only' });
const w = dom.window;
for (const f of ['pfp.js', 'playercard.js', 'guildcard.js', 'structs-cards.js', 'simcode.js', 'simulator-types.js', 'battle-art.js', 'simcard.js', 'chatrow.js', 'chat-sim.js']) w.eval(read('frontend/' + f));
const Card = w.StructsSimCard, Code = w.StructsSimCode;

// A Difficult 9 v 9 on "spearpoint", as the simulator lays one out.
const fleetTypes = Object.fromEntries(w.SimulatorTypes.types.map((t) => [t.type, t.id]));
function unit(side, type, ambit, slot, protects = null) {
  const cmd = type === 'Command Ship';
  return { id: side + '-' + (cmd ? 'cmd' : ambit + '-' + slot), side, type: fleetTypes[type], ambit, slot: cmd ? 0 : slot, protects };
}
const units = [];
for (const side of ['player', 'computer']) {
  units.push(unit(side, 'Command Ship', 'land', 0));
  units.push(unit(side, 'Battleship', 'space', 0, side + '-cmd'), unit(side, 'Starfighter', 'space', 1));
  units.push(unit(side, 'Pursuit Fighter', 'air', 0), unit(side, 'Stealth Bomber', 'air', 1));
  units.push(unit(side, 'Mobile Artillery', 'land', 0), unit(side, 'Tank', 'land', 1));
  units.push(unit(side, 'Cruiser', 'water', 0), unit(side, 'Destroyer', 'water', 1));
}
const config = { version: 3, seed: 'spearpoint', difficulty: 'difficult', blockMs: 2000, charge: { player: 9, computer: 9 }, units };
const battle = Code.encode(config);
const result = (winner, lost, blocks, seconds) => Code.encodeResult({ winner, blocks, seconds, stats: { player: { lost, attacks: 20 }, computer: { lost: 5 } } });
const outcome = (verdict, winner, time, lost) => ({ verdict, winner, time, lost, fielded: 9, blocks: 76, current: true, revision: 1 });
const frame = { v: 1, kind: 'challenge', battle, name: 'Spearpoint', difficulty: 'difficult', block_ms: 2000, units: [9, 9], link: 'https://structs.app/sim/' + battle };
const me = '@1-1:h';
const entry = (rank, sender, name, o) => ({ rank, sender, name, player_id: sender.slice(1, sender.indexOf(':')), outcome: o, result: 'x' });

{
  console.log('\n— the battle in miniature');
  const b = Card.board(battle);
  const bands = b ? b.querySelectorAll('.chl-band') : [];
  check('four bands, space to water', bands.length === 4 && ['space', 'air', 'land', 'water'].every((a, i) => bands[i].classList.contains('chl-' + a)));
  check('…each: command column, four slots, the ambit, four slots, command column', [...bands].every((n) => n.querySelectorAll('.chl-cell').length === 10 && n.querySelector('.chl-amb')));
  check('…eighteen structs drawn, both command ships on land', b.querySelectorAll('.chl-cell.chl-full').length === 18
    && bands[2].querySelectorAll('.chl-cell.chl-full').length === 6);
  check('…from the game\'s own struct art', [...b.querySelectorAll('img.chl-art')].every((i) => /^img\/structs\/[a-z-]+\/[a-z-]+-struct-base\.png$/.test(i.getAttribute('src'))));
  check('…defenders carry the defending mark', b.querySelectorAll('.sui-icon-defending').length === 2);
  check('…and a code that is not a battle draws nothing', Card.board('nonsense') === null);
}

{
  console.log('\n— the row, in every state');
  const open = Card.row({ frame, me });
  check('unplayed: name, difficulty badge, "9 v 9 · unplayed", live stripe', text(open.querySelector('.pc-nm')) === 'Spearpoint'
    && text(open.querySelector('.sui-badge')) === 'Difficult' && /9 v 9 · unplayed/.test(text(open.querySelector('.pc-id'))) && open.classList.contains('sc-live'));
  check('…no battle code anywhere a person reads', !text(open).includes(battle));

  const played = { frame, me, ladder: [entry(1, '@1-9:h', 'T.Xue', outcome('Victory', 'player', '02:41', 1)), entry(2, '@1-61:h', 'JPEG', outcome('Victory', 'player', '03:14', 2))] };
  const row = Card.row(played, { onPlay: () => {}, onMore: () => {} });
  check('played: "4 played · best" and the best time as the reading', /2 played · best T.Xue/.test(text(row.querySelector('.pc-id'))) && text(row.querySelector('.pc-res')) === '02:41');
  check('…one verb (Play) and the menu', [...row.querySelectorAll('.pc-act')].map((a) => a.title).join(',') === 'Play Spearpoint,More');

  const forYou = Card.row({ frame: Object.assign({}, frame, { to: [me], outcome: outcome('Victory', 'player', '02:55', 2) }), me, author: { name: 'Marklifer', self: false } });
  check('addressed to you: For you, from whom, the time to beat', Card.state({ frame: Object.assign({}, frame, { to: [me] }), me, author: { self: false } }) === 'for-you'
    && text(forYou.querySelector('.sui-badge')) === 'For you' && /from Marklifer · to beat 02:55/.test(text(forYou.querySelector('.pc-id'))) && forYou.classList.contains('sc-warn'));

  const mine = { frame, me, ladder: [entry(1, me, 'Marklifer', outcome('Victory', 'player', '02:31', 1)), entry(2, '@1-9:h', 'T.Xue', outcome('Victory', 'player', '02:41', 1))] };
  check('holding first: Your best, "1st of 2"', Card.state(mine) === 'best' && /1st of 2/.test(text(Card.row(mine).querySelector('.pc-id')))
    && text(Card.row(mine).querySelector('.sui-badge')) === 'Your best');
  const beaten = Object.assign({}, played, { beaten: true, ladder: played.ladder.concat([entry(3, me, 'Marklifer', outcome('Victory', 'player', '03:30', 3))]) });
  check('knocked off: Beaten, theirs against yours, red stripe', Card.state(beaten) === 'beaten' && /T.Xue 02:41 · you 03:30/.test(text(Card.row(beaten).querySelector('.pc-id'))) && Card.row(beaten).classList.contains('sc-bad'));

  const shared = Card.resultRow({ frame: Object.assign({}, frame, { kind: 'result', outcome: outcome('Defeat', 'computer', '05:02', 9) }), author: { name: 'Korrin' } });
  check('a shared result leads with the verdict, the battle as its badge', text(shared.querySelector('.pc-nm')) === 'Defeat' && text(shared.querySelector('.sui-badge')) === 'Spearpoint'
    && /05:02 · lost 9 of 9 · 76 blocks · Korrin/.test(text(shared.querySelector('.pc-id'))) && shared.classList.contains('sc-bad'));
}

{
  console.log('\n— the card');
  let played = 0, replies = 0;
  const view = { frame, me, author: { name: 'JPEG', self: false }, reply_count: 3, replies: [{ name: 'Netlag', body: 'the cruiser block on 49 is the whole fight' }],
    ladder: [entry(1, '@1-9:h', 'T.Xue', outcome('Victory', 'player', '02:41', 1)), entry(2, me, 'Marklifer', outcome('Victory', 'player', '02:55', 2)), entry(3, '@1-1031:h', 'Korrin', outcome('Defeat', 'computer', '05:02', 9))] };
  const c = Card.card(view, { onPlay: () => played++, onReplies: () => replies++, onCopy: () => {}, onMore: () => {}, onCollapse: () => {} });
  check('the planet-card frame: name, who and how, no battle code', c.classList.contains('sui-planet-card') && text(c.querySelector('.pc-nm')) === 'Spearpoint'
    && /JPEG · 9 v 9 · 2 s blocks/.test(text(c.querySelector('.pc-id'))) && !text(c).includes(battle));
  const stats = [...c.querySelectorAll('.chl-stat')].map((n) => text(n.querySelector('.chl-stat-v')) + ' ' + text(n.querySelector('.chl-stat-l'))).join(' · ');
  check('…the miniature, the tallies, the ladder', c.querySelector('.chl-board') && stats === '3 Played · 2 Won · 02:41 Best' && c.querySelectorAll('.chl-run').length === 3, stats);
  check('…you are marked on the ladder', c.querySelector('.chl-run.chl-me') && /Marklifer/.test(text(c.querySelector('.chl-run.chl-me'))));
  check('…the thread in one line', text(c.querySelector('.chl-replies')) === '3 replies' && /^Netlag the cruiser block/.test(text(c.querySelector('.chl-said'))));
  c.querySelector('.chl-play').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  c.querySelector('.chl-replies').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  check('…Play and the replies are wired', played === 1 && replies === 1);
  check('…doors: copy, more, collapse', [...c.querySelectorAll('.pc-act')].map((a) => a.title).join(',') === 'Copy link,More,Collapse');
}

/* ── 3. The timeline ───────────────────────────────────────────────────── */
{
  console.log('\n— the timeline');
  const S = { view: 'room', roomId: '!r:h', guildId: '0-1', profile: { user_id: me }, messages: [] };
  const asked = [];
  const sim = w.ChatSim({
    el: (tag, cls, t) => { const e = w.document.createElement(tag); if (cls) e.className = cls; if (t != null) e.textContent = t; return e; },
    icon: (name, size) => { const i = w.document.createElement('i'); i.className = 'sui-icon ' + (size || 'sui-icon-md') + ' ' + name; return i; },
    invoke: (cmd, args) => { asked.push([cmd, args]); return Promise.resolve(null); },
    render: () => {}, serverIdOf: (m) => m.event_id, S, Chat: {},
  });
  const root = { event_id: '$root', sender: '@1-61:h', sender_name: 'JPEG', body: 'Spearpoint · Difficult · 9 v 9 — ' + frame.link, sim: frame, ts: 1 };
  const talk = { event_id: '$talk', thread_root: '$root', body: 'gg', sender_name: 'Netlag', ts: 2 };
  const run = { event_id: '$run', thread_root: '$root', sender_name: 'Korrin', kind: 'notice', sim: Object.assign({}, frame, { kind: 'result', top: false }), ts: 3 };
  const best = { event_id: '$best', thread_root: '$root', sender_name: 'T.Xue', kind: 'notice', ts: 4,
    sim: Object.assign({}, frame, { kind: 'result', top: true, beat: me, outcome: outcome('Victory', 'player', '02:41', 1) }) };
  const stray = { event_id: '$stray', thread_root: '$elsewhere', body: 'hi', ts: 5 };
  S.messages = [root, talk, run, best, stray];
  check('talk and runs in a challenge\'s thread fold into its card', sim.folded(talk) && sim.folded(run));
  check('…a run that took first place stays in the room', !sim.folded(best));
  check('…a thread whose root is not a battle (or not loaded) is left alone', !sim.folded(stray) && !sim.folded(root));
  const line = sim.simLine(best);
  check('the new best is one event line addressed to the one it beat', line && line.classList.contains('chat-event') && line.classList.contains('chl-mine')
    && /T\.Xue beat your best on Spearpoint · Victory 02:41 · lost 1/.test(text(line)), text(line));
  check('…and an ordinary run draws no line', sim.simLine(run) === null);
  const node = sim.simNode(root);
  check('a challenge message draws its row and asks Rust for the ladder once', node && node.querySelector('.chl-row') && asked.filter((a) => a[0] === 'matrix_sim_thread').length === 1);
  sim.simNode(root);
  check('…not again on the next repaint', asked.filter((a) => a[0] === 'matrix_sim_thread').length === 1);
  check('the body this app wrote stands in for nothing the row does not say', sim.hidesBody(root));
  check('…a pasted bare link is hidden, a sentence with a link is kept', sim.hidesBody({ sim: Object.assign({ pasted: true }, frame), body: frame.link })
    && !sim.hidesBody({ sim: Object.assign({ pasted: true }, frame), body: 'beat this ' + frame.link }));
  node.querySelector('.pc-act').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  const play = asked.filter((a) => a[0] === 'sim_challenge_open')[0];
  check('Play hands the simulator the room, the thread and the battle — nothing else', play && play[1].roomId === '!r:h' && play[1].eventId === '$root' && play[1].battle === battle && Object.keys(play[1]).sort().join() === 'battle,eventId,guildId,roomId');
}

/* ── 4. The simulator window ───────────────────────────────────────────────
 * simulator.html: the real map (raidview.html in a frame) between two SUI
 * panels. The frame's page is not loaded here — what the window SERVES it
 * (the bridge's answers and events) and what it HEARS from it (`rv-select`,
 * `rv-armed`) are the contract, and both are driven by message. */
class NoMap extends ResourceLoader {
  fetch(url, options) {
    if (/raidview\.html/.test(url)) { const p = Promise.resolve(Buffer.from('<!doctype html><title>map</title>')); p.abort = () => {}; return p; }
    return super.fetch(url, options);
  }
}
// A file:// page has no storage of its own: one is stood in.
function storage(w) {
  const kept = {};
  Object.defineProperty(w, 'localStorage', { value: { getItem: (k) => (k in kept ? kept[k] : null), setItem: (k, v) => { kept[k] = String(v); }, removeItem: (k) => { delete kept[k]; } } });
}
async function simulator(context, answers = {}, search = '') {
  const page = resolve(repo, 'frontend/simulator.html');
  const calls = [];
  const subs = {};
  let pending = context;
  const sdom = await JSDOM.fromFile(page, {
    url: pathToFileURL(page).href + search, runScripts: 'dangerously', resources: new NoMap(), pretendToBeVisual: true,
    beforeParse(sw) {
      sw.HTMLCanvasElement.prototype.getContext = () => null;
      storage(sw);
      sw.navigator.clipboard = { writeText: (t) => { (sw.__copied = sw.__copied || []).push(t); return Promise.resolve(); } };
      sw.__TAURI__ = {
        core: { invoke: (cmd, args) => {
          calls.push([cmd, args || {}]);
          if (cmd === 'sim_take_context') { const c = pending; pending = null; return Promise.resolve(c); }
          if (answers[cmd]) return Promise.resolve().then(() => answers[cmd](args || {}));
          return Promise.resolve(null);
        } },
        event: { listen: (name, cb) => { (subs[name] = subs[name] || []).push(cb); return Promise.resolve(() => {}); } },
      };
    },
  });
  const sw = sdom.window;
  for (let i = 0; i < 100 && !sw.Simulator; i++) await tick(20);
  await tick(50);
  const $ = (id) => sw.document.getElementById(id);
  const posted = [];
  // What the window posts to the map's frame: bridge results and events.
  const frameWin = () => { const fw = $('board').contentWindow; if (fw && !fw.__spied) { fw.__spied = true; fw.postMessage = (m) => posted.push(m); } return fw; };
  const hear = (data, source) => sw.dispatchEvent(new sw.MessageEvent('message', { data, source: source === undefined ? frameWin() : source }));
  let seq = 0;
  const ask = async (cmd, args = {}) => {
    const id = 'q' + (++seq);
    hear({ structs: 'bridge', kind: 'invoke', id, cmd, args });
    await tick(10);
    return posted.filter((m) => m.kind === 'result' && m.id === id)[0];
  };
  const click = (n) => n.dispatchEvent(new sw.MouseEvent('click', { bubbles: true, cancelable: true }));
  const off = (n) => !n || n.getAttribute('aria-disabled') === 'true';
  const link = (words, scope) => [...(scope || sw.document).querySelectorAll('a')].filter((a) => text(a) === words)[0];
  return { sw, calls, subs, $, posted, frameWin, hear, ask, click, off, link,
    select: (struct, tile) => hear({ type: 'rv-select', struct: struct || null, tile: tile || null }),
    left: () => text($('sim-left')), right: () => text($('sim-right')), over: () => text($('sim-over')),
    setPending: (c) => { pending = c; }, close: () => sdom.window.close() };
}

/* Start the battle on the board and fly it to a victory: their command ship,
 * one health left, shot by yours from its own ambit. Returns the host. */
async function win(s) {
  s.click(s.$('start'));
  await tick(3200);
  const host = s.sw.Simulator.getHost();
  host.scheduleBlock = () => {}; host.scheduleAi = () => {};
  host.said = { phase: text(s.$('sim-phase')), right: s.right() };
  const structs = host.snapshot().structs;
  const theirs = structs.filter((x) => x.side === 'attacker' && x.is_command)[0], mine = structs.filter((x) => x.side === 'defender' && x.is_command)[0];
  host.chain.structs[theirs.id].health = 1;
  host.chain.structs[mine.id].ambit = host.chain.structs[theirs.id].ambit;
  for (let i = 0; i < 12 && !host.finished; i++) {
    host.chain.submit('1-1', { '@type': '/structs.structs.MsgStructAttack', operatingStructId: mine.id, targetStructId: [theirs.id], weaponSystem: 'primaryWeapon' });
    host.block();
  }
  await tick(2700);
  return host;
}

{
  console.log('\n— the window: the real map between two panels');
  const s = await simulator(null);
  const { sw, $, click } = s;
  const st = () => sw.Simulator.getSettings();
  const n = (side) => sw.Simulator.getLayout().filter((u) => u.side === side).length;
  check('one window: a panel each side, the map\'s frame between them', $('sim-left').matches('.sui-panel') && $('sim-right').matches('.sui-panel')
    && $('sim-left').nextElementSibling === $('sim-mid') && $('sim-mid').nextElementSibling === $('sim-right') && $('board').closest('#sim-mid'));
  const src = $('board').getAttribute('src');
  check('the frame is the Map Viewer in sim mode, its corner HUD off, reporting what is selected', /^raidview\.html\?planet=2-1&label=sim&sim=1&embed=1&hud=0/.test(src), src);
  const steps = [...$('sim-left').querySelectorAll('.sui-screen-nav-item')];
  check('the left panel\'s nav is the steps: Setup current, the others not yet open', steps.map(text).join(' ') === 'SETUP BATTLE DEBRIEF'
    && steps[0].matches('.sui-mod-active[aria-current="step"]') && s.off(steps[1]) && s.off(steps[2]));
  check('the right panel says what the round is', text($('sim-mode')) === 'SIMULATOR');
  check('no kit of its own: nothing of the old deck is on the page', !sw.SimDeck && !sw.document.querySelector('[class*="d-panel"], [class*="d-btn"], #arena, #menu-page-layout'));

  const state = await s.ask('mcp_raid_state');
  const structs = state.value.snapshot.structs;
  check('the map is served both fleets as configured', state.ok && structs.length === 18 && structs.filter((x) => x.side === 'defender').length === 9
    && structs.filter((x) => x.is_command).length === 2 && state.value.snapshot.sim === true && !!state.value.snapshot.raiding_fleet);
  check('…with no key to act: setup selects on the map and edits in the panels', (await s.ask('mcp_roster')).value.rows.length === 0
    && /has not started/.test((await s.ask('mcp_struct_act', { player: '1-1', action: 'attack', args: {} })).error));
  check('…and nothing but the map\'s own reads is answered', /not part of the simulator/.test((await s.ask('mcp_inventory_set', {})).error || ''));

  // The round.
  const cards = () => [...$('encounters').querySelectorAll('a.sim-enc')];
  check('Encounter: four, each with its enemy structs, Difficult pressed', cards().map(text).join(' | ') === 'EASY4 STRUCTS | DIFFICULT8 STRUCTS | HARD12 STRUCTS | RANDOM6 TO 16'
    && cards().filter((c) => c.getAttribute('aria-pressed') === 'true').map((c) => c.dataset.value).join() === 'difficult', cards().map(text).join(' | '));
  click(cards()[2]);
  check('…Hard lays its fleet out and sets the opponent with it', st().preset === 'hard' && st().difficulty === 'hard' && n('computer') === 13 && /MATCHUP · 9 V 13/.test(s.left()));
  check('…and the map is told: a fresh snapshot of the new fleets', s.posted.some((m) => m.kind === 'event' && m.name === 'raid-snapshot::sim' && m.payload.snapshot.structs.length === 22));
  click(cards()[3]);
  const seed1 = $('seed').value;
  click(cards()[3]);
  check('…Random rolls again on every press', st().preset === 'random' && $('seed').value !== seed1);
  click(cards()[1]);
  const chips = (id) => [...$(id).querySelectorAll('a.sx-chip')];
  click(chips('ai-level')[0]);
  check('Opponent: three levels, one pressed', st().difficulty === 'easy' && chips('ai-level').map(text).join(' ') === 'EASY DIFFICULT HARD'
    && chips('ai-level')[0].getAttribute('aria-pressed') === 'true');
  click(chips('block-time')[1]);
  check('Block time: 2 s or 6 s', st().blockMs === 6000 && chips('block-time').map(text).join(' ') === '2 S 6 S');
  click(chips('block-time')[0]);
  const you = $('charge-player');
  you.value = '12'; you.dispatchEvent(new sw.Event('input', { bubbles: true }));
  check('Opening charge: yours and theirs, each a field with its battery', st().charge.player === 12 && $('charge-player') === you && $('charge-cpu').value === '9'
    && you.closest('.ln').querySelector('.sui-battery') && /CHARGE 12/.test(text($('checks'))));
  $('charge-cpu').value = '99'; $('charge-cpu').dispatchEvent(new sw.Event('change', { bubbles: true }));
  check('…a charge past the battery is clamped', st().charge.computer === 30 && $('charge-cpu').value === '30');
  click(you.closest('.ln').querySelector('a[aria-label^="Less"]'));
  check('…and its keys step it', st().charge.player === 11 && you.value === '11');
  const seed2 = $('seed').value;
  click($('reseed'));
  check('Seed: a field, and Roll', $('seed').value !== seed2 && sw.Simulator.getSeed() === $('seed').value);
  check('Matchup: both fleets by ambit', ['SPACE', 'AIR', 'LAND', 'WATER'].every((a) => new RegExp(a + '\\d+\\d+').test(s.left())), s.left());

  // A slot, selected on the map.
  const mine = (await s.ask('mcp_raid_state')).value.snapshot.structs.filter((x) => x.side === 'defender' && x.ambit === 'land' && !x.is_command)[0];
  s.select(mine.id);
  check('a struct selected on the map is the slot in the right panel', /LAND · SLOT 1/.test(text($('slot-head'))) && /MOBILE ARTILLERY/.test(text($('slot-head')))
    && $('slot-types').querySelector('.bx.sx-on') && /PICKED/.test(text($('slot-types').querySelector('.bx.sx-on'))), text($('slot-head')));
  check('…with the picked type\'s facts: health, counter, its weapons, what it reaches, whom it defends', /HEALTH3/.test(s.right()) && /COUNTERS/.test(s.right())
    && /DMG/.test(s.right()) && /REACHES/.test(s.right()) && /DEFENDS/.test(s.right()) && /DEFENDED BY\d/.test(s.right()), s.right());
  s.hear({ type: 'rv-select', struct: null, tile: 'fleet|defender|air|3' }, sw);
  check('…a selection that did not come from the map\'s frame is not heard', /LAND · SLOT 1/.test(text($('slot-head'))));
  s.select(null, 'fleet|defender|air|3');
  check('an empty tile is a slot too: what can be deployed there', /AIR · SLOT 4/.test(text($('slot-head'))) && /EMPTY/.test(text($('slot-head')))
    && [...$('slot-types').querySelectorAll('.bx')].length >= 3 && !$('slot-remove'));
  const before = n('player');
  /* Review 2, X2: "MOBILE ARTILLE…". A struct's name in the picker is never elided: it wraps. */
  {
    const names = [...$('slot-types').querySelectorAll('.bx > .sui-text-label:first-child')];
    check('a struct\'s name in the picker is whole: it wraps, never an ellipsis (X2)', names.length >= 3 && names.every(n => n.classList.contains('sim-name') && !n.classList.contains('el') && n.title && n.textContent === n.textContent.replace(/…/g, ''))
      && /\.sim-name \{[^}]*white-space: normal[^}]*text-overflow: clip/.test(readFileSync(new URL('../../frontend/simulator.css', import.meta.url), 'utf8')), names.map(n => n.className).join('|'));
  }
  click(s.link('ADD', $('slot-types')));
  check('…Add deploys it: on the draft, on the map, and in the panel', n('player') === before + 1 && sw.Simulator.getLayout().some((u) => u.id === 'player-air-3')
    && /PICKED/.test(text($('slot-types'))) && !!$('slot-remove')
    && s.posted.filter((m) => m.name === 'raid-snapshot::sim').pop().payload.snapshot.structs.length === 9 + before + 1);
  const was = sw.Simulator.getLayout().find((u) => u.id === 'player-air-3').type;
  click(s.link('ADD', $('slot-types')));
  check('…another type changes it in place', sw.Simulator.getLayout().find((u) => u.id === 'player-air-3').type !== was && n('player') === before + 1);
  // Defend: a pick that waits on the map.
  click($('slot-defend'));
  check('Defends ▸ Pick waits on the map', /PICK ON THE MAP/.test(s.right()));
  const ids = sw.Simulator.getLayout();
  const snapNow = (await s.ask('mcp_raid_state')).value.snapshot.structs;
  const cmdMine = snapNow.filter((x) => x.side === 'defender' && x.is_command)[0], foe = snapNow.filter((x) => x.side === 'attacker')[0];
  s.select(cmdMine.id);
  check('…the next struct of its own fleet selected there is the one it defends', ids.find((u) => u.id === 'player-air-3').protects === 'player-cmd' && /DEFENDSCMD SHIP/.test(s.right()), s.right());
  click($('slot-defend')); s.select(foe.id);
  check('…and an enemy cannot be: the pick is dropped, nothing changed', sw.Simulator.getLayout().find((u) => u.id === 'player-air-3').protects === 'player-cmd' && !/PICK ON THE MAP/.test(s.right()));
  click(s.link('CLEAR', $('sim-right')));
  check('…Clear stands it down', sw.Simulator.getLayout().find((u) => u.id === 'player-air-3').protects === null);
  click($('slot-remove'));
  check('Remove empties the slot', n('player') === before && /EMPTY/.test(text($('slot-head'))));
  // The command ship moves.
  s.select((await s.ask('mcp_raid_state')).value.snapshot.structs.filter((x) => x.side === 'defender' && x.is_command)[0].id);
  check('the command ship has no type list and cannot be removed', /COMMAND/.test(text($('slot-head'))) && !$('slot-types') && !$('slot-remove') && !!$('slot-move'));
  click($('slot-move'));
  s.select(null, 'cmdblk|defender|space');
  check('Move, then a band on the map: the command ship goes there', sw.Simulator.getLayout().find((u) => u.id === 'player-cmd').ambit === 'space' && /SPACE · COMMAND/.test(text($('slot-head'))));
  s.select(null, 'cmd|defender|water');
  click($('slot-move-here'));
  check('…or from an empty command post: Move cmd ship here', sw.Simulator.getLayout().find((u) => u.id === 'player-cmd').ambit === 'water');
  // The fleets, as lists.
  click([...$('sim-tabs').querySelectorAll('a')].filter((a) => text(a) === 'FLEET')[0]);
  check('Fleet: both fleets, their reach, what is guarded, the open slots', /YOUR FLEET · 9/.test(s.right()) && /COMPUTER · 9/.test(s.right())
    && (s.right().match(/REACH/g) || []).length === 2 && /GUARDED\d/.test(s.right()) && /OPEN SLOTS8/.test(s.right()), s.right());
  const firstRow = $('sim-right').querySelector('.sim-row');
  const rowName = text(firstRow);
  click(firstRow);
  check('…a row there selects its slot', !!$('slot-head') && text($('slot-head')).includes(rowName) && /SPACE · SLOT 1/.test(text($('slot-head'))), rowName + ' / ' + text($('slot-head')));
  // Whole-fleet tools.
  $('charge-player').value = '7'; $('charge-player').dispatchEvent(new sw.Event('change', { bubbles: true }));
  click($('mirror'));
  check('Mirror copies your fleet and your charge across', n('computer') === n('player') && st().charge.computer === 7 && $('charge-cpu').value === '7');
  $('charge-cpu').value = '3'; $('charge-cpu').dispatchEvent(new sw.Event('change', { bubbles: true }));
  click($('swap'));
  check('Swap trades the fleets and the charges', st().charge.player === 3 && st().charge.computer === 7);
  // Readiness.
  check('readiness: what the battle is, beside the launch', $('checks').querySelector('.sui-badge') && /^(READY|\d WARNINGS?)/.test(text($('checks'))) && text($('start')) === 'START BATTLE' && !s.off($('start')));
  const guard = sw.Simulator.getLayout().filter((u) => u.side === 'player' && u.protects === 'player-cmd');
  guard.forEach((u) => { u.protects = null; });
  click($('reseed'));
  check('…a warning is said, and does not stop a start', /WARNING/.test(text($('checks'))) && /NO DEFENDER|REACH|CHARGE/.test(text($('checks'))) && !s.off($('start')), text($('checks')));
  check('Play live and Load my fleet sit under the launch', !!$('play-live') && !!$('load-fleet') && $('start').parentNode === $('sim-right-foot'));

  // Share: copy, post, paste.
  click($('share'));
  check('Share is one dialog: this battle\'s link, and a battle to paste', $('sim-dialog').getAttribute('role') === 'dialog' && /^structs\.app\/sim\/[A-Za-z0-9_-]+$/.test(text($('share-link'))) && $('share-link').tagName !== 'INPUT' && $('share-link').classList.contains('sim-link') && text($('post-to')) === 'POST TO MESSAGES'
    && !!$('export') && !!$('post-to') && !!$('layout-code') && !!$('code-load'));
  click($('export'));
  await tick(20);
  const copied = (sw.__copied || []).slice(-1)[0] || '';
  const back = /^https:\/\/structs\.app\/sim\/([A-Za-z0-9_-]+)$/.exec(copied);
  check('…Copy link: structs.app/sim/<code>, the battle as it stands', !!back && sw.StructsSimCode.decode(back[1]).charge.player === 3 && !$('sim-dialog'), copied);
  click($('share'));
  $('layout-code').value = 'https://structs.app/sim/' + battle;
  click($('code-load'));
  check('…Paste a battle loads it onto the board', !$('sim-dialog') && $('seed').value === 'spearpoint' && st().charge.player === 9 && n('player') === 9 && n('computer') === 9);
  click($('share'));
  $('layout-code').value = 'not a battle';
  click($('code-load'));
  check('…and what is not a battle is refused, the board untouched', !!$('sim-dialog') && /LINK/.test(text($('message'))) && $('seed').value === 'spearpoint', text($('message')));
  sw.document.dispatchEvent(new sw.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check('…Escape closes the dialog', !$('sim-dialog'));
  check('a structs://sim link lands on the setup board', sw.Simulator.openLink(Code.encode(Object.assign({}, config, { seed: 'incoming' }))) === true && $('seed').value === 'incoming'
    && sw.Simulator.openLink('nonsense') === false && $('seed').value === 'incoming');

  // One saved setup, on this device.
  click($('share')); click($('draft-save'));
  const savedSeed = $('seed').value;
  click($('reseed')); click($('mirror'));
  check('Share ▸ Saved setup ▸ Save keeps the battle on this device', /SETUP SAVED/.test(text($('message'))) && $('seed').value !== savedSeed);
  click($('draft-restore'));
  check('…Restore puts it back on the board', !$('sim-dialog') && $('seed').value === savedSeed && /SETUP RESTORED/.test(text($('message'))));
  // A planet, by id.
  click([...$('sim-tabs').querySelectorAll('a')].filter((a) => text(a) === 'RAID')[0]);
  $('raid-planet').value = '1-194'; click($('raid-open'));
  check('Raid: a planet by its id, and nothing else', /NOT A PLANET/.test(text($('message'))) && sw.Simulator.screen() === 'setup');
  $('raid-planet').value = '2-8812'; click($('raid-open'));
  await tick(60);
  check('…a planet opens its raid; one that cannot be read says so, with the way back', sw.Simulator.screen() === 'raid' && /PLANET 2-8812/.test(text($('raid-head'))) && /NOT READ/.test(s.left() + s.right()) && !!$('raid-back'));
  click($('raid-back'));
  click([...$('sim-tabs').querySelectorAll('a')].filter((a) => text(a) === 'SLOT')[0]);

  // Load my fleet.
  click($('load-fleet'));
  await tick(30);
  check('Load my fleet reads the roster and the fleet, and says so when there is none', s.calls.some((c) => c[0] === 'mcp_roster') && /NO PLAYER/.test(text($('message'))), text($('message')));
  s.close();
}

{
  console.log('\n— Load my fleet');
  const TY = fleetTypes;
  const fleet = [
    { id: '5-10', type_id: TY['Command Ship'], category: 'fleet', owner: '1-194', ambit: 'space', slot: 0, is_command: true },
    { id: '5-11', type_id: TY.Battleship, category: 'fleet', owner: '1-194', ambit: 'space', slot: 2, protects: '5-10' },
    { id: '5-12', type_id: TY.Tank, category: 'fleet', owner: '1-194', ambit: 'land', slot: 0, destroyed: true },
    { id: '5-13', type_id: TY.Cruiser, category: 'fleet', owner: '1-194', ambit: 'water', slot: 1 },
    { id: '5-90', type_id: TY.Tank, category: 'fleet', owner: '1-77', ambit: 'land', slot: 1 },
    { id: '5-91', type_id: 14, category: 'planet', owner: '1-194', ambit: 'land', slot: 0 },
  ];
  const s = await simulator(null, {
    mcp_roster: () => ({ rows: [{ player_id: '1-271', role: 'productive', fleet_id: '9-271' }, { player_id: '1-194', role: 'primary', fleet_id: '9-194' }] }),
    mcp_raid_state: () => ({ snapshot: { structs: fleet } }),
  });
  s.click(s.$('load-fleet'));
  await tick(40);
  const units = s.sw.Simulator.getLayout().filter((u) => u.side === 'player');
  const asked = s.calls.filter((c) => c[0] === 'mcp_raid_state')[0];
  check('the player\'s own fleet is read by its fleet id', asked && asked[1].fleetId === '9-194' && asked[1].planetId === null);
  check('…and laid onto your side: its standing fleet structs, their slots, who defends whom', units.map((u) => u.id).sort().join() === 'player-cmd,player-space-2,player-water-1'
    && units.find((u) => u.id === 'player-space-2').protects === 'player-cmd' && s.sw.Simulator.getLayout().filter((u) => u.side === 'computer').length === 9, units.map((u) => u.id).join());
  s.close();
}

{
  console.log('\n— battle, pause, pop-out, debrief');
  const s = await simulator(null);
  const { sw, $, click } = s;
  click($('start'));
  check('Start battle: the battle step, the map reloaded for it', sw.Simulator.screen() === 'battle' && sw.document.body.dataset.screen === 'battle'
    && text($('sim-left').querySelector('[aria-current="step"]')) === 'BATTLE' && /sim=1&embed=1&hud=0/.test($('board').getAttribute('src')));
  check('…the engagement over the map: both fleets, the objective, a countdown', !!$('deploy') && /ENGAGEMENT/.test(s.over()) && /9 STRUCTS/.test(s.over())
    && /DESTROY THE ENEMY COMMAND SHIP/.test(s.over()) && text($('countdown')) === '3' && $('countdown').getAttribute('role') === 'timer');
  check('…Pause and End wait for it', s.off($('pause')) && s.off($('end')) && !sw.Simulator.getHost().running);
  await tick(3200);
  const host = sw.Simulator.getHost();
  host.scheduleBlock = () => {}; host.scheduleAi = () => {};
  check('…then the first block', host.running && !$('deploy') && !s.off($('pause')));
  check('left: you, your charge, how many stand, your fleet with its health', /YOU/.test(s.left()) && /9 OF 9STANDING/.test(s.left()) && $('sim-left').querySelector('.sim-who .sui-battery')
    && /YOUR FLEET · 9/.test(s.left()) && $('fleet-you').querySelectorAll('.sim-row').length === 9 && /CMD SHIP6\/6/.test(text($('fleet-you'))), s.left());
  check('right: the opponent, the block and the clock, the log', /COMPUTER/.test(s.right()) && /9 OF 9STANDING/.test(s.right()) && /BLOCK 0/.test(text($('sim-status')))
    && text($('sim-phase')) === 'SIMULATION' && /\d\d:\d\dDIFFICULT · 2 S/.test(s.right()) && /NO EVENTS YET/.test(s.right()), s.right());
  check('…the map now holds your key: its action bar acts for you', (await s.ask('mcp_roster')).value.rows[0].player_id === '1-1');
  const all = host.snapshot().structs;
  const bs = all.filter((x) => x.side === 'defender' && x.type_name === 'Battleship')[0], target = all.filter((x) => x.side === 'attacker' && x.type_name === 'Battleship')[0];
  s.select(bs.id);
  check('a struct selected on the map: its health in the left panel, its row marked', /BATTLESHIPHEALTH3 OF 3/.test(s.left()) && $('fleet-you').querySelector('[aria-current="true"][data-struct="' + bs.id + '"]'), s.left());
  s.hear({ type: 'rv-armed', struct: bs.id, action: 'attack', weapon: 'secondary' });
  check('…the weapon it has armed', /ARMEDGUIDED/.test(s.left()), s.left());
  const said = await s.ask('mcp_struct_act', { player: '1-1', action: 'attack', args: { attacker_id: bs.id, target_id: target.id, weapon: 'secondary' } });
  host.block();
  check('…and what it fired at, once the map\'s own action is sent', said.ok && /submitted/.test(said.value) && /TARGETBATTLESHIP/.test(s.left()), s.left());
  check('the log fills as blocks land', /Battleship .* → Battleship/.test(s.right()) && !/NO EVENTS YET/.test(s.right()), s.right().slice(-200));
  click([...$('sim-tabs').querySelectorAll('a')].filter((a) => text(a) === 'FLEET')[0]);
  check('Fleet: theirs, with its health', /COMPUTER · 9/.test(text($('sim-right-top'))) && $('sim-right-top').querySelectorAll('.sim-row').length === 9);
  click([...$('sim-tabs').querySelectorAll('a')].filter((a) => text(a) === 'LOG')[0]);

  // Pause.
  click($('pause'));
  check('Pause holds the battle and opens its card over the map', !host.running && !!$('paused') && /PAUSED/.test(s.over()) && !!$('resume') && !!$('paused-clock')
    && text($('pause')) === 'RESUME' && text($('sim-phase')) === 'PAUSED');
  check('…with the block time, a rematch, the fleets, and the way out', $('pause-block-time').querySelectorAll('a.sx-chip').length === 2 && !!$('pause-rematch') && !!$('pause-edit') && !!$('pause-end'));
  click($('pause-block-time').querySelectorAll('a.sx-chip')[1]);
  check('…block time can change mid-battle', sw.Simulator.getSettings().blockMs === 6000 && host.blockMs === 6000 && !!$('paused'));
  sw.document.dispatchEvent(new sw.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check('…Escape resumes', host.running && !$('paused'));

  // Popped out.
  click($('sim-pop'));
  check('the pop-out key: the panels stand down, the map takes the window with its own HUD', sw.document.body.hasAttribute('data-popped')
    && /sim=1&r=\d+$/.test($('board').getAttribute('src')) && !/embed|hud/.test($('board').getAttribute('src')), $('board').getAttribute('src'));
  check('…the battle goes on, with its controls and the way back', sw.Simulator.getHost() === host && /SIMULATOR/.test(text($('sim-popbar'))) && /BATTLE/.test(text($('sim-popbar')))
    && /PAUSE/.test(text($('sim-popbar'))) && /END/.test(text($('sim-popbar'))) && !!$('sim-dock'));
  click($('sim-dock'));
  check('…Dock puts it back beside its panels', !sw.document.body.hasAttribute('data-popped') && /embed=1&hud=0/.test($('board').getAttribute('src')));

  // End.
  click($('end'));
  check('End asks first: it counts as a forfeit, and the battle holds while it asks', !!$('end-dialog') && /COUNTS AS A FORFEIT/.test(s.over()) && /9\/9 STANDING/.test(s.over()) && !host.running);
  click($('end-cancel'));
  check('…Cancel picks it up again', !$('end-dialog') && host.running);
  click($('end')); click($('end-confirm'));
  await tick(50);
  check('…End battle is a defeat, straight to the debrief', sw.Simulator.screen() === 'debrief' && text($('verdict')) === 'DEFEAT' && text($('reason')) === 'YOU ENDED THE BATTLE'
    && /BLOCKS? · \d\d:\d\d · DIFFICULT/.test(text($('debrief-meta'))), s.over());
  check('the final map is dimmed under the verdict', !$('sim-dim').hidden && $('verdict-box').closest('#sim-over'));
  check('left: the tallies, the top struct, the survivors', /YOU LOST0OF 9/.test(text($('tallies'))) && /THEY LOST0OF 9/.test(text($('tallies'))) && /DAMAGE/.test(text($('tallies')))
    && /ATTACKS/.test(s.left()) && /DEFENDER BLOCKS/.test(s.left()) && /SURVIVORS · 9/.test(text($('db-you'))) && /COMPUTER · 9 LEFT/.test(text($('db-them'))), s.left());
  check('…Rematch and Edit stay in view under them', $('db-rematch').closest('#sim-left-foot') && $('db-edit').closest('#sim-left-foot'));
  check('right: turning points, share, what next', /TURNING POINTS/.test(s.right()) && /NEW ENCOUNTER/.test(s.right()) && /SWAP SIDES/.test(s.right()) && /TRY EASY/.test(s.right()) && !!$('show-log'));
  /* Review 2, X2: the link was a one-line field that showed only its start; it is text that wraps, whole. */
  const linkBox = $('db-link').textContent;
  check('…the share link is shown whole, not in a field that cuts it (X2)', $('db-link').tagName !== 'INPUT' && $('db-link').classList.contains('sim-link') && !$('db-link').classList.contains('el'));
  check('…POST says where it posts (X2)', text($('db-post-to')) === 'POST TO MESSAGES');
  check('…the tally\'s two columns are headed: yours, theirs (X2)', text($('tally-heads')) === 'YOUCOMPUTER' && [...$('tally-heads').querySelectorAll('.sim-tally')].length === 2
    && [...$('tally-heads').parentNode.querySelectorAll('.ln')].slice(1).every(r => r.querySelectorAll('.sim-tally').length === 2), text($('tally-heads')));
  check('…the share is the battle and how it went: structs.app/sim/<battle>/<result>', /^structs\.app\/sim\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+$/.test(linkBox), linkBox);
  click($('db-copy'));
  await tick(20);
  check('…Copy link: the line, then the link', /^Defeat vs Difficult · \d\d:\d\d · \d+ blocks? · lost 0 of 9 — https:\/\/structs\.app\/sim\//.test((sw.__copied || []).slice(-1)[0] || ''), (sw.__copied || []).slice(-1)[0]);
  click($('show-log'));
  check('…the full battle log is a tab of its own', /Battleship .* → Battleship/.test(text($('sim-right-top'))));
  const stepsNow = [...$('sim-left').querySelectorAll('.sui-screen-nav-item')];
  check('the steps open the way back: Setup to edit, Battle for the final map', !s.off(stepsNow[0]) && !s.off(stepsNow[1]) && stepsNow[2].matches('.sui-mod-active'));
  click(stepsNow[1]);
  check('…Battle shows the finished board, and the way to its debrief', sw.Simulator.screen() === 'battle' && text($('sim-phase')) === 'BATTLE OVER' && !!$('to-debrief') && $('sim-dim').hidden);
  click($('to-debrief'));
  click($('db-edit'));
  check('Edit: back to setup, the fleets and the round as they were', sw.Simulator.screen() === 'setup' && sw.Simulator.getLayout().length === 18 && sw.Simulator.getHost() === null
    && (await s.ask('mcp_roster')).value.rows.length === 0);
  s.close();
}

{
  console.log('\n— the simulator, opened from a challenge');
  const thread = { room_name: 'SN.Corporation', me, author: { name: 'JPEG', pfp_attrs: null }, frame,
    ladder: [entry(1, '@1-9:h', 'T.Xue', outcome('Victory', 'player', '02:41', 1)), entry(2, me, 'Marklifer', outcome('Victory', 'player', '02:55', 2))],
    reply_count: 1, replies: [{ name: 'Netlag', body: 'guard the command ship with the tank', ts: 0 }] };
  const posts = [];
  const s = await simulator({ kind: 'challenge', guild_id: '0-1', room_id: '!r:h', event_id: '$root', battle }, {
    matrix_sim_thread: () => thread,
    matrix_sim_post: (a) => { posts.push(a); return { posted: true, event_id: '$mine', top: true, beat: '@1-9:h' }; },
  });
  await tick(50);
  const { sw, $, click } = s;
  check('the challenge is taken on boot and its battle loaded', s.calls.some((c) => c[0] === 'sim_take_context') && sw.StructsSimCode.encode({
    version: 3, seed: sw.Simulator.getSeed(), difficulty: sw.Simulator.getSettings().difficulty, blockMs: sw.Simulator.getSettings().blockMs,
    charge: sw.Simulator.getSettings().charge, units: sw.Simulator.getLayout() }) === battle);
  check('the Challenge panel takes the Round\'s place', text($('sim-mode')) === 'CHALLENGE' && !!$('challenge') && !$('encounters') && !$('seed') && !$('mirror') && !$('swap') && !!$('share'));
  check('…the battle, who set it and where, its settings, the fleets fixed', /SPEARPOINT/.test(text($('challenge-head'))) && /BY JPEG · SN\.CORPORATION/.test(text($('challenge-head')))
    && /OPPONENTDIFFICULT/.test(text($('challenge'))) && /BLOCK TIME2 S/.test(text($('challenge'))) && /CHARGE9 · 9/.test(text($('challenge'))) && /FLEETS FIXED/.test(text($('challenge'))), s.left());
  const runsNow = [...$('sim-left').querySelectorAll('.sim-run')];
  check('…the ladder, best first, your own run as You', /LADDER · 2 RUNS/.test(s.left()) && runsNow.length === 2 && /1T\.XUEVICTORY02:41/.test(text(runsNow[0]))
    && runsNow[1].matches('.sx-on') && /2YOUVICTORY02:55/.test(text(runsNow[1])) && runsNow[1].title === 'Marklifer', runsNow.map(text).join(' | '));
  check('…and the last of the thread', /THREAD · 1/.test(s.left()) && /NETLAG/.test(text($('sim-left').querySelector('.sim-thread'))) && /guard the command ship/.test(text($('sim-left').querySelector('.sim-thread'))));
  s.select(null, 'fleet|defender|air|3');
  check('the fleets are fixed: an empty slot offers nothing', /FIXED/.test(text($('slot-head'))) && !$('slot-types') && !$('load-fleet'));
  const cmd = (await s.ask('mcp_raid_state')).value.snapshot.structs.filter((x) => x.side === 'defender' && x.is_command)[0];
  s.select(cmd.id);
  check('…a struct can be looked at, not changed', /CMD SHIP/.test(text($('slot-head'))) && /HEALTH6/.test(s.right()) && !$('slot-move') && !$('slot-remove') && !$('slot-defend'));
  check('the readiness reads the challenge\'s best', /BEST 02:41/.test(text($('checks'))), text($('checks')));
  const tabNames = [...$('sim-tabs').querySelectorAll('a')].map(text);
  check('the thread is a tab beside the map, with a line to say (and no raid of a planet from a fixed challenge)', tabNames.join(' ') === 'SLOT FLEET THREAD');
  click([...$('sim-tabs').querySelectorAll('a')][2]);
  $('match-say').value = 'running it back';
  $('match-say').dispatchEvent(new sw.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await tick(20);
  const typed = s.calls.filter((c) => c[0] === 'matrix_sim_reply')[0];
  check('…what is typed there goes into this battle\'s thread and nowhere else', typed && typed[1].roomId === '!r:h' && typed[1].eventId === '$root' && typed[1].body === 'running it back'
    && $('match-say').value === '' && $('match-composer').closest('#sim-right-foot'));

  // Popped out, the Map Viewer's own rail asks the simulator for its room.
  const C = sw.Simulator.comms;
  const room = C('sim_comms_room', {});
  check('the Map Viewer\'s rail is given the challenge\'s thread', room && room.room_id === 'sim-thread:$root' && /Spearpoint · thread/.test(room.topic) && room.guild_id === '0-1');
  const tl = await C('matrix_timeline', { guildId: '0-1', roomId: room.room_id, limit: 40 });
  check('…reads its replies as chat rows', tl.messages.length === 1 && tl.messages[0].sender_name === 'Netlag' && tl.messages[0].kind === 'text');
  let refusedRoom = null;
  try { C('matrix_timeline', { guildId: '0-1', roomId: '!other:h' }); } catch (e) { refusedRoom = String(e.message || e); }
  check('…and no other room: the rail cannot be pointed elsewhere', /not this battle/.test(refusedRoom || ''));
  check('…nor any other command', C('matrix_leave', { roomId: room.room_id }) === undefined);

  // A finished run of the challenge's own battle.
  const host = await win(s);
  check('the battle said which challenge it was', host.said.phase === 'CHALLENGE' && /SPEARPOINTBEST 02:41/.test(host.said.right), host.said.phase);
  check('their command ship destroyed is a victory', sw.Simulator.screen() === 'debrief' && text($('verdict')) === 'VICTORY' && /COMMAND SHIP DESTROYED/.test(text($('reason'))), JSON.stringify(host.finished));
  await tick(30);
  check('a best posts itself, into the thread, by codes alone', posts.length === 1 && posts[0].thread === '$root' && posts[0].battle === battle && typeof posts[0].result === 'string'
    && Object.keys(posts[0]).sort().join() === 'battle,guildId,result,roomId,thread');
  check('…and the Result says so: what it was, where it went, an Undo', /NEW BEST · POSTED/.test(text($('db-post'))) && /WAS 02:55/.test(text($('db-post'))) && /TO SN\.CORPORATION/.test(text($('db-post'))) && !!$('db-undo'), text($('db-post')));
  check('…with the ladder whole beside it, and the turning point', $('db-challenge').querySelectorAll('.sim-run').length === 2 && /First kill: Your Command Ship destroyed their Command Ship\./.test(text($('moments'))), text($('moments')));
  check('…a challenge\'s fleets and level are fixed: Rematch, no Edit, no Swap, no harder', !!$('db-rematch') && !$('db-edit') && !$('db-swap') && !$('db-harder') && !!$('db-new'));
  click($('db-undo'));
  await tick(20);
  const undo = s.calls.filter((c) => c[0] === 'matrix_redact')[0];
  check('…Undo takes the post back', undo && undo[1].eventId === '$mine' && /TAKEN BACK/.test(text($('db-post'))), text($('db-post')));
  // Edited fleets are a different battle: never posted.
  const edited = JSON.parse(JSON.stringify(config)); edited.units.pop();
  sw.Simulator.social.debrief(edited, result('player', 1, 76, 151));
  await tick(20);
  check('a run on edited fleets is not the challenge and does not post', posts.length === 1 && /YOUR OWN BATTLE/.test(text($('db-post'))));

  click($('db-new'));
  check('New encounter leaves the challenge: a sandbox again', sw.Simulator.screen() === 'setup' && text($('sim-mode')) === 'SIMULATOR' && !!$('encounters'));
  s.setPending({ kind: 'challenge', guild_id: '0-1', room_id: '!r:h', event_id: '$root', battle });
  await sw.Simulator.takeContext();
  await tick(30);
  click($('unlock'));
  check('Edit fleets opens the Round and offers the way back', !!$('encounters') && !!$('relock') && !$('challenge') && text($('sim-mode')) === 'SIMULATOR');
  click($('relock'));
  check('…Back to the challenge locks it again', !$('encounters') && !!$('challenge') && text($('sim-mode')) === 'CHALLENGE');
  s.close();
}

{
  console.log('\n— a battle that is not your best');
  const s = await simulator({ kind: 'challenge', guild_id: '0-1', room_id: '!r:h', event_id: '$root', battle }, {
    matrix_sim_thread: () => ({ me, frame, ladder: [entry(1, me, 'Marklifer', outcome('Victory', 'player', '02:31', 1))] }),
    matrix_sim_post: () => ({ posted: false, best: false }),
  });
  await tick(50);
  await win(s);
  await tick(30);
  check('Rust keeps it, and the Result says your best stands', /YOUR BEST STAYS 02:31/.test(text(s.$('db-post'))) && /THIS RUN STAYS HERE/.test(text(s.$('db-post'))) && !s.$('db-undo'), text(s.$('db-post')));
  s.close();
}

{
  console.log('\n— addressed to a player');
  const posts = [];
  const s = await simulator({ kind: 'addressed', player_id: '1-61', name: 'JPEG', pfp_attrs: null }, {
    matrix_sim_post: (a) => { posts.push(a); return { posted: true }; },
  });
  await tick(50);
  const { sw, $, click } = s;
  check('who it is for: a strip at the head of the left panel', /FOR JPEG/.test(text($('addressed'))) && /DIRECT/.test(text($('addressed'))) && $('addressed').closest('#sim-left-top')
    && $('addressed-clear').getAttribute('aria-label') === 'Stop setting this up for JPEG');
  check('…the round stays yours to set', !!$('encounters') && !!$('mirror'));
  check('…the readiness says who it is for, and Send sits over the launch', /FOR JPEG/.test(text($('checks'))) && text($('send-to')) === 'SEND TO JPEG'
    && $('send-to').nextElementSibling === $('start') && text($('play-live')) === 'PLAY JPEG LIVE');
  click($('send-to'));
  await tick(20);
  check('Send posts the battle to them by player id, not by room', posts.length === 1 && posts[0].toPlayer === '1-61' && posts[0].battle && !posts[0].roomId && !posts[0].result);
  click($('start'));
  await tick(3200);
  sw.Simulator.end(); click($('end-confirm'));
  await tick(50);
  check('the debrief offers to send them the run', /FOR JPEG/.test(text($('db-post'))) && text($('db-send')) === 'SEND TO JPEG', text($('db-post')));
  click($('db-send'));
  await tick(20);
  check('…which posts the battle and its result to them', posts.length === 2 && posts[1].toPlayer === '1-61' && typeof posts[1].result === 'string' && /SENT TO JPEG/.test(text($('db-post'))), text($('db-post')));
  click($('db-edit'));
  click($('addressed-clear'));
  check('Clear makes it a sandbox again', !$('addressed') && !$('send-to') && text($('play-live')) === 'PLAY LIVE');
  s.close();
}

{
  console.log('\n— Post to…');
  const posts = [];
  const rooms = [{ room_id: '!dm:h', name: 'JPEG', player_id: '1-61', section: 'direct' }, { room_id: '!g:h', name: 'General' }, { room_id: '!ops:h', name: 'Operations' },
    { room_id: '!dm2:h', name: 'Korrin', player_id: '1-195', section: 'direct' }];
  const s = await simulator(null, {
    matrix_sim_rooms: () => ({ guild_id: '0-1', rooms }),
    matrix_sim_post: (a) => { posts.push(a); return { posted: true }; },
  });
  const { sw, $, click } = s;
  click($('share')); click($('post-to'));
  await tick(30);
  const rows = () => [...$('post-rooms').querySelectorAll('.sim-room')];
  check('Share ▸ Post lists your rooms, each a radio row', $('sim-dialog').getAttribute('role') === 'dialog' && /SHARE BATTLE/.test(text($('sim-dialog'))) && rows().length === 4
    && $('post-rooms').getAttribute('role') === 'radiogroup' && /SPEARPOINT · DIFFICULT/.test(text($('post-what'))) && /JPEG · DIRECT/.test(text(rows()[0])));
  check('…nothing is picked for you: Post waits', s.off($('post-send')) && text($('post-send')) === 'POST' && !$('post-rooms').querySelector('input:checked'));
  click($('post-send'));
  await tick(10);
  check('…and a press before a pick posts nowhere', posts.length === 0);
  $('post-find').value = '1-19'; $('post-find').dispatchEvent(new sw.Event('input', { bubbles: true }));
  check('the find field: a player id whole, never part of one (1-19 is inside 1-195)', rows().length === 0 && /NO ROOM BY THAT NAME/.test(text($('post-rooms'))));
  $('post-find').value = 'oper'; $('post-find').dispatchEvent(new sw.Event('input', { bubbles: true }));
  check('…or by name', rows().length === 1 && /OPERATIONS/.test(text(rows()[0])));
  const radio = rows()[0].querySelector('input');
  radio.checked = true; radio.dispatchEvent(new sw.Event('change', { bubbles: true }));
  check('a pick names where it posts', !s.off($('post-send')) && text($('post-send')) === 'POST TO OPERATIONS');
  click($('post-send'));
  await tick(20);
  check('Post sends the battle code to that room — no words of ours', posts.length === 1 && posts[0].roomId === '!ops:h' && posts[0].guildId === '0-1' && posts[0].battle && posts[0].result === null
    && Object.keys(posts[0]).sort().join() === 'battle,guildId,result,roomId' && !$('sim-dialog') && /POSTED TO OPERATIONS/.test(text($('message'))));
  click($('share')); click($('post-to'));
  await tick(20);
  click($('post-copy'));
  await tick(20);
  check('…Copy link is beside it', !$('sim-dialog') && /^https:\/\/structs\.app\/sim\//.test((sw.__copied || []).slice(-1)[0] || ''));
  s.close();
  const failing = await simulator(null, { matrix_sim_rooms: () => { throw new Error('Comms is signed out'); } });
  failing.click(failing.$('share')); failing.click(failing.$('post-to'));
  await tick(30);
  check('signed out: the list says why, in the app\'s own words', /COMMS IS SIGNED OUT/.test(text(failing.$('post-rooms'))) && failing.off(failing.$('post-send')));
  failing.close();
}

{
  console.log('\n— Play live');
  const opened = [];
  const rooms = [{ room_id: '!g:h', name: 'General' }, { room_id: '!dm:h', name: 'JPEG', player_id: '1-61', section: 'direct' }];
  let hold = null;
  const s = await simulator(null, {
    matrix_sim_rooms: () => ({ guild_id: '0-1', rooms }),
    matrix_sim_live_open: (a) => { opened.push(a); return new Promise((res) => { hold = () => res({ guild_id: '0-1', room_id: a.roomId || '!dm:h', invite_event: '$inv', match_room: '!m:h', block_ms: 4000, me: '@1-1:h', guest: null }); }); },
    matrix_timeline: () => ({ messages: [] }),
  });
  const { sw, $, click } = s;
  click($('play-live'));
  await tick(30);
  const rows = () => [...$('live-rooms').querySelectorAll('.sim-room')];
  check('Play live: what will be played, your DMs first, then the rooms', /PLAY LIVE/.test(text($('sim-dialog'))) && /SPEARPOINT · 9 V 9 · 4 S BLOCKS/.test(text($('live-what')))
    && rows().map(text).join(' | ') === 'JPEG · DIRECT | GENERAL' && s.off($('live-send')) && text($('live-send')) === 'INVITE', rows().map(text).join(' | '));
  $('live-find').value = '1-4410'; $('live-find').dispatchEvent(new sw.Event('input', { bubbles: true }));
  check('…a player id with no DM yet is a row of its own', rows().length === 1 && /PLAYER 1-4410/.test(text(rows()[0])));
  $('live-find').value = ''; $('live-find').dispatchEvent(new sw.Event('input', { bubbles: true }));
  const pick = (i) => { const r = rows()[i].querySelector('input'); r.checked = true; r.dispatchEvent(new sw.Event('change', { bubbles: true })); };
  pick(1);
  check('a room: anyone there may take it', text($('live-send')) === 'OPEN IN GENERAL' && $('live-send').title === 'Anyone in General may take it');
  pick(0);
  check('a DM: the invite is for the one person', text($('live-send')) === 'INVITE JPEG' && !s.off($('live-send')));
  click($('live-send')); click($('live-send'));
  await tick(20);
  check('Invite opens ONE match: this battle, 4 s blocks, in their DM', opened.length === 1 && opened[0].roomId === '!dm:h' && opened[0].blockMs === 4000 && Code.decode(opened[0].battle).seed === 'spearpoint'
    && s.off($('live-send')), JSON.stringify(opened).slice(0, 200));
  hold();
  await tick(40);
  check('…and the lobby takes the window: the step is Lobby, the round is Live', !$('sim-dialog') && text($('sim-left').querySelector('[aria-current="step"]')) === 'LOBBY'
    && /^LIVE · /.test(text($('sim-mode'))) && /PLAYERS · 1 OF 2/.test(s.left()) && /WAITING FOR SOMEONE TO ACCEPT/.test(s.left()) && text($('start')) === 'READY' && !$('play-live'));
  check('…its invite withdrawn on Leave', (click($('leave')), await tick(20), s.calls.some((c) => c[0] === 'matrix_sim_live_status' && c[1].frame.state === 'cancelled'))
    && s.calls.some((c) => c[0] === 'matrix_sim_live_close') && text($('sim-mode')) === 'SIMULATOR');
  s.close();
}

{
  console.log('\n— a new battle handed over during a live one');
  const frames = [];
  const s = await simulator({ kind: 'live', role: 'guest', guild_id: '0-1', room_id: '!r:h', invite_event: '$inv', match_room: '!m:h', battle, block_ms: 4000,
    host: '@1-61:h', host_name: 'JPEG', host_pfp: null, me: '@1-1:h' }, {
    matrix_sim_live_send: (a) => { frames.push(a.frame); return {}; }, matrix_timeline: () => ({ messages: [] }),
  });
  await tick(50);
  s.setPending({ kind: 'addressed', player_id: '1-9', name: 'T.Xue', pfp_attrs: null });
  await s.sw.Simulator.takeContext();
  await tick(30);
  check('what arrives takes the board: the live battle is left the way Leave leaves one', frames.some((f) => f.kind === 'leave') && s.calls.some((c) => c[0] === 'matrix_sim_live_close')
    && text(s.$('sim-mode')) === 'SIMULATOR' && /FOR T\.XUE/.test(text(s.$('addressed'))));
  s.close();
}

{
  console.log('\n— raid mode: a planet as it stands');
  const fx = JSON.parse(read('scripts/harness-tests/simraid-b7.fixture.json'));
  const snap = fx.frames[Object.keys(fx.frames)[0]];
  const s = await simulator(null, {
    mcp_raid_state: (a) => (a.planetId ? { snapshot: snap } : null),
    mcp_roster: () => ({ rows: [] }), mcp_board_prices: () => fx.prices, list_hash_tasks: () => ({ tasks: [] }),
  });
  const { sw, $, click } = s;
  sw.localStorage.setItem('structs.sim.raid', JSON.stringify({ planet: snap.planet_id, seed: fx.seed, at_ms: Date.now() }));
  await sw.SimRaidView.open(sw.SimRaidView.handoff());
  await tick(30);
  check('the hand-off is taken once and opens the planet', sw.localStorage.getItem('structs.sim.raid') === null && sw.Simulator.screen() === 'raid' && sw.SimRaidView.state.planet === snap.planet_id);
  check('…the middle is the real map of that planet, as it was read', new RegExp('^raidview\\.html\\?planet=' + snap.planet_id + '&label=sim&embed=1&hud=0').test($('board').getAttribute('src'))
    && !/sim=1/.test($('board').getAttribute('src')) && (await s.ask('mcp_raid_state')).value.snapshot === snap && (await s.ask('mcp_roster')).value.rows.length === 0, $('board').getAttribute('src'));
  check('…left: the planet, the lineup, the wait, Simulate', /RAID/.test(text($('sim-left').querySelector('.sui-screen-nav-item'))) && new RegExp('PLANET ' + snap.planet_id).test(text($('raid-head')))
    && /DEFENDERS\d/.test(s.left()) && /LINEUP/.test(s.left()) && /WAIT/.test(s.left()) && /SIMULATE 20 RUNS/.test(text($('sim-left-foot'))), s.left());
  const r = sw.SimRaidView.state.result;
  check('…right: the result of the runs, and each run', !!r && r.lands_first != null && new RegExp('LANDED' + r.lands_first + ' OF ' + r.of).test(s.right())
    && /RUNS · 20/.test(s.right()) && $('sim-right').querySelectorAll('table tbody tr').length === 5 && /15 MORE/.test(s.right()), s.right().slice(0, 300));
  click([...$('sim-right').querySelectorAll('a')].filter((a) => /MORE/.test(text(a)))[0]);
  check('…all of them on demand', $('sim-right').querySelectorAll('table tbody tr').length === 20);
  click($('sim-left').querySelector('[data-wait] a.sx-chip:nth-child(2)'));
  await sw.SimRaidView.simulate();
  check('…a second lineup keeps the previous one beside it', sw.SimRaidView.state.wait === 10 && !!$('raid-prev') && /PREVIOUS/.test(text($('raid-prev'))));
  click($('raid-back'));
  check('Battle setup leaves it: the fleet duel again', sw.Simulator.screen() === 'setup' && !!$('encounters') && /sim=1/.test($('board').getAttribute('src')) && (await s.ask('mcp_raid_state')).value.snapshot.sim === true);
  s.close();
}

/* ── 5. Live: the host's board, replayed on the other side ─────────────── */
{
  console.log('\n— live: ticks and moves');
  const ldom = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only' });
  const lw = ldom.window;
  for (const f of ['simulator-types.js', 'simulator-chain.js', 'simulator-host.js', 'simulator-live.js']) lw.eval(read('frontend/' + f));
  const T = Object.fromEntries(lw.SimulatorTypes.types.map((t) => [t.type, t.id]));
  const S = (id, name, owner, ambit, slot = 0) => ({ id, typeId: T[name], owner, ambit, slot, protects: null });
  const chain = new lw.SimulatorChain({ types: lw.SimulatorTypes.types, seed: 'live', height: 500,
    players: [{ id: '1-1', fleetId: '9-1', charge: 20 }, { id: '1-2', fleetId: '9-2', charge: 20 }],
    structs: [S('5-1', 'Command Ship', '1-1', 'space'), S('5-2', 'Battleship', '1-1', 'space'), S('5-3', 'Command Ship', '1-2', 'space'), S('5-4', 'Starfighter', '1-2', 'space')] });
  const host = new lw.SimulatorHost({ chain, you: { id: '1-1', name: 'You' }, cpu: { id: '1-2', name: 'JPEG', label: 'JPEG’s fleet' }, label: 'sim', blockMs: 6000, ai: null, frame: () => null });
  const sent = [];
  const link = lw.SimLive.HostLink(host, (f) => sent.push(f));
  host.start();
  host.block();
  const tick = sent.filter((f) => f.kind === 'tick').pop();
  const snap = tick && tick.events.find((e) => e[0] === 'raid-snapshot');
  check('a block goes out as one tick of the board\'s own events', tick && tick.v === 1 && typeof tick.block === 'number' && tick.events.some((e) => e[0] === 'raid-block'));
  check('…its snapshot without the struct type encyclopedia', snap && snap[1].snapshot && !snap[1].snapshot.struct_types && snap[1].snapshot.structs.length === 4);
  check('…and no computer: the host runs with nobody deciding for the other fleet', host.ai === null && host.cpu.label === 'JPEG’s fleet');

  const types = Object.fromEntries(lw.SimulatorTypes.types.map((t) => [t.id, lw.SimulatorHost.spectatorType(t)]));
  const moves = [];
  const posted = [];
  const guest = new lw.SimLive.RemoteHost({ role: 'guest', label: 'sim', types, initial: host.snapshot(), frame: () => ({ postMessage: (m) => posted.push(m) }),
    players: { host: { name: 'Marklifer' }, guest: { name: 'JPEG' } }, send: (f) => moves.push(f) });
  guest.tick(tick);
  const seen = await guest.invoke('mcp_raid_state', {});
  const mine = seen.snapshot.structs.filter((s) => s.owner === '1-2');
  check('the guest sees its own fleet on the left, as "Your fleet"', mine.length === 2 && mine.every((s) => s.side === 'defender') && seen.snapshot.owner === '1-2' && seen.snapshot.owner_label === 'Your fleet');
  check('…struct types filled from its own catalogue', Object.keys(seen.snapshot.struct_types).length >= 3);
  check('…the ticks replayed into its board as events', posted.some((m) => m.kind === 'event' && /^raid-block::sim$/.test(m.name)));
  const roster = await guest.invoke('mcp_roster', {});
  check('…and it controls the guest\'s fleet only', roster.rows.length === 1 && roster.rows[0].player_id === '1-2');
  check('standing and fielded read "you" as the guest', guest.standing()['1-1'] === 2 && guest.fielded['1-1'] === 2);

  const said = await guest.invoke('mcp_struct_act', { player: '1-2', action: 'attack', args: { attacker_id: '5-3', target_id: '5-2', weapon: 'primary' } });
  check('a guest\'s action leaves as a move frame', moves.length === 1 && moves[0].kind === 'move' && moves[0].action === 'attack' && /submitted/.test(said));
  let refused = null;
  try { await guest.invoke('mcp_struct_act', { player: '1-1', action: 'attack', args: {} }); } catch (e) { refused = String(e.message || e); }
  check('…and only for the guest\'s own fleet', /no key/.test(refused || ''));
  link.move(moves[0]);
  const before = chain.structs['5-2'].health;
  host.block();
  const hit = chain.structs['5-2'].health < before || chain.lastBlock === undefined;
  check('the host applies it as the guest\'s transaction in the next block', hit, 'health ' + before + ' → ' + chain.structs['5-2'].health);

  host.forfeit();
  const end = { v: 1, kind: 'end', winner: 'guest', forfeit: true, summary: host.summary() };
  guest.end(end);
  const sum = guest.summary();
  check('the host giving up is the guest\'s victory, in the guest\'s terms', guest.finished.winner === 'you' && guest.finished.forfeit && sum.fielded['1-1'] === 2);

  /* A rate-limited homeserver: one send in flight, blocks merge behind it. */
  {
    const chain2 = new lw.SimulatorChain({ types: lw.SimulatorTypes.types, seed: 'slow', height: 500,
      players: [{ id: '1-1', fleetId: '9-1', charge: 20 }, { id: '1-2', fleetId: '9-2', charge: 20 }],
      structs: [S('5-1', 'Command Ship', '1-1', 'space'), S('5-3', 'Command Ship', '1-2', 'space')] });
    const host2 = new lw.SimulatorHost({ chain: chain2, you: { id: '1-1', name: 'You' }, cpu: { id: '1-2', name: 'JPEG' }, label: 'sim', blockMs: 4000, ai: null, frame: () => null });
    const out = [], waiting = [];
    const settle = () => new Promise((r) => setTimeout(r, 0));
    const link2 = lw.SimLive.HostLink(host2, (f) => { out.push(f); return new lw.Promise((res) => waiting.push(res)); });
    host2.start();
    host2.block(); host2.block(); host2.block();
    check('while a tick waits on the homeserver, later blocks hold back', out.length === 1, out.length + ' sent');
    link2.after({ v: 1, kind: 'end', winner: 'draw' });
    waiting.shift()();
    await settle();
    const merged = out[1];
    check('…then leave as ONE tick carrying every block they missed', out.length === 2 && merged.kind === 'tick' && merged.events.filter((e) => e[0] === 'raid-block').length === 3);
    check('…and the end waits behind them', out.length === 2);
    waiting.shift()();
    await settle();
    check('…going out last, once the ticks before it have', out.length === 3 && out[2].kind === 'end');
  }
  const watcher = new lw.SimLive.RemoteHost({ role: 'watch', label: 'sim', types, initial: host.snapshot(), frame: () => null, players: { host: { name: 'Marklifer' }, guest: { name: 'JPEG' } }, send: () => { throw new Error('a watcher sends nothing'); } });
  watcher.end(end);
  let wrefused = null;
  try { await watcher.invoke('mcp_struct_act', { player: '1-2', action: 'attack', args: {} }); } catch (e) { wrefused = String(e.message || e); }
  check('a watcher sees it from the host\'s side and cannot act', watcher.finished.winner === 'cpu' && /watching/.test(wrefused || '') && (await watcher.invoke('mcp_roster', {})).rows.length === 0);
  host.destroy(); guest.destroy(); watcher.destroy();
}

{
  console.log('\n— live: the guest\'s simulator');
  const frames = [];
  // A real match runs at 4 s, which no battle link can hold; uneven charge
  // tells the host's side of the battle from the guest's.
  const lopsided = Code.encode(Object.assign({}, config, { charge: { player: 9, computer: 6 } }));
  const s = await simulator({ kind: 'live', role: 'guest', guild_id: '0-1', room_id: '!r:h', invite_event: '$inv', match_room: '!m:h', battle: lopsided, block_ms: 4000,
    host: '@1-61:h', host_name: 'JPEG', host_pfp: null, me: '@1-1:h' }, {
    matrix_sim_live_send: (a) => { frames.push(a.frame); return { event_id: '$x' }; },
    matrix_timeline: () => ({ messages: [{ event_id: '$c1', sender: '@1-61:h', sender_name: 'JPEG', kind: 'text', body: 'gl', ts: 1 }] }),
  });
  await tick(50);
  const { sw, $, subs, click } = s;
  const fire = (frame, sender = '@1-61:h') => (subs['matrix::sim'] || []).forEach((cb) => cb({ payload: { room_id: '!m:h', sender, frame } }));
  check('joining says hello to the host', frames.some((f) => f.kind === 'hello'));
  check('the lobby: the match, both seats, the fleets fixed', text($('sim-mode')) === 'LIVE · JPEG' && /LIVE BATTLE/.test(text($('challenge-head'))) && /BLOCK TIME4 S/.test(text($('challenge')))
    && /CHARGE6 · 9/.test(text($('challenge'))) && /LOBBY/.test(text($('challenge'))) && /FLEETS FIXED/.test(text($('challenge')))
    && $('seats').querySelectorAll('.sim-seat').length === 2 && /JPEG/.test(text($('seats'))) && /YOU/.test(text($('seats'))) && !$('encounters') && !$('unlock'), s.left());
  check('…the launch key says Ready', text($('start')) === 'READY' && !s.off($('start')));
  const tabNames = () => [...$('sim-tabs').querySelectorAll('a')].map(text);
  check('…the conversation with the host is a tab beside the map', tabNames().join(' ') === 'SLOT FLEET JPEG');
  click([...$('sim-tabs').querySelectorAll('a')][2]);
  check('…what has been said, theirs marked, and a line to answer', /gl/.test(text($('sim-right-top'))) && $('sim-right-top').querySelector('.sim-msg .sui-text-destructive') && $('match-composer').closest('#sim-right-foot'));
  $('match-say').value = 'gl hf';
  $('match-say').dispatchEvent(new sw.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await tick(20);
  const said = s.calls.filter((c) => c[0] === 'matrix_send')[0];
  check('…what is typed there goes to the match room', said && said[1].roomId === '!m:h' && said[1].body === 'gl hf' && $('match-say').value === '');
  click($('start'));
  await tick(20);
  check('Ready tells the host', frames.some((f) => f.kind === 'ready' && f.ready === true) && text($('start')) === 'READY · WAITING', text($('start')));
  const hostSeat = () => text($('seats').querySelector('.sim-seat'));
  fire({ v: 1, kind: 'ready', ready: true }, '@1-99:h');
  check('…a frame from anyone but the host is ignored', /JPEGNOT READY/.test(hostSeat()), hostSeat());
  fire({ v: 1, kind: 'ready', ready: true });
  check('…the host\'s own ready shows on its seat', /JPEGREADY/.test(hostSeat()), hostSeat());
  fire({ v: 1, kind: 'start', battle: lopsided, block_ms: 4000 });
  await tick(30);
  const rh = sw.Simulator.getHost();
  check('the host\'s start begins the battle here, the board replaying its ticks', sw.Simulator.screen() === 'battle' && rh instanceof sw.SimLive.RemoteHost);
  await tick(3200);
  check('left: you, the clock, the match\'s facts', /YOU/.test(s.left()) && /AGAINSTJPEG/.test(text($('live-facts'))) && /RULESSPEARPOINT · 4 S/.test(text($('live-facts')))
    && /RECORD0 : 0/.test(text($('live-facts'))) && /BLOCK \d+ · 4 S/.test(s.left()), s.left());
  check('…no pause for a battle between two: Offer a draw and Resign', !$('pause') && text($('draw')) === 'OFFER A DRAW' && text($('end')) === 'RESIGN');
  check('right: the opponent, and the conversation beside the battle', /JPEG/.test(text($('sim-right-top').querySelector('.sim-who'))) && tabNames().join(' ') === 'JPEG LOG FLEET'
    && /gl/.test(text($('sim-right-top'))) && !!$('match-composer').closest('#sim-right-foot'));
  {
    let ticks = 0;
    const orig = rh.tick.bind(rh);
    rh.tick = (f) => { ticks++; orig(f); };
    const t7 = { v: 1, kind: 'tick', block: 501, events: [], sid: 'h1', seq: 7 };
    fire(t7); fire(Object.assign({}, t7));
    check('a tick that arrives both ways (direct and the room) is replayed once', ticks === 1, ticks + ' replays');
    fire({ v: 1, kind: 'tick', block: 500, events: [], sid: 'h1', seq: 6 });
    check('…and one older than the board shows is not replayed at all', ticks === 1);
    check('every frame this side sends carries its session and sequence', frames.length > 0 && frames.every((f) => typeof f.sid === 'string' && typeof f.seq === 'number'));
  }
  click($('draw'));
  await tick(10);
  check('Offer a draw goes to the host as a frame, and waits', frames.some((f) => f.kind === 'draw' && f.offer === true) && text($('draw')) === 'DRAW OFFERED' && s.off($('draw')));
  fire({ v: 1, kind: 'draw', accept: false });
  check('…declined: said, and the offer can be made again', /JPEG DECLINED THE DRAW/.test(text($('message'))) && text($('draw')) === 'OFFER A DRAW' && !s.off($('draw')));
  fire({ v: 1, kind: 'draw', offer: true });
  check('the host\'s offer asks over the map', !!$('draw-ask') && /JPEG OFFERS A DRAW/.test(s.over()));
  click($('draw-no'));
  await tick(10);
  check('…Decline answers it', !$('draw-ask') && frames.some((f) => f.kind === 'draw' && f.accept === false));
  rh.end({ v: 1, kind: 'end', winner: 'guest', summary: { stats: {}, lost: { '1-1': 4, '1-2': 1 }, fielded: { '1-1': 9, '1-2': 9 }, kills: [] } });
  await tick(2700);
  check('the host\'s end is the debrief: you beat them, in the head-to-head', sw.Simulator.screen() === 'debrief' && text($('verdict')) === 'VICTORY' && /YOU BEAT JPEG/.test(text($('h2h')))
    && /YOU1/.test(text($('h2h'))) && /JPEG0/.test(text($('h2h'))), text($('h2h')));
  check('…from the guest\'s side: its own losses, the host by name', /YOU LOST1OF 9/.test(text($('tallies'))) && /THEY LOST4OF 9/.test(text($('tallies'))) && /JPEG · 9 LEFT/.test(text($('db-them'))), text($('tallies')));
  check('…its facts read the match\'s 4 s, while the board keeps the battle\'s own block time', /· 4 S$/.test(text($('debrief-meta'))) && sw.Simulator.getSettings().blockMs === config.blockMs);
  check('…no rematch, edit or swap for a guest: its launch is New encounter', text($('db-rematch')) === 'NEW ENCOUNTER' && !$('db-edit') && !$('db-swap') && !$('db-new') && !$('db-harder'));
  click($('db-copy'));
  await tick(20);
  {
    const got = (sw.__copied || []).slice(-1)[0] || '';
    const m = /^Victory vs JPEG · \d\d:\d\d · \d+ blocks? · lost 1 of 9 — https:\/\/structs\.app\/sim\/([A-Za-z0-9_-]+)$/.exec(got);
    const d = m && Code.decode(m[1]);
    check('Copy link after a live battle: the line against the person, then the battle from your own side — no results code (it reads You v Computer)',
      !!d && d.blockMs === config.blockMs && d.charge.player === 6 && d.charge.computer === 9, got);
  }
  s.close();
}

{
  console.log('\n— live: the host\'s simulator');
  const frames = [], statuses = [], opened = [];
  const s = await simulator({ kind: 'addressed', player_id: '1-61', name: 'JPEG', pfp_attrs: null }, {
    matrix_sim_live_open: (a) => { opened.push(a); return { guild_id: '0-1', room_id: '!dm:h', match_room: '!m:h', invite_event: '$inv', me: '@1-1:h', block_ms: 4000, guest: { user_id: '@1-61:h', name: 'JPEG' } }; },
    matrix_sim_live_send: (a) => { frames.push(a.frame); return { event_id: '$x' }; },
    matrix_sim_live_status: (a) => { statuses.push(a.frame); return { event_id: '$s' }; },
    matrix_person: (a) => ({ user_id: a.userId, name: 'JPEG', pfp_attrs: null, player_id: '1-61' }),
    matrix_timeline: () => ({ messages: [] }),
  });
  await tick(50);
  const { sw, $, subs, click } = s;
  const fire = (frame, sender = '@1-61:h') => (subs['matrix::sim'] || []).forEach((cb) => cb({ payload: { room_id: '!m:h', sender, frame } }));
  click($('play-live'));
  await tick(30);
  // No DM with them yet (no rooms here): their own row, picked.
  check('addressed: Play live has them picked, a DM or not', $('live-rooms').querySelector('input:checked') && text($('live-send')) === 'INVITE JPEG' && !s.off($('live-send')));
  click($('live-send'));
  await tick(30);
  check('…which opens a match by code, for that player, at 4 s blocks', opened.length === 1 && opened[0].toPlayer === '1-61' && !opened[0].roomId && opened[0].battle && opened[0].blockMs === 4000);
  check('the host waits in the lobby for them', !$('sim-dialog') && !$('play-live') && /LIVE BATTLE/.test(s.left()) && /WAITING FOR JPEG/.test(s.left()) && /FOR JPEG/.test(text($('checks'))), text($('checks')));
  fire({ v: 1, kind: 'hello' }, '@1-99:h');
  check('…a stranger\'s hello is not the invited guest', /WAITING FOR JPEG/.test(s.left()));
  fire({ v: 1, kind: 'hello' });
  await tick(20);
  check('the guest\'s hello seats them, named from the chain', !/WAITING FOR/.test(s.left()) && /PLAYERS · 2 OF 2/.test(s.left()) && statuses.some((f) => f.state === 'lobby' && f.guest === '@1-61:h'));
  click($('start'));
  fire({ v: 1, kind: 'ready', ready: true });
  await tick(30);
  check('both ready: the host says start and the room hears it is live', frames.some((f) => f.kind === 'start' && f.battle) && statuses.some((f) => f.state === 'live'));
  const h = sw.Simulator.getHost();
  check('…and the battle runs here, with no computer', sw.Simulator.screen() === 'battle' && h && h.ai === null && h.cpu.name === 'JPEG');
  await tick(3200);
  h.scheduleBlock = () => {};
  h.block();
  await tick(20);
  check('each block is a tick to the match room', frames.some((f) => f.kind === 'tick'));
  check('…the line says how it travels', /LINERELAYED/.test(text($('live-facts'))), text($('live-facts')));
  fire({ v: 1, kind: 'draw', offer: true }, '@1-99:h');
  check('a watcher has no say: its draw offer is nothing', !$('draw-ask'));
  fire({ v: 1, kind: 'draw', offer: true });
  check('the guest offers a draw: asked over the map', !!$('draw-ask') && /JPEG OFFERS A DRAW/.test(s.over()));
  click($('draw-yes'));
  await tick(2700);
  check('Accept: the host — the chain — calls the draw, and the room hears it ended', h.finished && h.finished.winner === 'draw' && h.finished.agreed === true
    && frames.some((f) => f.kind === 'end' && f.winner === 'draw') && statuses.some((f) => f.state === 'ended' && f.winner === null));
  check('…and the debrief says it was agreed', sw.Simulator.screen() === 'debrief' && text($('verdict')) === 'DRAW' && text($('reason')) === 'DRAW AGREED' && /A DRAW WITH JPEG · AGREED/.test(text($('h2h'))), text($('h2h')));
  check('…the battle ran at the match\'s 4 s; the board keeps the battle\'s own block time', h.blockMs === 4000 && /· 4 S$/.test(text($('debrief-meta')))
    && sw.Simulator.getSettings().blockMs === Code.decode(opened[0].battle).blockMs);
  click($('db-post-to'));
  await tick(20);
  check('Post carries the line against the person', !!$('sim-dialog') && /^DRAW VS JPEG/.test(text($('post-what'))), text($('post-what')));
  sw.Simulator.social.closePost();
  check('…a live host\'s launch is the rematch, by name', text($('db-rematch')) === 'REMATCH JPEG' && !$('db-edit'));
  click($('db-rematch'));
  await tick(30);
  check('Rematch opens the next match: the same battle, at 4 s', opened.length === 2 && opened[1].battle === opened[0].battle && opened[1].blockMs === 4000,
    JSON.stringify(opened.map((o) => [o.battle && o.battle.slice(0, 12), o.blockMs])));
  // A guest that leaves mid-battle forfeits.
  fire({ v: 1, kind: 'hello' });
  await tick(20);
  click($('start'));
  fire({ v: 1, kind: 'ready', ready: true, sid: 'g2', seq: 1 });
  await tick(3300);
  const h2 = sw.Simulator.getHost();
  fire({ v: 1, kind: 'leave', forfeit: true });
  await tick(100);
  check('the guest leaving is the host\'s win, posted back as ended', h2 && h2 !== h && h2.finished && h2.finished.winner === 'you' && statuses.some((f) => f.state === 'ended' && f.winner === '@1-1:h')
    && frames.some((f) => f.kind === 'end' && f.winner === 'host') && /YOU BEAT JPEG/.test(text($('h2h'))) && /YOU1/.test(text($('h2h'))), text($('h2h')));
  s.close();
}

/* ── The direct line: two SimRTC ends over a fake RTCPeerConnection ────── */
{
  console.log('\n— live: the direct line');
  const rdom = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only' });
  const rw = rdom.window;
  // An in-memory peer connection: an offer names its maker, the answer joins
  // the two ends' channels. Enough to drive the handshake and the frames.
  const made = {};
  let n = 0;
  class Chan {
    constructor() { this.readyState = 'connecting'; this.peer = null; }
    send(d) { const p = this.peer; setTimeout(() => p.onmessage && p.onmessage({ data: d }), 0); }
    close() { this.readyState = 'closed'; if (this.onclose) this.onclose(); }
    open() { this.readyState = 'open'; if (this.onopen) this.onopen(); }
  }
  class PC {
    constructor(cfg) { this.cfg = cfg; this.id = ++n; this.iceGatheringState = 'complete'; this.signalingState = 'stable'; this.connectionState = 'new'; }
    createDataChannel() { this.ch = new Chan(); return this.ch; }
    createOffer() { return Promise.resolve({ type: 'offer', sdp: 'v=0 offer ' + this.id }); }
    createAnswer() { return Promise.resolve({ type: 'answer', sdp: 'v=0 answer ' + this.id }); }
    setLocalDescription(d) { this.localDescription = d; if (d.type === 'offer') { this.signalingState = 'have-local-offer'; made[d.sdp] = this; } return Promise.resolve(); }
    setRemoteDescription(d) {
      if (d.type === 'offer') { this.offerer = made[d.sdp]; this.offerer.answerer = this; }
      else {
        const mine = this.ch, theirs = new Chan();
        mine.peer = theirs; theirs.peer = mine;
        this.answerer.ondatachannel({ channel: theirs });
        setTimeout(() => { mine.open(); theirs.open(); }, 0);
      }
      return Promise.resolve();
    }
    addEventListener() {}
    addIceCandidate() { return Promise.resolve(); }
    close() {}
  }
  rw.eval(read('frontend/simulator-rtc.js'));
  const noRtc = rw.SimRTC({ signal: () => {}, onFrame: () => {} });
  check('no RTCPeerConnection: unsupported, and every send says so (the room carries it)', !noRtc.supported() && noRtc.send({ v: 1, kind: 'ping' }) === false);
  rw.RTCPeerConnection = PC;
  const wire = [], gotHost = [], gotGuest = [], states = { host: [], guest: [] };
  let host, guest;
  host = rw.SimRTC({ iceServers: () => Promise.resolve([{ urls: ['turn:t.example'], username: 'u', credential: 'c' }]),
    signal: (f) => { wire.push(f); guest.signal(f); }, onFrame: (f) => gotHost.push(f), onState: (st) => states.host.push(st) });
  guest = rw.SimRTC({ iceServers: () => Promise.resolve([]),
    signal: (f) => { wire.push(f); host.signal(f); }, onFrame: (f) => gotGuest.push(f), onState: (st) => states.guest.push(st) });
  check('before the line opens, a send falls to the room', host.send({ v: 1, kind: 'ping' }) === false);
  host.start();
  await tick(30);
  check('the handshake is two room frames: one offer, one answer, candidates inside', wire.length === 2 && wire[0].kind === 'rtc' && wire[0].desc.type === 'offer' && wire[1].desc.type === 'answer');
  check('…and both ends open', host.state() === 'open' && guest.state() === 'open', states.host.join('>') + ' / ' + states.guest.join('>'));
  check('…the homeserver\'s TURN when it has one, public STUN when it has none', made['v=0 offer 1'].cfg.iceServers[0].urls[0] === 'turn:t.example'
    && made['v=0 offer 1'].answerer.cfg.iceServers[0].urls[0].startsWith('stun:'));
  check('then frames go player to player', host.send({ v: 1, kind: 'tick', block: 9, events: [] }) && guest.send({ v: 1, kind: 'move', action: 'attack', args: {} }));
  await tick(10);
  check('…and arrive whole', gotGuest.length === 1 && gotGuest[0].kind === 'tick' && gotHost.length === 1 && gotHost[0].action === 'attack');
  const chan = made['v=0 offer 1'].ch.peer;
  chan.onmessage({ data: JSON.stringify({ v: 1, kind: 'rtc', desc: {} }) });
  chan.onmessage({ data: JSON.stringify({ v: 2, kind: 'tick' }) });
  chan.onmessage({ data: '{not json' });
  chan.onmessage({ data: JSON.stringify({ v: 1, kind: 'ping', pad: 'x'.repeat(70000) }) });
  check('what arrives is checked like a room frame: kind, version, size', gotGuest.length === 1);
  guest.signal({ v: 1, kind: 'rtc', desc: { type: 'offer', sdp: 'v=0 offer 99' } });
  check('a second offer is not a renegotiation: one line per battle', guest.state() === 'open');
  made['v=0 offer 1'].ch.close();
  check('a line that drops says so — lost — and sends fall to the room again', host.state() === 'lost' && host.send({ v: 1, kind: 'ping' }) === false);
  guest.close();
  check('closed is closed', guest.state() === 'closed' && guest.send({ v: 1, kind: 'ping' }) === false);
}


{
  console.log('\n— live: the invite in Comms');
  const v = (extra) => Object.assign({ frame: Object.assign({}, frame, { kind: 'invite', match: '!m:h', block_ms: 6000 }), me, author: { name: 'Marklifer', self: false }, ts: Date.now() }, extra);
  const open = Card.inviteRow(v({}), { onAccept: () => {}, onWatch: () => {} });
  check('an open invite: anyone may Accept', Card.inviteState(v({})) === 'open' && [...open.querySelectorAll('.pc-act')].map((a) => a.title).join(',') === 'Accept');
  check('…addressed to you: For you', Card.inviteState(v({ frame: Object.assign({}, frame, { kind: 'invite', match: '!m:h', block_ms: 6000, to: [me] }) })) === 'for-you');
  check('…to someone else: no Accept', Card.inviteState(v({ frame: Object.assign({}, frame, { kind: 'invite', match: '!m:h', block_ms: 6000, to: ['@1-9:h'] }) })) === 'theirs');
  check('…your own: Waiting', Card.inviteState(v({ author: { name: 'You', self: true } })) === 'waiting');
  check('…untaken for a quarter hour: Lapsed', Card.inviteState(v({ ts: Date.now() - 16 * 60 * 1000 })) === 'lapsed');
  const liveRow = Card.inviteRow(v({ live: { state: 'live', guest_name: 'JPEG' } }), { onAccept: () => {}, onWatch: () => {} });
  check('playing: Live, who v whom, and Watch', /Marklifer v JPEG/.test(text(liveRow.querySelector('.pc-id'))) && text(liveRow.querySelector('.sui-badge')) === 'Live'
    && [...liveRow.querySelectorAll('.pc-act')].map((a) => a.title).join(',') === 'Watch');
  const ended = Card.inviteRow(v({ live: { state: 'ended', guest_name: 'JPEG', winner_name: 'JPEG' } }), {});
  check('over: who won', /JPEG won · Marklifer v JPEG/.test(text(ended.querySelector('.pc-id'))) && !ended.querySelector('.pc-act[title="Accept"]'));
}

console.log(failures ? failures + ' failing check(s)' : 'all checks passed');
process.exit(failures ? 1 : 0);
