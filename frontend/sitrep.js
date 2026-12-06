// Now (r24: the Now room; DESIGN §3a, board B2, N1): Command's first room, Now · Log.
//
//   Sitrep.render(host, tab[, opts])   draw `now` or `stream` (the Log) into host
//       opts.command   the Command object (Dossier pane, room moves)
//   Sitrep.unmount(host)               stop listening, forget the host
//   Sitrep.ready()                     → Promise<bool>: the two sources answer
//                                        (until the app has them, Command keeps
//                                        Now's Terminal deck)
//   Sitrep.select(i) · Sitrep.selected() the selected Needs-you row
//   Sitrep.SINCE_MAX                   lines Since you left leads with at most
//
// r24 5N (board N1): Now draws no tab row (the Log opens from `n more in the
// Log ›`). r25 A: the head's one sentence, the window's numbers and your machines
// (room-now.js), Needs you and Since you left stacked at the right edge as alerts,
// then the Day card (room-now.js: viz_day on the kit, the live count). Power's trouble is an
// uncounted status line under the Needs-you lists. A row's Ticket and its
// result open in place, under the row whose plan was pressed.
//
// NOW: the Needs you card (`Needs you · N`, one row per act waiting on you,
// StructsNeeds; only the selected row's plan is filled, keyed as in ⌘K; under
// SCOPE ▾ the rows in scope lead and the head says `2 in Armada · 2 outside
// Armada`, never fewer rows; at 0 it keeps its H2, what was cleared, then a
// plain Next group), then Since you left (r24 S4: led by what mattered: the
// newest raid on us, loss and landing, each with `Record ›`; the rest fold
// into `N more in the Log ›`). LOG: the whole feed with the actor filter
// (K0 part 21: All · You · Agent · Order · Guild · Them · Registry).
//
// Every line and row is drawn by FeedLine (feedline.js), the one renderer ⌘K
// and a Dossier's Activity use too. Other players' words stay text.
(function () {
  'use strict';
  if (window.Sitrep) return;

  var doc = document;
  var SEP = ' · ';
  var SINCE_MAX = 3;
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
    host: null, tab: 'now', opts: {}, sel: 0, selKey: null,
    by: (function () { var s = store(); try { var v = s && s.getItem(BY_KEY); return FILTERS.indexOf(v) >= 0 ? v : 'ALL'; } catch (e) { return 'ALL'; } })(),
    expanded: {}, offs: [], slot: null, slotAfter: null,
    // r24 5N: Since you left under the scope (mcp_feed_lines {scope}); null = not read
    since: { scope: null, ids: null, known: null, seq: 0, timer: null },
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
  /* The rows in the order drawn: those in scope, then those outside it
   * (r24 S2). Every row stays; only the order and the heads move. */
  function scoped() {
    var rows = window.StructsNeeds ? window.StructsNeeds.rows() : [];
    var Sc = window.StructsScope;
    var sp = Sc ? Sc.split(rows) : { in: rows, out: [] };
    return { rows: sp.in.concat(sp.out), in: sp.in, out: sp.out };
  }
  function allRows() { return scoped().rows; }
  function rowsList() {
    var rows = allRows();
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
    var c = el('section', 'pnl span2 sitrep-needs');
    var sp = scoped();
    var Sc = window.StructsScope;
    var split = count > 0 && Sc && sp.in.length && sp.out.length;
    var w = Sc ? Sc.word() : null;
    head(c, 'Needs you' + SEP + count, split ? ['now', sp.in.length + ' in ' + w, sp.out.length + ' outside ' + w].join(SEP) : 'now');
    // The Ticket a row's plan opens, and its result line: one element kept
    // across redraws, so a result outlives the row it cleared. It sits under
    // its row (placeSlot), else here at the card's head.
    if (!S.slot) { S.slot = el('div', 'sitrep-tk'); S.slot.setAttribute('data-ticket-slot', ''); }
    S.slot.removeAttribute('role');
    c.appendChild(S.slot);
    if (count > 0) {
      var rows = rowsList();
      // One list, or (a scope that splits them) the rows in scope, then those outside.
      var groups = split ? [[sp.in, 'Needs you, in ' + w + ', ' + sp.in.length, null], [sp.out, 'Needs you, outside ' + w + ', ' + sp.out.length, 'v-outl']]
        : [[rows, 'Needs you', null]];
      var at = 0;
      groups.forEach(function (g) {
        var list = el('div', 'sitrep-list' + (g[2] ? ' ' + g[2] : ''));
        list.setAttribute('role', 'list');
        list.setAttribute('aria-label', g[1]);
        g[0].forEach(function (row) {
          var i = at++;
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
      });
      placeSlot(c);
      statusLines(c);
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
    statusLines(c);
    return c;
  }
  /* The Ticket a plan opened, and its result, sit under the row whose plan was
   * pressed (N1:5, N1:6), in the list as one of its items; with that row gone
   * (the act cleared it) the result stays at the card's head. */
  function placeSlot(c) {
    var slot = S.slot;
    var row = S.slotAfter != null ? c.querySelector('[data-need="' + cssEsc(S.slotAfter) + '"]') : null;
    if (row && row.parentNode) {
      slot.setAttribute('role', 'listitem');
      row.parentNode.insertBefore(slot, row.nextSibling);
    } else {
      slot.removeAttribute('role');
      c.insertBefore(slot, c.firstChild.nextSibling);
    }
  }
  /* Uncounted status lines under the lists (StructsNeeds.status(); CANON sign-off
   * polish): Power's trouble in its own words, the owner's face, its door, no plan. */
  var ROOM_WORD = { now: 'Now', industry: 'Industry', military: 'Military', galaxy: 'Guilds & Galaxy', system: 'System' };
  function statusLines(c) {
    var N = window.StructsNeeds;
    var lines = N && N.status ? N.status() : [];
    lines.forEach(function (st) {
      if (!st) return;
      var r = el('div', 'row wrap sitrep-status');
      r.setAttribute('data-status', str(st.key));
      var s = st.subject || {};
      var lead = el('span', 'lead');
      if (s.pfp != null && window.StructsPfp && window.StructsPfp.fillPortrait) {
        var f = el('span', 'pfp');
        window.StructsPfp.fillPortrait(f, s.pfp);
        lead.appendChild(f);
      } else {
        var im = el('img');
        im.src = 'img/sui/icon/' + (s.kind === 'player' ? 'icon-players.png' : 'icon-energy.png');
        im.alt = '';
        lead.appendChild(im);
      }
      r.appendChild(lead);
      var who = el('span', 'who');
      who.appendChild(el('span', 't', str(st.title)));
      who.appendChild(el('span', 's2', str(st.words)));
      r.appendChild(who);
      var d = st.door;
      if (d && d.label) {
        var pg = el('span', 'pg');
        var a = el('a', 'door', str(d.label) + ' ');
        a.href = '#';
        var o = el('span', 'opn v-dir', '›');
        o.setAttribute('aria-hidden', 'true');
        a.appendChild(o);
        var room = ROOM_WORD[str(st.room)];
        a.setAttribute('aria-label', [str(d.label), room ? 'in ' + room : null, s.label ? str(s.label) : null].filter(Boolean).join(', '));
        a.addEventListener('click', function (e) {
          e.preventDefault();
          var C = command();
          var m = /^([a-z]+)(?:\/([A-Za-z0-9_-]+))?$/.exec(str(d.id));
          if (C && C.go && m && (d.kind === 'section' || !d.kind)) C.go(m[1], m[2] || null);
          else if (s.id != null) nav(str(s.kind), str(s.id));
        });
        pg.appendChild(a);
        r.appendChild(pg);
      }
      c.appendChild(r);
    });
  }
  function select(i, openPane) {
    var rows = allRows();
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
    var rows = allRows();
    var row = rows[S.sel];
    if (!row) return;
    e.preventDefault();
    // ⇧↵ opens the Dossier; ↵ presses the selected row's plan (§3a, §5c Keys).
    if (e.shiftKey) { if (row.subject) nav(str(row.subject.kind), str(row.subject.id)); return; }
    press(row, e.metaKey || e.ctrlKey ? 'cmd-enter' : 'enter');
  }
  function press(row, how) {
    // The Ticket opens under the row it came from (N1:5); the slot moves there now.
    if (row && row.key != null) {
      S.slotAfter = str(row.key);
      var r = S.host && S.host.querySelector('[data-need="' + cssEsc(S.slotAfter) + '"]');
      if (r && S.slot && r.parentNode) { S.slot.setAttribute('role', 'listitem'); r.parentNode.insertBefore(S.slot, r.nextSibling); }
    }
    return window.StructsNeeds.press(row, { how: how, host: S.slot, slot: S.slot, form: 'res', from: 'sitrep' });
  }

  // ── Since you left (r24 S4; 5N: by scope, N1:1 and N1:4) ────────────────
  /* The scope's lines since you left: the app filters (mcp_feed_lines {scope});
   * the store keeps every line (⌘K's), so this reads its own id set. A line the
   * store holds that the last read had not seen yet is shown until the next read
   * says. Unread or refused: the store's lines, unfiltered. */
  function sinceRead() {
    var F = window.StructsFeed, Sc = window.StructsScope, SY = S.since;
    if (!F || !Sc) return;
    var k = Sc.get(), seq = ++SY.seq, left = F.leftAt();
    var args = { limit: 200, scope: k };
    if (left != null) args.since_ms = Math.round(left);
    var known = {};
    F.lines().forEach(function (l) { if (l && l.id != null) known[str(l.id)] = 1; });
    invoke('mcp_feed_lines', args).then(function (d) {
      if (seq !== SY.seq) return;
      var ids = {};
      ((d && d.lines) || []).forEach(function (l) { if (l && l.id != null) ids[str(l.id)] = 1; });
      SY.scope = k; SY.ids = ids; SY.known = known;
      if (S.host) draw();
    }, function () { if (seq === SY.seq) { SY.scope = k; SY.ids = null; SY.known = null; } });
  }
  function sinceSoon() {
    var SY = S.since;
    if (SY.timer) clearTimeout(SY.timer);
    SY.timer = setTimeout(function () { SY.timer = null; if (S.host && S.tab === 'now') sinceRead(); }, 600);
  }
  function invoke(cmd, args) {
    var T = window.__TAURI__, core = T && (T.core || T.tauri);
    if (!core || typeof core.invoke !== 'function') return Promise.reject('no app');
    try { return Promise.resolve(core.invoke(cmd, args || {})); } catch (e) { return Promise.reject(e); }
  }
  function inScope(l) {
    var SY = S.since, Sc = window.StructsScope;
    if (!Sc || SY.ids == null || SY.scope !== Sc.get()) return true;
    var id = str(l.id);
    return !!SY.ids[id] || !SY.known[id];
  }
  /* A line whose item still waits in Needs you shows there, not here (N1 note 7:
   * North Ring dark; Wren's request): its subject is a waiting row's subject. */
  function waiting(l) {
    var s = l && l.subject;
    if (!s || s.id == null) return false;
    var rows = window.StructsNeeds ? window.StructsNeeds.rows() : [];
    return rows.some(function (r) { return r && r.subject && str(r.subject.kind) === str(s.kind) && str(r.subject.id) === str(s.id); });
  }
  var KIND = { on_us: ['RAID ON YOU', 'them', 'raid on you'], loss: ['LOSS', 'warn', 'loss'], landing: ['LANDING', 'act', 'landing'] };
  function whoOf(l) {
    var refs = [l.subject].concat(l.refs || []);
    for (var i = 0; i < refs.length; i++) { var r = refs[i]; if (r && (r.kind === 'player' || r.kind === 'replicant') && r.label) return str(r.label); }
    return null;
  }
  /* A line that mattered leads with its kind in the tag face (N1 note 7): RAID ON
   * YOU in THEM's red, LOSS in trouble amber, LANDING in the Order's grey; the
   * actor stays in its spoken name; its Record › door says whose and when. */
  function tagLine(n, l, kind) {
    var K = KIND[kind];
    if (!n || !K) return;
    n.setAttribute('data-kind', kind);
    var w = n.querySelector('.fl-w');
    var actor = w && w.firstElementChild;
    if (actor && actor.textContent === str(l.actor)) {
      actor.className = K[1];
      actor.textContent = K[0];
      var sr = el('span', 'sr', ', ' + str(l.actor) + ',');
      actor.parentNode.insertBefore(sr, actor.nextSibling);
    }
    if (kind === 'loss') { var ic = n.querySelector('.ic'); if (ic) ic.className = 'ic w'; }
    var doors = n.querySelectorAll('.ctl a.door');
    var d = doors[doors.length - 1];
    if (d) {
      d.setAttribute('aria-label', ['Record', K[2], window.FeedLine.time(l), whoOf(l)].filter(Boolean).join(', '));
      var o = d.querySelector('.opn');
      if (o) o.setAttribute('aria-hidden', 'true');
    }
  }
  function sinceCard() {
    var F = window.StructsFeed;
    var left = F ? F.leftAt() : null;
    var c = el('section', 'pnl sitrep-since');
    var h = el('div', 'pnl-h');
    var h2 = el('h2', 't', 'Since you left');
    h2.id = newId('h');
    h.appendChild(h2);
    if (left != null) { var lh = el('span', 'xs hint', hhmm(left)); lh.setAttribute('aria-hidden', 'true'); h.appendChild(lh); }
    h.appendChild(el('span', 'grow'));
    c.setAttribute('aria-labelledby', h2.id);
    c.appendChild(h);
    var b = el('div', 'pnl-b');
    var all = F ? F.since() : [];
    if (F && F.isRead()) F.noteRead();
    var scoped = all.filter(inScope);
    var lines = scoped.filter(function (l) { return !waiting(l); });
    // What mattered leads (a raid on us, a loss, a landing: the newest of each,
    // each with `Record ›`); everything else is in the Log.
    var split = F && F.lead ? F.lead(lines) : { lead: lines.slice(0, SINCE_MAX), rest: lines.slice(SINCE_MAX) };
    var drawn = split.lead.slice(0, SINCE_MAX);
    var kinds = drawn.map(function (l) { return F && F.mattered ? F.mattered(l) : null; });
    var mattered = kinds.some(Boolean);
    h2.appendChild(el('span', 'sr', (left != null ? ', ' + hhmm(left) : '') + (mattered ? ', what mattered first' : '')));
    if (drawn.length) {
      var listEl = window.FeedLine.list(drawn, { arranged: true, expanded: S.expanded, nav: nav, stk: true,
        label: mattered ? 'What mattered first: ' + kinds.filter(Boolean).map(function (k) { return KIND[k][2]; }).join(', ') : 'Since you left' });
      if (mattered) drawn.forEach(function (l, i) { if (kinds[i]) tagLine(listEl.querySelector('.fl[data-line="' + cssEsc(str(l.id)) + '"]'), l, kinds[i]); });
      b.appendChild(listEl);
    } else {
      // Nothing (else) since you left in this scope: said once, as state.
      var w = window.StructsScope ? window.StructsScope.word() : null;
      var held = scoped.length > lines.length;
      b.appendChild(el('p', 'xs sitrep-none', 'Nothing ' + (held ? 'else ' : '') + (w && S.since.ids != null ? 'in ' + w + ' ' : '') + 'since ' + (left != null ? hhmm(left) : 'you left')));
    }
    var more = lines.length - drawn.length;
    if (more > 0) {
      var a = el('a', 'door', more + ' more in the Log ');
      a.href = '#';
      a.setAttribute('data-more', String(more));
      a.setAttribute('aria-label', more + ' more in the Log' + (left != null ? ', since ' + hhmm(left) : ''));
      var o = el('span', 'opn v-dir', '›');
      o.setAttribute('aria-hidden', 'true');
      a.appendChild(o);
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
    head(c, 'Log', 'now');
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
    b.appendChild(window.FeedLine.list(shown, { arranged: true, expanded: S.expanded, nav: nav, label: 'Log' }));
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
    // r24 6A (H1:1): the Log by watch (history.js); the old Stream stays as its fallback.
    if (S.tab === 'stream') {
      var grid = el('div', 'grid3 ait');
      grid.appendChild(window.StructsHistory ? window.StructsHistory.logCard({ nav: nav }) : streamCard());
      host.appendChild(grid);
      return;
    }
    // r25 A (Alerts at the edge): the one sentence, then the window's numbers and your
    // machines, with what needs you and what happened stacked at the right edge; the
    // Day below. room-now.js keeps the head, the brief and the Day across these redraws.
    var NR = window.NowRoom;
    var leftAt = window.StructsFeed ? window.StructsFeed.leftAt() : null;
    var room = el('div', 'now-a');
    if (NR && NR.head) room.appendChild(NR.head({ nav: nav, leftAt: leftAt, needs: window.StructsNeeds ? window.StructsNeeds.count() : 0 }));
    var cols = el('div', 'now-cols');
    if (NR && NR.brief) cols.appendChild(NR.brief({ nav: nav }));
    var side = el('aside', 'now-alerts');
    side.setAttribute('aria-label', 'Alerts');
    side.appendChild(needsCard());
    side.appendChild(sinceCard());
    cols.appendChild(side);
    room.appendChild(cols);
    if (NR && window.PixelKit) room.appendChild(NR.dayCard({ nav: nav, leftAt: leftAt }));
    host.appendChild(room);
  }
  // N1 draws no tab row over Now (the Log opens from `n more in the Log ›`, and
  // its own tab row brings you back): Command's ROOMS `now` says so (`bare`).
  /* A scope picked (r24 S2, N1:4): the rows in it lead and the first is selected,
   * its plan focused; Since you left and the Day read again for it. */
  function onScope() {
    S.sel = 0;
    S.selKey = null;
    S.since.ids = null;
    if (!S.host) return;
    draw();
    sinceRead();
    if (S.tab !== 'now' || S.host.classList.contains('hidden')) return;
    setTimeout(function () {
      var p = S.host && S.host.querySelector('.sitrep-needs [data-need] [data-plan]');
      if (p) { try { p.focus(); } catch (e) { /* fine */ } }
    }, 0);
  }

  function render(host, tab, opts) {
    if (S.host !== host) {
      unmount(S.host);
      S.host = host;
      var redraw = function () { if (S.host) draw(); };
      if (window.StructsNeeds) S.offs.push(window.StructsNeeds.on(redraw));
      if (window.StructsFeed) S.offs.push(window.StructsFeed.on(function () { redraw(); sinceSoon(); }));
      if (window.StructsScope) S.offs.push(window.StructsScope.on(onScope));
    }
    S.opts = opts || {};
    var was = S.tab;
    S.tab = tab === 'stream' || tab === 'log' ? 'stream' : 'now';
    host.classList.add('sitrep');
    draw();
    if (S.tab === 'now' && (S.since.ids == null || was !== 'now')) sinceRead();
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
    selected: function () { return allRows()[S.sel] || null; },
    by: function () { return S.by; },
    setBy: setBy,
  };
})();
