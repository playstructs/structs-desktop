/* Structs Desktop — one shared, living state for the Console's frame and its rooms.
 *
 * Every screen of the new Console draws from here instead of reading for itself: one read of each kind is in flight at a
 * time, the app's own events nudge the ones they concern, and a timer is only the backstop. A read that fails keeps the
 * last good answer and says so (`err`); a thing nobody has read is null, never zero.
 *
 *   Live.watch(fn)      fn(state, what) on every change; returns the way to stop
 *   Live.state          { roster, needs, war, raids, power, repl, orders, feed, races } each { v, at, err }
 *   Live.poke('needs')  read one again now
 *   Live.sum()          the roster added up (pure: Live.pure.sum)
 *   Live.fights()       every raid we are in, ours and theirs, worst first
 */
(function () {
  'use strict';
  const S = window.ConsoleServices;
  /* name → [read, how often it is read again when no event says so (ms)]. `raids` asks the guild server for three pages
     and the chain for each live raid, so it is the slowest: our own raids come from the app's memory (war) and needs. */
  const READS = {
    roster: [() => S.rosterNow(), 15000],
    needs: [() => S.needsYou(), 60000],
    war: [() => S.combatRelationships(), 15000],
    orders: [() => S.orders(), 60000],
    repl: [() => S.capacity(), 60000],
    power: [() => S.powerOutlook(), 120000],
    feed: [() => S.recentActivity(60), 60000],
    raids: [() => S.raids(), 300000],
  };
  /* The app's event → what it changes. */
  const EVENTS = { 'needs-you-changed': ['needs', 'war'], 'orders-changed': ['orders'], 'feed-line': ['feed'], 'status-changed': ['orders'] };
  const RACE_MS = 20000, RACES = 6, LATE_MS = 45000;
  /* A read that never answers must not hold up the next one: after a while it counts as failed. */
  const timed = p => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error('No answer yet.')), LATE_MS); })]).finally(() => clearTimeout(t)); };

  const state = { races: new Map() };
  for (const k of Object.keys(READS)) state[k] = { v: null, at: 0, err: null };
  const watchers = new Set(), flying = new Map(), again = new Set();
  let timers = [], on = false, cache = {};

  /* A press lands on what it started on: a control redrawn between the press and the release is a new one, and the
     browser drops the click. So nothing is redrawn while a button or the space bar is down; it follows on release.
     A press held longer than a second and a half (a drag, a release outside the window) stops holding. */
  const kept = new Map();
  let down = 0;
  function calm(key, f) { if (down) kept.set(key, f); else f(); }
  function release() {
    if (!down) return;
    clearTimeout(down); down = 0;
    const L = [...kept.values()]; kept.clear();
    for (const f of L) { try { f(); } catch (e) { console.error(e); } }
  }
  const press = () => { clearTimeout(down); down = setTimeout(release, 1500); }, lift = () => { if (down) setTimeout(release, 0); };
  for (const [name, f] of [['pointerdown', press], ['pointerup', lift], ['pointercancel', lift], ['keydown', e => { if (e.key === ' ' && !e.repeat) press(); }], ['keyup', e => { if (e.key === ' ') lift(); }]]) window.addEventListener(name, f, true);
  window.addEventListener('blur', lift);

  function tell(what) {
    cache = {};
    calm('live ' + what, () => { for (const f of [...watchers]) { try { f(state, what); } catch (e) { console.error(e); } } });
  }
  function poke(name) {
    if (!READS[name]) return Promise.resolve();
    /* Asked for while one is on its way: that answer may be older than what changed, so one more follows it. */
    if (flying.has(name)) { again.add(name); return flying.get(name); }
    const slot = state[name];
    const p = timed(Promise.resolve().then(READS[name][0])).then(v => {
      if (v == null || typeof v !== 'object') throw new Error('No answer.');
      slot.v = v; slot.at = Date.now(); slot.err = null;
    }).catch(e => { slot.err = String((e && e.message) || e || 'Unavailable'); }).then(() => {
      flying.delete(name);
      tell(name);
      if (again.delete(name)) poke(name);
    });
    flying.set(name, p);
    return p;
  }

  /* ── Pure readings ─────────────────────────────────────────────────────── */
  const num = v => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  const add = (a, b) => (b === null ? a : (a === null ? 0 : a) + b);
  const isOurs = r => r && r.role !== 'primary';
  const behaviour = r => String((r && (r.behaviour || r.profile || r.role)) || '');

  /* One of a replicant's two daily runs, mine or refine: how many days in a row are proven, how many it takes, and today's
     step in a word (production.rs `word_of`). `risk`: it ends at midnight unless today's is proven; `stuck`: something is in
     the way of that now; `unread`: the app has not read it from the chain yet. null from an app that does not say. */
  const STEP = { done: 'Done today', open: 'Under way', todo: 'To do today', no_rig: 'No rig', no_ore: 'No ore', enough_ore: 'Enough ore in hand', under_raid: 'A raider is there', not_wanted: 'Does not refine', blocked: 'Rig not ready', dark: 'Dark', no_power: 'Too little power' };
  function run(r, kind) {
    const d = r && !r.err && r.day && r.day[kind];
    if (!Array.isArray(d)) return null;
    const at = num(d[0]), word = String(d[2] || ''), left = word === 'open' || word === 'todo', risk = at > 0 && word !== 'done';
    return { at, of: num(d[1]), word, unread: at === null || word === 'unread' || word === 'ore_unknown' || !STEP[word], left, risk, stuck: risk && (r.day.visited === true || !left), said: STEP[word] || 'Not read' };
  }
  /* The account's day, which ends at midnight UTC: how the steps stand, when the last one should be proven (null until a
     speed is measured), and what will not fit. `ends_`, `held`, `missing`: runs that end unless proven, runs with something
     in the way, steps the day is too short for, each [mine, refine]; `partial`: too many are unread for a total to mean
     much. `at`: when the roster was read. */
  function day(roster, at, now) {
    const d = roster && roster.day, c = d && d.count, ends = d ? num(d.ends_ms) : null;
    if (ends === null) return null;
    const list = k => (c && Array.isArray(c[k]) ? c[k].map(v => num(v) || 0) : null), of = l => (l ? l[0] + l[1] + l[2] : null);
    const mine = list('mine'), refine = list('refine'), mines = of(mine), refines = of(refine), todo = mine && refine ? mine[1] + mine[2] + refine[1] + refine[2] : null;
    const needs = c ? num(c.needs_secs) : null, per = todo ? needs / todo : num(d.rate_hps) ? 6e8 / d.rate_hps : null, on = d.hashing !== false;
    const partial = !!c && (num(c.unread) || 0) > ((mines || 0) + (refines || 0)) * .05, pair = v => (Array.isArray(v) ? v.map(n => num(n) || 0) : [0, 0]), two = v => v[0] + v[1], miss = c && c.miss, ending = pair(c && c.ends), held = pair(c && c.held), missing = on && miss ? pair(miss.steps) : [0, 0], unread = c ? num(c.unread) || 0 : 0;
    return { ends, off: d.off === true, left: Math.max(0, (ends - now) / 1000), mine, refine, mines, refines, todo, on, per, unread, partial, ending, held, risk: c ? two(ending) + two(held) : null, stuck: c ? two(held) : null,
      finish: on && needs !== null && !partial ? at + needs * 1000 : null, missing, miss: two(missing), lose: on && miss ? num(miss.runs) || 0 : 0, limited: !!(c && c.by_limit), hashing: c ? num(c.hash_secs) : null, signing: c ? num(c.sign_secs) : null, next: per !== null && mines !== null && !partial ? (mines + refines) * per : null, today: d.today || {}, before: Array.isArray(d.before) ? d.before : [] };
  }

  /* The roster added up. A row the last sweep could not read counts as unread and adds nothing. */
  function sum(rows) {
    const out = { n: 0, unread: 0, noPlanet: 0, dark: null, ore: null, alpha: null, by: new Map(), sectors: new Map(), planets: 0, me: null, dry: 0, work: 0 };
    let read = 0, said = 0, dark = 0;
    for (const r of rows || []) {
      if (!r || !r.player_id) continue;
      if (!isOurs(r)) out.me = r; else {
        out.n++;
        const b = behaviour(r); out.by.set(b, (out.by.get(b) || 0) + 1);
        if (r.err) out.unread++;
        else if (!r.planet_id && b !== 'founder') out.noPlanet++;
      }
      if (r.err) continue;
      out.ore = add(out.ore, num(r.ore)); out.alpha = add(out.alpha, num(r.alpha_ualpha));
      read++;
      if (typeof r.dark === 'boolean') { said++; if (r.dark) dark++; else if (isOurs(r) && r.planet_id) out.work++; }
      if (!r.planet_id) continue;
      out.planets++;
      if (num(r.planet_ore) === 0) out.dry++;
      const s = num(r.sector); out.sectors.set(s, (out.sectors.get(s) || 0) + 1);
    }
    /* A count over rows that mostly do not say is not a count. */
    if (said && said >= read * .9) out.dark = dark; else out.work = null;
    return out;
  }

  const PLANET = /^2-\d{1,9}$/;
  /* Every raid we are in. Three sources, one row per planet: the app's own expeditions (memory), the needs that say we are
     raided, and the slower read of all raids, which alone knows the other side's id and what a raid took. */
  function fights(needs, war, raids, rows, when) {
    const out = new Map(), row = id => (rows || []).find(r => r.player_id === id) || null, at = id => (rows || []).find(r => r.planet_id === id) || null;
    const all = (raids && Array.isArray(raids.raids) ? raids.raids : []).filter(r => r && PLANET.test(String(r.planet_id || '')));
    /* `raids` is the slow read. One it still holds is over when a newer read of the needs no longer has the raid on us, or
       when the chain, asked since, finds no raider there. */
    /* The needs name every planet of ours with a raider at it, though only yours are rows; an older app names none. */
    const raided = needs && Array.isArray(needs.raided) ? new Set(needs.raided.map(String).filter(p => PLANET.test(p))) : new Set();
    const w = when || {}, over = r => (r.our_side !== 'attacker' && w.needs > w.raids && !raided.has(r.planet_id)) || (w.empty && w.empty.has(r.planet_id));
    const seen = new Map(all.filter(r => r.live && !r.stale).map(r => [r.planet_id, r]));
    for (const n of (needs && Array.isArray(needs.rows) ? needs.rows : [])) {
      if (!n || n.kind !== 'raid_on_us') continue;
      const args = (n.plan && n.plan.args) || {}, id = [args.planet_id, n.planet_id, n.subject && n.subject.id].find(v => PLANET.test(String(v || '')));
      if (!id) continue;
      const r = seen.get(id), own = at(id);
      out.set(id, { planet: id, us: true, mine: (own && own.player_id) || (r && r.defender) || null, theirs: (r && r.attacker) || null, ore: own ? num(own.ore) : null, since: num(n.since_ms), need: n, state: 'raid' });
    }
    for (const id of raided) {
      if (out.has(id) || (w.empty && w.empty.has(id))) continue;
      const r = seen.get(id), own = at(id);
      out.set(id, { planet: id, us: true, mine: (own && own.player_id) || (r && r.defender) || null, theirs: (r && r.attacker) || null, ore: own ? num(own.ore) : null, since: r ? num(r.updated_ms) : null, state: 'raid' });
    }
    for (const x of (war && Array.isArray(war.expeditions) ? war.expeditions : [])) {
      if (!x || !PLANET.test(String(x.target_planet || '')) || out.has(x.target_planet)) continue;
      out.set(x.target_planet, { planet: x.target_planet, us: false, mine: x.raider_player, theirs: x.target_player || null, ore: oreAt(war, x.target_planet), since: num(x.started_ms), home: x.home_planet || null,
        state: x.returning ? 'home' : !x.left_home ? 'going' : x.hashing ? 'proof' : 'siege', hunt: !!x.hunt, kills: num(x.kills), note: String(x.note || '') });
    }
    for (const r of seen.values()) {
      if (out.has(r.planet_id) || !['attacker', 'defender', 'both'].includes(r.our_side) || over(r)) continue;
      const us = r.our_side !== 'attacker', own = at(r.planet_id);
      out.set(r.planet_id, { planet: r.planet_id, us, mine: us ? r.defender : r.attacker, theirs: us ? r.attacker : r.defender, ore: us && own ? num(own.ore) : oreAt(war, r.planet_id), since: num(r.updated_ms), state: 'raid' });
    }
    const rank = f => (f.us ? 0 : { proof: 1, raid: 1, siege: 2, going: 3, home: 4 }[f.state]);
    for (const f of out.values()) f.row = f.mine ? row(f.mine) : null;
    return [...out.values()].sort((a, b) => rank(a) - rank(b) || (b.ore || 0) - (a.ore || 0) || (a.planet < b.planet ? -1 : 1));
  }
  function oreAt(war, planet) {
    const t = (war && Array.isArray(war.targets) ? war.targets : []).find(x => x && x.planet_id === planet);
    return t ? num(t.stored_ore) : null;
  }
  /* A raid's clock, as seconds from now. `mcp_raid_race` gives estimates at the moment it was read, so they run down
     from there; a figure it does not give is null and the screen says so. {left, need, whose} */
  function clock(f, race, now) {
    if (!f || !race || !race.v) return null;
    /* Until the shield is open the chain has started no clock: its figure is a plan from an arrival, not a countdown. */
    if (race.v.status !== 'armed') return null;
    /* A reading several turns old counts down to a moment nobody knows any more. */
    if (now - (race.got || race.at) > RACE_MS * 6) return null;
    const v = race.v, gone = Math.max(0, (now - race.at) / 1000);
    const left = f.us ? num(v.answer_window_seconds) : num(v.est_seconds_at_our_rate);
    if (left === null) return null;
    const age = num(v.age_blocks) === null ? null : num(v.age_blocks) * (num(v.secs_per_block) || window.StructsUnits.blockSecs());
    return { left: Math.max(0, left - gone), over: left - gone <= 0, share: age === null ? null : Math.min(1, (age + gone) / Math.max(1, age + left)) };
  }
  /* The power dates of the next `hours`, soonest first, one row for each however many it touches. */
  function dates(power, hours) {
    const span = hours * 3600, seen = new Set(), dates = [];
    for (const s of (power && Array.isArray(power.subjects) ? power.subjects : [])) for (const e of (Array.isArray(s.events) ? s.events : [])) {
      const at = num(e && e.in_secs), key = e && [e.what, e.object].join('|');
      if (at === null || at < 0 || at > span) continue;
      const was = dates.find(d => d.key === key), after = num(e.after_mw);
      const short = after !== null && after < 0;
      if (seen.has(key)) { if (short && !was.short) { was.short = true; was.subject = s; } continue; }
      seen.add(key); dates.push({ key, at, what: e.what, name: e.name || '', count: num(e.count), short, subject: s, object: e.object });
    }
    return dates.sort((a, b) => a.at - b.at);
  }
  /* The power that runs out first, else the least spare: {spare, dark, soon}. */
  function spare(power) {
    const list = power && Array.isArray(power.subjects) ? power.subjects : null;
    if (!list) return null;
    const mine = list.find(s => s.kind === 'player') || null, stations = list.filter(s => s.kind === 'substation');
    const soon = list.filter(s => num(s.short_in_secs) !== null).sort((a, b) => a.short_in_secs - b.short_in_secs)[0] || null;
    return { mine, spare: mine ? num(mine.headroom_mw) : null, supply: mine ? num(mine.supply_mw) : null, dark: stations.reduce((n, s) => add(n, num(s.dark)), null), soon };
  }

  const memo = (k, f) => (k in cache ? cache[k] : (cache[k] = f()));
  /* A roster the app has not swept yet is empty because nobody looked. */
  const rows = () => { const v = state.roster.v; return v && Array.isArray(v.rows) && (v.rows.length || num(v.refreshed_at_ms) !== 0) ? v.rows : null; };
  const empty = () => new Set([...state.races].filter(([, r]) => r.v && r.v.raider === null && r.at > state.raids.at).map(x => x[0]));
  const Live = {
    state, poke, calm,
    watch(f) { watchers.add(f); start(); return () => watchers.delete(f); },
    rows,
    sum: () => memo('sum', () => (rows() ? sum(rows()) : null)),
    fights: () => memo('fights', () => fights(state.needs.v, state.war.v, state.raids.v, rows(), { needs: state.needs.at, raids: state.raids.at, empty: empty() })),
    spare: () => memo('spare', () => spare(state.power.v)),
    /* Today's steps, worked out afresh: the day runs down between two readings. */
    day() { const y = day(state.roster.v, state.roster.at, Date.now()); return y && this.stale('roster') ? Object.assign(y, { finish: null }) : y; },
    clock: f => clock(f, state.races.get(f.planet), Date.now()),
    /* Is what we hold old enough to say so? A read that has failed for three of its turns, or a roster whose own sweep is
       older than ten minutes. */
    stale(name) {
      const s = state[name];
      if (!s || !s.v) return false;
      if (s.err && Date.now() - s.at > READS[name][1] * 3) return true;
      return name === 'roster' && num(s.v.refreshed_at_ms) !== null && Date.now() - s.v.refreshed_at_ms > 600000;
    },
    pure: { sum, fights, clock, dates, day, run, spare, behaviour, num },
  };

  /* The clocks of the raids we are in: the chain is asked for a few at a time, the ones on us first. */
  async function races() {
    if (document.hidden || typeof S.raidRace !== 'function') return;
    const want = Live.fights().filter(f => f.us || f.state === 'proof' || f.state === 'raid').slice(0, RACES);
    for (const id of [...state.races.keys()]) if (!want.some(f => f.planet === id)) state.races.delete(id);
    let got = false;
    await Promise.all(want.map(async f => {
      const old = state.races.get(f.planet);
      if (old && (old.busy || Date.now() - old.at < RACE_MS - 1000)) return;
      if (old) old.busy = true;
      try { const v = await timed(Promise.resolve(S.raidRace(f.planet))); state.races.set(f.planet, { v, at: num(v && v.read_at_ms) || Date.now(), got: Date.now(), err: null }); got = true; }
      catch (e) { state.races.set(f.planet, { v: old ? old.v : null, at: old && old.v ? old.at : Date.now(), got: old && old.v ? old.got : 0, err: String((e && e.message) || e) }); got = true; }
    }));
    if (got) tell('races');
  }
  let racing = null;
  const raceSoon = () => { if (!racing) racing = setTimeout(() => { racing = null; races(); }, 50); };

  /* A raid that starts or ends is known to the needs and the war read first; the slow read then follows, twice a minute at most. */
  let known = null, asking = null;
  function raidsSoon() {
    if (!state.needs.v || !state.war.v) return;
    const is = [...(state.needs.v.rows || []).filter(r => r && r.kind === 'raid_on_us').map(r => r.key), ...(state.needs.v.raided || []), ...(state.war.v.expeditions || []).map(x => x && x.target_planet)].sort().join();
    if (known === null || is === known) { known = is; return; }
    known = is;
    if (!asking) asking = setTimeout(() => { asking = null; poke('raids'); }, Math.max(0, 30000 - (Date.now() - state.raids.at)));
  }

  function start() {
    if (on) return;
    on = true;
    for (const [name, [, every]] of Object.entries(READS)) {
      poke(name);
      timers.push(setInterval(() => { if (!document.hidden) poke(name); }, every));
    }
    timers.push(setInterval(races, RACE_MS));
    watchers.add((s, what) => { if (what === 'needs' || what === 'war' || what === 'raids') raceSoon(); if (what === 'needs' || what === 'war') raidsSoon(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) return; raceSoon(); for (const n of Object.keys(READS)) if (Date.now() - state[n].at > READS[n][1]) poke(n); });
    window.addEventListener('beforeunload', stop);
    const ev = window.StructsEvents || (window.__TAURI__ && window.__TAURI__.event);
    if (!ev || typeof ev.listen !== 'function') return;
    /* Events come in bursts: one read a quarter of a second after the first. */
    const due = new Map();
    for (const [name, what] of Object.entries(EVENTS)) Promise.resolve(ev.listen(name, () => {
      for (const w of what) if (!due.has(w)) due.set(w, setTimeout(() => { due.delete(w); if (!document.hidden || w === 'needs') poke(w); }, w === 'feed' ? 1500 : 250));
    })).catch(() => { /* the timers still read */ });
    Promise.resolve(ev.listen('replication', e => {
      if (!e || !e.payload || typeof e.payload !== 'object') return;
      state.repl.v = Object.assign({}, state.repl.v, e.payload); state.repl.at = Date.now(); tell('repl');
    })).catch(() => { /* the timers still read */ });
  }
  function stop() { for (const t of timers.splice(0)) clearInterval(t); on = false; }
  Live.stop = stop;
  window.ConsoleLive = Live;
})();
