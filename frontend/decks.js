// Decks: your own sections (P6-D; DESIGN §1 rule 4, §2 Deck / seat, §5b Deck
// row, §8 Starter decks; boards B13 1–4b; CODEMAP §1.13, N14, D6, D7, R4).
//
// A Deck is a Terminal workspace with a title and tabs (terminal.rs Layout
// `title`, `tabs`, each card's `tab`). Command shows My decks under the
// sections; a section copies into a deck (Copy to My decks ▸); five starter
// decks replace the Terminal's five presets. Share posts a short code
// (`DECK 7Q4M-K2XA-9TBE`) to a room or Direct to one player (matrix/decks.rs);
// ▲ Revoke code takes it back. A code shared with the sharer's own seat reads
// that player, read only; with Can hold its one right is Hold ▾ on their
// Orders, which their app enforces under its own grant (mcp/seat.rs).
//
// Loaded by command.html (everything) and board.html (STARTERS for the
// Terminal's PRESET word, and the ⌘K Deck row). Command calls the hooks below
// from marked P6-D blocks in command.js.
//
//   StructsDecks.STARTERS · starterLayout(key) · plain(title) · parseCode(text)
//   StructsDecks.start(Command)     boot: R4 migration, deck metas, events
//   StructsDecks.route(cmd, args, invoke) → Promise | null   a deck tab's layout
//   StructsDecks.title(name) · tabsOf(name) · wsFor(name) · isVirtual(ws)
//   StructsDecks.newDeck() · copySection(key) · share(name) · openCode(code, how)
//   StructsDecks.paint(state)       the deck head, seat cards, Ticket host
//   StructsDecks.tabsTail(bar, sec) · strip(host, state) → bool · esc() → bool
//   StructsDecks.deckWindow()       command.html?view=deck&deck=<name>
//   StructsDecks.paletteRows(line, again) → rows for ⌘K (board.html)
//
// SECURITY. Deck titles, tab labels, card titles and every name in a record
// are other players' words: drawn as text, never markup.
(function (root) {
  'use strict';
  if (root.StructsDecks) return;
  var doc = root.document;
  var SEP = ' · ';
  var NB = ' ';

  // ── Starter decks (DESIGN §8): four existing section cards each ─────────
  var STARTERS = [
    { key: 'power-trader', title: 'Power trader', names: ['Power', 'Market', 'Your agreements', 'Signing'],
      cards: [['energy', {}, 1], ['market', {}, 2], ['book', { id: 'primary' }, 1], ['queue', {}, 2]] },
    { key: 'guild-officer', title: 'Guild officer', names: ['Requests', 'Substations', 'Offline members', 'Needs you'],
      cards: [['guildinbox', {}, 1], ['substations', {}, 1], ['members', {}, 2], ['next', {}, 2]] },
    { key: 'replicant-operator', title: 'Replicant operator', names: ['Replicate picks', 'Behaviours', 'Quota', 'Orders'],
      cards: [['replication', {}, 1], ['page', { page: 'config:profiles' }, 2], ['build', {}, 1], ['page', { page: 'config:loops' }, 2]] },
    { key: 'hasher', title: 'Hasher', names: ['Proofs', 'Cluster sign', 'Bounty', 'Pherals for you'],
      cards: [['pow', {}, 1], ['crew', {}, 1], ['crewpay', {}, 1], ['solve', {}, 1]] },
    { key: 'raid-leader', title: 'Raid leader', names: ['Targets', 'Live raid', 'War orders', 'Last raid on us'],
      cards: [['targets', {}, 2], ['raids', {}, 1], ['posture', {}, 1], ['incidents', {}, 2]] },
  ];
  // The Terminal's old preset words still open their starter.
  var PRESET_ALIAS = { trader: 'power-trader', admin: 'guild-officer', botter: 'replicant-operator', hasher: 'hasher', raider: 'raid-leader' };
  function starter(key) {
    key = PRESET_ALIAS[key] || key;
    for (var i = 0; i < STARTERS.length; i++) if (STARTERS[i].key === key) return STARTERS[i];
    return null;
  }
  function cardsOf(list, tab) {
    var seen = {};
    return list.map(function (c) {
      var n = (seen[c[0]] = (seen[c[0]] || 0) + 1);
      var o = { id: c[0] + '-' + n, type: c[0], params: JSON.parse(JSON.stringify(c[1] || {})), w: c[2] || 1 };
      if (tab) o.tab = tab;
      return o;
    });
  }
  function starterLayout(key) {
    var s = starter(key);
    if (!s) return null;
    return { version: 0, title: s.title, cards: cardsOf(s.cards), from: { starter: s.key } };
  }
  /* `Night shift` → `Night-shift`: the workspace key (terminal.rs sane_card_id). */
  function plain(title) {
    var p = String(title || '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
    return p || 'Deck';
  }
  var ALPHA = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
  /* Matrix/decks.rs parse_code, in the window: `DECK 7q4m k2xa 9tbe` → `7Q4M-K2XA-9TBE`. */
  function parseCode(text) {
    var t = String(text || '').trim().replace(/^deck\s*/i, '');
    var raw = t.replace(/[\s-]/g, '').toUpperCase();
    if (raw.length !== 12) return null;
    for (var i = 0; i < raw.length; i++) if (ALPHA.indexOf(raw[i]) < 0) return null;
    return raw.slice(0, 4) + '-' + raw.slice(4, 8) + '-' + raw.slice(8);
  }
  function mintCode() {
    var out = '';
    var rnd = root.crypto && root.crypto.getRandomValues ? root.crypto.getRandomValues(new Uint32Array(12)) : null;
    for (var i = 0; i < 12; i++) out += ALPHA[(rnd ? rnd[i] : Math.floor(Math.random() * 1e9)) % ALPHA.length];
    return out.slice(0, 4) + '-' + out.slice(4, 8) + '-' + out.slice(8);
  }

  // ── DOM ─────────────────────────────────────────────────────────────────
  function str(v) { return v == null ? '' : String(v); }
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
  function $(id) { return doc.getElementById(id); }
  function plural(n, w) { return n + NB + w + (n === 1 ? '' : 's'); }
  var seq = 0;
  function newId(p) { return 'dk-' + p + '-' + (++seq); }
  function T() { return root.__TAURI__ && root.__TAURI__.core ? root.__TAURI__ : null; }
  function invoke(cmd, args) { var t = T(); return t ? t.core.invoke(cmd, args || {}) : Promise.reject('no bridge'); }
  function poss(name) { return str(name) + '’s'; }

  // ── Deck metas: title, tabs, card count, seat (read from the layouts) ───
  var D = { cmd: null, meta: {}, tab: {}, shares: [], opened: {}, seat: {}, menu: null, started: false };
  function title(name) {
    if (isCode(name)) { var r = D.opened[str(name).slice(5)]; return r ? r.title : 'Deck'; }
    var m = D.meta[name];
    return m && m.title ? m.title : str(name).replace(/[-_]+/g, ' ');
  }
  function tabsOf(name) {
    var m = D.meta[name];
    return m && Array.isArray(m.tabs) ? m.tabs : [];
  }
  function noteLayout(name, l) {
    if (!l) return;
    D.meta[name] = {
      title: l.title || null,
      tabs: Array.isArray(l.tabs) ? l.tabs.filter(function (t) { return t && t.key; }) : [],
      cards: Array.isArray(l.cards) ? l.cards.length : 0,
      seat: l.seat || null,
      from: l.from || null,
      byTab: (l.cards || []).reduce(function (m, c) { var k = c.tab || ''; m[k] = (m[k] || 0) + 1; return m; }, {}),
    };
  }
  function readMeta(name) {
    return invoke('terminal_layout_get', { workspace: name }).then(function (l) { noteLayout(name, l); return l; }, function () { return null; });
  }
  function loadMetas(names) {
    return Promise.all((names || []).map(readMeta)).then(function () { D.metasLoaded = true; return names; });
  }
  /* Is a deck's shape still unknown (its tabs decide the frame's workspace)? */
  function pending(name) {
    if (!name) return false;
    if (isCode(name)) return !D.opened[str(name).slice(5)];
    // Never longer than a few seconds: an app that cannot list decks still draws one.
    return !D.meta[name] && !D.metasLoaded && Date.now() - (D.t0 || 0) < 4000;
  }
  function rerender() { root.dispatchEvent(new root.Event('hashchange')); }

  // ── A deck's tabs: virtual workspaces Command answers (route) ───────────
  // `dk-‹deck›.‹tab›` is a tab of a deck with two or more tabs; its layout is the
  // deck's cards on that tab, and a save merges them back into the deck.
  // The Terminal reads `ws` as [A-Za-z0-9_-]{1,40}, so a tab is a short handle
  // (`dk-3`) this window maps to its deck and tab; a code is `dk-c‹12›`.
  var VMAP = {}, VREV = {}, vseq = 0;
  function vname(deck, tab) {
    var k = deck + '\u0000' + tab;
    if (!VREV[k]) { var n = 'dk-' + (++vseq); VREV[k] = n; VMAP[n] = { deck: deck, tab: tab }; }
    return VREV[k];
  }
  function isVirtual(ws) { return !!VMAP[str(ws)]; }
  function splitVirtual(ws) { return VMAP[str(ws)] || null; }
  function currentTab(name) {
    var tabs = tabsOf(name);
    if (!tabs.length) return null;
    var k = D.tab[name];
    return tabs.some(function (t) { return t.key === k; }) ? k : tabs[0].key;
  }
  function wsFor(name) {
    if (/^code:/.test(str(name))) return 'dk-c' + str(name).slice(5).replace(/-/g, '');
    var tabs = tabsOf(name);
    return tabs.length ? vname(name, currentTab(name)) : name;
  }
  function onTab(c, tab, first) { return (c.tab || first) === tab; }
  function route(cmd, args, inv) {
    args = args || {};
    var ws = args.workspace != null ? args.workspace : args.name;
    // A seat opened once: its named cards only (the cards about its owner are drawn here, read only).
    var cm = /^dk-c([A-Z0-9]{12})$/.exec(str(ws));
    if (cm) {
      var code = parseCode(cm[1]);
      var rec = D.opened[code];
      if (cmd === 'terminal_layout_get') return Promise.resolve({ version: 0, cards: rec ? namedCards(rec) : [] });
      if (cmd === 'terminal_layout_set') return Promise.resolve(args.layout || { cards: [] });
      if (cmd === 'terminal_workspace_activate') return inv('terminal_workspaces').catch(function () { return { names: [], active: null }; });
      if (cmd === 'open_terminal_card') {
        var c0 = (rec ? namedCards(rec) : []).filter(function (c) { return c.id === args.cardId; })[0];
        return c0 ? inv('open_terminal_card_new', { kind: c0.type, params: c0.params || {} }) : Promise.reject('no card ' + args.cardId);
      }
      return null;
    }
    var v = splitVirtual(ws);
    if (!v) return null;
    if (cmd === 'terminal_layout_get') {
      return inv('terminal_layout_get', { workspace: v.deck }).then(function (l) {
        noteLayout(v.deck, l);
        var first = (l && l.tabs && l.tabs[0] && l.tabs[0].key) || '';
        return { version: (l && l.version) || 0, cards: ((l && l.cards) || []).filter(function (c) { return onTab(c, v.tab, first); }) };
      });
    }
    if (cmd === 'terminal_layout_set') {
      var mine = ((args.layout && args.layout.cards) || []).map(function (c) { var o = Object.assign({}, c); o.tab = v.tab; return o; });
      return inv('terminal_layout_get', { workspace: v.deck }).then(function (l) {
        l = l || { version: 0, cards: [] };
        var first = (l.tabs && l.tabs[0] && l.tabs[0].key) || '';
        var keep = (l.cards || []).filter(function (c) { return !onTab(c, v.tab, first); });
        var merged = Object.assign({}, l, { cards: keep.concat(mine), version: (l.version || 0) + 1 });
        return inv('terminal_layout_set', { workspace: v.deck, layout: merged }).then(function (saved) {
          noteLayout(v.deck, merged);
          paintHead();
          return { version: (saved && saved.version) || merged.version, cards: mine };
        });
      });
    }
    if (cmd === 'terminal_workspace_activate') return inv('terminal_workspaces').catch(function () { return { names: [], active: null }; });
    if (cmd === 'open_terminal_card') return inv('open_terminal_card', { workspace: v.deck, cardId: args.cardId, title: args.title || null });
    if (cmd === 'open_terminal_workspace') return inv('open_deck_window', { name: v.deck });
    return null;
  }

  // ── Records (a code) ────────────────────────────────────────────────────
  /* A card about a named subject (an id in its params) stays as named; the
   * rest are about the deck's reader: the opener, or the seat's owner. */
  function namedOf(c) { var p = (c && c.params) || {}; return p.id && p.id !== 'primary' ? str(p.id) : null; }
  function namedCards(rec) { return (rec.cards || []).filter(function (c) { return !!namedOf(c); }); }
  function aboutCards(rec) { return (rec.cards || []).filter(function (c) { return !namedOf(c); }); }
  function typeLabel(t) {
    if (LABELS[t]) return LABELS[t];   // Command's words first (DESIGN §2 names)
    var Term = root.Board && root.Board.Terminal;
    var list = Term && Term.types ? Term.types() : [];
    for (var i = 0; i < list.length; i++) if (list[i].type === t) return list[i].label || t;
    return t;
  }
  var LABELS = { energy: 'Power', grid: 'Grid', market: 'Market', book: 'Your agreements', queue: 'Signing', guildinbox: 'Requests',
    substations: 'Substations', members: 'Members', next: 'Needs you', replication: 'Replicate', build: 'Build', page: 'Page',
    pow: 'Proofs', crew: 'Cluster', crewpay: 'Bounty', solve: 'Pherals', targets: 'Targets', raids: 'Raids', posture: 'Posture',
    incidents: 'Incidents', feed: 'Contacts', results: 'Results', wallet: 'Wallet', player: 'Player', planet: 'Planet' };
  function cardName(c) { return c.title || typeLabel(c.type); }
  function uniq(a) { var s = {}; return a.filter(function (x) { if (s[x]) return false; s[x] = 1; return true; }); }

  // ── Command: boot, rail, head, tabs ─────────────────────────────────────
  function start(cmd) {
    D.cmd = cmd;
    D.t0 = D.t0 || Date.now();
    if (D.started) return;
    D.started = true;
    ensureHosts();
    // R4: Terminal workspaces become decks (titles; workspace windows reopen as deck windows).
    invoke('terminal_deck_migrate').catch(function () { return null; }).then(function () { return refreshShares(); });
    var E = root.StructsEvents;
    if (E) {
      E.listen('deck-shares', function () { refreshShares(); });
      E.listen('seat-status', function (e) {
        var f = (e && e.payload) || {};
        var code = parseCode(f.code);
        if (code && f.status && D.seat[code]) { D.seat[code].status = f.status; redrawSeat(); }
      });
    }
  }
  function refreshShares() {
    return invoke('mcp_deck_shares').then(function (r) { D.shares = (r && r.shares) || []; }, function () { D.shares = []; });
  }
  function ensureHosts() {
    var main = $('cmd-main');
    if (!main || $('dk-head')) return;
    var head = el('div', 'dk-head hidden');
    head.id = 'dk-head';
    var tk = el('div', 'dk-tk');
    tk.id = 'dk-tk';
    tk.setAttribute('data-ticket-host', '');
    var res = el('div', 'dk-res');
    res.id = 'dk-res';
    var seat = el('div', 'dk-seat');
    seat.id = 'dk-seat';
    var tabs = $('cmd-tabs');
    main.insertBefore(head, tabs);
    main.insertBefore(res, tabs);
    main.insertBefore(tk, tabs);
    main.insertBefore(seat, $('cmd-deckhost'));
  }
  function st() { return D.cmd ? D.cmd.state : {}; }
  function isCode(name) { return /^code:/.test(str(name)); }
  /* Everything above the tabs for a deck: H1, whose, counts, Add card, Share, ⋯. */
  function paintHead() {
    var head = $('dk-head');
    if (!head) return;
    var s = st();
    head.textContent = '';
    if (!s.deck) { head.classList.add('hidden'); return; }
    head.classList.remove('hidden');
    var name = s.deck;
    if (isCode(name)) {
      var rec = D.opened[name.slice(5)];
      var h = head.appendChild(el('h1', 'lbl', rec ? rec.title : 'Deck'));
      h.id = 'dk-h1';
      if (rec && rec.seat && rec.seat.kind === 'owner') {
        var words = poss(rec.seat.name) + ' seat' + SEP + 'read only' + (rec.seat.can_hold ? SEP + 'can hold' : '');
        head.appendChild(el('span', 'hint', words)).setAttribute('data-seat', '');
      } else if (rec) {
        head.appendChild(el('span', 'hint', 'opened once' + SEP + plural(Math.max(1, (rec.tabs || []).length), 'tab') + SEP + plural((rec.cards || []).length, 'card')));
      }
      head.appendChild(el('span', 'grow'));
      if (rec) {
        var add = head.appendChild(btn('lb', 'Add to My decks'));
        add.setAttribute('data-act', 'deck-add');
        add.addEventListener('click', function () { addRecord(rec); });
      }
      return;
    }
    var m = D.meta[name] || {};
    var h1 = head.appendChild(el('h1', 'lbl', title(name)));
    h1.id = 'dk-h1';
    var nt = Math.max(1, (m.tabs || []).length);
    var who = m.seat ? poss(m.seat.name) + ' seat' + SEP + 'read only' + (m.seat.can_hold ? SEP + 'can hold' : '') : 'yours';
    var sub = head.appendChild(el('span', 'hint', who + SEP + plural(nt, 'tab').replace(' ', NB) + SEP + plural(m.cards || 0, 'card')));
    sub.setAttribute('data-deck-meta', '');
    head.appendChild(el('span', 'grow'));
    if (!m.seat) {
      var ac = head.appendChild(btn('lb', 'Add card'));
      ac.setAttribute('data-act', 'deck-add-card');
      ac.addEventListener('click', function () { addCard(name); });
      var sh = head.appendChild(btn('lb', 'Share'));
      sh.setAttribute('data-act', 'deck-share');
      sh.addEventListener('click', function () { share(name); });
    }
    var pk = head.appendChild(el('span', 'dk-pk'));
    var more = pk.appendChild(btn('lb', '⋯'));
    more.setAttribute('aria-haspopup', 'menu');
    more.setAttribute('aria-label', title(name) + ', more');
    more.setAttribute('data-act', 'deck-more');
    more.addEventListener('click', function () {
      openMenu(pk, more, [
        { label: 'Pop out deck', act: 'popout', run: function () { return invoke('open_deck_window', { name: name }); } },
        { label: 'Delete deck', act: 'delete', run: function () { return removeDeck(name); } },
      ]);
    });
  }
  /* The tab strip of a deck: its tabs, then `+ Tab` (B13:1). */
  function deckTabs(name) {
    if (isCode(name)) {
      var rec = D.opened[name.slice(5)];
      return [{ key: 'named', label: rec ? rec.title : 'Deck' }];
    }
    var tabs = tabsOf(name);
    if (!tabs.length) return [{ key: name, label: title(name) }];
    return tabs;
  }
  function selectTab(name, key) {
    D.tab[name] = key;
    if (D.cmd) root.dispatchEvent(new root.Event('hashchange'));
  }
  function addTab(name) {
    return invoke('terminal_layout_get', { workspace: name }).then(function (l) {
      l = l || { version: 0, cards: [] };
      var tabs = Array.isArray(l.tabs) && l.tabs.length ? l.tabs.slice() : [{ key: 't1', label: title(name) }];
      var first = tabs[0].key;
      var n = tabs.length + 1, key;
      do { key = 't' + n; n++; } while (tabs.some(function (t) { return t.key === key; }));
      tabs.push({ key: key, label: 'Tab ' + (tabs.length + 1) });
      var cards = (l.cards || []).map(function (c) { var o = Object.assign({}, c); if (!o.tab) o.tab = first; return o; });
      var next = Object.assign({}, l, { tabs: tabs, cards: cards, version: (l.version || 0) + 1 });
      return invoke('terminal_layout_set', { workspace: name, layout: next }).then(function () {
        noteLayout(name, next);
        selectTab(name, key);
      });
    });
  }
  /* Command's tab strip, past its tabs: `+ Tab` on a deck, the section's ⋯ on a section. */
  function tabsTail(bar, sec) {
    var s = st();
    if (s.deck && !isCode(s.deck) && !(D.meta[s.deck] || {}).seat) {
      var plus = btn('lb', '+ Tab');
      plus.setAttribute('data-act', 'deck-tab-add');
      plus.addEventListener('click', function () { addTab(s.deck); });
      bar.insertBefore(plus, bar.querySelector('.grow'));
      return;
    }
    if (!sec || sec.key === 'system') return;
    var pk = el('span', 'dk-pk');
    var more = pk.appendChild(btn('lb', '⋯'));
    more.setAttribute('aria-haspopup', 'menu');
    more.setAttribute('aria-label', sec.label + ' section, more');
    more.setAttribute('data-act', 'section-more');
    more.addEventListener('click', function () {
      openMenu(pk, more, [{ label: 'Copy to My decks ▸', act: 'copy', run: function () { copySection(sec.key); } }]);
    });
    bar.appendChild(pk);
  }

  // ── A menu under a control (role=menu; ↑↓, Esc back to the control) ──────
  function openMenu(host, opener, items) {
    // Its own control again puts it away (the control toggles, like ▾).
    if (D.menu && D.menu.opener === opener && D.menu.el.isConnected) { closeMenu(false); return; }
    closeMenu(true);
    var m = el('div', 'menu');
    m.setAttribute('role', 'menu');
    m.setAttribute('aria-label', opener.getAttribute('aria-label') || '');
    items.forEach(function (it) {
      if (it.sep) { m.appendChild(el('span', 'sep')).setAttribute('role', 'separator'); return; }
      var b = btn(it.dz ? 'dz' : null, it.label);
      b.setAttribute('role', 'menuitem');
      b.setAttribute('data-menu', it.act);
      if (it.hold && root.Ticket && root.Ticket.hold) {
        // ▲: press and hold (Ticket.hold); a click alone does nothing.
        root.Ticket.hold(b, function () { closeMenu(true); return it.run(); });
      } else {
        b.addEventListener('click', function () { closeMenu(true); it.run(); });
      }
      m.appendChild(b);
    });
    m.addEventListener('keydown', function (e) {
      var list = Array.prototype.slice.call(m.querySelectorAll('[role=menuitem]'));
      var i = list.indexOf(doc.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        var n = list.length;
        list[(i + (e.key === 'ArrowDown' ? 1 : n - 1) + n) % n].focus();
      } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenu(false); }
    });
    host.appendChild(m);
    opener.setAttribute('aria-expanded', 'true');
    /* A menu left open stayed open: nothing closed it but a pick, or Esc with
     * focus still inside it. Now a press anywhere else closes it, as does Esc
     * from anywhere, and so does this window losing focus — a click in the
     * deck below lands in another document (the frame) and never reaches this
     * one, but it does take focus from it. */
    var away = function (e) {
      var t = e.target;
      if (t && t.nodeType === 1 && (m.contains(t) || opener.contains(t))) return;
      closeMenu(true);
    };
    var key = function (e) { if (e.key === 'Escape') closeMenu(false); };
    var blur = function () { closeMenu(true); };
    doc.addEventListener('pointerdown', away, true);
    doc.addEventListener('keydown', key);
    root.addEventListener('blur', blur);
    D.menu = { el: m, opener: opener, off: function () {
      doc.removeEventListener('pointerdown', away, true);
      doc.removeEventListener('keydown', key);
      root.removeEventListener('blur', blur);
    } };
    var first = m.querySelector('[role=menuitem]');
    if (first) try { first.focus(); } catch (e) { /* fine */ }
  }
  function closeMenu(quiet) {
    if (!D.menu) return false;
    var m = D.menu;
    D.menu = null;
    if (m.off) m.off();
    if (m.el.parentNode) m.el.parentNode.removeChild(m.el);
    m.opener.setAttribute('aria-expanded', 'false');
    if (!quiet) try { m.opener.focus(); } catch (e) { /* fine */ }
    return true;
  }
  function esc() { return closeMenu(false); }

  // ── Results: `✓ … added to My decks` + Undo, under the head ─────────────
  function slot() { return $('dk-res') || $('cmd-main'); }
  function go(name) {
    if (D.cmd && D.cmd.state) D.cmd.state.myDecks.indexOf(name) < 0 && D.cmd.state.myDecks.push(name);
    root.location.hash = '#/deck/' + encodeURIComponent(name);
  }
  function freshName(base) {
    var names = (D.cmd && D.cmd.state && D.cmd.state.myDecks) || [];
    var p = plain(base), n = 2, out = p;
    while (names.indexOf(out) >= 0 || D.meta[out]) { out = p + '-' + n; n++; }
    return out;
  }
  function saveDeck(name, layout) {
    var l = Object.assign({ version: 0 }, layout);
    return invoke('terminal_layout_set', { workspace: name, layout: l }).then(function (saved) {
      noteLayout(name, l);
      return saved;
    });
  }
  function removeDeck(name, quiet) {
    var keep = null;
    return invoke('terminal_layout_get', { workspace: name }).then(function (l) {
      keep = l;
      return invoke('terminal_workspace_delete', { name: name });
    }).then(function () {
      delete D.meta[name];
      if (D.cmd && D.cmd.state) D.cmd.state.myDecks = D.cmd.state.myDecks.filter(function (n) { return n !== name; });
      root.location.hash = '#/sitrep';
      if (quiet || !root.Ticket || !root.Ticket.localLine) return null;
      return root.Ticket.localLine(slot(), { act: 'deck', words: ['Removed ' + title(name) + ' from My decks'], undo: function () {
        return saveDeck(name, Object.assign({}, keep, { version: 0 })).then(function () { go(name); return { words: [title(name) + ' back in My decks'] }; });
      } });
    });
  }
  function added(name, words) {
    var undo = function () {
      return removeDeck(name, true).then(function () { return { words: [title(name) + ' removed'] }; });
    };
    return { words: words, undo: undo };
  }

  // ── Verbs this file's Tickets use (key policy: decks are local; a grant is ⌘↵) ──
  function ensureVerbs() {
    var V = root.StructsVerbs;
    if (!V || !V.VERBS) return;
    var add = function (k, v) { if (!V.VERBS[k]) { v.key = k; V.VERBS[k] = v; } };
    add('deck_new', { label: 'New deck', group: 'act', writes: 'local', inverse: { label: 'Undo' } });
    add('deck_copy', { label: 'Copy', group: 'act', writes: 'local', inverse: { label: 'Undo' } });
    add('deck_add_card', { label: 'Add', group: 'act', writes: 'local', inverse: { label: 'Undo' } });
    add('deck_share', { label: 'Share', group: 'talk', writes: 'post', inverse: null });
    // A post that carries a right: only ▲ Revoke code returns it (DESIGN §5c ⌘↵).
    add('deck_grant', { label: 'Share', group: 'talk', writes: 'grant', inverse: null });
  }
  function me() { var s = st(); return s.acting ? { id: s.acting.id, name: s.acting.name } : (s.me ? { id: str(s.me.player_id), name: str(s.me.name || s.me.player_id) } : { id: '', name: 'you' }); }
  function ticket(spec) {
    ensureVerbs();
    if (!root.Ticket || !root.Ticket.local) return Promise.resolve(null);
    var host = $('dk-tk');
    if (!host) return Promise.resolve(null);
    spec.slot = spec.slot || slot;
    spec.as = spec.as || me();
    return root.Ticket.local(host, spec);
  }
  function field(box, label) {
    var f = box.appendChild(el('div', 'fld'));
    var l = f.appendChild(el('label', null, label));
    l.id = newId('l');
    return { f: f, l: l };
  }
  function textField(box, label, value, onInput) {
    var x = field(box, label);
    var inp = x.f.appendChild(el('input', 'inp'));
    inp.type = 'text';
    inp.value = value || '';
    inp.setAttribute('aria-labelledby', x.l.id);
    inp.addEventListener('input', function () { onInput(inp.value); });
    return inp;
  }
  function readRow(box, label, parts) {
    var x = field(box, label);
    var v = x.f.appendChild(el('span', 'val'));
    v.setAttribute('aria-labelledby', x.l.id);
    put(v, parts);
    return v;
  }
  /* A radiogroup of `.seg` buttons; arrows move and choose. */
  function radios(box, label, opts, value, onPick) {
    var x = field(box, label);
    var seg = x.f.appendChild(el('div', 'seg sm'));
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-labelledby', x.l.id);
    var cur = value;
    function paint() {
      seg.textContent = '';
      opts.forEach(function (o) {
        var b = seg.appendChild(btn(null, o.label));
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', o.value === cur ? 'true' : 'false');
        b.setAttribute('data-value', o.value);
        if (o.describe) { var d = el('span', 'hidden', o.describe); d.id = newId('d'); seg.appendChild(d); b.setAttribute('aria-describedby', d.id); b.title = o.describe; }
        b.tabIndex = o.value === cur ? 0 : -1;
        b.addEventListener('click', function () { pick(o.value, true); });
      });
    }
    function pick(v, focus) {
      cur = v;
      paint();
      if (focus) { var r = seg.querySelector('[aria-checked="true"]'); if (r) r.focus(); }
      onPick(v);
    }
    seg.addEventListener('keydown', function (e) {
      var i = -1;
      opts.forEach(function (o, j) { if (o.value === cur) i = j; });
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); pick(opts[(i + 1) % opts.length].value, true); }
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); pick(opts[(i - 1 + opts.length) % opts.length].value, true); }
    });
    paint();
    return { seg: seg, set: function (v) { cur = v; paint(); }, get value() { return cur; } };
  }
  function checkbox(box, words, on, onFlip) {
    var lab = box.appendChild(el('label', 'ckl'));
    var ck = lab.appendChild(btn('ck'));
    ck.setAttribute('role', 'checkbox');
    ck.setAttribute('aria-checked', on ? 'true' : 'false');
    var w = lab.appendChild(el('span', null, words));
    w.id = newId('ck');
    ck.setAttribute('aria-labelledby', w.id);
    ck.addEventListener('click', function (e) {
      e.preventDefault();
      if (ck.getAttribute('aria-disabled') === 'true') return;
      var v = ck.getAttribute('aria-checked') !== 'true';
      ck.setAttribute('aria-checked', v ? 'true' : 'false');
      onFlip(v);
    });
    return { ck: ck, label: lab, words: w };
  }

  // ── + New deck (B13:2a → 2b) ─────────────────────────────────────────────
  function newDeck() {
    var F = { name: '', from: STARTERS[0].key };
    var who = me();
    return ticket({
      act: 'deck_new',
      title: 'New deck',
      fields: function (box, t) {
        textField(box, 'Name', '', function (v) { F.name = v; t.update(); }).id = 'dk-new-name';
        var opts = [{ value: 'blank', label: 'Blank', describe: 'no cards' }].concat(STARTERS.map(function (s) {
          return { value: s.key, label: s.title, describe: s.names.join(', ') };
        }));
        radios(box, 'Start from', opts, F.from, function (v) { F.from = v; t.update(); });
        var row = box.appendChild(el('span', 'rowx dk-pk'));
        var cs = row.appendChild(btn('lb', 'Copy a section ▸'));
        cs.setAttribute('aria-haspopup', 'menu');
        cs.setAttribute('aria-label', 'Copy a section, menu');
        cs.setAttribute('data-act', 'deck-copy-section');
        cs.addEventListener('click', function () {
          var secs = D.cmd ? D.cmd.SECTIONS : [];
          openMenu(row, cs, secs.map(function (s) { return { label: s.label, act: 'copy-' + s.key, run: function () { copySection(s.key); } }; }));
        });
      },
      preview: function () {
        var s = starter(F.from);
        var nm = str(F.name).trim() || (s ? s.title : 'Deck');
        return { effect: [{ label: 'Cards', value: s ? s.names.join(SEP) : 'none' }], plan: ['Create deck' + SEP + nm] };
      },
      focus: '#dk-new-name',
      apply: function () {
        var s = starter(F.from);
        var t = str(F.name).trim() || (s ? s.title : 'Deck');
        var name = freshName(t);
        var layout = s ? Object.assign(starterLayout(s.key), { title: t }) : { version: 0, title: t, cards: [], from: { blank: true } };
        return saveDeck(name, layout).then(function () {
          go(name);
          return added(name, [t + ' added to My decks']);
        });
      },
      as: who,
    });
  }

  // ── Copy to My decks ▸ (B13:3) ───────────────────────────────────────────
  function copySection(key) {
    var secs = D.cmd ? D.cmd.SECTIONS.concat([D.cmd.SYSTEM]) : [];
    var sec = secs.filter(function (s) { return s.key === key; })[0];
    if (!sec) return Promise.resolve(null);
    var F = { name: sec.label + ' (copy)', on: {} };
    sec.tabs.forEach(function (t) { F.on[t.key] = true; });
    var total = sec.tabs.reduce(function (n, t) { return n + t.cards.length; }, 0);
    return ticket({
      act: 'deck_copy',
      title: 'Copy ' + sec.label + ' into My decks',
      fields: function (box, t) {
        textField(box, 'Name', F.name, function (v) { F.name = v; t.update(); }).id = 'dk-copy-name';
        var x = field(box, 'Tabs');
        var g = x.f.appendChild(el('div', 'col'));
        g.setAttribute('role', 'group');
        g.setAttribute('aria-labelledby', x.l.id);
        sec.tabs.forEach(function (tb) {
          checkbox(g, tb.label + SEP + tb.cards.length, true, function (v) { F.on[tb.key] = v; t.update(); }).ck.setAttribute('data-tab', tb.key);
        });
      },
      preview: function () {
        var n = sec.tabs.filter(function (tb) { return F.on[tb.key]; }).length;
        return { effect: [{ label: 'Section', value: sec.label + SEP + plural(sec.tabs.length, 'tab') + SEP + plural(total, 'card') }],
          plan: ['Copy → ' + (str(F.name).trim() || sec.label + ' (copy)') + SEP + plural(n, 'tab')], na: n === 0 };
      },
      focus: '#dk-copy-name',
      apply: function () {
        var t = str(F.name).trim() || sec.label + ' (copy)';
        var tabs = sec.tabs.filter(function (tb) { return F.on[tb.key]; });
        var cards = [], seen = {};
        tabs.forEach(function (tb) {
          tb.cards.forEach(function (c) {
            var n = (seen[c[0]] = (seen[c[0]] || 0) + 1);
            cards.push({ id: c[0] + '-' + n, type: c[0], params: JSON.parse(JSON.stringify(c[1] || {})), w: c[2] || 1, tab: tb.key });
          });
        });
        var name = freshName(t);
        var layout = { version: 0, title: t, tabs: tabs.map(function (tb) { return { key: tb.key, label: tb.label }; }), cards: cards, from: { section: sec.key } };
        return saveDeck(name, layout).then(function () {
          go(name);
          return added(name, [t + ' added to My decks' + SEP + plural(tabs.length, 'tab')]);
        });
      },
    });
  }

  // ── Add card (B13:2, the catalogue: search, then the Terminal's cards) ───
  function deckTerminal() {
    var f = $('cmd-deck');
    try { return f && f.contentWindow && f.contentWindow.Board && f.contentWindow.Board.Terminal; } catch (e) { return null; }
  }
  function addCard(name) {
    var Term = deckTerminal();
    var types = Term && Term.types ? Term.types().filter(function (t) { return t && t.type && !t.hidden; }) : [];
    var F = { q: '', pick: types[0] ? types[0].type : null };
    var tab = currentTab(name);
    var tabLabel = tab ? (tabsOf(name).filter(function (t) { return t.key === tab; })[0] || {}).label : title(name);
    function matches() {
      var q = str(F.q).trim().toLowerCase();
      return types.filter(function (t) { return !q || str(t.label).toLowerCase().indexOf(q) >= 0 || str(t.type).indexOf(q) >= 0; }).slice(0, 12);
    }
    return ticket({
      act: 'deck_add_card',
      title: 'Add a card' + SEP + title(name) + SEP + tabLabel,
      fields: function (box, t) {
        var lb;
        var s = textField(box, 'Search ' + plural(types.length, 'card'), '', function (v) {
          F.q = v;
          var m = matches();
          F.pick = m[0] ? m[0].type : null;
          paintList();
          t.update();
        });
        s.id = 'dk-add-q';
        lb = box.appendChild(el('div', 'col'));
        lb.setAttribute('role', 'listbox');
        lb.setAttribute('aria-label', 'Cards');
        function paintList() {
          lb.textContent = '';
          matches().forEach(function (ty) {
            var o = lb.appendChild(btn(ty.type === F.pick ? 'lb on' : 'lb', ty.label || ty.type));
            o.setAttribute('role', 'option');
            o.setAttribute('aria-selected', ty.type === F.pick ? 'true' : 'false');
            o.setAttribute('data-type', ty.type);
            o.addEventListener('click', function () { F.pick = ty.type; paintList(); t.update(); });
          });
        }
        paintList();
      },
      preview: function () {
        var ty = types.filter(function (x) { return x.type === F.pick; })[0];
        return { plan: ['Add ' + (ty ? ty.label || ty.type : 'a card') + ' → ' + tabLabel], na: !ty };
      },
      focus: '#dk-add-q',
      apply: function () {
        var T2 = deckTerminal();
        if (!T2 || !T2.add) return Promise.reject('the deck is still loading');
        var c = T2.add(F.pick);
        if (!c) return Promise.reject('that card is already here');
        var label = typeLabel(F.pick);
        return Promise.resolve({ words: [label + ' added to ' + tabLabel], undo: function () {
          if (T2.remove) T2.remove(c.id);
          return Promise.resolve({ words: [label + ' removed'] });
        } });
      },
    });
  }

  // ── Share (B13:4 → 4′): code, seat, Can hold, Post in, the plan ─────────
  function share(name) {
    var who = me();
    var F = { seat: 'opener', hold: false, post: 'direct', to: '', code: mintCode(), rooms: [] };
    var layout = null;
    return Promise.all([
      invoke('terminal_layout_get', { workspace: name }).then(function (l) { layout = l || { cards: [] }; }, function () { layout = { cards: [] }; }),
      invoke('matrix_ping_rooms', {}).then(function (r) { F.rooms = ((r && r.rooms) || []).filter(function (x) { return x.kind === 'guild'; }); }, function () { F.rooms = []; }),
    ]).then(function () {
      var cards = layout.cards || [];
      var named = uniq(cards.map(namedOf).filter(Boolean));
      var about = uniq(cards.filter(function (c) { return !namedOf(c); }).map(cardName));
      var tabs = (layout.tabs || []).map(function (t) { return t.label; });
      if (!F.rooms.length) F.post = 'direct';
      var holdBox = null;
      var spec = {
        act: 'deck_share',
        title: 'Share ' + title(name),
        fields: function (box, t) {
          var cx = field(box, 'Code');
          var row = cx.f.appendChild(el('span', 'rowx'));
          var code = row.appendChild(el('input', 'inp'));
          code.type = 'text';
          code.readOnly = true;
          code.id = 'dk-share-code';
          code.value = 'DECK ' + F.code;
          code.setAttribute('aria-labelledby', cx.l.id);
          var cp = row.appendChild(btn('lb', 'Copy code'));
          cp.setAttribute('data-act', 'copy-code');
          cp.addEventListener('click', function () {
            try { root.navigator.clipboard.writeText('DECK ' + F.code); } catch (e) { /* the field is selected */ }
            try { code.select(); } catch (e) { /* fine */ }
          });
          readRow(box, 'Tabs', tabs.length ? tabs.join(SEP) : title(name));
          readRow(box, 'Cards', cards.length + ', with their settings');
          if (named.length) readRow(box, 'Named subjects', named.join(SEP));
          var seatOpts = [{ value: 'opener', label: 'Opener’s seat' }, { value: 'owner', label: poss(who.name) + ' seat',
            describe: plural(about.length, 'card') + ' keep reading ' + who.name + ', read only' }];
          radios(box, 'Seat', seatOpts, F.seat, function (v) {
            F.seat = v;
            if (v !== 'owner') { F.hold = false; holdBox.ck.setAttribute('aria-checked', 'false'); }
            holdBox.ck.setAttribute('aria-disabled', v === 'owner' ? 'false' : 'true');
            t.update();
          });
          holdBox = checkbox(box, 'Can hold ' + poss(who.name) + ' Orders', false, function (v) { F.hold = v; if (v) F.post = 'direct'; paintPost(); t.update(); });
          holdBox.ck.setAttribute('aria-disabled', 'true');
          holdBox.ck.setAttribute('data-act', 'can-hold');
          var px = field(box, 'Post in');
          var pr = px.f.appendChild(el('span', 'rowx'));
          var postSeg = null, toBox = null;
          function paintPost() {
            pr.textContent = '';
            var opts = F.rooms.map(function (r) { return { value: r.room, label: r.label + (r.audience ? SEP + r.audience : '') }; }).concat([{ value: 'direct', label: 'Direct ▸' }]);
            if (F.hold) opts = opts.filter(function (o) { return o.value === 'direct'; });
            postSeg = el('div', 'seg sm');
            postSeg.setAttribute('role', 'radiogroup');
            postSeg.setAttribute('aria-labelledby', px.l.id);
            opts.forEach(function (o) {
              var b = postSeg.appendChild(btn(null, o.label));
              b.setAttribute('role', 'radio');
              b.setAttribute('aria-checked', o.value === F.post ? 'true' : 'false');
              b.setAttribute('data-value', o.value);
              b.addEventListener('click', function () { F.post = o.value; paintPost(); t.update(); });
            });
            pr.appendChild(postSeg);
            if (F.post === 'direct') {
              toBox = pr.appendChild(el('input', 'inp'));
              toBox.type = 'text';
              toBox.id = 'dk-share-to';
              toBox.placeholder = 'player id';
              toBox.value = F.to;
              toBox.setAttribute('aria-label', 'Direct to');
              toBox.addEventListener('input', function () { F.to = toBox.value.trim(); t.update(); });
            }
          }
          paintPost();
        },
        preview: function () {
          // A grant is ⌘↵ (only ▲ Revoke code returns it); a plain post is ↵.
          spec.act = F.hold ? 'deck_grant' : 'deck_share';
          var direct = F.post === 'direct';
          var toWords = direct ? (F.to || '‹player›') : (F.rooms.filter(function (r) { return r.room === F.post; })[0] || {}).label;
          var plan = ['Post DECK ' + F.code];
          if (F.hold) plan.push(SEP + 'can stand down ' + poss(who.name) + ' Orders');
          else if (F.seat === 'owner') plan.push(SEP + poss(who.name) + ' seat');
          plan.push(SEP + 'to ' + toWords);
          return { plan: plan, na: direct && !/^1-\d+$/.test(F.to) };
        },
        focus: '#dk-share-code',
        apply: function () {
          var to = F.post === 'direct' ? F.to : F.post;
          return invoke('mcp_deck_share', { deck: name, to: to, seat: F.seat, can_hold: F.hold, code: F.code }).then(function (r) {
            r = r || {};
            var code = str(r.code || F.code);
            var words = ['Posted DECK ' + code + ' to ' + (r.grantee_name || r.room_label || to)];
            if (r.grantee) words.push(SEP + 'Direct');
            if (r.seat === 'owner') words.push(SEP + poss(who.name) + ' seat');
            if (r.can_hold) words.push(SEP + 'can hold');
            refreshShares();
            return { words: words, posted: { code: code, name: name } };
          });
        },
        onResult: function (lineEl) { postedMenu(lineEl, name); },
        as: who,
      };
      return ticket(spec);
    });
  }
  /* 4′: the posted line's ⋯ — Share · ── · ▲ Revoke code (no Undo returns a grant). */
  function postedMenu(lineEl, name) {
    if (!lineEl) return;
    var words = str(lineEl.textContent);
    var m = /DECK ([A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4})/.exec(words);
    if (!m) return;
    var code = m[1];
    lineEl.setAttribute('data-code', code);
    var pk = lineEl.appendChild(el('span', 'dk-pk'));
    var more = pk.appendChild(btn('lb', '⋯'));
    more.setAttribute('aria-haspopup', 'menu');
    more.setAttribute('aria-label', 'Posted DECK ' + code + ', more');
    more.setAttribute('data-act', 'posted-more');
    more.addEventListener('click', function () {
      openMenu(pk, more, [
        { label: 'Share', act: 'share', run: function () { share(name); } },
        { sep: true },
        { label: 'Revoke code', act: 'revoke', dz: true, hold: true, run: function () { return revoke(code); } },
      ]);
    });
  }
  function revoke(code) {
    return invoke('mcp_deck_revoke', { code: code }).then(function (r) {
      refreshShares();
      if (root.Ticket && root.Ticket.localLine) root.Ticket.localLine(slot(), { act: 'deck', words: ['Revoked DECK ' + code + (r && r.had_hold ? SEP + 'the hold right is gone' : '')] });
      return r;
    });
  }

  // ── A code (⌘K DECK …, B13:4a/4b): Add to My decks · Open once ──────────
  function importCode(code) {
    code = parseCode(code);
    if (!code) return Promise.reject('not a deck code');
    return invoke('mcp_deck_import', { code: code }).then(function (rec) {
      if (!rec || !rec.code) throw new Error('no deck by that code');
      D.opened[rec.code] = rec;
      return rec;
    });
  }
  function addRecord(rec) {
    var seat = rec.seat && rec.seat.kind === 'owner' ? { code: rec.code, owner: rec.seat.owner, name: rec.seat.name, can_hold: !!rec.seat.can_hold } : null;
    var name = freshName(rec.title);
    var layout = { version: 0, title: rec.title, tabs: rec.tabs || [], cards: rec.cards || [], from: { code: rec.code, player: rec.from && rec.from.player } };
    if (seat) layout.seat = seat;
    return saveDeck(name, layout).then(function () {
      go(name);
      if (root.Ticket && root.Ticket.localLine) root.Ticket.localLine(slot(), Object.assign({ act: 'deck' }, added(name, [rec.title + ' added to My decks'])));
      return name;
    });
  }
  /* how: 'add' (↵) or 'once' (⌥↵). */
  function openCode(code, how) {
    return importCode(code).then(function (rec) {
      if (how === 'add') return addRecord(rec);
      root.location.hash = '#/code/' + rec.code;
      return rec.code;
    });
  }

  // ── A seat (B13:4b): the owner's strip, read only, and Hold ▾ ───────────
  function seatOf(state) {
    if (!state || !state.deck) return null;
    if (isCode(state.deck)) {
      var rec = D.opened[state.deck.slice(5)];
      return rec && rec.seat && rec.seat.kind === 'owner' ? { code: rec.code, owner: rec.seat.owner, name: rec.seat.name, can_hold: !!rec.seat.can_hold, title: rec.title, rec: rec } : null;
    }
    var m = D.meta[state.deck];
    return m && m.seat ? Object.assign({ title: m.title }, m.seat) : null;
  }
  function askSeat(s) {
    var code = s.code;
    var have = D.seat[code] = D.seat[code] || { status: null, asked: 0, toast: null };
    if (Date.now() - have.asked < 20000) return;
    have.asked = Date.now();
    // An app that restarted forgets whose answers to take: the code tells it again.
    var ready = D.opened[code] ? Promise.resolve() : importCode(code).catch(function () { return null; });
    ready.then(function () { return invoke('mcp_seat_status', { code: code }); }).then(function (a) {
      if (a && a.status) { have.status = a.status; redrawSeat(); }
    }, function (e) { have.err = str(e && e.message || e); redrawSeat(); });
  }
  function redrawSeat() {
    var s = seatOf(st());
    var host = $('dk-seat');
    if (!host) return;
    host.textContent = '';
    if (!s) return;
    var have = D.seat[s.code] || {};
    var status = have.status;
    var grid = host.appendChild(el('div', 'grid3'));
    // The cards about the owner, read only: Orders (its strip) and the rest by name.
    var o = grid.appendChild(el('section', 'pnl'));
    o.setAttribute('aria-labelledby', newId('h'));
    var h = o.appendChild(el('div', 'pnl-h'));
    var h2 = h.appendChild(el('h2', 't', 'Orders' + SEP + s.name));
    h2.id = o.getAttribute('aria-labelledby');
    h.appendChild(el('span', 'grow'));
    h.appendChild(el('span', 'xs hint', 'read only' + (s.can_hold ? SEP + 'can hold' : '')));
    var b = o.appendChild(el('div', 'pnl-b'));
    b.appendChild(el('p', 'sm', status ? seatCounts(s, status) : (have.err ? s.name + '’s app did not answer' : 'asking ' + poss(s.name) + ' app')));
    if (status && status.held_by_seat && status.held_by_seat.length) b.appendChild(el('p', 'xs hint', 'this seat holds ' + plural(status.held_by_seat.length, 'Order')));
    // Power · Vesk: what the owner's app answered (the roster's load and capacity, mW).
    var pw = status && status.power;
    if (pw && Number(pw.capacity) > 0) {
      var U = root.StructsUnits;
      var fw = function (mw) { return U ? U.fmtWatts(Number(mw)) : String(mw); };
      var c = grid.appendChild(el('section', 'pnl'));
      var hh = c.appendChild(el('div', 'pnl-h'));
      hh.appendChild(el('h2', 't', 'Power' + SEP + s.name));
      hh.appendChild(el('span', 'grow'));
      hh.appendChild(el('span', 'xs hint', 'read only'));
      var pb = c.appendChild(el('div', 'pnl-b'));
      pb.appendChild(el('p', 'sm', fw(pw.load) + ' of ' + fw(pw.capacity) + SEP + 'draw ' + Math.round(100 * Number(pw.load) / Number(pw.capacity)) + '%'));
    }
    // The frame shows only named cards; none → no frame.
    var f = $('cmd-deck');
    if (f && s.rec) f.classList.toggle('hidden', !namedCards(s.rec).length);
    if (D.cmd && D.cmd.redrawStatus) D.cmd.redrawStatus();
  }
  function seatCounts(s, status) {
    var c = status.orders || {};
    var w = poss(s.name) + ' Orders ' + (c.running || 0) + ' running' + SEP + (c.holding || 0) + ' holding';
    if (c.blocked) w += SEP + c.blocked + ' blocked by ' + ((status.blocked_by || []).length === 1 ? status.blocked_by[0] : 'several');
    return w;
  }
  /* Command's status strip on a seat: the owner's Orders and Hold ▾ (2 items). */
  function strip(host, state) {
    var s = seatOf(state);
    if (!s) return false;
    var have = D.seat[s.code] || {};
    var status = have.status;
    var seg = host.appendChild(el('span', 'rowx'));
    seg.setAttribute('data-status', 'seat');
    seg.appendChild(el('span', null, status ? seatCounts(s, status) : poss(s.name) + ' Orders'));
    if (status && status.held_by_seat && status.held_by_seat.length) {
      var n = status.held_by_seat.length;
      var rs = seg.appendChild(btn('lb', 'Resume ' + n));
      rs.setAttribute('data-act', 'seat-resume');
      rs.addEventListener('click', function () { seatAct(s, 'resume'); });
    }
    host.appendChild(el('span', 'grow'));
    if (!s.can_hold) return true;
    var pk = host.appendChild(el('span', 'dk-pk dk-up'));
    var hold = pk.appendChild(btn('lb'));
    hold.id = 'dk-seat-hold';
    hold.setAttribute('aria-haspopup', 'menu');
    hold.setAttribute('aria-label', 'Hold ' + poss(s.name) + ' Orders, menu');
    put(hold, ['Hold ', el('span', 'opn', '▾')]);
    hold.addEventListener('click', function () {
      if (D.menu && D.menu.opener === hold) { closeMenu(false); return; }
      var sd = status ? status.stand_down_n : 6, all = status ? status.all_n : null;
      openMenu(pk, hold, [
        { label: 'Stand down' + SEP + plural(sd || 6, 'Order'), act: 'stand_down', run: function () { seatAct(s, 'stand_down'); } },
        { label: 'Hold all Orders' + (all ? SEP + all : ''), act: 'all', run: function () { seatAct(s, 'all'); } },
      ]);
    });
    return true;
  }
  function seatAct(s, scope) {
    var what = scope === 'stand_down' ? 'Stand down' : scope === 'all' ? 'Hold all' : 'Resume';
    var have = D.seat[s.code] = D.seat[s.code] || {};
    var ready = D.opened[s.code] ? Promise.resolve() : importCode(s.code).catch(function () { return null; });
    return ready.then(function () { return invoke('mcp_seat_hold', { code: s.code, scope: scope, owner: s.owner }); }).then(function (a) {
      a = a || {};
      if (a.status) have.status = a.status;
      redrawSeat();
      if (!a.ok) { toast({ warn: true, words: what + ' not done' + SEP + str(a.why || 'refused') }); return a; }
      var r = a.result || {};
      var held = (r.held || []).length, n = Number(r.resume_n) || 0;
      if (scope === 'resume') {
        toast({ words: 'Resumed ' + plural((r.resumed || []).length, 'Order') + ' on ' + poss(s.name) + ' seat' });
      } else {
        toast({ words: (scope === 'stand_down' ? 'Stood down ' : 'Held ') + plural(held, 'Order') + ' on ' + poss(s.name) + ' seat' + SEP + me().name + SEP + 'until ' + s.name + ' resumes',
          button: n ? { label: 'Resume ' + n, act: 'seat-resume', run: function () { return seatAct(s, 'resume'); } } : null });
      }
      return a;
    }, function (e) {
      toast({ warn: true, words: what + ' not done' + SEP + str(e && e.message || e) });
    });
  }
  /* The toast stack (K0 part 14), shared with ticket.js and orders.js. */
  function toast(o) {
    var f = $('tk-float');
    if (!f) {
      f = el('div', 'tk-float');
      f.id = 'tk-float';
      f.setAttribute('data-ticket-host', '');
      ($('command') || doc.body).appendChild(f);
    }
    Array.prototype.forEach.call(f.querySelectorAll('[data-seat-toast]'), function (x) { f.removeChild(x); });
    var t = el('div', 'toast ' + (o.warn ? 'warn' : 'you'));
    t.tabIndex = -1;
    t.setAttribute('data-seat-toast', '');
    var w = el('span', 'xs ' + (o.warn ? 'warn' : 'you'));
    w.setAttribute('role', o.warn ? 'alert' : 'status');
    if (!o.warn) w.appendChild(el('span', 'ok', '✓')).setAttribute('aria-hidden', 'true');
    w.appendChild(doc.createTextNode(o.words));
    t.appendChild(w);
    if (o.button) {
      var bs = t.appendChild(el('span', 'btns'));
      var b = bs.appendChild(btn('lb', o.button.label));
      b.setAttribute('data-act', o.button.act);
      b.addEventListener('click', function () { b.disabled = true; Promise.resolve(o.button.run()).catch(function () { b.disabled = false; }); });
    }
    t.addEventListener('keydown', function (e) { if (e.key === 'Escape' && t.parentNode) { e.stopPropagation(); t.parentNode.removeChild(t); } });
    f.appendChild(t);
    try { t.focus(); } catch (e) { /* fine */ }
    return t;
  }

  // ── Paint: called by Command after each render ──────────────────────────
  function paint(state) {
    ensureHosts();
    var hc = state && isCode(state.deck) ? str(state.deck).slice(5) : null;
    if (hc && !D.opened[hc] && !D.importing) {
      // A code opened once, after a reload: read it again, then draw.
      D.importing = true;
      importCode(hc).then(function () { D.importing = false; rerender(); }, function () { D.importing = false; });
    }
    paintHead();
    if (doc.documentElement.getAttribute('data-view') === 'deck') barTitle();
    var s = seatOf(state);
    var host = $('dk-seat');
    if (!s) {
      if (host) host.textContent = '';
      // Un-hide only for a user deck: a native section (System, Guild, Sitrep…)
      // hid the frame on purpose, and a deck-backed section is shown by Command.
      var f = $('cmd-deck');
      if (f && state && state.deck && !isCode(state.deck)) f.classList.remove('hidden');
      return;
    }
    redrawSeat();
    askSeat(s);
  }
  function hashCode(name) { return isCode(name) ? name.slice(5) : null; }

  // ── The deck window (B13:1c): command.html?view=deck&deck=<name> ─────────
  function deckWindow(name) {
    doc.documentElement.setAttribute('data-view', 'deck');
    if (name) root.location.hash = '#/deck/' + encodeURIComponent(name);
    var doors = $('cmd-bar-doors');
    if (doors && !$('dk-popin')) {
      var pin = doors.appendChild(btn('lb', 'Pop in'));
      pin.id = 'dk-popin';
      pin.addEventListener('click', function () {
        var t = T();
        try { if (t && t.window && t.window.getCurrentWindow) t.window.getCurrentWindow().close(); else root.close(); } catch (e) { root.close(); }
      });
    }
  }
  function barTitle() {
    var s = st();
    if (!s.deck) return;
    var seat = seatOf(s);
    var bar = $('cmd-title');
    var name = isCode(s.deck) ? (D.opened[s.deck.slice(5)] || {}).title || 'Deck' : title(s.deck);
    var words = 'Deck' + SEP + name + SEP + (seat ? poss(seat.name) + ' seat' : 'as ' + me().name);
    if (bar) bar.textContent = words;
    doc.title = words;
  }

  // ── ⌘K: a deck code is a subject (B13:4a): ↵ Add to My decks · ⌥↵ Open once ──
  var asked = {};
  function paletteRows(line, again) {
    var code = parseCode(line);
    if (!code || !/^\s*deck\b/i.test(str(line)) && !/^[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}\s*$/.test(str(line))) return [];
    var got = asked[code];
    if (!got) {
      asked[code] = { pending: true };
      invoke('mcp_deck_import', { code: code }).then(function (rec) { asked[code] = { rec: rec }; again(); }, function (e) { asked[code] = { err: str(e && e.message || e) }; again(); });
      return [];
    }
    if (got.pending) return [];
    if (got.err) return [{ group: 'Decks', words: 'DECK ' + code, what: got.err, na: true }];
    var rec = got.rec;
    var seat = rec.seat && rec.seat.kind === 'owner' ? rec.seat : null;
    var nTabs = Math.max(1, (rec.tabs || []).length), nCards = (rec.cards || []).length;
    var about = uniq(aboutCards(rec).map(cardName));
    var named = uniq((rec.cards || []).map(function (c) { return namedOf(c) ? (c.title || namedOf(c)) : null; }).filter(Boolean));
    var tabNames = (rec.tabs || []).map(function (t) { return t.label; });
    var first = seat
      ? ['Reads ' + seat.name + SEP + seat.owner, 'read only' + (seat.can_hold ? SEP + 'can hold' : '')].concat(about)
      : ['Re-points to you'].concat(about);
    var second = ['Stays as named'].concat(tabNames, named);
    var says = 'Deck ' + rec.title + (seat ? ', ' + poss(seat.name) + ' seat' + (seat.can_hold ? ', can hold' : '') : ', from ' + str(rec.from && rec.from.name) + ' ' + str(rec.from && rec.from.player))
      + ', ' + plural(nTabs, 'tab') + ', ' + plural(nCards, 'card') + '. Enter: Add to My decks. Option Enter (Alt Enter): Open once.';
    return [{
      group: 'Decks', deck: code, says: says, closes: true,
      node: function (on) {
        var n = el('div', 'tm-help-words');
        n.setAttribute('data-deck-row', code);
        n.style.display = 'flex';
        n.style.flexDirection = 'column';
        n.style.alignItems = 'flex-start';
        n.style.textAlign = 'left';
        var top = n.appendChild(el('div'));
        top.appendChild(el('b', null, 'DECK' + SEP + rec.title));
        top.appendChild(el('span', 'ops-muted', seat ? SEP + poss(seat.name) + ' seat' + (seat.can_hold ? SEP + 'can hold' : '') : SEP + str(rec.from && rec.from.name) + SEP + str(rec.from && rec.from.player)));
        top.appendChild(el('span', 'ops-muted', SEP + plural(nTabs, 'tab') + SEP + plural(nCards, 'card')));
        if (on) {
          var keys = n.appendChild(el('span', 'tm-keys'));
          [['↵', 'Add to My decks'], ['⌥↵', 'Open once']].forEach(function (k) {
            var a = keys.appendChild(el('span', 'tm-key'));
            a.appendChild(el('span', 'tm-kbd', k[0]));
            a.appendChild(doc.createTextNode(k[1]));
          });
        }
        n.appendChild(el('div', 'ops-muted dk-l1', first.join(SEP)));
        if (second.length > 1) n.appendChild(el('div', 'ops-muted dk-l2', second.join(SEP)));
        return n;
      },
      activate: function (alt) {
        var how = alt === true ? 'once' : 'add';
        var host = root.parent && root.parent !== root ? root.parent : null;
        if (host && host.StructsDecks && host.Command) {
          host.StructsDecks.openCode(code, how);
          return true;
        }
        // Over the game or in the Terminal: the deck joins My decks.
        openCode(code, 'add');
        return true;
      },
    }];
  }

  root.StructsDecks = {
    STARTERS: STARTERS,
    PRESET_ALIAS: PRESET_ALIAS,
    starter: starter,
    starterLayout: starterLayout,
    plain: plain,
    parseCode: parseCode,
    mintCode: mintCode,
    start: start,
    route: route,
    title: title,
    tabsOf: tabsOf,
    deckTabs: deckTabs,
    currentTab: currentTab,
    selectTab: selectTab,
    wsFor: wsFor,
    isVirtual: function (ws) { return isVirtual(ws) || /^dk-c[A-Z0-9]{12}$/.test(str(ws)); },
    vname: vname,
    loadMetas: loadMetas,
    pending: pending,
    readMeta: readMeta,
    newDeck: newDeck,
    copySection: copySection,
    addCard: addCard,
    share: share,
    revoke: revoke,
    openCode: openCode,
    importCode: importCode,
    addRecord: addRecord,
    paint: paint,
    tabsTail: tabsTail,
    strip: strip,
    esc: esc,
    seatOf: seatOf,
    seatAct: seatAct,
    deckWindow: deckWindow,
    barTitle: barTitle,
    hashCode: hashCode,
    paletteRows: paletteRows,
    get shares() { return D.shares.slice(); },
    get opened() { return D.opened; },
    _D: D,
  };
})(window);
