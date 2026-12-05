// Diplomacy: the guilds around you (r24 Phase 6B; board D1 frames 1–4).
//
//   The list    (D1:1) every guild with something between it and ours, grouped
//               by what it is to us: Yours (with the Allies line) · Partners ·
//               Rival guilds · Allies · Met in raids. Each is a presence card:
//               the face you know, place in the contest (while one runs), the
//               form guide (between us, 14 d, oldest to newest), what it came
//               to, and the one act under its reason (Target ▸ · Trade ▸),
//               then Talk ▸ and Standing ▾. Two Compare boxes put Compare 2 ▸
//               on the head line.
//   Compare     (D1:2) the two side by side: each guild's best target in reach
//               with its Raid plan, then Head to head (what a raid wins;
//               between us, 14 d). Close or Esc goes back, both boxes kept.
//   A guild     (D1:3, 3a, 4) our own record of it: the bar (Target ▸ · Talk ▸
//               · Resume Patrol while it holds · Standing ▾ · ⋯), the
//               between-us chart (the pair rollup, 6-hour slots; the "no
//               record" gap before its first day), the war account By fire,
//               their planets in reach, the people you know and the chronicle.
//               Esc goes back.
//
// Standing ▾ (No standing · Rival · Ally · Partner) writes through the combat
// lists (r24 B5/B7): Ally and Partner are the allied-guild veto (Partner its
// label), Rival puts the guild FIRST on Patrol's list (never "only"; while
// Patrol is held the change waits in its hold). Each set is a result line with
// Undo (the standing it replaced, set again).
//
// Reads: mcp_diplomacy (diplomacy.rs: the pair rollup, its marks, the lists
// with Yours counted over the guilds you hold), mcp_roster, mcp_held_guilds,
// mcp_game_stats_snapshot, mcp_orders_status (Patrol held?), mcp_war_bundle
// (Patrol's settings), mcp_war_targets (their planets in reach), mcp_contest
// + terminal_influence (place, while a contest runs), terminal_guild_members
// and matrix_refs (a guild's owner and faces), mcp_feed_lines (chronicle).
//
// The room (room-guilds.js) draws the tab through Diplomacy.render; a guild
// Dossier's Target · Trade · Talk · Standing (verbs.js) act through
// Diplomacy.verb. Names are other players' words: everything here is built
// with textContent / setAttribute.
(function () {
  'use strict';
  if (window.Diplomacy) return;

  var doc = document;
  var NB = ' ';
  var SEP = NB + '· ';
  var DAY = 86400000;
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var STANDINGS = [
    { key: 'none', label: 'No standing', says: 'Raid and Patrol may pick them' },
    { key: 'rival', label: 'Rival', says: 'Patrol hunts them first' },
    { key: 'ally', label: 'Ally', says: 'never picked' },
    { key: 'partner', label: 'Partner', says: 'never picked' + SEP + 'shown as Partner' },
  ];
  var RUNGS = [['1h', false], ['8h', false], ['24h', false], ['7d', true], ['14d', true], ['30d', true]];
  // Mark → glyph (glyphs.js): shape says the outcome, hue says the side.
  var GLYPH = {
    by: { landed: 'landed', defeated: 'defeated', left: 'left', voided: 'voided', destroyed: 'destroyed' },
    on: { landed: 'landed_on_us', repelled: 'repelled', attacker_left: 'attacker_left', voided: 'voided', lost: 'lost' },
  };
  var OUTCOME = { landed: 'landed', defeated: 'defeated', left: 'left', voided: 'voided', repelled: 'repelled', attacker_left: 'attacker left', destroyed: 'destroyed', lost: 'lost' };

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
  function num(v) { var n = Number(v); return v != null && v !== '' && isFinite(n) ? n : null; }
  function commas(n) { var x = num(n); return x == null ? '' : Math.round(x).toLocaleString('en-US'); }
  function idSpan(id) { return el('span', 'id', str(id)); }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function dayWord(t) { var d = new Date(t); return MONTHS[d.getMonth()] + ' ' + d.getDate(); }
  function hhmm(t) { var d = new Date(t); return two(d.getHours()) + ':' + two(d.getMinutes()); }
  function nowMs() { var C = window.StructsClock; return C && C.now ? C.now() : Date.now(); }
  function cap(s) { s = str(s); return s.charAt(0).toUpperCase() + s.slice(1); }
  function opn(word, mark) { var b = btn('btn sm'); put(b, [word + ' ', el('span', 'opn', mark || '▸')]); return b; }
  function invoke(cmd, args) {
    var T = window.__TAURI__;
    if (!T || !T.core || typeof T.core.invoke !== 'function') return Promise.reject('no bridge');
    try { return Promise.resolve(T.core.invoke(cmd, args || {})); } catch (e) { return Promise.reject(e); }
  }
  function read0(cmd, args) { return invoke(cmd, args).then(function (v) { return v; }, function () { return null; }); }
  function Cmd() { return window.Command || null; }
  function nav(kind, id) { var C = Cmd(); if (C && C.openDossier) C.openDossier(kind, id); }
  function go(room, tab) { var C = Cmd(); if (C && C.go) C.go(room, tab); }

  var D = {
    body: null, ctx: null, res: null, view: 'list', guild: null, checked: [], window: '14d',
    model: null, readAt: 0, reading: null, gen: 0, detail: {}, targets: null, menu: null,
  };

  // ── The model ────────────────────────────────────────────────────────────
  function primary(roster) {
    var rows = (roster && roster.rows) || [];
    var R = window.StructsRef;
    return (R && R.primary ? R.primary(rows) : null) || rows.filter(function (r) { return r && (r.role === 'primary' || r.index == null); })[0] || null;
  }
  function contestPlaces() {
    return read0('mcp_contest').then(function (c) {
      var running = c ? (c.running || null) : null;
      var X = window.StructsContest;
      if (!running || !X || !X.matrix || !X.bySectors) return { running: running, place: {} };
      return read0('terminal_influence', { path: 'contests/' + str(running.contest_id) + '/standings', query: null }).then(function (s) {
        var sectors = X.scoringSectors(running);
        var mx = X.matrix((s && s.data) || [], sectors);
        var place = {};
        X.bySectors(mx, sectors).forEach(function (g) { place[str(g.guild_id)] = { rank: g.rank, points: g.points, led: g.led || [] }; });
        return { running: running, place: place };
      });
    });
  }
  function load(fresh) {
    if (!fresh && D.model && Date.now() - D.readAt < 20000) return Promise.resolve(D.model);
    if (D.reading && !fresh) return D.reading;
    var p = Promise.all([read0('mcp_roster'), read0('mcp_held_guilds'), read0('mcp_game_stats_snapshot'), read0('mcp_orders_status'),
      read0('mcp_war_bundle'), contestPlaces()]).then(function (r) {
      var me = primary(r[0]) || {};
      var own = str(me.guild_id);
      var held = ((r[1] && r[1].guilds) || []).filter(function (g) { return g && g.guild_id; });
      var yours = (own ? [own] : []).concat(held.map(function (g) { return str(g.guild_id); }).filter(function (g) { return g !== own; }));
      return read0('mcp_diplomacy', { window: '14d', yours: yours }).then(function (dip) {
        var m = {
          me: { id: str(me.player_id), name: str(me.name), guild: own, guildName: str(me.guild_name) },
          yours: yours, own: own, dip: dip, lists: (dip && dip.lists) || null, names: {}, members: {}, kw: {}, pairs: {},
          patrol: patrolOf(r[3], r[4]), contest: r[5] ? r[5].running : null, place: r[5] ? r[5].place : {},
        };
        ((r[2] && r[2].guilds) || []).forEach(function (g) {
          if (!g || !g.guild_id) return;
          var id = str(g.guild_id);
          m.names[id] = str(g.name || id);
          if (num(g.members) != null) m.members[id] = num(g.members);
        });
        ((r[2] && r[2].guild_energy) || []).forEach(function (e) { if (e && e.guild_id && num(e.capacity) != null) m.kw[str(e.guild_id)] = num(e.capacity); });
        held.forEach(function (g) { if (g.name && !m.names[str(g.guild_id)]) m.names[str(g.guild_id)] = str(g.name); });
        if (own && m.me.guildName && !m.names[own]) m.names[own] = m.me.guildName;
        ((dip && dip.guilds) || []).forEach(function (g) { m.pairs[str(g.guild_id)] = g; });
        (m.lists && m.lists.rival_guilds || []).forEach(function (rg) { if (rg.label && !m.names[str(rg.guild_id)]) m.names[str(rg.guild_id)] = str(rg.label); });
        D.model = m;
        D.readAt = Date.now();
        return m;
      });
    });
    D.reading = p.then(function (m) { D.reading = null; return m; }, function (e) { D.reading = null; throw e; });
    return D.reading;
  }
  /* Patrol: held (its hunt list waits in the hold), its list, and whether it
   * takes only a guild's replicants (hunt_bots_only, default on). */
  function patrolOf(orders, bundle) {
    var row = ((orders && orders.orders) || []).filter(function (o) { return o && o.id === 'patrol'; })[0] || null;
    var cfg = (bundle && bundle.raid) || {};
    return {
      known: !!row, held: !!(row && row.state === 'holding'), state: row ? str(row.state) : null,
      list: Array.isArray(cfg.hunt_guilds) ? cfg.hunt_guilds.map(str) : [],
      bots: cfg.hunt_bots_only !== false,
    };
  }
  function nameOf(gid) { var m = D.model; return (m && m.names[gid]) || gid; }
  function isYours(gid) { var m = D.model; return !!m && m.yours.indexOf(gid) >= 0; }
  /* One standing per guild: rival · ally · partner · none (yours for ours). */
  function standingOf(gid, lists) {
    var l = lists || (D.model && D.model.lists) || {};
    if (isYours(gid)) return 'yours';
    if ((l.rival_guilds || []).some(function (r) { return str(r.guild_id) === gid; })) return 'rival';
    var a = (l.allied || []).filter(function (x) { return str(x.guild_id) === gid; })[0];
    if (a) return str(a.kind || 'ally') === 'partner' ? 'partner' : 'ally';
    return 'none';
  }
  function alliedOf(gid) { var l = (D.model && D.model.lists) || {}; return (l.allied || []).filter(function (x) { return str(x.guild_id) === gid; })[0] || null; }
  function rivalOf(gid) { var l = (D.model && D.model.lists) || {}; return (l.rival_guilds || []).filter(function (x) { return str(x.guild_id) === gid; })[0] || null; }
  /* What a standing does, in the app's words (CANON r7, r11): Patrol first
   * for a Rival (Patrol holding while it is held), never picked otherwise. */
  function standingSays(st) {
    var p = D.model ? D.model.patrol : {};
    if (st === 'rival') return 'Rival: Patrol hunts them first' + (p.held ? SEP + 'Patrol holding' : '');
    if (st === 'ally' || st === 'partner') return cap(st) + SEP + 'never picked';
    return null;
  }
  function sinceWord(ms) { return num(ms) != null ? dayWord(num(ms)) : null; }

  // ── Marks (the form guide and the lanes) ─────────────────────────────────
  function glyphOf(m) { return (GLYPH[m.side] || {})[m.kind] || 'voided'; }
  function markWords(m) {
    var t = num(m.t_ms);
    var when = m.coarse ? dayWord(t) : dayWord(t) + ' ' + hhmm(t);
    var who = m.side === 'on' ? (m.theirs_name || m.theirs) : (m.ours_name || m.ours);
    var w = [when];
    var hull = m.kind === 'lost' || m.kind === 'destroyed';
    if (m.coarse && !hull) w.push((m.count > 1 ? m.count + ' raids ' : 'a raid ') + (m.side === 'by' ? 'by us' : 'on us'));
    else if (who) w.push(str(who));
    var o = OUTCOME[m.kind] || m.kind;
    if (hull) o = (m.count > 1 ? m.count + ' hulls ' : 'a hull ') + (m.kind === 'lost' ? 'of ours lost' : 'of theirs destroyed');
    w.push(o + (m.planet ? (m.side === 'on' ? ' on ' : ' at ') + m.planet : ''));
    return w.join(', ');
  }
  function markSvg(m) {
    var K = window.PixelKit;
    var label = markWords(m);
    if (!K || !K.svg) { var s0 = el('span', 'dp-mk', OUTCOME[m.kind] || m.kind); s0.setAttribute('role', 'img'); s0.setAttribute('aria-label', label); return s0; }
    var s = K.svg(doc, 10, 10, { label: label, cls: 'dp-mk' });
    K.drawGlyph(s, glyphOf(m), 0, 0, 2);
    s.el.setAttribute('data-mark', m.side + ':' + m.kind);
    var title = doc.createElementNS('http://www.w3.org/2000/svg', 'title');
    title.textContent = label;
    s.el.insertBefore(title, s.el.firstChild);
    return s.el;
  }
  /* The form guide: by us and on us, last results in order, newest right. */
  function formGuide(pair) {
    var marks = (pair && pair.marks) || [];
    var box = el('div', 'dp-form');
    box.setAttribute('role', 'list');
    box.setAttribute('aria-label', 'Between us, 14 days, oldest to newest');
    var raids = function (side) { return marks.filter(function (m) { return m.side === side && m.kind !== 'lost' && m.kind !== 'destroyed'; }); };
    var on = raids('on'), by = raids('by');
    if (!on.length && !by.length) {
      var r0 = box.appendChild(el('div', 'dp-fr'));
      r0.setAttribute('role', 'listitem');
      r0.appendChild(el('span', 'xs hint', 'Raids'));
      r0.appendChild(el('span', 'xs', pair && pair.totals ? 'none either way' : 'no record'));
      r0.appendChild(el('span', 'dp-n', pair && pair.totals ? '0' : ''));
      return box;
    }
    [['on', 'On us', on], ['by', 'By us', by]].forEach(function (x) {
      var r = box.appendChild(el('div', 'dp-fr'));
      r.setAttribute('role', 'listitem');
      r.setAttribute('data-side', x[0]);
      r.appendChild(el('span', 'xs hint', x[1]));
      var mk = r.appendChild(el('span', 'dp-mks'));
      if (!x[2].length) mk.appendChild(el('span', 'xs', 'none in 14 d'));
      x[2].slice(-8).forEach(function (m) { mk.appendChild(markSvg(m)); });
      r.appendChild(el('span', 'dp-n', x[2].reduce(function (t, m) { return t + (num(m.count) || 1); }, 0)));
    });
    return box;
  }
  /* What it came to: `took 410 ore · set your mining back ~11 h 49 m · we took 0`. */
  function sumWords(pair) {
    var t = pair && pair.totals;
    if (!t) return 'no record in 14 d';
    var e = t.erased_blocks || {};
    var theirs = [], ours = [];
    if (num(t.ore_lost_g) > 0) theirs.push('took ' + commas(t.ore_lost_g) + ' ore');
    if (e.by_fire_words) theirs.push('set your mining back ' + e.by_fire_words);
    if (num(t.ore_taken_g) > 0) ours.push('we took ' + commas(t.ore_taken_g) + ' ore');
    if (e.dealt_words) ours.push('set back ' + e.dealt_words + ' of theirs');
    if (theirs.length) return theirs.concat(ours.length ? ours : ['we took 0']).join(SEP);
    if (ours.length) return ours.concat(['they took 0']).join(SEP);
    if (num(t.alpha_paid_out_ualpha) > 0) return 'you paid them ' + commas(t.alpha_paid_out_ualpha / 1e6) + ' α';
    return 'nothing taken either way';
  }

  // ── Targets in reach (Military's rows) ───────────────────────────────────
  function readTargets(fresh) {
    if (!fresh && D.targets) return Promise.resolve(D.targets);
    return read0('mcp_war_targets', { sort: 'ore', filter: 'all', page: 0, page_size: 500 }).then(function (t) {
      D.targets = (t && t.rows) || [];
      return D.targets;
    });
  }
  function targetsOf(gid) {
    return (D.targets || []).filter(function (r) { return r && str(r.guild) === gid; })
      .sort(function (a, b) { return (num(b.stored_ore) || 0) - (num(a.stored_ore) || 0); });
  }
  function resting(row) { var g = row && row.gate; return g && g.blocked_by ? str(g.words || g.blocked_by) : null; }
  function bestTarget(gid) { return targetsOf(gid).filter(function (r) { return !resting(r); })[0] || null; }
  function sim(row) {
    var W = window.War && window.War.state;
    var s = W && W.sims && W.sims[str(row.planet)];
    return s && s.sim ? s.sim : null;
  }
  function targetWords(row) {
    var w = [str(row.name || row.player) + SEP + str(row.planet)];
    if (num(row.stored_ore) != null) w.push(commas(row.stored_ore) + ' ore');
    if (row.window && row.window.words) w.push(str(row.window.words));
    return w.join(SEP);
  }

  // ── Standing ▾ (B5/B7) ───────────────────────────────────────────────────
  function write(gid, st) {
    return invoke('mcp_config_set', { domain: 'combat_lists', payload: { action: 'set', kind: 'guild', id: gid, standing: st, label: nameOf(gid) } });
  }
  function resultWords(gid, st) {
    var n = nameOf(gid), p = D.model ? D.model.patrol : {};
    if (st === 'rival') return [n + ' set to Rival' + SEP + 'Patrol hunts them first' + (p.held ? SEP + 'Patrol holding' + SEP + 'the change waits in its hold' : '')];
    if (st === 'ally' || st === 'partner') return [n + ' set to ' + cap(st) + SEP + 'Raid and Patrol never pick them' + SEP + 'on our side only'];
    return [n + SEP + 'no standing' + SEP + 'Raid and Patrol may pick them'];
  }
  function countWords() {
    var c = D.model && D.model.lists && D.model.lists.counts;
    return c ? [str(c.allied_words), str(c.rival_words)].filter(Boolean).join(SEP) : '';
  }
  function resultSlot(o) {
    if (o && typeof o.slot === 'function') return o.slot();
    if (o && o.slot) return o.slot;
    return D.res || D.body;
  }
  function line(slot, res) {
    var T = window.Ticket;
    if (T && T.localLine) return T.localLine(slot, res);
    slot.textContent = '';
    var p = slot.appendChild(el('p', 'res'));
    p.setAttribute('role', 'status');
    put(p, res.words.join(' '));
    return { el: p };
  }
  /* Set a guild's standing, draw the result with Undo (the standing it
   * replaced, set again) and redraw what shows it. */
  function setStanding(gid, st, o) {
    o = o || {};
    var was = standingOf(gid);
    if (was === 'yours') return Promise.resolve(null);
    if (was === st) return Promise.resolve({ words: resultWords(gid, st), same: true });
    var put2 = function (s) { return write(gid, s).then(function () { return load(true); }).then(function () { return redraw(o); }).then(function () { return s; }); };
    return put2(st).then(function () {
      var slot = resultSlot(o);
      var res = {
        act: 'standing', words: resultWords(gid, st).concat(countWords() ? [SEP + countWords()] : []), about: nameOf(gid) + ' set to ' + cap(st),
        undo: function () {
          return put2(was).then(function () {
            return {
              words: [nameOf(gid) + ' back to ' + (was === 'none' ? 'no standing' : cap(was))].concat(countWords() ? [SEP + countWords()] : []),
              redo: function () { return put2(st).then(function () { return { words: resultWords(gid, st) }; }); },
            };
          });
        },
      };
      var ln = line(slot, res);
      if (o.after) o.after(ln);
      return res;
    });
  }
  function closeMenu(focusBack) {
    var m = D.menu;
    if (!m) return;
    D.menu = null;
    if (m.el.parentNode) m.el.parentNode.removeChild(m.el);
    if (m.anchor) { m.anchor.setAttribute('aria-expanded', 'false'); if (focusBack && m.anchor.focus) m.anchor.focus(); }
  }
  /* A menu of radios under its button: ↑↓ move, Enter sets, Esc returns. */
  function menu(anchor, label, items, pick) {
    closeMenu(false);
    var box = el('div', 'menu dp-menu');
    box.setAttribute('role', 'menu');
    box.setAttribute('aria-label', label);
    var btns = items.map(function (it) {
      var b = box.appendChild(btn(it.on ? 'on' : null));
      b.setAttribute('role', it.radio === false ? 'menuitem' : 'menuitemradio');
      if (it.radio !== false) b.setAttribute('aria-checked', it.on ? 'true' : 'false');
      b.setAttribute('data-item', it.key);
      b.appendChild(el('span', 't', it.label));
      if (it.says) { var d = b.appendChild(el('span', 's2', it.says)); d.id = 'dp-m-' + it.key + '-' + (++D.gen); b.setAttribute('aria-describedby', d.id); }
      if (it.na) { b.classList.add('na'); b.setAttribute('aria-disabled', 'true'); }
      b.tabIndex = -1;
      b.addEventListener('click', function () { if (it.na) return; closeMenu(false); pick(it.key); });
      return b;
    });
    box.addEventListener('keydown', function (e) {
      var i = btns.indexOf(doc.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        var j = (i + (e.key === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length;
        btns[j].focus();
      } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(true); }
    });
    if (anchor.parentNode) anchor.parentNode.insertBefore(box, anchor.nextSibling);
    anchor.setAttribute('aria-expanded', 'true');
    D.menu = { el: box, anchor: anchor };
    var on = btns.filter(function (b) { return b.getAttribute('aria-checked') === 'true'; })[0] || btns[0];
    if (on && on.focus) on.focus();
    return box;
  }
  function standingMenu(anchor, gid, o) {
    var st = standingOf(gid);
    var p = D.model ? D.model.patrol : {};
    return menu(anchor, 'Standing of ' + nameOf(gid), STANDINGS.map(function (s) {
      var says = s.says;
      if (s.key === 'rival' && p.held) says += SEP + 'Patrol holding';
      return { key: s.key, label: s.label, says: says, on: st === s.key };
    }), function (k) { setStanding(gid, k, o); });
  }
  /* Target ▸: Patrol on that guild first (the Rival standing: one setting,
   * CANON r13), Resume Patrol while it holds, or Military's Targets. */
  function targetMenu(anchor, gid, o) {
    var st = standingOf(gid);
    var p = D.model ? D.model.patrol : {};
    var n = nameOf(gid);
    var items = [];
    var first = 'Patrol: hunt ' + n + ' first' + (p.bots ? SEP + 'their replicants' : '');
    if (st !== 'rival') items.push({ key: 'patrol', label: first, radio: false, says: st === 'ally' || st === 'partner' ? 'ends ' + cap(st) : null });
    else if (p.held) items.push({ key: 'resume', label: 'Resume Patrol' + SEP + n + ' first', radio: false, says: 'Patrol holding' });
    else items.push({ key: 'patrol', label: first, radio: false, says: 'Patrol hunts them first', na: true });
    items.push({ key: 'targets', label: 'Targets ›', radio: false });
    return menu(anchor, 'Target ' + n, items, function (k) {
      if (k === 'patrol') setStanding(gid, 'rival', o);
      else if (k === 'resume') resumePatrol(gid, o);
      else go('military', 'targets');
    });
  }
  function resumePatrol(gid, o) {
    return invoke('mcp_orders_resume', { ids: ['patrol'] }).then(function () {
      return load(true);
    }).then(function () { return redraw(o); }).then(function () {
      line(resultSlot(o), { act: 'resume', words: ['Resumed Patrol' + SEP + nameOf(gid) + ' first'], about: 'Resumed Patrol',
        undo: function () { return invoke('mcp_orders_hold', { scope: { ids: ['patrol'] } }).then(function () { return load(true); }).then(function () { return redraw(o); }).then(function () { return { words: ['Patrol holding'] }; }); } });
    }, function () { return null; });
  }
  function talk(gid) { return invoke('matrix_open', { subject: gid, draft: null }).catch(function () { return null; }); }
  function trade() { go('industry', 'market'); }

  // ── The list (D1:1) ──────────────────────────────────────────────────────
  function groups(m) {
    var l = m.lists || {};
    var seen = {};
    m.yours.forEach(function (g) { seen[g] = 1; });
    var allied = (l.allied || []).filter(function (a) { return a && !seen[str(a.guild_id)]; });
    var pick = function (kind) { return allied.filter(function (a) { return str(a.kind || 'ally') === kind; }).map(function (a) { seen[str(a.guild_id)] = 1; return str(a.guild_id); }); };
    var allies = pick('ally'), partners = pick('partner');
    var rivals = (l.rival_guilds || []).map(function (r) { return str(r.guild_id); }).filter(function (g) { if (seen[g]) return false; seen[g] = 1; return true; });
    var met = Object.keys(m.pairs).filter(function (g) {
      if (seen[g] || g === 'noGuild') return false;
      var t = m.pairs[g].totals, mk = m.pairs[g].marks || [];
      return mk.length || (t && ((num(t.raids_by && t.raids_by.total) || 0) + (num(t.raids_on && t.raids_on.total) || 0)) > 0);
    });
    return { allies: allies, partners: partners, rivals: rivals, met: met };
  }
  function col(title, n, key, cls) {
    var p = el('section', 'pnl dp-col' + (cls ? ' ' + cls : ''));
    p.setAttribute('data-group', key);
    var h = p.appendChild(el('div', 'pnl-h'));
    var h2 = h.appendChild(el('h2', 't', title + SEP + n));
    h2.id = 'dp-g-' + key;
    p.setAttribute('aria-labelledby', h2.id);
    h.appendChild(el('span', 'xs hint', '14 d'));
    h.appendChild(el('span', 'grow'));
    p.appendChild(el('div', 'pnl-b'));
    return p;
  }
  function pill(st) {
    if (st === 'rival') return el('span', 'pill them std', 'Rival');
    if (st === 'ally') return el('span', 'pill dp-ally', 'Ally');
    if (st === 'partner') return el('span', 'pill you', 'Partner');
    return null;
  }
  /* The guild's face: its owner's portrait when the members read has it,
   * else the guild mark (an owner not met). */
  function banner(gid, st) {
    var b = el('div', 'dp-ban' + (st === 'rival' ? ' them' : st === 'ally' || st === 'partner' ? ' you' : ''));
    b.setAttribute('role', 'img');
    var f = D.detail[gid] || {};
    var pf = b.appendChild(el('span', 'dp-pf s72'));
    var P = window.StructsPfp;
    if (f.owner && f.ownerPfp && P && P.fillPortrait) P.fillPortrait(pf, f.ownerPfp);
    else { var im = pf.appendChild(el('img', 'dp-gm')); im.src = 'img/sui/icon/icon-players.png'; im.alt = ''; }
    b.setAttribute('aria-label', nameOf(gid) + ': ' + (f.owner ? 'owner ' + (f.ownerName || f.owner) : 'the guild mark, owner not met'));
    return b;
  }
  function facts(gid, st) {
    var m = D.model, f = D.detail[gid] || {};
    var w = [];
    if (m.members[gid] != null) w.push(commas(m.members[gid]) + ' members');
    if (f.online != null) w.push(commas(f.online) + ' online');
    if (m.kw[gid] != null) w.push(commas(m.kw[gid] / 1e6) + ' kW in');
    var says = standingSays(st);
    if (says && st === 'rival') w.push(says);
    return w.join(SEP);
  }
  function placeWords(gid) {
    var p = D.model.place[gid];
    if (!p) return null;
    var o = p.rank === 1 ? '1st' : p.rank === 2 ? '2nd' : p.rank === 3 ? '3rd' : p.rank + 'th';
    return o + SEP + commas(p.points) + (p.led && p.led.length ? SEP + 'leads ' + p.led.join(', ') : '');
  }
  function contestLine(gid) {
    var w = placeWords(gid);
    if (!w) return null;
    var d = el('div', 'dp-sb xs', w);
    d.setAttribute('data-ctx', 'contest');
    return d;
  }
  function compareBox(gid) {
    var lab = el('label', 'ckl dp-cmp');
    var ck = lab.appendChild(btn('ck'));
    ck.setAttribute('role', 'checkbox');
    var on = D.checked.indexOf(gid) >= 0;
    ck.setAttribute('aria-checked', on ? 'true' : 'false');
    ck.setAttribute('aria-label', 'Compare ' + nameOf(gid));
    ck.setAttribute('data-compare', gid);
    lab.appendChild(el('span', 'xs', 'Compare'));
    ck.addEventListener('click', function (e) {
      e.preventDefault();
      var i = D.checked.indexOf(gid);
      if (i >= 0) D.checked.splice(i, 1); else { D.checked.push(gid); if (D.checked.length > 2) D.checked.shift(); }
      draw();
    });
    return lab;
  }
  function presence(gid, group) {
    var st = standingOf(gid);
    var card = el('div', 'dp-pres' + (D.checked.indexOf(gid) >= 0 ? ' sel' : ''));
    card.setAttribute('data-guild', gid);
    card.setAttribute('role', 'region');
    card.appendChild(banner(gid, st));
    var nm = card.appendChild(el('div', 'dp-nm'));
    var a = nm.appendChild(el('a', 'ref t dp-nmt'));
    a.href = 'javascript:void(0)';
    put(a, [nameOf(gid) + SEP, idSpan(gid)]);
    a.id = 'dp-n-' + gid.replace(/[^0-9-]/g, '');
    card.setAttribute('aria-labelledby', a.id);
    a.addEventListener('click', function (e) { e.preventDefault(); open(gid); });
    var pl = pill(st);
    if (pl) nm.appendChild(pl);
    nm.appendChild(compareBox(gid));
    var fw = facts(gid, st);
    if (fw) card.appendChild(el('p', 's2 dp-facts', fw));
    var cl = contestLine(gid);
    if (cl) card.appendChild(cl);
    var pair = D.model.pairs[gid] || null;
    card.appendChild(formGuide(pair));
    card.appendChild(el('p', 's2 dp-sum', sumWords(pair)));
    var acts = card.appendChild(el('div', 'btns dp-acts'));
    if (st === 'ally' || st === 'partner') {
      var al = alliedOf(gid);
      var since = al ? sinceWord(al.since_ms) : null;
      card.insertBefore(el('p', 's2 dp-why', cap(st) + (since ? ' since ' + since : '') + SEP + 'never picked'), acts);
      var tr = acts.appendChild(opn('Trade'));
      tr.setAttribute('data-act', 'trade');
      tr.addEventListener('click', trade);
    } else {
      var best = bestTarget(gid);
      if (best) {
        card.insertBefore(el('p', 's2 dp-why', targetWords(best)), acts);
        var tg = acts.appendChild(opn('Target ' + nameOf(gid)));
        tg.setAttribute('data-act', 'target');
        tg.setAttribute('aria-haspopup', 'menu');
        tg.addEventListener('click', function () { targetMenu(tg, gid); });
      }
    }
    var tk = acts.appendChild(opn('Talk'));
    tk.setAttribute('data-act', 'talk');
    tk.addEventListener('click', function () { talk(gid); });
    var sb = acts.appendChild(opn('Standing', '▾'));
    sb.setAttribute('data-act', 'standing');
    sb.setAttribute('aria-haspopup', 'menu');
    sb.setAttribute('aria-expanded', 'false');
    sb.setAttribute('aria-label', 'Standing of ' + nameOf(gid) + ', menu');
    sb.addEventListener('click', function () { standingMenu(sb, gid); });
    return card;
  }
  function yoursCol(m, gr) {
    var p = col('Yours', m.yours.length, 'yours', 'you');
    var b = p.querySelector('.pnl-b');
    var list = b.appendChild(el('div'));
    list.setAttribute('role', 'list');
    list.setAttribute('aria-label', 'Yours, ' + m.yours.length);
    m.yours.forEach(function (g) {
      var r = list.appendChild(el('div', 'row'));
      r.setAttribute('role', 'listitem');
      r.setAttribute('data-guild', g);
      var who = r.appendChild(el('span', 'who'));
      var a = who.appendChild(el('a', 'ref t'));
      a.href = 'javascript:void(0)';
      put(a, [nameOf(g) + SEP, idSpan(g)]);
      a.addEventListener('click', function (e) { e.preventDefault(); nav('guild', g); });
      var pw = placeWords(g);
      if (pw) { var s = who.appendChild(el('span', 's2', pw)); s.setAttribute('data-ctx', 'contest'); }
      r.appendChild(el('span', g === m.own ? 'pill fill-you' : 'pill you', g === m.own ? 'Guild' : 'Yours'));
    });
    var c = (m.lists && m.lists.counts) || {};
    var al = b.appendChild(el('p', 'xs dp-allied', 'Allies ' + (num(c.allies) || 0) + SEP + 'Partners ' + (num(c.partners) || 0)));
    al.setAttribute('aria-label', 'Allies, ' + (num(c.allies) || 0) + '; Partners, ' + (num(c.partners) || 0));
    gr.allies.forEach(function (g) {
      var r = b.appendChild(el('div', 'row'));
      r.setAttribute('data-guild', g);
      r.setAttribute('data-ally', '');
      var who = r.appendChild(el('span', 'who'));
      var a = who.appendChild(el('a', 'ref t'));
      a.href = 'javascript:void(0)';
      put(a, [nameOf(g) + SEP, idSpan(g)]);
      a.addEventListener('click', function (e) { e.preventDefault(); open(g); });
      var since = alliedOf(g) ? sinceWord(alliedOf(g).since_ms) : null;
      if (since) who.appendChild(el('span', 's2', 'Ally since ' + since));
      r.appendChild(el('span', 'pill dp-ally', 'Ally'));
    });
    return p;
  }
  function listView(body, m) {
    var gr = groups(m);
    var head = body.appendChild(el('div', 'row dp-head'));
    head.appendChild(el('span', 'xs hint', 'between us' + SEP + '14 d' + SEP + dayWord(nowMs() - 14 * DAY) + ' to now'));
    var cw = countWords();
    if (cw) { var c = head.appendChild(el('span', 'xs dp-counts', cw)); c.setAttribute('data-counts', ''); }
    head.appendChild(el('span', 'grow'));
    if (D.checked.length === 2) {
      var cb = head.appendChild(opn('Compare 2'));
      cb.setAttribute('data-act', 'compare');
      cb.setAttribute('aria-label', 'Compare 2: ' + D.checked.map(nameOf).join(' and '));
      cb.addEventListener('click', function () { D.view = 'compare'; draw(); });
    }
    var grid = body.appendChild(el('div', 'dp-g4'));
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', 'Diplomacy');
    grid.appendChild(yoursCol(m, gr));
    [['partners', 'Partners', gr.partners, null], ['rivals', 'Rival guilds', gr.rivals, 'them'], ['met', 'Met in raids', gr.met, null]].forEach(function (x) {
      var p = grid.appendChild(col(x[1], x[2].length, x[0], x[3]));
      var b = p.querySelector('.pnl-b');
      if (!x[2].length) b.appendChild(el('p', 'hint', 'none'));
      x[2].forEach(function (g) { b.appendChild(presence(g, x[0])); });
    });
    if (gr.allies.length) {
      var ap = grid.appendChild(col('Allies', gr.allies.length, 'allies', 'you'));
      gr.allies.forEach(function (g) { ap.querySelector('.pnl-b').appendChild(presence(g, 'allies')); });
    }
    var K = window.PixelKit;
    if (K && K.contest) K.contest(body, !!m.contest);
  }
  /* A card's owner face and online count, read once per guild shown. */
  function details(ids) {
    var want = ids.filter(function (g) { return !D.detail[g]; });
    if (!want.length) return Promise.resolve(false);
    return Promise.all(want.map(function (g) {
      return Promise.all([read0('terminal_guild_members', { guildId: g }), read0('matrix_refs', { ids: [g] })]).then(function (r) {
        var rows = (r[0] && r[0].members) || [];
        var ref = ((r[1] && r[1].refs) || []).filter(function (x) { return x && str(x.id) === g; })[0] || {};
        var owner = ref.owner && ref.owner.id ? str(ref.owner.id) : null;
        var orow = owner ? rows.filter(function (x) { return x && str(x.player_id) === owner; })[0] : null;
        var online = rows.length ? rows.filter(function (x) { return x && (x.online === true || (num(x.quiet_blocks) != null && x.quiet_blocks <= 600)); }).length : null;
        D.detail[g] = { members: rows, online: online, owner: owner, ownerName: ref.owner ? str(ref.owner.name || '') : '', ownerPfp: orow ? str(orow.pfp || '') : '' };
      });
    })).then(function () { return true; });
  }

  // ── Compare (D1:2) ───────────────────────────────────────────────────────
  function compareView(body, m) {
    var ids = D.checked.slice(0, 2);
    var box = body.appendChild(el('div', 'col dp-compare'));
    box.setAttribute('role', 'region');
    box.setAttribute('aria-label', 'Compare ' + ids.map(nameOf).join(' and '));
    var head = box.appendChild(el('div', 'row dp-head'));
    head.appendChild(el('span', 'xs hint', 'compare' + SEP + '2 checked'));
    head.appendChild(el('span', 'grow'));
    var close = head.appendChild(btn('lb', 'Close'));
    close.setAttribute('aria-label', 'Close compare');
    close.setAttribute('data-act', 'close');
    close.addEventListener('click', back);
    var two2 = box.appendChild(el('div', 'grid2 dp-cmp2'));
    ids.forEach(function (g, i) {
      var st = standingOf(g);
      var p = two2.appendChild(el('section', 'pnl' + (i ? ' them' : '')));
      p.setAttribute('data-guild', g);
      var b = p.appendChild(el('div', 'pnl-b'));
      b.appendChild(banner(g, st));
      var nm = b.appendChild(el('div', 'dp-nm'));
      var a = nm.appendChild(el('a', 'ref t dp-nmt'));
      a.href = 'javascript:void(0)';
      put(a, [nameOf(g) + SEP, idSpan(g)]);
      a.addEventListener('click', function (e) { e.preventDefault(); open(g); });
      var pl = pill(st);
      if (pl) nm.appendChild(pl);
      var pw = placeWords(g);
      if (pw) { var cs = nm.appendChild(el('span', 'xs', pw)); cs.setAttribute('data-ctx', 'contest'); }
      var f = D.detail[g] || {};
      var w = [];
      if (f.online != null && m.members[g] != null) w.push(commas(f.online) + ' of ' + commas(m.members[g]) + ' online');
      else if (m.members[g] != null) w.push(commas(m.members[g]) + ' members');
      if (m.kw[g] != null) w.push(commas(m.kw[g] / 1e6) + ' kW in');
      var t = (m.pairs[g] || {}).totals;
      if (t && !(num(t.raids_on && t.raids_on.total) > 0)) w.push('never raided us');
      if (st === 'rival') w.push(standingSays('rival'));
      b.appendChild(el('p', 's2', w.join(SEP)));
      var best = bestTarget(g);
      var acts = b.appendChild(el('div', 'btns'));
      if (best) {
        b.insertBefore(el('p', 's2 dp-why', targetWords(best) + (num(best.defenders) != null ? SEP + best.defenders + (best.defenders === 1 ? ' defender' : ' defenders') : '')), acts);
        var rb = acts.appendChild(btn('btn' + (i === 0 ? ' pri' : '')));
        rb.setAttribute('data-act', 'raid');
        rb.setAttribute('data-planet', str(best.planet));
        put(rb, ['Raid ' + str(best.name || best.player) + SEP + str(best.planet) + ' ', el('span', 'opn', '▸')]);
        rb.addEventListener('click', function () { if (window.War && window.War.raid) window.War.raid({ planet: str(best.planet) }); });
      } else b.insertBefore(el('p', 's2 hint', 'no planet in reach'), acts);
      var more = acts.appendChild(btn('door more', '⋯'));
      more.setAttribute('aria-haspopup', 'menu');
      more.setAttribute('aria-label', nameOf(g) + ', more');
      more.addEventListener('click', function () {
        menu(more, nameOf(g) + ', more', [{ key: 'target', label: 'Target ▸', radio: false }, { key: 'talk', label: 'Talk ▸', radio: false }, { key: 'standing', label: 'Standing ▾', radio: false }], function (k) {
          if (k === 'target') targetMenu(more, g); else if (k === 'talk') talk(g); else standingMenu(more, g);
        });
      });
    });
    box.appendChild(headToHead(ids, m));
    box.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); back(); } });
  }
  /* Head to head: one titled group a unit. Bars in V1's paired-bar part:
   * the first guild solid, the second its dither. A zero is its words. */
  function headToHead(ids, m) {
    var K = window.PixelKit;
    var p = el('section', 'pnl dp-h2h');
    var hd = p.appendChild(el('div', 'pnl-h'));
    var h2 = hd.appendChild(el('h2', 't', 'Head to head'));
    h2.id = 'dp-h2h-h';
    p.setAttribute('aria-labelledby', h2.id);
    hd.appendChild(el('span', 'xs hint', 'now'));
    hd.appendChild(el('span', 'grow'));
    var tbBtn = hd.appendChild(btn('lb', 'Table'));
    tbBtn.setAttribute('aria-pressed', 'false');
    var b = p.appendChild(el('div', 'pnl-b'));
    var rows = [];
    var get = function (g, f) { var t = (m.pairs[g] || {}).totals; return t ? f(t) : null; };
    var group = function (title, list) {
      b.appendChild(el('h3', 'xs hint dp-grp', title));
      list.forEach(function (r) {
        rows.push(r);
        var row = b.appendChild(el('div', 'dp-pr'));
        row.setAttribute('data-row', r.key);
        row.appendChild(el('span', 'xs', r.label));
        var vals = row.appendChild(el('span', 'dp-pl'));
        var hi = Math.max(1, num(r.v[0]) || 0, num(r.v[1]) || 0);
        ids.forEach(function (g, i) {
          var v = r.v[i];
          var line2 = vals.appendChild(el('span', 's2'));
          if (K && K.svg && num(v) > 0) {
            var s = K.svg(doc, 60, 4, {});
            s.rect(0, 0, Math.max(1, Math.round(60 * num(v) / hi)), 4, i ? ['dither', 'v-ftb', 'v-ft'] : 'v-ft');
            line2.appendChild(s.el);
            line2.appendChild(doc.createTextNode(' '));
          }
          put(line2, v == null ? 'no record' : (r.words ? r.words(v, i) : commas(v)));
        });
        vals.setAttribute('role', 'img');
        vals.setAttribute('aria-label', r.label + ': ' + ids.map(function (g, i) { return nameOf(g) + ' ' + (r.v[i] == null ? 'no record' : (r.words ? r.words(r.v[i], i) : commas(r.v[i]))); }).join('; '));
      });
    };
    group('What a raid wins', [{
      key: 'ore', label: 'Ore a raid brings home',
      v: ids.map(function (g) { var t = bestTarget(g); return t ? num(t.stored_ore) : null; }),
      words: function (v, i) {
        var t = bestTarget(ids[i]), s = t ? sim(t) : null;
        return (s && num(s.expected_ore) != null ? '~' + commas(s.expected_ore) + ' of ' : '') + commas(v) + (s && s.of ? SEP + 'lands ' + s.lands_first + ' of ' + s.of : '');
      },
    }]);
    group('Between us' + SEP + '14 d', [
      { key: 'raids_on', label: 'Raids on us', v: ids.map(function (g) { return get(g, function (t) { return num(t.raids_on && t.raids_on.total); }); }),
        words: function (v, i) { var t = (m.pairs[ids[i]] || {}).totals || {}; var o = t.raids_on || {}; return commas(v) + (v > 0 ? ['landed', 'repelled', 'left'].filter(function (k) { return num(o[k]) > 0; }).map(function (k) { return SEP + k + ' ' + commas(o[k]); }).join('') : ''); } },
      { key: 'ore_lost', label: 'Ore they took from us', v: ids.map(function (g) { return get(g, function (t) { return num(t.ore_lost_g); }); }) },
      { key: 'ore_taken', label: 'Ore we took from them', v: ids.map(function (g) { return get(g, function (t) { return num(t.ore_taken_g); }); }) },
    ]);
    var ro = b.appendChild(K && K.readout ? K.readout(doc, { id: 'dp-h2h-ro' }) : el('div', 'v-tip st'));
    if (ro.set) ro.set({ values: ['now' + SEP + hhmm(nowMs())].concat(ids.map(function (g) { var t = bestTarget(g); return nameOf(g) + ' ' + (t ? str(t.name || t.player) + SEP + (t.window && t.window.words ? str(t.window.words) : '') : 'no planet in reach'); })) });
    if (K && K.table) {
      var tb = K.table(doc, { caption: 'Head to head', cols: ['Row'].concat(ids.map(nameOf)), rows: rows.map(function (r) { return [r.label].concat(r.v.map(function (v, i) { return v == null ? 'no record' : (r.words ? r.words(v, i) : commas(v)); })); }) });
      p.appendChild(tb);
      K.tableToggle(tbBtn, b, tb);
    }
    return p;
  }

  // ── A guild open (D1:3, 3a, 4) ───────────────────────────────────────────
  function guildView(body, m, gid) {
    var st = standingOf(gid);
    var box = body.appendChild(el('div', 'col dp-open'));
    box.setAttribute('data-open', gid);
    box.setAttribute('role', 'region');
    box.setAttribute('aria-label', nameOf(gid) + ' ' + gid + ', between us');
    box.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      var T = window.Ticket;
      if ((T && T.current) || D.menu) return;
      e.preventDefault();
      back();
    });
    box.appendChild(guildHead(gid, st, m));
    var g2 = box.appendChild(el('div', 'dp-g2w'));
    var left = g2.appendChild(el('div', 'col'));
    var right = g2.appendChild(el('div', 'col'));
    var chartHost = left.appendChild(el('div', 'dp-chart-host'));
    var acct = left.appendChild(el('div', 'dp-acct-host'));
    var gen = D.gen;
    return read0('mcp_diplomacy', { window: D.window, guild: gid, yours: m.yours }).then(function (d) {
      if (gen !== D.gen) return null;
      var g = d && d.guilds && d.guilds[0] && str(d.guilds[0].guild_id) === gid ? d.guilds[0] : null;
      chartHost.appendChild(chartCard(gid, d, g));
      acct.appendChild(accountCard(gid, d, g));
      right.appendChild(reachCard(gid));
      right.appendChild(peopleCard(gid, g));
      var K = window.PixelKit;
      if (K && K.contest) K.contest(box, !!m.contest);
      return chronicle(gid, g).then(function (c) { right.appendChild(c); return gen; });
    });
  }
  function guildHead(gid, st, m) {
    var p = el('section', 'pnl dp-hdp' + (st === 'rival' ? ' them' : ''));
    var b = p.appendChild(el('div', 'pnl-b dp-hd'));
    b.appendChild(banner(gid, st));
    var mid = b.appendChild(el('div', 'col'));
    var nm = mid.appendChild(el('div', 'dp-nm'));
    var h2 = nm.appendChild(el('h2', 't dp-nmt'));
    put(h2, [nameOf(gid) + SEP, idSpan(gid)]);
    h2.id = 'dp-open-h';
    var pl = pill(st);
    if (pl) nm.appendChild(pl);
    var w = [];
    if (st === 'rival') { var rg = rivalOf(gid); var since = rg ? sinceWord(rg.since_ms) : null; w.push('Rival guild' + (since ? ' since ' + since : '') + SEP + 'Patrol hunts them first'); }
    else if (st === 'ally' || st === 'partner') { var al = alliedOf(gid); var s2 = al ? sinceWord(al.since_ms) : null; w.push(cap(st) + (s2 ? ' since ' + s2 : '') + SEP + 'never picked'); }
    else w.push('No standing' + SEP + 'Raid and Patrol may pick them');
    var f = D.detail[gid] || {};
    if (m.members[gid] != null) w.push(commas(m.members[gid]) + ' members' + (f.online != null ? SEP + commas(f.online) + ' online' : ''));
    mid.appendChild(el('p', 's2 dp-standing', w.join(SEP)));
    var cl = contestLine(gid);
    if (cl) mid.appendChild(cl);
    var bar = b.appendChild(el('div', 'btns dp-hdb'));
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Verbs');
    var tg = bar.appendChild(opn('Target ' + nameOf(gid)));
    tg.setAttribute('data-act', 'target');
    tg.setAttribute('aria-haspopup', 'menu');
    tg.addEventListener('click', function () { targetMenu(tg, gid); });
    var tk = bar.appendChild(opn('Talk'));
    tk.setAttribute('data-act', 'talk');
    tk.addEventListener('click', function () { talk(gid); });
    var p0 = m.patrol || {};
    if (st === 'rival' && p0.held) {
      var rs = bar.appendChild(btn('btn sm pri'));
      put(rs, ['Resume Patrol' + SEP + nameOf(gid) + ' first ', el('span', 'opn', '▸')]);
      rs.setAttribute('data-act', 'resume');
      rs.setAttribute('aria-label', 'Resume Patrol, ' + nameOf(gid) + ' first');
      var hold = el('p', 's2 dp-held', `Patrol holding${SEP}on Resume, hunts their ${p0.bots ? 'replicants' : 'members'} first`);
      hold.id = 'dp-held-' + (++D.gen);
      rs.setAttribute('aria-describedby', hold.id);
      rs.addEventListener('click', function () { resumePatrol(gid); });
      mid.appendChild(hold);
    }
    var sb = bar.appendChild(opn('Standing', '▾'));
    sb.setAttribute('data-act', 'standing');
    sb.setAttribute('aria-haspopup', 'menu');
    sb.setAttribute('aria-expanded', 'false');
    sb.setAttribute('aria-label', 'Standing of ' + nameOf(gid) + (st !== 'none' ? ': ' + cap(st) : '') + ', menu');
    sb.addEventListener('click', function () { standingMenu(sb, gid); });
    var more = bar.appendChild(btn('door more', '⋯'));
    more.setAttribute('aria-haspopup', 'menu');
    more.setAttribute('aria-label', nameOf(gid) + ', more');
    more.addEventListener('click', function () {
      menu(more, nameOf(gid) + ', more', [{ key: 'trade', label: 'Trade ▸', radio: false }, { key: 'public', label: 'Their public page ›', radio: false }], function (k) {
        if (k === 'trade') trade(); else nav('guild', gid);
      });
    });
    return p;
  }
  /* Running sums over the slots: a gap is null and the line breaks; after it
   * the sum goes on from what was known (never filled in). */
  function running(vals) {
    var out = [], sum = 0, seen = false;
    (vals || []).forEach(function (v) {
      if (v == null) { out.push(null); return; }
      sum += num(v) || 0; seen = true; out.push(sum);
    });
    return seen ? out : out.map(function () { return null; });
  }
  /* Blocks → hours at the pace the app worded the totals at (mcp_diplomacy's
   * block_ms), so the chart and the account say the same hours. */
  function hoursOf(blocks, blockMs) {
    return num(blocks) == null || !(num(blockMs) > 0) ? null : num(blocks) * num(blockMs) / 3600000;
  }
  function hoursWords(h) {
    if (h == null) return 'no record';
    var mins = Math.round(h * 60);
    if (!mins) return '0';
    return '~' + (mins >= 60 ? Math.floor(mins / 60) + ' h ' : '') + (mins % 60) + ' m';
  }
  /* The between-us chart: two stepped panes sharing time (ore taken, mining
   * hours erased by fire), then the raid and hull lanes. 6-hour slots from the
   * pair rollup; before its first day the "no record" gap. */
  function chartCard(gid, d, g) {
    var K = window.PixelKit;
    var p = el('section', 'pnl dp-between');
    p.setAttribute('data-card', 'between');
    var hd = p.appendChild(el('div', 'pnl-h'));
    var h2 = put(hd.appendChild(el('h2', 't')), ['Between us ', el('span', 'xs hint', nameOf(D.model.own) + SEP + nameOf(gid))]);
    h2.id = 'dp-between-h';
    p.setAttribute('aria-labelledby', h2.id);
    hd.appendChild(el('span', 'grow'));
    hd.appendChild(ladder(gid));
    var tbBtn = hd.appendChild(btn('lb', 'Table'));
    tbBtn.setAttribute('aria-pressed', 'false');
    var b = p.appendChild(el('div', 'pnl-b'));
    if (!d || !g || !g.series || !K) { b.appendChild(el('p', 'hint', 'Between us not read')); return p; }
    var bins = d.bins || [], n = bins.length, bin = num(d.bin_ms) || 21600000;
    var se = g.series;
    var col2 = Math.max(2, Math.floor(300 / Math.max(1, n)));
    var LW = 44, W = LW + n * col2 + 2;   // the lanes' names sit in the 88 px gutter
    var a = K.axis({ start: bins[0], bin: bin, n: n, x0: LW, col: col2, now: d.now_ms });
    var oreThey = running(se.ore_lost), oreWe = running(se.ore_taken);
    var hrsThey = running((se.erased_by_fire || []).map(function (v) { return v == null ? null : hoursOf(v, d.block_ms); }));
    var hrsWe = running((se.erased_dealt || []).map(function (v) { return v == null ? null : hoursOf(v, d.block_ms); }));
    var marks = g.marks || [];
    var lanes = [
      ['By us', marks.filter(function (x) { return x.side === 'by' && x.kind !== 'destroyed'; })],
      ['On us', marks.filter(function (x) { return x.side === 'on' && x.kind !== 'lost'; })],
      ['Hulls ours', marks.filter(function (x) { return x.kind === 'lost'; })],
      ['Hulls theirs', marks.filter(function (x) { return x.kind === 'destroyed'; })],
    ];
    var PANE = 24, LANE = K.LANE || 12;
    var H = 2 + (PANE + 16) * 2 + lanes.length * LANE + 22;
    var label = summaryWords(gid, d, g);
    var ch = K.chart(doc, { w: W, h: H, label: label });
    var s = ch.svg;
    var top = 2;
    var pane = function (title, they, we, fmt) {
      var hi = Math.max(1, Math.max.apply(null, they.concat(we).filter(function (v) { return v != null; }).concat([0])));
      // A pane's name sits on its own line above it, never over a line.
      ch.lab(title, 0, top, 'xs hint');
      top += 10;
      var r1 = K.drawStep(s, a, { top: top + 2, bottom: top + PANE, min: 0, max: hi, values: they, cls: 'v-ft' });
      K.drawStep(s, a, { top: top + 2, bottom: top + PANE, min: 0, max: hi, values: we, cls: 'v-fy' });
      var lastThey = they.filter(function (v) { return v != null; }).pop(), lastWe = we.filter(function (v) { return v != null; }).pop();
      if (r1.end) ch.lab(fmt(lastThey, 'they'), Math.min(W - 30, r1.end.x + 1), Math.max(0, r1.end.y - 6), 'xs');
      top += PANE + 6;
      return [lastThey, lastWe];
    };
    var ore = pane('Ore taken', oreThey, oreWe, function (v) { return 'they took ' + commas(v || 0); });
    var hrs = pane('Mining hours erased by fire', hrsThey, hrsWe, function (v) { return hoursWords(v); });
    lanes.forEach(function (ln) {
      ch.lab(ln[0], 0, top, 'xs hint');
      var res = K.drawLane(s, a, { top: top, marks: ln[1].map(function (x) { return { t: num(x.t_ms), glyph: glyphOf(x) }; }) });
      top += Math.max(LANE, res.height);
    });
    // Dates at midnight, every second day; now at the end.
    var t0 = new Date(bins[0]); t0.setHours(0, 0, 0, 0);
    for (var t = t0.getTime() + DAY, k = 0; t < (num(d.now_ms) || nowMs()); t += DAY, k++) {
      if (k % 2) continue;
      var x = a.at(t);
      if (x > LW && x < W - 44) ch.lab(dayWord(t), x, top + 2, 'xs hint c');
    }
    ch.lab('now ' + hhmm(num(d.now_ms) || nowMs()), W - 2, top + 2, 'xs r');
    b.appendChild(ch.el);
    var first = num(d.gap_until_ms);
    if (first == null) b.appendChild(K.noRecord(doc)).setAttribute('data-norecord', '');
    else if (first > bins[0]) b.appendChild(K.noRecord(doc, dayWord(first))).setAttribute('data-norecord', '');
    var lg = K.legend(doc, { aria: 'Legend', items: ['landed_on_us', 'repelled', 'defeated', 'left', 'lost', 'destroyed'].map(function (gl) {
      var G = window.StructsGlyphs;
      return { mark: G && G.swatch ? G.swatch(doc, gl) : null, word: { landed_on_us: 'landed on us', repelled: 'repelled', defeated: 'defeated', left: 'left', lost: 'ours lost', destroyed: 'theirs lost' }[gl] };
    }) });
    b.appendChild(lg);
    var ro = b.appendChild(K.readout(doc, { id: 'dp-between-ro' }));
    var at = function (i) {
      var bi = Math.max(0, Math.min(n - 1, i));
      var when = i >= n - 1 ? 'now' + SEP + dayWord(num(d.now_ms) || nowMs()) + ' ' + hhmm(num(d.now_ms) || nowMs()) : dayWord(bins[bi]) + ' ' + hhmm(bins[bi]);
      if (oreThey[bi] == null) return [when, 'no record'];
      return [when, 'ore: they took ' + commas(oreThey[bi]) + ', we took ' + commas(oreWe[bi] || 0),
        'by fire: ' + hoursWords(hrsThey[bi]) + ' of ours, ' + hoursWords(hrsWe[bi]) + ' of theirs'];
    };
    ro.set({ values: at(n - 1).map(function (v, i) { return i ? SEP + v : v; }) });
    K.keys(ch.el, { n: n, perHour: 1, readout: ro, onMove: function (i) { ro.set({ values: at(i).map(function (v, j) { return j ? SEP + v : v; }) }); }, onLeave: function () { ro.set({ values: at(n - 1) }); } });
    var tb = K.table(doc, { caption: 'Between us, by day', cols: ['Day', 'Raids by us', 'Raids on us', 'Ore we took', 'Ore they took', 'Hulls theirs', 'Hulls ours'], rows: dayRows(bins, se) });
    b.appendChild(tb);
    K.tableToggle(tbBtn, ch.el, tb);
    return p;
  }
  function dayRows(bins, se) {
    var days = [], idx = {};
    bins.forEach(function (t, i) {
      var k = dayWord(t);
      if (!(k in idx)) { idx[k] = days.length; days.push({ k: k, v: null }); }
      var row = days[idx[k]];
      if (se.ore_lost && se.ore_lost[i] == null) return;
      if (!row.v) row.v = [0, 0, 0, 0, 0, 0];
      ['raids_by', 'raids_on', 'ore_taken', 'ore_lost', 'hulls_killed', 'hulls_lost'].forEach(function (key, j) { row.v[j] += num(se[key] && se[key][i]) || 0; });
    });
    return days.map(function (d) { return [d.k].concat(d.v ? d.v.map(function (x) { return commas(x); }) : ['no record', '', '', '', '', '']); });
  }
  function summaryWords(gid, d, g) {
    var t = g && g.totals;
    var head = 'Between ' + nameOf(D.model.own) + ' and ' + nameOf(gid) + ', ' + str(d && d.window || D.window).replace('d', ' days') + ' to now.';
    if (!t) return head + ' No record.';
    var e = t.erased_blocks || {};
    var w = [head, 'Ore taken: they took ' + commas(t.ore_lost_g) + '; we took ' + commas(t.ore_taken_g) + '.',
      'Mining hours erased by fire: ' + (e.by_fire_words || '0') + ' of ours; ' + (e.dealt_words || '0') + ' of theirs.',
      'Raids by us ' + commas(t.raids_by && t.raids_by.total) + ', on us ' + commas(t.raids_on && t.raids_on.total) + '.',
      'Hulls lost, ours ' + commas(t.hulls_lost) + ', theirs ' + commas(t.hulls_killed) + '.'];
    (g.marks || []).forEach(function (m) { w.push(markWords(m) + '.'); });
    return w.join(' ');
  }
  /* The window ladder: 7d · 14d · 30d answer from the rollup; the shorter
   * rungs are kept in 6-hour slots and stay dim. */
  function ladder(gid) {
    var seg = el('div', 'seg sm');
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', 'Window');
    var d = el('span', 'sr', 'kept in 6-hour slots');
    d.id = 'dp-rung-d';
    seg.appendChild(d);
    RUNGS.forEach(function (r) {
      var on = r[0] === D.window;
      var b = seg.appendChild(btn(on ? 'on' : null, r[0]));
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.setAttribute('data-rung', r[0]);
      b.tabIndex = on ? 0 : -1;
      if (!r[1]) { b.setAttribute('aria-disabled', 'true'); b.classList.add('na'); b.setAttribute('aria-describedby', d.id); return; }
      b.addEventListener('click', function () { if (D.window === r[0]) return; D.window = r[0]; draw(); });
    });
    return seg;
  }
  /* The war account, By fire: each row names what each side did, in its own
   * unit (ore is ore, never priced in α). */
  function accountCard(gid, d, g) {
    var K = window.PixelKit;
    var p = el('section', 'pnl dp-acc');
    p.setAttribute('data-card', 'account');
    var hd = p.appendChild(el('div', 'pnl-h'));
    var h2 = hd.appendChild(el('h2', 't', 'By fire' + SEP + str(d && d.window || D.window).replace('d', ' d')));
    h2.id = 'dp-acc-h';
    p.setAttribute('aria-labelledby', h2.id);
    hd.appendChild(el('span', 'grow'));
    if (K && K.legend) {
      hd.appendChild(K.legend(doc, { aria: 'Sides', items: [
        { mark: K.swatch(doc, function (s) { s.rect(0, 0, 8, 8, 'v-fy'); }), word: 'by us' },
        { mark: K.swatch(doc, function (s) { s.rect(0, 0, 8, 8, 'v-ft'); }), word: 'by them' }] }));
    }
    var b = p.appendChild(el('div', 'pnl-b'));
    var t = g && g.totals;
    if (!t) { b.appendChild(el('p', 'hint', 'no record')); return p; }
    var e = t.erased_blocks || {};
    var place = D.model.place || {};
    var us = place[D.model.own], them = place[gid];
    var ord = function (r) { return r === 1 ? '1st' : r === 2 ? '2nd' : r === 3 ? '3rd' : r + 'th'; };
    var rows = [
      ['ore', 'Ore taken', num(t.ore_taken_g), num(t.ore_lost_g), commas(t.ore_taken_g), commas(t.ore_lost_g)],
      ['hours', 'Mining hours erased', num(e.dealt), num(e.by_fire), e.dealt_words || '0', e.by_fire_words || '0', num(e.by_fire) > 0 ? commas(e.by_fire) + ' blocks' : null],
      ['hulls', 'Hulls destroyed', num(t.hulls_killed), num(t.hulls_lost), commas(t.hulls_killed), commas(t.hulls_lost)],
      ['raids', 'Raids', num(t.raids_by.total), num(t.raids_on.total), commas(t.raids_by.total) + SEP + 'landed ' + commas(t.raids_by.landed), commas(t.raids_on.total) + SEP + 'landed ' + commas(t.raids_on.landed)],
    ];
    if (us && them) rows.push(['contest', 'Sector Blitz', us.points, them.points, commas(us.points) + SEP + ord(us.rank), commas(them.points) + SEP + ord(them.rank)]);
    var list = b.appendChild(el('div'));
    list.setAttribute('role', 'list');
    list.setAttribute('aria-label', 'By fire, us above, ' + nameOf(gid) + ' below');
    rows.forEach(function (r) {
      var row = list.appendChild(el('div', 'dp-pr'));
      row.setAttribute('role', 'listitem');
      row.setAttribute('data-row', r[0]);
      if (r[0] === 'contest') row.setAttribute('data-ctx', 'contest');
      var lab = row.appendChild(el('span', 'dp-pl'));
      lab.appendChild(el('span', 't', r[1]));
      if (r[6]) lab.appendChild(el('span', 's2', r[6]));
      var vals = row.appendChild(el('span', 'dp-pl'));
      vals.setAttribute('role', 'img');
      vals.setAttribute('aria-label', r[1] + ': by us ' + r[4] + '; by ' + nameOf(gid) + ' ' + r[5]);
      var hi = Math.max(1, r[2] || 0, r[3] || 0);
      [[r[2], r[4], 'v-fy', 'us'], [r[3], r[5], 'v-ft', 'them']].forEach(function (x) {
        var s2 = vals.appendChild(el('span', 's2'));
        s2.setAttribute('data-side', x[3]);
        if (K && K.svg && x[0] > 0) {
          var s = K.svg(doc, 80, 4, {});
          s.rect(0, 0, Math.max(1, Math.round(80 * x[0] / hi)), 4, x[2]);
          s2.appendChild(s.el);
          s2.appendChild(doc.createTextNode(' '));
        }
        s2.appendChild(doc.createTextNode(x[1]));
      });
    });
    var own = num(e.their_own_act) > 0 ? 'by their own acts: ' + e.their_own_act_words + ' of theirs during our raids' : 'by their own acts: none either way';
    b.appendChild(el('p', 's2 dp-own', own));
    var K2 = window.PixelKit;
    if (K2 && K2.contest) K2.contest(p, !!D.model.contest);
    return p;
  }
  function reachCard(gid) {
    var rows = targetsOf(gid);
    var p = el('section', 'pnl dp-reach');
    p.setAttribute('data-card', 'reach');
    var hd = p.appendChild(el('div', 'pnl-h'));
    var h2 = hd.appendChild(el('h2', 't', 'Their planets in reach' + SEP + rows.length));
    h2.id = 'dp-reach-h';
    p.setAttribute('aria-labelledby', h2.id);
    hd.appendChild(el('span', 'grow'));
    var tg = hd.appendChild(el('a', 'door'));
    tg.href = 'javascript:void(0)';
    put(tg, ['Targets ', el('span', 'opn v-dir', '›')]);
    tg.addEventListener('click', function (e) { e.preventDefault(); go('military', 'targets'); });
    var list = p.appendChild(el('div', 'pnl-b'));
    list.setAttribute('role', 'list');
    list.setAttribute('aria-label', 'Their planets in reach');
    if (!rows.length) list.appendChild(el('p', 'hint', 'none'));
    rows.slice(0, 8).forEach(function (r) {
      var row = list.appendChild(el('div', 'row'));
      row.setAttribute('role', 'listitem');
      row.setAttribute('data-planet', str(r.planet));
      var who = row.appendChild(el('span', 'who'));
      var a = who.appendChild(el('a', 'ref t'));
      a.href = 'javascript:void(0)';
      put(a, [str(r.name || r.player) + SEP, idSpan(r.player)]);
      a.addEventListener('click', function (e) { e.preventDefault(); nav('player', str(r.player)); });
      var rest = resting(r);
      who.appendChild(el('span', 's2', [r.replicant ? 'replicant' : null, str(r.planet), num(r.stored_ore) != null ? commas(r.stored_ore) + ' ore' : null, rest || (r.window && r.window.words ? str(r.window.words) : null)].filter(Boolean).join(SEP)));
      if (rest) return;
      var rb = row.appendChild(opn('Raid'));
      rb.setAttribute('aria-label', 'Raid ' + str(r.name || r.player) + ', ' + str(r.planet));
      rb.setAttribute('data-act', 'raid');
      rb.addEventListener('click', function () { if (window.War && window.War.raid) window.War.raid({ planet: str(r.planet) }); });
    });
    return p;
  }
  /* People you know: theirs named by a raid or a kill between us. */
  function peopleCard(gid, g) {
    var seen = {}, people = [];
    ((g && g.marks) || []).slice().reverse().forEach(function (m) {
      var id = str(m.theirs);
      if (!id || seen[id]) return;
      seen[id] = 1;
      people.push({ id: id, name: str(m.theirs_name || id), mark: m });
    });
    var p = el('section', 'pnl dp-people');
    var hd = p.appendChild(el('div', 'pnl-h'));
    var h2 = hd.appendChild(el('h2', 't', 'People you know' + SEP + people.length));
    h2.id = 'dp-people-h';
    p.setAttribute('aria-labelledby', h2.id);
    var list = p.appendChild(el('div', 'pnl-b'));
    list.setAttribute('role', 'list');
    list.setAttribute('aria-label', 'People you know');
    if (!people.length) list.appendChild(el('p', 'hint', 'none'));
    people.slice(0, 8).forEach(function (x) {
      var row = list.appendChild(el('div', 'row'));
      row.setAttribute('role', 'listitem');
      row.setAttribute('data-player', x.id);
      var who = row.appendChild(el('span', 'who'));
      var a = who.appendChild(el('a', 'ref t'));
      a.href = 'javascript:void(0)';
      put(a, [x.name + SEP, idSpan(x.id)]);
      a.addEventListener('click', function (e) { e.preventDefault(); nav('player', x.id); });
      who.appendChild(el('span', 's2', markWords(x.mark)));
    });
    return p;
  }
  /* The chronicle: the feed's lines that name this guild, its members or the
   * people a mark names (whole ids), newest first. */
  function chronicle(gid, g) {
    var f = D.detail[gid] || {};
    var ids = {};
    ids[gid] = 1;
    (f.members || []).forEach(function (x) { if (x && x.player_id) ids[str(x.player_id)] = 1; });
    ((g && g.marks) || []).forEach(function (m) { if (m.theirs) ids[str(m.theirs)] = 1; });
    var p = el('section', 'pnl dp-chron');
    var hd = p.appendChild(el('div', 'pnl-h'));
    var h2 = hd.appendChild(el('h2', 't', 'Chronicle'));
    h2.id = 'dp-chron-h';
    p.setAttribute('aria-labelledby', h2.id);
    hd.appendChild(el('span', 'xs hint', str(D.window).replace('d', ' d')));
    return read0('mcp_feed_lines', { since_ms: nowMs() - 14 * DAY, limit: 500 }).then(function (d) {
      var lines = ((d && d.lines) || []).filter(function (l) {
        if (!l) return false;
        if (l.subject && ids[str(l.subject.id)]) return true;
        return (l.refs || []).some(function (r) { return r && ids[str(r.id)]; });
      });
      var FL = window.FeedLine;
      if (!lines.length) { p.appendChild(el('p', 'hint', 'nothing in 14 d')); return p; }
      if (FL && FL.list) p.appendChild(FL.list(lines.slice(0, 40), { doc: doc, label: 'Chronicle, ' + nameOf(D.model.own) + ' and ' + nameOf(gid), nav: nav }));
      return p;
    });
  }

  // ── Drawing ──────────────────────────────────────────────────────────────
  function draw() {
    var body = D.body;
    if (!body) return Promise.resolve(null);
    closeMenu(false);
    var gen = ++D.gen;
    body.textContent = '';
    body.setAttribute('data-dp', D.view);
    var host = body.appendChild(el('div', 'col dp-root'));
    // One result slot for the tab: a result line (and its Undo) outlives a redraw.
    if (!D.res) D.res = el('div', 'tk-res dp-res');
    host.appendChild(D.res);
    var main = host.appendChild(el('div', 'col'));
    return Promise.all([load(false), readTargets(false)]).then(function (r) {
      var m = r[0];
      if (gen !== D.gen) return null;
      if (!m || !m.lists) { main.appendChild(el('p', 'hint', 'Diplomacy not read')); return null; }
      var gr = groups(m);
      var shown = D.view === 'guild' && D.guild ? [D.guild] : D.view === 'compare' ? D.checked.slice() : gr.partners.concat(gr.rivals, gr.met, gr.allies);
      return details(shown).then(function () {
        if (gen !== D.gen) return null;
        if (D.view === 'compare' && D.checked.length === 2) { compareView(main, m); return true; }
        if (D.view === 'guild' && D.guild) return guildView(main, m, D.guild);
        D.view = 'list';
        listView(main, m);
        return true;
      });
    });
  }
  /* Redraw what shows a standing: the caller's own (a Dossier) and the tab. */
  function redraw(o) {
    var mine = null;
    if (o && o.redraw) { try { mine = o.redraw(); } catch (e) { mine = null; } }
    var tab = D.body && D.body.isConnected !== false ? draw() : null;
    return Promise.all([mine, tab]).then(function () { return null; }, function () { return null; });
  }
  function open(gid) {
    D.view = 'guild';
    D.guild = gid;
    var C = Cmd();
    var inRoom = !!(D.body && D.body.isConnected);
    if (!inRoom && C && C.go) C.go('galaxy', 'diplomacy');
    return draw();
  }
  function back() {
    D.view = 'list';
    D.guild = null;
    return draw().then(function () {
      var c = D.body && D.body.querySelector('[data-act="compare"], .dp-nmt');
      if (c && c.focus) c.focus();
    });
  }
  function render(body, ctx) {
    D.body = body;
    D.ctx = ctx || {};
    D.res = null;   // a fresh visit starts with no result line
    return draw();
  }
  function unmount(body) { if (!body || body === D.body) { D.body = null; closeMenu(false); } }

  /* A guild Dossier's verbs (verbs.js: Target ▸ · Trade ▸ · Talk ▸ ·
   * Standing ▾). o: {anchor, slot(), redraw()}: the result line goes under
   * the Dossier's vitals; the Dossier re-reads. */
  function verb(key, m, o) {
    o = o || {};
    var gid = str(m && m.id);
    if (!/^0-\d+$/.test(gid)) return Promise.resolve(null);
    return load(false).then(function (model) {
      if (model && !model.names[gid] && m.title) model.names[gid] = str(m.title);
      if (key === 'talk') return talk(gid);
      if (key === 'trade') return trade();
      return readTargets(false).then(function () {
        if (!o.anchor) { open(gid); return null; }
        if (key === 'standing') return standingMenu(o.anchor, gid, o);
        if (key === 'target') return targetMenu(o.anchor, gid, o);
        return null;
      });
    });
  }

  if (window.StructsEvents && window.StructsEvents.listen) {
    try {
      window.StructsEvents.listen('orders-changed', function () {
        D.readAt = 0;
        if (D.body && !D.menu && !(window.Ticket && window.Ticket.current)) draw();
      });
    } catch (e) { /* no events here */ }
  }

  window.Diplomacy = {
    STANDINGS: STANDINGS.map(function (s) { return s.key; }),
    render: render,
    unmount: unmount,
    draw: draw,
    load: load,
    open: open,
    back: back,
    compare: function (ids) { D.checked = (ids || []).slice(0, 2).map(str); D.view = 'compare'; return draw(); },
    standingOf: standingOf,
    setStanding: setStanding,
    standingMenu: standingMenu,
    targetMenu: targetMenu,
    verb: verb,
    running: running,
    sumWords: sumWords,
    state: D,
  };
})();
