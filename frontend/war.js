// War — Command's War section (DESIGN §2 Standings, §5c Raid Ticket, §8c Targets /
// Posture / Simulator / race readout, §8d 2, 17, 18, 22–25, 30; boards B6:1–4r incl.
// 1b, 2a, 2b, 2b′, 4r; K0 parts 18, 20, 24, 27; CODEMAP §1.9 War, N1, N9, D4; P5-W).
//
//   Targets   ranked by Net for a raiding group's reach: Window (by kind) leads,
//             Ore · Shield · Def. · Net (Expected ore under it) · Loss · Picked (✓ or
//             the gate that drops the row). Space checks rows; one checked opens the
//             Raid Ticket, several the bulk Raid Ticket (one fleet a planet).
//   Raids     the live raids we lead: one row each (gate · odds · done · Net), the
//             race readout under the selected row (gate first, the proof as a raid
//             clock, the threat, the odds) and its levers here: ▲ Call off. The
//             raid's feed, and the last raid on us.
//   Posture   the live raid strip, War orders, and Raid's posture as a Ticket that
//             signs nothing (`Posture ▾`, Min score, Give up after, Rivals first)
//             whose Effect is auto_raid's own re-run (`mcp_ticket_preview posture`).
//   Lists     Rivals · Priority · Protected · Decoys · Patrol, each a local write
//             with Undo (combat_lists; Patrol is Raid's hunt_guilds).
//   Incidents the Terminal deck (command.js: a native section may own some tabs).
//
// ── API ────────────────────────────────────────────────────────────────────
//   War.read()                        → Promise<model> (targets with sims, raids, lists)
//   War.render(host, tab, {command}) · War.unmount(host)   (CommandNative.war)
//   War.raid({planet?, player?, raider?}, opts)   the Raid Ticket (opts {host, slot,
//                                     onClose, onResult}; in Command it opens in main)
//   War.raidBulk(planets, opts)       the bulk Raid Ticket for several planets
//   War.callOff({planet?, fleet?}, opts)   ▲ Call off now (the press-and-hold is the
//                                     caller's); result into opts.slot
//   War.simulate({planet, raider?})   opens the Simulator window on that raid
//   War.posture(opts)                 the Posture Ticket (in the pane when Command has one)
//   War.state                         the live state (tests read it)
//   Ticket.openers.raid · raid_bulk · call_off · raid_call_off · posture
//   window.WarSim                     the pure odds helpers the Simulator window shares:
//     seed(planet, blockStartRaid) · seedFor(snap) · input(snap) · run(snap, opts) ·
//     raiderOf(lead, snap) · lossParts(sim) · netParts(sim) · oddsWords(sim)
//
// SOURCES (P5-R's mcp/war.rs and the app's existing reads; a field is read when present):
//   mcp_war_targets({sort, filter, page, page_size, sims}) → {rows:[{player, name, planet,
//     guild, standing, stored_ore, shield, defenders, score, window:{kind, open, words,
//     open_ms?, since_block?}, gate:{picked, blocked_by?}, reach:{ambit, raiders, of},
//     sim_seed, replicant?, patrol?, net_alpha?, expected_ore?, loss_alpha?, odds?}],
//     total, page, page_size, pages, counts:{raidable, picked, window_open, rivals},
//     protected_not_listed, rivals_first, at_block, gaps}
//   mcp_ticket_preview / mcp_ticket_sign {act:'raid', args:{raider, planet, sim?}} ·
//     {act:'raid_bulk', args:{raiders, planets, sims?}} · {act:'posture', args:{posture,
//     rivals_first, min_score, give_up_after_mins}} · {act:'raid_call_off', args:{fleet|planet}}
//   mcp_board_prices → {rows:[{item, alpha, …}]}   (SimRaid's price book)
//   mcp_war_bundle (raid config, lists, expeditions) · mcp_raids · mcp_roster ·
//   mcp_raid_state({planetId|fleetId}) → {snapshot} · list_hash_tasks · mcp_orders_status ·
//   mcp_feed_lines({subject}) · mcp_config_set {domain:'combat_lists'|'loop'}
//
// ODDS. Every `n of 20` here is SimRaid's (simraid.js; loaded after simulator-types.js
// and simulator-chain.js), seeded by the raid's own seed — the row's `sim_seed` from the
// app, else `‹planet›@‹block_start_raid›` (`pre` before any clock, as the Map) — at 5.9 s
// a block, with the board prices, so the Map, the Raid Ticket and the Simulator window
// print the same n. Without SimRaid (or a read it needs) the row is left out.
//
// SECURITY. Names are other players' words: everything is built with textContent /
// setAttribute; nothing read reaches innerHTML.
(function () {
  'use strict';
  if (window.War) return;

  var doc = document;
  var NB = ' ';
  var SEP = NB + '· ';
  var ARROW = NB + '→' + NB;
  var MINUS = '−';
  var BLOCK_S = 5.3;            // measured block time (Rust energy_card::BLOCK_SECS); boards drew 5.9
  var RUNS = 20;
  var TABS = [['targets', 'Targets'], ['raids', 'Raids'], ['posture', 'Posture'], ['lists', 'Lists'], ['incidents', 'Incidents']];
  var OWN = { targets: 1, raids: 1, posture: 1, lists: 1 };
  var ICON = 'img/sui/icon/';
  var POSTURES = [['cautious', 'Cautious'], ['opportunist', 'Opportunist'], ['aggressive', 'Aggressive']];

  // ── Small parts ──────────────────────────────────────────────────────────
  function el(tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }
  function btn(cls, text) { var b = el('button', cls, text); b.type = 'button'; return b; }
  function put(host, parts) {
    (Array.isArray(parts) ? parts : [parts]).forEach(function (p) {
      if (p == null || p === false) return;
      host.appendChild(typeof p === 'string' || typeof p === 'number' ? doc.createTextNode(String(p)) : p);
    });
    return host;
  }
  function str(v) { return v == null ? '' : String(v); }
  function num(v) { if (v == null || v === '') return null; var n = Number(v); return isFinite(n) ? n : null; }
  function commas(n) { return Math.round(Math.abs(Number(n))).toLocaleString('en-US'); }
  /* The whole number drawn: -0, and anything that rounds to 0, is 0 (never "−0"). */
  function whole(n) { var r = Math.round(Number(n)); return r === 0 || !isFinite(r) ? 0 : r; }
  function signed(n) { var r = whole(n); return (r < 0 ? MINUS : '') + commas(r); }
  /* Net and Expected words: `~2,220` above zero, `−20` below, `0` at zero (§8c Targets). */
  function approx(n) { var r = whole(n); return r < 0 ? MINUS + commas(r) : r === 0 ? '0' : '~' + commas(r); }
  /* A loss: `−120`, or `0` when it rounds to nothing. */
  function loss(n) { var r = whole(Math.abs(Number(n))); return r ? MINUS + commas(r) : '0'; }
  function idSpan(id) { return el('span', 'id', str(id)); }
  function cur(u) { return el('span', 'cur', u); }
  function val(parts, cls) { return put(el('span', 'val' + (cls ? ' ' + cls : '')), parts); }
  function alphaVal(n, cls) { return val([approx(n) + ' ', cur('α')], cls); }
  function nw(parts) { return put(el('span', 'nw'), parts); }
  function words(n) { return n ? n.textContent.replace(/[\s ]+/g, ' ').trim() : ''; }
  function hhmm(ms) { if (!ms) return ''; var d = new Date(Number(ms)); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  function age(ms) { var s = Math.max(0, Math.round((Date.now() - (ms || Date.now())) / 1000)); return s < 2 ? 'now' : (s < 60 ? s + ' s' : Math.round(s / 60) + ' min'); }
  function ambWord(a) { a = str(a).toLowerCase(); return a; }
  function invoke(cmd, args) {
    var T = window.__TAURI__;
    if (!T || !T.core || typeof T.core.invoke !== 'function') return Promise.reject('no bridge');
    try { return Promise.resolve(T.core.invoke(cmd, args || {})); } catch (e) { return Promise.reject(e); }
  }
  function read0(cmd, args) { return invoke(cmd, args).then(function (v) { return v; }, function () { return null; }); }
  function Tk() { return window.Ticket || null; }
  function Cmd() { return window.Command || null; }
  function nav(kind, id) {
    var C = Cmd();
    if (C && C.openDossier && doc.getElementById('dossier-pane')) C.openDossier(kind, id);
    else invoke('mcp_dossier_window', { kind: kind, id: id }).catch(function () { return null; });
  }
  function ref(parts, kind, id, cls) {
    var a = el('a', cls || 'ref');
    a.href = 'javascript:void(0)';
    put(a, parts);
    a.addEventListener('click', function (e) { e.preventDefault(); nav(kind, id); });
    return a;
  }
  function door(parts, fn, name) {
    var a = el('a', 'door');
    a.href = 'javascript:void(0)';
    put(a, (Array.isArray(parts) ? parts : [parts]).concat([' ', el('span', 'opn', '›')]));
    if (name) a.setAttribute('aria-label', name);
    a.addEventListener('click', function (e) { e.preventDefault(); fn(); });
    return a;
  }
  function pill(cls, text) { return el('span', 'pill' + (cls ? ' ' + cls : ''), text); }
  function sref(s, ctx) {
    var R = window.StructsRef;
    if (R && R.sref && s) { try { return R.sref(s, ctx || {}); } catch (e) { /* fall through */ } }
    return el('span', 'sref', s ? (R && R.word ? R.word(s) : 'Struct') : 'Struct');
  }
  function level(blocks) {
    var V = window.StructsVerbs;
    if (blocks == null) return null;
    return V && V.chargeLevel ? V.chargeLevel(Number(blocks)) : Math.max(0, Math.min(5, Number(blocks)));
  }
  /* A small menu under a pick button: menuitemradio rows, ↑↓ / Home / End, Esc
   * back to the button. items = [{key, label, desc?, na?, checked?}] */
  function menu(button, items, choose, name) {
    var open = null;
    // The menu anchors under its button (.war-pk is position: relative).
    if (!(button.parentNode && button.parentNode.classList && button.parentNode.classList.contains('war-pk'))) {
      var pk = el('span', 'war-pk');
      if (button.parentNode) button.parentNode.insertBefore(pk, button);
      pk.appendChild(button);
    }
    function close(focus) {
      if (!open) return;
      if (open.parentNode) open.parentNode.removeChild(open);
      open = null;
      button.setAttribute('aria-expanded', 'false');
      if (focus) button.focus();
    }
    button.setAttribute('aria-haspopup', 'menu');
    button.setAttribute('aria-expanded', 'false');
    button.addEventListener('click', function () {
      if (open) { close(true); return; }
      var m = open = el('div', 'menu');
      m.setAttribute('role', 'menu');
      m.setAttribute('aria-label', name || words(button));
      items().forEach(function (it, i) {
        var x = m.appendChild(btn(it.na ? 'na' : null));
        x.setAttribute('role', 'menuitemradio');
        x.setAttribute('aria-checked', it.checked ? 'true' : 'false');
        x.setAttribute('data-key', str(it.key));
        put(x, it.label);
        if (it.desc) {
          var d = x.appendChild(el('span', 's2', it.desc));
          d.id = 'war-m-' + (++seq) + '-' + i;
          x.setAttribute('aria-describedby', d.id);
        }
        if (it.na) x.setAttribute('aria-disabled', 'true');
        else x.addEventListener('click', function () { close(true); choose(it.key); });
      });
      m.addEventListener('keydown', function (e) {
        var list = Array.prototype.slice.call(m.querySelectorAll('[role="menuitemradio"]'));
        var i = list.indexOf(doc.activeElement);
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); return; }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
          e.preventDefault();
          var j = e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length;
          if (list[j]) list[j].focus();
        }
      });
      button.parentNode.appendChild(m);
      button.setAttribute('aria-expanded', 'true');
      var f = m.querySelector('[aria-checked="true"]:not(.na)') || m.querySelector('[role="menuitemradio"]:not(.na)');
      if (f) f.focus();
    });
    return { isOpen: function () { return !!open; }, close: close };
  }
  var seq = 0;

  // ══════════════════════════════════════════════════════════════════════════
  // WarSim — SimRaid, called the one way every odds figure here is called
  // ══════════════════════════════════════════════════════════════════════════
  function SR() { var x = window.SimRaid; return x && typeof x.run === 'function' ? x : null; }
  /* The seed rule (P5-M, P5-R): `‹planet›@‹block_start_raid›`. A raid under way
   * carries its clock; before any clock the Map writes `pre`. The app's row
   * (`sim_seed`) wins where it names one. */
  function seed(planet, bsr) { return str(planet) + '@' + (num(bsr) || 0); }
  function seedFor(snap, given) {
    if (given) return str(given);
    var carry = snap && snap.simraid;
    if (carry && carry.seed != null) return str(carry.seed);
    return seed(snap && snap.planet_id, snap && snap.block_start_raid);
  }
  /* SimRaid reads its extra inputs from `sim`; the snapshot carries them as
   * `simraid` (a truthy `sim` would flip raidview into Battle Simulator mode). */
  function input(snap) { return snap && snap.simraid ? Object.assign({}, snap, { sim: snap.simraid }) : snap; }
  /* A raid not yet sent: the lead's fleet hulls, as SimRaid's opts.raider. */
  function raiderOf(lead, fleetSnap) {
    if (!lead) return null;
    var id = str(lead.player_id || lead.id);
    var hulls = ((fleetSnap && fleetSnap.structs) || []).filter(function (s) {
      return s && str(s.owner) === id && str(s.category || 'fleet') === 'fleet' && !s.destroyed;
    }).map(function (s) { return Object.assign({}, s, { side: 'attacker' }); });
    if (!hulls.length) return null;
    var r = { id: id, fleet_id: str(lead.fleet_id || (fleetSnap && fleetSnap.raiding_fleet) || ''), structs: hulls };
    if (num(lead.last_action_block)) r.last_action = num(lead.last_action_block);
    else if (num(lead.charge) != null) r.charge = num(lead.charge);
    return r;
  }
  function runSim(snap, o) {
    var E = SR();
    if (!E || !snap) return null;
    o = o || {};
    var opts = { runs: RUNS, seed: seedFor(snap, o.seed), seat: o.seat || 'attacker', block_secs: BLOCK_S };
    if (o.prices) opts.prices = o.prices;
    if (o.hash_rate) opts.hash_rate = o.hash_rate;
    if (o.raider) opts.raider = o.raider;
    if (o.plan) opts.plan = o.plan;
    if (o.wait) opts.wait = o.wait;
    if (o.defender) opts.defender = o.defender;
    var r = null;
    try { r = E.run(input(snap), opts); } catch (e) { r = null; }
    if (!r) return null;
    r.seed = opts.seed;
    return r;
  }
  function attackerLosses(sim) {
    return ((sim && sim.losses) || []).filter(function (l) { return l && str(l.side || 'attacker') === 'attacker' && num(l.in); });
  }
  /* `1 Starfighter · 8 of 20 · −120 α` (Loss column) from the same runs. */
  function lossParts(sim) {
    if (!sim || sim.lands_first == null) return null;
    var ls = attackerLosses(sim);
    if (!ls.length) return ['none'];
    var out = [];
    ls.forEach(function (l, i) {
      if (i) out.push(SEP);
      var per = Math.max(1, Math.round((num(l.count) || 1) / Math.max(1, num(l.in))));
      var type = str(l.type || 'hull');
      out.push(per + ' ' + type + (per === 1 ? '' : 's') + SEP, val(num(l.in) + ' of ' + (num(sim.of) || RUNS)));
      if (num(l.alpha) != null) { out.push(SEP); out.push(val([loss(l.alpha) + ' ', cur('α')])); }
    });
    return out;
  }
  function oddsWords(sim) { return sim && sim.lands_first != null ? sim.lands_first + ' of ' + (num(sim.of) || RUNS) : null; }
  var WarSim = window.WarSim = {
    RUNS: RUNS, BLOCK_S: BLOCK_S,
    seed: seed, seedFor: seedFor, input: input, raiderOf: raiderOf, run: runSim,
    lossParts: lossParts, oddsWords: oddsWords, attackerLosses: attackerLosses,
  };

  // ══════════════════════════════════════════════════════════════════════════
  // State and reads
  // ══════════════════════════════════════════════════════════════════════════
  var W = window.__WAR_STATE__ = {
    host: null, tab: 'targets', opts: null, body: null, resSlot: null, tkHost: null,
    show: 'all', reach: undefined, page: 0, sel: null, checked: {}, focus: null,
    targets: null, sims: {}, bundle: null, raids: null, roster: null, prices: null, rate: {},
    snaps: {}, fleetSnaps: {}, raidSel: null, readAt: 0, busy: false, tk: null,
  };

  function primary() { return window.StructsRef.primary((W.roster && W.roster.rows) || []); }
  function rosterRow(id) { return ((W.roster && W.roster.rows) || []).filter(function (r) { return str(r.player_id) === str(id); })[0] || null; }
  function nameOf(id) {
    var r = rosterRow(id);
    if (r) return window.StructsRef.playerName(r) || str(id);
    var t = (((W.targets && W.targets.rows) || []).filter(function (x) { return str(x.player) === str(id); })[0]);
    return t && t.name ? str(t.name) : str(id);
  }
  function expeditions() { return (W.bundle && W.bundle.expeditions) || []; }
  function busyAt(id) { var e = expeditions().filter(function (x) { return str(x.raider_player) === str(id) && !x.returning; })[0]; return e ? str(e.target_planet) : null; }
  function raidCfg() { return (W.bundle && W.bundle.raid) || {}; }
  function kw(mw) { return (Math.round(num(mw) / 1e5) / 10).toFixed(1); }
  /* Our raiders: the roster's rows a raiding behaviour runs (role raider or a raid
   * behaviour), narrowed to the reach group's ids when one is picked. */
  function groups() {
    var A = window.Armada;
    var g = A && A.groups ? A.groups() : null;
    if (g && Object.keys(g).length) return g;
    var p = primary();
    if (!p) return {};
    try { return JSON.parse(window.localStorage.getItem('structs.armada.groups.' + p.player_id) || '{}') || {}; } catch (e) { return {}; }
  }
  function raiders() {
    var rows = ((W.roster && W.roster.rows) || []).filter(function (r) {
      return r && r.role !== 'primary' && (/raid/i.test(str(r.role)) || /raid/i.test(str(r.profile)));
    });
    var g = W.reach != null ? groups()[W.reach] : null;
    if (g && Array.isArray(g.ids)) rows = rows.filter(function (r) { return g.ids.indexOf(str(r.player_id)) >= 0; });
    return rows;
  }
  function dark(r) { var cap = num(r && r.capacity), load = num(r && r.load); return cap != null && load != null && load > cap ? load - cap : 0; }
  /* The lead a planet gets by default: online, not raiding, the fullest battery. */
  function leadFor(planet, taken) {
    var list = raiders().filter(function (r) { return !dark(r) && !busyAt(r.player_id) && !(taken && taken[r.player_id]); });
    // The fullest battery first; ties keep the roster's order (Array sort is stable).
    list.sort(function (a, b) { return (level(b.charge) || 0) - (level(a.charge) || 0); });
    return list[0] || null;
  }
  function leadDesc(r) {
    var d = dark(r);
    if (d) return 'dark' + SEP + 'needs ' + kw(d) + ' kW';
    var b = busyAt(r.player_id);
    var parts = ['online', 'charge ' + (level(r.charge) || 0) + ' of 5'];
    if (b) parts.push('raiding ' + b);
    else if (r.fleet_id) parts.push('fleet ' + r.fleet_id + (r.planet_id ? ' at ' + r.planet_id : ''));
    return parts.join(SEP);
  }

  function snapOf(planet, fresh) {
    var c = W.snaps[planet];
    if (!fresh && c && Date.now() - c.at < 30000) return Promise.resolve(c.snap);
    return read0('mcp_raid_state', { planetId: planet, fleetId: null }).then(function (d) {
      var s = d && d.snapshot ? d.snapshot : null;
      W.snaps[planet] = { snap: s, at: Date.now() };
      return s;
    });
  }
  function fleetSnapOf(fleet) {
    var c = W.fleetSnaps[fleet];
    if (c && Date.now() - c.at < 60000) return Promise.resolve(c.snap);
    return read0('mcp_raid_state', { planetId: null, fleetId: fleet }).then(function (d) {
      var s = d && d.snapshot ? d.snapshot : null;
      W.fleetSnaps[fleet] = { snap: s, at: Date.now() };
      return s;
    });
  }
  function readPrices() {
    if (W.prices && Date.now() - W.pricesAt < 60000) return Promise.resolve(W.prices);
    return read0('mcp_board_prices').then(function (v) { W.prices = v && Array.isArray(v.rows) ? v.rows : null; W.pricesAt = Date.now(); return W.prices; });
  }
  /* Our raid task's rate on a planet (the hasher reports hashes per millisecond). */
  function readRates() {
    return read0('list_hash_tasks').then(function (v) {
      var out = {};
      ((v && v.tasks) || []).forEach(function (t) {
        if (/raid/i.test(str(t.task_type)) && t.target_id && num(t.hashrate) > 0) out[str(t.target_id)] = num(t.hashrate) * 1000;
      });
      W.rate = out;
      return out;
    });
  }
  /* A page that hosts a Raid Ticket without the Simulator's files (board.html's ⌘K)
   * loads them once, in order, when the first odds are asked for. */
  var simLoading = null;
  function loadSim() {
    if (SR()) return Promise.resolve(true);
    if (simLoading) return simLoading;
    var files = ['simulator-types.js', 'simulator-chain.js', 'simraid.js'].filter(function (f) {
      return !(f === 'simulator-types.js' && window.SimulatorTypes) && !(f === 'simulator-chain.js' && window.SimulatorChain);
    });
    simLoading = files.reduce(function (p, f) {
      return p.then(function () {
        return new Promise(function (resolve) {
          var sc = doc.createElement('script');
          sc.src = f;
          sc.onload = function () { resolve(true); };
          sc.onerror = function () { resolve(false); };
          (doc.head || doc.body).appendChild(sc);
        });
      });
    }, Promise.resolve(true)).then(function () { return !!SR(); });
    return simLoading;
  }
  /* SimRaid for a raid not yet sent: the planet as it stands, the lead's hulls. */
  function preSend(planet, lead, sseed) {
    if (!lead) return Promise.resolve(null);
    if (!SR()) return loadSim().then(function (ok) { return ok ? preSend(planet, lead, sseed) : null; });
    return Promise.all([snapOf(planet), lead.fleet_id ? fleetSnapOf(lead.fleet_id) : Promise.resolve(null), readPrices()]).then(function (r) {
      var rd = raiderOf(lead, r[1]);
      if (!r[0] || !rd) return null;
      return runSim(r[0], { seed: sseed, prices: r[2], raider: rd, hash_rate: W.rate[planet] || null });
    });
  }

  var SHOW = { all: 'all', open: 'open', rivals: 'rivals', priority: 'priority' };
  function pageSize() {
    // Measured to the section's own height (rows wrap to two or three lines).
    var h = W.host && W.host.clientHeight;
    return h > 0 ? Math.max(4, Math.floor((h - 130) / 60)) : 12;
  }
  /* Targets: the board (all rows, unpriced) → 20 runs each with its default lead
   * → the board again with the runs, sorted by Net, one page. */
  function readTargets() {
    var filter = SHOW[W.show] || 'all';
    return read0('mcp_war_targets', { sort: 'net', filter: filter, page: 0, page_size: 500 }).then(function (all) {
      if (!all) return null;
      var rows = all.rows || [];
      var taken = {};
      var jobs = rows.map(function (row) {
        var planet = str(row.planet);
        var lead = leadFor(planet, null);
        if (!lead) return Promise.resolve(null);
        taken[lead.player_id] = true;
        return preSend(planet, lead, row.sim_seed).then(function (sim) {
          if (sim) W.sims[planet] = { sim: sim, lead: lead.player_id, at: Date.now() };
          return sim;
        });
      });
      return Promise.all(jobs).then(function () {
        var sims = {};
        rows.forEach(function (r) {
          var s = W.sims[str(r.planet)];
          if (s && s.sim) sims[str(r.planet)] = slim(s.sim);
        });
        var args = { sort: 'net', filter: filter, page: W.page, page_size: pageSize() };
        if (Object.keys(sims).length) args.sims = sims;
        return read0('mcp_war_targets', args).then(function (t) { return t || all; });
      });
    }).then(function (t) { W.targets = t; return t; });
  }
  /* What the app needs of a run (the window keeps the rest for the Loss words). */
  function slim(sim) {
    return { lands_first: sim.lands_first, of: sim.of, expected_ore: sim.expected_ore, net_alpha: sim.net_alpha,
      losses: attackerLosses(sim).map(function (l) { return { side: 'attacker', type: l.type, type_id: l.type_id, in: l.in, count: l.count, alpha_each: l.alpha_each, alpha: l.alpha }; }),
      gaps: sim.gaps || [], seed: sim.seed };
  }
  function readAll(force) {
    if (!force && W.readAt && Date.now() - W.readAt < 2000 && W.targets) return Promise.resolve(W);
    return Promise.all([read0('mcp_roster'), read0('mcp_war_bundle'), read0('mcp_raids'), readPrices(), readRates()]).then(function (r) {
      W.roster = r[0] || W.roster;
      // The reach group opens on ⌘1 when the armada has groups (B6:1 `Reach of ⌘1 Raiders ▾`).
      if (W.reach === undefined) { var gk = Object.keys(groups()).sort(); W.reach = gk.length ? gk[0] : null; }
      W.bundle = r[1] || W.bundle;
      W.raids = r[2] || W.raids;
      return readTargets();
    }).then(function () { W.readAt = Date.now(); return W; });
  }

  // ══════════════════════════════════════════════════════════════════════════
  // The section
  // ══════════════════════════════════════════════════════════════════════════
  function liveRaids() {
    var exp = expeditions();
    return (((W.raids && W.raids.raids) || []).filter(function (x) { return x && x.live && x.our_side === 'attacker'; })).map(function (x) {
      var e = exp.filter(function (y) { return str(y.target_planet) === str(x.planet_id); })[0] || null;
      return { row: x, exp: e, planet: str(x.planet_id), lead: e ? str(e.raider_player) : str(x.attacker || ''), fleet: str((e && e.fleet_id) || x.fleet_id || '') };
    });
  }
  function tabs() {
    var n = liveRaids().length;
    return TABS.map(function (t) { return { key: t[0], label: t[0] === 'raids' && n ? 'Raids ' + n : t[1] }; });
  }
  function ready() {
    return invoke('mcp_war_targets', { page: 0, page_size: 1 }).then(function () { return true; }, function () { return false; });
  }
  function render(host, tab, ctx) {
    W.opts = ctx || {};
    var tk = OWN[tab] ? tab : 'targets';
    if (W.host !== host || !W.body) {
      W.host = host;
      host.innerHTML = '';
      host.classList.add('war');
      W.resSlot = host.appendChild(el('div', 'war-res'));
      W.tkHost = host.appendChild(el('div', 'war-tk'));
      W.body = host.appendChild(el('div', 'war-body'));
    }
    W.tab = tk;
    host.setAttribute('data-tab', tk);
    if (W.tk && !W.tk.closed) return Promise.resolve();
    return readAll(false).then(function () { if (W.host === host && W.tab === tk) { draw(); relabel(); } });
  }
  function unmount(host) {
    if (host && host !== W.host) return;
    W.host = null; W.body = null; W.resSlot = null; W.tkHost = null;
  }
  function draw() {
    if (!W.body) return;
    W.body.innerHTML = '';
    W.body.classList.remove('hidden');
    if (W.tab === 'targets') drawTargets(W.body);
    else if (W.tab === 'raids') drawRaids(W.body);
    else if (W.tab === 'posture') drawPosture(W.body);
    else if (W.tab === 'lists') drawLists(W.body);
  }
  function redraw(force) { return readAll(force).then(function () { if (W.host) { draw(); relabel(); } }); }
  /* Tab words follow the count (Raids 3 after a send). */
  function relabel() {
    var bar = doc.querySelector('#cmd-tabs [role="tablist"]');
    if (!bar) return;
    tabs().forEach(function (t) { var b = bar.querySelector('[data-tab="' + t.key + '"]'); if (b) b.textContent = t.label; });
  }
  function go(tab) {
    var C = Cmd();
    if (C && C.go && C.state && C.state.section !== undefined) { C.go('war', tab); return true; }
    return false;
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Targets (B6:1, 1b)
  // ══════════════════════════════════════════════════════════════════════════
  function windowCell(td, w) {
    w = w || {};
    var parts = str(w.words || (w.open ? 'open' : 'shut · siege')).split(/\s*·\s*/);
    put(td, [parts[0] + (parts.length > 1 ? ' ·' : '')]);
    var rest = parts.slice(1).join(SEP);
    if (w.kind === 'cmd_offline' && num(w.open_ms)) rest += ' since ' + hhmm(w.open_ms);
    if (rest) { td.appendChild(el('br')); td.appendChild(el('span', 'xs hint', rest)); }
  }
  function standingPill(row) {
    if (row.standing === 'rival') return pill('them std', 'Rival');
    if (row.standing === 'priority') return pill(null, 'Priority');
    if (row.standing === 'decoy') return pill(null, 'Decoy');
    return null;
  }
  function checkedList() { return Object.keys(W.checked).filter(function (k) { return W.checked[k]; }); }
  function drawTargets(body) {
    var t = W.targets || {};
    var rows = t.rows || [];
    var counts = t.counts || {};
    var boxes = checkedList().length > 0;
    // Show (radiogroup) · Reach of ▾
    var top = body.appendChild(el('div', 'rowx war-show'));
    var seg = top.appendChild(el('div', 'seg sm'));
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', 'Show');
    var opts = [['all', 'Raidable', counts.raidable], ['open', 'Window open', counts.window_open], ['rivals', 'Rivals', counts.rivals], ['priority', 'Priority', counts.priority]];
    opts.filter(function (o) { return o[2] != null; }).forEach(function (o) {
      var b = seg.appendChild(btn(null, o[1] + ' ' + commas(o[2])));
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', W.show === o[0] ? 'true' : 'false');
      b.tabIndex = W.show === o[0] ? 0 : -1;
      b.setAttribute('data-show', o[0]);
      b.addEventListener('click', function () { W.show = o[0]; W.page = 0; redraw(true); });
    });
    seg.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      var list = Array.prototype.slice.call(seg.children);
      var i = list.indexOf(doc.activeElement);
      var j = (i + (e.key === 'ArrowRight' ? 1 : -1) + list.length) % list.length;
      e.preventDefault();
      list[j].focus(); list[j].click();
    });
    top.appendChild(el('span', 'grow'));
    if (boxes) {
      var n = checkedList().length;
      var pg = top.appendChild(el('span', 'pg'));
      pg.appendChild(el('span', 'hint', n + ' checked'));
      var plan = pg.appendChild(btn('btn wrap'));
      var sg = plan.appendChild(el('span', 'segs'));
      if (n === 1) sg.appendChild(el('span', 'pl', 'Raid ' + checkedList()[0]));
      else {
        var g = W.reach != null ? groups()[W.reach] : null;
        sg.appendChild(el('span', 'pl', 'Raid ' + n + ' planets'));
        sg.appendChild(el('span', 'pl', n + ' of ' + (g ? '⌘' + W.reach : 'your raiders')));
        sg.appendChild(el('span', 'pl', 'charge each lead'));
      }
      put(plan, [' ', el('span', 'opn', '▸')]);
      plan.setAttribute('aria-label', words(plan).replace(/\s*▸$/, '') + ', opens Ticket');
      plan.setAttribute('data-bulk', String(n));
      plan.addEventListener('click', function () { if (n === 1) War.raid({ planet: checkedList()[0] }); else War.raidBulk(checkedList()); });
    }
    var gs = groups();
    var pick = top.appendChild(btn('pick'));
    var g0 = W.reach != null ? gs[W.reach] : null;
    put(pick, g0 ? ['Reach of ', el('span', 'kbd', '⌘' + W.reach), ' ' + str(g0.name) + ' ▾'] : ['Reach of all raiders ▾']);
    pick.setAttribute('aria-label', 'Reach of ' + (g0 ? str(g0.name) : 'all raiders'));
    pick.setAttribute('data-reach', '');
    menu(pick, function () {
      var items = [{ key: '', label: 'All raiders', checked: W.reach == null }];
      Object.keys(gs).sort().forEach(function (k) { items.push({ key: k, label: ['⌘' + k + ' ' + str(gs[k].name)], desc: ((gs[k].ids || []).length) + ' replicants', checked: String(W.reach) === k }); });
      return items;
    }, function (k) { W.reach = k === '' ? null : k; W.sims = {}; redraw(true); }, 'Reach of');

    // With Raid off (or before its first scan) the board is empty: drawn empty (P5-R gap 9).
    var pnl = body.appendChild(el('div', 'pnl'));
    var table = pnl.appendChild(el('table', 'tbl cmp war-targets'));
    table.setAttribute('role', 'grid');
    table.setAttribute('aria-label', 'Targets');
    table.setAttribute('aria-rowcount', String((num(t.total) || rows.length) + 1));
    var thead = table.appendChild(el('thead'));
    var hr = thead.appendChild(el('tr'));
    hr.setAttribute('role', 'row');
    var heads = (boxes ? [['Select', 'ckc']] : []).concat([['Target'], ['Window'], ['Ore', 'r'], ['Shield', 'r'], ['Def.', 'r', 'Defenders'], ['Net', 'r'], ['Loss']]).concat(boxes ? [] : [['Picked']]);
    heads.forEach(function (h) {
      var th = hr.appendChild(el('th', h[1] || null));
      th.setAttribute('role', 'columnheader');
      if (h[0] === 'Select') {
        var all = th.appendChild(btn('ck'));
        all.setAttribute('role', 'checkbox');
        var nc = checkedList().length;
        all.setAttribute('aria-checked', nc && nc >= rows.length ? 'true' : nc ? 'mixed' : 'false');
        all.setAttribute('aria-label', 'Select all, ' + rows.length);
        all.tabIndex = -1;
        all.addEventListener('click', function () { var on = checkedList().length < rows.length; rows.forEach(function (r) { W.checked[str(r.planet)] = on; }); draw(); });
      } else th.textContent = h[0];
      if (h[2]) th.setAttribute('aria-label', h[2]);
      if (h[0] === 'Net') th.setAttribute('aria-sort', 'descending');
    });
    var tbody = table.appendChild(el('tbody'));
    var trs = [];
    rows.forEach(function (row, i) {
      var planet = str(row.planet);
      var sim = (W.sims[planet] || {}).sim || null;
      var tr = tbody.appendChild(el('tr'));
      tr.setAttribute('role', 'row');
      tr.setAttribute('aria-rowindex', String((num(t.page) || 0) * (num(t.page_size) || rows.length) + i + 2));
      tr.setAttribute('data-planet', planet);
      tr.setAttribute('data-player', str(row.player));
      var on = !!W.checked[planet];
      if (boxes) tr.setAttribute('aria-checked', on ? 'true' : 'false');
      if (on || W.sel === planet) tr.classList.add('sel');
      tr.tabIndex = (W.focus ? W.focus === planet : i === 0) ? 0 : -1;
      if (boxes) {
        var tdc = tr.appendChild(el('td', 'ckc'));
        tdc.setAttribute('role', 'gridcell');
        var ck = tdc.appendChild(btn('ck'));
        ck.setAttribute('role', 'checkbox');
        ck.setAttribute('aria-checked', on ? 'true' : 'false');
        ck.setAttribute('aria-label', 'Select ' + str(row.name || row.player));
        ck.tabIndex = -1;
        ck.addEventListener('click', function (e) { e.stopPropagation(); toggle(planet); });
      }
      // Target: name · id (its Dossier), then planet · guild · ambit and the standing
      var td = tr.appendChild(el('td'));
      td.setAttribute('role', 'gridcell');
      var a = td.appendChild(ref([str(row.name || row.player) + SEP, idSpan(row.player)], 'player', str(row.player), 't ref'));
      a.tabIndex = -1;
      if (row.replicant) { td.appendChild(doc.createTextNode(' ')); td.appendChild(pill(null, 'Replicant')); }
      td.appendChild(el('br'));
      var sub = td.appendChild(el('span', 'xs hint'));
      put(sub, [idSpan(planet), SEP + (row.guild_name ? str(row.guild_name) : row.guild ? '' : 'no guild')]);
      if (!row.guild_name && row.guild) sub.appendChild(idSpan(row.guild));
      if (row.reach && row.reach.ambit) sub.appendChild(doc.createTextNode(SEP + ambWord(row.reach.ambit)));
      var sp = standingPill(row);
      if (sp) { sub.appendChild(doc.createTextNode(' ')); sub.appendChild(sp); }
      if (boxes && row.gate && row.gate.picked === false && row.gate.blocked_by) {
        sub.appendChild(doc.createTextNode(SEP + 'not picked' + SEP + str(row.gate.blocked_by)));
      }
      var cell = function (cls) { var c = tr.appendChild(el('td', cls || null)); c.setAttribute('role', 'gridcell'); return c; };
      windowCell(cell(), row.window);
      cell('r').textContent = num(row.stored_ore) != null ? commas(row.stored_ore) : '';
      cell('r').textContent = num(row.shield) != null ? commas(row.shield) : '';
      cell('r').textContent = num(row.defenders) != null ? String(row.defenders) : '';
      var tn = cell('r yl');
      if (num(row.net_alpha) != null) {
        tn.appendChild(alphaVal(num(row.net_alpha)));
        if (num(row.expected_ore) != null) { tn.appendChild(el('br')); tn.appendChild(el('span', 'xs hint', approx(num(row.expected_ore)) + ' ore')); }
      } else if (num(row.expected_ore) != null) {
        tn.appendChild(el('span', 'xs hint', approx(num(row.expected_ore)) + ' ore'));
      }
      var tl = cell();
      var lp = lossParts(sim);
      if (lp) put(tl, lp);
      if (!boxes) {
        var tp = cell();
        if (row.gate && row.gate.picked) tp.textContent = '✓';
        else if (row.gate && row.gate.blocked_by) str(row.gate.blocked_by).split(/\s*·\s*/).forEach(function (w, j) { if (j) tp.appendChild(doc.createTextNode(SEP)); tp.appendChild(el('span', 'nw', w)); });
      }
      tr.setAttribute('aria-label', rowSays(row, sim, i));
      tr.addEventListener('click', function () { focusRow(tr, true); });
      tr.addEventListener('focus', function () { W.focus = planet; });
      trs.push(tr);
    });
    tbody.addEventListener('keydown', function (e) {
      var i = trs.indexOf(doc.activeElement);
      if (i < 0) return;
      var planet = trs[i].getAttribute('data-planet');
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        var j = e.key === 'Home' ? 0 : e.key === 'End' ? trs.length - 1 : Math.max(0, Math.min(trs.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)));
        focusRow(trs[j], true);
      } else if (e.key === ' ') {
        e.preventDefault();
        toggle(planet);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        nav('player', trs[i].getAttribute('data-player'));
      }
    });
    // Footer: `1–6 of 23 · order picks 19 · 1 protected · not listed` · ‹ › · Lists ›
    var strip = pnl.appendChild(el('div', 'strip'));
    var size = num(t.page_size) || rows.length, pg0 = num(t.page) || 0, total = num(t.total) != null ? num(t.total) : rows.length;
    var bits = [rows.length ? (pg0 * size + 1) + '–' + (pg0 * size + rows.length) + ' of ' + commas(total) : '0 of ' + commas(total)];
    if (counts.picked != null) bits.push('order picks ' + commas(counts.picked));
    if (num(t.protected_not_listed)) bits.push(commas(t.protected_not_listed) + ' protected' + SEP + 'not listed');
    strip.appendChild(el('span', null, bits.join(SEP)));
    strip.appendChild(el('span', 'grow'));
    if ((num(t.pages) || 1) > 1) {
      var prev = strip.appendChild(btn('lb', '‹'));
      prev.setAttribute('aria-label', 'Previous page');
      if (pg0 <= 0) { prev.classList.add('na'); prev.setAttribute('aria-disabled', 'true'); } else prev.addEventListener('click', function () { W.page = pg0 - 1; redraw(true); });
      var next = strip.appendChild(btn('lb', '›'));
      next.setAttribute('aria-label', 'Next page');
      if (pg0 >= (num(t.pages) || 1) - 1) { next.classList.add('na'); next.setAttribute('aria-disabled', 'true'); } else next.addEventListener('click', function () { W.page = pg0 + 1; redraw(true); });
    }
    strip.appendChild(door('Lists', function () { if (!go('lists')) { W.tab = 'lists'; draw(); } }));
  }
  function rowSays(row, sim, i) {
    var w = [String(i + 1), str(row.name || row.player)];
    if (row.guild_name) w.push(str(row.guild_name));
    w.push('planet ' + str(row.planet));
    if (row.window) w.push('window ' + str(row.window.words || '').replace(/\s*·\s*/g, ', '));
    if (row.standing) w.push(row.standing === 'rival' ? 'Rival' : row.standing === 'priority' ? 'Priority' : str(row.standing));
    if (num(row.stored_ore) != null) w.push('ore ' + commas(row.stored_ore));
    if (num(row.shield) != null) w.push('shield ' + row.shield);
    if (num(row.defenders) != null) w.push(row.defenders + (row.defenders === 1 ? ' defender' : ' defenders'));
    var s = w.join(', ') + '.';
    if (num(row.net_alpha) != null) s += ' Net about ' + signed(row.net_alpha) + ' alpha' + (num(row.expected_ore) != null ? ', about ' + commas(row.expected_ore) + ' ore expected' : '') + '.';
    if (row.gate) s += row.gate.picked ? ' Picked.' : (row.gate.blocked_by ? ' Not picked: ' + str(row.gate.blocked_by).replace(/\s*·\s*/g, ', ') + '.' : '');
    return s;
  }
  function focusRow(tr, open) {
    var tb = tr.parentNode;
    Array.prototype.forEach.call(tb.children, function (x) { x.tabIndex = -1; if (!W.checked[x.getAttribute('data-planet')]) x.classList.remove('sel'); });
    tr.tabIndex = 0;
    tr.classList.add('sel');
    W.focus = W.sel = tr.getAttribute('data-planet');
    try { tr.focus(); } catch (e) { /* jsdom */ }
    if (open) nav('player', tr.getAttribute('data-player'));     // the pane follows focus (B6:1b note 3)
  }
  function toggle(planet) {
    W.checked[planet] = !W.checked[planet];
    W.focus = planet;
    draw();
    var tr = W.body && W.body.querySelector('tr[data-planet="' + planet + '"]');
    if (tr) try { tr.focus(); } catch (e) { /* jsdom */ }
  }

  // ══════════════════════════════════════════════════════════════════════════
  // The Raid Ticket (B6:2) and the bulk Raid Ticket (B6:2b)
  // ══════════════════════════════════════════════════════════════════════════
  function targetRow(planet) { return (((W.targets && W.targets.rows) || []).filter(function (r) { return str(r.planet) === str(planet); })[0]) || null; }
  function planetOfPlayer(pid) {
    var r = (((W.targets && W.targets.rows) || []).filter(function (x) { return str(x.player) === str(pid); })[0]);
    if (r) return Promise.resolve(str(r.planet));
    return read0('mcp_player_profile', { player: pid }).then(function (p) {
      var e = p && p.entity && (p.entity.Player || p.entity);
      return str((e && (e.planetId || e.planet_id)) || (p && p.planet_id) || '') || null;
    });
  }
  function asOf() { var p = primary(); return p ? { name: str(p.name || p.player_id), id: str(p.player_id) } : null; }
  /* Plan phrases from the app's label and the Charge row. */
  function planPhrases(pv, fallback) {
    var label = str(pv && pv.planLabel) || fallback;
    var ph = label.split(/\s+·\s+/).filter(Boolean).map(function (w) {
      var m = /^(.*?)(\d+-\d+)(.*)$/.exec(w);
      return m ? [m[1], { id: m[2] }, m[3]].filter(function (x) { return x !== ''; }) : [w];
    });
    var c = pv && pv.charge;
    if (c && c.from != null && c.to != null) ph.push(['charge ' + str(c.owner) + ' ' + c.from + ARROW + c.to]);
    return ph;
  }
  /* Where a War Ticket draws: Command's War main when this window has it, else the
   * caller's host (a popped-out Dossier, ⌘K). */
  function ticketPlace(opts, then) {
    opts = opts || {};
    var C = Cmd();
    var inCommand = C && C.state && doc.getElementById('cmd-main') && !/[?&]view=(dossier|appliance)/.test(location.search || '');
    if (inCommand) {
      if (opts.onClose) { try { opts.onClose('cancel'); } catch (e) { /* the caller's own business */ } }
      var ready = function () { return W.host && W.tkHost; };
      if (!(C.state.section === 'war' && ready())) C.go('war', 'targets');
      return waitFor(ready, 3000).then(function () {
        return then({ host: W.tkHost, slot: function () { return W.resSlot; }, war: true });
      });
    }
    return then({ host: opts.host || (Tk() && Tk().float()), slot: opts.slot || null, onClose: opts.onClose, onResult: opts.onResult, war: false });
  }
  function waitFor(fn, ms) {
    return new Promise(function (resolve) {
      var t0 = Date.now();
      (function poll() { var v = null; try { v = fn(); } catch (e) { v = null; } if (v || Date.now() - t0 > ms) resolve(v); else setTimeout(poll, 30); })();
    });
  }
  function coverMain(on) {
    if (W.body) W.body.classList.toggle('hidden', !!on);
  }
  function ensureReads() { return W.roster && W.bundle ? Promise.resolve() : readAll(false); }

  function raid(o, opts) {
    o = o || {};
    var T = Tk();
    if (!T || !T.chain) return Promise.resolve(null);
    return ensureReads().then(function () {
      return o.planet ? str(o.planet) : (o.player ? planetOfPlayer(o.player) : null);
    }).then(function (planet) {
      if (!planet) return null;
      return ticketPlace(opts, function (place) { return raidTicket(planet, o, place); });
    });
  }
  function raidTicket(planet, o, place) {
    var T = Tk();
    var row = targetRow(planet) || {};
    var lead = o.raider ? (rosterRow(o.raider) || { player_id: o.raider, name: o.raider }) : (leadFor(planet) || raiders()[0] || null);
    var cur = { lead: lead, sim: null };
    var leadMenu = null;
    function simFor() {
      return preSend(planet, cur.lead, row.sim_seed).then(function (s) { cur.sim = s; return s; });
    }
    var spec = {
      act: 'raid', key: 'cmd-enter',
      title: ['Raid' + SEP, { id: planet }],
      as: asOf(),
      refusalSubject: function () { return 'Raid ' + planet; },
      fields: function (box, t) {
        var f = box.appendChild(el('div', 'fld war-lead'));
        var lab = f.appendChild(el('label', null, 'Lead'));
        lab.id = 'war-lead-' + (++seq);
        var b = f.appendChild(btn('pick'));
        b.setAttribute('aria-labelledby', lab.id);
        b.setAttribute('data-lead', '');
        var d = f.appendChild(el('span', 's2 xs hint'));
        d.id = 'war-lead-d-' + seq;
        b.setAttribute('aria-describedby', d.id);
        function paint() {
          b.textContent = '';
          var g = W.reach != null ? groups()[W.reach] : null;
          put(b, [g ? el('span', 'kbd', '⌘' + W.reach) : null, g ? ' ' : null, cur.lead ? nameOf(cur.lead.player_id) : 'no raider', ' ▾']);
          d.textContent = cur.lead ? leadDesc(cur.lead) : '';
        }
        paint();
        leadMenu = menu(b, function () {
          return raiders().map(function (r) {
            var dk = dark(r);
            return { key: str(r.player_id), label: nameOf(r.player_id), desc: leadDesc(r), na: !!dk || !!busyAt(r.player_id), checked: cur.lead && str(cur.lead.player_id) === str(r.player_id) };
          });
        }, function (k) {
          cur.lead = rosterRow(k);
          paint();
          simFor().then(function () { t.update(); });
        }, 'Lead');
        t.menuOpen = function () { return leadMenu && leadMenu.isOpen(); };
        t.closeMenu = function () { if (leadMenu) leadMenu.close(true); };
      },
      args: function () {
        var a = { raider: cur.lead ? str(cur.lead.player_id) : '', planet: planet };
        if (cur.sim) a.sim = slim(cur.sim);
        return a;
      },
      // The Lead field already says the lead's line: its Effect row would say it twice.
      preview: function (args) { return previewAct('raid', args, function (e) { return e.label !== 'Lead'; }); },
      plan: function (args, pv) { return planPhrases(pv, 'Raid ' + planet); },
      result: function () { return { words: ['Sent Raid ', { id: planet }] }; },
      slot: place.slot || null,
      onOpen: function (t) {
        W.tk = t;
        if (place.war) coverMain(true);
        var bs = t.root.querySelector('.btns');
        if (bs) bs.appendChild(door(['Simulate ', idSpan(planet)], function () { War.simulate({ planet: planet, raider: cur.lead && cur.lead.player_id }); }, 'Simulate ' + planet));
      },
      onClose: function (why) {
        W.tk = null;
        if (place.war) coverMain(false);
        if (place.onClose) { try { place.onClose(why); } catch (e) { /* caller */ } }
      },
      onResult: function (lineEl, res) {
        W.checked = {};
        if (place.war) afterSend(lineEl);
        else if (place.onResult) { try { place.onResult([lineEl], res); } catch (e) { /* caller */ } }
      },
    };
    return simFor().then(function () { return T.chain(place.host, spec); });
  }
  /* mcp_ticket_preview in Ticket.chain's shape (its plan {label, key} → planLabel). */
  function previewAct(act, args, keep) {
    return invoke('mcp_ticket_preview', { act: act, args: args }).then(function (pv) {
      pv = pv || {};
      var T = Tk();
      if ((pv.built_at_block || pv.block) && T && T.clock) T.clock.set(pv.built_at_block || pv.block);
      if (pv.plan && !Array.isArray(pv.plan) && typeof pv.plan === 'object') { pv.planLabel = pv.plan.label; pv.planKey = pv.plan.key; pv.plan = null; }
      if (keep && Array.isArray(pv.effect)) pv.effect = pv.effect.filter(function (e) { return e && keep(e); });
      if (pv.plan == null) pv.plan = planPhrases(pv, verbOf(act));
      return pv;
    });
  }
  function verbOf(act) { return act === 'raid_bulk' ? 'Raid' : act.charAt(0).toUpperCase() + act.slice(1); }
  /* What landed is drawn: the Raids tab with the new rows; the line keeps focus. */
  function afterSend(lineEl) {
    W.readAt = 0;
    if (!go('raids')) { W.tab = 'raids'; }
    redraw(true).then(function () { if (lineEl && lineEl.focus) try { lineEl.focus(); } catch (e) { /* fine */ } });
  }

  function raidBulk(planets, opts) {
    var T = Tk();
    if (!T || !T.chain || !planets || !planets.length) return Promise.resolve(null);
    if (planets.length === 1) return raid({ planet: planets[0] }, opts);
    return ensureReads().then(function () {
      return ticketPlace(opts, function (place) { return bulkTicket(planets.map(str), place); });
    });
  }
  function bulkTicket(planets, place) {
    var T = Tk();
    var taken = {};
    var rows = planets.map(function (p) {
      var l = leadFor(p, taken);
      if (l) taken[l.player_id] = true;
      return { planet: p, row: targetRow(p) || {}, lead: l, sim: null };
    });
    var menus = [];
    function simAll() {
      return Promise.all(rows.map(function (r) { return preSend(r.planet, r.lead, r.row.sim_seed).then(function (s) { r.sim = s; }); }));
    }
    var g = W.reach != null ? groups()[W.reach] : null;
    var spec = {
      act: 'raid_bulk', key: 'cmd-enter',
      title: ['Raid' + SEP + planets.length + ' planets'],
      as: asOf(),
      refusalSubject: function () { return 'Raid ' + planets.length + ' planets'; },
      fields: function (box, t) {
        var f = box.appendChild(el('div', 'fld'));
        f.appendChild(el('label', null, 'From'));
        f.appendChild(el('span', 'val', g ? '⌘' + W.reach + ' ' + str(g.name) + SEP + (g.ids || []).length : 'your raiders' + SEP + raiders().length));
        var tbl = box.appendChild(el('table', 'tbl cmp war-bulk'));
        tbl.setAttribute('aria-label', 'Planets');
        var hr = tbl.appendChild(el('thead')).appendChild(el('tr'));
        [['Planet'], ['Lead'], ['Shield', 'r'], ['Net', 'r']].forEach(function (h) { hr.appendChild(el('th', h[1] || null, h[0])); });
        var tb = tbl.appendChild(el('tbody'));
        rows.forEach(function (r) {
          var tr = tb.appendChild(el('tr'));
          tr.setAttribute('data-planet', r.planet);
          put(tr.appendChild(el('td')), [idSpan(r.planet), SEP + str(r.row.name || r.row.player || '')]);
          var lb = tr.appendChild(el('td')).appendChild(btn('pick'));
          lb.setAttribute('data-lead', r.planet);
          var paint = function () {
            lb.textContent = (r.lead ? nameOf(r.lead.player_id) : 'no raider') + ' ▾';
            lb.setAttribute('aria-label', 'Lead for ' + r.planet + ', ' + (r.lead ? nameOf(r.lead.player_id) : 'no raider'));
          };
          paint();
          menus.push(menu(lb, function () {
            var used = {};
            rows.forEach(function (x) { if (x !== r && x.lead) used[x.lead.player_id] = true; });
            return raiders().map(function (x) {
              return { key: str(x.player_id), label: nameOf(x.player_id), desc: leadDesc(x), na: !!dark(x) || !!busyAt(x.player_id) || !!used[x.player_id], checked: r.lead && str(r.lead.player_id) === str(x.player_id) };
            });
          }, function (k) {
            r.lead = rosterRow(k);
            paint();
            preSend(r.planet, r.lead, r.row.sim_seed).then(function (s) { r.sim = s; paintNet(); t.update(); });
          }, 'Lead for ' + r.planet));
          tr.appendChild(el('td', 'r', num(r.row.shield) != null ? String(r.row.shield) : ''));
          var nt = tr.appendChild(el('td', 'r'));
          nt.setAttribute('data-net', r.planet);
        });
        function paintNet() {
          rows.forEach(function (r) {
            var c = tb.querySelector('[data-net="' + r.planet + '"]');
            if (!c) return;
            c.textContent = '';
            if (r.sim && num(r.sim.net_alpha) != null) c.appendChild(alphaVal(num(r.sim.net_alpha)));
          });
        }
        paintNet();
        t.menuOpen = function () { return menus.some(function (m) { return m.isOpen(); }); };
        t.closeMenu = function () { menus.forEach(function (m) { if (m.isOpen()) m.close(true); }); };
      },
      args: function () {
        var a = { raiders: rows.map(function (r) { return r.lead ? str(r.lead.player_id) : ''; }), planets: planets };
        var sims = {};
        rows.forEach(function (r) { if (r.sim) sims[r.planet] = slim(r.sim); });
        if (Object.keys(sims).length) a.sims = sims;
        return a;
      },
      plan: function (args, pv) {
        var ph = planPhrases(pv, 'Raid ' + planets.length + ' planets');
        var full = rows.every(function (r) { return r.lead && level(r.lead.charge) === 5; });
        ph.push(['charge each lead' + (full ? ' 5' + ARROW + '0' : '')]);
        return ph;
      },
      result: function () { return { words: ['Sent Raid ' + planets.length + ' planets'] }; },
      slot: place.slot || null,
      onOpen: function (t) {
        W.tk = t;
        if (place.war) coverMain(true);
        var bs = t.root.querySelector('.btns');
        if (bs) bs.appendChild(door(['Simulate ' + planets.length + ' planets'], function () { War.simulate({ planet: planets[0], raider: rows[0].lead && rows[0].lead.player_id, planets: planets }); }, 'Simulate ' + planets.length + ' planets'));
      },
      onClose: function (why) {
        W.tk = null;
        if (place.war) coverMain(false);
        if (place.onClose) { try { place.onClose(why); } catch (e) { /* caller */ } }
      },
      onResult: function (lineEl, res) {
        W.checked = {};
        if (place.war) afterSend(lineEl);
        else if (place.onResult) { try { place.onResult([lineEl], res); } catch (e) { /* caller */ } }
      },
      focus: '.war-bulk .pick',
    };
    return simAll().then(function () { return T.chain(place.host, spec); });
  }

  // ══════════════════════════════════════════════════════════════════════════
  // ▲ Call off (§5c Inverses: Raid; B6:2b′, B6:4) — the gesture is the caller's
  // ══════════════════════════════════════════════════════════════════════════
  function callOff(o, opts) {
    o = o || {};
    opts = opts || {};
    var T = Tk();
    if (!T || !T.signAct) return Promise.resolve(null);
    var at = str(o.fleet || o.planet);
    if (!at) return Promise.resolve(null);
    var slot = typeof opts.slot === 'function' ? opts.slot() : (opts.slot || W.resSlot || T.float());
    return Promise.resolve(slot).then(function (sl) {
      return T.signAct('raid_call_off', o.fleet ? { fleet: str(o.fleet) } : { planet: str(o.planet) }).then(function (res) {
        var line = T.chainLine(sl, res, { words: [res.words || 'Called off Raid ' + str(o.planet || at)] });
        if (opts.onClose) { try { opts.onClose('result'); } catch (e) { /* caller */ } }
        if (opts.onResult) { try { opts.onResult([line], res); } catch (e) { /* caller */ } }
        W.readAt = 0;
        if (W.host) redraw(true).then(function () { try { line.focus(); } catch (e) { /* fine */ } });
        else try { line.focus(); } catch (e) { /* fine */ }
        return line;
      }, function (err) {
        var w = err && err.refusal ? str(err.refusal.words) : 'Call off not sent' + SEP + str((err && err.message) || err);
        if (opts.onClose) { try { opts.onClose('cancel'); } catch (e) { /* caller */ } }
        return T.chainRefusal(sl, { act: 'raid_call_off', words: w }, { label: 'Retry', name: 'Retry Call off', press: function () { callOff(o, opts); } });
      });
    });
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Simulate ‹subject› › — the Simulator window on this raid (B6:2a)
  // ══════════════════════════════════════════════════════════════════════════
  var HANDOFF = 'structs.sim.raid';
  function simulate(o) {
    o = o || {};
    if (!o.planet) return Promise.resolve(null);
    var row = targetRow(o.planet) || {};
    var lead = o.raider ? rosterRow(o.raider) : leadFor(o.planet);
    var pay = { planet: str(o.planet), raider: lead ? str(lead.player_id) : null, reach: W.reach, seed: row.sim_seed || null, at_ms: Date.now() };
    // Command and the Simulator share one origin: the window reads this at boot,
    // or hears it (storage event) when it is already open.
    try { window.localStorage.setItem(HANDOFF, JSON.stringify(pay)); } catch (e) { /* no storage: it opens on its setup */ }
    return invoke('simulator_open', {}).catch(function () { return null; }).then(function () { return pay; });
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Raids (B6:3, 2b′) — and the race readout (K0 part 18) we draw here
  // ══════════════════════════════════════════════════════════════════════════
  function gateOf(snap) {
    var structs = (snap && snap.structs) || [];
    var cs = structs.filter(function (s) { return s && s.side !== 'attacker' && s.is_command; })[0] || null;
    var owner = str(snap && (snap.owner_name || snap.owner));
    if (cs && cs.destroyed) return { open: true, cs: cs, words: ['window open' + SEP, nw([owner + "'s ", sref(cs, { owner: false })]), ' destroyed'], short: 'window open' };
    if (cs && cs.online === false) return { open: true, cs: cs, words: ['window open' + SEP, nw([owner + "'s ", sref(cs, { owner: false })]), ' offline' + SEP, val('HP ' + (num(cs.health) != null ? cs.health : '?') + ' of ' + (num(cs.max_health) || '?'))], short: 'window open' };
    if (!cs && snap && snap.owner_defenses_secure === false) return { open: true, words: ['window open' + SEP + 'fleet away'], short: 'window open' };
    if (snap && snap.owner_defenses_secure === false) return { open: true, cs: cs, words: ['window open'], short: 'window open' };
    return { open: false, cs: cs, words: ['shut' + SEP + 'siege'], short: 'shut' + SEP + 'siege' };
  }
  function raidSim(lr, snap) {
    if (!snap) return null;
    return runSim(snap, { prices: W.prices, hash_rate: W.rate[lr.planet] || null });
  }
  function doneWords(sim) {
    var d = sim && sim.proof && sim.proof.done;
    if (!d || num(d.from) == null) return null;
    var a = commas(d.from), b = commas(d.to);
    return { short: '~' + a.slice(-3) + '–' + b.slice(-3), long: '~' + a + '–' + b, from: num(d.from), to: num(d.to) };
  }
  function inSecs(blocks) { var s = Math.max(0, Math.round(blocks * BLOCK_S)); return s; }
  function spanWords(a, b) {
    var sa = inSecs(a), sb = inSecs(b);
    if (sb < 120) return '~' + sa + '–' + sb + ' s';
    var m = function (s) { var h = Math.round(s / 30) / 2; return String(h); };
    return '~' + m(sa) + '–' + m(sb) + ' min';
  }
  function readout(lr, snap, sim, o) {
    o = o || {};
    var box = el('div', 'race in');
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'Raid on ' + lr.planet);
    var g = gateOf(snap);
    var hd = box.appendChild(el('p', 'hd'));
    put(hd, ['Raid ', idSpan(lr.planet), SEP].concat(g.words));
    var h = num(snap && snap.height) || 0, start = num(snap && snap.block_start_raid) || 0;
    var dn = doneWords(sim);
    if (g.open && start && h >= start) {
      var pr = box.appendChild(el('span', 'pr'));
      if (dn) {
        var bk = pr.appendChild(el('span', 'bk'));
        var spanAll = Math.max(1, dn.to - start), done = Math.max(0, h - start);
        var bar = bk.appendChild(el('i'));
        bar.setAttribute('role', 'img');
        bar.setAttribute('aria-label', 'Raid clock ' + done + ' of ' + spanAll + ' blocks; proof done between blocks ' + commas(dn.from) + ' and ' + commas(dn.to));
        var fill = bar.appendChild(el('b'));
        fill.style.width = Math.min(100, Math.round(100 * done / spanAll)) + '%';
        var tk = bar.appendChild(el('b', 'tk'));
        tk.style.left = Math.min(100, Math.round(100 * (dn.from - start) / spanAll)) + '%';
        bk.appendChild(el('span', 'clk', done + ' of ' + spanAll + ' blocks')).setAttribute('aria-hidden', 'true');
      }
      var segs = pr.appendChild(el('span', 'segs'));
      var E = SR();
      segs.appendChild(el('span', null, 'proof'));
      if (E) segs.appendChild(el('span', null, 'difficulty ' + E.difficulty(h - start, num(snap.planetary_shield) || 0)));
      if (dn) {
        put(segs.appendChild(el('span')), ['done ', val(dn.long)]);
        put(segs.appendChild(el('span')), ['in ', val(spanWords(Math.max(0, dn.from - h), Math.max(0, dn.to - h)))]);
      }
      if (sim && num(sim.net_alpha) != null) segs.appendChild(el('span')).appendChild(nw(['Net ', alphaVal(num(sim.net_alpha))]));
    }
    // The threat: the gate's Command Ship can come back while its owner's charge pays Activate.
    var cs = g.cs;
    if (g.open && cs && cs.online === false && !cs.destroyed) {
      var lastA = num(snap.owner_last_action), ch = lastA != null && h ? level(h - lastA) : num(snap.owner_charge);
      if (ch != null && ch >= 2 && snap.owner_overloaded !== true) {
        var arr = box.appendChild(el('div', 'arr'));
        var tp = arr.appendChild(el('span', 'pill them')).appendChild(el('span', 'segs'));
        put(tp.appendChild(el('span')), [nw([str(snap.owner_name || snap.owner) + "'s ", sref(cs, { owner: false })]), ' can reactivate']);
        tp.appendChild(el('span', null, 'charge ' + ch + ' of 5'));
      }
    }
    if (sim && sim.lands_first != null && g.open) {
      put(box.appendChild(el('p', 'odds')), ['proof lands first in ', val(oddsWords(sim))]);
    }
    if (o.levers !== false && lr.fleet) {
      var lev = box.appendChild(el('div', 'lev'));
      var b = lev.appendChild(btn('lb dz', 'Call off'));
      b.setAttribute('data-calloff', lr.planet);
      b.setAttribute('aria-label', 'Call off raid ' + lr.planet + (lr.lead ? ', frees ' + nameOf(lr.lead) : ''));
      if (Tk() && Tk().hold) Tk().hold(b, function () { callOff({ fleet: lr.fleet, planet: lr.planet }); });
      var s2 = lev.appendChild(el('span', 's2'));
      if (sim && num(sim.net_alpha) != null) s2.appendChild(nw(['Net ', val([approx(num(sim.net_alpha)) + ARROW + '0 ', cur('α')])]));
      var hulls = ((snap && snap.structs) || []).filter(function (s) { return s.side === 'attacker' && !s.destroyed && !s.is_command; });
      if (hulls.length) {
        if (s2.childNodes.length) s2.appendChild(doc.createTextNode(SEP));
        var byT = {};
        hulls.forEach(function (s) { var w = window.StructsRef && window.StructsRef.word ? window.StructsRef.word(s) : 'hull'; byT[w] = (byT[w] || 0) + 1; });
        s2.appendChild(doc.createTextNode('keeps ' + Object.keys(byT).map(function (k) { return byT[k] + ' ' + k + (byT[k] === 1 ? '' : 's'); }).join(', ')));
      }
    }
    return box;
  }
  function compact(lr, snap, sim) {
    var g = gateOf(snap);
    var bits = [g.short];
    if (sim && sim.lands_first != null && g.open) bits.push('lands first ' + oddsWords(sim));
    var dn = doneWords(sim);
    if (dn && g.open) bits.push('done ' + dn.short);
    var out = [bits.join(SEP)];
    if (sim && num(sim.net_alpha) != null) { out.push(SEP); out.push(nw(['Net ', alphaVal(num(sim.net_alpha))])); }
    return out;
  }
  function drawRaids(body) {
    var live = liveRaids();
    // Open gates first (2b′ note 2).
    var pnl = body.appendChild(el('div', 'pnl'));
    var h = pnl.appendChild(el('div', 'pnl-h'));
    h.appendChild(el('h2', 't', 'Live' + SEP + live.length));
    h.appendChild(el('span', 'xs hint', age(W.readAt)));
    var list = pnl.appendChild(el('div', 'war-live'));
    list.setAttribute('role', 'list');
    list.setAttribute('aria-label', 'Live raids');
    if (!live.length) list.appendChild(el('p', 'hint p8', 'No raid of ours under way'));
    var feedP = null;
    Promise.all(live.map(function (lr) { return snapOf(lr.planet, true).then(function (s) { lr.snap = s; lr.sim = raidSim(lr, s); return lr; }); })).then(function () {
      if (!list.isConnected && list.parentNode == null) return;
      live.sort(function (a, b) { return (gateOf(b.snap).open ? 1 : 0) - (gateOf(a.snap).open ? 1 : 0); });
      if (!W.raidSel || !live.some(function (x) { return x.planet === W.raidSel; })) W.raidSel = live[0] ? live[0].planet : null;
      list.textContent = '';
      if (!live.length) list.appendChild(el('p', 'hint p8', 'No raid of ours under way'));
      live.forEach(function (lr) {
        var sel = lr.planet === W.raidSel;
        var row = list.appendChild(el('div', 'row mine' + (sel ? ' sel' : '')));
        row.setAttribute('role', 'listitem');
        row.setAttribute('data-raid', lr.planet);
        row.tabIndex = sel ? 0 : -1;
        var lead = row.appendChild(el('span', 'lead'));
        var im = lead.appendChild(el('img', 'cv'));
        im.src = 'img/sector-blitz/sector-map.png';
        im.alt = '';
        var who = row.appendChild(el('span', 'who'));
        who.appendChild(ref(['Raid' + SEP, idSpan(lr.planet), lr.lead ? SEP + nameOf(lr.lead) : ''], 'raid', lr.planet, 't'));
        put(who.appendChild(el('span', 's2')), compact(lr, lr.snap, lr.sim));
        var chips = row.appendChild(el('span', 'chips'));
        chips.appendChild(door('Map', function () { invoke('mcp_raid_view_open', { planetId: lr.planet }).catch(function () { return null; }); }, 'Map, Planet ' + lr.planet));
        var more = chips.appendChild(btn('door more', '⋯'));
        more.setAttribute('aria-label', 'Raid ' + lr.planet + ', more');
        rowMore(more, lr);
        row.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('a, button')) return; W.raidSel = lr.planet; draw(); });
        row.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') { e.preventDefault(); nav('raid', lr.planet); }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            var rs = Array.prototype.slice.call(list.querySelectorAll('[data-raid]'));
            var i = rs.indexOf(row), j = Math.max(0, Math.min(rs.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)));
            W.raidSel = rs[j].getAttribute('data-raid');
            draw();
            var f = W.body && W.body.querySelector('[data-raid="' + W.raidSel + '"]');
            if (f) try { f.focus(); } catch (x) { /* jsdom */ }
          }
        });
        if (sel) {
          var rb = list.appendChild(el('div', 'pnl-b'));
          rb.appendChild(readout(lr, lr.snap, lr.sim));
        }
      });
      if (feedP) feedLines(feedP, W.raidSel);
    });
    feedP = body.appendChild(el('div', 'pnl war-feed'));
    var last = (((W.raids && W.raids.raids) || []).filter(function (x) { return x && !x.live && x.our_side === 'defender'; })
      .sort(function (a, b) { return (b.updated_ms || 0) - (a.updated_ms || 0); }))[0];
    if (last) {
      var lp = body.appendChild(el('div', 'pnl'));
      var lh = lp.appendChild(el('div', 'pnl-h'));
      lh.appendChild(el('h2', 't', 'Last raid on us'));
      lh.appendChild(el('span', 'grow'));
      lh.appendChild(door('Incidents', function () { if (!go('incidents')) return; }));
      var FL = window.FeedLine;
      var line = { id: 'war-last-' + last.planet_id, t_ms: last.updated_ms, actor: 'THEM', subject: { kind: 'planet', id: str(last.planet_id) },
        words: (last.attacker ? nameOf(last.attacker) + ' raided ' : 'raided ') + str(last.planet_id) + SEP + rawStatus(last.status) + (num(last.seized_ore) != null ? SEP + commas(last.seized_ore) + ' ore taken' : '') };
      var lb = lp.appendChild(el('div', 'pnl-b'));
      if (FL && FL.list) lb.appendChild(FL.list([line], { nav: nav }));
      else lb.appendChild(el('p', null, line.words));
    }
  }
  function rawStatus(s) {
    var m = { attackerDefeated: 'attacker defeated', attackerRetreated: 'attacker left', raidSuccessful: 'landed', demilitarized: 'voided' };
    return m[s] || str(s).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  }
  function feedLines(host, planet) {
    host.textContent = '';
    if (!planet) { host.classList.add('hidden'); return; }
    host.classList.remove('hidden');
    var h = host.appendChild(el('div', 'pnl-h'));
    put(h.appendChild(el('h2', 't')), ['Feed' + SEP + 'raid on ', idSpan(planet)]);
    var b = host.appendChild(el('div', 'pnl-b'));
    read0('mcp_feed_lines', { subject: { kind: 'planet', id: planet } }).then(function (v) {
      var lines = Array.isArray(v) ? v : ((v && v.lines) || []);
      var FL = window.FeedLine;
      if (!lines.length) { b.appendChild(el('p', 'hint', 'No lines yet')); return; }
      if (FL && FL.list) { var lst = FL.list(FL.arrange ? FL.arrange(lines).slice(0, 8) : lines.slice(0, 8), { nav: nav }); lst.setAttribute('role', 'log'); lst.setAttribute('aria-label', 'Feed, raid on ' + planet); b.appendChild(lst); }
    });
  }
  function rowMore(more, lr) {
    more.setAttribute('aria-haspopup', 'menu');
    more.setAttribute('aria-expanded', 'false');
    more.addEventListener('click', function () {
      var row = more.closest('.row');
      var openM = row.querySelector('.menu');
      if (openM) { openM.parentNode.removeChild(openM); more.setAttribute('aria-expanded', 'false'); return; }
      var m = el('div', 'menu');
      m.setAttribute('role', 'menu');
      m.setAttribute('aria-label', 'Raid ' + lr.planet);
      if (window.Orders && window.Orders.live && window.Orders.live() && window.Orders.find && window.Orders.find('raid')) {
        var hb = m.appendChild(btn(null, 'Hold Raid'));
        hb.setAttribute('role', 'menuitem');
        hb.addEventListener('click', function () { m.parentNode.removeChild(m); window.Orders.hold({ ids: ['raid'] }); });
        m.appendChild(el('span', 'sep')).setAttribute('role', 'separator');
      }
      var c = m.appendChild(btn('dz', 'Call off' + (lr.lead ? SEP + 'frees ' + nameOf(lr.lead) : '')));
      c.setAttribute('role', 'menuitem');
      c.setAttribute('data-calloff', lr.planet);
      if (Tk() && Tk().hold) Tk().hold(c, function () { if (m.parentNode) m.parentNode.removeChild(m); callOff({ fleet: lr.fleet, planet: lr.planet }); });
      m.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); m.parentNode.removeChild(m); more.setAttribute('aria-expanded', 'false'); more.focus(); } });
      row.appendChild(m);
      more.setAttribute('aria-expanded', 'true');
      var f = m.querySelector('[role="menuitem"]');
      if (f) f.focus();
    });
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Posture (B6:4, 4r)
  // ══════════════════════════════════════════════════════════════════════════
  function postureName(p) { var x = POSTURES.filter(function (q) { return q[0] === str(p).toLowerCase(); })[0]; return x ? x[1] : str(p); }
  function drawPosture(body) {
    var live = liveRaids();
    if (live.length) {
      var lr = live.filter(function (x) { return x.planet === W.raidSel; })[0] || live[0];
      var lp = body.appendChild(el('div', 'pnl'));
      var lh = lp.appendChild(el('div', 'pnl-h'));
      put(lh.appendChild(el('h2', 't')), ['Live raid' + SEP, idSpan(lr.planet)]);
      lh.appendChild(el('span', 'grow'));
      lh.appendChild(door('Map', function () { invoke('mcp_raid_view_open', { planetId: lr.planet }).catch(function () { return null; }); }, 'Map, Planet ' + lr.planet));
      var lb = lp.appendChild(el('div', 'pnl-b'));
      snapOf(lr.planet, true).then(function (s) { lb.appendChild(readout(lr, s, raidSim(lr, s))); });
    }
    var op = body.appendChild(el('div', 'pnl'));
    var oh = op.appendChild(el('div', 'pnl-h'));
    oh.appendChild(el('h2', 't', 'War orders'));
    oh.appendChild(el('span', 'grow'));
    oh.appendChild(door('All orders', function () { var C = Cmd(); if (C && C.go) C.go('orders'); }));
    var ob = op.appendChild(el('div', 'war-orders'));
    var O = window.Orders;
    var orows = O && O.live && O.live() && O.rows ? Promise.resolve(O.rows()) : read0('mcp_orders_status').then(function (v) { return (v && v.orders) || []; });
    orows.then(function (rows) {
      var want = { raid: 1, response: 1, patrol: 1, defend: 1 };
      (rows || []).filter(function (r) { return r && want[str(r.id)]; }).forEach(function (r) {
        var row = ob.appendChild(el('div', 'row' + (r.id === 'raid' ? ' mine' : '')));
        row.setAttribute('data-order', str(r.id));
        var who = row.appendChild(el('span', 'who'));
        who.appendChild(ref([str(r.name || r.id) + (r.id === 'raid' && raidCfg().posture ? SEP + postureName(raidCfg().posture) : '')], 'order', str(r.id), 't'));
        var s2 = [str(r.scope || '')];
        if (r.set_by && r.set_by.actor) s2.push('set by ' + str(r.set_by.actor));
        if (r.spends_charge) s2.push('spends charge');
        who.appendChild(el('span', 's2', s2.filter(Boolean).join(SEP)));
        var chips = row.appendChild(el('span', 'chips'));
        if (r.budget && r.budget.limit != null) put(chips.appendChild(el('span', 'chip')), [(num(r.budget.used) || 0) + '/' + r.budget.limit, el('span', 'u', str(r.budget.unit || ''))]);
        var st = str(r.state || 'running');
        chips.appendChild(pill('st' + (st === 'blocked' ? ' warn' : ''), st === 'blocked' ? 'blocked by ' + str(r.blocked_by || '') : st));
      });
      if (!ob.children.length) ob.appendChild(el('p', 'hint p8', 'No War orders read'));
    });
    // Raid's posture, then its Ticket (`Posture ▸`)
    var cfg = raidCfg();
    var pp = body.appendChild(el('div', 'pnl war-posture'));
    var ph = pp.appendChild(el('div', 'pnl-h'));
    ph.appendChild(el('h2', 't', 'Raid'));
    ph.appendChild(el('span', 'xs hint', 'Order' + (cfg.enabled === false ? SEP + 'off' : '')));
    var pb = pp.appendChild(el('div', 'pnl-b'));
    var kv = pb.appendChild(el('dl', 'kv'));
    var kvRow = function (k, v) { if (v == null || v === '') return; kv.appendChild(el('dt', null, k)); put(kv.appendChild(el('dd')), v); };
    kvRow('Posture', cfg.posture ? postureName(cfg.posture) : null);
    kvRow('Min score', num(cfg.min_score) != null ? String(cfg.min_score) : null);
    kvRow('Give up after', num(cfg.give_up_after_mins) != null ? cfg.give_up_after_mins + ' min' : null);
    kvRow('Concurrent raids', num(cfg.max_concurrent_raids) != null ? String(cfg.max_concurrent_raids) : null);
    kvRow('Cooldown', num(cfg.target_cooldown_mins) != null ? cfg.target_cooldown_mins + ' min' : null);
    kvRow('Rivals first', cfg.rivals_first != null ? (cfg.rivals_first ? 'on' : 'off') : null);
    W.gatesEl = body.appendChild(el('div', 'pnl war-gates hidden'));
    var bs = pb.appendChild(el('div', 'btns'));
    var open = bs.appendChild(btn('btn'));
    put(open, ['Posture ', el('span', 'opn', '▸')]);
    open.setAttribute('data-posture', '');
    open.addEventListener('click', function () { War.posture(); });
  }
  /* Gates (B6:4): the targets the new posture picks or drops, from its Effect. */
  function paintGates(pv) {
    var g = W.gatesEl;
    if (!g) return;
    g.textContent = '';
    var rows = ((pv && pv.effect) || []).filter(function (e) { return e && (e.label === 'Newly picked' || e.label === 'No longer picked'); });
    g.classList.toggle('hidden', !rows.length);
    if (!rows.length) return;
    g.appendChild(el('div', 'pnl-h')).appendChild(el('h2', 't', 'Gates'));
    var dl = g.appendChild(el('dl', 'eff'));
    rows.forEach(function (e) { var d = dl.appendChild(el('div')); d.appendChild(el('dt', null, str(e.label))); d.appendChild(el('dd', null, str(e.value))); });
  }
  function posture(opts) {
    opts = opts || {};
    var T = Tk();
    if (!T || !T.local) return Promise.resolve(null);
    var cfg = raidCfg();
    var cur = { posture: str(cfg.posture || 'opportunist').toLowerCase(), min_score: num(cfg.min_score), give_up_after_mins: num(cfg.give_up_after_mins), rivals_first: !!cfg.rivals_first };
    var was = Object.assign({}, cur);
    var touched = {};
    var place = paneFor(opts);
    return place.then(function (pl) {
      var postMenu = null;
      var spec = {
        act: 'posture',
        title: 'Raid' + SEP + 'posture',
        fields: function (box, t) {
          var top = box.appendChild(el('div', 'rowx'));
          var pb = top.appendChild(btn('pick'));
          pb.setAttribute('data-posture-pick', '');
          var paintP = function () { pb.textContent = 'Posture' + SEP + postureName(cur.posture) + ' ▾'; pb.setAttribute('aria-label', 'Posture, ' + postureName(cur.posture)); };
          paintP();
          postMenu = menu(pb, function () { return POSTURES.map(function (p) { return { key: p[0], label: p[1], checked: cur.posture === p[0] }; }); }, function (k) {
            cur.posture = k;
            // The preset rewrites Min score and Give up after (auto_raid apply_posture);
            // the app's preview says to what, and a stepper the player moves wins.
            touched = {};
            paintP();
            t.update().then(function () { var c = t.plan && t.plan.config; if (c) { cur.min_score = num(c.min_score); cur.give_up_after_mins = num(c.give_up_after_mins); paintSteps(); } });
          }, 'Posture');
          t.menuOpen = function () { return postMenu && postMenu.isOpen(); };
          t.closeMenu = function () { if (postMenu) postMenu.close(true); };
          var grid = box.appendChild(el('div', 'grid2'));
          var steps = {};
          function stepper(key, label, unit, step, lo, hi) {
            var f = grid.appendChild(el('div', 'fld'));
            var lab = f.appendChild(el('label', null, label));
            lab.id = 'war-p-' + key + '-' + (++seq);
            var inp = f.appendChild(el('span', 'inp stp'));
            var v = inp.appendChild(el('span', 'val'));
            v.setAttribute('role', 'spinbutton');
            v.tabIndex = 0;
            v.setAttribute('aria-labelledby', lab.id);
            v.setAttribute('data-step', key);
            var dn = inp.appendChild(btn('lb', '−')); dn.setAttribute('aria-label', label + ' down');
            var up = inp.appendChild(btn('lb', '+')); up.setAttribute('aria-label', label + ' up');
            var wasEl = f.appendChild(el('span', 's2 xs hint'));
            wasEl.id = lab.id + '-w';
            v.setAttribute('aria-describedby', wasEl.id);
            var move = function (d) {
              var x = Math.max(lo, Math.min(hi, (num(cur[key]) || 0) + d));
              if (x === cur[key]) return;
              cur[key] = x; touched[key] = true;
              paintSteps();
              t.update();
            };
            dn.addEventListener('click', function () { move(-step); });
            up.addEventListener('click', function () { move(step); });
            v.addEventListener('keydown', function (e) {
              if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); move(step); }
              if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); move(-step); }
            });
            steps[key] = { v: v, was: wasEl, unit: unit };
          }
          function paintSteps() {
            Object.keys(steps).forEach(function (k) {
              var s = steps[k];
              s.v.textContent = cur[k] == null ? '—' : cur[k] + (s.unit ? ' ' + s.unit : '');
              s.v.setAttribute('aria-valuenow', String(cur[k] == null ? '' : cur[k]));
              s.was.textContent = cur[k] !== was[k] && was[k] != null ? 'was ' + was[k] : '';
            });
          }
          stepper('min_score', 'Min score', '', 5, 0, 100);
          stepper('give_up_after_mins', 'Give up after', 'min', 15, 15, 600);
          paintSteps();
          var reads = [];
          if (num(cfg.max_concurrent_raids) != null) reads.push(['Concurrent raids ', val(String(cfg.max_concurrent_raids))]);
          if (num(cfg.target_cooldown_mins) != null) reads.push(['Cooldown ', val(cfg.target_cooldown_mins + ' min')]);
          if (reads.length) { var p = box.appendChild(el('p', 'xs')); reads.forEach(function (r, i) { if (i) p.appendChild(doc.createTextNode(SEP)); put(p, r); }); }
          var fr = box.appendChild(el('div', 'fld'));
          var ckl = fr.appendChild(el('label', 'ckl'));
          var ck = ckl.appendChild(btn('ck'));
          ck.setAttribute('role', 'checkbox');
          ck.setAttribute('data-rivals-first', '');
          ck.setAttribute('aria-checked', cur.rivals_first ? 'true' : 'false');
          ckl.appendChild(el('span', null, 'Rivals first'));
          ck.addEventListener('click', function () { cur.rivals_first = !cur.rivals_first; ck.setAttribute('aria-checked', cur.rivals_first ? 'true' : 'false'); t.update(); });
        },
        preview: function () {
          var args = postureArgs();
          return invoke('mcp_ticket_preview', { act: 'posture', args: args }).then(function (pv) {
            pv = pv || {};
            if (pv.built_at_block && Tk() && Tk().clock) Tk().clock.set(pv.built_at_block);
            paintGates(pv);
            var label = pv.plan && pv.plan.label ? str(pv.plan.label) : 'Save ' + postureName(cur.posture);
            var same = label === 'No change';
            var net = (pv.effect || []).filter(function (e) { return e && e.label === 'Net'; })[0];
            // §5c: a plan names its Net and fills only when Net holds or rises;
            // without a Net (the app names the gap) it stays plain, as Set behaviour does.
            var plain = same || !net || /falls|→\s*[−-]/.test(str(net.value));
            return { effect: (pv.effect || []).map(function (e) { return { label: e.label, value: str(e.value), warn: !!e.warn }; }),
              plan: label.split(/\s+·\s+/).join(SEP), tail: net ? ['Net ' + str(net.value)] : null, plain: plain, na: same, signs: 'none', config: pv.config };
          }, function () {
            return { effect: [], plan: 'Save ' + postureName(cur.posture), plain: true, signs: 'none' };
          });
        },
        apply: function () {
          return Tk().signAct('posture', postureArgs()).then(function (res) {
            W.readAt = 0;
            var revs = (res && res.revisions) || [];
            var rev = revs.length ? revs[revs.length - 1] : null;
            var undo = rev && rev.undo ? function () {
              return invoke('mcp_orders_revert', { rev: rev.undo.rev }).then(function (r2) {
                W.readAt = 0;
                if (W.host) redraw(true);
                var redoRev = r2 && (r2.redo ? r2.redo.rev : r2.rev);
                return { words: [str((r2 && r2.words) || 'Raid posture back')], redo: redoRev != null ? function () {
                  return invoke('mcp_orders_redo', { rev: redoRev }).then(function (r3) { if (W.host) redraw(true); return { words: [str((r3 && r3.words) || res.words || 'Raid posture saved')] }; });
                } : null };
              });
            } : null;
            if (W.host) redraw(true);
            return { words: [str(res.words || 'Saved ' + postureName(cur.posture))], undo: undo };
          }, function (err) { throw (err && err.refusal) ? str(err.refusal.words) : err; });
        },
        slot: pl.slot,
        onOpen: pl.onOpen,
        onClose: function (why) { paintGates(null); pl.onClose(why); },
        onResult: pl.onResult,
        focus: '[data-step="min_score"]',
      };
      return T.local(pl.host, spec);
    });
    function postureArgs() {
      // A posture is sent only when it changes: the app re-applies its preset (min ore,
      // min score, give up after), which would undo the operator's own gates.
      var a = { rivals_first: !!cur.rivals_first };
      if (cur.posture !== was.posture) a.posture = cur.posture;
      if (touched.min_score && cur.min_score != null) a.min_score = cur.min_score;
      if (touched.give_up_after_mins && cur.give_up_after_mins != null) a.give_up_after_mins = cur.give_up_after_mins;
      return a;
    }
  }
  /* The Posture Ticket opens in the Dossier pane beside War (B6:4: the Raid
   * Order's Dossier), covering its vitals, tabs and bar until it closes. */
  function paneFor(opts) {
    var C = Cmd();
    var pane = doc.getElementById('dossier-pane');
    if (opts && opts.host) return Promise.resolve({ host: opts.host, slot: opts.slot, onOpen: function () {}, onClose: opts.onClose || function () {}, onResult: opts.onResult || function () {} });
    if (!C || !pane || !C.openDossier) {
      var h = W.tkHost || (Tk() && Tk().float());
      return Promise.resolve({ host: h, slot: function () { return W.resSlot || h; }, onOpen: function () {}, onClose: function () {}, onResult: function () {} });
    }
    C.openDossier('order', 'raid');
    return waitFor(function () { return pane.getAttribute('data-dossier') === 'ready' || (!window.Dossier && pane.querySelector('.dos-h')); }, 3000).then(function () {
      var covered = Array.prototype.slice.call(pane.children).filter(function (c) { return !c.classList.contains('dos-h') && !c.classList.contains('pnl-h'); });
      var box = pane.appendChild(el('div', 'pnl-b tk-host'));
      var restore = function () { covered.forEach(function (c) { c.classList.remove('hidden'); }); };
      return {
        host: box,
        slot: function () { restore(); var s = pane.querySelector('.war-pres') || el('div', 'tk-res war-pres'); var v = pane.querySelector('.dos-v'); if (v && v.parentNode) v.parentNode.insertBefore(s, v.nextSibling); else pane.appendChild(s); return s; },
        onOpen: function () { covered.forEach(function (c) { c.classList.add('hidden'); }); },
        onClose: function (why) { if (box.parentNode) box.parentNode.removeChild(box); if (why !== 'result') restore(); },
        onResult: function (lineEl) { if (lineEl && lineEl.focus) try { lineEl.focus(); } catch (e) { /* fine */ } },
      };
    });
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Lists (§2 Standings: Rival · Priority · Protected · Decoy · Patrol)
  // ══════════════════════════════════════════════════════════════════════════
  function listSet(payload) { return invoke('mcp_config_set', { domain: 'combat_lists', payload: payload }); }
  function patrolSet(guilds) {
    var cfg = Object.assign({}, raidCfg(), { hunt_guilds: guilds });
    return invoke('mcp_config_set', { domain: 'loop', payload: { loop: 'raid', config: cfg } });
  }
  function localResult(slot, words, undoFn) {
    var T = Tk();
    if (!T || !T.localLine) return;
    var line = T.localLine(slot, { act: 'standing', words: words, undo: undoFn });
    try { line.focus(); } catch (e) { /* fine */ }
  }
  function drawLists(body) {
    var l = (W.bundle && W.bundle.lists) || {};
    var grid = body.appendChild(el('div', 'grid3 war-lists'));
    var slot = W.resSlot;
    function card(key, title, items, o) {
      var p = grid.appendChild(el('div', 'pnl'));
      p.setAttribute('data-list', key);
      var h = p.appendChild(el('div', 'pnl-h'));
      h.appendChild(el('h2', 't', title + SEP + items.length));
      if (o.door) { h.appendChild(el('span', 'grow')); h.appendChild(o.door); }
      var b = p.appendChild(el('div', 'pnl-b'));
      if (!items.length) b.appendChild(el('p', 'hint', 'None'));
      items.forEach(function (it) {
        var row = b.appendChild(el('div', 'row'));
        row.setAttribute('data-id', str(it.id));
        var who = row.appendChild(el('span', 'who'));
        who.appendChild(ref([str(it.name || it.id) + (it.name ? SEP : ''), it.name ? idSpan(it.id) : ''], it.kind, str(it.id), 't'));
        if (it.s2) who.appendChild(el('span', 's2', it.s2));
        var chips = row.appendChild(el('span', 'chips'));
        if (it.pill) chips.appendChild(it.pill);
        if (o.remove) {
          var rm = chips.appendChild(btn('lb', 'Remove'));
          rm.setAttribute('aria-label', 'Remove ' + str(it.name || it.id) + ' from ' + title);
          rm.addEventListener('click', function () {
            o.remove(it).then(function (undo) {
              W.readAt = 0;
              redraw(true).then(function () { localResult(slot, ['Removed ' + str(it.name || it.id) + ' from ' + title], undo); });
            }, function () { return null; });
          });
        }
      });
      if (o.add) {
        var f = b.appendChild(el('div', 'rowx'));
        var inp = f.appendChild(el('input', 'inp'));
        inp.type = 'text';
        inp.setAttribute('aria-label', 'Add to ' + title + ', ' + o.placeholder);
        inp.placeholder = o.placeholder;
        var add = f.appendChild(btn('lb', 'Add'));
        add.setAttribute('data-add', key);
        var go2 = function () {
          var id = str(inp.value).trim();
          if (!/^\d+-\d+$/.test(id)) { inp.focus(); return; }
          o.add(id).then(function (undo) {
            W.readAt = 0;
            redraw(true).then(function () { localResult(slot, ['Added ' + id + ' to ' + title], undo); });
          }, function () { return null; });
        };
        add.addEventListener('click', go2);
        inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); go2(); } });
      }
    }
    var rivals = (l.grudges || []).map(function (g) {
      return { id: g.player_id, name: g.label, kind: 'player', s2: [g.guild_id ? 'guild ' + g.guild_id : null, num(g.attacks) != null ? g.attacks + ' attacks on us' : null].filter(Boolean).join(SEP),
        pill: g.muted ? pill(null, 'muted') : (g.expired ? pill(null, 'lapsed') : pill('them std', 'Rival')), raw: g };
    });
    card('rivals', 'Rivals', rivals, {
      remove: function (it) { var g = it.raw; return listSet({ action: 'remove', kind: 'grudge', id: it.id }).then(function () { return function () { return listSet({ action: 'add', kind: 'grudge', id: it.id, label: g.label, guild_id: g.guild_id, weight: g.weight }).then(function () { W.readAt = 0; redraw(true); return { words: ['Rival ' + str(g.label || it.id) + ' back'] }; }); }; }); },
      add: function (id) { return listSet({ action: 'add', kind: 'grudge', id: id }).then(function () { return function () { return listSet({ action: 'remove', kind: 'grudge', id: id }).then(function () { W.readAt = 0; redraw(true); return { words: ['Removed ' + id + ' from Rivals'] }; }); }; }); },
      placeholder: 'player id',
    });
    var prio = (l.priority_guilds || []).map(function (g) { return { id: g.guild_id, kind: 'guild', s2: g.weight != null ? '×' + g.weight : null, raw: g }; });
    card('priority', 'Priority', prio, {
      remove: function (it) { return listSet({ action: 'remove', kind: 'priority_guild', id: it.id }).then(function () { return function () { return listSet({ action: 'add', kind: 'priority_guild', id: it.id, weight: it.raw.weight }).then(function () { W.readAt = 0; redraw(true); return { words: ['Priority ' + it.id + ' back'] }; }); }; }); },
      add: function (id) { return listSet({ action: 'add', kind: 'priority_guild', id: id }).then(function () { return function () { return listSet({ action: 'remove', kind: 'priority_guild', id: id }).then(function () { W.readAt = 0; redraw(true); return { words: ['Removed ' + id + ' from Priority'] }; }); }; }); },
      placeholder: 'guild id',
    });
    var prot = (l.protected_players || []).map(function (id) { return { id: id, name: nameOf(id) !== str(id) ? nameOf(id) : null, kind: 'player', pill: pill(null, 'Protected') }; });
    card('protected', 'Protected', prot, {
      remove: function (it) { return listSet({ action: 'remove', kind: 'protected', id: it.id }).then(function () { return function () { return listSet({ action: 'add', kind: 'protected', id: it.id }).then(function () { W.readAt = 0; redraw(true); return { words: ['Protected ' + it.id + ' back'] }; }); }; }); },
      add: function (id) { return listSet({ action: 'add', kind: 'protected', id: id }).then(function () { return function () { return listSet({ action: 'remove', kind: 'protected', id: id }).then(function () { W.readAt = 0; redraw(true); return { words: ['Removed ' + id + ' from Protected'] }; }); }; }); },
      placeholder: 'player id',
    });
    var decoys = ((W.roster && W.roster.rows) || []).filter(function (r) { return r && (r.role === 'bait' || /bait|decoy/i.test(str(r.profile))); })
      .map(function (r) { return { id: r.player_id, name: str(r.name || r.player_id), kind: 'replicant', s2: r.planet_id ? 'planet ' + r.planet_id : null }; });
    card('decoys', 'Decoys', decoys.slice(0, 12), { door: door('Armada', function () { var C = Cmd(); if (C && C.go) C.go('armada'); }) });
    var hunt = (raidCfg().hunt_guilds || []).map(function (g) { return { id: g, kind: 'guild' }; });
    card('patrol', 'Patrol', hunt, {
      remove: function (it) { var before = (raidCfg().hunt_guilds || []).slice(); return patrolSet(before.filter(function (g) { return g !== it.id; })).then(function () { return function () { return patrolSet(before).then(function () { W.readAt = 0; redraw(true); return { words: ['Patrol ' + it.id + ' back'] }; }); }; }); },
      add: function (id) { var before = (raidCfg().hunt_guilds || []).slice(); return patrolSet(before.concat([id])).then(function () { return function () { return patrolSet(before).then(function () { W.readAt = 0; redraw(true); return { words: ['Removed ' + id + ' from Patrol'] }; }); }; }); },
      placeholder: 'guild id',
    });
  }

  // ══════════════════════════════════════════════════════════════════════════
  // Public, openers, registration
  // ══════════════════════════════════════════════════════════════════════════
  var War = window.War = {
    TABS: TABS,
    read: function () { return readAll(true); },
    render: render,
    unmount: unmount,
    tabs: tabs,
    raid: raid,
    raidBulk: raidBulk,
    callOff: callOff,
    simulate: simulate,
    posture: posture,
    readout: readout,
    gateOf: gateOf,
    nums: { signed: signed, approx: approx, loss: loss },   // the Net / Loss words (tests read them)
    state: W,
    _reset: function () { W.sims = {}; W.snaps = {}; W.fleetSnaps = {}; W.readAt = 0; W.checked = {}; W.page = 0; W.show = 'all'; W.reach = undefined; },
  };

  /* Ticket openers: a Dossier bar, a Needs-you row, ⌘K and a feed line's ⋯ all
   * reach the same Ticket (§5c: one Ticket per verb, identical wherever it opens). */
  function subjectPlanet(plan) {
    var a = (plan && plan.args) || {}, s = (plan && plan.subject) || {};
    if (a.planet || a.planet_id) return { planet: str(a.planet || a.planet_id) };
    if (s.kind === 'planet' || s.kind === 'raid') return { planet: str(s.id) };
    if (s.kind === 'player') return { player: str(s.id) };
    if (s.where) return { planet: str(s.where) };
    return {};
  }
  function registerOpeners() {
    var T = Tk();
    if (!T || !T.openers) return false;
    T.openers.raid = function (plan, how, opts) {
      var a = (plan && plan.args) || {};
      if (Array.isArray(a.planets) && a.planets.length > 1) return raidBulk(a.planets, opts);
      var o = subjectPlanet(plan);
      if (a.raider) o.raider = str(a.raider);
      return raid(o, opts);
    };
    T.openers.raid_bulk = function (plan, how, opts) { return raidBulk(((plan && plan.args) || {}).planets || [], opts); };
    T.openers.call_off = T.openers.raid_call_off = function (plan, how, opts) {
      var a = (plan && plan.args) || {}, s = (plan && plan.subject) || {};
      var at = { fleet: a.fleet || a.fleet_id || null, planet: a.planet || a.planet_id || (s.kind === 'raid' || s.kind === 'planet' ? s.id : null) };
      return callOff(at, opts);
    };
    T.openers.posture = function (plan, how, opts) { return posture(opts && opts.host ? opts : {}); };
    return true;
  }
  if (!registerOpeners()) {
    // ticket.js may load after this file (board.html): register once it exists.
    var tries = 0;
    (function again() { if (registerOpeners() || ++tries > 40) return; setTimeout(again, 50); })();
  }
  /* `Use this lineup ›` in the Simulator window hands Lead back to the Raid Ticket. */
  window.addEventListener('storage', function (e) {
    if (!e || e.key !== 'structs.sim.raid.use' || !e.newValue || !Cmd() || !doc.getElementById('cmd-main')) return;
    var o = null;
    try { o = JSON.parse(e.newValue); } catch (x) { o = null; }
    if (o && o.planet) raid({ planet: str(o.planet), raider: o.raider ? str(o.raider) : null });
  });
  (window.CommandNative = window.CommandNative || {}).war = {
    ready: ready,
    tabs: tabs,
    owns: function (tab) { return !!OWN[tab]; },
    render: render,
    unmount: unmount,
  };
})();
