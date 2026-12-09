// Orders (DESIGN §1 rule 7, §2 Orders / Order states / Hold, §8c Orders strip ·
// budgets · Activity; boards B5 1–4b, K0 parts 14 and 21): every loop is an
// Order with one row, and the window has ONE stop control, the strip's Hold ▾.
//
//   Orders.start({command, onChange})  read mcp_orders_status, hear `orders-changed`,
//                                      own ⇧⌘H (Hold all ↔ Resume) and ⇧⌘Z (Redo)
//   Orders.ready()                     → Promise<bool>: mcp_orders_status answers
//   Orders.live()                      → bool
//   Orders.on(fn)                      → off: fn() after every change (the Now room)
//   Orders.refresh()                   → Promise<status>
//   Orders.status() · Orders.rows() · Orders.counts()
//   Orders.strip(el, extra)            draws the status strip's Orders (per room:
//                                      Industry · Military; System is Health's) and
//                                      Signing segments, Resume n, Work, and Hold ▾;
//                                      false (draws nothing) until live
//   Orders.band(host, room)            one room's Orders band (M1 4, I1): one line per
//                                      Order (switch · name · state · last hour · last
//                                      act · Resume); room 'industry'|'military'|'system'
//   Orders.roomOf(row) · Orders.ROOMS  the room an Order lives in (Rust's `room`)
//   Orders.openHold() · closeHold() · esc()
//   Orders.hold(scope) · Orders.resume(ids) · Orders.pauseSigner(paused)
//   Orders.revert(rev) · Orders.redo(rev)
//   Orders.render(host, tab) · unmount(host) · tabs()   the section (Command
//                                      hosts it through window.CommandNative.orders)
//   Orders.dossierModel(m, id) · dossierAct(m, key, host)   the Order Dossier's
//                                      vitals and its Hold / Resume (dossier.js hooks)
//
// THE CONTRACT (PHASE3_BRIEF; P3-R writes the Rust):
//   mcp_orders_status() → {orders:[OrderRow], counts:{running, holding, blocked},
//     signing:{queued, paused}}
//   OrderRow = {id, name, group, room:'industry'|'military'|'system', scope,
//     state:'running'|'holding'|'blocked',
//     blocked_by?, budget:{used, limit, unit}, last_act?:{t_ms, words}, set_by:{actor,
//     at_ms}, autonomy?:'auto'|'advise', spends_charge}
//   mcp_orders_hold({scope:'stand_down'|'all'|{ids}}) → {held, dropped_writes, resume_n}
//   mcp_orders_resume({ids?}) → {resumed}
//   mcp_signer_pause({paused}) → {paused}
//   mcp_orders_history({order?, limit?}) → {revisions:[{rev, at_ms, actor, order,
//     words, undo?:{rev}, redo?:{rev}}]}
//   mcp_orders_revert({rev}) · mcp_orders_redo({rev}) → the new revision
// Read when present (the boards draw them; the contract does not promise them):
//   OrderRow.forecast_6h (charged acts expected in 6 h), last_act.refs / .warn,
//   status.groups[group].s2 (a card's battery line), hold.dropped [{id, kind}],
//   revision.since {words, warn} · revision.undone {at_ms, actor},
//   status.last_hour (the yield table, K0 part 21).
//
// Everything a player supplied reaches the page as text (textContent), never markup.
(function () {
  'use strict';
  if (window.Orders) return;

  var doc = document;
  var SEP = ' · ';
  var GROUPS = [['combat', 'Combat'], ['economy', 'Economy'], ['armada', 'Armada'], ['cluster', 'Cluster'], ['upkeep', 'Upkeep']];
  var GROUP_WORD = {};
  GROUPS.forEach(function (g) { GROUP_WORD[g[0]] = g[1]; });
  // r24 B2: every Order lives in one room (CANON "Orders by room (14)"); the strip
  // counts Industry and Military, System's two are counted in Health.
  var ROOMS = [['industry', 'Industry'], ['military', 'Military'], ['system', 'System']];
  var ROOM_WORD = {};
  ROOMS.forEach(function (g) { ROOM_WORD[g[0]] = g[1]; });
  var STRIP_ROOMS = ['industry', 'military'];
  var FILTERS = ['ALL', 'YOU', 'AGENT', 'ORDER', 'GUILD', 'THEM', 'REGISTRY'];
  var BY_KEY = 'structs.orders.by';
  var HELD_KEY = 'structs.orders.held';
  // What a held defender gives up, as state (DESIGN §1 rule 7 Hold previews; B5:2).
  var GIVES_UP = { response: 'no reply', defend: 'guards not kept' };
  var MENU_GIVES_UP = [['response', 'Response no reply'], ['defend', 'Defend · guards not kept']];
  // Hold all names what the System Orders stop doing (B5:2 Hold all's line).
  var HOLD_ALL_OFF = ['damage_control'];
  var NAME_OF = { damage_control: 'Damage control', cluster_work: 'Cluster work', cluster_sign: 'Cluster sign', rebuild_losses: 'Rebuild losses' };
  // Pause signer stops our signers; a click in the game window itself still signs (P3R_REPORT gaps).
  var GAME_SIGNS = 'game window still signs';
  var WINDOWS = [['hour', 'Last hour', 3600e3], ['6h', 'Last 6 h', 6 * 3600e3], ['day', 'Last 24 h', 24 * 3600e3]];

  // ── Small helpers ───────────────────────────────────────────────────────
  function str(v) { return v == null ? '' : String(v); }
  function num(v) { var n = Number(v); return isFinite(n) ? n : null; }
  function el(tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }  /* r24 K3: a keycap in words (Ticket.keycaps: `Shift Cmd H`, never glyphs). */
  function keycap(key, signs) {
    var T = window.Ticket;
    if (T && typeof T.keycaps === 'function') return T.keycaps(key, { d: doc, signs: !!signs });
    return el('kbd', 'kbd v-key', key);
  }

  function tx(t) { return doc.createTextNode(String(t)); }
  function store() { try { return window.localStorage; } catch (e) { return null; } }
  function load(key, dflt) { var s = store(); try { var v = s && s.getItem(key); return v == null ? dflt : JSON.parse(v); } catch (e) { return dflt; } }
  function save(key, v) { var s = store(); try { if (s) { if (v == null) s.removeItem(key); else s.setItem(key, JSON.stringify(v)); } } catch (e) { /* this browser keeps none */ } }
  function invoke(cmd, args) {
    var T = window.__TAURI__;
    if (!T || !T.core || typeof T.core.invoke !== 'function') return Promise.reject('no bridge');
    try { return Promise.resolve(T.core.invoke(cmd, args || {})); } catch (e) { return Promise.reject(e); }
  }
  function now() {
    try { if (window.StructsClock && typeof window.StructsClock.now === 'function') return Number(window.StructsClock.now()); } catch (e) { /* the wall */ }
    return Date.now();
  }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function hhmm(ms) { var d = new Date(Number(ms)); return two(d.getHours()) + ':' + two(d.getMinutes()); }
  function commas(n, dp) {
    var neg = n < 0, a = Math.abs(n);
    var s = dp ? a.toFixed(dp) : String(Math.round(a));
    var parts = s.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '−' : '') + parts.join('.');
  }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
  var uid = 0;
  function newId(p) { uid += 1; return 'ord-' + p + '-' + uid; }
  function command() { return S.command || window.Command || null; }
  function openDossier(kind, id, opts) { var C = command(); if (C && C.openDossier) C.openDossier(kind, id, opts); }
  function closest(n, sel) { return n && n.closest ? n.closest(sel) : null; }

  // ── State ───────────────────────────────────────────────────────────────
  var S = {
    status: null, live: null, readAt: 0, command: null, onChange: null, started: false,
    host: null, tab: 'all', preview: null, menu: null, holdBtn: null,
    by: (function () { var v = load(BY_KEY, 'AGENT'); return FILTERS.indexOf(v) >= 0 ? v : 'AGENT'; })(),
    pick: {}, span: 'hour',
    held: load(HELD_KEY, null),          // the group hold the strip's Resume n counts: {ids, scope}
    recent: {},                          // id → {act:'held'|'resumed', actor, at_ms} this session
    act: { lines: [], revs: [], readAt: 0, loading: false, focusUndo: false },
    undone: {},                          // rev → {at_ms, actor} undone here, until the history says so
    result: null,                        // the Activity result line {rev, kind:'undo'|'redo'}
    offs: [],
    bands: [],                           // mounted room bands [{host, room}]
  };

  // ── Rows ────────────────────────────────────────────────────────────────
  function rows() { return (S.status && Array.isArray(S.status.orders)) ? S.status.orders : []; }
  function baseName(row) { return str(row && row.name).split(' · ')[0]; }
  function keyOf(row) {
    var id = str(row && row.id).toLowerCase().replace(/^auto_/, '');
    return id;
  }
  /* An Order matched by its loop id, its name, or its list name ("Raid · Opportunist"). */
  function find(id) {
    var s = str(id).toLowerCase().replace(/^auto_/, '');
    var rs = rows();
    for (var i = 0; i < rs.length; i++) {
      var r = rs[i];
      if (keyOf(r) === s || str(r.name).toLowerCase() === s || baseName(r).toLowerCase() === s) return r;
    }
    return null;
  }
  function is(row, key) {
    if (!row) return false;
    return keyOf(row) === key || (NAME_OF[key] && baseName(row) === NAME_OF[key]) || baseName(row).toLowerCase() === key;
  }
  function byKey(key) { return rows().filter(function (r) { return is(r, key); })[0] || null; }
  function groupOf(row) { var g = str(row && row.group).toLowerCase(); return GROUP_WORD[g] ? g : 'upkeep'; }
  /* The room Rust names (`room`); null for a row without one (an older shape). */
  function roomOf(row) { var g = str(row && row.room).toLowerCase(); return ROOM_WORD[g] ? g : null; }
  function hasRooms() { return rows().some(function (r) { return !!roomOf(r); }); }
  function stateOf(row) { var s = str(row && row.state).toLowerCase(); return s === 'holding' || s === 'blocked' ? s : 'running'; }
  /* The state words, lower case (§2 Order states): running · holding · blocked by ‹what›. */
  function stateWords(row) {
    var s = stateOf(row);
    // ── P5-W: Raid at its cap reads `blocked by raids · 3 in flight, max 2` (N9, B6:2b′) ──
    if (s === 'blocked' && str(row.blocked_by) === 'raids' && row.blocked_detail) return 'blocked by raids' + ' · ' + str(row.blocked_detail);
    // ── end P5-W ──
    return s === 'blocked' ? 'blocked' + (row.blocked_by ? ' by ' + str(row.blocked_by) : '') : s;
  }
  function spenders() { return rows().filter(function (r) { return !!r.spends_charge; }); }
  /* Counted from the rows the section draws, so the strip and the rows can't disagree.
   * With a room, only that room's Orders (B2: `counts(room)`). */
  function counts(room) {
    var c = { total: 0, running: 0, holding: 0, blocked: 0, by: null };
    var bys = {};
    var list = room ? rows().filter(function (r) { return roomOf(r) === room; }) : rows();
    list.forEach(function (r) {
      c.total++;
      c[stateOf(r)]++;
      if (stateOf(r) === 'blocked') bys[str(r.blocked_by)] = 1;
    });
    var k = Object.keys(bys);
    if (k.length === 1 && k[0]) c.by = k[0];
    // ── P5-W: one Order blocked by raids carries its detail to the strip (N9) ──
    if (c.blocked === 1 && c.by === 'raids') { var br = list.filter(function (r) { return stateOf(r) === 'blocked'; })[0]; if (br && br.blocked_detail) c.by = 'raids' + ' · ' + str(br.blocked_detail); }
    // ── end P5-W ──
    return c;
  }
  function countWords(c) {
    var out = [c.running + ' running'];
    if (c.holding) out.push(c.holding + ' holding');
    return out;
  }
  function blockedWords(c) { return c.blocked ? c.blocked + ' blocked' + (c.by ? ' by ' + c.by : '') : ''; }
  function signing() { var g = (S.status && S.status.signing) || {}; return { queued: num(g.queued) || 0, paused: !!g.paused }; }

  /* The group hold's Resume n counts what it still holds (Resume 6 → Resume 5
   * once Response resumes alone). */
  /* Held by Hold ▾ (or a row's / Dossier's Hold), as opposed to switched off.
   * Rust reads `holding` for both; `hold` is present only while a hold stands
   * and `on` is the switch (P3R_REPORT §2). A row without them is the bare contract. */
  function newShape(r) { return !!r && (Object.prototype.hasOwnProperty.call(r, 'on') || Object.prototype.hasOwnProperty.call(r, 'hold')); }
  function isHeld(r) { return !!r && (newShape(r) ? !!r.hold : stateOf(r) === 'holding'); }
  function isOn(r) { return !!r && (newShape(r) ? !!r.on && !r.hold : stateOf(r) !== 'holding'); }
  function stillHeld() {
    if (!S.held || !Array.isArray(S.held.ids)) return [];
    return S.held.ids.filter(function (id) { return isHeld(find(id)); });
  }
  function setHeld(h) { S.held = h && h.ids && h.ids.length ? h : null; save(HELD_KEY, S.held); }

  // ── Reading ─────────────────────────────────────────────────────────────
  var readyP = null;
  function ready() {
    if (readyP) return readyP;
    readyP = refresh().then(function () { return !!S.live; }, function () { S.live = false; return false; });
    return readyP;
  }
  function refresh() {
    return invoke('mcp_orders_status').then(function (d) {
      if (!d || !Array.isArray(d.orders)) { S.live = false; return null; }
      take(d);
      return d;
    }, function (e) { if (S.live == null) S.live = false; throw e; });
  }
  function take(d) {
    S.status = d;
    S.live = true;
    S.readAt = now();
    // A stale group hold (nothing it held still holds) is gone.
    if (S.held && !stillHeld().length) setHeld(null);
    changed();
  }
  var listeners = [];
  /* Hear every change of the Orders (the Now room's machines) → off(). */
  function on(fn) { listeners.push(fn); return function () { listeners = listeners.filter(function (f) { return f !== fn; }); }; }
  function changed() {
    if (S.onChange) { try { S.onChange(); } catch (e) { /* the strip redraws next read */ } }
    listeners.slice().forEach(function (f) { try { f(); } catch (e) { /* a gone room */ } });
    paintTabs();
    paintBands();
    if (S.host && !S.host.classList.contains('hidden')) draw();
    if (S.menu) paintMenu();
    // A group hold's toast counts what is still held, as the strip does (B5:3).
    var tb = S.toastResume;
    if (tb && tb.isConnected) {
      var n = stillHeld().length;
      if (n) { tb.textContent = resumeLabel(n); tb.setAttribute('aria-label', resumeLabel(n) + ', the ' + plural(n, 'Order') + ' still held'); }
      else if (!tb.disabled) tb.disabled = true;
    }
  }

  // ── The strip (DESIGN §1 rule 7; B5 frames 1, 2r, 3) ─────────────────────
  function strip(s, extra) {
    if (!S.live || !S.status) return false;
    var o = el('span', 'rowx');
    o.setAttribute('data-status', 'orders');
    o.appendChild(stripWords());
    var n = stillHeld().length;
    if (n) o.appendChild(resumeButton(n, 'strip'));
    s.appendChild(o);
    var g = signing();
    var sg = el('span', g.paused ? 'rowx' : null);
    sg.setAttribute('data-status', 'signing');
    if (g.paused) {
      sg.appendChild(el('span', null, 'Signing paused' + SEP + g.queued + ' wait'));
      var rs = el('button', 'lb', 'Resume signer');
      rs.type = 'button';
      rs.setAttribute('data-act', 'resume-signer');
      rs.addEventListener('click', function () { pauseSigner(false, { from: 'strip' }); });
      sg.appendChild(rs);
    } else {
      sg.textContent = 'Signing ' + g.queued + ' queued';
    }
    s.appendChild(sg);
    if (extra && extra.hashing) s.appendChild(el('span', null, 'Work ' + extra.hashing)).setAttribute('data-status', 'hashing');
    s.appendChild(el('span', 'grow'));
    var hold = el('button', 'lb');
    hold.type = 'button';
    hold.id = 'cmd-hold';
    hold.setAttribute('aria-haspopup', 'menu');
    hold.setAttribute('aria-expanded', S.menu ? 'true' : 'false');
    hold.setAttribute('aria-label', 'Hold, menu');
    hold.setAttribute('aria-keyshortcuts', 'Shift+Meta+H');
    hold.appendChild(tx('Hold '));
    hold.appendChild(el('span', 'opn', '▾'));
    hold.addEventListener('click', function () { if (S.menu) closeHold(); else openHold(); });
    s.appendChild(hold);
    S.holdBtn = hold;
    return true;
  }
  /* The Orders words: per room (`Industry 6 running · 1 blocked by power · Military
   * 4 running · 1 holding`; CANON "Orders by room"), or, for rows that name no room,
   * the one `Orders …` count. */
  function stripWords() {
    var w = el('span');
    var put = function (label, c, room) {
      var seg = el('span', null, label + ' ' + countWords(c).join(SEP));
      if (c.blocked) { seg.appendChild(tx(SEP)); seg.appendChild(el('span', 'warn', blockedWords(c))); }
      seg.setAttribute('data-counts', [c.running, c.holding, c.blocked].join(','));
      if (room) seg.setAttribute('data-room', room);
      return seg;
    };
    if (!hasRooms()) { var c0 = counts(); var one = put('Orders', c0, null); w.setAttribute('data-counts', one.getAttribute('data-counts')); while (one.firstChild) w.appendChild(one.firstChild); return w; }
    STRIP_ROOMS.forEach(function (room) {
      var c = counts(room);
      if (!c.total) return;
      if (w.childNodes.length) w.appendChild(tx(SEP));
      w.appendChild(put(ROOM_WORD[room], c, room));
    });
    return w;
  }
  function resumeButton(n, from) {
    var b = el('button', 'lb', resumeLabel(n));
    b.type = 'button';
    b.setAttribute('data-act', 'resume-held');
    b.setAttribute('aria-label', resumeLabel(n) + ', the ' + plural(n, 'Order') + ' ' + (S.held && S.held.scope === 'stand_down' ? 'stood down' : 'held'));
    b.addEventListener('click', function () { resumeHeld({ from: from }); });
    return b;
  }
  /* `Resume n`; a whole hold of every Order reads `Resume all` (§1 rule 7). */
  function resumeLabel(n) { return S.held && S.held.scope === 'all' && n === rows().length ? 'Resume all' : 'Resume ' + n; }

  // ── Hold ▾ (B5:2): Stand down · Hold all Orders · ── · Pause signer ──────
  function previewStandDown() {
    var have = {};
    spenders().forEach(function (r) { MENU_GIVES_UP.forEach(function (g) { if (is(r, g[0])) have[g[0]] = g[1]; }); });
    return MENU_GIVES_UP.filter(function (g) { return have[g[0]]; }).map(function (g) { return g[1]; }).join(SEP);
  }
  function previewAll() {
    var out = [];
    var resp = byKey('response');
    var planet = resp ? str(resp.scope).split(SEP).filter(function (p) { return /^\d+-\d+$/.test(p); })[0] : null;
    if (planet) out.push({ id: planet, words: ' undefended' });
    HOLD_ALL_OFF.forEach(function (k) { var r = byKey(k); if (r) out.push(baseName(r) + ' off'); });
    return out;
  }
  function menuItem(label, hint, key, act) {
    var b = el('button');
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    b.setAttribute('data-hold', act);
    var words = el('span');
    words.appendChild(tx(label));
    if (hint && hint.length) {
      words.appendChild(el('br'));
      var h = el('span', 'xs hint');
      h.id = newId('hint');
      (Array.isArray(hint) ? hint : [hint]).forEach(function (p, i) {
        if (i) h.appendChild(tx(SEP));
        if (p && p.id) { h.appendChild(el('span', 'id', p.id)); h.appendChild(tx(p.words)); } else h.appendChild(tx(p));
      });
      words.appendChild(h);
      b.setAttribute('aria-describedby', h.id);
    }
    b.appendChild(words);
    if (key) b.appendChild(keycap(key));   // r24 K3: `Shift Cmd H`, never glyphs
    b.addEventListener('focus', function () { onItemFocus(b); });
    b.addEventListener('mouseenter', function () { moveTo(b); });
    b.addEventListener('click', function () { applyItem(act); });
    return b;
  }
  function paintMenu() {
    var m = S.menu;
    if (!m) return;
    var at = doc.activeElement && closest(doc.activeElement, '[data-hold]');
    var keep = at ? at.getAttribute('data-hold') : null;
    m.innerHTML = '';
    var sp = spenders().length;
    m.appendChild(menuItem('Stand down' + SEP + plural(sp, 'Order'), previewStandDown(), null, 'stand_down'));
    m.appendChild(menuItem('Hold all Orders' + SEP + rows().length, previewAll(), '⇧⌘H', 'all'));
    m.appendChild(el('span', 'sep')).setAttribute('role', 'separator');
    var g = signing();
    m.appendChild(menuItem(g.paused ? 'Resume signer' + SEP + g.queued + ' wait' : 'Pause signer' + SEP + g.queued + ' queued', g.paused ? null : GAME_SIGNS, null, 'signer'));
    if (keep) { var b = m.querySelector('[data-hold="' + keep + '"]'); if (b) moveTo(b); }
  }
  function openHold() {
    if (!S.live) return;
    closeHold(true);
    var m = el('div', 'menu float cmd-hold');
    m.setAttribute('role', 'menu');
    m.setAttribute('aria-label', 'Hold');
    S.menu = m;
    paintMenu();
    m.addEventListener('keydown', onMenuKey);
    (doc.getElementById('command') || doc.body).appendChild(m);
    if (S.holdBtn) S.holdBtn.setAttribute('aria-expanded', 'true');
    var first = m.querySelector('[role=menuitem]');
    if (first) moveTo(first);
    setTimeout(function () { doc.addEventListener('mousedown', outside, true); }, 0);
  }
  function outside(e) {
    if (!S.menu) return;
    if (S.menu.contains(e.target) || (S.holdBtn && S.holdBtn.contains(e.target))) return;
    closeHold(true);
  }
  function closeHold(quiet) {
    doc.removeEventListener('mousedown', outside, true);
    if (!S.menu) return;
    if (S.menu.parentNode) S.menu.parentNode.removeChild(S.menu);
    S.menu = null;
    if (S.holdBtn) {
      S.holdBtn.setAttribute('aria-expanded', 'false');
      if (!quiet) { try { S.holdBtn.focus(); } catch (e) { /* fine */ } }
    }
    setPreview(null);
  }
  /* Esc closes the open Hold ▾ (focus back on it), or dismisses a focused Orders toast. */
  function esc() {
    if (S.menu) { closeHold(false); return true; }
    var t = closest(doc.activeElement, '[data-orders-toast]');
    if (t && t.parentNode) { t.parentNode.removeChild(t); if (S.holdBtn) { try { S.holdBtn.focus(); } catch (e) { /* fine */ } } return true; }
    return false;
  }
  /* Focus an item and mark it (the mark and the preview don't wait on a focus
   * event, which a window without focus never sends). */
  function moveTo(b) {
    try { b.focus(); } catch (e) { /* fine */ }
    onItemFocus(b);
  }
  function onItemFocus(b) {
    Array.prototype.forEach.call(S.menu ? S.menu.querySelectorAll('[role=menuitem]') : [], function (x) { x.classList.toggle('on', x === b); });
    var act = b.getAttribute('data-hold');
    setPreview(act === 'stand_down' || act === 'all' ? act : null);
  }
  function onMenuKey(e) {
    if (!S.menu) return;   // Esc already closed it (Command hears Esc first)
    var items =Array.prototype.slice.call(S.menu.querySelectorAll('[role=menuitem]'));
    var i = items.indexOf(doc.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      var n = items.length;
      moveTo(items[(i + (e.key === 'ArrowDown' ? 1 : n - 1) + n) % n]);
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      moveTo(items[e.key === 'Home' ? 0 : items.length - 1]);
    } else if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation(); closeHold(false);
    } else if (e.key === 'Tab') {
      closeHold(true);
    }
  }
  function setPreview(p) {
    if (S.preview === p) return;
    S.preview = p;
    if (S.host && !S.host.classList.contains('hidden') && S.tab !== 'activity') draw();
  }
  function applyItem(act) {
    closeHold(true);
    if (act === 'signer') return pauseSigner(!signing().paused, { from: 'strip' });
    return hold(act, { from: 'strip' });
  }

  // ── Acts ────────────────────────────────────────────────────────────────
  function names(ids) { return ids.map(function (id) { var r = find(id); return r ? baseName(r) : str(id); }); }
  /* What the hold dropped from the signing queue (§1 rule 7: `Build's queued retry dropped`). */
  /* What the hold dropped from the signing queue: Rust counts the writes waiting
   * at our own signing gate (`dropped_writes`), so that is what this says. */
  function droppedWords(res) {
    var n = num(res.dropped_writes) || 0;
    /* P4-R: `dropped:[{order, words}]` names what each Order lost (§1 rule 7:
     * `Build's queued write dropped`); the count is the fallback. */
    if (Array.isArray(res.dropped) && res.dropped.length) {
      var by = {}, order = [];
      res.dropped.forEach(function (d) {
        var o = str((d && d.order) || '');
        if (!(o in by)) { by[o] = 0; order.push(o); }
        by[o] += 1;
      });
      return order.map(function (o) {
        return (o ? o + '\u2019s ' : '') + (by[o] === 1 ? 'queued write' : plural(by[o], 'queued write')) + ' dropped';
      }).join(SEP);
    }
    return n ? plural(n, 'queued write') + ' dropped' : '';
  }
  /* scope: 'stand_down' | 'all' | {ids:[…]}. A group hold (Stand down, Hold all)
   * toasts its result with Resume n (K0 part 14); a single Order's hold is
   * answered where it was pressed. */
  function hold(scope, opts) {
    opts = opts || {};
    return invoke('mcp_orders_hold', { scope: scope }).then(function (res) {
      res = res || {};
      var held = (res.held || []).map(str);
      var at = now();
      held.forEach(function (id) { S.recent[id] = { act: 'held', actor: 'YOU', at_ms: at }; });
      if (typeof scope === 'string') setHeld({ ids: held, scope: scope });
      return refresh().catch(function () { return null; }).then(function () {
        if (typeof scope === 'string') groupToast(scope, held, res);
        return res;
      });
    }, function (e) {
      if (typeof scope === 'string') refusalToast(scope === 'all' ? 'Hold all Orders' : 'Stand down', e);
      throw e;
    });
  }
  function resume(ids, opts) {
    opts = opts || {};
    var args = ids ? { ids: ids.map(str) } : {};
    return invoke('mcp_orders_resume', args).then(function (res) {
      var back = ((res && res.resumed) || ids || []).map(str);
      var at = now();
      back.forEach(function (id) { S.recent[id] = { act: 'resumed', actor: 'YOU', at_ms: at }; });
      if (S.held) setHeld({ ids: S.held.ids.filter(function (id) { return back.indexOf(str(id)) < 0; }), scope: S.held.scope });
      return refresh().catch(function () { return null; }).then(function () { return res || { resumed: back }; });
    });
  }
  function resumeHeld(opts) {
    var ids = stillHeld();
    if (!ids.length) return Promise.resolve(null);
    var scope = S.held && S.held.scope;
    return resume(ids, opts).then(function (res) {
      var back = ((res && res.resumed) || ids).map(str);
      toast({
        words: 'Resumed ' + plural(back.length, 'Order'),
        button: { label: 'Undo', aria: 'Undo, resumed ' + names(back).join(', '), run: function () { return hold(scope === 'all' || scope === 'stand_down' ? scope : { ids: back }); } },
      });
      return res;
    });
  }
  function pauseSigner(paused, opts) {
    return invoke('mcp_signer_pause', { paused: !!paused }).then(function (res) {
      return refresh().catch(function () { return null; }).then(function () {
        var g = signing();
        var p = res && res.paused != null ? !!res.paused : !!paused;
        toast(p ? { words: 'Paused signer' + SEP + g.queued + ' wait', button: { label: 'Resume signer', run: function () { return pauseSigner(false); } }, s2: GAME_SIGNS }
          : { words: 'Resumed signer' + SEP + g.queued + ' queued', button: { label: 'Pause signer', run: function () { return pauseSigner(true); } } });
        return res;
      });
    }, function (e) { refusalToast(paused ? 'Pause signer' : 'Resume signer', e); throw e; });
  }
  /* ⇧⌘H: holds every Order; pressed again while that hold stands, resumes it. */
  function toggleAll() {
    if (!S.live) return null;
    if (S.held && S.held.scope === 'all' && stillHeld().length) return resumeHeld({ from: 'key' });
    return hold('all', { from: 'key' });
  }

  // ── The toast (K0 part 14): a result from the strip ─────────────────────
  function floatHost() {
    var f = doc.getElementById('tk-float');
    if (!f) {
      f = el('div', 'tk-float');
      f.id = 'tk-float';
      f.setAttribute('data-ticket-host', '');
      (doc.getElementById('command') || doc.body).appendChild(f);
    }
    return f;
  }
  function groupToast(scope, held, res) {
    var n = stillHeld().length || held.length;
    var words = (scope === 'stand_down' ? 'Stood down ' : 'Held ') + plural(held.length, 'Order') + SEP + 'until you resume';
    var dw = droppedWords(res);
    if (dw) words += SEP + dw;
    var running = rows().filter(function (r) { return stateOf(r) === 'running'; }).map(baseName);
    S.toastResume = (toast({
      words: words,
      button: { label: resumeLabel(n), aria: resumeLabel(n) + ', the ' + plural(n, 'Order') + ' ' + (scope === 'stand_down' ? 'stood down' : 'held'), act: 'resume-held', run: function () { return resumeHeld({ from: 'toast' }); } },
      s2: running.length ? ['Still running'].concat(running).join(SEP) : '',
    })._btn);
  }
  function refusalToast(what, e) {
    var t = el('div', 'toast warn');
    t.tabIndex = -1;
    t.setAttribute('data-orders-toast', '');
    var w = el('span', 'xs warn', what + ' not done');
    w.setAttribute('role', 'alert');
    t.appendChild(w);
    var code = str(e && (e.message || e)).trim();
    if (code) t.title = code;
    put(t);
  }
  function toast(o) {
    var t = el('div', 'toast you');
    t.tabIndex = -1;
    t.setAttribute('data-orders-toast', '');
    var w = el('span', 'xs you');
    w.setAttribute('role', 'status');
    var ok = el('span', 'ok', '✓');
    ok.setAttribute('aria-hidden', 'true');
    w.appendChild(ok);
    w.appendChild(tx(o.words));
    t.appendChild(w);
    if (o.button) {
      var bs = el('span', 'btns');
      var b = el('button', 'lb', o.button.label);
      b.type = 'button';
      if (o.button.act) b.setAttribute('data-act', o.button.act);
      if (o.button.aria) b.setAttribute('aria-label', o.button.aria);
      b.addEventListener('click', function () {
        b.disabled = true;
        Promise.resolve(o.button.run()).catch(function () { b.disabled = false; });
      });
      bs.appendChild(b);
      t.appendChild(bs);
      t._btn = b;
    }
    if (o.s2) t.appendChild(el('p', 'xs hint s2', o.s2));
    t.addEventListener('keydown', function (e) { if (e.key === 'Escape' && t.parentNode) { e.stopPropagation(); t.parentNode.removeChild(t); } });
    put(t);
    return t;
  }
  function put(t) {
    var f = floatHost();
    // One Orders result at a time: the newest replaces the last.
    Array.prototype.forEach.call(f.querySelectorAll('[data-orders-toast]'), function (x) { f.removeChild(x); });
    f.appendChild(t);
    try { t.focus(); } catch (e) { /* fine */ }
  }

  // ── The section (B5:1–3): tabs, cards, one row per Order ────────────────
  /* The section's tabs: All, then one per room (the room filter, B2). */
  function tabs() {
    var rs = rows();
    var out = [{ key: 'all', label: 'All ' + rs.length }];
    ROOMS.forEach(function (g) {
      var n = rs.filter(function (r) { return roomOf(r) === g[0]; }).length;
      if (n) out.push({ key: g[0], label: g[1] + ' ' + n });
    });
    out.push({ key: 'activity', label: 'Activity' });
    return out;
  }
  /* Command draws the tab strip; a count that moves is repainted in place. */
  function paintTabs() {
    var bar = doc.getElementById('cmd-tabs');
    var C = command();
    if (!bar || !C || !C.state || C.state.section !== 'orders' || C.state.deck) return;
    tabs().forEach(function (t) {
      var b = bar.querySelector('[role=tab][data-tab="' + t.key + '"]');
      if (b && b.textContent !== t.label) b.textContent = t.label;
    });
  }
  function ageWords() { var s = Math.max(0, Math.round((now() - S.readAt) / 1000)); return s < 60 ? s + ' s' : Math.round(s / 60) + ' min'; }

  function card(room, list) {
    var c = el('section', 'pnl');
    c.setAttribute('data-room', room);
    var h = el('div', 'pnl-h');
    var h2 = el('h2', 't', ROOM_WORD[room]);
    h2.id = newId('h');
    c.setAttribute('aria-labelledby', h2.id);
    h.appendChild(h2);
    h.appendChild(el('span', 'xs hint', ageWords()));
    h.appendChild(el('span', 'grow'));
    if (!doc.querySelector('.command-desktop')) h.appendChild(moreButton(ROOM_WORD[room], [{ label: 'New order' }]));
    c.appendChild(h);
    var g = S.status && S.status.groups && S.status.groups[room];
    if (g && g.s2) c.appendChild(el('div', 'sm s2 ord-bat', g.s2));
    if (doc.querySelector('.command-desktop')) {
      var wrap = c.appendChild(el('div', 'energy-table-wrap ord-table-wrap'));
      wrap.tabIndex = 0; wrap.setAttribute('role', 'region'); wrap.setAttribute('aria-label', ROOM_WORD[room] + ' Orders');
      var table = wrap.appendChild(el('table', 'workspace-table ord-table'));
      var head = table.appendChild(el('thead')).appendChild(el('tr'));
      ['Control', 'Order', 'Scope and latest activity', 'Budget', 'State'].forEach(function (label) { head.appendChild(el('th', '', label)).scope = 'col'; });
      var body = table.appendChild(el('tbody'));
      list.forEach(function (r) {
        var original = orderRow(r), row = body.appendChild(el('tr', original.className.replace(/\brow\b|\bwrap\b/g, '')));
        Array.prototype.forEach.call(original.attributes, function (a) { if (a.name !== 'class') row.setAttribute(a.name, a.value); });
        row.setAttribute('data-search', [r.id, r.name, r.scope, r.autonomy, r.last_act && r.last_act.words].map(str).join(' ').toLowerCase());
        row.appendChild(el('td')).appendChild(original.querySelector('.tog'));
        row.appendChild(el('td', 'who')).appendChild(original.querySelector('.who > a'));
        row.appendChild(el('td')).appendChild(original.querySelector('.s2'));
        var budget = row.appendChild(el('td')), chip = original.querySelector('.chip');
        if (chip) budget.appendChild(chip); else budget.textContent = '—';
        row.appendChild(el('td', 'chips')).appendChild(original.querySelector('.pill.st'));
      });
    } else list.forEach(function (r) { c.appendChild(orderRow(r)); });
    return c;
  }
  /* A card's ⋯ (B5:1): its menu; an item with no act is drawn dim. */
  function moreButton(label, items) {
    var wrap = el('span', 'rel');
    var b = el('button', 'door more', '⋯');
    b.type = 'button';
    b.setAttribute('aria-haspopup', 'menu');
    b.setAttribute('aria-expanded', 'false');
    b.setAttribute('aria-label', label + ', more');
    wrap.appendChild(b);
    var menu = null;
    b.addEventListener('click', function (e) {
      e.preventDefault();
      if (menu) { wrap.removeChild(menu); menu = null; b.setAttribute('aria-expanded', 'false'); return; }
      menu = el('div', 'menu fl-menu');
      menu.setAttribute('role', 'menu');
      items.forEach(function (it) {
        var x = el('button', it.run ? null : 'na', it.label);
        x.type = 'button';
        x.setAttribute('role', 'menuitem');
        if (!it.run) x.setAttribute('aria-disabled', 'true');
        else x.addEventListener('click', function () { wrap.removeChild(menu); menu = null; b.setAttribute('aria-expanded', 'false'); it.run(); });
        menu.appendChild(x);
      });
      wrap.appendChild(menu);
      b.setAttribute('aria-expanded', 'true');
      var f = menu.querySelector('button'); if (f) f.focus();
    });
    return wrap;
  }
  function inPreview(r) {
    if (!S.preview || stateOf(r) === 'holding') return false;
    return S.preview === 'all' || (S.preview === 'stand_down' && !!r.spends_charge);
  }
  /* The row's subtitle (B5:1–3): scope (and Raid's / Response's mode) · last act ·
   * `spends charge · N acts in 6 h`; held by this session's hold: `held by YOU 07:13`. */
  function subtitle(r) {
    var s2 = el('span', 's2');
    var parts = [];
    var key = keyOf(r);
    var rec = S.recent[str(r.id)];
    var st = stateOf(r);
    var h = r.hold && typeof r.hold === 'object' ? r.hold : null;
    if (isHeld(r) && (h || (rec && rec.act === 'held'))) {
      var by = h && h.by ? str(h.by) : (rec ? rec.actor : 'YOU');
      var at = h && h.at_ms ? h.at_ms : (rec ? rec.at_ms : null);
      parts.push(['held by ' + by + (at ? ' ' + hhmm(at) : '')]);
      if (r.spends_charge) parts.push([valNode('0 acts'), tx(' in 6 h')]);
    } else {
      if (rec && rec.act === 'resumed' && st !== 'holding') parts.push(['resumed by ' + rec.actor + ' ' + hhmm(rec.at_ms)]);
      else {
        var sc = str(r.scope);
        if (sc) parts.push([scopeNode(sc)]);
        // Rust may already carry the mode in the scope (`2-4410 · auto`): say it once.
        if (r.autonomy && !new RegExp('(^|· )' + str(r.autonomy) + '$').test(sc)) parts.push([str(r.autonomy)]);
        var la = r.last_act;
        if (la && (la.words || la.t_ms)) {
          var w = el('span', la.warn ? 'warn' : null);
          var lw = str(la.words);
          if (la.t_ms) w.appendChild(tx(hhmm(la.t_ms) + (lw ? (/^·/.test(lw) ? ' ' : ' ') : '')));
          if (window.FeedLine && window.FeedLine.wordsInto) window.FeedLine.wordsInto(w, lw, la.refs || [], { doc: doc });
          else w.appendChild(tx(lw));
          parts.push([w]);
        }
      }
      if (r.spends_charge) {
        var f = num(r.forecast_6h);
        var p = ['spends charge'];
        if (f != null) {
          p.push(tx(SEP));
          p.push(valNode(inPreview(r) ? f + ' → 0 acts' : plural(f, 'act')));
          p.push(tx(' in 6 h'));
          if (inPreview(r) && GIVES_UP[key]) p.push(tx(SEP + GIVES_UP[key]));
        }
        parts.push(p);
      }
    }
    parts.forEach(function (p, i) {
      if (i) s2.appendChild(tx(SEP));
      p.forEach(function (x) { s2.appendChild(typeof x === 'string' ? tx(x) : x); });
    });
    return s2;
  }
  function valNode(t) { return el('span', 'val', t); }
  /* A scope's words; an object id in it never breaks (§2b Units: every id is a .id). */
  function scopeNode(sc) {
    var f = doc.createDocumentFragment();
    str(sc).split(SEP).forEach(function (p, i) {
      if (i) f.appendChild(tx(SEP));
      f.appendChild(/^\d+-\d+$/.test(p) ? el('span', 'id', p) : tx(p));
    });
    return f;
  }
  function unitWords(u) { u = str(u); return !u ? '/h' : (/\/h$/.test(u) ? u : u + '/h'); }
  function budgetChip(b) {
    if (!b || b.limit == null) return null;
    var c = el('span', 'chip');
    c.appendChild(tx((num(b.used) || 0) + '/' + num(b.limit)));
    c.appendChild(el('span', 'u', unitWords(b.unit)));
    return c;
  }
  function orderRow(r) {
    var st = stateOf(r);
    var row = el('div', 'row wrap' + (st === 'blocked' ? ' warn' : '') + (isOpen(r) ? ' sel' : ''));
    row.setAttribute('data-order', str(r.id));
    row.setAttribute('data-state', st);
    var pillId = newId('st');
    var on = isOn(r), held = isHeld(r);
    var tog = el('span', 'tog' + (on ? ' on' : ''));
    tog.setAttribute('role', 'switch');
    tog.setAttribute('aria-checked', on ? 'true' : 'false');
    tog.setAttribute('aria-label', baseName(r));
    tog.setAttribute('aria-describedby', pillId);
    tog.tabIndex = 0;
    tog.appendChild(el('i'));
    // The switch holds a running Order and resumes a held one. An Order switched
    // off (not held) has no write here: Resume only puts back what a hold took.
    if (!on && !held) {
      tog.setAttribute('aria-disabled', 'true');
      row.setAttribute('data-off', '');
    } else {
      tog.addEventListener('click', function () { toggle(r, tog); });
      tog.addEventListener('keydown', function (e) {
        if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(r, tog); }
      });
    }
    row.appendChild(tog);
    var who = el('span', 'who');
    var a = el('a', 't', str(r.name));
    a.href = '#';
    a.setAttribute('data-order-link', str(r.id));
    a.addEventListener('click', function (e) { e.preventDefault(); openDossier('order', str(r.id)); markOpen(); });
    a.addEventListener('keydown', onRowKey);
    who.appendChild(a);
    who.appendChild(subtitle(r));
    row.appendChild(who);
    var chips = el('span', 'chips');
    var bc = budgetChip(r.budget);
    if (bc && st !== 'blocked') chips.appendChild(bc);
    var pill = el('span', 'pill st' + (st === 'blocked' ? ' warn' : ''), stateWords(r));
    pill.id = pillId;
    chips.appendChild(pill);
    row.appendChild(chips);
    if (r.set_by && r.set_by.actor) row.setAttribute('data-set-by', str(r.set_by.actor) + (r.set_by.at_ms ? ' ' + hhmm(r.set_by.at_ms) : ''));
    return row;
  }
  function onRowKey(e) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    var links = Array.prototype.slice.call(S.host.querySelectorAll('a[data-order-link]'));
    var i = links.indexOf(e.target);
    if (i < 0) return;
    e.preventDefault();
    var n = links[i + (e.key === 'ArrowDown' ? 1 : -1)];
    if (n) n.focus();
  }
  function isOpen(r) { var C = command(); var d = C && C.dossier; return !!(d && d.kind === 'order' && find(d.id) === r); }
  function markOpen() { if (!S.host) return; Array.prototype.forEach.call(S.host.querySelectorAll('[data-order]'), function (x) { x.classList.toggle('sel', isOpen(find(x.getAttribute('data-order')))); }); }
  /* A row's switch holds or resumes that Order alone (Space, only on the switch). */
  function toggle(r, tog) {
    var id = str(r.id);
    var p = isHeld(r) ? resume([id]) : hold({ ids: [id] });
    return p.then(function () {
      var nr = find(id);
      say(baseName(r) + ', ' + (nr ? stateWords(nr) : ''));
      var t = S.host && S.host.querySelector('[data-order="' + id + '"] [role=switch]');
      if (t) t.focus();
    }).catch(function () { return null; });
  }
  var live = null;
  function say(words) {
    if (!S.host) return;
    if (!live || !live.isConnected) { live = el('span', 'sr'); live.setAttribute('aria-live', 'polite'); }
    live.textContent = words;
    if (live.parentNode !== S.host) S.host.appendChild(live);
  }

  function filterOrderTables() {
    if (!S.host) return;
    var query = str(S.orderQuery).trim().toLowerCase(), state = S.orderState || 'all', count = 0;
    Array.prototype.forEach.call(S.host.querySelectorAll('.ord-table tbody tr'), function (row) {
      row.hidden = (query && row.getAttribute('data-search').indexOf(query) < 0) || (state !== 'all' && row.getAttribute('data-state') !== state);
      if (!row.hidden) count++;
    });
    Array.prototype.forEach.call(S.host.querySelectorAll('section[data-room]'), function (section) { section.hidden = !section.querySelector('tbody tr:not([hidden])'); });
    var summary = S.host.querySelector('.ord-filter-count');
    if (summary) summary.textContent = count + ' matching Orders';
  }
  function orderFilters(host) {
    var bar = host.appendChild(el('div', 'ord-filters'));
    var label = bar.appendChild(el('label', '', 'Find Orders'));
    var input = label.appendChild(el('input')); input.type = 'search'; input.value = S.orderQuery || ''; input.placeholder = 'Name, ID, scope or latest activity';
    input.addEventListener('input', function () { S.orderQuery = input.value; filterOrderTables(); });
    var stateLabel = bar.appendChild(el('label', '', 'State'));
    var select = stateLabel.appendChild(el('select'));
    [['all', 'All states'], ['running', 'Running'], ['holding', 'Holding'], ['blocked', 'Blocked']].forEach(function (x) { var option = select.appendChild(el('option', '', x[1])); option.value = x[0]; });
    select.value = S.orderState || 'all';
    select.addEventListener('change', function () { S.orderState = select.value; filterOrderTables(); });
    var count = bar.appendChild(el('span', 'ord-filter-count')); count.setAttribute('role', 'status');
  }
  function drawOrders(host) {
    var desktop = !!doc.querySelector('.command-desktop');
    if (desktop) orderFilters(host);
    var rs = rows();
    var by = {};
    rs.forEach(function (r) { var k = roomOf(r); if (k) (by[k] = by[k] || []).push(r); });
    if (S.tab === 'all') {
      var grid = el('div', 'grid3 ait');
      // Three cards read column by column in tab order: Industry · Military · System.
      ROOMS.forEach(function (g) {
        var c = el('div', 'col');
        if (by[g[0]]) c.appendChild(card(g[0], by[g[0]]));
        grid.appendChild(c);
      });
      host.appendChild(grid);
    } else {
      var one = el('div', 'grid3 ait');
      var c = el('div', 'col span3');
      if (by[S.tab]) c.appendChild(card(S.tab, by[S.tab]));
      one.appendChild(c);
      host.appendChild(one);
    }
    if (desktop) filterOrderTables();
  }

  // ── A room's Orders band (M1 frame 4, I1; r24 B2) ───────────────────────
  /* One line per Order of the room, every one of them, in Rust's order: switch ·
   * name · state · what it did in the last hour · last act · its control. A held
   * Order draws its hold on the switch itself and its name says it (`Patrol, on,
   * held until you resume`); Resume keeps its own column. The last act wraps,
   * never an ellipsis. Player text is set as text. */
  function rateWords(b) {
    if (!b || num(b.used) == null) return '';
    return num(b.used) + (b.limit != null && num(b.limit) != null ? ' of ' + num(b.limit) : '') + ' ' + unitWords(b.unit);
  }
  function wasOn(r) { return !!(r && r.hold && typeof r.hold === 'object' && r.hold.was_on); }
  function bandRow(r, room) {
    var st = stateOf(r), held = isHeld(r);
    var on = held ? wasOn(r) : isOn(r);
    var row = el('div', 'row wrap ord-bl' + (st === 'blocked' ? ' warn' : ''));
    row.setAttribute('data-order', str(r.id));
    row.setAttribute('data-state', st);
    if (held) row.setAttribute('data-held', '');
    var pillId = newId('bst'), lastId = newId('bla');
    var tog = el('span', 'tog' + (on ? ' on' : '') + (held ? ' held' : ''));
    tog.setAttribute('role', 'switch');
    tog.setAttribute('aria-checked', on ? 'true' : 'false');
    tog.setAttribute('aria-label', held ? baseName(r) + ', ' + (on ? 'on' : 'off') + ', held until you resume' : baseName(r));
    tog.setAttribute('aria-describedby', pillId + ' ' + lastId);
    tog.tabIndex = 0;
    tog.appendChild(el('i'));
    if (!on && !held) {
      tog.setAttribute('aria-disabled', 'true');
      row.setAttribute('data-off', '');
    } else {
      var flip = function () { bandToggle(r, room); };
      tog.addEventListener('click', flip);
      tog.addEventListener('keydown', function (e) { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flip(); } });
    }
    row.appendChild(tog);
    var a = el('a', 't', baseName(r));
    a.href = '#';
    a.setAttribute('data-order-link', str(r.id));
    a.addEventListener('click', function (e) { e.preventDefault(); openDossier('order', str(r.id)); });
    row.appendChild(a);
    // r24 I1: on with nothing to do reads `idle` and its wait (`waits: 42 α under reserve`); it counts as running.
    var waits = !held && st === 'running' && r.waits ? str(r.waits) : '';
    var pill = el('span', 'pill st' + (st === 'blocked' ? ' warn' : ''), waits ? 'idle' : stateWords(r));
    pill.id = pillId;
    row.appendChild(pill);
    var rate = rateWords(r.budget);
    if (rate) row.appendChild(el('span', 'val ord-rate', rate));
    var last = el('span', 's2');
    last.id = lastId;
    if (held) {
      var h = r.hold && typeof r.hold === 'object' ? r.hold : {};
      last.appendChild(tx('held by ' + str(h.by || 'YOU') + (h.at_ms ? ' ' + hhmm(h.at_ms) : '') + SEP + 'until you resume'));
    } else if (waits) {
      last.appendChild(tx('waits: '));
      waits.split('α').forEach(function (p, i) { if (i) last.appendChild(el('span', 'cur', 'α')); if (p) last.appendChild(tx(p)); });
    } else if (r.last_act && (r.last_act.words || r.last_act.t_ms)) {
      var la = r.last_act;
      var w = el('span', la.warn ? 'warn' : null);
      w.appendChild(tx('last' + (la.t_ms ? ' ' + hhmm(la.t_ms) : '') + ' '));
      if (window.FeedLine && window.FeedLine.wordsInto) window.FeedLine.wordsInto(w, str(la.words).replace(/^·\s*/, ''), la.refs || [], { doc: doc });
      else w.appendChild(tx(str(la.words).replace(/^·\s*/, '')));
      last.appendChild(w);
    }
    row.appendChild(last);
    if (held) {
      var rb = el('button', 'lb', 'Resume');
      rb.type = 'button';
      rb.setAttribute('data-act', 'resume');
      rb.setAttribute('aria-label', 'Resume ' + baseName(r));
      rb.addEventListener('click', function () { bandToggle(r, room); });
      row.appendChild(rb);
    }
    return row;
  }
  function bandToggle(r, room) {
    var id = str(r.id);
    var p = isHeld(r) ? resume([id]) : hold({ ids: [id] });
    return p.then(function () {
      S.bands.forEach(function (b) {
        if (b.room !== room || !b.host.isConnected) return;
        var t = b.host.querySelector('[data-order="' + cssEsc(id) + '"] [role=switch]');
        if (t) { try { t.focus(); } catch (e) { /* fine */ } }
      });
    }).catch(function () { return null; });
  }
  function drawBand(host, room) {
    host.innerHTML = '';
    host.classList.add('ord-band');
    host.setAttribute('data-room', room);
    host.setAttribute('role', 'region');
    host.setAttribute('aria-label', (ROOM_WORD[room] || room) + ' Orders');
    rows().filter(function (r) { return roomOf(r) === room; }).forEach(function (r) { host.appendChild(bandRow(r, room)); });
  }
  /* Mount a room's band; it redraws with every read until unmounted. */
  function band(host, room) {
    room = str(room).toLowerCase();
    if (!host || !ROOM_WORD[room]) return null;
    S.bands = S.bands.filter(function (b) { return b.host !== host && b.host.isConnected; });
    S.bands.push({ host: host, room: room });
    drawBand(host, room);
    return host;
  }
  function paintBands() {
    S.bands = S.bands.filter(function (b) { return b.host.isConnected; });
    S.bands.forEach(function (b) {
      var keep = doc.activeElement && b.host.contains(doc.activeElement) ? focusKey(doc.activeElement) : null;
      drawBand(b.host, b.room);
      if (keep) { var n = b.host.querySelector(keep); if (n) { try { n.focus(); } catch (e) { /* fine */ } } }
    });
  }

  // ── Activity (B5:4–4b, K0 part 21) ──────────────────────────────────────
  function spanOf() { for (var i = 0; i < WINDOWS.length; i++) if (WINDOWS[i][0] === S.span) return WINDOWS[i]; return WINDOWS[0]; }
  function readActivity() {
    if (S.act.loading) return S.act.loading;
    var t = now(), w = spanOf();
    var a = invoke('mcp_feed_lines', { since_ms: t - w[2], until_ms: t, limit: 5000 }).then(function (d) { return (d && d.lines) || []; }, function () { return null; });
    var b = invoke('mcp_orders_history', { limit: 200 }).then(function (d) { return (d && d.revisions) || []; }, function () { return null; });
    S.act.loading = Promise.all([a, b]).then(function (r) {
      S.act.loading = false;
      S.act.lines = r[0] || [];
      S.act.feedless = r[0] == null;
      S.act.revs = r[1] || [];
      S.act.historyless = r[1] == null;
      S.act.capped = (r[0] && r[0].length >= 5000) || (r[1] && r[1].length >= 200);
      S.act.from = t - w[2];
      S.act.to = t;
      S.act.readAt = now();
      if (S.host && S.tab === 'activity') draw();
    });
    return S.act.loading;
  }
  function revOf(line) {
    var revs = S.act.revs;
    var want = line.rev != null ? line.rev : (line.inverse && line.inverse.args && line.inverse.args.rev != null ? line.inverse.args.rev
      : (line.more && line.more.rev != null ? line.more.rev : null));
    if (want != null) return revs.filter(function (v) { return str(v.rev) === str(want); })[0] || null;
    // Else the same actor and words, the same minute.
    return revs.filter(function (v) {
      return str(v.actor) === str(line.actor) && str(v.words) === str(line.words) && Math.abs(Number(v.at_ms) - Number(line.t_ms)) < 60e3;
    })[0] || null;
  }
  /* Lines in the window: the feed's, plus any revision the feed has no line for. */
  function activityLines() {
    var lines = S.act.lines.slice();
    var seen = {};
    lines.forEach(function (l) { var v = revOf(l); if (v) seen[str(v.rev)] = 1; });
    S.act.revs.forEach(function (v) {
      if (seen[str(v.rev)]) return;
      if (Number(v.at_ms) < S.act.from || Number(v.at_ms) > S.act.to) return;
      var r = find(v.order);
      lines.push({ id: 'rev-' + v.rev, rev: v.rev, t_ms: v.at_ms, actor: str(v.actor || 'YOU'), words: str(v.words),
        subject: v.order ? { kind: 'order', id: r ? str(r.id) : str(v.order), label: r ? baseName(r) : str(v.order) } : null });
    });
    return window.FeedLine ? window.FeedLine.arrange(lines) : lines;
  }
  function undoneOf(v) {
    if (!v) return null;
    if (v.undone) return { at_ms: v.undone.at_ms, actor: str(v.undone.actor || 'YOU') };
    return S.undone[str(v.rev)] || null;
  }
  function actWords(line) {
    var w = str(line.words).split(' · local')[0];
    return w;
  }
  function actLine(line) {
    var FL = window.FeedLine;
    var v = revOf(line);
    var gone = undoneOf(v);
    var opts = { doc: doc, nav: function (k, id) { openDossier(k, id); } };
    var drawn = line;
    if (v) {
      drawn = Object.assign({}, line);
      if (gone) delete drawn.inverse;
      else if (v.undo) drawn.inverse = { label: (line.inverse && line.inverse.label) || 'Undo', act: 'orders_revert', args: { rev: v.undo.rev } };
      else if (v.redo) drawn.inverse = { label: 'Redo', act: 'orders_redo', args: { rev: v.redo.rev } };
      else delete drawn.inverse;
      opts.onInverse = function (inv) { return inv.act === 'orders_redo' ? redo(v) : revert(v); };
    }
    var n = FL.node(drawn, opts);
    n.removeAttribute('role');
    var body = n.querySelector('.fl-w');
    var since = (v && v.since) || line.since;
    if (body && since && since.words) {
      body.appendChild(tx(SEP));
      body.appendChild(el('span', since.warn ? 'warn' : null, str(since.words)));
    }
    if (body && gone) body.appendChild(tx(SEP + 'undone ' + hhmm(gone.at_ms) + ' by ' + gone.actor));
    if (v) {
      n.setAttribute('data-rev', str(v.rev));
      var inv = n.querySelector('.ctl > button.lb:last-child');
      if (inv && drawn.inverse) {
        inv.setAttribute('data-inverse', drawn.inverse.act);
        inv.setAttribute('aria-label', inv.textContent + ' ' + str(line.actor) + ' ' + hhmm(line.t_ms) + ', ' + actWords(line));
        if (drawn.inverse.act === 'orders_redo') inv.setAttribute('aria-keyshortcuts', 'Shift+Meta+Z');
      }
    }
    if (doc.querySelector('.command-desktop')) {
      var controls = n.querySelector('.ctl');
      if (!controls) controls = n.appendChild(el('span', 'ctl'));
      var inspect = el('button', 'ord-record', 'Record');
      controls.insertBefore(inspect, controls.firstChild);
      inspect.type = 'button'; inspect.setAttribute('aria-label', 'Inspect record: ' + str(line.words));
      inspect.addEventListener('click', function () {
        S.act.inspected = line; draw();
        var panel = S.host.querySelector('.ord-record-panel');
        if (panel) { panel.focus(); panel.scrollIntoView && panel.scrollIntoView({ block:'nearest' }); }
      });
    }
    return n;
  }
  function recordPanel(line) {
    var panel = el('section', 'ord-record-panel'); panel.tabIndex = -1;
    panel.setAttribute('aria-label', 'Activity record');
    var head = panel.appendChild(el('div', 'ord-record-head'));
    head.appendChild(el('h3', null, 'Activity record'));
    var close = head.appendChild(el('button', 'btn', 'Close record')); close.type = 'button';
    close.addEventListener('click', function () {
      S.act.inspected = null; draw();
      var row = S.host.querySelector('[data-line="' + cssEsc(str(line.id)) + '"] .ord-record');
      if (row) row.focus(); else { var input = S.host.querySelector('.ord-activity-filters input'); if (input) input.focus(); }
    });
    panel.appendChild(el('p', null, str(line.words)));
    var facts = panel.appendChild(el('dl', 'ord-record-facts'));
    [['Record ID', line.id], ['Actor', line.actor], ['Order', line.order], ['Block', line.block], ['Subject', line.subject && line.subject.id]].forEach(function (entry) {
      facts.appendChild(el('dt', null, entry[0])); facts.appendChild(el('dd', null, entry[1] == null ? 'Not recorded' : str(entry[1])));
    });
    var subjectId = line.subject && line.subject.id;
    if(window.LabLookup && /^(0|1|2|4|5|9|10)-[0-9]+$/.test(str(subjectId))) {
      var lookup = panel.appendChild(el('button','btn ord-record-lookup','Look up subject ' + subjectId)); lookup.type='button';
      lookup.addEventListener('click',function(){window.LabLookup.open(subjectId,{id:line.id,block:line.block});});
    }
    var requestId = line.more && line.more.request_id;
    if (typeof requestId === 'string' && requestId.length) {
      facts.appendChild(el('dt', null, 'Request ID')); facts.appendChild(el('dd', null, requestId));
      var related = S.act.lines.filter(function (record) {
        return record.more && record.more.request_id === requestId;
      }).sort(function (a, b) { return Number(a.t_ms) - Number(b.t_ms); });
      panel.appendChild(el('h4', null, 'Same request'));
      panel.appendChild(el('p', 'hint', 'Exact request ID matches in loaded history, oldest first. Actor and search filters do not limit this list. Older or unrecorded events may be missing; matching records do not prove completion.'));
      var trace = panel.appendChild(el('ol', 'ord-request-trace'));
      related.forEach(function (record) {
        var item = trace.appendChild(el('li'));
        item.appendChild(el('span', 'hint', hhmm(record.t_ms) + ' · ' + str(record.actor) + ' · ' + str(record.id)));
        var open = item.appendChild(el('button', 'btn', str(record.words) || str(record.id))); open.type = 'button';
        if (record.id === line.id) open.setAttribute('aria-current', 'true');
        open.addEventListener('click', function () {
          S.act.inspected = record; draw();
          var next = S.host.querySelector('.ord-record-panel'); if (next) next.focus();
        });
      });
      if (!related.length) panel.appendChild(el('p', 'hint', 'This request is no longer in the loaded history.'));
    }
    var wanted = line.rev != null ? line.rev : line.more && line.more.rev != null ? line.more.rev : line.inverse && line.inverse.args && line.inverse.args.rev;
    var revision = wanted == null ? null : S.act.revs.filter(function (r) { return str(r.rev) === str(wanted); })[0];
    if (revision) {
      panel.appendChild(el('h4', null, 'Revision ' + str(revision.rev)));
      var table = panel.appendChild(el('table', 'tbl')); table.setAttribute('aria-label', 'Recorded configuration changes');
      var headers = table.appendChild(el('thead')).appendChild(el('tr'));
      ['Field', 'Before', 'After'].forEach(function (name) { var th = headers.appendChild(el('th', null, name)); th.scope = 'col'; });
      var body = table.appendChild(el('tbody'));
      (revision.changes || []).forEach(function (change) {
        var row = body.appendChild(el('tr'));
        [change.path, change.from == null ? 'Absent' : JSON.stringify(change.from), change.to == null ? 'Absent' : JSON.stringify(change.to)].forEach(function (value) { row.appendChild(el('td', null, value)); });
      });
      if (!(revision.changes || []).length) panel.appendChild(el('p', 'hint', 'Field changes were not returned for this revision.'));
    } else panel.appendChild(el('p', 'hint', wanted == null ? 'No exact revision link was recorded.' : 'Revision ' + str(wanted) + ' is not in the loaded history.'));
    if (line.more && (line.more.code != null || line.more.words)) {
      panel.appendChild(el('h4', null, 'Refusal details'));
      panel.appendChild(el('p', null, (line.more.code != null ? 'Code ' + str(line.more.code) + ': ' : '') + str(line.more.words)));
    }
    var raw = panel.appendChild(el('details')); raw.appendChild(el('summary', null, 'Source records'));
    raw.appendChild(el('pre', null, JSON.stringify({ activity:line, revision:revision || null }, null, 2)));
    return panel;
  }
  function activityCard() {
    var all = activityLines();
    var counts = { ALL: all.length };
    all.forEach(function (l) { counts[l.actor] = (counts[l.actor] || 0) + 1; });
    var shown = S.by === 'ALL' ? all : all.filter(function (l) { return l.actor === S.by; });
    var picks = Object.keys(S.pick).filter(function (k) { return S.pick[k]; });
    if (S.by === 'ORDER' && picks.length) shown = shown.filter(function (l) { return picks.indexOf(str(l.order)) >= 0; });
    var query = str(S.act.query).trim().toLowerCase();
    if (query) shown = shown.filter(function (l) {
      return [l.words, l.order, l.actor, l.id, l.rev, l.more && l.more.request_id, l.subject && l.subject.id, l.subject && l.subject.label].map(str).join(' ').toLowerCase().indexOf(query) >= 0;
    });
    if (S.act.important) shown = shown.filter(function (l) { return l.severity === 'important'; });
    var range = hhmm(S.act.from) + '–' + hhmm(S.act.to);
    var word = S.by === 'ALL' ? 'All' : window.FeedLine.ACTOR_WORD[S.by];

    var c = el('section', 'pnl ord-act');
    var h = el('div', 'pnl-h');
    var h2 = el('h2', 't', word + SEP + range + SEP + plural(shown.length, 'act'));
    h2.id = newId('h');
    c.setAttribute('aria-labelledby', h2.id);
    h.appendChild(h2);
    h.appendChild(el('span', 'xs hint', ageOf(S.act.readAt)));
    h.appendChild(el('span', 'grow'));
    h.appendChild(spanPicker());
    if (!doc.querySelector('.command-desktop')) h.appendChild(moreButton('Agent acts', []));
    c.appendChild(h);

    var b = el('div', 'pnl-b');
    var row = el('div', 'rowx');
    var lab = el('span', 'lbl-s hint', 'By');
    lab.id = newId('by');
    row.appendChild(lab);
    var seg = el('div', 'seg xs');
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-labelledby', lab.id);
    FILTERS.forEach(function (k, i) {
      var btn = el('button', null, (k === 'ALL' ? 'All' : window.FeedLine.ACTOR_WORD[k]) + ' ' + (counts[k] || 0));
      btn.type = 'button';
      btn.setAttribute('role', 'radio');
      btn.setAttribute('data-by', k);
      btn.setAttribute('aria-checked', S.by === k ? 'true' : 'false');
      btn.tabIndex = S.by === k ? 0 : -1;
      btn.addEventListener('click', function () { setBy(k); });
      btn.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        setBy(FILTERS[(i + (e.key === 'ArrowRight' ? 1 : FILTERS.length - 1)) % FILTERS.length], true);
      });
      seg.appendChild(btn);
    });
    row.appendChild(seg);
    b.appendChild(row);
    var filters = b.appendChild(el('div', 'ord-activity-filters'));
    var searchLabel = filters.appendChild(el('label', null, 'Find activity'));
    var search = searchLabel.appendChild(el('input'));
    search.type = 'search'; search.value = S.act.query || '';
    search.placeholder = 'Order, player, revision or message';
    search.addEventListener('input', function () {
      var pos = search.selectionStart; S.act.query = search.value; draw();
      var next = S.host.querySelector('.ord-activity-filters input[type=search]');
      next.focus(); if (pos != null) next.setSelectionRange(pos, pos);
    });
    var importantLabel = filters.appendChild(el('label', 'ord-important'));
    var important = importantLabel.appendChild(el('input'));
    important.type = 'checkbox'; important.checked = !!S.act.important;
    importantLabel.appendChild(tx('Important only'));
    important.addEventListener('change', function () { S.act.important = important.checked; draw(); });
    if (S.act.feedless || S.act.historyless || S.act.capped) {
      var note = b.appendChild(el('div', 'ord-activity-note'));
      note.setAttribute('role', 'status');
      note.appendChild(tx([S.act.feedless ? 'Activity feed unavailable.' : '', S.act.historyless ? 'Revision history unavailable.' : '', S.act.capped ? 'Read limit reached; this window may be incomplete. Choose a shorter period.' : ''].filter(Boolean).join(' ')));
      var retry = note.appendChild(el('button', 'btn', 'Read again'));
      retry.type = 'button'; retry.addEventListener('click', function () { readActivity(); });
    }
    // With Order checked, a second row splits it into its Orders (K0 part 21 note 3).
    if (S.by === 'ORDER') {
      var per = {};
      all.forEach(function (l) { if (l.actor === 'ORDER' && l.order) per[l.order] = (per[l.order] || 0) + 1; });
      var keys = Object.keys(per).sort(function (x, y) { return per[y] - per[x]; });
      if (keys.length) {
        var r2 = el('div', 'rowx');
        var l2 = el('span', 'lbl-s hint', 'Order');
        l2.id = newId('byo');
        r2.appendChild(l2);
        var g2 = el('div', 'seg xs');
        g2.setAttribute('role', 'group');
        g2.setAttribute('aria-labelledby', l2.id);
        keys.forEach(function (k) {
          var t = el('button', null, k + ' ' + per[k]);
          t.type = 'button';
          t.setAttribute('aria-pressed', S.pick[k] ? 'true' : 'false');
          t.setAttribute('data-pick', k);
          t.addEventListener('click', function () { S.pick[k] = !S.pick[k]; draw(); var x = S.host && S.host.querySelector('[data-pick="' + cssEsc(k) + '"]'); if (x) x.focus(); });
          g2.appendChild(t);
        });
        r2.appendChild(g2);
        b.appendChild(r2);
      }
    }
    // The Undo / Redo result line sits at the card's head (B5:4a).
    var slot = el('div', 'ord-res');
    if (S.result && S.result.node) slot.appendChild(S.result.node);
    b.appendChild(slot);
    if (S.act.inspected) b.appendChild(recordPanel(S.act.inspected));
    var feed = el('div', 'feed');
    feed.setAttribute('role', 'log');
    feed.setAttribute('aria-label', word + SEP + range);
    if (S.act.feedless && !shown.length) feed.appendChild(el('p', 'xs hint', 'Feed not read'));
    if (!shown.length && !S.act.loading && !S.act.feedless) feed.appendChild(el('p', 'hint', 'No activity matches these filters.'));
    shown.forEach(function (l) { feed.appendChild(actLine(l)); });
    b.appendChild(feed);
    c.appendChild(b);
    return c;
  }
  function cssEsc(s) { return String(s).replace(/["\\]/g, '\\$&'); }
  function ageOf(t) { if (!t) return ''; var s = Math.max(0, Math.round((now() - t) / 1000)); return s < 60 ? s + ' s' : Math.round(s / 60) + ' min'; }
  function spanPicker() {
    var wrap = el('span', 'rel');
    var w = spanOf();
    var b = el('button', 'pick');
    b.type = 'button';
    b.setAttribute('aria-haspopup', 'menu');
    b.setAttribute('aria-expanded', 'false');
    b.appendChild(tx(w[1] + ' '));
    b.appendChild(el('span', 'opn', '▾'));
    wrap.appendChild(b);
    var menu = null;
    b.addEventListener('click', function () {
      if (menu) { wrap.removeChild(menu); menu = null; b.setAttribute('aria-expanded', 'false'); return; }
      menu = el('div', 'menu fl-menu');
      menu.setAttribute('role', 'menu');
      WINDOWS.forEach(function (x) {
        var it = el('button', x[0] === S.span ? 'on' : null, x[1]);
        it.type = 'button';
        it.setAttribute('role', 'menuitemradio');
        it.setAttribute('aria-checked', x[0] === S.span ? 'true' : 'false');
        it.addEventListener('click', function () { S.span = x[0]; S.act.lines = []; readActivity(); });
        menu.appendChild(it);
      });
      wrap.appendChild(menu);
      b.setAttribute('aria-expanded', 'true');
    });
    return wrap;
  }
  function setBy(k, focus) {
    S.by = k;
    save(BY_KEY, k);
    draw();
    if (focus && S.host) { var b = S.host.querySelector('[data-by="' + k + '"]'); if (b) b.focus(); }
  }

  /* The yield table (K0 part 21): one row per Order that signed, sorted by α per
   * tx; Won prints what was lost under it; Budget is the row's own. Drawn only
   * when mcp_orders_status carries `last_hour`. */
  function yieldCard() {
    var L = S.status && S.status.last_hour;
    if (!L || !Array.isArray(L.rows)) return null;
    var c = el('section', 'pnl ord-yield');
    var h = el('div', 'pnl-h');
    var h2 = el('h2', 't', 'Orders' + SEP + 'last hour');
    h2.id = newId('h');
    c.setAttribute('aria-labelledby', h2.id);
    h.appendChild(h2);
    h.appendChild(el('span', 'xs hint', (L.from_ms ? hhmm(L.from_ms) + '–' + hhmm(L.to_ms) + SEP : '') + ageWords()));
    h.appendChild(el('span', 'grow'));
    // An Order that signed nothing has no row: `10 idle Orders ›` (14 − 4 drawn).
    var idle = rows().filter(function (r) { return !L.rows.some(function (y) { return find(y.id) === r; }); }).length;
    if (idle > 0) {
      var a = el('a', 'door', idle + ' idle Orders ');
      a.href = '#';
      a.appendChild(el('span', 'opn', '›'));
      a.addEventListener('click', function (e) { e.preventDefault(); var C = command(); if (C && C.go) C.go('orders', 'all'); });
      h.appendChild(a);
    }
    h.appendChild(moreButton('Orders last hour', []));
    c.appendChild(h);
    var t = el('table', 'tbl cmp fit');
    t.setAttribute('aria-label', 'Orders, last hour');
    var hd = t.appendChild(el('thead')).appendChild(el('tr'));
    [['Order'], ['Signed', 'r'], ['Refused', 'r'], ['Won'], ['Cost'], ['Yield', 'r', 'descending'], ['Budget', 'r']].forEach(function (x) {
      var th = el('th', x[1] || null, x[0]);
      if (x[2]) th.setAttribute('aria-sort', x[2]);
      hd.appendChild(th);
    });
    var tb = t.appendChild(el('tbody'));
    L.rows.slice().sort(function (x, y) { return (num(y.yield && y.yield.per_tx) || 0) - (num(x.yield && x.yield.per_tx) || 0); }).forEach(function (y) {
      var r = find(y.id);
      var tr = tb.appendChild(el('tr'));
      tr.setAttribute('data-yield', str(y.id));
      var a = el('a', 'ref', r ? baseName(r) : str(y.name || y.id));
      a.href = '#';
      a.addEventListener('click', function (e) { e.preventDefault(); openDossier('order', r ? str(r.id) : str(y.id)); });
      tr.appendChild(el('td')).appendChild(a);
      tr.appendChild(el('td', 'r', y.signed));
      tr.appendChild(el('td', 'r' + (num(y.refused) ? ' warn' : ''), y.refused));
      tr.appendChild(wonCell(y.won, y.lost));
      tr.appendChild(costCell(y.cost));
      tr.appendChild(yieldCell(y.yield));
      tr.appendChild(el('td', 'r', r && r.budget && r.budget.limit != null ? (num(r.budget.used) || 0) + '/' + r.budget.limit + ' ' + unitWords(r.budget.unit) : ''));
    });
    var T = L.total;
    if (T) {
      var tf = t.appendChild(el('tfoot')).appendChild(el('tr'));
      var th = el('th', null, 'Total');
      th.setAttribute('scope', 'row');
      tf.appendChild(th);
      tf.appendChild(el('td', 'r', T.signed));
      tf.appendChild(el('td', 'r' + (num(T.refused) ? ' warn' : ''), T.refused));
      tf.appendChild(wonCell({ alpha: T.won_alpha }, T.lost_alpha ? { alpha: T.lost_alpha } : null));
      var ct = el('td');
      ct.appendChild(valNode(T.tx + ' tx'));
      tf.appendChild(ct);
      tf.appendChild(yieldCell({ per_tx: T.per_tx }));
      tf.appendChild(el('td'));
    }
    var tableHost = c;
    if (doc.querySelector('.command-desktop')) {
      tableHost = c.appendChild(el('div', 'ord-yield-scroll'));
      tableHost.tabIndex = 0; tableHost.setAttribute('role', 'region');
      tableHost.setAttribute('aria-label', 'Order costs and yield');
    }
    tableHost.appendChild(t);
    return c;
  }
  function alpha(n) { var v = el('span', 'val'); v.appendChild(tx(commas(n) + ' ')); v.appendChild(el('span', 'cur', 'α')); return v; }
  function wonCell(won, lost) {
    var td = el('td');
    if (won) {
      if (won.words) td.appendChild(tx(str(won.words) + SEP));
      if (won.label) td.appendChild(tx(str(won.label) + ' '));
      if (won.alpha != null) td.appendChild(alpha(won.alpha));
    }
    if (lost && lost.alpha != null) {
      td.appendChild(el('br'));
      var l = el('span', 'xs warn');
      l.appendChild(tx('lost ' + (lost.words ? str(lost.words) + SEP : '')));
      l.appendChild(alpha(-Math.abs(lost.alpha)));
      td.appendChild(l);
    }
    return td;
  }
  function costCell(c) {
    var td = el('td');
    if (!c) return td;
    td.appendChild(valNode(c.tx + ' tx'));
    if (c.charge) { td.appendChild(tx(SEP)); td.appendChild(valNode(c.charge.acts + ' × ' + c.charge.each + ' charge')); }
    if (c.mhs != null) { td.appendChild(tx(SEP)); var v = valNode(c.mhs + ' '); v.appendChild(el('span', 'cur', 'MH/s')); td.appendChild(v); }
    return td;
  }
  function yieldCell(y) {
    var td = el('td', 'r yl');
    if (!y || y.per_tx == null) return td;
    var neg = num(y.per_tx) < 0;
    var a = el('span', 'val' + (neg ? ' warn' : ''));
    a.appendChild(tx(commas(num(y.per_tx), Math.abs(num(y.per_tx)) < 100 ? 1 : 0) + ' '));
    a.appendChild(el('span', 'cur', 'α/tx'));
    td.appendChild(a);
    if (y.per_input != null) {
      td.appendChild(el('br'));
      var b = el('span', 'xs val' + (neg ? ' warn' : ' hint'));
      b.appendChild(tx((typeof y.per_input === 'number' ? commas(y.per_input, Math.abs(y.per_input) < 100 && y.per_input % 1 ? 1 : 0) : str(y.per_input)) + ' '));
      b.appendChild(el('span', 'cur', str(y.input_unit)));
      td.appendChild(b);
    }
    return td;
  }

  // ── Undo / Redo on an Activity line (B5:4a, 4b) ─────────────────────────
  /* `orig` is the act the line named (the AGENT revision), carried through a
   * chain of Undo → Redo → Undo so every button is named by that act. */
  // The history names no chain (an undo's own rev carries its Redo), so this
  // window remembers which act each Undo / Redo revision answers: rev → the
  // act's rev. The act's line says `undone ‹t› by YOU` while it stands undone.
  var ORIG = {};
  function origOf(rev) { return ORIG[str(rev)] != null ? ORIG[str(rev)] : str(rev); }
  function revert(v, orig) {
    var want = v.undo && v.undo.rev != null ? v.undo.rev : v.rev;
    var o = origOf(want);
    return invoke('mcp_orders_revert', { rev: want }).then(function (nv) {
      S.undone[o] = { at_ms: now(), actor: 'YOU' };
      if (nv && nv.rev != null) ORIG[str(nv.rev)] = o;
      return after(nv, orig || v, 'undo');
    });
  }
  function redo(v, orig) {
    var want = v.redo && v.redo.rev != null ? v.redo.rev : v.rev;
    var o = origOf(want);
    return invoke('mcp_orders_redo', { rev: want }).then(function (nv) {
      delete S.undone[o];
      if (nv && nv.rev != null) ORIG[str(nv.rev)] = o;
      return after(nv, orig || v, 'redo');
    });
  }
  /* The new revision is the result: its words, then its own inverse (Redo after
   * an Undo, Undo after a Redo), focused. */
  function after(nv, of, kind) {
    nv = nv || {};
    var p = el('p', 'res');
    p.tabIndex = -1;
    p.setAttribute('data-result', kind);
    var s = el('span');
    s.setAttribute('role', 'status');
    var ok = el('span', 'ok', '✓');
    ok.setAttribute('aria-hidden', 'true');
    s.appendChild(ok);
    s.appendChild(tx(str(nv.words)));
    p.appendChild(s);
    p.appendChild(tx(' '));
    var label = nv.redo ? 'Redo' : (nv.undo ? 'Undo' : null);
    if (label) {
      var b = el('button', 'lb', label);
      b.type = 'button';
      b.setAttribute('data-inverse', label === 'Redo' ? 'orders_redo' : 'orders_revert');
      b.setAttribute('aria-label', label + ' ' + str(of.actor) + ' ' + hhmm(of.at_ms) + ', ' + actWords(of));
      if (label === 'Redo') b.setAttribute('aria-keyshortcuts', 'Shift+Meta+Z');
      b.addEventListener('click', function () { (label === 'Redo' ? redo(nv, of) : revert(nv, of)).catch(function () { return null; }); });
      p.appendChild(b);
    }
    S.result = { node: p, rev: nv, of: of, kind: kind, label: label };
    return Promise.all([refresh().catch(function () { return null; }), readActivity()]).then(function () {
      if (S.host && S.tab === 'activity') draw();
      try { p.focus(); } catch (e) { /* fine */ }
      // The Order it changed opens beside it (B5:4b).
      var r = find(nv.order || of.order);
      if (r) { openDossier('order', str(r.id)); try { p.focus(); } catch (e) { /* fine */ } }
      return nv;
    });
  }

  // ── Drawing ─────────────────────────────────────────────────────────────
  function draw() {
    var host = S.host;
    if (!host) return;
    var keep = doc.activeElement && host.contains(doc.activeElement) ? focusKey(doc.activeElement) : null;
    // The result line keeps focus across a redraw (it is re-attached, not rebuilt).
    var keepRes = S.result && S.result.node && S.result.node.contains(doc.activeElement) ? doc.activeElement : null;
    host.innerHTML = '';
    host.setAttribute('data-tab', S.tab);
    host.classList.add('cmd-orders');
    if (S.tab === 'activity') {
      var col = el('div', 'col');
      col.appendChild(activityCard());
      var y = yieldCard();
      if (y) col.appendChild(y);
      host.appendChild(col);
      if (S.act.focusUndo && !S.act.loading && S.act.readAt) {
        S.act.focusUndo = false;
        var u = host.querySelector('.feed [data-rev] .ctl > button.lb[data-inverse="orders_revert"]');
        if (u) u.focus();
      }
    } else {
      drawOrders(host);
    }
    if (keep) { var n = host.querySelector(keep); if (n && n !== doc.activeElement) { try { n.focus(); } catch (e) { /* fine */ } } }
    if (keepRes && keepRes.isConnected && keepRes !== doc.activeElement) { try { keepRes.focus(); } catch (e) { /* fine */ } }
  }
  function focusKey(n) {
    if (n.matches('.ord-activity-filters input[type=search]')) return '.ord-activity-filters input[type=search]';
    if (n.matches('.ord-activity-filters input[type=checkbox]')) return '.ord-activity-filters input[type=checkbox]';
    if (n.matches('.ord-filters input')) return '.ord-filters input';
    if (n.matches('.ord-filters select')) return '.ord-filters select';
    var o = closest(n, '[data-order]');
    if (o && n.getAttribute('role') === 'switch') return '[data-order="' + cssEsc(o.getAttribute('data-order')) + '"] [role=switch]';
    if (o && n.hasAttribute('data-order-link')) return '[data-order-link="' + cssEsc(n.getAttribute('data-order-link')) + '"]';
    if (n.hasAttribute('data-by')) return '[data-by="' + n.getAttribute('data-by') + '"]';
    return null;
  }
  function render(host, tab, opts) {
    if (S.host !== host) { unmount(S.host); S.host = host; }
    opts = opts || {};
    if (opts.command) S.command = opts.command;
    var keys = tabs().map(function (t) { return t.key; });
    var was = S.tab;
    S.tab = keys.indexOf(str(tab)) >= 0 ? str(tab) : 'all';
    if (S.tab === 'activity') {
      if (was !== 'activity') { S.act.focusUndo = S.by === 'AGENT'; readActivity(); }
    }
    draw();
    return host;
  }
  function unmount(host) {
    if (!host || host !== S.host) return;
    S.host = null;
  }

  // ── The Order Dossier (dossier.js asks; B5:3, 4) ────────────────────────
  function dossierModel(m, id) {
    var r = find(id) || (m && find(m.id));
    if (!m || !r || !S.live) return m;
    var st = stateOf(r);
    m.id = str(r.id);
    m.title = baseName(r);
    m.hideId = true;
    var sub = ['Order', SEP, ROOM_WORD[roomOf(r)] || GROUP_WORD[groupOf(r)]];
    if (r.scope) { sub.push(SEP); sub.push(scopeNode(r.scope)); }
    if (r.autonomy && !new RegExp('(^|· )' + str(r.autonomy) + '$').test(str(r.scope))) sub.push(SEP + str(r.autonomy));
    m.sub = sub;
    var vit = [{ pill: 'st' + (st === 'blocked' ? ' warn' : ''), t: [stateWords(r)] }];
    if (r.budget && r.budget.limit != null) vit.push({ t: [(num(r.budget.used) || 0) + '/' + r.budget.limit, { u: unitWords(r.budget.unit) }] });
    if (r.last_act && r.last_act.t_ms) vit.push({ t: [hhmm(r.last_act.t_ms), { u: 'last act' }] });
    if (r.set_by && r.set_by.actor) {
      var who = el('span', r.set_by.actor === 'AGENT' ? 'sec' : null, str(r.set_by.actor));
      vit.push({ t: [{ u: 'set by' }, who, r.set_by.actor !== 'YOU' && r.set_by.at_ms ? ' ' + hhmm(r.set_by.at_ms) : ''] });
    }
    m.vitals = vit;
    m.verbs = { role: 'you', state: { holding: isHeld(r) } };
    // Overview: what the row says, as label over value; then the loop's own config when it has one.
    var base = m.tabs && m.tabs.overview;
    m.tabs = Object.assign({}, m.tabs || {}, { overview: function (p, nav) {
      var dl = el('dl', 'kv');
      var add = function (k, v) { if (v == null || v === '') return; dl.appendChild(el('dt', null, k)); var dd = el('dd'); if (v.nodeType) dd.appendChild(v); else dd.textContent = String(v); dl.appendChild(dd); };
      add('State', stateWords(r) + (stateOf(r) === 'holding' && !isHeld(r) ? SEP + 'switched off' : ''));
      if (r.blocked_detail) add('blocked by', str(r.blocked_detail));
      if (r.hold && r.hold.at_ms) add('Held', 'by ' + str(r.hold.by || 'YOU') + ' ' + hhmm(r.hold.at_ms));
      add('Scope', str(r.scope) || str(r.autonomy || ''));
      add('Budget', r.budget && r.budget.limit != null ? (num(r.budget.used) || 0) + '/' + r.budget.limit + ' ' + unitWords(r.budget.unit) : '');
      if (r.spends_charge) add('Spends charge', num(r.forecast_6h) != null ? plural(num(r.forecast_6h), 'act') + ' in 6 h' : 'yes');
      if (r.last_act && (r.last_act.words || r.last_act.t_ms)) {
        var la = el('span');
        if (r.last_act.t_ms) la.appendChild(tx(hhmm(r.last_act.t_ms) + ' '));
        if (window.FeedLine && window.FeedLine.wordsInto) window.FeedLine.wordsInto(la, str(r.last_act.words), r.last_act.refs || [], { doc: doc }); else la.appendChild(tx(str(r.last_act.words)));
        add('Last act', la);
      }
      if (r.set_by && r.set_by.actor) add('Set by', str(r.set_by.actor) + (r.set_by.at_ms ? ' ' + hhmm(r.set_by.at_ms) : ''));
      p.appendChild(dl);
      if (typeof base !== 'function') return;
      var more = el('div');
      try { base(more, nav); } catch (e) { return; }
      if (!/No such Order/.test(more.textContent)) while (more.firstChild) p.appendChild(more.firstChild);
    } });
    m.targets = Object.assign({}, m.targets || {}, { section: ['orders', 'activity'] });
    return m;
  }
  /* Hold / Resume from the Order's bar: the Dossier re-reads, the result line
   * sits under its vitals with its one inverse (B5:3: `✓ Resumed Order Response` + Undo). */
  function dossierAct(m, key, host) {
    var r = find(m.id);
    if (!r) return Promise.resolve(null);
    var id = str(r.id), name = baseName(r);
    var p = key === 'resume' ? resume([id]) : hold({ ids: [id] });
    return p.then(function () {
      var D = window.Dossier;
      var opts = Object.assign({}, (host && host._dosOpts) || {}, { tab: null });
      return Promise.resolve(D && host ? D.render(host, 'order', id, opts) : null).then(function () {
        if (!host) return;
        var res = el('p', 'res');
        res.tabIndex = -1;
        res.setAttribute('data-result', key);
        var s = el('span');
        s.setAttribute('role', 'status');
        var ok = el('span', 'ok', '✓');
        ok.setAttribute('aria-hidden', 'true');
        s.appendChild(ok);
        s.appendChild(tx((key === 'resume' ? 'Resumed' : 'Held') + ' Order ' + name));
        res.appendChild(s);
        res.appendChild(tx(' '));
        var u = el('button', 'lb', 'Undo');
        u.type = 'button';
        u.setAttribute('aria-label', 'Undo, ' + (key === 'resume' ? 'resumed ' : 'held ') + name);
        u.addEventListener('click', function () { dossierAct(m, key === 'resume' ? 'hold' : 'resume', host); });
        res.appendChild(u);
        var v = host.querySelector('.dos-v');
        if (v && v.parentNode) v.parentNode.insertBefore(res, v.nextSibling); else host.appendChild(res);
        try { res.focus(); } catch (e) { /* fine */ }
      });
    });
  }

  // ── Boot ────────────────────────────────────────────────────────────────
  function onKey(e) {
    if (!S.live) return;
    var low = String(e.key || '').toLowerCase();
    if ((e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && low === 'h') {
      e.preventDefault();
      e.stopPropagation();
      closeHold(true);
      var p = toggleAll();
      if (p && p.catch) p.catch(function () { return null; });
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && low === 'z' && S.result && S.result.label === 'Redo' && S.result.node && S.result.node.isConnected) {
      e.preventDefault();
      redo(S.result.rev, S.result.of).catch(function () { return null; });
    }
  }
  function start(opts) {
    opts = opts || {};
    if (opts.command) S.command = opts.command;
    if (opts.onChange) S.onChange = opts.onChange;
    if (S.started) return ready();
    S.started = true;
    window.addEventListener('keydown', onKey, true);
    var E = window.StructsEvents;
    var hear = function (e) {
      var d = e && e.payload;
      if (d && Array.isArray(d.orders)) take(d);
      else refresh().catch(function () { return null; });
    };
    if (E && E.listen) E.listen('orders-changed', hear);
    else if (window.__TAURI__ && window.__TAURI__.event) window.__TAURI__.event.listen('orders-changed', hear);
    setInterval(function () { if (S.live) refresh().catch(function () { return null; }); }, 15000);
    return ready().then(function (ok) { if (ok) changed(); return ok; });
  }

  // ── Feed-line inverses that are Orders' own acts (P3R_REPORT §6) ────────
  // FeedLine routes them here from Sitrep, ⌘K, a Dossier's Activity and Orders.
  var INVERSE_ACTS = { orders_resume: 1, orders_hold: 1, signer_pause: 1, orders_revert: 1, orders_redo: 1 };
  function handlesInverse(act) { return !!INVERSE_ACTS[str(act)]; }
  function inverse(inv, line) {
    var a = (inv && inv.args) || {}, act = str(inv && inv.act);
    if (act === 'signer_pause') return pauseSigner(!!a.paused, { from: 'line' });
    if (act === 'orders_hold') {
      var sc = a.scope || (a.ids ? { ids: a.ids } : null);
      if (!sc) return Promise.resolve(null);
      return hold(sc, { from: 'line' }).then(function (res) {
        if (typeof sc !== 'string') {
          var ids = ((res && res.held) || []).map(str);
          toast({ words: 'Held ' + (ids.length === 1 ? 'Order ' + names(ids)[0] : plural(ids.length, 'Order')),
            button: { label: 'Resume ' + ids.length, run: function () { return resume(ids); } } });
        }
        return res;
      });
    }
    if (act === 'orders_resume') {
      var ids2 = Array.isArray(a.ids) ? a.ids.map(str) : null;
      return resume(ids2, { from: 'line' }).then(function (res) {
        var back = ((res && res.resumed) || ids2 || []).map(str);
        toast({ words: 'Resumed ' + (back.length === 1 ? 'Order ' + names(back)[0] : plural(back.length, 'Order')),
          button: { label: 'Undo', aria: 'Undo, resumed ' + names(back).join(', '), run: function () { return hold({ ids: back }); } } });
        return res;
      });
    }
    if (act === 'orders_revert' || act === 'orders_redo') {
      var v = { rev: a.rev, at_ms: line && line.t_ms, actor: line && line.actor, words: line && line.words };
      v[act === 'orders_revert' ? 'undo' : 'redo'] = { rev: a.rev };
      // In Orders / Activity the result sits at the card head; elsewhere it is a toast.
      if (S.host && S.tab === 'activity' && S.host.isConnected && !S.host.classList.contains('hidden')) return act === 'orders_revert' ? revert(v) : redo(v);
      return invoke(act === 'orders_revert' ? 'mcp_orders_revert' : 'mcp_orders_redo', { rev: a.rev }).then(function (nv) {
        nv = nv || {};
        refresh().catch(function () { return null; });
        var lab = nv.redo ? 'Redo' : (nv.undo ? 'Undo' : null);
        toast({ words: str(nv.words), button: lab ? { label: lab, run: function () { return inverse({ act: lab === 'Redo' ? 'orders_redo' : 'orders_revert', args: { rev: (nv.redo || nv.undo).rev } }, line); } } : null });
        return nv;
      });
    }
    return Promise.resolve(null);
  }

  var Orders = window.Orders = {
    handlesInverse: handlesInverse,
    inverse: inverse,
    GROUPS: GROUPS,
    ROOMS: ROOMS,
    FILTERS: FILTERS,
    band: band,
    roomOf: roomOf,
    start: start,
    ready: ready,
    live: function () { return !!S.live; },
    on: on,
    refresh: refresh,
    status: function () { return S.status; },
    rows: rows,
    counts: counts,
    find: find,
    strip: strip,
    openHold: openHold,
    closeHold: function () { closeHold(true); },
    esc: esc,
    hold: hold,
    resume: resume,
    resumeHeld: resumeHeld,
    stillHeld: stillHeld,
    pauseSigner: pauseSigner,
    toggleAll: toggleAll,
    revert: revert,
    redo: redo,
    render: render,
    unmount: unmount,
    tabs: tabs,
    dossierModel: dossierModel,
    dossierAct: dossierAct,
    by: function () { return S.by; },
    setBy: setBy,
    readActivity: readActivity,
    findActivity: function (query) {
      S.act.query = str(query); S.act.important = false; S.act.inspected = null; S.by = 'ALL';
      var C = command();
      if (C && C.go) C.go('lab', 'activity');
      if (S.host && S.tab === 'activity') draw();
    },
    _state: S,
  };
  // Command hosts the section (command.js · native sections).
  (window.CommandNative = window.CommandNative || {}).orders = {
    ready: ready,
    tabs: tabs,
    render: render,
    unmount: unmount,
  };
})();
