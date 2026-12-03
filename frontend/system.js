// System — Command's System section (DESIGN §2 "System infra", §8c System /
// Notifications values, boards B14:3 and B14:4; P6-S).
//
//   Health         three cards (Clock and relays · Writes and work · Uplink), one
//                  row per part, a sick row amber `Degraded`; the H1's pill counts
//                  them and its hint reads `11 of 12 OK · signer link OK`; the
//                  Damage control card is its Order's log. `Copy systems log` sits
//                  under the page's ⋯ (and in Systems log).
//   Notifications  the B14:3 routing table: rows × OS · Alert · Needs you · Feed ·
//                  HUD (kit checkboxes; a surface a row never reaches is a
//                  disabled box), Sound (a sound-catalogue cue), Click opens, Mute.
//   Settings       Input / Press-and-hold acts (`Press and hold 1 s` ·
//                  `Press, then confirm`), read by Ticket.hold.
//   Prices         the board prices every Net uses (mcp_board_prices); a struct
//                  type's price is set here (mcp_board_prices_set, trusted).
//   Systems log    Damage control's lines and `Copy systems log` (the one export).
//   Engine · Access · Doctrine · Telemetry   their Terminal decks (command.js).
//
// ── API ────────────────────────────────────────────────────────────────────
//   SystemSection.health(reads)   → {cards, degraded, ok, of, signer_ok}   pure
//       reads = {health, tx, work, cluster, matrix, update, now}
//   SystemSection.read(tab)       → Promise (the tab's sources)
//   SystemSection.render(host, tab) · unmount(host)   (CommandNative.system)
//   SystemSection.state           the section's live state (tests read it)
//
// SOURCES: mcp_health (watchdog health + agent), mcp_tx_snapshot, mcp_work,
//   matrix_state, check_for_update (once per 10 min), Cluster.state (cluster.js),
//   mcp_feed_lines({actor:'ORDER Damage control'}), mcp_notify_routes,
//   mcp_board_prices. WRITES: mcp_notify_route_set, mcp_board_prices_set,
//   export_log_bundle.
// GAP: Uplink has no Traffic row — the app counts no bytes per day (D11).
//
// SECURITY. Every word read from the app is set with textContent; nothing read is
// parsed as markup.
(function () {
  'use strict';
  if (window.SystemSection) return;

  var doc = document;
  var NB = ' ';
  var SEP = NB + '· ';
  var OWN = { health: 1, notifications: 1, settings: 1, prices: 1, log: 1 };
  var TABS = [['health', 'Health'], ['notifications', 'Notifications'], ['settings', 'Settings'], ['prices', 'Prices'],
    ['engine', 'Engine'], ['access', 'Access'], ['doctrine', 'Doctrine'], ['log', 'Systems log'], ['telemetry', 'Telemetry']];
  var DEST_WORDS = { os: 'OS', alert: 'Alert', needs: 'Needs you', feed: 'Feed', hud: 'HUD' };
  var INPUT_KEY = 'structs.input.hold';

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
  function fmt(n) { var x = num(n); return x == null ? str(n) : Math.round(x).toLocaleString('en-US'); }
  function now() { return window.StructsClock && window.StructsClock.now ? window.StructsClock.now() : Date.now(); }
  function hhmm(ms) { var d = new Date(Number(ms)); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  function secs(s) { s = Math.max(0, Math.round(s)); return s < 60 ? s + ' s' : (s < 3600 ? Math.round(s / 60) + ' min' : Math.round(s / 360) / 10 + ' h'); }
  function invoke(cmd, args) {
    var T = window.__TAURI__;
    if (!T || !T.core || typeof T.core.invoke !== 'function') return Promise.reject('no bridge');
    try { return Promise.resolve(T.core.invoke(cmd, args || {})); } catch (e) { return Promise.reject(e); }
  }
  function read0(cmd, args) { return invoke(cmd, args).then(function (v) { return v; }, function () { return null; }); }
  function store() { try { return window.localStorage; } catch (e) { return null; } }
  function Tk() { return window.Ticket || null; }

  var S = { host: null, tab: 'health', reads: {}, routes: null, prices: null, lines: [], live: {}, focus: { r: 0, c: 0 },
    menu: null, update: null, updateAt: 0, readAt: 0, saved: false, slot: null };

  // ── Health (B14:4): the rows, pure ──────────────────────────────────────
  function row(key, part, detail, degraded) { return { key: key, part: part, detail: detail.filter(function (x) { return x != null && x !== ''; }), degraded: !!degraded }; }
  function health(r) {
    r = r || {};
    var h = r.health || {};
    var t = num(r.now) || now();
    var chain = h.chain || {};
    var clock = [];
    var head = num(chain.live_head);
    var syncStalled = num(h.sync_age_ms) != null && num(h.sync_interval_ms) > 0 && num(h.sync_age_ms) > 3 * num(h.sync_interval_ms);
    if (head) clock.push('block ' + fmt(head), hhmm(t)); else clock.push('no block yet');
    if (syncStalled) clock.push('sync stalled ' + secs(num(h.sync_age_ms) / 1000));
    var relays = [row('clock', 'Clock', clock, syncStalled)];
    var lag = num(chain.lag);
    relays.push(row('relay1', 'Relay 1', [lag == null ? 'no head read' : (chain.stalled ? 'stalled' + SEP : '') + fmt(lag) + (lag === 1 ? ' block behind' : ' blocks behind')], !!chain.stalled));
    var v = h.verify || {};
    var ga = h.guild_auth || {};
    var gReq = h.guild_api_requests || {};
    var loginFailing = !!ga.last_error && num(ga.logins_failed) > 0 && (ga.last_login_age_s == null || num(ga.last_login_age_s) > 600);
    if (v.source === 'lcd') {
      relays.push(row('relay2', 'Relay 2', [num(v.failovers_to_lcd) > 0 ? 'stalled' : null, 'skipped', 'reads on relay 1'], num(v.failovers_to_lcd) > 0));
    } else {
      relays.push(row('relay2', 'Relay 2', loginFailing ? ['login failing'] : [fmt(gReq.this_minute || 0) + ' reads this minute'], loginFailing));
    }
    var g = h.grass || {};
    var lastFrame = num(g.last_msg_age_s);
    var silent = g.connected === false || (lastFrame != null && lastFrame > 90);
    relays.push(row('sensor', 'Sensor feed', [g.connected === false ? 'silent' : null, lastFrame == null ? (g.connected === false ? null : 'no frame yet') : 'last frame ' + secs(lastFrame) + ' ago'], silent));
    var snap = h.snapshot || {};
    if (snap.hot_age_s != null) relays.push(row('snapshot', 'Snapshot', [secs(num(snap.hot_age_s)) + ' old'], false));

    var work = [];
    var tx = r.tx || {};
    var q = tx.queue || {};
    var queued = (q.in_flight ? 1 : 0) + (q.action_queue || []).length + (q.immediate_queue || []).length;
    if (r.tx) work.push(row('signer', 'Signer', tx.queue_error ? ['not answering'] : [fmt(queued) + ' queued'], !!tx.queue_error));
    var b = h.signing_bridge || {};
    var linkSick = !!b.down || !!b.client_saturated;
    var linkWords = b.down ? ['silent ' + secs(num(b.silent_ms) / 1000)] : (b.client_saturated ? ['saturated'] : (b.ever_responded === false ? ['no answer yet'] : ['answered ' + secs(num(b.silent_ms) / 1000) + ' ago']));
    if (h.signing_bridge) work.push(row('link', 'Signer link', linkWords, linkSick));
    var stats = (r.work && r.work.pow_stats) || null;
    if (stats) {
      var hps = stats.reduce(function (a, p) { return a + (num(p.est_hashrate_hps) || 0); }, 0);
      var mh = hps / 1e6;
      work.push(row('hashing', 'Hashing', [hps > 0 ? (mh >= 100 ? fmt(mh) : mh.toFixed(1)) + ' MH/s' : 'idle', stats.length ? fmt(stats.length) + ' running' : null], false));
    }
    var cm = r.cluster;
    if (cm && cm.cluster && cm.cluster.id) {
      var word = window.Cluster && window.Cluster.chip ? window.Cluster.chip(cm).value : (cm.stance === 'me' ? 'me' : 'in sync');
      work.push(row('cluster', 'Cluster', [word, num(cm.pherals) != null ? fmt(cm.pherals) + (num(cm.pherals) === 1 ? ' pheral' : ' pherals') : null], false));
    }

    var up = [];
    var ids = r.matrix && r.matrix.identities ? Object.keys(r.matrix.identities).map(function (k) { return r.matrix.identities[k]; }) : null;
    if (ids) {
      var on = ids.filter(function (i) { return i && (i.connected || i.state === 'connected' || i.status === 'connected'); })[0];
      up.push(row('comms', 'Comms', on ? ['connected as ' + str(on.name || on.player_name || on.player_id || on.user_id)] : ['not connected'], false));
    }
    if (h.agent) up.push(row('agent', 'Agent', [h.agent.last_call_ms ? 'last call ' + hhmm(h.agent.last_call_ms) : 'no call yet'], false));
    var u = r.update;
    if (u) up.push(row('build', 'Command build', [u.available ? 'update ' + str(u.latest || u.version || '') : 'current', u.publishing ? 'next build publishing' : null], false));

    var cards = [{ key: 'relays', title: 'Clock and relays', rows: relays }, { key: 'work', title: 'Writes and work', rows: work }, { key: 'uplink', title: 'Uplink', rows: up }];
    var all = relays.concat(work, up);
    var bad = all.filter(function (x) { return x.degraded; }).length;
    var link = work.filter(function (x) { return x.key === 'link'; })[0];
    return { cards: cards, degraded: bad, ok: all.length - bad, of: all.length, signer_ok: link ? !link.degraded : null };
  }

  // ── Reads ───────────────────────────────────────────────────────────────
  function readHealth() {
    var c = window.Cluster;
    var wantUpdate = now() - S.updateAt > 600000;
    return Promise.all([
      read0('mcp_health'), read0('mcp_tx_snapshot'), read0('mcp_work'), read0('matrix_state'),
      wantUpdate ? read0('check_for_update') : Promise.resolve(S.update),
      c && c.read ? Promise.resolve(c.read()).then(function () { return c.state && c.state.model; }, function () { return null; }) : Promise.resolve(null),
      read0('mcp_feed_lines', { actor: 'ORDER Damage control', limit: 50 }),
    ]).then(function (a) {
      if (wantUpdate) { S.update = a[4]; S.updateAt = now(); }
      S.reads = { health: a[0], tx: a[1], work: a[2], matrix: a[3], update: S.update, cluster: a[5] };
      S.lines = (a[6] && a[6].lines) || [];
      S.readAt = now();
    });
  }
  function readRoutes() { return read0('mcp_notify_routes').then(function (d) { if (d) S.routes = d; }); }
  function readPrices() { return read0('mcp_board_prices').then(function (d) { if (d) S.prices = d; }); }
  function read(tab) {
    tab = tab || S.tab;
    if (tab === 'notifications') return readRoutes();
    if (tab === 'prices') return readPrices();
    if (tab === 'settings') return Promise.resolve();
    return readHealth();
  }

  // ── Drawing helpers ─────────────────────────────────────────────────────
  function card(title, opts) {
    opts = opts || {};
    var p = el('section', 'pnl' + (opts.cls ? ' ' + opts.cls : ''));
    p.setAttribute('data-card', opts.key || '');
    var hd = p.appendChild(el('div', 'pnl-h'));
    var h2 = put(hd.appendChild(el('h2', 't')), Array.isArray(title) ? title : [title]);
    p.setAttribute('aria-label', h2.textContent);
    if (opts.hint != null) hd.appendChild(el('span', 'xs hint', opts.hint));
    hd.appendChild(el('span', 'grow'));
    if (opts.tail) put(hd, opts.tail);
    return p;
  }
  function moreMenu(label, items) {
    var wrap = el('span', 'rel');
    var b = wrap.appendChild(btn('door more', '⋯'));
    b.setAttribute('aria-haspopup', 'menu');
    b.setAttribute('aria-expanded', 'false');
    b.setAttribute('aria-label', label + ', more');
    b.addEventListener('click', function () {
      if (S.menu) { closeMenu(); return; }
      var m = el('div', 'menu fl-menu');
      m.setAttribute('role', 'menu');
      items.forEach(function (it) {
        var x = m.appendChild(btn(null, it.label));
        x.setAttribute('role', 'menuitem');
        x.addEventListener('click', function () { closeMenu(); it.run(); });
      });
      wrap.appendChild(m);
      b.setAttribute('aria-expanded', 'true');
      S.menu = { node: m, button: b };
      var first = m.querySelector('button');
      if (first) first.focus();
    });
    return wrap;
  }
  function closeMenu() {
    if (!S.menu) return false;
    if (S.menu.node.parentNode) S.menu.node.parentNode.removeChild(S.menu.node);
    S.menu.button.setAttribute('aria-expanded', 'false');
    try { S.menu.button.focus(); } catch (e) { /* gone */ }
    S.menu = null;
    return true;
  }
  function result(res) {
    if (!S.slot) return;
    if (Tk() && Tk().localLine) { Tk().localLine(S.slot, res); return; }
    S.slot.textContent = '';
    var p = S.slot.appendChild(el('p', 'res'));
    var st = p.appendChild(el('span'));
    st.setAttribute('role', 'status');
    st.textContent = '✓ ' + res.words;
  }
  function failLine(words) {
    if (!S.slot) return;
    S.slot.textContent = '';
    var p = S.slot.appendChild(el('p', 'res warn'));
    p.setAttribute('role', 'alert');
    p.textContent = words;
  }

  // ── Copy systems log (the one export) ───────────────────────────────────
  function copyLog() {
    return invoke('export_log_bundle').then(function (r) {
      var mb = r && num(r.mb) != null ? (Math.round(num(r.mb) * 10) / 10).toLocaleString('en-US') : null;
      var path = r && r.path ? str(r.path) : '';
      try { if (path && navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(path).catch(function () {}); } catch (e) { /* the reveal still happened */ }
      result({ words: 'Copied systems log' + (mb != null ? SEP + mb + ' MB' : '') });
      return r;
    }, function (e) { failLine('Systems log not copied' + SEP + str((e && e.message) || e)); return null; });
  }

  // ── Health tab ──────────────────────────────────────────────────────────
  function drawHealth(host) {
    var m = health(Object.assign({ now: now() }, S.reads));
    S.model = m;
    var head = host.appendChild(el('div', 'rowx g12'));
    head.setAttribute('role', 'tabpanel');
    head.appendChild(el('h1', 'h2', 'System'));
    if (m.degraded) head.appendChild(el('span', 'pill warn', m.degraded + ' degraded'));
    var link = m.signer_ok == null ? null : (m.signer_ok ? 'signer link OK' : 'signer link degraded');
    head.appendChild(el('span', 'xs hint', m.ok + ' of ' + m.of + ' OK' + (link ? SEP + link : '')));
    head.appendChild(el('span', 'grow'));
    head.appendChild(moreMenu('System', [{ label: 'Copy systems log', run: copyLog }]));
    S.slot = host.appendChild(el('div', 'sys-res'));
    var grid = host.appendChild(el('div', 'grid3'));
    var age = secs((now() - (S.readAt || now())) / 1000);
    m.cards.forEach(function (c) {
      var p = grid.appendChild(card(c.title, { key: c.key, hint: age === '0 s' ? 'now' : age }));
      var list = p.appendChild(el('div'));
      list.setAttribute('role', 'list');
      list.setAttribute('aria-label', c.title);
      c.rows.forEach(function (x) {
        var r = list.appendChild(el('div', 'row' + (x.degraded ? ' warn' : '')));
        r.setAttribute('role', 'listitem');
        r.setAttribute('data-part', x.key);
        r.setAttribute('aria-label', x.part + ', ' + (x.degraded ? 'degraded, ' : '') + x.detail.join(', '));
        var who = r.appendChild(el('span', 'who'));
        who.appendChild(el('span', 't', x.part));
        var d = who.appendChild(el('span', 's2' + (x.detail.length > 1 ? ' segs' : '')));
        if (x.detail.length > 1) x.detail.forEach(function (w) { d.appendChild(el('span', null, w)); });
        else d.textContent = x.detail[0] || '';
        var chips = r.appendChild(el('span', 'chips'));
        if (x.degraded) chips.appendChild(el('span', 'pill warn', 'Degraded'));
      });
    });
    var dc = grid.appendChild(card([dcRef()], { key: 'damage', cls: 'span3', hint: S.lines.length ? hhmm(S.lines[S.lines.length - 1].t_ms) + '–' + hhmm(S.lines[0].t_ms) : 'no fixes' }));
    if (S.lines.length && window.FeedLine && window.FeedLine.list) dc.appendChild(el('div', 'pnl-b')).appendChild(window.FeedLine.list(S.lines.slice(0, 8), { doc: doc, label: 'Damage control' }));
  }
  function dcRef() {
    var a = el('a', 'ref', 'Damage control');
    a.href = 'javascript:void(0)';
    a.addEventListener('click', function (e) { e.preventDefault(); var C = window.Command; if (C && C.openDossier) C.openDossier('order', 'damage_control'); });
    return a;
  }

  // ── Systems log tab ─────────────────────────────────────────────────────
  function drawLog(host) {
    var copy = btn('btn', 'Copy systems log');
    copy.setAttribute('data-sys', 'copy-log');
    copy.addEventListener('click', copyLog);
    var p = host.appendChild(card('Systems log', { key: 'log', hint: S.lines.length + ' lines', tail: copy }));
    S.slot = p.appendChild(el('div', 'sys-res'));
    var b = p.appendChild(el('div', 'pnl-b'));
    if (!S.lines.length) b.appendChild(el('p', 'xs hint', 'no fixes'));
    else if (window.FeedLine && window.FeedLine.list) b.appendChild(window.FeedLine.list(S.lines, { doc: doc, label: 'Systems log' }));
  }

  // ── Notifications tab (B14:3) ───────────────────────────────────────────
  function routeSet(rowKey, args) {
    return invoke('mcp_notify_route_set', Object.assign({ row: rowKey }, args)).then(function (d) {
      if (d) S.routes = d;
      S.saved = true;
      draw();
    }, function (e) { failLine(str((e && e.message) || e)); });
  }
  function cueLabel(id) {
    if (!id) return 'none';
    var c = ((S.routes && S.routes.cues) || []).filter(function (x) { return x.id === id; })[0];
    return c ? str(c.label) : str(id);
  }
  function opensWords(r) {
    return str(r.opens);
  }
  function drawRoutes(host) {
    var d = S.routes || { rows: [], groups: [], dests: [] };
    var sounds = el('a', 'door');
    sounds.href = 'javascript:void(0)';
    put(sounds, ['Sounds ', el('span', 'opn', '›')]);
    sounds.addEventListener('click', function (e) { e.preventDefault(); invoke('open_terminal_card_new', { kind: 'sounds', params: {} }).catch(function () { return null; }); });
    var p = host.appendChild(card('Notifications', { key: 'notifications', hint: 'yours' + SEP + 'saved', tail: sounds }));
    p.setAttribute('role', 'tabpanel');
    S.slot = p.appendChild(el('div', 'sys-res'));
    var dests = d.dests && d.dests.length ? d.dests : ['os', 'alert', 'needs', 'feed', 'hud'];
    var t = p.appendChild(el('table', 'tbl dense matrix nw'));
    t.setAttribute('role', 'grid');
    t.setAttribute('aria-label', 'Notifications');
    var hr = t.appendChild(el('thead')).appendChild(el('tr'));
    ['Channel'].concat(dests.map(function (k) { return DEST_WORDS[k] || k; }), ['Sound', 'Click opens']).forEach(function (w) { var th = hr.appendChild(el('th', null, w)); th.setAttribute('scope', 'col'); });
    var mth = hr.appendChild(el('th', 'r'));
    mth.setAttribute('scope', 'col');
    mth.appendChild(el('span', 'sr', 'Mute'));
    var cells = [];
    var groups = d.groups && d.groups.length ? d.groups : [];
    groups.forEach(function (g, gi) {
      var tb = t.appendChild(el('tbody'));
      var gid = 'sys-g' + gi;
      tb.setAttribute('aria-labelledby', gid);
      var gr = tb.appendChild(el('tr', 'grp'));
      var gth = gr.appendChild(el('th', null, g));
      gth.colSpan = dests.length + 4;
      gth.setAttribute('scope', 'rowgroup');
      gth.id = gid;
      d.rows.filter(function (r) { return r.group === g; }).forEach(function (r) {
        var tr = tb.appendChild(el('tr'));
        tr.setAttribute('data-row', r.row);
        var th = tr.appendChild(el('th', 'rh', r.label));
        th.setAttribute('scope', 'row');
        var line = [];
        dests.forEach(function (k) {
          var c = (r.dests && r.dests[k]) || { on: false, allowed: false };
          var b = btn('ck');
          b.setAttribute('role', 'checkbox');
          b.setAttribute('aria-checked', c.on ? 'true' : 'false');
          b.setAttribute('data-dest', k);
          b.tabIndex = -1;
          var dis = !c.allowed || c.locked;
          if (dis) b.setAttribute('aria-disabled', 'true');
          b.setAttribute('aria-label', r.label + ', ' + DEST_WORDS[k] + (c.locked ? ', always on' : (!c.allowed ? ', not offered' : '')));
          if (!dis) b.addEventListener('click', function () { S.focus = { row: r.row, dest: k }; routeSet(r.row, { dest: k, on: !c.on }); });
          tr.appendChild(el('td')).appendChild(b);
          line.push(b);
        });
        cells.push(line);
        tr.appendChild(el('td')).appendChild(cuePicker(r));
        tr.appendChild(el('td', null, opensWords(r)));
        var mt = tr.appendChild(el('td', 'r'));
        if (r.mute_until_ms) {
          var um = mt.appendChild(btn('lb', 'Unmute' + SEP + hhmm(r.mute_until_ms)));
          um.setAttribute('aria-label', 'Unmute ' + r.label + ', muted until ' + hhmm(r.mute_until_ms));
          um.addEventListener('click', function () { routeSet(r.row, { dest: 'mute', minutes: 0 }); });
        } else {
          mt.appendChild(moreMenu(r.label, [{ label: 'Mute 1 h', run: function () { routeSet(r.row, { dest: 'mute', minutes: 60 }); } }]));
        }
      });
    });
    gridKeys(cells, d.rows);
  }
  /* One tab stop (roving tabindex): arrows move cell to cell, Space toggles. */
  function gridKeys(cells, rows) {
    if (!cells.length) return;
    var fr = 0, fc = 0;
    if (S.focus && S.focus.row) {
      rows.forEach(function (r, i) { if (r.row === S.focus.row) fr = i; });
      var ks = ['os', 'alert', 'needs', 'feed', 'hud'];
      fc = Math.max(0, ks.indexOf(S.focus.dest));
    }
    fr = Math.min(fr, cells.length - 1);
    cells[fr][fc].tabIndex = 0;
    cells.forEach(function (line, ri) {
      line.forEach(function (b, ci) {
        b.addEventListener('keydown', function (e) {
          var r = ri, c = ci;
          if (e.key === 'ArrowRight') c = Math.min(line.length - 1, ci + 1);
          else if (e.key === 'ArrowLeft') c = Math.max(0, ci - 1);
          else if (e.key === 'ArrowDown') r = Math.min(cells.length - 1, ri + 1);
          else if (e.key === 'ArrowUp') r = Math.max(0, ri - 1);
          else if (e.key === ' ') { e.preventDefault(); b.click(); return; }
          else return;
          e.preventDefault();
          b.tabIndex = -1;
          var n = cells[r][c];
          n.tabIndex = 0;
          n.focus();
          S.focus = { row: rows[r].row, dest: n.getAttribute('data-dest') };
        });
      });
    });
    if (S.focus && S.focus.row && S.host && S.host.contains(doc.activeElement) === false) {
      try { cells[fr][fc].focus(); } catch (e) { /* not drawn */ }
    }
  }
  function cuePicker(r) {
    var wrap = el('span', 'rel');
    var b = wrap.appendChild(btn('pick', cueLabel(r.cue) + ' '));
    b.appendChild(el('span', 'opn', '▾'));
    b.setAttribute('aria-haspopup', 'menu');
    b.setAttribute('aria-expanded', 'false');
    b.setAttribute('aria-label', r.label + ', Sound, ' + cueLabel(r.cue));
    b.addEventListener('click', function () {
      if (S.menu) { closeMenu(); return; }
      var m = el('div', 'menu fl-menu');
      m.setAttribute('role', 'menu');
      [{ id: null, label: 'none' }].concat((S.routes && S.routes.cues) || []).forEach(function (c) {
        var x = m.appendChild(btn(c.id === (r.cue || null) ? 'on' : null, c.label));
        x.setAttribute('role', 'menuitemradio');
        x.setAttribute('aria-checked', c.id === (r.cue || null) ? 'true' : 'false');
        x.addEventListener('click', function () { closeMenu(); routeSet(r.row, { dest: 'sound', cue: c.id }); });
      });
      wrap.appendChild(m);
      b.setAttribute('aria-expanded', 'true');
      S.menu = { node: m, button: b };
    });
    return wrap;
  }

  // ── Settings tab: Input ─────────────────────────────────────────────────
  var HOLD_MODES = [['hold', 'Press and hold 1 s'], ['confirm', 'Press, then confirm']];
  function holdMode() { var s = store(); try { return s && s.getItem(INPUT_KEY) === 'confirm' ? 'confirm' : 'hold'; } catch (e) { return 'hold'; } }
  function setHoldMode(k) {
    var was = holdMode();
    var s = store();
    try { if (s) { if (k === 'confirm') s.setItem(INPUT_KEY, 'confirm'); else s.removeItem(INPUT_KEY); } } catch (e) { /* this browser keeps none */ }
    draw();
    var w = HOLD_MODES.filter(function (m) { return m[0] === k; })[0][1];
    if (was !== k) result({ words: 'Press-and-hold acts' + SEP + w, undo: function () { setHoldMode(was); return null; } });
    var b = S.host && S.host.querySelector('[data-hold-mode="' + k + '"]');
    if (b) b.focus();
  }
  function drawSettings(host) {
    var p = host.appendChild(card('Input', { key: 'input' }));
    p.setAttribute('role', 'tabpanel');
    S.slot = p.appendChild(el('div', 'sys-res'));
    var b = p.appendChild(el('div', 'pnl-b'));
    var rx = b.appendChild(el('div', 'rowx'));
    var lab = rx.appendChild(el('span', 'lbl-s hint', 'Press-and-hold acts'));
    lab.id = 'sys-hold-l';
    var seg = rx.appendChild(el('div', 'seg'));
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-labelledby', lab.id);
    var cur = holdMode();
    HOLD_MODES.forEach(function (m, i) {
      var x = seg.appendChild(btn(null, m[1]));
      x.setAttribute('role', 'radio');
      x.setAttribute('aria-checked', cur === m[0] ? 'true' : 'false');
      x.setAttribute('data-hold-mode', m[0]);
      x.tabIndex = cur === m[0] ? 0 : -1;
      x.addEventListener('click', function () { setHoldMode(m[0]); });
      x.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        setHoldMode(HOLD_MODES[(i + 1) % HOLD_MODES.length][0]);
      });
    });
  }

  // ── Prices tab ──────────────────────────────────────────────────────────
  function priceSet(row, alpha) {
    var was = row.alpha == null ? null : Number(row.alpha);
    return invoke('mcp_board_prices_set', { item: str(row.item), alpha: alpha }).then(function (d) {
      if (d) S.prices = d;
      draw();
      result({ words: alpha == null ? str(row.name) + ' price cleared' : str(row.name) + ' priced ' + fmt(alpha) + ' α',
        undo: function () { return priceSet(row, was).then(function () { return null; }); } });
    }, function (e) { failLine(str(row.name) + ' price not set' + SEP + str((e && e.message) || e)); });
  }
  function drawPrices(host) {
    var rows = (S.prices && S.prices.rows) || [];
    var p = host.appendChild(card('Prices' + SEP + rows.length, { key: 'prices' }));
    p.setAttribute('role', 'tabpanel');
    S.slot = p.appendChild(el('div', 'sys-res'));
    var t = p.appendChild(el('table', 'tbl dense'));
    t.setAttribute('aria-label', 'Prices');
    var hr = t.appendChild(el('thead')).appendChild(el('tr'));
    [['Item'], ['α', 'r'], ['Source'], ['Set']].forEach(function (h) { var th = hr.appendChild(el('th', h[1] || null, h[0])); th.setAttribute('scope', 'col'); });
    var tb = t.appendChild(el('tbody'));
    rows.forEach(function (r) {
      var tr = tb.appendChild(el('tr'));
      tr.setAttribute('data-item', str(r.item));
      var th = tr.appendChild(el('th', 'rh', r.name || r.item));
      th.setAttribute('scope', 'row');
      var a = tr.appendChild(el('td', 'r'));
      if (r.alpha != null) put(a, [fmt(r.alpha) + ' ', el('span', 'cur', 'α')]);
      var src = tr.appendChild(el('td', r.alpha == null ? 'hint' : null));
      src.textContent = r.alpha == null ? str(r.gap || '') : str(r.source || '') + (r.at_ms ? SEP + hhmm(r.at_ms) : '');
      var setc = tr.appendChild(el('td'));
      if (/^struct:/.test(str(r.item))) {
        setc = setc.appendChild(el('span', 'rowx'));
        var inp = setc.appendChild(el('input', 'inp'));
        inp.type = 'number';
        inp.min = '0';
        inp.step = '1';
        inp.value = r.alpha == null ? '' : String(r.alpha);
        inp.setAttribute('aria-label', str(r.name) + ' price in alpha');
        var go = setc.appendChild(btn('lb', 'Set'));
        go.setAttribute('aria-label', 'Set ' + str(r.name) + ' price');
        var commit = function () {
          var v = String(inp.value).trim();
          var n = v === '' ? null : Number(v);
          if (n != null && (!isFinite(n) || n < 0)) { failLine(str(r.name) + ' price not set' + SEP + 'a price is 0 α or more'); return; }
          if (n === (r.alpha == null ? null : Number(r.alpha))) return;
          priceSet(r, n);
        };
        go.addEventListener('click', commit);
        inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); commit(); } });
      }
    });
  }

  // ── The section ─────────────────────────────────────────────────────────
  function draw() {
    var host = S.host;
    if (!host) return;
    closeMenu();
    var keep = S.slot && S.slot.firstChild ? S.slot.firstChild : null;
    host.textContent = '';
    host.setAttribute('data-tab', S.tab);
    var col = host.appendChild(el('div', 'col'));
    if (S.tab === 'notifications') drawRoutes(col);
    else if (S.tab === 'settings') drawSettings(col);
    else if (S.tab === 'prices') drawPrices(col);
    else if (S.tab === 'log') drawLog(col);
    else drawHealth(col);
    if (keep && S.slot) S.slot.appendChild(keep);
  }
  var timer = null;
  function render(host, tab) {
    var first = S.host !== host || S.tab !== (OWN[tab] ? tab : 'health');
    S.host = host;
    S.tab = OWN[tab] ? tab : 'health';
    if (first && S.slot) S.slot = null;
    draw();
    read(S.tab).then(draw, function () { return null; });
    clearInterval(timer);
    if (S.tab === 'health') timer = setInterval(function () { if (S.host && S.tab === 'health' && !S.menu) readHealth().then(draw); }, 15000);
  }
  function unmount(host) {
    if (host && host !== S.host) return;
    clearInterval(timer);
    closeMenu();
    S.host = null;
    S.slot = null;
  }
  doc.addEventListener('keydown', function (e) { if (e.key === 'Escape' && S.menu) { e.stopPropagation(); closeMenu(); } }, true);

  var live = { health: false, routes: false, prices: false };
  (window.CommandNative = window.CommandNative || {}).system = {
    ready: function () {
      return Promise.all([read0('mcp_health'), read0('mcp_notify_routes'), read0('mcp_board_prices')]).then(function (a) {
        live.health = !!a[0];
        live.routes = !!a[1];
        live.prices = !!a[2];
        if (a[1]) S.routes = a[1];
        if (a[2]) S.prices = a[2];
        return live.health || live.routes || live.prices;
      });
    },
    owns: function (tab) {
      if (tab === 'notifications') return live.routes;
      if (tab === 'prices') return live.prices;
      if (tab === 'settings') return true;
      return !!OWN[tab] && live.health;
    },
    tabs: function () { return TABS.map(function (t) { return { key: t[0], label: t[1] }; }); },
    render: render,
    unmount: unmount,
  };

  window.SystemSection = { health: health, read: read, render: render, unmount: unmount, state: S, copyLog: copyLog, TABS: TABS };
})();
