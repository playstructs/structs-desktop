// The Simulator's raid mode (DESIGN §8c Simulator, §2 "Simulate ‹subject› ›"; board
// B6:2a; K0 part 20; P5-W). A planet's "Test a raid in the simulator" opens the
// Simulator window on that raid: the real map of the planet as it was read in
// the middle (simulator.js serves the snapshot to the Map Viewer), the planet,
// the lead, Wait and `Simulate 20 runs` in the left panel, the result, the
// previous lineup's (with `too close to call` when the two overlap) and the
// Runs table in the right. Nothing here signs; `Use this lineup` hands Lead and
// Wait back through localStorage.
//
// Every number is SimRaid's (simraid.js), called the way War and the Map call it
// (window.WarSim in war.js): the raid's own seed — the hand-off's (the Targets row's
// `sim_seed`), else `‹planet›@‹block_start_raid›` — the measured block time, the board
// prices, so the n here is the n the Ticket and the Map print.
//
// ── How it opens ────────────────────────────────────────────────────────────
//   simulator.html?raid=2-8812[&raider=1-4219]   (the harness, a deep link)
//   localStorage `structs.sim.raid` = {planet, raider?, seed?, at_ms}
//     written by War.simulate (war.js) just before `simulator_open`: read at boot
//     when fresh (60 s), and heard (storage event) when the window is already open.
//   ⌘K SIMULATOR and the fleet duel keep their own setup (Level · Seed · Charge).
//
// ── API ────────────────────────────────────────────────────────────────────
//   SimRaidView.open({planet, raider?, seed?}) → Promise   enter raid mode
//   SimRaidView.simulate()                                        run 20 again
//   SimRaidView.state                                             tests read it
//
// SOURCES: mcp_raid_state({planetId}|{fleetId}) → {snapshot}, mcp_roster,
// mcp_board_prices, list_hash_tasks. Player-supplied names reach the page as text.
(function () {
  'use strict';
  if (window.SimRaidView) return;

  var doc = document;
  var NB = ' ';
  var SEP = NB + '· ';
  var MINUS = '−';
  var HANDOFF = 'structs.sim.raid';
  var USE = 'structs.sim.raid.use';
  var BANDS = [['space', 'Space'], ['air', 'Air'], ['land', 'Land'], ['water', 'Water']];
  var WAITS = [[0, 'now'], [10, '+10 blocks'], [20, '+20 blocks'], [40, '+40 blocks']];
  var SHOWN = 5;

  var V = { planet: null, snap: null, roster: null, prices: null, rates: {}, lead: null, wait: 0, seed: null,
    result: null, previous: null, all: false, root: null, busy: false };

  function str(v) { return v == null ? '' : String(v); }
  function num(v) { if (v == null || v === '') return null; var n = Number(v); return isFinite(n) ? n : null; }
  function commas(n) { return Math.round(Math.abs(Number(n))).toLocaleString('en-US'); }
  function approx(n) { return n < 0 ? MINUS + commas(n) : '~' + commas(n); }
  function param(name) { var m = new RegExp('[?&]' + name + '=([^&#]*)').exec(location.search || ''); return m ? decodeURIComponent(m[1]) : null; }
  function invoke(cmd, args) {
    var T = window.__TAURI__;
    if (!T || !T.core || typeof T.core.invoke !== 'function') return Promise.reject('no bridge');
    try { return Promise.resolve(T.core.invoke(cmd, args || {})); } catch (e) { return Promise.reject(e); }
  }
  function read0(cmd, args) { return invoke(cmd, args).then(function (v) { return v; }, function () { return null; }); }
  function WS() { return window.WarSim || null; }
  function level(blocks) { return blocks == null ? null : Math.max(0, Math.min(5, Math.floor(Number(blocks)))); }
  function wordOf(s) { var R = window.StructsRef; return R && R.word ? R.word(s) : 'Struct'; }
  function rosterRow(id) { return ((V.roster && V.roster.rows) || []).filter(function (r) { return str(r.player_id) === str(id); })[0] || null; }
  function raiders() {
    return ((V.roster && V.roster.rows) || []).filter(function (r) { return r && r.role !== 'primary' && (/raid/i.test(str(r.role)) || /raid/i.test(str(r.profile))); });
  }
  function dark(r) { var c = num(r && r.capacity), l = num(r && r.load); return c != null && l != null && l > c; }
  function chargeOf(r) { return level(r && r.charge); }


  // ── Reads ────────────────────────────────────────────────────────────────
  function readAll() {
    return Promise.all([
      read0('mcp_raid_state', { planetId: V.planet, fleetId: null }),
      read0('mcp_roster'),
      read0('mcp_board_prices'),
      read0('list_hash_tasks'),
    ]).then(function (r) {
      V.snap = r[0] && r[0].snapshot ? r[0].snapshot : null;
      V.roster = r[1] || V.roster;
      V.prices = r[2] && Array.isArray(r[2].rows) ? r[2].rows : null;
      V.rates = {};
      ((r[3] && r[3].tasks) || []).forEach(function (t) { if (/raid/i.test(str(t.task_type)) && t.target_id && num(t.hashrate) > 0) V.rates[str(t.target_id)] = num(t.hashrate) * 1000; });
    });
  }
  function fleetOf(lead) {
    if (!lead || !lead.fleet_id) return Promise.resolve(null);
    return read0('mcp_raid_state', { planetId: null, fleetId: lead.fleet_id }).then(function (d) { return d && d.snapshot ? d.snapshot : null; });
  }
  /* A raid under way here is simulated as it stands (its raider at the planet);
   * one not yet sent carries the lead's hulls in as SimRaid's opts.raider. */
  function underWay() { var s = V.snap; return !!(s && s.raiding_fleet && s.raider_id); }
  function runOnce(lead) {
    var W = WS();
    if (!W || !V.snap) return Promise.resolve(null);
    var base = { seed: V.seed || null, prices: V.prices, hash_rate: V.rates[V.planet] || null, wait: V.wait || 0 };
    if (underWay()) return Promise.resolve(W.run(V.snap, base));
    return fleetOf(lead).then(function (fs) {
      var rd = W.raiderOf(lead, fs);
      if (!rd) return null;
      return W.run(V.snap, Object.assign(base, { raider: rd }));
    });
  }

  // ── Drawing (console/kit.js, into the simulator window's two panels) ─────
  var K = window.Kit, up = K.up;
  var ui = null, mapFor;
  function shell() {
    var S = window.Simulator;
    if (!S || !S.raid) return null;
    if (!ui || doc.body.getAttribute('data-screen') !== 'raid' || ui.planet !== V.planet) {
      ui = S.raid.enter({ planet: V.planet });
      ui.planet = V.planet;
      mapFor = undefined;
    }
    V.root = ui.left;
    return ui;
  }
  function tag(node, attr) { node.setAttribute(attr, ''); return node; }
  function chargeWord(r) { return dark(r) ? 'DARK' : 'CHARGE ' + chargeOf(r) + ' OF 5'; }
  function hullRows(list) {
    return BANDS.reduce(function (out, b) {
      list.filter(function (x) { return str(x.ambit).toLowerCase() === b[0] && !x.destroyed; }).forEach(function (x) {
        var r = K.tight(K.sic(b[0]), K.L(up(wordOf(x))), K.sp(), x.online === false ? K.L('OFFLINE', 'warning') : null,
          K.L((num(x.health) != null ? x.health : '—') + '/' + (num(x.max_health) || '—')));
        r.setAttribute('data-struct', str(x.id));
        r.title = str(x.id);
        out.push(r);
      });
      return out;
    }, []);
  }
  /* The planet by its name (kit.js K.places: the reading's own, else the one asked for), its id beside it; PLANET and the id when it has none. */
  var placeAsked = null;
  function placeSaid(s) {
    var P = K.places, n = P ? K.placeText(V.planet, s && s.planet_name) : V.planet;
    if (P && n === V.planet && !P.known(V.planet) && placeAsked !== V.planet) { placeAsked = V.planet; P.need([V.planet]).then(function () { if (K.placeText(V.planet) !== V.planet) draw(); }); }
    return n !== V.planet ? n : 'Planet ' + V.planet;
  }
  function placeHead(s) {
    var n = placeSaid(s), named = n !== 'Planet ' + V.planet, l = K.L(up(n));
    if (!named) return l;
    l.title = n + ' · ' + V.planet;
    return K.tight(l, K.L(V.planet, 'hint'));
  }
  function draw() {
    var u = shell();
    if (!u) return;
    var s = V.snap;
    if (mapFor !== s) { mapFor = s; u.map(s); }
    var back = K.link('BATTLE SETUP', function () { ui = null; u.leave(); });
    back.id = 'raid-back';
    var head = K.tight(K.ibox('planet', 'accent-destructive'), K.col(placeHead(s), K.L(s ? up(str(s.owner_name || s.owner)) + SEP + str(s.owner) : 'NOT READ', s ? 'hint' : 'destructive')));
    head.id = 'raid-head';
    if (!s) { K.put(u.left, head); K.put(u.foot, K.tight(back)); K.put(u.right, K.empty(up(placeSaid(null)) + ' NOT READ')); return; }
    var defs = (s.structs || []).filter(function (x) { return x.side !== 'attacker' && x.defending && !x.destroyed; }).length;
    var ownCh = num(s.owner_last_action) != null && num(s.height) ? level(s.height - s.owner_last_action) : null;
    var planet = K.sec('PLANET',
      num(s.height) ? K.kv('AS AT BLOCK', commas(s.height)) : null,
      num(s.planetary_shield) != null ? K.kv('SHIELD', String(s.planetary_shield)) : null,
      num(s.stored_ore) != null ? K.kv('ORE', commas(s.stored_ore)) : null,
      K.kv('DEFENDERS', String(defs)),
      ownCh != null ? K.tight(K.L('CHARGE', 'hint'), K.sp(), K.bat(ownCh)) : null);
    var lead = V.lead, lineup;
    if (underWay()) {
      lineup = K.sec('LINEUP', K.kv('LEAD', up(str(s.raider_name || s.raider_id))), K.tight(K.B('AT THE PLANET', 'destructive')));
    } else {
      var rows = raiders().map(function (r) {
        var on = !!lead && r.player_id === lead.player_id, off = dark(r);
        var row = K.tight(K.L(up(str(r.name || r.player_id)), on ? 'primary' : off ? 'hint' : ''), K.sp(), K.L(chargeWord(r), off ? 'warning' : 'hint'));
        row.classList.add('sim-row');
        row.setAttribute('role', 'radio'); row.setAttribute('aria-checked', String(on)); row.setAttribute('data-key', str(r.player_id));
        if (on) row.setAttribute('aria-current', 'true');
        if (off) row.setAttribute('aria-disabled', 'true');
        else { row.tabIndex = 0; row.addEventListener('click', function () { V.lead = rosterRow(r.player_id); hulls(V.lead).then(draw); }); }
        return row;
      });
      var leads = K.col(rows.length ? rows : K.empty('NO RAIDER TO LEAD'));
      leads.setAttribute('role', 'radiogroup'); leads.setAttribute('aria-label', 'Lead'); tag(leads, 'data-lead');
      lineup = K.sec('LEAD' + (lead && lead.fleet_id ? ' · FLEET ' + lead.fleet_id : ''), leads);
    }
    var wait = tag(K.chips(WAITS.map(function (w) {
      var c = K.chip(w[0] ? '+' + w[0] : 'NOW', V.wait === w[0], function () { V.wait = w[0]; draw(); });
      c.setAttribute('aria-label', 'Wait ' + w[1]);
      return c;
    })), 'data-wait');
    wait.classList.add('sx-nowrap');
    var ours = underWay() ? (s.structs || []).filter(function (x) { return x.side === 'attacker'; }) : (V.leadHulls || []);
    var mine = hullRows(ours);
    var go = tag(K.btn('SIMULATE ' + (WS() ? WS().RUNS : 20) + ' RUNS', 'primary', function () { simulate(); }, V.busy), 'data-simulate');
    go.style.alignSelf = 'stretch'; go.style.textAlign = 'center';
    K.put(u.left, head, planet, lineup, K.tight(K.L('WAIT · BLOCKS', 'hint')), wait,
      K.sec('YOUR HULLS · ' + mine.length, mine.length ? mine : K.empty('NO HULLS READ')));
    K.put(u.foot, go, K.tight(back));
    K.put(u.right, summary());
  }
  function lossWords(r) {
    var W = WS();
    var ls = W ? W.attackerLosses(r) : [];
    return ls.map(function (l) {
      var per = Math.max(1, Math.round((num(l.count) || 1) / Math.max(1, num(l.in))));
      return 'loses ' + per + ' ' + str(l.type) + (per === 1 ? '' : 's') + ' in ' + l.in + ' of ' + r.of;
    });
  }
  function summaryRows(r) {
    var out = [K.kv('LANDED', r.lands_first + ' OF ' + r.of, 'primary')];
    if (num(r.expected_ore) != null) out.push(K.kv('ORE EXPECTED', approx(r.expected_ore)));
    if (V.snap && num(V.snap.stored_ore)) out.push(K.kv('A LANDING', commas(V.snap.stored_ore)));
    lossWords(r).forEach(function (w) { out.push(K.L(up(w), 'warning')); });
    if (num(r.net_alpha) != null) out.push(K.kv('NET', (r.net_alpha < 0 ? MINUS : '~') + K.alphaWord(Math.round(Math.abs(r.net_alpha))), r.net_alpha < 0 ? 'destructive' : null));
    return out;
  }
  function stoppedBy(run) {
    var w = str(run.stopped_by);
    if (!w) return '—';
    var m = /^(reactivated|recalled|shot by|destroyed)\s+(\d+-\d+)$/.exec(w);
    var s = m ? ((V.snap && V.snap.structs) || []).filter(function (x) { return x.id === m[2]; })[0] : null;
    if (!m || !s) return w;
    var who = s.side === 'attacker' ? '' : str(V.snap.owner_name || V.snap.owner) + ' ';
    return who + m[1] + ' ' + wordOf(s);
  }
  function summary() {
    var r = V.result, out = [];
    var st = function (kids) { var s = K.sec('RESULT', kids); tag(s, 'data-summary'); s.setAttribute('role', 'status'); return s; };
    if (V.busy) return [st(K.loading('SIMULATING'))];
    if (!r) return [st(V.gap ? K.L(up(V.gap), 'warning') : K.empty('NO RUNS YET'))];
    if (r.lands_first == null) return [st(K.L(up(((r.gaps || [])[0] || {}).why ? str(r.gaps[0].why) : 'No runs'), 'warning'))];
    out.push(st(summaryRows(r)));
    var E = window.SimRaid;
    if (V.previous && V.previous.lands_first != null) {
      var close = E && E.tooClose ? E.tooClose(r, V.previous) : false;
      var pv = K.sec('PREVIOUS' + (V.previous.label ? ' · ' + up(V.previous.label) : ''), summaryRows(V.previous), close ? K.tight(K.B('TOO CLOSE TO CALL', 'warning')) : null);
      pv.id = 'raid-prev';
      out.push(pv);
    }
    var runs = r.runs || [];
    var table = K.table([['RUN', 8], ['RESULT', 22], ['STOPPED BY', 30], ['SHOTS', 10], ['LOST', 20], ['ORE', 10]], runs.slice(0, V.all ? runs.length : SHOWN).map(function (run) {
      var lost = (run.lost || []).filter(function (x) { return x.side === 'attacker'; });
      var by = {};
      lost.forEach(function (x) { var w = str(x.type || 'hull'); by[w] = (by[w] || 0) + 1; });
      return [String(run.run), up(str(run.result)), up(stoppedBy(run)), String(run.shots || 0),
        lost.length ? up(Object.keys(by).map(function (k) { return by[k] + ' ' + k + (by[k] === 1 ? '' : 's'); }).join(', ')) : '—', commas(run.ore || 0)];
    }));
    table.querySelector('table').setAttribute('aria-label', 'Runs');
    out.push(K.sec('RUNS · ' + runs.length, table, runs.length > SHOWN && !V.all ? K.tight(tag(K.link((runs.length - SHOWN) + ' MORE', function () { V.all = true; draw(); }), 'data-more')) : null));
    if (!underWay() && V.lead) {
      out.push(K.sp(), K.row(V.used && V.used.raider === str(V.lead.player_id) && V.used.wait === V.wait ? K.B('LINEUP HANDED BACK', 'solid') : null, K.sp(),
        tag(K.btn('USE THIS LINEUP', 'secondary', function () { useLineup(); draw(); }), 'data-use')));
    }
    return out;
  }
  function useLineup() {
    var pay = { planet: V.planet, raider: V.lead ? str(V.lead.player_id) : null, wait: V.wait, at_ms: Date.now() };
    try { window.localStorage.setItem(USE, JSON.stringify(pay)); } catch (e) { /* no storage */ }
    V.used = pay;
  }

  function hulls(lead) {
    if (!lead) { V.leadHulls = []; return Promise.resolve(null); }
    return fleetOf(lead).then(function (fs) { V.leadHulls = WS() && fs ? ((WS().raiderOf(lead, fs) || {}).structs || []) : []; });
  }
  function simulate() {
    if (V.busy) return Promise.resolve(null);
    if (V.result && V.result.lands_first != null) V.previous = Object.assign({}, V.result, { label: V.resultLabel || '' });
    V.busy = true;
    V.all = false;
    draw();
    var lead = V.lead;
    var p = underWay() ? Promise.resolve(null) : hulls(lead);
    return p.then(function () { return runOnce(lead); }).then(function (r) {
      V.busy = false;
      V.result = r;
      V.resultLabel = lead ? str(lead.name || lead.player_id) + ' lead' : '';
      V.gap = r ? null : (!WS() ? 'Raid runs not loaded' : (!lead && !underWay() ? 'No raider to lead' : 'Lineup not read'));
      draw();
      return r;
    });
  }

  function open(o) {
    o = o || {};
    if (!o.planet || !/^\d+-\d+$/.test(str(o.planet))) return Promise.resolve(null);
    V.planet = str(o.planet);
    V.seed = o.seed ? str(o.seed) : null;
    V.result = null; V.previous = null; V.wait = num(o.wait) || 0; V.leadHulls = [];
    return readAll().then(function () {
      V.lead = o.raider ? rosterRow(o.raider) : null;
      if (!V.lead) V.lead = raiders().filter(function (r) { return !dark(r); })[0] || null;
      return simulate();
    }).then(function () { return V; });
  }

  function handoff() {
    var raw = null;
    try { raw = window.localStorage.getItem(HANDOFF); } catch (e) { raw = null; }
    if (!raw) return null;
    var o = null;
    try { o = JSON.parse(raw); } catch (e) { o = null; }
    if (!o || !o.planet || Date.now() - (num(o.at_ms) || 0) > 60000) return null;
    try { window.localStorage.removeItem(HANDOFF); } catch (e) { /* fine */ }
    return o;
  }

  window.SimRaidView = { open: open, simulate: simulate, state: V, handoff: handoff };

  function boot() {
    var p = param('raid');
    if (p) { open({ planet: p, raider: param('raider'), seed: param('seed') }); return; }
    var h = handoff();
    if (h) open(h);
  }
  window.addEventListener('storage', function (e) { if (e && e.key === HANDOFF && e.newValue) { var h = handoff(); if (h) open(h); } });
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot, { once: true });
  else setTimeout(boot, 0);
})();
