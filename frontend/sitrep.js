// Sitrep (DESIGN §2 "Sections", §3a, board B2): Command's first section, Now · Stream.
//
//   Sitrep.render(host, tab[, opts])   draw `now` or `stream` into host
//       opts.command   the Command object (Dossier pane, section moves)
//   Sitrep.unmount(host)               stop listening, forget the host
//   Sitrep.ready()                     → Promise<bool>: the two sources answer
//                                        (until the app has them, Command keeps
//                                        Sitrep's Terminal deck)
//   Sitrep.select(i) · Sitrep.selected() the selected Needs-you row
//   Sitrep.SINCE_MAX                   lines Since you left draws (§8c: 4)
//
// NOW: the Needs you card (`Needs you · N`, one row per act waiting on you,
// StructsNeeds; only the selected row's plan is filled, keyed as in ⌘K; at 0 it
// keeps its H2, what was cleared, then a plain Next group), then Since you left
// (StructsFeed since `left_at_ms`: the pinned raid first, then newest first,
// then `N more since 22:40 ›`). STREAM: the whole feed with the actor filter
// (K0 part 21: All · You · Agent · Order · Guild · Them · Registry).
//
// Every line and row is drawn by FeedLine (feedline.js), the one renderer ⌘K
// and a Dossier's Activity use too. Other players' words stay text.
(function () {
  'use strict';
  if (window.Sitrep) return;

  var doc = document;
  var SEP = ' · ';
  var SINCE_MAX = 4;
  var BY_KEY = 'structs.sitrep.by';
  var FILTERS = ['ALL', 'YOU', 'AGENT', 'ORDER', 'GUILD', 'THEM', 'REGISTRY'];

  function el(tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }
  function str(v) { return v == null ? '' : String(v); }
  function store() { try { return window.localStorage; } catch (e) { return null; } }
  function now() {
    try { if (window.StructsClock && typeof window.StructsClock.now === 'function') return Number(window.StructsClock.now()); } catch (e) { /* the wall */ }
    return Date.now();
  }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function hhmm(ms) { var d = new Date(Number(ms)); return two(d.getHours()) + ':' + two(d.getMinutes()); }
  var uid = 0;
  function newId(p) { uid += 1; return 'sitrep-' + p + '-' + uid; }

  var S = {
    host: null, tab: 'now', opts: {}, sel: 0, selKey: null, autoDossier: false,
    by: (function () { var s = store(); try { var v = s && s.getItem(BY_KEY); return FILTERS.indexOf(v) >= 0 ? v : 'ALL'; } catch (e) { return 'ALL'; } })(),
    expanded: {}, offs: [], slot: null,
  };

  function command() { return S.opts.command || window.Command || null; }
  function nav(kind, id) { var C = command(); if (C && C.openDossier) C.openDossier(kind, id); }

  // ── Needs you ──────────────────────────────────────────────────────────
  function card(cls) { var c = el('section', 'pnl span3' + (cls ? ' ' + cls : '')); return c; }
  function head(cardEl, words, hint) {
    var h = el('div', 'pnl-h');
    var h2 = el('h2', 't', words);
    h2.id = newId('h');
    h.appendChild(h2);
    if (hint != null) h.appendChild(el('span', 'xs hint', hint));
    h.appendChild(el('span', 'grow'));
    cardEl.setAttribute('aria-labelledby', h2.id);
    cardEl.appendChild(h);
    return h;
  }
  function rowsList() {
    var rows = window.StructsNeeds ? window.StructsNeeds.rows() : [];
    // Keep the selection on the same act when the rows move.
    if (S.selKey != null) {
      var at = -1;
      rows.forEach(function (r, i) { if (str(r.key) === S.selKey) at = i; });
      if (at >= 0) S.sel = at;
    }
    if (S.sel >= rows.length) S.sel = Math.max(0, rows.length - 1);
    S.selKey = rows[S.sel] ? str(rows[S.sel].key) : null;
    return rows;
  }
  function needsCard() {
    var N = window.StructsNeeds;
    var count = N ? N.count() : 0;
    var c = card('sitrep-needs');
    head(c, 'Needs you' + SEP + count, 'now');
    // The Ticket a row's plan opens, and its result line, live here: one
    // element kept across redraws, so a result outlives the row it cleared.
    if (!S.slot) { S.slot = el('div', 'sitrep-tk'); S.slot.setAttribute('data-ticket-slot', ''); }
    c.appendChild(S.slot);
    if (count > 0) {
      var rows = rowsList();
      var list = el('div', 'sitrep-list');
      list.setAttribute('role', 'list');
      list.setAttribute('aria-label', 'Needs you');
      rows.forEach(function (row, i) {
        var r = window.FeedLine.need(row, { selected: i === S.sel, from: 'sitrep', nav: nav, onPlan: function (x) { press(x, 'click'); } });
        r.tabIndex = i === S.sel ? 0 : -1;
        r.addEventListener('click', function (e) {
          if (e.target && e.target.closest && e.target.closest('button,a')) return;
          select(i, true);
        });
        list.appendChild(r);
      });
      list.addEventListener('keydown', onListKey);
      c.appendChild(list);
      return c;
    }
    // Needs you · 0 (B2:6, K0 part 23): what was cleared, then a plain Next.
    var b = el('div', 'pnl-b');
    var cleared = N ? N.cleared() : [];
    if (cleared.length) {
      var p = el('p', 'xs');
      var segs = el('span', 'segs');
      segs.appendChild(el('span', null, 'cleared'));
      cleared.forEach(function (x) { segs.appendChild(el('span', null, str(x.label) + (x.block != null ? ' ' + str(x.block) : ''))); });
      p.appendChild(segs);
      b.appendChild(p);
    }
    var next = N ? N.next() : [];
    var lid = newId('next');
    if (next.length) { var lab = el('span', 'lbl-s hint', 'Next'); lab.id = lid; b.appendChild(lab); }
    c.appendChild(b);
    if (next.length) {
      var g = el('div', 'sitrep-next');
      g.setAttribute('role', 'group');
      g.setAttribute('aria-labelledby', lid);
      next.slice(0, 2).forEach(function (row) { g.appendChild(window.FeedLine.need(row, { plain: true, role: 'none', from: 'sitrep', nav: nav, onPlan: function (x) { press(x, 'click'); } })); });
      c.appendChild(g);
    }
    return c;
  }
  function select(i, openPane) {
    var rows = window.StructsNeeds ? window.StructsNeeds.rows() : [];
    if (!rows.length) return;
    S.sel = (i + rows.length) % rows.length;
    S.selKey = str(rows[S.sel].key);
    draw();
    var r = S.host && S.host.querySelector('[data-need="' + cssEsc(S.selKey) + '"]');
    if (r) { try { r.focus(); } catch (e) { /* fine */ } }
    if (openPane) { var s = rows[S.sel].subject; if (s && s.id != null) nav(str(s.kind), str(s.id)); }
  }
  function cssEsc(s) { return String(s).replace(/["\\]/g, '\\$&'); }
  function onListKey(e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); select(S.sel + (e.key === 'ArrowDown' ? 1 : -1), true); return; }
    if (e.key !== 'Enter') return;
    var rows = window.StructsNeeds ? window.StructsNeeds.rows() : [];
    var row = rows[S.sel];
    if (!row) return;
    e.preventDefault();
    // ⇧↵ opens the Dossier; ↵ presses the selected row's plan (§3a, §5c Keys).
    if (e.shiftKey) { if (row.subject) nav(str(row.subject.kind), str(row.subject.id)); return; }
    press(row, e.metaKey || e.ctrlKey ? 'cmd-enter' : 'enter');
  }
  function press(row, how) {
    return window.StructsNeeds.press(row, { how: how, host: S.slot, slot: S.slot, form: 'res', from: 'sitrep' });
  }

  // ── Since you left ─────────────────────────────────────────────────────
  function sinceCard() {
    var F = window.StructsFeed;
    var left = F ? F.leftAt() : null;
    var c = card('sitrep-since');
    head(c, 'Since you left' + (left != null ? SEP + hhmm(left) + ' to ' + hhmm(now()) : ''), 'now');
    var b = el('div', 'pnl-b');
    var lines = F ? F.since() : [];
    if (F && F.isRead()) F.noteRead();
    var drawn = lines.slice(0, SINCE_MAX);
    // A fold opened here stays where it was until the card redraws.
    Object.keys(S.expanded).forEach(function (id) {
      if (!S.expanded[id] || drawn.some(function (l) { return str(l.id) === id; })) return;
      var l = lines.filter(function (x) { return str(x.id) === id; })[0];
      if (l) drawn[drawn.length - 1] = l;
    });
    b.appendChild(window.FeedLine.list(drawn, { arranged: true, expanded: S.expanded, nav: nav, label: 'Since you left' }));
    var more = lines.length - drawn.length;
    if (more > 0) {
      var a = el('a', 'door', more + ' more' + (left != null ? ' since ' + hhmm(left) : '') + ' ');
      a.href = '#';
      a.setAttribute('data-more', String(more));
      a.appendChild(el('span', 'opn', '›'));
      a.addEventListener('click', function (e) { e.preventDefault(); go('stream'); });
      b.appendChild(a);
    }
    c.appendChild(b);
    return c;
  }

  // ── Stream ─────────────────────────────────────────────────────────────
  function streamCard() {
    var F = window.StructsFeed;
    var all = F ? window.FeedLine.arrange(F.lines()) : [];
    var c = card('sitrep-stream');
    head(c, 'Stream', 'now');
    var b = el('div', 'pnl-b');
    var row = el('div', 'rowx g8');
    var by = el('span', 'lbl-s hint', 'By');
    by.id = newId('by');
    row.appendChild(by);
    var seg = el('div', 'seg sm xs');
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-labelledby', by.id);
    var counts = { ALL: all.length };
    all.forEach(function (l) { counts[l.actor] = (counts[l.actor] || 0) + 1; });
    FILTERS.forEach(function (k, i) {
      var word = k === 'ALL' ? 'All' : window.FeedLine.ACTOR_WORD[k];
      var btn = el('button', null, word + ' ' + (counts[k] || 0));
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
    var shown = S.by === 'ALL' ? all : all.filter(function (l) { return l.actor === S.by; });
    b.appendChild(window.FeedLine.list(shown, { arranged: true, expanded: S.expanded, nav: nav, label: 'Stream' }));
    c.appendChild(b);
    return c;
  }
  function setBy(k, focus) {
    S.by = k;
    var s = store();
    try { if (s) s.setItem(BY_KEY, k); } catch (e) { /* this browser keeps none */ }
    draw();
    if (focus && S.host) { var b = S.host.querySelector('[data-by="' + k + '"]'); if (b) b.focus(); }
  }

  function go(tab) {
    var C = command();
    if (C && C.go) C.go('sitrep', tab);
    else { S.tab = tab; draw(); }
  }

  // ── Drawing ────────────────────────────────────────────────────────────
  function draw() {
    var host = S.host;
    if (!host || !window.FeedLine) return;
    host.innerHTML = '';
    host.setAttribute('data-tab', S.tab);
    var grid = el('div', 'grid3 ait');
    if (S.tab === 'stream') grid.appendChild(streamCard());
    else { grid.appendChild(needsCard()); grid.appendChild(sinceCard()); }
    host.appendChild(grid);
  }
  /* Command opens on Sitrep with the top row selected, its object already in
   * the Dossier pane (B2:1) — once, and only when the pane is free. */
  function firstPane() {
    if (S.autoDossier || S.tab !== 'now') return;
    var rows = window.StructsNeeds ? window.StructsNeeds.rows() : [];
    if (!rows.length) return;
    S.autoDossier = true;
    var C = command();
    var s = rows[S.sel] && rows[S.sel].subject;
    if (C && C.openDossier && !C.dossier && s && s.id != null) C.openDossier(str(s.kind), str(s.id));
  }

  function render(host, tab, opts) {
    if (S.host !== host) {
      unmount(S.host);
      S.host = host;
      var redraw = function () { if (S.host) { draw(); firstPane(); } };
      if (window.StructsNeeds) S.offs.push(window.StructsNeeds.on(redraw));
      if (window.StructsFeed) S.offs.push(window.StructsFeed.on(redraw));
    }
    S.opts = opts || {};
    S.tab = tab === 'stream' ? 'stream' : 'now';
    host.classList.add('sitrep');
    draw();
    firstPane();
    return host;
  }
  function unmount(host) {
    if (!host || host !== S.host) return;
    S.offs.forEach(function (f) { try { f(); } catch (e) { /* gone */ } });
    S.offs = [];
    S.host = null;
  }
  /* Whether the app has the two sources yet. Read once; a missing command
   * (the app before its Rust half) answers false. */
  var readyP = null;
  function ready() {
    if (readyP) return readyP;
    var N = window.StructsNeeds, F = window.StructsFeed;
    if (!N || !F) { readyP = Promise.resolve(false); return readyP; }
    readyP = Promise.all([N.start(), F.start()]).then(function () { return N.isRead() || F.isRead(); }, function () { return false; });
    return readyP;
  }

  window.Sitrep = {
    SINCE_MAX: SINCE_MAX,
    FILTERS: FILTERS,
    render: render,
    unmount: unmount,
    ready: ready,
    select: function (i) { select(i, false); },
    selected: function () { var rows = window.StructsNeeds ? window.StructsNeeds.rows() : []; return rows[S.sel] || null; },
    by: function () { return S.by; },
    setBy: setBy,
  };
})();
