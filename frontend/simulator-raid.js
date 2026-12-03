// The Simulator's raid mode (DESIGN §8c Simulator, §2 "Simulate ‹subject› ›"; board
// B6:2a; K0 part 20; P5-W). A Raid Ticket's `Simulate 2-8812 ›` opens the Simulator
// window on that raid: the planet as it stands, our lead on its
// four bands (no next ▾: the app keeps no follow-up raider), Wait ▾, `Simulate 20 runs`, the summary, the previous lineup's summary
// (with `too close to call` when the two overlap) and the Runs table. Nothing here
// signs; `Use this lineup ›` hands Lead and Wait back to the Raid Ticket.
//
// Every number is SimRaid's (simraid.js), called the way War and the Map call it
// (window.WarSim in war.js): the raid's own seed — the hand-off's (the Targets row's
// `sim_seed`), else `‹planet›@‹block_start_raid›` — 5.9 s a block, the board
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
  function sref(s) {
    var R = window.StructsRef;
    var sp = el('span', 'sref');
    sp.title = str(s && s.id);
    sp.textContent = R && R.word ? R.word(s) : 'Struct';
    return sp;
  }
  function wordOf(s) { var R = window.StructsRef; return R && R.word ? R.word(s) : 'Struct'; }
  function rosterRow(id) { return ((V.roster && V.roster.rows) || []).filter(function (r) { return str(r.player_id) === str(id); })[0] || null; }
  function raiders() {
    return ((V.roster && V.roster.rows) || []).filter(function (r) { return r && r.role !== 'primary' && (/raid/i.test(str(r.role)) || /raid/i.test(str(r.profile))); });
  }
  function dark(r) { var c = num(r && r.capacity), l = num(r && r.load); return c != null && l != null && l > c; }
  function chargeOf(r) { return level(r && r.charge); }

  /* A SimDeck menu under its button: menuitemradio rows, ↑↓, Esc back. */
  function pick(anchor, label, items, choose) {
    var wrap = anchor.appendChild(el('span', 'd-menu-anchor'));
    var b = wrap.appendChild(btn('d-tool'));
    put(b, label);
    b.setAttribute('aria-haspopup', 'menu');
    b.setAttribute('aria-expanded', 'false');
    var m = null;
    function close(focus) { if (m && m.parentNode) m.parentNode.removeChild(m); m = null; b.setAttribute('aria-expanded', 'false'); if (focus) b.focus(); }
    b.addEventListener('click', function () {
      if (m) { close(true); return; }
      m = wrap.appendChild(el('div', 'd-menu is-pop sim-raid-menu'));
      m.setAttribute('role', 'menu');
      m.setAttribute('aria-label', words(b));
      items().forEach(function (it) {
        var x = m.appendChild(btn('d-menu-item'));
        x.setAttribute('role', 'menuitemradio');
        x.setAttribute('aria-checked', it.checked ? 'true' : 'false');
        x.setAttribute('data-key', str(it.key));
        put(x, it.label);
        if (it.desc) { x.appendChild(el('span', 'd-hint', SEP + it.desc)); }
        if (it.na) { x.disabled = true; x.setAttribute('aria-disabled', 'true'); }
        else x.addEventListener('click', function () { close(true); choose(it.key); });
      });
      m.addEventListener('keydown', function (e) {
        var list = Array.prototype.slice.call(m.querySelectorAll('[role="menuitemradio"]:not([disabled])'));
        var i = list.indexOf(doc.activeElement);
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); var j = (i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length; if (list[j]) list[j].focus(); }
      });
      b.setAttribute('aria-expanded', 'true');
      var f = m.querySelector('[aria-checked="true"]:not([disabled])') || m.querySelector('[role="menuitemradio"]:not([disabled])');
      if (f) f.focus();
    });
    return b;
  }
  function words(n) { return n ? n.textContent.replace(/[\s ]+/g, ' ').trim() : ''; }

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

  // ── Drawing ──────────────────────────────────────────────────────────────
  function shell() {
    var body = doc.getElementById('menu-page-screen-body') || doc.body;
    ['setup-screen', 'debrief-screen', 'sim-go'].forEach(function (id) { var x = doc.getElementById(id); if (x) x.classList.add('hidden'); });
    var steps = doc.getElementById('sim-steps');
    if (steps) steps.classList.add('hidden');
    var tools = doc.getElementById('sim-nav-tools');
    if (tools) tools.classList.add('hidden');
    doc.body.setAttribute('data-screen', 'raid');
    var mode = doc.getElementById('sim-mode');
    var title = 'Simulator' + SEP + 'Planet ' + V.planet;
    if (mode) { var sp = mode.querySelector('span'); if (sp) sp.textContent = title; }
    doc.title = title;
    if (!V.root) {
      V.root = el('section', 'sim-raid');
      V.root.id = 'raid-screen';
      V.root.setAttribute('aria-label', title);
      body.appendChild(V.root);
    }
    V.root.setAttribute('aria-label', title);
    V.root.innerHTML = '';
    return V.root;
  }
  function draw() {
    var root = shell();
    var s = V.snap;
    // The planet as at its block: owner, shield, ore, defenders.
    var head = root.appendChild(el('div', 'd-panel is-enemy sim-raid-head'));
    var hh = head.appendChild(el('div', 'd-panel-h'));
    var h1 = hh.appendChild(el('h1', 'd-lbl', 'Planet ' + V.planet));
    h1.tabIndex = -1;
    var hb = head.appendChild(el('div', 'd-panel-b is-tight'));
    if (!s) { hb.appendChild(el('p', 'd-txt d-hint', 'Planet ' + V.planet + ' not read')); return; }
    hb.appendChild(el('p', 'd-txt', str(s.owner_name || s.owner) + SEP + str(s.owner) + (num(s.height) ? SEP + 'as at block ' + commas(s.height) : '')));
    var facts = hb.appendChild(el('div', 'd-facts'));
    var defs = (s.structs || []).filter(function (x) { return x.side !== 'attacker' && x.defending && !x.destroyed; }).length;
    if (num(s.planetary_shield) != null) facts.appendChild(el('span', 'd-fact', 'shield ' + s.planetary_shield));
    if (num(s.stored_ore) != null) facts.appendChild(el('span', 'd-fact', commas(s.stored_ore) + ' ore'));
    facts.appendChild(el('span', 'd-fact', defs + (defs === 1 ? ' defender' : ' defenders')));

    // Lineup: Lead ▾ · charge · Wait ▾ · Simulate 20 runs
    var lp = root.appendChild(el('div', 'd-panel is-player sim-raid-lineup'));
    var lh = lp.appendChild(el('div', 'd-panel-h'));
    lh.appendChild(el('span', null, 'Lineup'));
    var lb = lp.appendChild(el('div', 'd-panel-b is-tight'));
    var bar = lb.appendChild(el('div', 'sim-raid-bar'));
    if (underWay()) {
      bar.appendChild(el('span', 'd-txt', 'Lead ' + str(s.raider_name || s.raider_id) + SEP + 'at the planet'));
    } else {
      var lead = V.lead;
      var leadB = pick(bar, ['Lead ' + (lead ? str(lead.name || lead.player_id) : 'none') + ' ▾'], function () {
        return raiders().map(function (r) { return { key: r.player_id, label: str(r.name || r.player_id), desc: dark(r) ? 'dark' : 'charge ' + chargeOf(r) + ' of 5', na: dark(r), checked: lead && r.player_id === lead.player_id }; });
      }, function (k) { V.lead = rosterRow(k); hulls(V.lead).then(draw); });
      leadB.setAttribute('data-lead', '');
      if (lead) bar.appendChild(el('span', 'd-txt', SEP + 'charge ' + chargeOf(lead) + ' of 5'));
      // No next ▾: the app keeps no follow-up raider for a slot (P5-R gap 5).
    }
    var waitB = pick(bar, ['Wait' + SEP + WAITS.filter(function (w) { return w[0] === V.wait; })[0][1] + ' ▾'], function () {
      return WAITS.map(function (w) { return { key: String(w[0]), label: w[1], checked: V.wait === w[0] }; });
    }, function (k) { V.wait = Number(k) || 0; draw(); });
    waitB.setAttribute('data-wait', '');
    var go = bar.appendChild(btn('d-btn is-player sim-raid-go'));
    go.setAttribute('data-simulate', '');
    put(go, ['Simulate ' + (WS() ? WS().RUNS : 20) + ' runs']);
    go.addEventListener('click', function () { simulate(); });

    lb.appendChild(lanes());
    var sum = root.appendChild(el('div', 'd-panel sim-raid-sum'));
    sum.setAttribute('data-summary', '');
    paintSummary(sum);
  }
  /* The lineup on the planet's four bands (B7:1's grid): the owner left, our side
   * right, each band a row named by its ambit, each struct a gridcell. */
  function lanes() {
    var s = V.snap;
    var g = el('div', 'sim-raid-lanes');
    g.setAttribute('role', 'grid');
    var lead = underWay() ? { name: s.raider_name || s.raider_id } : V.lead;
    var leadCh = underWay() ? null : chargeOf(V.lead);
    var ownCh = num(s.owner_last_action) != null && num(s.height) ? level(s.height - s.owner_last_action) : null;
    var name = 'Lineup' + SEP + 'Planet ' + V.planet + (lead && leadCh != null ? '; ' + str(lead.name) + ' charge ' + leadCh + ' of 5' : '') + (ownCh != null ? '; ' + str(s.owner_name || s.owner) + ' charge ' + ownCh + ' of 5' : '');
    g.setAttribute('aria-label', name);
    var hr = g.appendChild(el('div', 'sim-raid-row is-head'));
    hr.setAttribute('role', 'row');
    hr.appendChild(el('span', 'd-lbl', '')).setAttribute('role', 'columnheader');
    var them = hr.appendChild(el('span', 'd-lbl sim-cpu', 'THEM' + SEP + str(s.owner_name || s.owner) + (ownCh != null ? SEP + 'charge ' + ownCh + ' of 5' : '')));
    them.setAttribute('role', 'columnheader');
    var you = hr.appendChild(el('span', 'd-lbl sim-you', 'YOU' + SEP + str(lead ? lead.name : '') + (V.lead && V.lead.fleet_id && !underWay() ? SEP + 'fleet ' + V.lead.fleet_id : '') + (leadCh != null ? SEP + 'charge ' + leadCh + ' of 5' : '')));
    you.setAttribute('role', 'columnheader');
    var ours = underWay() ? (s.structs || []).filter(function (x) { return x.side === 'attacker'; }) : (V.leadHulls || []);
    BANDS.forEach(function (b) {
      var row = g.appendChild(el('div', 'sim-raid-row'));
      row.setAttribute('role', 'row');
      row.setAttribute('data-band', b[0]);
      row.appendChild(el('span', 'd-lbl d-hint', b[1])).setAttribute('role', 'rowheader');
      [(s.structs || []).filter(function (x) { return x.side !== 'attacker'; }), ours].forEach(function (list, side) {
        var c = row.appendChild(el('span', 'sim-raid-cell' + (side ? ' is-you' : '')));
        c.setAttribute('role', 'gridcell');
        list.filter(function (x) { return str(x.ambit).toLowerCase() === b[0] && !x.destroyed; }).forEach(function (x) {
          var h = c.appendChild(el('span', 'sim-raid-hull'));
          h.setAttribute('data-struct', str(x.id));
          h.appendChild(sref(x));
          if (x.online === false) h.appendChild(el('span', 'd-hint', NB + 'offline'));
          h.appendChild(el('span', 'd-hint', NB + 'HP ' + (num(x.health) != null ? x.health : '?') + ' of ' + (num(x.max_health) || '?')));
        });
      });
    });
    return g;
  }
  function lossWords(r) {
    var W = WS();
    var ls = W ? W.attackerLosses(r) : [];
    return ls.map(function (l) {
      var per = Math.max(1, Math.round((num(l.count) || 1) / Math.max(1, num(l.in))));
      return 'loses ' + per + ' ' + str(l.type) + (per === 1 ? '' : 's') + ' in ' + l.in + ' of ' + r.of;
    });
  }
  function summaryWords(r, prefix) {
    var out = [];
    out.push((prefix || '') + r.lands_first + ' of ' + r.of + ' landed');
    if (num(r.expected_ore) != null) out.push(approx(r.expected_ore) + ' ore expected');
    if (V.snap && num(V.snap.stored_ore)) out.push(commas(V.snap.stored_ore) + ' a landing');
    out = out.concat(lossWords(r));
    if (num(r.net_alpha) != null) out.push('Net ' + approx(r.net_alpha) + ' α');
    return out.join(SEP);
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
  function paintSummary(box) {
    box.textContent = '';
    var r = V.result;
    var st = box.appendChild(el('div', 'd-panel-b is-tight'));
    var line = st.appendChild(el('p', 'd-txt sim-raid-line'));
    line.setAttribute('role', 'status');
    if (V.busy) { line.textContent = 'Simulating'; return; }
    if (!r) { if (V.gap) line.textContent = V.gap; return; }
    if (r.lands_first == null) {
      line.textContent = ((r.gaps || [])[0] || {}).why ? str(r.gaps[0].why) : 'No runs';
      return;
    }
    line.textContent = summaryWords(r);
    var W = WS(), E = window.SimRaid;
    if (V.previous && V.previous.lands_first != null) {
      var close = E && E.tooClose ? E.tooClose(r, V.previous) : false;
      var pv = st.appendChild(el('p', 'd-txt d-hint sim-raid-prev'));
      pv.textContent = 'Previous' + SEP + (V.previous.label ? V.previous.label + SEP : '') + summaryWords(V.previous) + (close ? SEP + 'too close to call' : '');
    }
    var f = box.appendChild(el('div', 'd-panel-h'));
    f.appendChild(el('span', null, 'Runs'));
    var r2 = f.appendChild(el('span', 'd-panel-r'));
    if (!underWay() && V.lead) {
      var use = r2.appendChild(btn('d-tool sim-raid-use'));
      use.setAttribute('data-use', '');
      put(use, ['Use this lineup ', el('span', null, '›')]);
      use.addEventListener('click', function () { useLineup(); });
    }
    var tb = box.appendChild(el('table', 'sim-raid-runs'));
    tb.setAttribute('aria-label', 'Runs');
    var hr = tb.appendChild(el('thead')).appendChild(el('tr'));
    ['Run', 'Result', 'Stopped by', 'Shots', 'Lost', 'Ore'].forEach(function (h) { hr.appendChild(el('th', null, h)); });
    var body = tb.appendChild(el('tbody'));
    var runs = r.runs || [];
    runs.slice(0, V.all ? runs.length : SHOWN).forEach(function (run) {
      var tr = body.appendChild(el('tr'));
      tr.setAttribute('data-run', String(run.run));
      tr.appendChild(el('td', null, String(run.run)));
      tr.appendChild(el('td', null, str(run.result)));
      tr.appendChild(el('td', null, stoppedBy(run)));
      tr.appendChild(el('td', null, String(run.shots || 0)));
      var lost = (run.lost || []).filter(function (x) { return x.side === 'attacker'; });
      var by = {};
      lost.forEach(function (x) { var w = str(x.type || 'hull'); by[w] = (by[w] || 0) + 1; });
      tr.appendChild(el('td', null, lost.length ? Object.keys(by).map(function (k) { return by[k] + ' ' + k + (by[k] === 1 ? '' : 's'); }).join(', ') : '—'));
      tr.appendChild(el('td', null, commas(run.ore || 0)));
    });
    if (runs.length > SHOWN && !V.all) {
      var more = box.appendChild(btn('d-tool sim-raid-more'));
      more.setAttribute('data-more', '');
      more.textContent = (runs.length - SHOWN) + ' more ›';
      more.addEventListener('click', function () { V.all = true; paintSummary(box); });
    }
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
    var box = V.root && V.root.querySelector('[data-summary]');
    if (box) paintSummary(box);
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
    }).then(function () {
      var h1 = V.root && V.root.querySelector('h1');
      if (h1) try { h1.focus(); } catch (e) { /* fine */ }
      return V;
    });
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
