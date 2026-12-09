// The Military room (r24 Phase 5M; board M1 frames 1–6; Doctrine is T1's, doctrine.js, 6D).
//
// One room with its own tabs, under the room's five Orders (Orders.band in the
// lead): Readiness · Record · Targets · Raids · Force · Rivals & allies ·
// Doctrine. A thin container: Record, Targets, Raids and Rivals & allies are
// War's renderers (war.js), Doctrine is doctrine.js (T1), Force is the Armada with its wall
// beside the table (armada.js); Readiness is drawn here, from viz_wall's
// readiness facts (Armada.readiness), Needs you's Military rows and the raids.
//
// The room is command.js's ROOMS entry `military` (its tabs, the War section's
// old tab keys, `#/armada…` landing on Force, the lead above the tabs); this
// file draws it as `CommandRoom.military`. The Orders band sits in the lead.
//
//   window.MilitaryRoom = { on, TABS, render(host, tab), unmount(host), state,
//                           model(wall, roster) }   (tests read model and state)
//
// Everything a player supplied (names, guild labels) reaches the page as text.
(function () {
  'use strict';
  if (window.MilitaryRoom) return;
  var C = window.Command;
  if (!C) { window.MilitaryRoom = { on: false }; return; }

  var doc = document;
  var NB = ' ';
  var SEP = NB + '· ';
  var TABS = [['readiness', 'Readiness'], ['record', 'Record'], ['targets', 'Targets'], ['raids', 'Raids'], ['force', 'Force'], ['replicants', 'Replicants'], ['behaviours', 'Behaviours'], ['structs', 'Structs'], ['groups', 'Groups'], ['hangar', 'Hangar'], ['rivals', 'Rivals & allies'], ['doctrine', 'Doctrine']];
  var TAB_KEYS = {};
  TABS.forEach(function (t) { TAB_KEYS[t[0]] = true; });
  // War's old tab keys and the Armada's views find their home here.
  var ALIAS = { lists: 'rivals', posture: 'doctrine' };
  var WAR_TABS = { record: 1, targets: 1, raids: 1, rivals: 1 };
  // r24 6C (S2:1): Force opens on the hangar; the Armada's views one press away.
  var FORCE_VIEWS = [['hangar', 'Hangar'], ['replicants', 'Replicants'], ['behaviours', 'Behaviours'], ['structs', 'Structs'], ['groups', 'Groups']];

  var M = {
    host: null, tab: 'readiness', ctx: null, band: null, body: null, panes: {}, slot: null, live: null,
    wall: null, roster: null, raids: null, bundle: null, top: null, lines: [], readAt: 0, reading: null,
    forceView: 'replicants', sel: null,
  };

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
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }
  function invoke(cmd, args) {
    var T = window.__TAURI__;
    if (!T || !T.core || typeof T.core.invoke !== 'function') return Promise.reject('no bridge');
    try { return Promise.resolve(T.core.invoke(cmd, args || {})); } catch (e) { return Promise.reject(e); }
  }
  function read0(cmd, args) { return invoke(cmd, args).then(function (v) { return v; }, function () { return null; }); }
  function door(words, fn, name) {
    var a = el('a', 'door');
    a.href = 'javascript:void(0)';
    put(a, [words, ' ', el('span', 'opn', '›')]);
    if (name) a.setAttribute('aria-label', name);
    a.addEventListener('click', function (e) { e.preventDefault(); fn(); });
    return a;
  }
  function A() { return window.Armada || null; }
  function W() { return window.War || null; }
  function PK() { return window.PixelKit || null; }
  function nav(kind, id) { if (C.openDossier) C.openDossier(kind, id); }
  function scopeArg() { var Sc = window.StructsScope; var a = Sc && Sc.feedArgs ? Sc.feedArgs() : {}; return a.scope || 'armada'; }
  function age(ms) { var s = Math.max(0, Math.round((Date.now() - (ms || Date.now())) / 1000)); return s < 60 ? s + ' s' : Math.round(s / 60) + ' min'; }
  /* A player's name from what the room has read (Targets, the roster), else the id. */
  function nameOf(id) {
    id = str(id);
    if (!id) return '';
    var Wr = W(), t = Wr && Wr.state && Wr.state.targets && Wr.state.targets.rows ? Wr.state.targets.rows : [];
    var hit = t.filter(function (x) { return str(x.player) === id; })[0];
    if (hit && hit.name) return str(hit.name);
    hit = (M.top && str(M.top.player) === id) ? M.top : null;
    if (hit && hit.name) return str(hit.name);
    var g = (((M.bundle && M.bundle.lists && M.bundle.lists.grudges) || [])).filter(function (x) { return x && str(x.player_id) === id; })[0];
    if (g && g.label) return str(g.label);
    var r = ((M.roster && M.roster.rows) || []).filter(function (x) { return str(x.player_id) === id; })[0];
    return r && r.name ? str(r.name) : id;
  }
  function groupWord(key) { var X = A(); return X && X.groupWord ? X.groupWord(key) : key; }

  // ══════════════════════════════════════════════════════════════════════════
  // Readiness (M1:1): one cell per planet, the not-ready ones first
  // ══════════════════════════════════════════════════════════════════════════
  var ORDER = ['primary', 'raider', 'productive', 'decoy', 'founder', 'other'];
  /* The room's model from viz_wall's cells and the roster (pure: tests call it).
   * A cell is ready when it passes all four checks and is not dark; a cell whose
   * facts were not read is neither ready nor counted not ready. */
  function model(wall, roster) {
    var X = A();
    var rows = (roster && roster.rows) || [];
    var byId = {};
    rows.forEach(function (r) { if (r && r.player_id) byId[str(r.player_id)] = r; });
    var cells = ((wall && wall.cells) || []).filter(Boolean).map(function (c) {
      var id = str(c.id), r = byId[id] || {};
      var f = c.ready || null;
      var rd = X && X.readiness ? X.readiness(f) : null;
      var name = str(c.name || r.name || id);
      var planet = str(r.planet_id || '');
      return {
        id: id, name: name, planet: planet, group: str(c.group || 'other'), dark: !!c.dark, facts: f, r: rd,
        level: rd ? rd.pass : null, ready: !!rd && rd.pass === 4 && !c.dark, read: !!rd || !!c.dark,
        stored: num(c.stored_ore_g), substation: c.substation ? str(c.substation) : null,
        refining: r.refine_eta_s != null,
        says: X && X.readinessSays ? X.readinessSays(planet, name, f) : name,
      };
    });
    var notReady = cells.filter(function (c) { return c.read && !c.ready; });
    var groups = {};
    cells.forEach(function (c) { if (!(c.read && !c.ready)) (groups[c.group] = groups[c.group] || []).push(c); });
    var keys = Object.keys(groups).sort(function (a, b) { return (ORDER.indexOf(a) < 0 ? 99 : ORDER.indexOf(a)) - (ORDER.indexOf(b) < 0 ? 99 : ORDER.indexOf(b)); });
    var online = function (c) { return c.facts && c.facts.cmd === 'online'; };
    var sum = {
      total: cells.length,
      ready: cells.filter(function (c) { return c.ready; }).length,
      unguarded: cells.filter(function (c) { return !c.dark && online(c) && c.facts.guarded !== true; }).length,
      dark: cells.filter(function (c) { return c.dark; }).length,
      down: cells.filter(function (c) { return c.facts && c.facts.cmd != null && c.facts.cmd !== 'online' && c.facts.cmd !== 'offline'; }).length,
      offline: cells.filter(function (c) { return c.facts && c.facts.cmd === 'offline'; }).length,
      unread: cells.filter(function (c) { return !c.read; }).length,
    };
    return { cells: cells, notReady: notReady, groups: keys.map(function (k) { return { key: k, cells: groups[k] }; }), sum: sum };
  }
  function summaryWords(s) {
    var out = [commas(s.ready) + ' of ' + commas(s.total)];
    if (s.unguarded) out.push(s.unguarded + ' unguarded');
    if (s.dark) out.push(s.dark + ' dark');
    if (s.down) out.push(plural(s.down, 'Command Ship down', 'Command Ships down'));
    if (s.offline) out.push(plural(s.offline, 'Command Ship offline', 'Command Ships offline'));
    if (s.unread) out.push(s.unread + ' not read');
    return out.join(SEP);
  }

  function readReadiness(force) {
    if (M.reading) return M.reading;
    if (!force && M.readAt && Date.now() - M.readAt < 20000) return Promise.resolve(M);
    var X = A();
    M.reading = Promise.all([
      read0('viz_wall', { scope: scopeArg(), group_by: 'behaviour' }),
      read0('mcp_roster', { refreshIfOlderMs: 120000 }),
      read0('mcp_raids'),
      read0('mcp_war_bundle'),
      read0('mcp_war_targets', { sort: 'expected', filter: 'all', page: 0, page_size: 5 }),
      read0('mcp_feed_lines', { actor: 'ORDER', limit: 60 }),
      X && X.ready ? X.ready().then(null, function () { return null; }) : Promise.resolve(null),
    ]).then(function (r) {
      M.wall = r[0]; M.roster = r[1] || M.roster; M.raids = r[2]; M.bundle = r[3];
      var t = r[4] && r[4].rows ? r[4].rows : [];
      M.top = t.filter(function (x) { return x && x.gate && x.gate.picked; })[0] || t[0] || null;
      var lines = Array.isArray(r[5]) ? r[5] : ((r[5] && r[5].lines) || []);
      M.lines = lines;
      M.readAt = Date.now();
      M.reading = null;
      return M;
    }, function () { M.reading = null; return M; });
    return M.reading;
  }

  function militaryNeeds() {
    var N = window.StructsNeeds;
    return N ? N.rows().filter(function (r) { return N.room(r) === 'military'; }) : [];
  }
  /* The Needs-you row about this planet's player (whole ids only). */
  function needFor(c) {
    return militaryNeeds().filter(function (r) {
      var s = r.subject || {};
      return str(s.owner) === c.id || str(s.id) === c.id || (c.planet && (str(s.location) === c.planet || str(s.id) === c.planet));
    })[0] || null;
  }
  function press(row, how) {
    var N = window.StructsNeeds;
    return N ? N.press(row, { how: how, host: M.slot, slot: M.slot, form: 'res', from: 'military' }) : false;
  }
  function notReadyRow(c) {
    var X = A();
    var r = el('div', 'row wrap');
    r.setAttribute('role', 'listitem');
    r.setAttribute('data-ready', c.id);
    var who = r.appendChild(el('span', 'who'));
    var t = who.appendChild(el('a', 't ref'));
    t.href = 'javascript:void(0)';
    put(t, [c.planet ? el('span', 'id', c.planet) : null, c.planet ? SEP : null, c.name]);
    t.addEventListener('click', function (e) { e.preventDefault(); nav(c.planet ? 'planet' : 'player', c.planet || c.id); });
    var bits = [];
    if (c.group !== 'primary') bits.push(groupWord(c.group).replace(/s$/, ''));
    bits.push(c.r ? c.r.pass + ' of 4' : 'not read');
    (X && X.readinessGaps ? X.readinessGaps(c.facts, c.r) : []).forEach(function (w) { bits.push(w); });
    if (c.stored > 0) bits.push(c.group === 'primary' ? commas(c.stored) + ' ore at risk' : 'its stored ore at risk');
    who.appendChild(el('span', 's2', bits.join(SEP)));
    var need = needFor(c);
    if (need && window.FeedLine) {
      var nr = window.FeedLine.need(need, { selected: true, from: 'military', nav: nav, onPlan: function (x) { press(x, 'click'); } });
      var pg = nr.querySelector('.pg');
      if (pg) r.appendChild(pg);
      r.setAttribute('data-need', str(need.key));
    }
    return r;
  }
  function darkRows(cells) {
    var subs = {};
    cells.forEach(function (c) { var k = c.substation || 'none'; (subs[k] = subs[k] || []).push(c); });
    var subInfo = {};
    (((M.wall && M.wall.substations) || [])).forEach(function (s) { if (s && s.id) subInfo[str(s.id)] = s; });
    var N = window.StructsNeeds;
    var nameOf = function (id) {
      var row = (N ? N.rows() : []).filter(function (x) { return x && x.subject && x.subject.kind === 'substation' && str(x.subject.id) === id; })[0];
      return row && row.subject.label ? str(row.subject.label) : null;
    };
    return Object.keys(subs).map(function (k) {
      var list = subs[k];
      var r = el('div', 'row wrap');
      r.setAttribute('role', 'listitem');
      r.setAttribute('data-dark', k);
      var who = r.appendChild(el('span', 'who'));
      var t = who.appendChild(el('span', 't'));
      var nm = k !== 'none' ? nameOf(k) : null;
      put(t, [list.length + ' dark', k !== 'none' ? SEP : null, nm ? nm + SEP : null, k !== 'none' ? el('span', 'id', k) : null]);
      var by = {};
      list.forEach(function (c) { (by[c.group] = by[c.group] || []).push(c); });
      // Groups first, then the one-of-a-kind by name (`3 Productive and Brask-14`).
      var keys = Object.keys(by).sort(function (x, y) { return by[y].length - by[x].length; });
      var parts = keys.map(function (g) { return by[g].length === 1 ? by[g][0].name : by[g].length + ' ' + groupWord(g); });
      var s2 = [parts.join(' and '), 'can\'t fire or Activate'];
      var down = list.filter(function (c) { return c.facts && c.facts.cmd != null && c.facts.cmd !== 'online' && c.facts.cmd !== 'offline'; });
      down.forEach(function (c) { s2.push(c.name + '\'s Command Ship ' + (c.facts.cmd === 'building' ? 'building' : 'down')); });
      who.appendChild(el('span', 's2', s2.join(SEP)));
      var pg = r.appendChild(el('span', 'pg'));
      pg.appendChild(door('Industry / Power', function () { C.go('power'); }, 'Industry, Power'));
      return r;
    });
  }
  function readinessCard(mdl) {
    var X = A(), P = PK();
    var p = el('div', 'pnl mil-ready');
    var h = p.appendChild(el('div', 'pnl-h'));
    h.appendChild(el('h2', 't', 'Readiness' + SEP + plural(mdl.sum.total, 'planet', 'planets')));
    h.appendChild(el('span', 'xs hint', age(M.readAt)));
    var sw = h.appendChild(el('span', 'xs mil-sum'));
    sw.setAttribute('data-ready-sum', '');
    sw.textContent = summaryWords(mdl.sum);
    var b0 = p.appendChild(el('div', 'pnl-b'));
    if (!mdl.cells.length) { b0.appendChild(P ? P.noRecord(doc) : el('span', 'hint', 'no record yet')); return p; }
    // M1:1: the walls on the left, the Not ready rows beside them.
    var split = b0.appendChild(el('div', 'grid2 mil-split'));
    var b = split.appendChild(el('div', 'col'));
    var side = split.appendChild(el('div', 'col'));
    var ro = P ? P.readout(doc, { id: 'mil-ready-ro' }) : null;
    var say = ro ? function (w) { ro.set({ values: [w] }); } : null;
    var walls = b.appendChild(el('div', 'rowx mil-walls'));
    // Walls sit side by side and wrap at a narrow width (M1:1z: they stack).
    walls.style.flexWrap = 'wrap';
    walls.style.alignItems = 'flex-start';
    walls.setAttribute('role', 'group');
    walls.setAttribute('aria-label', 'Readiness wall');
    var open = function (c) { if (c.planet) nav('planet', c.planet); else nav('player', c.id); };
    if (X && X.wallGroup) {
      if (mdl.notReady.length) {
        walls.appendChild(X.wallGroup({ id: 'not-ready', name: 'Not ready', lead: true, cells: mdl.notReady, cols: Math.min(X.WALL_COLS, mdl.notReady.length), cell: 8, gap: 2, readout: say, onOpen: open }));
      }
      mdl.groups.forEach(function (g) {
        var name = groupWord(g.key);
        var allReady = g.cells.every(function (c) { return c.ready; });
        walls.appendChild(X.wallGroup({ id: g.key, name: name, cells: g.cells, cols: X.WALL_COLS, key: g.key === 'primary' ? null : X.keyFor(name), readout: say, onOpen: open,
          suffix: allReady ? 'each passing 4 of 4 readiness checks' : null }));
      });
    }
    if (P) {
      var items = [4, 3, 2, 1, 0].map(function (lv) { return { mark: P.levelSwatch(doc, lv), word: lv === 4 ? '4 of 4' : String(lv) }; });
      items.push({ mark: P.darkSwatch(doc), word: 'dark' });
      b.appendChild(P.legend(doc, { aria: 'Readiness checks passed', items: items }));
    }
    if (ro) b.appendChild(ro);
    // Ore at risk: what a raid would take, the raiders first.
    var raiders = mdl.cells.filter(function (c) { return c.group === 'raider'; });
    var held = raiders.filter(function (c) { return c.stored > 0; });
    var risk = [];
    if (raiders.some(function (c) { return c.stored != null; })) {
      var sumOre = held.reduce(function (t, c) { return t + c.stored; }, 0);
      risk.push(groupWord('raider') + SEP + commas(sumOre) + ' ore to refine on raiders (' + held.length + ' hold it)');
    }
    var waiting = mdl.cells.filter(function (c) { return c.group === 'productive' && c.refining; }).length;
    if (mdl.cells.some(function (c) { return c.group === 'productive'; }) && M.roster) risk.push(groupWord('productive') + SEP + commas(waiting) + ' waiting to refine');
    if (risk.length) {
      var rp = b.appendChild(el('p', 'xs mil-risk'));
      rp.appendChild(el('span', 'hint', 'Ore at risk '));
      rp.appendChild(doc.createTextNode(risk.join(SEP)));
    }
    // The Ticket a row's plan opens and its result land here (one slot, kept).
    if (!M.slot) { M.slot = el('div', 'mil-tk'); M.slot.setAttribute('data-ticket-slot', ''); }
    side.appendChild(M.slot);
    var list = side.appendChild(el('div', 'mil-notready'));
    list.setAttribute('role', 'list');
    var dark = mdl.notReady.filter(function (c) { return c.dark; });
    var rest = mdl.notReady.filter(function (c) { return !c.dark; });
    var rows = rest.map(function (c) { return { c: c, need: needFor(c) ? 1 : 0 }; })
      .sort(function (x, y) { return y.need - x.need || (x.c.r ? x.c.r.pass : 0) - (y.c.r ? y.c.r.pass : 0); });
    var lists = rows.map(function (x) { return notReadyRow(x.c); });
    var darks = darkRows(dark);
    // CANON's order: the act that needs you, then the dark, then the rest.
    var lead = lists.filter(function (n) { return n.hasAttribute('data-need'); });
    var tail = lists.filter(function (n) { return !n.hasAttribute('data-need'); });
    lead.concat(darks, tail).forEach(function (n) { list.appendChild(n); });
    list.setAttribute('aria-label', 'Not ready, ' + plural(list.children.length, 'row', 'rows') + ', ' + plural(mdl.notReady.length, 'planet', 'planets'));
    return p;
  }

  // ── Engagements: both sides, one row grammar (M1:1 frame 5) ──────────────
  function feedRow(line) {
    var FL = window.FeedLine;
    return FL && FL.list ? FL.list([line], { nav: nav }) : el('p', 'xs', str(line.words));
  }
  function engagementsCard() {
    var raids = ((M.raids && M.raids.raids) || []).filter(Boolean);
    var ours = raids.filter(function (x) { return x.live && x.our_side === 'attacker'; });
    var onUs = raids.filter(function (x) { return x.live && x.our_side === 'defender'; });
    var p = el('div', 'pnl mil-eng');
    var h = p.appendChild(el('div', 'pnl-h'));
    h.appendChild(el('h2', 't', 'Engagements' + SEP + (ours.length + onUs.length) + ' live'));
    h.appendChild(el('span', 'xs hint', age(M.readAt)));
    var b = p.appendChild(el('div', 'pnl-b col'));
    var cfg = (M.bundle && M.bundle.raid) || {};
    // By us
    var bh = b.appendChild(el('p', 'lbl-s'));
    var byWords = ['By us', ours.length + ' live'];
    if (num(cfg.max_concurrent_raids) != null) byWords.push('Raid ' + ours.length + ' of ' + cfg.max_concurrent_raids + ' in flight');
    bh.textContent = byWords.join(SEP);
    var by = b.appendChild(el('div', 'mil-by'));
    by.setAttribute('role', 'log');
    by.setAttribute('aria-label', 'By us');
    ours.forEach(function (x) {
      var r = by.appendChild(el('div', 'row mine'));
      r.setAttribute('data-raid', str(x.planet_id));
      var who = r.appendChild(el('span', 'who'));
      put(who.appendChild(el('span', 't')), ['Raid', SEP, el('span', 'id', str(x.planet_id))]);
      who.appendChild(el('span', 's2', str(x.status || '')));
      var pg = r.appendChild(el('span', 'pg'));
      pg.appendChild(door('Map', function () { invoke('mcp_raid_view_open', { planetId: str(x.planet_id) }).catch(function () { return null; }); }, 'Map, Planet ' + str(x.planet_id)));
    });
    var t = M.top;
    if (!ours.length && t) {
      var r = by.appendChild(el('div', 'row'));
      r.setAttribute('data-top', str(t.planet));
      var who = r.appendChild(el('span', 'who'));
      put(who.appendChild(el('span', 't')), [str(t.name || t.player), SEP, el('span', 'id', str(t.planet))]);
      var sim = W() && W().state && W().state.sims && W().state.sims[str(t.planet)];
      var bits = ['top pick'];
      if (num(t.stored_ore) != null) bits.push(commas(t.stored_ore) + ' ore');
      if (t.window && t.window.words) bits.push(str(t.window.words).replace(/^open\s*·\s*/, '') + (t.window.open ? SEP + 'window open' : ''));
      var exp = num(t.expected_ore) != null ? num(t.expected_ore) : (sim && sim.sim ? num(sim.sim.expected_ore) : null);
      if (exp != null) bits.push('~' + commas(exp) + ' ore expected');
      var s2 = who.appendChild(el('span', 's2', bits.join(SEP)));
      if (t.contest && (t.contest.words || num(t.contest.points) != null)) {
        var cx = s2.appendChild(el('span', null, SEP + (t.contest.words ? str(t.contest.words) : '+' + commas(t.contest.points) + (t.contest.sector != null ? SEP + 'sector ' + t.contest.sector : ''))));
        cx.setAttribute('data-ctx', 'contest');
      }
      var pg = r.appendChild(el('span', 'pg'));
      var go = pg.appendChild(btn('btn wrap'));
      put(go, [el('span', 'pl', 'Raid ' + str(t.name || t.player) + SEP + str(t.planet)), ' ', el('span', 'opn', '▸')]);
      go.setAttribute('aria-label', 'Raid ' + str(t.name || t.player) + ' ' + str(t.planet) + ', opens Ticket');
      go.addEventListener('click', function () { if (W() && W().raid) W().raid({ planet: str(t.planet) }); });
    }
    var lastOurs = (M.lines || []).filter(function (l) { return l && l.actor === 'ORDER' && /^(raid|patrol)$/i.test(str(l.order)); })[0];
    if (lastOurs) by.appendChild(feedRow(lastOurs));
    // On us
    var oh = b.appendChild(el('p', 'lbl-s'));
    var resp = M.bundle && M.bundle.response ? M.bundle.response : null;
    oh.textContent = ['On us', onUs.length + ' live'].concat(resp && resp.enabled ? ['Response ' + str(resp.autonomy || 'auto')] : []).join(SEP);
    var on = b.appendChild(el('div', 'mil-on'));
    on.setAttribute('role', 'log');
    on.setAttribute('aria-label', 'On us');
    onUs.forEach(function (x) {
      var r2 = on.appendChild(el('div', 'row them'));
      r2.setAttribute('data-raid', str(x.planet_id));
      var who2 = r2.appendChild(el('span', 'who'));
      put(who2.appendChild(el('span', 't')), ['Raid on us', SEP, el('span', 'id', str(x.planet_id))]);
      var pg2 = r2.appendChild(el('span', 'pg'));
      pg2.appendChild(door('Map', function () { invoke('mcp_raid_view_open', { planetId: str(x.planet_id) }).catch(function () { return null; }); }, 'Map, Planet ' + str(x.planet_id)));
    });
    var last = raids.filter(function (x) { return !x.live && x.our_side === 'defender'; }).sort(function (a, b2) { return (b2.updated_ms || 0) - (a.updated_ms || 0); })[0];
    if (!onUs.length && last) {
      var who3 = last.attacker_name ? str(last.attacker_name) : nameOf(last.attacker);
      var words = [(who3 ? who3 + ' raided ' : 'raided ') + str(last.planet_id)];
      words.push(str(last.status) === 'attackerRetreated' ? 'attacker left' : str(last.status));
      if (num(last.seized_ore) != null) words.push(commas(last.seized_ore) + ' ore taken');
      on.appendChild(feedRow({ id: 'mil-last-' + last.planet_id, t_ms: last.updated_ms, actor: 'THEM', subject: { kind: 'planet', id: str(last.planet_id) }, words: words.join(SEP) }));
    }
    return p;
  }

  function drawReadiness(pane) {
    pane.textContent = '';
    var mdl = model(M.wall, M.roster);
    M.model = mdl;
    var g = pane.appendChild(el('div', 'col mil-grid'));
    g.appendChild(readinessCard(mdl));
    g.appendChild(engagementsCard());
    applyContest(pane);
  }

  // ── Force (M1:5): the Armada, its wall beside the table ──────────────────
  function drawForce(pane, ctx) {
    var X = A();
    if (!pane.firstChild) {
      pane.classList.add('armada-workspace');
      pane.appendChild(el('h1', 'workspace-title', 'Armada'));
      var seg = pane.appendChild(el('div', 'seg sm mil-views'));
      seg.setAttribute('role', 'radiogroup');
      seg.setAttribute('aria-label', 'Force');
      FORCE_VIEWS.forEach(function (v) {
        var b = seg.appendChild(btn(null, v[1]));
        b.setAttribute('role', 'radio');
        b.setAttribute('data-view', v[0]);
        b.addEventListener('click', function () { M.forceView = v[0]; drawForce(pane, ctx); });
      });
      seg.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        var list = Array.prototype.slice.call(seg.children), i = list.indexOf(doc.activeElement);
        var j = (i + (e.key === 'ArrowRight' ? 1 : -1) + list.length) % list.length;
        e.preventDefault(); list[j].focus(); list[j].click();
      });
      pane.appendChild(el('div', 'mil-armada'));
      pane.appendChild(el('div', 'mil-hangar'));
    }
    Array.prototype.forEach.call(pane.querySelectorAll('.mil-views [role=radio]'), function (b) {
      var on = b.getAttribute('data-view') === M.forceView;
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.classList.toggle('on', on);
      b.tabIndex = on ? 0 : -1;
    });
    // r24 6C: the hangar (hangar.js) or the Armada, one host each.
    var HG = window.Hangar, arm = pane.querySelector('.mil-armada'), hg = pane.querySelector('.mil-hangar');
    var hangar = M.forceView === 'hangar' && !!HG;
    arm.classList.toggle('hidden', hangar);
    hg.classList.toggle('hidden', !hangar);
    if (hangar) { if (X && X.unmount) X.unmount(arm); HG.render(hg, { command: C }); return; }
    if (HG) HG.unmount(hg);
    if (X && X.render) X.render(arm, M.forceView, { command: C });
  }

  // ── Contest parts: only while a contest runs (K4); unknown is none ───────
  var contest = { on: null };
  function applyContest(rootEl) { var P = PK(); if (P && rootEl) P.contest(rootEl, contest.on === true); }
  read0('mcp_contest').then(function (v) { if (v) { contest.on = !!v.running; applyContest(M.host); } });
  if (window.StructsEvents) window.StructsEvents.listen('contest-changed', function (e) { contest.on = !!(e && e.payload && e.payload.running); applyContest(M.host); });

  // ══════════════════════════════════════════════════════════════════════════
  // The room: band, tabs, panes
  // ══════════════════════════════════════════════════════════════════════════
  function tabs() {
    var n = militaryNeeds().length;
    var war = W() && W().tabs ? W().tabs() : [];
    var raids = war.filter(function (t) { return t.key === 'raids'; })[0];
    return TABS.map(function (t) {
      var label = t[1];
      if (t[0] === 'readiness' && n) label += ' ' + n;
      if (t[0] === 'raids' && raids) label = raids.label;
      return { key: t[0], label: label };
    });
  }
  function pane(key) {
    if (!M.panes[key]) {
      M.panes[key] = M.body.appendChild(el('div', 'mil-pane'));
      M.panes[key].setAttribute('data-pane', key);
    }
    return M.panes[key];
  }
  function showPane(key) {
    Object.keys(M.panes).forEach(function (k) { M.panes[k].classList.toggle('hidden', k !== key); });
    return pane(key);
  }
  function render(host, tab, ctx) {
    M.ctx = ctx || {};
    tab = ALIAS[tab] || tab;
    if (!TAB_KEYS[tab]) tab = 'readiness';
    if (FORCE_VIEWS.some(function (view) { return view[0] === tab; })) { M.forceView = tab; tab = 'force'; }
    // An Armada route landed here (`#/armada/behaviours`): Force on that view.
    var via = M.ctx.via;
    if (via && via.section === 'armada' && FORCE_VIEWS.some(function (v) { return v[0] === via.tab; })) M.forceView = via.tab;
    if (M.host !== host || !M.body) {
      M.host = host;
      host.textContent = '';
      host.classList.add('mil');
      M.body = host.appendChild(el('div', 'col mil-body'));
      M.panes = {};
      M.slot = null;
    }
    // The room's five Orders, one line each, above the tabs (M1:4): the lead.
    var lead = M.ctx.lead || null;
    if (lead && (!M.band || !lead.contains(M.band))) {
      var disclosure = lead.appendChild(el('details', 'energy-orders armada-orders'));
      disclosure.appendChild(el('summary', '', 'Combat Orders'));
      M.band = disclosure.appendChild(el('section', 'pnl mil-band'));
      if (window.Orders && window.Orders.band) window.Orders.band(M.band, 'military');
    }
    var was = M.tab;
    M.tab = tab;
    host.setAttribute('data-tab', tab);
    var X = A(), Wr = W();
    if (WAR_TABS[tab]) {
      if (X && was === 'force' && X.unmount) X.unmount(M.panes.force && M.panes.force.querySelector('.mil-armada'));
      var p = showPane('war');
      return Wr ? Wr.render(p, tab, M.ctx) : Promise.resolve();
    }
    if (Wr && Wr.unmount && M.panes.war) Wr.unmount(M.panes.war);
    // r24 6D: Doctrine is T1's (doctrine.js).
    var Dc = window.Doctrine;
    if (tab !== 'doctrine' && Dc && Dc.unmount && M.panes.doctrine) Dc.unmount(M.panes.doctrine);
    if (tab === 'doctrine') {
      if (X && was === 'force' && X.unmount) X.unmount(M.panes.force && M.panes.force.querySelector('.mil-armada'));
      return Dc && Dc.render ? Dc.render(showPane('doctrine'), M.ctx) : Promise.resolve();
    }
    if (tab === 'force') { drawForce(showPane('force'), M.ctx); return Promise.resolve(); }
    if (X && X.unmount && M.panes.force) X.unmount(M.panes.force.querySelector('.mil-armada'));
    var rp = showPane('readiness');
    if (!rp.firstChild) rp.appendChild(el('p', 'hint p8', 'Reading readiness')).setAttribute('role', 'status');
    return readReadiness(false).then(function () { if (M.host === host && M.tab === 'readiness') drawReadiness(rp); });
  }
  function unmount(host) {
    if (host && host !== M.host) return;
    var X = A(), Wr = W();
    if (Wr && Wr.unmount && M.panes.war) Wr.unmount(M.panes.war);
    if (X && X.unmount && M.panes.force) X.unmount(M.panes.force.querySelector('.mil-armada'));
    if (window.Doctrine && window.Doctrine.unmount && M.panes.doctrine) window.Doctrine.unmount(M.panes.doctrine);
    if (M.band && M.band.parentNode) M.band.parentNode.remove();
    M.host = null; M.body = null; M.band = null; M.panes = {}; M.slot = null;
  }
  /* The room is live when War's reads, the wall or the Armada answer (each tab says its own gaps). */
  function ready() {
    var WN = warNative();
    var a = WN && WN.ready ? Promise.resolve(WN.ready()).then(function (v) { return !!v; }, function () { return false; }) : Promise.resolve(false);
    var b = invoke('viz_wall', { scope: scopeArg(), group_by: 'behaviour' }).then(function () { return true; }, function () { return false; });
    var c = A() && A().ready ? Promise.resolve(A().ready()).then(function (v) { return !!v; }, function () { return false; }) : Promise.resolve(false);
    return Promise.all([a, b, c]).then(function (r) { return r[0] || r[1] || r[2]; });
  }
  // Needs you and the scope move the room's rows: redraw Readiness when they do.
  if (window.StructsNeeds && window.StructsNeeds.on) window.StructsNeeds.on(function () { if (M.host && M.tab === 'readiness' && M.panes.readiness) drawReadiness(M.panes.readiness); });

  // war.js says whether War's reads answer.
  function warNative() { return W(); }
  // Command draws the room through this (command.js ROOMS `military`).
  (window.CommandRoom = window.CommandRoom || {}).military = { ready: ready, tabs: tabs, render: render, unmount: unmount, forceView: function () { return M.forceView; } };
  window.MilitaryRoom = {
    on: true,
    TABS: TABS,
    render: render,
    unmount: unmount,
    model: model,
    summaryWords: summaryWords,
    refresh: function () { M.readAt = 0; return M.host ? render(M.host, M.tab, M.ctx) : Promise.resolve(); },
    state: M,
  };
})();
