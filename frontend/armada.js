// Armada (DESIGN §2 "Virtual players", §5b Group, §8c Behaviours + Armada structs;
// board B4 frames 1–5h, 5a, 5g): Command's section for the replicants and their structs.
//
//   Armada.render(host, tab[, opts])   draw a tab into host: 'replicants' | 'structs' |
//                                      'behaviours' | 'groups'
//       opts.command   the Command object (Dossier pane, section moves)
//   Armada.unmount(host)               forget the host (keys stop)
//   Armada.TABS                        the four tab keys, in B4 order
//   Armada.groups()                    → {n: {name, ids}} for ⌘1–⌘9 (local, per account)
//   Armada.recall(n) · Armada.save(n[, name]) · Armada.drop(n) · Armada.rename(n, name)
//   Armada.groupOf(playerId)           → the group number holding that replicant, or null
//   Armada.setBehaviour([ids])         opens the Set behaviour Ticket for ids (default: the checked)
//   Armada.state                       the live state (tests read it)
//
// SOURCES. The roster is `mcp_roster` (the replicants are every row but the
// primary), behaviours are `mcp_profiles_get` (quota = a behaviour's share of
// the replication weights), a replicant's behaviour is the row's `profile`
// when the roster carries it, else the built-in its role names. Set behaviour
// writes `mcp_config_set {domain:'profile', payload:{action:'assign'|'weight'}}`
// (local: it signs nothing) and prices itself with `mcp_behaviour_preview`.
// The armada-wide struct table is `mcp_armada_structs` (paged, sorted, filtered
// in Rust). Guard and Deactivate from a struct row are the Ticket's (ticket.js).
//
// GROUPS are RTS control groups (B4:1 note 2): ⌘1–⌘9 recall, ⇧⌘1–⇧⌘9 save the
// checked replicants. They are local (no chain concept), kept in this browser
// per account: localStorage `structs.armada.groups.<primary player id>`.
//
// SECURITY. Names are other players' words (a replicant's chain name can be
// anyone's): everything is built with textContent / setAttribute.
(function () {
  'use strict';
  if (window.Armada) return;

  var doc = document;
  var NB = ' ';
  var SEP = NB + '· ';
  var TABS = ['replicants', 'structs', 'behaviours', 'groups'];
  var GROUP_KEY = 'structs.armada.groups.';
  var ROLE_PROFILE = { productive: 'productive', raider: 'raider', bait: 'bait' };
  var WORD = { bait: 'Decoy' };                     // DESIGN §2: bait is a Decoy
  var BUILTIN_ORDER = ['productive', 'raider', 'bait'];
  var FOUNDER = 'founder';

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
  function num(v) { var n = Number(v); return isFinite(n) ? n : null; }
  function fmt(n) { var x = num(n); return x == null ? str(n) : Math.round(x).toLocaleString('en-US'); }
  function pct(a, b) { return b > 0 ? Math.round(100 * a / b) : 0; }
  function arrow(a, b) { return a + NB + '→' + NB + b; }
  function store() { try { return window.localStorage; } catch (e) { return null; } }
  function invoke(cmd, args) {
    var T = window.__TAURI__;
    if (!T || !T.core) return Promise.reject('no bridge');
    try { return Promise.resolve(T.core.invoke(cmd, args || {})); } catch (e) { return Promise.reject(e); }
  }
  function V() { return window.StructsVerbs || null; }
  function R() { return window.StructsRef || null; }
  function TK() { return window.Ticket || null; }
  function command() { return (A.opts && A.opts.command) || window.Command || null; }
  var uid = 0;
  function newId(p) { uid += 1; return 'arm-' + p + '-' + uid; }
  function requestId() { return 'armada-' + (window.crypto && window.crypto.randomUUID ? window.crypto.randomUUID() : Date.now().toString(36) + '-' + newId('request') + '-' + Math.random().toString(36).slice(2)); }

  // ── State ───────────────────────────────────────────────────────────────
  var A = {
    host: null, tab: 'replicants', opts: {},
    rows: [], me: null, names: {}, profiles: [], byProfile: {}, override: {}, readAt: 0,
    view: 'all', beh: 'any', filter: '', checked: {}, anchor: null, sel: null, page: 0, pageSize: 12,
    groups: {}, active: null, pendingRecall: null, ticket: null,
    batchHistory: [], batchReportView: null,
    st: { sort: 'hp_share', desc: false, filter: '', page: 0, pageSize: 15, scope: 'all', ambit: 'any', state: 'any',
      rows: [], total: 0, sel: null, read: false, plans: {}, ticket: false },
  };

  function batchKey(player) { return 'structs.armada.batches.' + player; }
  function storedBatches(player) {
    var storage = store();
    if (!storage) throw new Error('Local storage unavailable');
    var raw = storage.getItem(batchKey(player));
    if (!raw) return [];
    var saved = JSON.parse(raw);
    if (!saved || saved.version !== 1 || !Array.isArray(saved.reports)) throw new Error('Saved batch reports could not be read');
    return saved.reports.filter(function (r) { return r && r.operator === player && r.id && Array.isArray(r.rows) && r.rows.every(function (row) { return row && row.id; }); }).slice(0, 10);
  }
  function loadBatchReports() {
    A.batchHistory = []; A.batchReport = null; A.batchReportView = null; A.batchStorageError = null;
    var player = A.me && A.me.player_id;
    if (!player) return;
    try {
      A.batchHistory = storedBatches(player);
      A.batchHistory.forEach(function (r) { r.checking = false; });
      A.batchReport = A.batchHistory[0] || null;
    } catch (e) { A.batchStorageError = str(e.message || e); }
  }
  function saveBatchReport(report) {
    if (!report || !report.operator) return;
    try {
      var records = storedBatches(report.operator).filter(function (r) { return r.id !== report.id; });
      var snapshot = JSON.parse(JSON.stringify(report)); snapshot.checking = false;
      records.push(snapshot); records.sort(function (a, b) { return b.at - a.at; });
      store().setItem(batchKey(report.operator), JSON.stringify({ version: 1, reports: records.slice(0, 10) }));
      if (report.operator === (A.me && A.me.player_id)) A.batchStorageError = null;
    } catch (e) {
      if (report.operator === (A.me && A.me.player_id)) A.batchStorageError = str(e.message || e);
    }
  }

  // ── Reads ───────────────────────────────────────────────────────────────
  function readRoster() {
    return invoke('mcp_roster', { refreshIfOlderMs: 120000 }).then(function (snap) {
      var rows = (snap && snap.rows) || [];
      var previousIdentity = A.me && A.me.player_id;
      A.me = window.StructsRef.primary(rows);
      if (previousIdentity !== (A.me && A.me.player_id)) loadBatchReports();
      A.names = {};
      rows.forEach(function (r) { if (r && r.player_id) A.names[str(r.player_id)] = window.StructsRef.playerName(r) || str(r.player_id); });
      A.rows = rows.filter(function (r) { return r && r.player_id && r.role !== 'primary'; })
        .sort(function (a, b) { return (num(a.index) || 0) - (num(b.index) || 0); });
      A.readAt = Date.now();
      loadGroups();
      return A.rows;
    });
  }
  function readProfiles() {
    return invoke('mcp_profiles_get').then(function (d) {
      var list = ((d && d.profiles) || []).filter(function (p) { return p && p.id; });
      list.sort(function (a, b) {
        var ia = BUILTIN_ORDER.indexOf(a.id), ib = BUILTIN_ORDER.indexOf(b.id);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      });
      A.profiles = list;
      A.byProfile = {};
      list.forEach(function (p) { A.byProfile[p.id] = p; });
      return list;
    }, function () { A.profiles = A.profiles || []; return A.profiles; });
  }
  function readAll() { return Promise.all([readRoster(), readProfiles()]); }

  // ── Behaviours: words, quotas, counts ───────────────────────────────────
  function behaviourOf(r) {
    var id = str(r.player_id);
    if (Object.prototype.hasOwnProperty.call(A.override, id)) return A.override[id] || ROLE_PROFILE[r.role] || str(r.role);
    return str(r.profile || r.behaviour || ROLE_PROFILE[r.role] || r.role);
  }
  function behWord(pid) {
    if (WORD[pid]) return WORD[pid];
    var p = A.byProfile[pid];
    var l = str(p ? (p.label || p.id) : pid);
    var i = l.indexOf(' — ');
    if (i > 0) l = l.slice(0, i);
    return l ? l.charAt(0).toUpperCase() + l.slice(1) : '—';
  }
  function quotaProfiles() {
    return A.profiles.filter(function (p) { return p.id !== FOUNDER; });
  }
  function weightOf(p) { var w = num(p && (p.replication_weight != null ? p.replication_weight : p.weight)); return w == null ? 1 : w; }
  function quotas(weights) {
    var list = quotaProfiles();
    var w = {};
    list.forEach(function (p) { w[p.id] = weights && weights[p.id] != null ? weights[p.id] : weightOf(p); });
    var sum = Object.keys(w).reduce(function (t, k) { return t + w[k]; }, 0);
    var q = {};
    Object.keys(w).forEach(function (k) { q[k] = sum > 0 ? 100 * w[k] / sum : 0; });
    return { q: q, w: w, sum: sum };
  }
  function counts(override) {
    var c = {};
    A.rows.forEach(function (r) {
      var id = str(r.player_id);
      var b = override && Object.prototype.hasOwnProperty.call(override, id) ? override[id] : behaviourOf(r);
      c[b] = (c[b] || 0) + 1;
    });
    return c;
  }
  // The behaviour Replicate picks next: the one furthest under its quota (B4:3 note 2).
  function nextPick(c, Q) {
    var total = A.rows.length, best = null, bestUnder = 0;
    quotaProfiles().forEach(function (p) {
      var under = Math.round((Q.q[p.id] || 0) / 100 * total) - (c[p.id] || 0);
      if (under > bestUnder) { best = p.id; bestUnder = under; }
    });
    return best ? { id: best, under: bestUnder } : null;
  }
  function runsOf(p) {
    if (!p) return '';
    if (p.runs) return str(p.runs);
    var c = p.capabilities || {};
    var out = ['Harvest'];
    if ((p.loadout || []).length) out.push('Build');
    if (c.raids) out.push('Raid', 'Patrol');
    if (c.auto_defends !== false) out.push('Defend');
    return out.join(SEP);
  }
  function buildOrder(p) {
    var seen = {}, order = [];
    ((p && p.loadout) || []).forEach(function (e) {
      var word = R() ? (R().word ? R().word(e.type_name) : null) : null;
      if (!word) { var t = R() && R().type(e.type_name); word = t ? t.word : str(e.type_name); }
      if (!(word in seen)) { seen[word] = 0; order.push(word); }
      seen[word] += Math.max(1, num(e.want) || 1);
    });
    return order.map(function (w) { return w + (seen[w] > 1 ? ' ×' + seen[w] : ''); }).join(', ');
  }

  // ── Replicant facts (B4:1: Power and Charge print only the exception) ───
  function chargeOf(r) {
    if (r.charge == null) return null;
    var S = V();
    return S && S.chargeLevel ? S.chargeLevel(Number(r.charge)) : Math.min(5, Number(r.charge));
  }
  function offline(r) {
    if (r.online === false || r.offline === true) return true;
    var cap = num(r.capacity), load = num(r.load);
    return cap != null && load != null && cap > 0 && load > cap;
  }
  function doingOf(r) {
    if (r.doing) return { words: str(r.doing), warn: r.doing_warn ? str(r.doing_warn) : null };
    if (r.err) return { words: 'read', warn: 'failed' };
    if (!r.planet_id) return { words: 'never explored', warn: null };
    if (r.mine_eta_s != null) return { words: 'Harvest' + SEP + 'mine', warn: null };
    if (r.refine_eta_s != null) return { words: 'Harvest' + SEP + 'refine', warn: null };
    return { words: 'idle', warn: null };
  }
  function isIdle(r) { return /^idle\b/.test(doingOf(r).words); }

  // ══ r24 5M · walls: one cell per player (V1's wall, M1 frames 1 and 5) ═══
  // A wall is 33 cells wide. Readiness counts four checks per planet; Force
  // reads each player's weakest hull. Dark is power, not HP: amber.
  var WALL_COLS = 33;
  var CHECK_WORDS = { online: 'Command Ship online', guarded: 'guarded', shut: 'window shut', charge: 'charge' };
  /* Readiness (M1:1, CANON Panel C r1): Command Ship online · guarded · window
   * shut (online and its fleet home) · the charge covers its own defender's
   * shot (`viz_wall` cell.ready: {cmd, home, guarded, charge, cost}, charge and
   * cost in the chain's charge units). → {pass, of: 4, checks:[{key, ok}]} or
   * null when nothing was read. A check that was not read never passes. */
  function readiness(f) {
    if (!f || f.cmd == null) return null;
    var online = f.cmd === 'online';
    // Absent is not 0 (Number(null) is 0): a charge or cost not read stays null.
    var charge = f.charge == null ? null : num(f.charge), cost = f.cost == null ? null : num(f.cost);
    var checks = [
      { key: 'online', ok: online },
      { key: 'guarded', ok: online && f.guarded === true },
      { key: 'shut', ok: online && f.home === true },
      { key: 'charge', ok: charge != null && cost != null ? charge >= cost : null },
    ];
    return { pass: checks.filter(function (c) { return c.ok === true; }).length, of: 4, checks: checks };
  }
  function cmdWord(state) {
    return state === 'online' ? 'Command Ship online' : state === 'offline' ? 'Command Ship offline'
      : state === 'building' ? 'Command Ship building' : 'Command Ship down';
  }
  /* What failed, in the room's words: `Command Ship unguarded`, `window open`. */
  function readinessGaps(f, r) {
    if (!r) return [];
    var out = [];
    if (f.cmd !== 'online') out.push(cmdWord(f.cmd));
    else {
      if (f.guarded !== true) out.push('Command Ship unguarded');
      if (f.home !== true) out.push('window open');
    }
    var ch = r.checks[3];
    if (ch.ok === false) out.push('charge ' + chargeWord(f.charge) + SEP + 'a shot needs ' + f.cost);
    return out;
  }
  function chargeWord(blocks) {
    var S = V();
    var n = num(blocks);
    return n == null ? '—' : String(S && S.chargeLevel ? S.chargeLevel(n) : Math.min(5, n));
  }
  /* The cell's Says: `2-4410, Vesk, 3 of 4: Command Ship online, unguarded,
   * window shut, charge 5, a shot needs 3.` */
  function readinessSays(planet, name, f) {
    var r = readiness(f);
    if (!r) return [planet, name].filter(Boolean).join(', ') + ': readiness not read.';
    var bits = [cmdWord(f.cmd)];
    if (f.cmd === 'online') bits.push(f.guarded === true ? 'guarded' : 'unguarded', f.home === true ? 'window shut' : 'window open');
    if (f.charge != null) bits.push('charge ' + chargeWord(f.charge));
    if (f.cost != null) bits.push('a shot needs ' + f.cost);
    return [planet, name].filter(Boolean).join(', ') + ', ' + r.pass + ' of 4: ' + bits.join(', ') + '.';
  }
  /* Force (M1:5): the weakest live hull's HP share on V1's five steps (full ·
   * ≥ ⅔ · ≥ ½ · ≥ ⅓ · less). A lost hull is not a hurt one. */
  function hullLevel(share) {
    if (share == null) return null;
    return share >= 1 ? 4 : share >= 2 / 3 ? 3 : share >= 0.5 ? 2 : share >= 1 / 3 ? 1 : 0;
  }
  var HULL_WORDS = ['less', '≥ ⅓', '≥ ½', '≥ ⅔', 'full'];
  /* One group's wall: a caption (name, count, its ⌘n key hint) over the cells,
   * one tab stop; ← → ↑ ↓ move by cell, Enter opens the cell's Dossier, the
   * readout row says the cell.
   *   o: {name, said, cells:[{id, level, dark, says}], cols?, cell?, gap?, key?, readout?, onOpen?, lead?} */
  function wallGroup(o) {
    var PK = window.PixelKit;
    var g = el('div', 'col v-wallg' + (o.lead ? ' lead' : ''));
    g.setAttribute('role', 'group');
    g.setAttribute('data-group', str(o.id || o.name));
    var cols = o.cols || WALL_COLS;
    g.setAttribute('data-cols', String(cols));
    var said = (o.said || o.name) + ', ' + fmt(o.cells.length) + (o.cells.length === 1 ? ' planet' : ' planets') + (o.suffix ? ', ' + o.suffix : '');
    g.setAttribute('aria-label', said);
    var cap = g.appendChild(el('span', 'xs v-wallcap'));
    put(cap, [el('span', 'lbl-s', o.name), ' ' + fmt(o.cells.length)]);
    if (o.key) {
      cap.appendChild(doc.createTextNode(' '));
      cap.appendChild(kbd('⌘' + o.key));
      g.setAttribute('aria-keyshortcuts', 'Meta+' + o.key);
    }
    if (o.tail) put(cap, [SEP, o.tail]);
    var at = -1;
    var art = null;
    function paint() {
      var cells = o.cells.map(function (c, i) { return { level: c.level, dark: !!c.dark, cursor: i === at }; });
      var node = PK ? PK.wall(doc, { cells: cells, cols: cols, cell: o.cell || 4, gap: o.gap == null ? 1 : o.gap }) : el('span', 'hint', fmt(o.cells.length));
      if (art) g.replaceChild(node, art); else g.appendChild(node);
      art = node;
    }
    paint();
    g.tabIndex = 0;
    function say() { if (o.readout && o.cells[at]) o.readout(o.cells[at].says || str(o.cells[at].id)); }
    g.addEventListener('keydown', function (e) {
      var k = e.key, n = o.cells.length, d = 0;
      if (!n) return;
      if (k === 'ArrowRight') d = 1; else if (k === 'ArrowLeft') d = -1; else if (k === 'ArrowDown') d = cols; else if (k === 'ArrowUp') d = -cols;
      if (d) {
        e.preventDefault();
        if (g.closest && g.closest('[dir="rtl"]') && (k === 'ArrowRight' || k === 'ArrowLeft')) d = -d;
        at = at < 0 ? 0 : Math.max(0, Math.min(n - 1, at + d));
        paint(); say();
        return;
      }
      if (k === 'Enter' && at >= 0) { e.preventDefault(); if (o.onOpen) o.onOpen(o.cells[at]); }
    });
    g.addEventListener('focus', function () { if (at < 0 && o.cells.length) { at = 0; paint(); say(); } });
    g.addEventListener('click', function (e) {
      var r = art && art.getBoundingClientRect ? art.getBoundingClientRect() : null;
      var step = 2 * ((o.cell || 4) + (o.gap == null ? 1 : o.gap));
      if (!r || !r.width) return;
      var i = Math.floor((e.clientY - r.top) / step) * cols + Math.floor((e.clientX - r.left) / step);
      if (i < 0 || i >= o.cells.length) return;
      at = i; paint(); say();
      if (o.onOpen) o.onOpen(o.cells[at]);
    });
    g.cursor = function () { return at; };
    return g;
  }
  /* The ⌘n control group named like a wall group (`Raiders` → 1), if any. */
  function keyFor(name) {
    var want = str(name).toLowerCase();
    for (var n = 1; n <= 9; n++) if (A.groups[n] && str(A.groups[n].name).toLowerCase() === want) return String(n);
    return null;
  }
  var BEH_GROUP = { raider: 'Raiders', productive: 'Productive', bait: 'Decoys', decoy: 'Decoys', founder: 'Founders' };
  /* The wall's groups (by behaviour, in B4's order), the primary first under his name. */
  function groupWord(key, me) { return key === 'primary' ? (me ? str(me.name || me.player_id) : 'You') : (BEH_GROUP[key] || behWord(key)); }

  // Force's wall beside the table (M1:5): read once a minute.
  var HW = { at: 0, wall: null, structs: null, pending: null };
  function readHullWall() {
    if (HW.pending) return HW.pending;
    if (HW.at && Date.now() - HW.at < 60000) return Promise.resolve(HW);
    var sc = window.StructsScope && window.StructsScope.feedArgs ? window.StructsScope.feedArgs() : {};
    HW.pending = Promise.all([
      invoke('viz_wall', { scope: sc.scope || 'armada', group_by: 'behaviour' }).then(null, function () { return null; }),
      invoke('mcp_armada_structs', { sort: 'hp_share', page: 0, page_size: 500 }).then(null, function () { return null; }),
    ]).then(function (r) { HW.wall = r[0]; HW.structs = r[1]; HW.at = Date.now(); HW.pending = null; return HW; });
    return HW.pending;
  }
  /* Each player's weakest live hull share from the weakest-first page: a
   * player the page never reached is full only when the page ended on a full
   * hull; otherwise not read. */
  function weakest() {
    var d = HW.structs, rows = (d && (Array.isArray(d) ? d : d.rows)) || [];
    var out = {}, hurt = 0, lost = 0;
    rows.forEach(function (s) {
      if (!s) return;
      if (s.state === 'destroyed') { lost++; return; }
      var max = num(s.hp_max), hp = num(s.hp);
      var share = max ? hp / max : 1;
      var o = str(s.owner);
      if (!(o in out) || share < out[o].share) out[o] = { share: share, row: s };
    });
    Object.keys(out).forEach(function (k) { if (out[k].share < 1) hurt++; });
    var total = num(d && d.total);
    var last = rows.length ? rows[rows.length - 1] : null;
    var lastFull = last && (!num(last.hp_max) || num(last.hp) >= num(last.hp_max));
    return { by: out, complete: total == null || total <= rows.length, lastFull: !!lastFull, hurt: hurt, lost: lost, total: total };
  }
  function drawHullWall(pnl) {
    pnl.textContent = '';
    var h = pnl.appendChild(el('div', 'pnl-h'));
    h.appendChild(el('h2', 't', 'Hulls by group' + SEP + 'weakest first'));
    var W = weakest();
    var sum = [];
    if (W.total != null) sum.push(fmt(W.total) + ' structs');
    sum.push(fmt(W.hurt) + ' hurt');
    h.appendChild(el('span', 'xs hint', sum.join(SEP)));
    var b = pnl.appendChild(el('div', 'pnl-b col'));
    var cellsBy = {};
    var order = [];
    var dark = {};
    (((HW.wall && HW.wall.cells) || [])).forEach(function (c) { if (c && c.dark) dark[str(c.id)] = true; });
    var all = (A.me ? [A.me] : []).concat(A.rows);
    all.forEach(function (r) {
      var id = str(r.player_id);
      var key = r === A.me ? 'primary' : behaviourOf(r);
      if (!cellsBy[key]) { cellsBy[key] = []; order.push(key); }
      var w = W.by[id];
      var lv = w ? hullLevel(w.share) : (W.complete ? null : (W.lastFull ? 4 : null));
      var says = str(r.name || id) + ', ' + id + ', ' + groupWord(key, A.me) + ': ' + (w ? 'weakest hull ' + str(w.row.type) + ' ' + str(w.row.id) + ', HP ' + w.row.hp + ' of ' + w.row.hp_max : (lv === 4 ? 'every hull full' : 'hulls not read'));
      cellsBy[key].push({ id: id, level: lv, dark: !!dark[id] || offline(r), says: says });
    });
    var ro = window.PixelKit ? window.PixelKit.readout(doc, { id: newId('hw') }) : null;
    order.forEach(function (key) {
      var name = groupWord(key, A.me);
      b.appendChild(wallGroup({ id: key, name: name, cells: cellsBy[key], key: key === 'primary' ? null : keyFor(name),
        readout: ro ? function (w) { ro.set({ values: [w] }); } : null,
        onOpen: function (c) { A.sel = c.id; drawTable(); openReplicant(c.id); } }));
    });
    if (window.PixelKit) {
      var PK = window.PixelKit;
      var items = [4, 3, 2, 1, 0].map(function (lv) { return { mark: PK.levelSwatch(doc, lv), word: HULL_WORDS[lv] }; });
      items.push({ mark: PK.darkSwatch(doc), word: 'dark' });
      b.appendChild(PK.legend(doc, { aria: 'Weakest hull', items: items }));
    }
    if (ro) b.appendChild(ro);
  }

  // ── Groups (local, per account) ─────────────────────────────────────────
  function groupKey() { return GROUP_KEY + str(A.me ? A.me.player_id : 'none'); }
  function loadGroups() {
    var s = store();
    var g = {};
    try { var d = JSON.parse((s && s.getItem(groupKey())) || 'null'); if (d && d.groups && typeof d.groups === 'object') g = d.groups; } catch (e) { g = {}; }
    A.groups = {};
    Object.keys(g).forEach(function (n) {
      if (!/^[1-9]$/.test(n) || !g[n] || !Array.isArray(g[n].ids)) return;
      A.groups[n] = { name: str(g[n].name || 'Group ' + n), ids: g[n].ids.map(str) };
    });
    return A.groups;
  }
  function saveGroups(n) {
    var s = store();
    if (!s) return;
    try {
      var saved = JSON.parse(s.getItem(groupKey()) || '{"v":1,"groups":{}}');
      if (A.groups[n]) saved.groups[n] = A.groups[n];
      else delete saved.groups[n];
      s.setItem(groupKey(), JSON.stringify(saved));
      loadGroups();
    } catch (e) { /* this browser keeps no groups */ }
  }
  function members(n) {
    var g = A.groups[n];
    if (!g) return [];
    var have = {};
    A.rows.forEach(function (r) { have[str(r.player_id)] = true; });
    return g.ids.filter(function (id) { return have[id]; });
  }
  function groupOf(id) {
    id = str(id);
    for (var n = 1; n <= 9; n++) if (A.groups[n] && A.groups[n].ids.indexOf(id) >= 0) return n;
    return null;
  }
  function checkedIds() { return Object.keys(A.checked).filter(function (k) { return A.checked[k]; }); }
  function recall(n) {
    n = String(n);
    if (!A.groups[n]) return false;
    var ids = members(n);
    A.checked = {};
    ids.forEach(function (id) { A.checked[id] = true; });
    A.active = n;
    A.anchor = null;
    announce(ids.length + ' selected, group ' + A.groups[n].name);
    if (A.tab === 'replicants') drawReplicants(true);
    else if (A.tab === 'groups') drawGroups();
    return true;
  }
  function save(n, name) {
    n = String(n);
    var ids = checkedIds();
    if (!ids.length || !/^[1-9]$/.test(n)) return false;
    var prev = A.groups[n];
    A.groups[n] = { name: str(name || (prev && prev.name) || 'Group ' + n), ids: ids };
    A.active = n;
    saveGroups(n);
    announce('⌘' + n + ' ' + A.groups[n].name + ' saved, ' + ids.length);
    redraw();
    return true;
  }
  function drop(n) {
    n = String(n);
    var g = A.groups[n];
    if (!g) return null;
    delete A.groups[n];
    if (A.active === n) A.active = null;
    saveGroups(n);
    redraw();
    return g;
  }
  function rename(n, name) {
    n = String(n);
    if (!A.groups[n] || !str(name).trim()) return false;
    A.groups[n].name = str(name).trim();
    saveGroups(n);
    redraw();
    return true;
  }
  function nextFree() { for (var n = 1; n <= 9; n++) if (!A.groups[n]) return String(n); return null; }

  // ── Small shared parts ──────────────────────────────────────────────────
  function announce(words) {
    if (!A.live) return;
    A.live.textContent = '';
    setTimeout(function () { if (A.live) A.live.textContent = words; }, 20);
  }
  // r24 K3: keycaps in words (Ticket.keycaps: `Cmd 1`, never ⌘1).
  function kbd(t) { var T = window.Ticket; return T && T.keycaps ? T.keycaps(t, { d: doc }) : el('kbd', 'kbd v-key', t); }
  /* A picker (B4: `View: All ▾`): a button.pick that opens a menu of menuitemradio. */
  function picker(label, items, value, onPick) {
    var wrap = el('span', 'arm-pk');
    var cur = items.filter(function (i) { return i.value === value; })[0] || items[0];
    var b = wrap.appendChild(btn('pick', label + ': ' + (cur.word || cur.label) + ' ▾'));
    b.setAttribute('aria-haspopup', 'menu');
    b.setAttribute('aria-expanded', 'false');
    var m = wrap.appendChild(el('div', 'menu hidden'));
    m.setAttribute('role', 'menu');
    m.setAttribute('aria-label', label);
    items.forEach(function (i) {
      var it = m.appendChild(btn(i.value === cur.value ? 'on' : null, i.label));
      it.setAttribute('role', 'menuitemradio');
      it.setAttribute('aria-checked', i.value === cur.value ? 'true' : 'false');
      it.setAttribute('data-value', i.value);
      it.addEventListener('click', function () { show(false); onPick(i.value); });
    });
    function show(on) {
      m.classList.toggle('hidden', !on);
      b.setAttribute('aria-expanded', on ? 'true' : 'false');
      if (on) { var s = m.querySelector('[aria-checked="true"]') || m.firstChild; if (s) s.focus(); }
    }
    b.addEventListener('click', function () { show(m.classList.contains('hidden')); });
    b.addEventListener('keydown', function (e) { if (e.key === 'ArrowDown') { e.preventDefault(); show(true); } });
    m.addEventListener('keydown', function (e) {
      var list = [].slice.call(m.querySelectorAll('[role=menuitemradio]'));
      var i = list.indexOf(e.target);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); e.stopPropagation();
        var j = (i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length;
        if (list[j]) list[j].focus();
      } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); show(false); b.focus(); }
    });
    return wrap;
  }
  function moreMenu(label, items) {
    var wrap = el('span', 'arm-pk');
    var b = wrap.appendChild(btn('door more', '⋯'));
    b.setAttribute('aria-haspopup', 'menu');
    b.setAttribute('aria-expanded', 'false');
    b.setAttribute('aria-label', label + ', more');
    var m = wrap.appendChild(el('div', 'menu hidden'));
    m.setAttribute('role', 'menu');
    m.setAttribute('aria-label', label);
    items.forEach(function (i) {
      var it = m.appendChild(btn(null, i.label));
      it.setAttribute('role', 'menuitem');
      it.addEventListener('click', function () { m.classList.add('hidden'); b.setAttribute('aria-expanded', 'false'); i.run(); });
    });
    b.addEventListener('click', function () {
      var on = m.classList.contains('hidden');
      m.classList.toggle('hidden', !on);
      b.setAttribute('aria-expanded', on ? 'true' : 'false');
      if (on && m.firstChild) m.firstChild.focus();
    });
    m.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); m.classList.add('hidden'); b.setAttribute('aria-expanded', 'false'); b.focus(); }
    });
    return wrap;
  }
  /* The Ticket's host and the result slot outlive a redraw of their tab (a result
   * line keeps its place and its focus while the rows under it re-read). */
  function slots(host) {
    if (A.slotTab !== A.tab || !A.tkHost) {
      A.slotTab = A.tab;
      A.tkHost = el('div', 'arm-tk');
      A.tkHost.setAttribute('data-ticket-host', '');
      A.resSlot = el('div', 'arm-res');
    }
    host.appendChild(A.tkHost);
    host.appendChild(A.resSlot);
  }
  function setTabLabel() {
    var t = doc.querySelector('#cmd-tabs [data-tab="replicants"]');
    if (t && A.rows) t.textContent = 'Replicants ' + fmt(A.rows.length);
  }

  // ══ Replicants (B4:1, B4:2) ═════════════════════════════════════════════
  function filtered() {
    var f = A.filter.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return A.rows.filter(function (r) {
      var id = str(r.player_id);
      if (A.view === 'idle' && !isIdle(r)) return false;
      if (A.view === 'offline' && !offline(r)) return false;
      if (A.view === 'checked' && !A.checked[id]) return false;
      if (A.beh !== 'any' && behaviourOf(r) !== A.beh) return false;
      if (!f.length) return true;
      var hay = [r.name, id, behWord(behaviourOf(r)), r.planet_id, r.fleet_id, doingOf(r).words].map(str).join(' ').toLowerCase();
      return f.every(function (w) { return hay.indexOf(w) >= 0; });
    });
  }
  function rowWords(r) {
    var ch = chargeOf(r);
    var d = doingOf(r);
    var out = [str(r.name || r.player_id), A.checked[str(r.player_id)] ? 'checked' : 'not checked', behWord(behaviourOf(r))];
    if (offline(r)) out.push('offline');
    if (ch != null && ch < 5) out.push('charge ' + ch + ' of 5');
    out.push(d.words.replace(/ · /g, ', ') + (d.warn ? ', ' + d.warn : ''));
    return out.join(', ');
  }

  function drawReplicants(keepFocus) {
    var host = A.body;
    if (!host) return;
    var focusRow = keepFocus && host.contains(doc.activeElement) && doc.activeElement.closest && doc.activeElement.closest('tr[data-id]');
    var focusTable = keepFocus && host.contains(doc.activeElement) && !!(doc.activeElement.closest && doc.activeElement.closest('table'));
    host.textContent = '';
    setTabLabel();
    var C = counts();

    // ⌘1–⌘9 group buttons, then + Group ›
    var gb = host.appendChild(el('div', 'btns arm-groups'));
    for (var n = 1; n <= 9; n++) (function (n) {
      var g = A.groups[n];
      if (!g) return;
      var b = gb.appendChild(btn('btn' + (A.active === String(n) ? ' on' : '')));
      b.setAttribute('data-group', n);
      b.setAttribute('aria-keyshortcuts', 'Meta+' + n);
      b.setAttribute('aria-pressed', A.active === String(n) ? 'true' : 'false');
      put(b, [kbd('⌘' + n), g.name + ' ' + fmt(members(n).length)]);
      b.addEventListener('click', function () { recall(n); });
    })(n);
    var addG = gb.appendChild(el('a', 'door', '+ Group ›'));
    addG.href = 'javascript:void(0)';
    addG.setAttribute('data-act', 'add-group');
    addG.addEventListener('click', function (e) {
      e.preventDefault();
      var free = nextFree();
      if (checkedIds().length && free) save(free);
      else { var Cm = command(); if (Cm && Cm.go) Cm.go('armada', 'groups'); }
    });

    var ids = checkedIds();
    if (ids.length) host.appendChild(selectionBar(ids));
    // The Ticket (B4:2) and the result line (B4:4) take main; Esc returns the roster.
    slots(host);
    showBatchReport();

    var wrap = host.appendChild(el('div', 'arm-roster col' + (A.ticket ? ' hidden' : '')));
    A.rosterWrap = wrap;
    var rx = wrap.appendChild(el('div', 'rowx'));
    rx.appendChild(picker('View', [{ value: 'all', label: 'All' }, { value: 'idle', label: 'Idle' }, { value: 'offline', label: 'Offline' }, { value: 'checked', label: 'Checked' }], A.view,
      function (v) { A.view = v; A.page = 0; drawReplicants(); }));
    var bitems = [{ value: 'any', label: 'Any' }].concat(quotaProfiles().map(function (p) { return { value: p.id, word: behWord(p.id), label: behWord(p.id) + ' ' + fmt(C[p.id] || 0) }; }));
    rx.appendChild(picker('Behaviour', bitems, A.beh, function (v) { A.beh = v; A.page = 0; drawReplicants(); }));
    var inp = rx.appendChild(el('input', 'inp grow'));
    inp.type = 'text';
    inp.value = A.filter;
    inp.placeholder = 'Filter ' + fmt(A.rows.length);
    inp.setAttribute('aria-label', 'Filter replicants by name, id, behaviour or planet, ' + fmt(A.rows.length));
    inp.setAttribute('data-filter', 'replicants');
    inp.addEventListener('input', function () {
      A.filter = inp.value; A.page = 0;
      clearTimeout(A.ft);
      A.ft = setTimeout(function () { drawTable(); }, 60);
    });
    var scope = wrap.appendChild(el('div', 'arm-scope-controls'));
    var summary = scope.appendChild(el('p', 'hint arm-selection-summary'));
    summary.setAttribute('role', 'status');
    var selectAll = scope.appendChild(btn('btn', 'Select all matching'));
    selectAll.setAttribute('data-act', 'select-matching');
    selectAll.addEventListener('click', function () {
      filtered().forEach(function (row) { A.checked[str(row.player_id)] = true; });
      A.active = null; drawReplicants();
    });
    var clear = scope.appendChild(btn('btn', 'Clear selection'));
    clear.setAttribute('data-act', 'clear-selection');
    clear.addEventListener('click', function () { A.checked = {}; A.active = null; drawReplicants(); });
    // Keep the hull overview available without dividing the roster's width.
    var details = wrap.appendChild(el('details', 'arm-hull-disclosure'));
    details.appendChild(el('summary', '', 'Hull readiness'));
    var wp = details.appendChild(el('div', 'pnl arm-wall'));
    wp.setAttribute('data-wall', 'hulls');
    drawHullWall(wp);
    readHullWall().then(function () { if (wp.isConnected) drawHullWall(wp); });
    A.tablePnl = wrap.appendChild(el('div', 'pnl grow arm-roster-table'));
    drawTable();
    // A result line or the selection bar arriving takes rows from the card: re-measure.
    if (A.ro) A.ro.disconnect();
    if (window.ResizeObserver) {
      A.ro = new window.ResizeObserver(function () { var t = A.tablePnl && A.tablePnl.querySelector('table'); if (t) measurePage(t); });
      A.ro.observe(A.tablePnl);
    }
    if (focusRow || focusTable) {
      var tr = A.tablePnl.querySelector('tr[tabindex="0"]');
      if (tr) tr.focus();
    }
  }

  function drawTable() {
    var pnl = A.tablePnl;
    if (!pnl) return;
    var hadFocus = pnl.contains(doc.activeElement);
    pnl.textContent = '';
    var list = filtered();
    var matched = {}; list.forEach(function (r) { matched[str(r.player_id)] = true; });
    var selected = checkedIds(), outside = selected.filter(function (id) { return !matched[id]; }).length;
    var summary = A.rosterWrap && A.rosterWrap.querySelector('.arm-selection-summary');
    if (summary) summary.textContent = fmt(list.length) + ' matching · ' + fmt(selected.length) + ' selected · ' + fmt(outside) + ' selected outside these filters';
    var selectAll = A.rosterWrap && A.rosterWrap.querySelector('[data-act="select-matching"]');
    if (selectAll) { selectAll.textContent = 'Select all ' + fmt(list.length) + ' matching'; selectAll.disabled = !list.length; }
    var clear = A.rosterWrap && A.rosterWrap.querySelector('[data-act="clear-selection"]');
    if (clear) clear.disabled = !selected.length;
    var size = A.pageSize;
    var pages = Math.max(1, Math.ceil(list.length / size));
    var selIx = -1;
    list.forEach(function (r, i) { if (str(r.player_id) === A.sel) selIx = i; });
    if (selIx < 0 && list.length) { selIx = Math.min(list.length - 1, A.page * size); A.sel = str(list[selIx].player_id); }
    if (selIx >= 0) A.page = Math.floor(selIx / size);
    A.page = Math.max(0, Math.min(pages - 1, A.page));
    var from = A.page * size, page = list.slice(from, from + size);

    var tableWrap = pnl.appendChild(el('div', 'energy-table-wrap'));
    tableWrap.tabIndex = 0; tableWrap.setAttribute('role', 'region'); tableWrap.setAttribute('aria-label', 'Replicant roster');
    var t = tableWrap.appendChild(el('table', 'tbl dense fit'));
    t.setAttribute('role', 'grid');
    t.setAttribute('aria-label', 'Replicants');
    t.setAttribute('aria-rowcount', String(list.length + 1));
    t.setAttribute('aria-multiselectable', 'true');
    var hr = t.appendChild(el('thead')).appendChild(el('tr'));
    hr.setAttribute('aria-rowindex', '1');
    var h0 = hr.appendChild(el('th', 'ckc'));
    h0.appendChild(el('span', 'sr', 'Select'));
    [['Replicant', 'arm-w168'], ['Behaviour', 'arm-w140'], ['Power', 'arm-w88'], ['Charge', 'arm-w100'], ['Doing', null]].forEach(function (h) {
      hr.appendChild(el('th', h[1], h[0]));
    });
    var tb = t.appendChild(el('tbody'));
    page.forEach(function (r, i) {
      var id = str(r.player_id);
      var tr = tb.appendChild(el('tr', id === A.sel ? 'sel' : null));
      tr.setAttribute('data-id', id);
      tr.setAttribute('aria-rowindex', String(from + i + 2));
      tr.setAttribute('aria-selected', id === A.sel ? 'true' : 'false');
      tr.tabIndex = id === A.sel ? 0 : -1;
      tr.setAttribute('aria-label', rowWords(r));
      var c0 = tr.appendChild(el('td', 'ckc'));
      var ck = c0.appendChild(btn('ck'));
      ck.setAttribute('role', 'checkbox');
      ck.setAttribute('aria-checked', A.checked[id] ? 'true' : 'false');
      ck.setAttribute('aria-label', 'Select ' + str(r.name || id));
      ck.tabIndex = -1;
      ck.addEventListener('click', function (e) { e.stopPropagation(); A.sel = id; toggle(id); });
      var c1 = tr.appendChild(el('td'));
      var a = c1.appendChild(el('a', 'ref'));
      a.href = 'javascript:void(0)';
      a.tabIndex = -1;
      put(a, [str(r.name || id) + SEP, el('span', 'id', id)]);
      a.addEventListener('click', function (e) { e.preventDefault(); A.sel = id; openReplicant(id); });
      tr.appendChild(el('td', null, behWord(behaviourOf(r))));
      var cp = tr.appendChild(el('td'));
      if (offline(r)) cp.appendChild(el('span', 'pill warn', 'Offline'));
      var ch = chargeOf(r);
      tr.appendChild(el('td', null, ch != null && ch < 5 ? ch + ' of 5' : ''));
      var d = doingOf(r);
      var cd = tr.appendChild(el('td'));
      put(cd, [d.words]);
      if (d.warn) put(cd, [SEP, el('span', 'warn', d.warn)]);
      tr.addEventListener('click', function () { select(id, false); });
    });
    var strip = pnl.appendChild(el('div', 'strip'));
    strip.appendChild(el('span', 'arm-range', list.length ? (fmt(from + 1) + '–' + fmt(from + page.length) + ' of ' + fmt(list.length)) : '0 of ' + fmt(A.rows.length)));
    var idle = A.rows.filter(isIdle).length;
    var ib = strip.appendChild(btn('lb'));
    ib.setAttribute('aria-keyshortcuts', '.');
    ib.setAttribute('data-act', 'idle');
    put(ib, ['Idle ' + fmt(idle) + ' ', kbd('.')]);
    ib.addEventListener('click', function () { nextIdle(true); });
    var previous = strip.appendChild(btn('btn', 'Previous'));
    previous.disabled = A.page === 0;
    previous.setAttribute('data-page', 'previous');
    var next = strip.appendChild(btn('btn', 'Next'));
    next.disabled = A.page >= pages - 1;
    next.setAttribute('data-page', 'next');
    function pageTo(index) { A.page = index; A.sel = list[index * A.pageSize] ? str(list[index * A.pageSize].player_id) : null; drawTable(); }
    previous.addEventListener('click', function () { pageTo(A.page - 1); });
    next.addEventListener('click', function () { pageTo(A.page + 1); });
    var label = strip.appendChild(el('label', 'arm-page-size', 'Rows '));
    var sizeSelect = label.appendChild(el('select'));
    [12, 24, 48].forEach(function (n) { var option = sizeSelect.appendChild(el('option', '', n)); option.value = n; option.selected = n === A.pageSize; });
    sizeSelect.addEventListener('change', function () { A.pageSize = Number(sizeSelect.value); pageTo(0); });
    t.addEventListener('keydown', onGridKey);
    if (hadFocus) { var f = t.querySelector('tr[tabindex="0"]'); if (f) f.focus(); }
    measurePage(t);
  }
  // A page is what the card holds (B4:1: 12 rows of 412); measured once where there is layout.
  // Re-measured on every draw: a selection bar or a result line takes rows from the card.
  function measurePage(t) {
    if (A.measuring || doc.documentElement.classList.contains('command-desktop')) return;
    var tr = t.querySelector('tbody tr');
    var h = tr && tr.offsetHeight;
    var room = A.tablePnl && A.tablePnl.clientHeight;
    if (!h || !room) return;
    var head = t.querySelector('thead').offsetHeight || h;
    var strip = A.tablePnl.querySelector('.strip');
    var n = Math.max(5, Math.floor((room - head - (strip ? strip.offsetHeight : h)) / h));
    if (n !== A.pageSize) { A.pageSize = n; A.measuring = true; try { drawTable(); } finally { A.measuring = false; } }
  }
  function toggle(id) {
    A.checked[id] = !A.checked[id];
    if (!A.checked[id]) delete A.checked[id];
    A.anchor = id;
    A.active = null;
    drawReplicants(true);
  }
  function select(id, open) {
    A.sel = id;
    drawTable();
    var tr = A.tablePnl && A.tablePnl.querySelector('tr[data-id="' + cssId(id) + '"]');
    if (tr) tr.focus();
    if (open) openReplicant(id);
  }
  function cssId(id) { return str(id).replace(/[^0-9A-Za-z_-]/g, ''); }
  function openReplicant(id) { var C = command(); if (C && C.openDossier) C.openDossier('replicant', id); }
  function nextIdle(open) {
    var list = A.rows;
    var at = -1;
    list.forEach(function (r, i) { if (str(r.player_id) === A.sel) at = i; });
    for (var k = 1; k <= list.length; k++) {
      var r = list[(at + k) % list.length];
      if (r && isIdle(r)) {
        if (A.view !== 'all' && A.view !== 'idle') A.view = 'all';
        A.filter = ''; A.beh = 'any';
        var id = str(r.player_id);
        A.sel = id;
        drawReplicants();
        var tr = A.tablePnl.querySelector('tr[data-id="' + cssId(id) + '"]');
        if (tr) tr.focus();
        if (open) openReplicant(id);
        return id;
      }
    }
    return null;
  }
  function onGridKey(e) {
    var list = filtered();
    if (!list.length) return;
    var ix = 0;
    list.forEach(function (r, i) { if (str(r.player_id) === A.sel) ix = i; });
    var key = e.key;
    var meta = e.metaKey || e.ctrlKey;
    var go = function (j, extend) {
      j = Math.max(0, Math.min(list.length - 1, j));
      var to = str(list[j].player_id);
      if (extend) {
        // Shift: a range from the anchor (B4:1 AX: Shift range).
        var a = A.anchor != null ? A.anchor : A.sel;
        var ai = 0;
        list.forEach(function (r, i) { if (str(r.player_id) === a) ai = i; });
        A.anchor = a;
        var lo = Math.min(ai, j), hi = Math.max(ai, j);
        for (var i = lo; i <= hi; i++) A.checked[str(list[i].player_id)] = true;
        A.active = null;
        A.sel = to;
        drawReplicants(true);
        return;
      }
      A.sel = to;
      drawTable();
    };
    if (key === 'ArrowDown') { e.preventDefault(); go(ix + 1, e.shiftKey); }
    else if (key === 'ArrowUp') { e.preventDefault(); go(ix - 1, e.shiftKey); }
    else if (key === 'PageDown') { e.preventDefault(); go(ix + A.pageSize, false); }
    else if (key === 'PageUp') { e.preventDefault(); go(ix - A.pageSize, false); }
    else if (key === 'Home') { e.preventDefault(); go(0, false); }
    else if (key === 'End') { e.preventDefault(); go(list.length - 1, false); }
    else if (key === ' ' || key === 'Spacebar') { e.preventDefault(); toggle(A.sel); }
    else if (key === 'Enter' && !meta) { e.preventDefault(); openReplicant(A.sel); }
    else if (meta && !e.altKey && String(key).toLowerCase() === 'a') {
      e.preventDefault();
      list.forEach(function (r) { A.checked[str(r.player_id)] = true; });
      A.active = null;
      announce(list.length + ' selected');
      drawReplicants(true);
    } else if (key === '.' && !meta && !e.altKey) { e.preventDefault(); nextIdle(true); }
  }

  // The selection bar (B4:2): `142 selected ⌘1 Raiders · Set behaviour ▸ · ⋯`.
  function selectionBar(ids) {
    var row = el('div', 'row sel mine arm-selbar');
    row.appendChild(el('span', 'pill fill-you', fmt(ids.length) + ' selected'));
    if (A.active && A.groups[A.active]) {
      row.appendChild(kbd('⌘' + A.active));
      row.appendChild(el('span', null, A.groups[A.active].name));
    }
    row.appendChild(el('span', 'grow'));
    var sb = row.appendChild(btn('btn'));
    sb.setAttribute('data-act', 'set_behaviour');
    sb.setAttribute('aria-expanded', A.ticket ? 'true' : 'false');
    put(sb, [verbLabel('set_behaviour') + ' ', el('span', 'opn', '▸')]);
    sb.addEventListener('click', function () { setBehaviour(); });
    var g = A.active && A.groups[A.active] ? A.active : null;
    var items = [];
    if (!g) {
      var free = nextFree();
      if (free) items.push({ label: 'Save as ⌘' + free, run: function () { save(free); } });
    } else {
      items.push({ label: 'Rename ⌘' + g, run: function () { renameInline(g); } });
      items.push({ label: 'Drop ⌘' + g, run: function () { dropWithUndo(g); } });
    }
    items.push({ label: 'Clear selection', run: function () { A.checked = {}; A.active = null; drawReplicants(); } });
    row.appendChild(moreMenu(g ? '⌘' + g + ' ' + A.groups[g].name : fmt(ids.length) + ' selected', items));
    return row;
  }
  function verbLabel(key) { var S = V(); return S && S.VERBS[key] ? S.VERBS[key].label : key; }
  function renameInline(n) {
    var bar = A.body && A.body.querySelector('.arm-selbar');
    if (!bar) return;
    var f = el('input', 'inp');
    f.type = 'text';
    f.value = A.groups[n].name;
    f.setAttribute('aria-label', 'Rename ⌘' + n);
    bar.insertBefore(f, bar.querySelector('.grow'));
    f.focus();
    f.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); rename(n, f.value); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); redraw(); }
    });
  }
  // Drop ⌘n is plain and local: its result line ends `· Undo` (B4:4 note, §5b Group).
  function dropWithUndo(n) {
    var g = drop(n);
    if (!g || !TK() || !TK().localLine) return;
    var res = {
      act: 'drop', about: 'drop ⌘' + n + ' ' + g.name,
      words: ['Dropped ⌘' + n + ' ' + g.name],
      undo: function () {
        A.groups[n] = g; saveGroups(n); redraw();
        return { words: ['Dropped ⌘' + n + ' ' + g.name + SEP + 'undone'], redo: function () { drop(n); return { words: ['Dropped ⌘' + n + ' ' + g.name], undo: res.undo }; } };
      },
    };
    TK().localLine(A.resSlot || A.body, res);
  }

  // ── Set behaviour (B4:2 → B4:4; DESIGN §8c Behaviours) ──────────────────
  function setBehaviour(ids) {
    var T = TK();
    if (!T || !T.local) return null;
    ids = (ids && ids.length ? ids : checkedIds()).map(str);
    if (!ids.length || !quotaProfiles().length) return null;
    if (A.tab !== 'replicants' || !A.tkHost) {
      A.pendingSet = ids;
      var Cg = command();
      if (Cg && Cg.go && A.opts && A.opts.command) Cg.go('armada', 'replicants'); else if (A.host) render(A.host, 'replicants', A.opts);
      return null;
    }
    var groupN = A.active && A.groups[A.active] ? A.active : null;
    var C = counts();
    var Q = quotas();
    var nxt = nextPick(C, Q);
    var from = {};
    ids.forEach(function (id) { var r = rowOf(id); if (r) from[id] = behaviourOf(r); });
    var fromCount = {};
    Object.keys(from).forEach(function (id) { fromCount[from[id]] = (fromCount[from[id]] || 0) + 1; });
    var dominant = Object.keys(fromCount).sort(function (a, b) { return fromCount[b] - fromCount[a]; })[0];
    var opts = quotaProfiles().map(function (p) { return p.id; });
    var to = nxt && nxt.id !== dominant ? nxt.id : (opts.filter(function (x) { return x !== dominant; })[0] || opts[0]);
    var F = { ids: ids, to: to, follow: true, group: groupN };
    var subject = groupN ? '⌘' + groupN + ' ' + A.groups[groupN].name : fmt(ids.length) + ' selected';

    function moved() {
      // What the quotas become when they follow (B4:2 note 2): each source behaviour
      // hands the target the share of its quota its moved members held.
      var w = Object.assign({}, Q.w);
      var all = counts();
      Object.keys(fromCount).forEach(function (b) {
        if (b === F.to || w[b] == null) return;
        var share = all[b] ? fromCount[b] / all[b] : 0;
        var give = w[b] * share;
        w[b] -= give;
        w[F.to] = (w[F.to] || 0) + give;
      });
      return w;
    }
    function quotaWords() {
      var after = quotas(moved()).q;
      var parts = ['Quotas follow'];
      Object.keys(fromCount).concat([F.to]).filter(function (b, i, a) { return a.indexOf(b) === i && Q.q[b] != null; }).forEach(function (b) {
        if (Math.round(Q.q[b]) === Math.round(after[b])) return;
        parts.push(SEP + behWord(b) + ' ', el('span', 'val', arrow(Math.round(Q.q[b]), Math.round(after[b]) + '%')));
      });
      return parts;
    }
    function fields(box, t) {
      // Replicants: who the act is for (a group, or the checked rows).
      var f1 = box.appendChild(el('div', 'fld'));
      var l1 = f1.appendChild(el('label', null, 'Replicants'));
      l1.id = newId('rep');
      var pk = f1.appendChild(btn('pick'));
      var v1 = el('span', null, subject + SEP + fmt(ids.length) + (groupN ? ' of ' + fmt(members(groupN).length) : ''));
      v1.id = newId('repv');
      put(pk, [v1, ' ▾']);
      pk.setAttribute('aria-expanded', 'false');
      pk.setAttribute('aria-labelledby', l1.id + ' ' + v1.id);
      var targets = f1.appendChild(el('div', 'energy-table-wrap arm-captured-targets'));
      targets.hidden = true;
      targets.tabIndex = 0; targets.setAttribute('role', 'region'); targets.setAttribute('aria-label', 'Captured Replicants');
      var table = targets.appendChild(el('table', 'workspace-table'));
      var head = table.appendChild(el('thead')).appendChild(el('tr'));
      ['Replicant', 'Current Behaviour'].forEach(function (label) { head.appendChild(el('th', '', label)).scope = 'col'; });
      var tbody = table.appendChild(el('tbody'));
      ids.forEach(function (id) { var row = tbody.appendChild(el('tr')); row.appendChild(el('td', '', (A.names[id] || id) + SEP + id)); row.appendChild(el('td', '', behWord(from[id]))); });
      pk.addEventListener('click', function () { targets.hidden = !targets.hidden; pk.setAttribute('aria-expanded', String(!targets.hidden)); });
      // To: one radio per behaviour, each with its count (B4:2 note 3).
      var f2 = box.appendChild(el('div', 'fld'));
      var l2 = f2.appendChild(el('label', null, 'To'));
      l2.id = newId('to');
      var seg = f2.appendChild(el('div', 'seg sm'));
      seg.setAttribute('role', 'radiogroup');
      seg.setAttribute('aria-labelledby', l2.id);
      if (t.effectEl) seg.setAttribute('aria-describedby', t.effectEl.id);
      // Quotas follow (.ck) and the target's meter.
      var qrow = box.appendChild(el('span', 'rowx arm-qf'));
      var ck = qrow.appendChild(btn('ck'));
      ck.setAttribute('role', 'checkbox');
      ck.setAttribute('aria-label', 'Quotas follow');
      var qw = qrow.appendChild(el('span', 'xs'));
      var meter = box.appendChild(el('div', 'meter'));
      function paint() {
        seg.textContent = '';
        opts.forEach(function (pid) {
          var on = pid === F.to;
          var n = C[pid] || 0;
          var moving = ids.filter(function (id) { return from[id] !== pid; }).length;
          var b = seg.appendChild(btn(null, behWord(pid) + SEP + (on ? arrow(fmt(n), fmt(n + moving)) : fmt(n))));
          b.setAttribute('role', 'radio');
          b.setAttribute('aria-checked', on ? 'true' : 'false');
          b.setAttribute('data-value', pid);
          b.tabIndex = on ? 0 : -1;
          b.addEventListener('click', function () { choose(pid, true); });
        });
        ck.setAttribute('aria-checked', F.follow ? 'true' : 'false');
        qw.textContent = '';
        put(qw, quotaWords());
        meter.textContent = '';
        var after = C[F.to] || 0;
        after += ids.filter(function (id) { return from[id] !== F.to; }).length;
        var qa = F.follow ? quotas(moved()).q[F.to] : Q.q[F.to];
        var lab = meter.appendChild(el('div', 'lab'));
        lab.appendChild(el('span', null, behWord(F.to) + ' ' + fmt(after) + ' of ' + fmt(A.rows.length) + SEP + pct(after, A.rows.length) + '%'));
        lab.appendChild(el('span', null, 'quota ' + Math.round(qa || 0) + '%'));
        var bar = meter.appendChild(el('div', 'bar'));
        bar.appendChild(el('i')).style.width = pct(after, A.rows.length) + '%';
        bar.appendChild(el('b')).style.left = Math.round(qa || 0) + '%';
      }
      function choose(pid, focus) {
        F.to = pid;
        paint();
        if (focus) { var r = seg.querySelector('[aria-checked="true"]'); if (r) r.focus(); }
        t.update();
      }
      seg.addEventListener('keydown', function (e) {
        var i = opts.indexOf(F.to);
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); choose(opts[(i + 1) % opts.length], true); }
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); choose(opts[(i - 1 + opts.length) % opts.length], true); }
      });
      ck.addEventListener('click', function () { F.follow = !F.follow; paint(); t.update(); });
      paint();
    }
    function preview() {
      var moving = ids.filter(function (id) { return from[id] !== F.to; });
      var plan = ['Set ' + fmt(moving.length || ids.length) + ' to ' + behWord(F.to)];
      // Only the rows the preview returns: what it cannot price stays in its `gaps`,
      // never drawn (P3-R armada.rs). The plan fills only on a Net that does not fall.
      var base = function (pv) {
        pv = pv || {};
        var effect = Array.isArray(pv.effect) ? pv.effect.filter(function (e) { return e && e.label; }) : [];
        var net = pv.net || null;
        var tail = null;
        if (net && net.from != null && net.to != null) tail = [str(net.label || 'Net') + ' ', { val: arrow(str(net.from), str(net.to)) }];
        var plain = pv.plain != null ? !!pv.plain : !(net && net.from != null && !net.falls && !(num(net.delta) < 0));
        return { effect: effect, plan: plan, tail: tail, plain: plain, signs: 'none', raw: pv };
      };
      return invoke('mcp_behaviour_preview', { ids: ids, behaviour: F.to }).then(base, function () { return base(null); });
    }
    var attempted = false;
    function apply() {
      if (attempted) return Promise.reject(new Error('This review was already attempted. Close it and inspect the batch outcomes before starting a new review.'));
      attempted = true;
      var moving = ids.filter(function (id) { return from[id] !== F.to; });
      var prevWeights = Object.assign({}, Q.w);
      var nextWeights = F.follow ? moved() : null;
      var prevOf = {};
      moving.forEach(function (id) { prevOf[id] = Object.prototype.hasOwnProperty.call(A.override, id) ? A.override[id] : (rowOf(id) && rowOf(id).profile) || null; });
      var follow = F.follow, to = F.to, n = moving.length;
      var words = 'Set ' + fmt(n) + ' to ' + behWord(to) + (follow ? SEP + 'quotas follow' : '');
      var inverseBlocked = false;
      function doSet(target, weights) {
        if (inverseBlocked) return Promise.reject(new Error('An earlier attempt has unconfirmed outcomes. Inspect the batch report before a new review.'));
        return assignAll(moving, target).then(function () { return weights ? setWeights(weights, A.batchReport) : null; }).catch(function (error) { inverseBlocked = true; throw error; });
      }
      function undo() {
        return doSet(prevOf, nextWeights ? prevWeights : null).then(function () {
          redraw();
          return { words: [words + SEP + 'undone'], redo: redo };
        });
      }
      function redo() {
        return doSet(to, nextWeights).then(function () { redraw(); return { words: [words], undo: undo }; });
      }
      return doSet(to, nextWeights).then(function () {
        announce(words);
        return { words: [words], about: words.split(SEP)[0], undo: undo };
      });
    }
    A.ticketOpening = true;
    return T.local(A.tkHost, {
      act: 'set_behaviour', grid: true,
      title: verbLabel('set_behaviour') + SEP + subject,
      as: A.me ? { name: str(A.me.name || A.me.player_id), id: str(A.me.player_id) } : null,
      fields: fields, preview: preview, apply: apply,
      slot: function () { return A.resSlot; },
      onOpen: function (t) {
        A.ticket = t;
        if (A.rosterWrap) A.rosterWrap.classList.add('hidden');
        var sb = A.body && A.body.querySelector('[data-act="set_behaviour"]');
        if (sb) sb.setAttribute('aria-expanded', 'true');
      },
      onClose: function (why) {
        A.ticket = null;
        if (why === 'replaced') return;
        drawReplicants();
        if (why === 'cancel') { var tr = A.tablePnl && A.tablePnl.querySelector('tr[tabindex="0"]'); if (tr) tr.focus(); }
      },
      onResult: function (line) { if (A.resSlot && line && !A.resSlot.contains(line)) A.resSlot.appendChild(line); try { line.focus(); } catch (e) { /* fine */ } },
    }).then(function (t) { A.ticketOpening = false; return t; });
  }
  function rowOf(id) { id = str(id); return A.rows.filter(function (r) { return str(r.player_id) === id; })[0] || null; }
  // Each replicant points at its behaviour (local: `profile assign`, signs nothing).
  function showBatchReport() {
    if (!A.body || A.tab !== 'replicants') return;
    var old = A.body.querySelector('.arm-batch-report'); if (old) old.remove();
    if (!A.batchReport) {
      if (A.batchStorageError) {
        var notice = A.body.appendChild(el('div', 'arm-batch-report'));
        notice.appendChild(el('p', 'hint arm-report-storage-error', 'Saved batch reports unavailable: ' + A.batchStorageError));
        var retry = notice.appendChild(btn('btn', 'Retry saved reports'));
        retry.addEventListener('click', function () { loadBatchReports(); showBatchReport(); });
      }
      return;
    }
    var report = A.batchReportView || A.batchReport;
    var panel = el('details', 'arm-batch-report');
    panel.open = !!report.expanded;
    panel.addEventListener('toggle', function () { report.expanded = panel.open; });
    var confirmed = report.rows.filter(function (r) { return r.state === 'Confirmed'; }).length;
    var unknown = report.rows.filter(function (r) { return r.state === 'Unconfirmed'; }).length;
    var pending = report.rows.length - confirmed - unknown;
    panel.appendChild(el('summary', '', (report === A.batchReport ? 'Last Behaviour batch · ' : 'Earlier Behaviour batch · ') + confirmed + ' confirmed · ' + unknown + ' unconfirmed · ' + pending + ' not attempted'));
    panel.appendChild(el('p', 'hint', 'Captured ' + new Date(report.at).toLocaleString() + '. Unconfirmed responses do not prove that the change failed. Inspect the current configuration before another attempt. The last 10 batches are saved on this device for this player. Saved reports never rerun requests.'));
    if (A.batchStorageError) panel.appendChild(el('p', 'hint arm-report-storage-error', 'Report storage unavailable: ' + A.batchStorageError + '. Keep this window open or copy the report JSON.'));
    var controls = panel.appendChild(el('div', 'arm-report-controls'));
    if (A.batchHistory.length > 1) {
      var historyLabel = controls.appendChild(el('label', '', 'Recent batches · this player'));
      var history = historyLabel.appendChild(el('select', 'arm-report-history'));
      A.batchHistory.forEach(function (item, index) {
        var option = history.appendChild(el('option', '', new Date(item.at).toLocaleString() + ' · ' + item.rows.length + ' Replicants' + (item === A.batchReport ? ' · latest' : '')));
        option.value = String(index); option.selected = item === report;
      });
      history.addEventListener('change', function () {
        A.batchReportView = A.batchHistory[Number(history.value)];
        A.batchReportView.expanded = true;
        showBatchReport();
        var current = A.body.querySelector('.arm-report-history'); if (current) current.focus();
      });
    }
    var searchLabel = controls.appendChild(el('label', '', 'Find in this batch'));
    var search = searchLabel.appendChild(el('input'));
    search.type = 'search'; search.placeholder = 'Replicant, Behaviour, or response';
    search.value = report.query || '';
    var verify = controls.appendChild(btn('btn arm-report-verify', report.checking ? 'Checking…' : 'Check current configuration'));
    verify.disabled = !!report.checking;
    verify.addEventListener('click', function () { checkBatchConfiguration(report); });
    var copy = controls.appendChild(btn('btn', 'Copy report JSON'));
    var status = controls.appendChild(el('span', 'hint'));
    status.setAttribute('role', 'status');
    copy.addEventListener('click', function () {
      var snapshot = { format: 'structs-behaviour-batch-v1', exported_at: new Date().toISOString(), captured_at: new Date(report.at).toISOString(),
        operator: report.operator || null, configuration_checked_at: report.checkedAt || null, configuration_check_error: report.checkError || null, assignments: report.rows, quota_updates: report.weights || [] };
      var text = JSON.stringify(snapshot, null, 2);
      copy.disabled = true; status.textContent = 'Copying…';
      Promise.resolve().then(function () {
        if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error('Clipboard unavailable');
        return navigator.clipboard.writeText(text);
      }).then(function () { status.textContent = 'Report copied'; }, function (error) {
        status.textContent = 'Could not copy report: ' + str(error && error.message || error);
      }).then(function () { copy.disabled = false; });
    });
    if (report.checkError) panel.appendChild(el('p', 'hint arm-check-status', 'Configuration check unavailable: ' + report.checkError + (report.checkedAt ? '. Showing the previous check.' : '')));
    if (report.checkedAt) panel.appendChild(el('p', 'hint arm-check-status', 'Configuration read ' + new Date(report.checkedAt).toLocaleString() + '. Current values do not establish what happened during the original attempt.'));
    var count = panel.appendChild(el('p', 'hint arm-report-count'));
    count.setAttribute('role', 'status');
    var wrap = panel.appendChild(el('div', 'energy-table-wrap'));
    wrap.tabIndex = 0; wrap.setAttribute('role', 'region'); wrap.setAttribute('aria-label', 'Behaviour batch outcomes');
    var table = wrap.appendChild(el('table', 'workspace-table'));
    var head = table.appendChild(el('thead')).appendChild(el('tr'));
    ['Replicant', 'Requested Behaviour', 'Outcome', 'Detail', 'Current configuration', ''].forEach(function (word) { head.appendChild(el('th', '', word)).scope = 'col'; });
    var filterLabel = el('label', 'arm-outcome-filter');
    var filter = filterLabel.appendChild(el('input')); filter.type = 'checkbox'; filter.checked = report.needsReview == null ? unknown > 0 : report.needsReview;
    filterLabel.appendChild(doc.createTextNode(' Needs review only'));
    panel.insertBefore(filterLabel, wrap);
    var body = table.appendChild(el('tbody'));
    report.rows.forEach(function (r) {
      var row = body.appendChild(el('tr')); row.setAttribute('data-batch-player', r.id);
      row.appendChild(el('td', '', r.name + SEP + r.id));
      row.setAttribute('data-outcome', r.state); row.hidden = filter.checked && r.state === 'Confirmed';
      row.appendChild(el('td', '', r.label)); row.appendChild(el('td', '', r.state)); row.appendChild(el('td', '', r.error || '—'));
      var observed = row.appendChild(el('td', 'arm-current-config'));
      observed.appendChild(el('div', '', r.observed ? r.observed.label : 'Not checked'));
      if (r.observed) {
        observed.setAttribute('data-comparison', r.observed.comparison);
        observed.appendChild(el('small', 'hint', r.observed.comparison));
      }
      var inspect = row.appendChild(el('td')).appendChild(btn('btn', 'Inspect'));
      inspect.addEventListener('click', function () { openReplicant(r.id); });
      if (r.requestId && window.Orders && window.Orders.findActivity) {
        var trace = row.lastChild.appendChild(btn('btn', 'Activity'));
        trace.addEventListener('click', function () { window.Orders.findActivity(r.requestId); });
      }
    });
    function applyReportFilter() {
      var query = search.value.trim().toLowerCase();
      var words = query.split(/\s+/).filter(Boolean), shown = 0;
      Array.prototype.forEach.call(body.children, function (row, index) {
        var result = report.rows[index];
        var hay = [result.id, result.name, result.target, result.label, result.state, result.error, result.observed && result.observed.label, result.observed && result.observed.comparison].join(' ').toLowerCase();
        var needsReview = result.state !== 'Confirmed' || (result.observed && result.observed.comparison !== 'Matches request');
        row.hidden = (filter.checked && !needsReview) || !words.every(function (word) { return hay.indexOf(word) >= 0; });
        if (!row.hidden) shown++;
      });
      report.query = search.value; report.needsReview = filter.checked;
      count.textContent = shown + ' of ' + report.rows.length + ' Replicants shown';
    }
    filter.addEventListener('change', applyReportFilter);
    search.addEventListener('input', applyReportFilter);
    applyReportFilter();
    if (report.weights) {
      panel.appendChild(el('h3', '', 'Quota updates'));
      report.weights.forEach(function (r) {
        var quota = panel.appendChild(el('p', 'arm-quota-outcome', behWord(r.id) + SEP + r.value + SEP + r.state + (r.error ? SEP + r.error : '') + (r.observed ? SEP + 'Now ' + r.observed.label + SEP + r.observed.comparison : '')));
        if (r.requestId && window.Orders && window.Orders.findActivity) {
          var trace = quota.appendChild(btn('btn', 'Activity'));
          trace.addEventListener('click', function () { window.Orders.findActivity(r.requestId); });
        }
      });
    } else panel.appendChild(el('p', 'hint', 'No quota updates were attempted.'));
    if (A.resSlot && A.resSlot.parentNode === A.body) A.resSlot.after(panel); else A.body.appendChild(panel);
  }
  function checkBatchConfiguration(report) {
    if (report.checking) return;
    report.checking = true; report.checkError = null;
    showBatchReport();
    function active() { return A.batchHistory.indexOf(report) >= 0 && report.operator === (A.me && A.me.player_id); }
    return invoke('mcp_profiles_get').then(function (data) {
      if (!active()) return;
      if (!data || !Array.isArray(data.assignments) || !Array.isArray(data.profiles)) throw new Error('Current assignment data was not returned.');
      var assignments = {};
      data.assignments.forEach(function (item) { if (item && item.player_id) assignments[item.player_id] = item; });
      report.rows.forEach(function (row) {
        var item = assignments[row.id];
        if (!item || !Object.prototype.hasOwnProperty.call(item, 'profile')) {
          row.observed = {label:'Unavailable', comparison:'No assignment returned'}; return;
        }
        var profile = item.profile || null;
        row.observed = {profile:profile, role:item.role || null, label:profile ? behWord(profile) : 'Role default',
          comparison:profile === row.target ? 'Matches request' : 'Different now'};
      });
      (report.weights || []).forEach(function (row) {
        var profile = data.profiles.find(function (item) { return item.id === row.id; });
        var value = profile && profile.replication_weight;
        row.observed = typeof value === 'number' && isFinite(value)
          ? {value:value, label:str(value), comparison:Math.abs(value-row.value)<1e-9 ? 'Matches request' : 'Different now'}
          : {label:'Unavailable',comparison:'No weight returned'};
      });
      report.checkedAt = Date.now();
    }).catch(function (error) {
      if (active()) report.checkError = str(error && error.message || error);
    }).then(function () {
      report.checking = false;
      saveBatchReport(report);
      if (active()) showBatchReport();
    });
  }

  function assignAll(ids, target) {
    var report = A.batchReport = { id: requestId(), at: Date.now(), operator: A.me && A.me.player_id || null, rows: ids.map(function (id) {
      var to = typeof target === 'object' && target ? target[id] : target;
      return { id: id, name: A.names[id] || id, target: to || null, label: to ? behWord(to) : 'Role default', state: 'Not attempted' };
    }) };
    A.batchHistory.unshift(report);
    A.batchHistory = A.batchHistory.slice(0, 10);
    A.batchReportView = null;
    saveBatchReport(report);
    var i = 0;
    function next() {
      if (i >= report.rows.length) { showBatchReport(); return Promise.resolve(); }
      var chunk = report.rows.slice(i, i + 24); i += 24;
      chunk.forEach(function (r) { r.requestId = requestId(); r.requestedAt = Date.now(); r.state = 'Unconfirmed'; });
      saveBatchReport(report);
      return Promise.all(chunk.map(function (r) {
        return invoke('mcp_config_set', { domain: 'profile', payload: { action: 'assign', id: str(r.target || ''), player: r.id, request_id: r.requestId } }).then(function (response) {
          r.activity = response && response.activity || null; r.respondedAt = Date.now();
          A.override[r.id] = r.target; r.state = 'Confirmed';
        }, function (error) { r.respondedAt = Date.now(); r.state = 'Unconfirmed'; r.error = str(error && error.message || error); });
      })).then(function () {
        saveBatchReport(report);
        showBatchReport();
        if (chunk.some(function (r) { return r.state === 'Unconfirmed'; })) throw new Error('Some assignment responses are unconfirmed. Remaining targets were not attempted; quotas were not changed. Inspect Last Behaviour batch.');
        return next();
      });
    }
    return next();
  }
  function setWeights(w, report) {
    var updates = Object.keys(w).filter(function (id) { var p = A.byProfile[id]; return p && Math.abs(weightOf(p) - w[id]) >= 1e-9; }).map(function (id) { return { id: id, value: Math.round(w[id] * 1000) / 1000, state: 'Unconfirmed' }; });
    if (report) report.weights = updates;
    updates.forEach(function (r) { r.requestId = requestId(); r.requestedAt = Date.now(); });
    saveBatchReport(report);
    return Promise.all(updates.map(function (r) {
      return invoke('mcp_config_set', { domain: 'profile', payload: { action: 'weight', id: r.id, weight: r.value, request_id: r.requestId } }).then(function (response) { r.activity = response && response.activity || null; r.respondedAt = Date.now(); A.byProfile[r.id].replication_weight = r.value; r.state = 'Confirmed'; }, function (error) { r.respondedAt = Date.now(); r.error = str(error && error.message || error); });
    })).then(function () {
      saveBatchReport(report);
      if (report) showBatchReport();
      if (updates.some(function (r) { return r.state !== 'Confirmed'; })) throw new Error('Quota update responses are unconfirmed. Inspect the current Behaviour weights before another attempt.');
    });
  }

  // ══ Structs (B4:5, 5h, 5g, 5a) ══════════════════════════════════════════
  function scopeItems() {
    var me = A.me ? str(A.me.name || A.me.player_id) : 'You';
    var items = [{ value: 'me', label: me }, { value: 'all', label: me + ' + ' + fmt(A.rows.length) + ' replicants' }];
    for (var n = 1; n <= 9; n++) if (A.groups[n]) items.push({ value: 'g' + n, label: '⌘' + n + ' ' + A.groups[n].name });
    return items;
  }
  function scopeOwners() {
    var S = A.st;
    if (S.scope === 'me') return A.me ? [str(A.me.player_id)] : [];
    if (/^g[1-9]$/.test(S.scope)) return members(S.scope.slice(1));
    return null;
  }
  /* mcp_armada_structs (P3-R, src-tauri/src/mcp/armada.rs): {sort: 'hp_share' | '-hp_share' |
   * 'id' | '-id', filter: words | {q, owner, ambit, state}, page, page_size} → {rows, total, …}.
   * One owner filters in Rust; a group's many owners page here over the whole sorted list. */
  function structArgs() {
    var S = A.st;
    var q = str(S.filter).trim();
    var f = {};
    if (q) f.q = q;
    if (S.ambit !== 'any') f.ambit = S.ambit;
    if (S.state !== 'any') f.state = S.state;
    var owners = scopeOwners();
    if (owners && owners.length === 1) f.owner = owners[0];
    var keys = Object.keys(f);
    return { sort: (S.desc ? '-' : '') + S.sort, filter: !keys.length ? '' : (keys.length === 1 && f.q ? q : f), owners: owners };
  }
  function readStructs() {
    var S = A.st;
    var a = structArgs();
    var gen = (S.gen = (S.gen || 0) + 1);
    var many = a.owners && a.owners.length !== 1;
    var got;
    if (!many) {
      got = invoke('mcp_armada_structs', { sort: a.sort, filter: a.filter, page: S.page, page_size: S.pageSize }).then(function (d) {
        var rows = Array.isArray(d) ? d : ((d && d.rows) || []);
        return { rows: rows, total: num(d && d.total) != null ? num(d.total) : rows.length };
      });
    } else {
      var want = {};
      a.owners.forEach(function (o) { want[str(o)] = true; });
      var all = [];
      var pull = function (page) {
        return invoke('mcp_armada_structs', { sort: a.sort, filter: a.filter, page: page, page_size: 500 }).then(function (d) {
          var rows = (d && d.rows) || [];
          all = all.concat(rows.filter(function (r) { return r && want[str(r.owner)]; }));
          var pages = num(d && d.pages) || Math.ceil((num(d && d.total) || 0) / 500);
          return page + 1 < pages ? pull(page + 1) : all;
        });
      };
      got = pull(0).then(function (rows) { return { rows: rows.slice(S.page * S.pageSize, S.page * S.pageSize + S.pageSize), total: rows.length }; });
    }
    return got.then(function (d) {
      if (gen !== S.gen) return null;
      S.rows = d.rows.filter(Boolean).map(function (r) { return Object.assign({}, r, { id: str(r.id) }); });
      S.total = d.total;
      S.read = true;
      if (!S.rows.some(function (r) { return r.id === S.sel; })) S.sel = S.rows.length ? S.rows[0].id : null;
      return S.rows;
    }, function () { if (gen === S.gen) { S.rows = []; S.total = 0; S.read = false; } return null; });
  }
  function ownerName(r) { return str(r.owner_name || A.names[str(r.owner)] || r.owner); }
  function isMine(r) { return !!A.names[str(r.owner)]; }
  function stateWord(r) {
    var s = str(r.state || (r.online === false ? 'offline' : 'online')).toLowerCase();
    return s === 'online' || !s ? '' : s.charAt(0).toUpperCase() + s.slice(1);
  }
  // Per shot: the row's `per_shot` (null: the type has no weapon); undefined when unread.
  function perShot(r) {
    var v = r.per_shot !== undefined ? r.per_shot : r.perShot;
    if (v === undefined) return undefined;
    if (v == null || v === '' || v === 0) return null;
    return num(v);
  }
  function hpWords(r) { return r.hp != null ? str(r.hp) + NB + 'of' + NB + str(r.hp_max != null ? r.hp_max : r.hp) : '—'; }
  function srefOf(r) {
    var Rf = R();
    if (!Rf) return el('span', null, str(r.type));
    return Rf.sref({ id: r.id, type: r.type, type_name: r.type_name || r.type, owner: r.owner, slot: r.slot, ambit: r.ambit }, { doc: doc, owner: false });
  }
  function structWords(r) {
    var t = R() && R().type(r.type || r.type_name);
    var out = [(t ? t.word : str(r.type)) + ' ' + r.id, ownerName(r) + '\'s', str(r.ambit), 'HP ' + hpWords(r).replace(/ /g, ' ')];
    var ps = perShot(r);
    if (ps != null) out.push(ps + ' per shot');
    out.push(stateWord(r).toLowerCase() || 'online');
    return out.join(', ');
  }

  function drawStructs() {
    var host = A.body;
    if (!host) return;
    var S = A.st;
    var keepFocus = host.contains(doc.activeElement);
    var focusRole = keepFocus && doc.activeElement ? doc.activeElement.getAttribute('data-filter') : null;
    host.textContent = '';
    setTabLabel();
    slots(host);
    var wrap = host.appendChild(el('div', 'arm-structs col' + (S.ticket ? ' hidden' : '')));
    A.structsWrap = wrap;
    var rx = wrap.appendChild(el('div', 'rowx arm-pins'));
    var items = scopeItems();
    rx.appendChild(picker('Scope', items, S.scope, function (v) { S.scope = v; S.page = 0; reloadStructs(); }));
    rx.appendChild(picker('Ambit', [{ value: 'any', label: 'Any' }, { value: 'space', label: 'space' }, { value: 'air', label: 'air' }, { value: 'land', label: 'land' }, { value: 'water', label: 'water' }], S.ambit,
      function (v) { S.ambit = v; S.page = 0; reloadStructs(); }));
    rx.appendChild(picker('State', [{ value: 'any', label: 'Any' }, { value: 'online', label: 'Online' }, { value: 'offline', label: 'Offline' }, { value: 'building', label: 'Building' }], S.state,
      function (v) { S.state = v; S.page = 0; reloadStructs(); }));
    var inp = rx.appendChild(el('input', 'inp grow'));
    inp.type = 'text';
    inp.value = S.filter;
    inp.placeholder = 'Filter ' + fmt(S.total || 0);
    inp.setAttribute('data-filter', 'structs');
    inp.setAttribute('aria-label', 'Filter structs by type, id or owner, ' + fmt(S.total || 0));
    inp.addEventListener('input', function () {
      S.filter = inp.value; S.page = 0;
      clearTimeout(S.ft);
      S.ft = setTimeout(reloadStructs, 120);
    });
    var pnl = wrap.appendChild(el('div', 'pnl'));
    var sc = items.filter(function (i) { return i.value === S.scope; })[0] || items[1];
    var label = 'Structs, ' + sc.label.replace(/ \+ /, ' and ');
    var t = pnl.appendChild(el('table', 'tbl dense arm-st'));
    t.setAttribute('role', 'grid');
    t.setAttribute('aria-label', label);
    t.setAttribute('aria-rowcount', String((S.total || 0) + 1));
    var hr = t.appendChild(el('thead')).appendChild(el('tr'));
    hr.setAttribute('aria-rowindex', '1');
    hr.appendChild(el('th', null, 'Struct'));
    var hid = hr.appendChild(el('th', 'idc arm-wide'));
    var sid = hid.appendChild(btn('sortb', 'Id' + (S.sort === 'id' ? (S.desc ? ' ↓' : ' ↑') : '')));
    hid.setAttribute('aria-sort', S.sort === 'id' ? (S.desc ? 'descending' : 'ascending') : 'none');
    sid.addEventListener('click', function () { sortBy('id'); });
    hr.appendChild(el('th', 'arm-wide', 'Owner'));
    hr.appendChild(el('th', 'arm-wide', 'Ambit'));
    var hhp = hr.appendChild(el('th', 'r arm-hp'));
    var shp = hhp.appendChild(btn('sortb', 'HP share' + (S.sort === 'hp_share' ? (S.desc ? ' ↓' : ' ↑') : '')));
    hhp.setAttribute('aria-sort', S.sort === 'hp_share' ? (S.desc ? 'descending' : 'ascending') : 'none');
    shp.addEventListener('click', function () { sortBy('hp_share'); });
    hr.appendChild(el('th', 'r arm-wide', 'Per shot'));
    hr.appendChild(el('th', 'arm-state', 'State'));
    var tb = t.appendChild(el('tbody'));
    S.rows.forEach(function (r, i) {
      var on = r.id === S.sel;
      var tr = tb.appendChild(el('tr', on ? 'sel' : null));
      tr.setAttribute('data-id', r.id);
      tr.setAttribute('aria-rowindex', String(S.page * S.pageSize + i + 2));
      tr.setAttribute('aria-selected', on ? 'true' : 'false');
      tr.setAttribute('aria-label', structWords(r));
      tr.tabIndex = on ? 0 : -1;
      var c0 = tr.appendChild(el('td'));
      var a = c0.appendChild(el('a', 'ref'));
      a.href = 'javascript:void(0)';
      a.tabIndex = -1;
      a.appendChild(srefOf(r));
      a.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); selectStruct(r.id, true); });
      // At 200% the row reads Owner, Ambit and Per shot under the name, its id last (B4:5h).
      var sub = c0.appendChild(el('span', 'xs arm-sub'));
      var ps = perShot(r);
      put(sub, [ownerName(r) + SEP + str(r.ambit) + (ps != null ? SEP : ''), ps != null ? el('span', 'val', ps + ' per shot') : null, SEP, el('span', 'idc nw', r.id)]);
      tr.appendChild(el('td', 'idc arm-wide', r.id));
      var co = tr.appendChild(el('td', 'arm-wide'));
      if (isMine(r) && A.me && str(r.owner) !== str(A.me.player_id)) {
        var oa = co.appendChild(el('a', 'ref', ownerName(r)));
        oa.href = 'javascript:void(0)';
        oa.tabIndex = -1;
        oa.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); var C = command(); if (C) C.openDossier('replicant', str(r.owner)); });
      } else co.textContent = ownerName(r);
      tr.appendChild(el('td', 'arm-wide', str(r.ambit)));
      var low = r.hp != null && r.hp_max != null && Number(r.hp) < Number(r.hp_max);
      tr.appendChild(el('td', 'r' + (low ? ' warn' : ''), hpWords(r)));
      tr.appendChild(el('td', 'r arm-wide' + (ps === null ? ' hint' : ''), ps === null ? 'none' : (ps === undefined ? '' : String(ps))));
      var cs = tr.appendChild(el('td'));
      var sw = stateWord(r);
      if (sw) cs.appendChild(el('span', 'pill' + (sw === 'Offline' ? ' warn' : ''), sw));
      tr.addEventListener('click', function () { selectStruct(r.id, false); });
      if (on) tb.appendChild(rowBar(r));
    });
    var strip = pnl.appendChild(el('div', 'strip'));
    var amb = S.ambit === 'any' ? 'any ambit' : S.ambit;
    var stw = S.state === 'any' ? 'any state' : S.state;
    strip.appendChild(el('span', null, sc.label + SEP + amb + SEP + stw));
    strip.appendChild(el('span', 'grow'));
    var first = S.page * S.pageSize;
    if (S.page > 0) {
      var prev = strip.appendChild(el('a', 'door', '‹'));
      prev.href = 'javascript:void(0)';
      prev.setAttribute('aria-label', 'Previous ' + S.pageSize);
      prev.setAttribute('data-page', 'prev');
      prev.addEventListener('click', function (e) { e.preventDefault(); S.page -= 1; reloadStructs(); });
    }
    var more = first + S.rows.length < S.total;
    var range = (S.rows.length ? fmt(first + 1) + '–' + fmt(first + S.rows.length) : '0') + ' of ' + fmt(S.total || 0) + (more ? ' ›' : '');
    var nx = strip.appendChild(el(more ? 'a' : 'span', more ? 'door' : null, range));
    nx.setAttribute('data-page', 'next');
    if (more) {
      nx.href = 'javascript:void(0)';
      nx.addEventListener('click', function (e) { e.preventDefault(); S.page += 1; reloadStructs(); });
    }
    t.addEventListener('keydown', onStructKey);
    if (keepFocus) {
      var f = focusRole ? wrap.querySelector('[data-filter="' + focusRole + '"]') : t.querySelector('tr[tabindex="0"]');
      if (f) { f.focus(); if (focusRole && f.setSelectionRange) { var L = f.value.length; f.setSelectionRange(L, L); } }
    }
  }
  function sortBy(key) {
    var S = A.st;
    if (S.sort === key) S.desc = !S.desc; else { S.sort = key; S.desc = false; }
    S.page = 0;
    reloadStructs();
  }
  function reloadStructs() { return readStructs().then(function () { if (A.tab === 'structs') drawStructs(); }); }
  function selectStruct(id, open) {
    var S = A.st;
    S.sel = id;
    if (A.tab === 'structs') drawStructs();
    var tr = A.body && A.body.querySelector('table.arm-st tr[data-id="' + cssId(id) + '"]');
    if (tr) tr.focus();
    if (open) { var C = command(); if (C && C.openDossier) C.openDossier('struct', id); }
  }
  function onStructKey(e) {
    var S = A.st;
    if (!S.rows.length) return;
    var ix = 0;
    S.rows.forEach(function (r, i) { if (r.id === S.sel) ix = i; });
    var key = e.key;
    if (e.target && e.target.closest && e.target.closest('.arm-rbar')) return;   // the row's bar keeps its own keys
    if (key === 'ArrowDown') {
      e.preventDefault();
      if (ix + 1 < S.rows.length) selectStruct(S.rows[ix + 1].id);
      else if ((S.page + 1) * S.pageSize < S.total) { S.page += 1; S.sel = null; reloadStructs().then(focusStructRow); }
    } else if (key === 'ArrowUp') {
      e.preventDefault();
      if (ix > 0) selectStruct(S.rows[ix - 1].id);
      else if (S.page > 0) { S.page -= 1; S.pendingLast = true; reloadStructs().then(function () { if (S.rows.length) selectStruct(S.rows[S.rows.length - 1].id); }); }
    } else if (key === 'PageDown') {
      e.preventDefault();
      if ((S.page + 1) * S.pageSize < S.total) { S.page += 1; S.sel = null; reloadStructs().then(focusStructRow); }
    } else if (key === 'PageUp') {
      e.preventDefault();
      if (S.page > 0) { S.page -= 1; S.sel = null; reloadStructs().then(focusStructRow); }
    } else if (key === 'Home') { e.preventDefault(); selectStruct(S.rows[0].id); }
    else if (key === 'End') { e.preventDefault(); selectStruct(S.rows[S.rows.length - 1].id); }
    else if (key === 'Enter' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); selectStruct(S.sel, true); }
  }
  function focusStructRow() { var tr = A.body && A.body.querySelector('table.arm-st tr[tabindex="0"]'); if (tr) tr.focus(); }

  /* The selected row's bar rides under it (B4:5h: `.pg.stk`, the plan first, then
   * Attack · Deactivate · ⋯), named "Dossier: ‹type› ‹id›". Its acts are the
   * Ticket's: Guard's plan is Ticket.plan's, priced as the battery it empties. */
  function rowBar(r) {
    var tr = el('tr', 'arm-rbar');
    tr.setAttribute('role', 'none');
    var td = tr.appendChild(el('td'));
    td.colSpan = 7;
    td.setAttribute('role', 'none');
    var t = R() && R().type(r.type || r.type_name);
    var name = (t ? t.word : str(r.type)) + ' ' + r.id;
    var reg = td.appendChild(el('div'));
    reg.setAttribute('role', 'region');
    reg.setAttribute('aria-label', 'Dossier: ' + name);
    var h = reg.appendChild(el('h2', 'sr'));
    put(h, [(t ? t.word : str(r.type)) + ' ', el('span', 'id', r.id)]);
    var bar = reg.appendChild(el('div', 'vbar'));
    var pg = bar.appendChild(el('span', 'pg stk'));
    var rest = el('span', 'rowx');
    var S = V();
    var mine = isMine(r);
    var st = { online: str(r.state || 'online').toLowerCase() === 'online', isCommand: !!(t && t.id === 1) };
    var verbs = S ? S.bar('struct', { role: mine ? 'you' : 'other', state: st }).slots : [];
    // Where its slot is read: the planet it stands on (Rust: `planet` is a fleet's planet too).
    var idRe = /^\d+-\d+$/;
    var where = str(idRe.test(str(r.location_id)) ? r.location_id : (idRe.test(str(r.planet)) ? r.planet : ''));
    var subject = { kind: 'struct', id: r.id, where: where || null };
    var planSlot = pg.appendChild(el('span', 'arm-plan'));
    pg.appendChild(rest);
    verbs.forEach(function (v) {
      if (v.key === 'guard' || v.key === 'clear_guard') {
        if (v.key === 'clear_guard') rest.appendChild(verbBtn(v, r, subject));
        return;
      }
      rest.appendChild(verbBtn(v, r, subject));
    });
    rest.appendChild(moreMenu(name, [{ label: 'Copy id', run: function () { try { navigator.clipboard.writeText(r.id).catch(function () {}); } catch (e) { /* no clipboard */ } } }]));
    if (mine && verbs.some(function (v) { return v.key === 'guard'; })) guardPlan(r, subject, planSlot);
    return tr;
  }
  function verbBtn(v, r, subject) {
    var live = !v.na && TK() && TK().handles(v.key);
    var b = live ? btn('btn', v.label) : el('span', 'btn na', v.label);
    b.setAttribute('data-verb', v.key);
    if (!live) { b.setAttribute('aria-disabled', 'true'); return b; }
    b.addEventListener('click', function () {
      openStructTicket(v.key, v.key === 'clear_guard' ? { defender_id: r.id } : { struct_id: r.id }, subject);
    });
    return b;
  }
  function guardPlan(r, subject, slot) {
    var T = TK();
    if (!T) return;
    var S = A.st;
    var cached = S.plans[r.id];
    var p = cached && Date.now() - cached.at < 15000 ? Promise.resolve(cached.plan) : T.plan('guard', { protected_id: r.id }, subject).then(function (plan) {
      S.plans[r.id] = { at: Date.now(), plan: plan };
      return plan;
    }, function () { return null; });
    p.then(function (plan) {
      if (!slot.isConnected && slot.isConnected !== undefined) return;
      slot.textContent = '';
      if (!plan || plan.refusal) {
        var na = slot.appendChild(el('span', 'btn na', verbLabel('guard')));
        na.setAttribute('aria-disabled', 'true');
        na.setAttribute('data-verb', 'guard');
        return;
      }
      var b = slot.appendChild(T.planButton(plan));
      b.setAttribute('data-verb', 'guard');
      // B4:5h → 5g: Enter on the plan opens its Ticket where the pane stacks, focus on the plan.
      b.addEventListener('click', function () {
        openStructTicket('guard', { protected_id: r.id, defender_id: plan.args && plan.args.defender_id }, subject);
      });
    });
  }
  function openStructTicket(act, args, subject) {
    var T = TK();
    if (!T) return null;
    var S = A.st;
    return T.open(A.tkHost, {
      act: act, args: args, subject: subject, form: 'res',
      slot: function () { return A.resSlot; },
      onOpen: function () { S.ticket = true; if (A.structsWrap) A.structsWrap.classList.add('hidden'); if (A.host) A.host.scrollTop = 0; },
      onClose: function (why) {
        S.ticket = false;
        if (why === 'replaced') return;
        if (A.structsWrap) A.structsWrap.classList.remove('hidden');
        if (why === 'cancel') focusStructRow();
      },
      onResult: function () {
        S.plans = {};
        // The grid re-reads (B4:5a: the Frigate's row shows Deactivated); the line keeps focus.
        readStructs().then(function () {
          if (A.tab !== 'structs' || !A.structsWrap) return;
          drawStructs();
          var last = A.resSlot && A.resSlot.lastChild;
          if (last && last.focus) last.focus();
        });
      },
    });
  }

  // ══ Behaviours (B4:3) ════════════════════════════════════════════════════
  function replicationSummary(host) {
    var region = host.appendChild(el('section', 'arm-replication-summary'));
    region.setAttribute('aria-label', 'Replication capacity');
    var heading = region.appendChild(el('div', 'arm-replication-heading'));
    heading.appendChild(el('h3', null, 'Replication capacity'));
    var refresh = heading.appendChild(btn('btn', 'Refresh capacity'));
    var status = region.appendChild(el('p', 'hint')); status.setAttribute('role', 'status');
    var values = region.appendChild(el('dl', 'arm-replication-values'));
    var serial = 0;
    function load() {
      var request = ++serial;
      refresh.disabled = true; status.textContent = 'Reading replication capacity…';
      function current() { return request === serial && region.isConnected && A.body === host && A.tab === 'behaviours'; }
      return invoke('terminal_replication', {}).then(function (data) {
        if (!current()) return;
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('No replication data returned');
        values.textContent = '';
        function amount(v) { return v == null || num(v) == null ? 'Unknown' : fmt(v); }
        var reasons = { bridge: 'Game bridge unavailable', chain: 'Power data unavailable', energy: 'Energy', hashing: 'Hashing capacity', ceiling: 'Replicant ceiling', disabled: 'Replication disabled', quota: 'Behaviour quota', round: 'Per-round limit' };
        var limit = data.room_reason ? (reasons[data.room_reason] || str(data.room_reason)) : (data.room_reason === null ? 'No additional limit' : 'Not reported');
        [['Room now', amount(data.room_now)], ['Queued', amount(data.queue)], ['Ceiling', data.config && data.config.ceiling === 0 ? 'Unlimited' : amount(data.config && data.config.ceiling)], ['Limiting factor', limit]].forEach(function (pair) {
          var group = values.appendChild(el('div'));
          group.appendChild(el('dt', null, pair[0])); group.appendChild(el('dd', null, pair[1]));
        });
        status.textContent = 'Observed ' + new Date().toLocaleTimeString() + '. Refresh after changing replication settings.';
      }).catch(function (error) {
        if (!current()) return;
        values.textContent = '';
        status.textContent = 'Replication capacity unavailable. ' + str(error && error.message || error);
      }).finally(function () { if (current()) refresh.disabled = false; });
    }
    refresh.addEventListener('click', load);
    load();
  }

  function drawBehaviours() {
    var host = A.body;
    if (!host) return;
    host.textContent = '';
    setTabLabel();
    var desktop = doc.documentElement.classList.contains('command-desktop');
    if (desktop) {
      var tools = host.appendChild(el('div', 'arm-behaviour-tools'));
      var intro = tools.appendChild(el('div'));
      intro.appendChild(el('h2', null, 'Cohort Behaviours'));
      intro.appendChild(el('p', 'hint', 'Compare assigned Replicants with the mix used for new replication.'));
      var feedback = el('p', 'arm-behaviour-error');
      feedback.setAttribute('role', 'status');
      feedback.hidden = true;
      [
        ['Edit Behaviours', 'page', { page: 'config:profiles' }],
        ['Replication limits', 'replication', {}]
      ].forEach(function (action) {
        var button = tools.appendChild(el('button', 'btn', action[0]));
        button.type = 'button';
        button.addEventListener('click', function () {
          button.disabled = true;
          feedback.hidden = true;
          invoke('open_terminal_card_new', { kind: action[1], params: action[2] }).then(function () {
            button.disabled = false;
          }, function () {
            button.disabled = false;
            feedback.hidden = false;
            feedback.textContent = 'Could not open ' + action[0].toLowerCase() + '. Try again.';
          });
        });
      });
      tools.appendChild(feedback);
      replicationSummary(host);
    }
    var C = counts();
    var Q = quotas();
    var total = A.rows.length;
    var nxt = nextPick(C, Q);
    var q = host.appendChild(el('section', 'pnl arm-quota-comparison'));
    var qh = q.appendChild(el('div', 'pnl-h'));
    qh.appendChild(el('h2', 't', 'Quota' + SEP + 'now vs target'));
    var qb = q.appendChild(el('div', 'pnl-b'));
    var ordered = quotaProfiles().slice().sort(function (a, b) {
      var an = nxt && a.id === nxt.id, bn = nxt && b.id === nxt.id;
      return an === bn ? 0 : (an ? 1 : -1);
    });
    ordered.forEach(function (p) {
      var n = C[p.id] || 0;
      var under = Math.round(Q.q[p.id] / 100 * total) - n;
      var isNext = nxt && nxt.id === p.id;
      var m = el('div', 'meter');
      m.setAttribute('data-behaviour', p.id);
      var lab = m.appendChild(el('div', 'lab'));
      lab.appendChild(el('span', null, behWord(p.id) + ' ' + fmt(n) + SEP + pct(n, total) + '%'));
      var right = 'quota ' + Math.round(Q.q[p.id]) + '%';
      if (isNext) right += SEP + fmt(under) + ' under' + SEP + 'next +1';
      else if (under > 0 && nxt) right += SEP + fmt(under) + ' under' + SEP + 'next after ' + behWord(nxt.id);
      lab.appendChild(el('span', isNext ? 'you' : null, right));
      var bar = m.appendChild(el('div', 'bar'));
      if (n) bar.appendChild(el('i')).style.width = pct(n, total) + '%';
      bar.appendChild(el('b')).style.left = Math.round(Q.q[p.id]) + '%';
      m.setAttribute('aria-label', behWord(p.id) + ', ' + pct(n, total) + ' percent, quota ' + Math.round(Q.q[p.id]) + ' percent' + (under > 0 ? ', ' + under + ' under' : '') + (isNext ? ', next pick' : ''));
      if (isNext) { var row = qb.appendChild(el('div', 'row mine wrap')); row.appendChild(m); }
      else qb.appendChild(m);
    });
    var pn = host.appendChild(el('section', 'pnl grow'));
    var ph = pn.appendChild(el('div', 'pnl-h'));
    ph.appendChild(el('h2', 't', 'Behaviours'));
    var tableHost = pn;
    if (desktop) {
      tableHost = pn.appendChild(el('div', 'arm-behaviour-scroll'));
      tableHost.tabIndex = 0;
      tableHost.setAttribute('role', 'region');
      tableHost.setAttribute('aria-label', 'Cohort Behaviours table');
    }
    var t = tableHost.appendChild(el('table', 'tbl'));
    t.setAttribute('aria-label', 'Behaviours');
    var hr = t.appendChild(el('thead')).appendChild(el('tr'));
    [['Behaviour'], ['Kind'], ['Now', 'r'], ['Quota', 'r'], ['Build order'], ['Runs']].forEach(function (h) { hr.appendChild(el('th', h[1] || null, h[0])); });
    var tb = t.appendChild(el('tbody'));
    quotaProfiles().forEach(function (p) {
      var tr = tb.appendChild(el('tr', A.dossierBeh === p.id ? 'sel' : null));
      tr.setAttribute('data-behaviour', p.id);
      var a = tr.appendChild(el('td')).appendChild(el('a', 'ref', behWord(p.id)));
      a.href = 'javascript:void(0)';
      a.addEventListener('click', function (e) { e.preventDefault(); A.dossierBeh = p.id; var Cm = command(); if (Cm) Cm.openDossier('behaviour', 'bh-' + p.id); drawBehaviours(); });
      var from = p.copied_from || p.from;
      tr.appendChild(el('td', 'hint', p.builtin ? 'built-in' : (from ? 'copy of ' + behWord(from) : 'custom')));
      tr.appendChild(el('td', 'r', fmt(C[p.id] || 0)));
      tr.appendChild(el('td', 'r', Math.round(Q.q[p.id]) + '%'));
      tr.appendChild(el('td', null, buildOrder(p)));
      tr.appendChild(el('td', null, runsOf(p)));
    });
  }

  // ══ Groups (⌘1–⌘9) ═══════════════════════════════════════════════════════
  function drawGroups() {
    var host = A.body;
    if (!host) return;
    host.textContent = '';
    setTabLabel();
    slots(host);
    var pn = host.appendChild(el('section', 'pnl'));
    var ph = pn.appendChild(el('div', 'pnl-h'));
    var n0 = Object.keys(A.groups).length;
    ph.appendChild(el('h2', 't', 'Groups' + SEP + n0));
    var t = pn.appendChild(el('table', 'tbl'));
    t.setAttribute('aria-label', 'Groups');
    var hr = t.appendChild(el('thead')).appendChild(el('tr'));
    ['Group', 'Members', 'Behaviours'].forEach(function (h) { hr.appendChild(el('th', null, h)); });
    var hc = hr.appendChild(el('th'));
    hc.appendChild(el('span', 'sr', 'Actions'));
    var tb = t.appendChild(el('tbody'));
    for (var n = 1; n <= 9; n++) (function (n) {
      var g = A.groups[n];
      if (!g) return;
      var ids = members(n);
      var mix = {};
      ids.forEach(function (id) { var r = rowOf(id); var b = r ? behaviourOf(r) : '?'; mix[b] = (mix[b] || 0) + 1; });
      var tr = tb.appendChild(el('tr', A.active === String(n) ? 'sel' : null));
      tr.setAttribute('data-group', n);
      put(tr.appendChild(el('td')), [kbd('⌘' + n), ' ' + g.name]);
      tr.appendChild(el('td', null, fmt(ids.length)));
      tr.appendChild(el('td', null, Object.keys(mix).map(function (b) { return behWord(b) + ' ' + fmt(mix[b]); }).join(SEP)));
      var ac = tr.appendChild(el('td', 'rowx'));
      var sel = ac.appendChild(btn('btn', 'Select'));
      sel.addEventListener('click', function () { recall(n); var Cm = command(); if (Cm && Cm.go) Cm.go('armada', 'replicants'); });
      var sb = ac.appendChild(btn('btn'));
      put(sb, [verbLabel('set_behaviour') + ' ', el('span', 'opn', '▸')]);
      sb.addEventListener('click', function () { recall(n); setBehaviour(members(n)); });
      ac.appendChild(moreMenu('⌘' + n + ' ' + g.name, [
        { label: 'Rename ⌘' + n, run: function () { renameCell(tr, n); } },
        { label: 'Drop ⌘' + n, run: function () { dropWithUndo(n); } },
      ]));
    })(n);
    if (!n0) {
      var tr0 = tb.appendChild(el('tr'));
      var td0 = tr0.appendChild(el('td', 'hint', 'none'));
      td0.colSpan = 4;
    }
  }

  function renameCell(tr, n) {
    var cell = tr.firstChild;
    var f = el('input', 'inp');
    f.type = 'text';
    f.value = A.groups[n].name;
    f.setAttribute('aria-label', 'Rename ⌘' + n);
    cell.textContent = '';
    put(cell, [kbd('⌘' + n), ' ', f]);
    f.focus();
    f.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); rename(n, f.value); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); redraw(); }
    });
  }

  // ── Render / keys ───────────────────────────────────────────────────────
  function redraw() {
    if (!A.body) return;
    if (A.tab === 'replicants') drawReplicants(true);
    else if (A.tab === 'structs') drawStructs();
    else if (A.tab === 'behaviours') drawBehaviours();
    else drawGroups();
  }
  function render(host, tab, opts) {
    A.opts = opts || A.opts || {};
    tab = TABS.indexOf(tab) >= 0 ? tab : 'replicants';
    if (A.host !== host) {
      A.host = host;
      host.textContent = '';
      A.body = host.appendChild(el('div', 'col arm-body'));
      A.live = host.appendChild(el('div', 'sr'));
      A.live.setAttribute('role', 'status');
      A.live.setAttribute('aria-live', 'polite');
    }
    if (A.ticket && tab !== A.tab) { try { A.ticket.close('cancel'); } catch (e) { /* gone */ } }
    A.tab = tab;
    host.setAttribute('data-tab', tab);
    var first = !A.readAt;
    var p = (first || Date.now() - A.readAt > 30000) ? readAll() : Promise.resolve();
    return p.then(null, function () { return null; }).then(function () {
      if (A.tab !== tab || A.host !== host) return;
      if (tab === 'structs') {
        if (!A.st.read) return readStructs().then(function () { if (A.tab === 'structs') drawStructs(); });
        drawStructs();
        return null;
      }
      redraw();
      if (tab === 'replicants' && A.pendingRecall) { var n = A.pendingRecall; A.pendingRecall = null; recall(n); }
      if (tab === 'replicants' && A.pendingSet) { var ps = A.pendingSet; A.pendingSet = null; setBehaviour(ps === true ? null : ps); }
      return null;
    });
  }
  function visible() {
    var h = A.host;
    if (!h || !h.isConnected) return false;
    for (var n = h; n && n.classList; n = n.parentNode) if (n.classList.contains('hidden')) return false;
    return true;
  }
  function digit(e) {
    if (/^[1-9]$/.test(String(e.key))) return String(e.key);
    var m = /^Digit([1-9])$/.exec(String(e.code || ''));
    return m ? m[1] : null;
  }
  // ⌘1–⌘9 recall, ⇧⌘1–⇧⌘9 save the checked replicants (DESIGN §3 Keys, B4:1 note 2).
  doc.addEventListener('keydown', function (e) {
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
    var n = digit(e);
    if (!n || doc.documentElement.getAttribute('data-view') === 'dossier') return;
    if (window.Ticket && window.Ticket.current) return;
    if (!A.host) {
      // Elsewhere in Command: ⌘n jumps to the Armada with the group recalled.
      var Cx = window.Command;
      if (!Cx || !Cx.go || e.shiftKey) return;
      e.preventDefault();
      A.pendingRecall = n;
      Cx.go('armada', 'replicants');
      return;
    }
    e.preventDefault();
    if (!visible()) {
      if (e.shiftKey) return;
      A.pendingRecall = n;
      var C = command();
      if (C && C.go) C.go('armada', 'replicants');
      return;
    }
    if (A.tab !== 'replicants' && !e.shiftKey) {
      A.pendingRecall = n;
      var Cm = command();
      if (Cm && Cm.go) Cm.go('armada', 'replicants'); else recall(n);
      return;
    }
    if (e.shiftKey) save(n); else recall(n);
  });


  window.Armada = {
    TABS: TABS,
    render: render,
    unmount: function (host) { if (!host || host === A.host) { A.host = null; A.body = null; A.live = null; A.tkHost = null; A.resSlot = null; } },
    // The Military room asks this one: the roster AND the behaviours, or Force's
    // Behaviour ▾ and quotas have nothing to name (r24 Phase 7 found it empty).
    ready: function () { return readAll().then(function () { return true; }, function () { return false; }); },
    groups: function () { return JSON.parse(JSON.stringify(A.groups)); },
    recall: recall,
    save: save,
    drop: drop,
    rename: rename,
    groupOf: groupOf,
    setBehaviour: setBehaviour,
    reload: function () { A.readAt = 0; A.st.read = false; HW.at = 0; return A.host ? render(A.host, A.tab, A.opts) : Promise.resolve(); },
    // r24 5M: the walls (Readiness in the Military room, Force beside the table).
    WALL_COLS: WALL_COLS,
    readiness: readiness,
    readinessGaps: readinessGaps,
    readinessSays: readinessSays,
    hullLevel: hullLevel,
    wallGroup: wallGroup,
    groupWord: function (key) { return groupWord(key, A.me); },
    keyFor: keyFor,
    state: A,
  };
})();
