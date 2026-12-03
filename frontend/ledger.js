// Ledger / Signing — the signing queue and the signed results (DESIGN §8c
// "Activity · last hour" Ledger row; board B14:2; P6-S).
//
//   Queue · N        # · Plan · Actor · Signs as · State; ↑ ↓ and Cancel are line
//                    buttons on a queued row (mcp_tx_mutate); the in-flight row
//                    has none. No stop control here: the strip's Hold ▾ owns it.
//   Results · signed signed acts only (a refusal stays on its queued row / its
//                    Order), `Last hour ▾` with its range, the By radiogroup
//                    (All · You · Order …, a segment with no signed act is not
//                    drawn), with Order checked a row of Order toggles, five
//                    lines and `N more ›`.
//
// Ledger's other tabs: Send is send.js's (P4-G); Balances and History stay
// their Terminal decks. This file wraps CommandNative.ledger so one section
// has two native owners.
//
// ── API ────────────────────────────────────────────────────────────────────
//   LedgerSigning.signed(lines)        → lines that are signed acts   pure
//   LedgerSigning.counts(lines)        → {ALL, YOU, ORDER, …}            pure
//   LedgerSigning.queueRows(snapshot)  → [{n, id, plan, actor, as, state, moves}] pure
//   LedgerSigning.render(host) · unmount(host) · state
//
// SECURITY. Plans, names and words are set with textContent only.
(function () {
  'use strict';
  if (window.LedgerSigning) return;

  var doc = document;
  var NB = ' ';
  var SEP = NB + '· ';
  var BY_KEY = 'structs.ledger.by';
  var SPANS = [['1h', 'Last hour', 3600e3], ['6h', 'Last 6 hours', 6 * 3600e3], ['24h', 'Last 24 hours', 24 * 3600e3]];
  var ORDER_OF = [
    [/^(auto_harvest|pow_complete|auto_refine)/, 'Harvest'], [/^auto_build/, 'Build'], [/^(auto_defend|home_guard)/, 'Defend'],
    [/^auto_response/, 'Response'], [/^(hunt|auto_raid_hunt)/, 'Patrol'], [/^auto_raid/, 'Raid'], [/^auto_infuse/, 'Infuse'],
    [/^(auto_sweep|sweep)/, 'Sweep'], [/^(auto_replicate|replicat)/, 'Replicate'], [/^crew_(submit|accept)/, 'Cluster sign'],
    [/^crew_/, 'Cluster work'], [/^watchdog/, 'Damage control'], [/^(cmd_rebuild|auto_rebuild_losses)/, 'Rebuild losses'],
  ];

  function el(tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }
  function btn(cls, text) { var b = el('button', cls, text); b.type = 'button'; return b; }
  function str(v) { return v == null ? '' : String(v); }
  function now() { return window.StructsClock && window.StructsClock.now ? window.StructsClock.now() : Date.now(); }
  function hhmm(ms) { var d = new Date(Number(ms)); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  function invoke(cmd, args) {
    var T = window.__TAURI__;
    if (!T || !T.core || typeof T.core.invoke !== 'function') return Promise.reject('no bridge');
    try { return Promise.resolve(T.core.invoke(cmd, args || {})); } catch (e) { return Promise.reject(e); }
  }
  function read0(cmd, args) { return invoke(cmd, args).then(function (v) { return v; }, function () { return null; }); }
  function store() { try { return window.localStorage; } catch (e) { return null; } }
  function load(k, d) { var s = store(); try { return (s && s.getItem(k)) || d; } catch (e) { return d; } }
  function save(k, v) { var s = store(); try { if (s) s.setItem(k, v); } catch (e) { /* none kept */ } }

  var S = { host: null, by: load(BY_KEY, 'ALL'), pick: {}, span: '1h', lines: [], tx: null, shown: 5, readAt: 0, menu: null, slot: null };

  // ── Pure ────────────────────────────────────────────────────────────────
  var REFUSED = /\bnot sent\b|\bblocked by\b|\bfailed\b|\brefused\b/;
  function signed(lines) {
    return (lines || []).filter(function (l) {
      if (!l || l.more) return false;
      if (l.actor !== 'YOU' && l.actor !== 'ORDER' && l.actor !== 'AGENT' && l.actor !== 'GUILD') return false;
      if (REFUSED.test(str(l.words))) return false;
      return l.actor === 'ORDER' || l.block != null;
    });
  }
  function counts(lines) {
    var c = { ALL: lines.length };
    lines.forEach(function (l) { c[l.actor] = (c[l.actor] || 0) + 1; });
    return c;
  }
  function orderOf(ctx) {
    var c = str(ctx);
    for (var i = 0; i < ORDER_OF.length; i++) if (ORDER_OF[i][0].test(c)) return ORDER_OF[i][1];
    return null;
  }
  function queueRows(snap, names) {
    var q = (snap && snap.queue) || {};
    var out = [];
    function add(t, inFlight, movable) {
      if (!t) return;
      var order = orderOf(t.context || t.source);
      var who = str(t.player_id || '');
      out.push({
        n: out.length + 1, id: str(t.id), plan: str(t.label || t.memo || t.type_short || t.type_url || '?'),
        actor: order ? ['ORDER', order] : ['YOU', null],
        as: who ? ((names && names[who]) ? names[who] + SEP + who : who) : '',
        state: inFlight ? 'signing' : ('queued' + (t.attempts > 0 ? SEP + 'retry ' + t.attempts : '')),
        moves: movable,
      });
    }
    add(q.in_flight, true, false);
    (q.action_queue || []).forEach(function (t) { add(t, false, true); });
    (q.immediate_queue || []).forEach(function (t) { add(t, false, false); });
    return out;
  }

  // ── Reads ───────────────────────────────────────────────────────────────
  function spanMs() { var s = SPANS.filter(function (x) { return x[0] === S.span; })[0] || SPANS[0]; return s[2]; }
  function read() {
    var to = now(), from = to - spanMs();
    return Promise.all([read0('mcp_tx_snapshot'), read0('mcp_feed_lines', { since_ms: from, limit: 1000 }), S.names ? Promise.resolve(null) : read0('mcp_roster')]).then(function (a) {
      if (a[2] && a[2].rows) { S.names = {}; a[2].rows.forEach(function (r) { if (r && r.player_id) S.names[r.player_id] = window.StructsRef.playerName(r) || str(r.player_id); }); }
      S.tx = a[0];
      S.lines = (a[1] && a[1].lines) || [];
      S.from = from;
      S.to = to;
      S.readAt = now();
    });
  }

  // ── Drawing ─────────────────────────────────────────────────────────────
  function card(title, key, hint) {
    var p = el('section', 'pnl');
    p.setAttribute('data-card', key);
    var hd = p.appendChild(el('div', 'pnl-h'));
    var h2 = hd.appendChild(el('h2', 't', title));
    p.setAttribute('aria-label', h2.textContent);
    if (hint) hd.appendChild(el('span', 'xs hint', hint));
    hd.appendChild(el('span', 'grow'));
    return p;
  }
  function queueCard(host) {
    var names = Object.assign({}, S.names || {});
    var me = window.Command && window.Command.state && window.Command.state.me;
    if (me && me.player_id) names[me.player_id] = str(me.name || me.player_id);
    var rows = queueRows(S.tx, names);
    var p = host.appendChild(card('Queue' + SEP + rows.length, 'queue', S.tx && S.tx.queue_error ? 'signer not answering' : null));
    if (!rows.length) { p.appendChild(el('p', 'xs hint', 'nothing queued')); return; }
    var t = p.appendChild(el('table', 'tbl dense'));
    t.setAttribute('aria-label', 'Queue');
    var hr = t.appendChild(el('thead')).appendChild(el('tr'));
    ['#', 'Plan', 'Actor', 'Signs as', 'State'].forEach(function (w) { hr.appendChild(el('th', null, w)).setAttribute('scope', 'col'); });
    var ctl = hr.appendChild(el('th', 'r'));
    ctl.setAttribute('scope', 'col');
    ctl.appendChild(el('span', 'sr', 'Move'));
    var tb = t.appendChild(el('tbody'));
    var movable = rows.filter(function (r) { return r.moves; });
    rows.forEach(function (r) {
      var tr = tb.appendChild(el('tr'));
      tr.setAttribute('data-tx', r.id);
      tr.appendChild(el('td', null, r.n));
      tr.appendChild(el('td', null, r.plan));
      var a = tr.appendChild(el('td'));
      a.appendChild(el('span', 'act', r.actor[0]));
      if (r.actor[1]) a.appendChild(doc.createTextNode(' ' + r.actor[1]));
      tr.appendChild(el('td', null, r.as));
      tr.appendChild(el('td', null, r.state));
      var c = tr.appendChild(el('td', 'r'));
      if (r.state === 'signing') return;
      if (r.moves) {
        var i = movable.indexOf(r);
        if (i > 0) c.appendChild(mutate('↑', 'Move ' + r.plan + ' up', 'move_up', r));
        if (i < movable.length - 1) c.appendChild(mutate('↓', 'Move ' + r.plan + ' down', 'move_down', r));
      }
      c.appendChild(mutate('Cancel', 'Cancel ' + r.plan, 'cancel', r));
    });
  }
  function mutate(text, label, op, r) {
    var b = btn('lb', text);
    b.setAttribute('aria-label', label);
    b.setAttribute('data-op', op);
    b.addEventListener('click', function () {
      invoke('mcp_tx_mutate', { op: op, id: r.id }).then(function () { return read(); }, function () { return read(); }).then(draw);
    });
    return b;
  }
  function spanPicker() {
    var wrap = el('span', 'rel');
    var cur = SPANS.filter(function (x) { return x[0] === S.span; })[0] || SPANS[0];
    var b = wrap.appendChild(btn('pick', cur[1] + ' '));
    b.appendChild(el('span', 'opn', '▾'));
    b.setAttribute('aria-haspopup', 'menu');
    b.setAttribute('aria-expanded', 'false');
    b.addEventListener('click', function () {
      if (S.menu) { closeMenu(); return; }
      var m = wrap.appendChild(el('div', 'menu fl-menu'));
      m.setAttribute('role', 'menu');
      SPANS.forEach(function (x) {
        var it = m.appendChild(btn(x[0] === S.span ? 'on' : null, x[1]));
        it.setAttribute('role', 'menuitemradio');
        it.setAttribute('aria-checked', x[0] === S.span ? 'true' : 'false');
        it.addEventListener('click', function () { closeMenu(); S.span = x[0]; S.shown = 5; read().then(draw); });
      });
      b.setAttribute('aria-expanded', 'true');
      S.menu = { node: m, button: b };
    });
    return wrap;
  }
  function closeMenu() {
    if (!S.menu) return false;
    if (S.menu.node.parentNode) S.menu.node.parentNode.removeChild(S.menu.node);
    S.menu.button.setAttribute('aria-expanded', 'false');
    S.menu = null;
    return true;
  }
  function resultsCard(host) {
    var all = signed(S.lines);
    var c = counts(all);
    var keys = ['ALL'].concat(['YOU', 'AGENT', 'ORDER', 'GUILD'].filter(function (k) { return c[k] > 0; }));
    if (keys.indexOf(S.by) < 0) S.by = 'ALL';
    var shown = S.by === 'ALL' ? all : all.filter(function (l) { return l.actor === S.by; });
    var picks = Object.keys(S.pick).filter(function (k) { return S.pick[k]; });
    if (S.by === 'ORDER' && picks.length) shown = shown.filter(function (l) { return picks.indexOf(str(l.order)) >= 0; });
    var range = S.from ? hhmm(S.from) + '–' + hhmm(S.to) : '';
    var p = host.appendChild(card('Results' + SEP + 'signed', 'results', range));
    p.querySelector('.pnl-h').appendChild(spanPicker());
    var b = p.appendChild(el('div', 'pnl-b'));
    var row = b.appendChild(el('div', 'rowx'));
    var lab = row.appendChild(el('span', 'lbl-s hint', 'By'));
    lab.id = 'ldg-by';
    var seg = row.appendChild(el('div', 'seg xs'));
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-labelledby', lab.id);
    var W = (window.FeedLine && window.FeedLine.ACTOR_WORD) || { YOU: 'You', AGENT: 'Agent', ORDER: 'Order', GUILD: 'Guild' };
    keys.forEach(function (k, i) {
      var x = seg.appendChild(btn(null, (k === 'ALL' ? 'All' : W[k]) + ' ' + (c[k] || 0)));
      x.setAttribute('role', 'radio');
      x.setAttribute('data-by', k);
      x.setAttribute('aria-checked', S.by === k ? 'true' : 'false');
      x.tabIndex = S.by === k ? 0 : -1;
      x.addEventListener('click', function () { setBy(k); });
      x.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        setBy(keys[(i + (e.key === 'ArrowRight' ? 1 : keys.length - 1)) % keys.length], true);
      });
    });
    if (S.by === 'ORDER' || (S.by === 'ALL' && c.ORDER)) {
      var per = {};
      all.forEach(function (l) { if (l.actor === 'ORDER' && l.order) per[l.order] = (per[l.order] || 0) + 1; });
      var ks = Object.keys(per).sort(function (x, y) { return per[y] - per[x]; });
      if (ks.length) {
        var r2 = row.appendChild(el('span', 'lbl-s hint', 'Order'));
        r2.id = 'ldg-byo';
        var g2 = row.appendChild(el('div', 'seg xs'));
        g2.setAttribute('role', 'group');
        g2.setAttribute('aria-labelledby', r2.id);
        ks.forEach(function (k) {
          var t = g2.appendChild(btn(null, k + ' ' + per[k]));
          t.setAttribute('aria-pressed', S.pick[k] ? 'true' : 'false');
          t.setAttribute('data-pick', k);
          t.addEventListener('click', function () { S.pick[k] = !S.pick[k]; if (S.pick[k]) S.by = 'ORDER'; draw(); });
        });
      }
    }
    var list = shown.slice(0, S.shown);
    if (!list.length) b.appendChild(el('p', 'xs hint', 'nothing signed'));
    else if (window.FeedLine && window.FeedLine.list) {
      var f = window.FeedLine.list(list, { doc: doc, label: 'Results' + SEP + range, arranged: true });
      f.setAttribute('role', 'log');
      var first = f.querySelector('.fl');
      if (first) first.classList.add('sel');
      b.appendChild(f);
    }
    if (shown.length > S.shown) {
      var more = b.appendChild(el('a', 'door', (shown.length - S.shown) + ' more '));
      more.href = 'javascript:void(0)';
      more.setAttribute('data-more', '');
      more.appendChild(el('span', 'opn', '›'));
      more.addEventListener('click', function (e) { e.preventDefault(); S.shown += 20; draw(); });
    }
  }
  function setBy(k, focus) {
    S.by = k;
    save(BY_KEY, k);
    draw();
    if (focus && S.host) { var b = S.host.querySelector('[data-by="' + k + '"]'); if (b) b.focus(); }
  }
  function draw() {
    if (!S.host) return;
    closeMenu();
    S.host.textContent = '';
    S.host.setAttribute('data-tab', 'signing');
    var col = S.host.appendChild(el('div', 'col'));
    queueCard(col);
    resultsCard(col);
  }
  var timer = null;
  function render(host) {
    S.host = host;
    draw();
    read().then(draw, function () { return null; });
    clearInterval(timer);
    timer = setInterval(function () { if (S.host && !S.menu) read().then(draw); }, 5000);
  }
  function unmount(host) {
    if (host && host !== S.host) return;
    clearInterval(timer);
    S.host = null;
  }
  if (window.StructsEvents) window.StructsEvents.listen('feed-line', function () { if (S.host && !S.menu) read().then(draw); });

  // ── One Ledger section, two owners (send.js has Send) ───────────────────
  var R = window.CommandNative = window.CommandNative || {};
  var prev = R.ledger || null;
  var mineLive = false, prevLive = false;
  function owner(tab) { return tab === 'signing' ? (mineLive ? 'mine' : null) : (prev && prevLive && prev.owns && prev.owns(tab) ? 'prev' : null); }
  R.ledger = {
    ready: function () {
      var a = read0('mcp_tx_snapshot').then(function (v) { mineLive = !!v; });
      var b = prev && prev.ready ? Promise.resolve(prev.ready()).then(function (ok) { prevLive = !!ok; }, function () { prevLive = false; }) : Promise.resolve();
      return Promise.all([a, b]).then(function () { return mineLive || prevLive; });
    },
    owns: function (tab) { return !!owner(tab); },
    render: function (host, tab, o) {
      if (owner(tab) === 'mine') {
        if (prev && prev.unmount) { try { prev.unmount(host); } catch (e) { /* not its host */ } }
        return render(host);
      }
      unmount(host);
      return prev.render(host, tab, o);
    },
    unmount: function (host) { unmount(host); if (prev && prev.unmount) { try { prev.unmount(host); } catch (e) { /* fine */ } } },
  };

  window.LedgerSigning = { signed: signed, counts: counts, queueRows: queueRows, read: read, render: render, unmount: unmount, state: S };
})();
