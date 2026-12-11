// Structs Command — the commander's window (DESIGN §3). The shell only:
// window bar, command strip, rail, section tabs, the deck, the Dossier pane
// host and the status strip.
//
// Direct workspace navigation sits over the existing native renderer routes.
// Legacy room links and shortcuts remain compatible during screen migration.
// A room draws itself (window.CommandRoom) or through its sections
// (window.CommandNative: orders.js, cluster.js, send.js, …).
//
// THE DECK. My decks are the player's own Terminal workspaces: board.html runs
// their cards, framed in `#cmd-deck` as
// `board.html?view=terminal&host=command&ws=<deck>`, so every card keeps its
// own renderer, stylesheet, cadence and pop-out. Rust reads and saves them as
// always. The one Terminal card a room frames (Telemetry, FRAMED below) is a
// workspace named `cmd-…` that Rust never sees: the frame asks for its layout
// through the bridge (frontend/bridge.js) and this page answers.
//
// THE DOSSIER (DESIGN §5). `#dossier-pane` is an empty host. Anything opens one
// through ONE call:
//
//   Command.openDossier(kind, id[, opts])   → true
//     kind  'player' | 'replicant' | 'guild' | 'planet' | 'fleet' | 'struct' |
//           'substation' | 'reactor' | 'provider' | 'agreement' | 'raid' |
//           'order' | 'behaviour' (Command.KINDS); null → read from the id's
//           prefix (Command.kindOf)
//     The pane is shown, named "Dossier · ‹Kind› ‹id›", and handed to
//     `window.Dossier.render(host, kind, id, { where: 'pane' })` when dossier.js
//     is loaded (P1-B); until then Command draws the header alone. Esc closes it.
//   Command.closeDossier()
//   Command.dossier            → { kind, id } while open, else null
//   Command.dossierUrl(kind, id) → 'command.html?view=dossier&kind=…&id=…', the
//     page a popped-out Dossier window loads (this file draws that view too).
//   window event 'command-dossier' { detail: { kind, id, open } } on every change.
//   A framed page (the deck, the palette) opens one by posting
//     { structs: 'command', act: 'dossier', kind, id } to its parent.
//
// Everything a player supplied (names, ids from the chain) reaches the page as
// text, never as markup.
(function () {
  'use strict';
  if (window.Command) return;

  var doc = document;
  function $(id) { return doc.getElementById(id); }
  function el(tag, cls, text) {
    var n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }
  function param(name) {
    var m = new RegExp('[?&]' + name + '=([^&#]*)').exec(location.search || '');
    return m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : null;
  }
  var NBSP_DOT = ' · ';
  // The page the deck and the palette frame. The harness points it at its own copy.
  var DECK_PAGE = doc.documentElement.getAttribute('data-deck-page') || 'board.html';

  // ── Sections: the routes inside the rooms ──────────────────────────────
  // A section is a route (`#/power/market`) and the file that draws it. A room
  // draws its home sections itself; every other section is drawn by its own
  // file (sitrep.js, orders.js, cluster.js, armada.js, send.js, system.js).
  // No section is a deck of Terminal cards (r24 Phase 7 retired them): when its
  // file does not answer, it says `‹Section› not read · Retry`.
  var I = 'img/sui/icon/';
  function sprite(slug) { return 'img/structs/' + slug + '/' + slug + '-struct-base.png'; }
  function tabs(list) { return list.map(function (t) { return { key: t[0], label: t[1] }; }); }
  var SECTIONS = [
    // r24 S1/S4: Sitrep is the Now room's (sitrep.js); its Stream is the Log.
    { key: 'sitrep', label: 'Now', tabs: tabs([['now', 'Now'], ['stream', 'Log']]) },
    { key: 'war', label: 'War', tabs: tabs([['targets', 'Targets'], ['raids', 'Raids'], ['posture', 'Posture'], ['lists', 'Lists']]) },
    { key: 'armada', label: 'Armada', tabs: tabs([['roster', 'Roster'], ['replicate', 'Replicate'], ['behaviours', 'Behaviours']]) },
    { key: 'orders', label: 'Orders', tabs: tabs([['orders', 'Orders'], ['policies', 'Policies']]) },
    { key: 'power', label: 'Power', tabs: tabs([['power', 'Power'], ['market', 'Market'], ['reactors', 'Reactors']]) },
    { key: 'cluster', label: 'Cluster', tabs: tabs([['cluster', 'Cluster']]) },
    // r24 S1: the section once called Ledger is History; its Send is send.js's.
    { key: 'ledger', label: 'History', tabs: tabs([['send', 'Send']]) },
    { key: 'guild', label: 'Guild', tabs: tabs([['members', 'Members'], ['requests', 'Requests'], ['power', 'Power']]) },
    { key: 'lab', label: 'Lab', tabs: tabs([['growth', 'Growth · AARRR'], ['signing', 'Signing diagnostics'], ['health', 'System health'], ['network', 'Network'], ['lookup', 'Data lookup'], ['activity', 'Order & agent activity']]) },
    { key: 'galaxy', label: 'Galaxy', tabs: tabs([['galaxy', 'Galaxy']]) },
  ];
  // system.js draws Health · Signing · Settings; its older doors (`engine`,
  // `notifications`, `log`, …) are its own aliases.
  var SYSTEM = { key: 'system', label: 'System', tabs: tabs([['health', 'Health'], ['signing', 'Signing'], ['settings', 'Settings']]) };
  // The Terminal cards a room frames as they are (Guilds & Galaxy › Telemetry):
  // [card type, params, width] by workspace.
  var FRAMED = { 'cmd-system-telemetry': [['onboarding', {}, 3]] };
  var ALL = SECTIONS.concat([SYSTEM]);
  function sectionOf(key) { for (var i = 0; i < ALL.length; i++) if (ALL[i].key === key) return ALL[i]; return null; }

  // ── r24 S1 · Rooms: Now · Industry · Military · Guilds & Galaxy, then My
  // decks, then System's gear (MODEL option B; boards N1, I1, M1, G1, Y1).
  // The keys are Rust's (needs_you.rs Room), so a row's `room` is its rail
  // badge.
  //
  // A room (r24 Phase 5):
  //   parts   every section whose routes land in it (the rail lights it).
  //   home    the sections the room draws itself, with its own `tabs`
  //           (window.CommandRoom[room key], below); the hash keeps a home
  //           section's key (`#/power/harvest`, `#/war/force`, `#/guild/galaxy`).
  //           A room with no tabs is drawn by its one part (Now = Sitrep,
  //           System = system.js), as before.
  //   start   a home section's first tab, when it is not the room's first.
  //   alias   an old tab key of a home section → the room's tab (the hash is
  //           rewritten: `#/war/lists` → `#/war/rivals`).
  //   moved   an older route → its new place (`armada` → `war/force`; the
  //           retired deck tabs: `war/incidents` → `war/record`); the first
  //           match wins, `section/tab` before `section`. The old route reaches
  //           the room as `via` ({section, tab}).
  //   lead    the room draws its lead (head, Orders band) ABOVE its tabs
  //           (I1, M1, Y1): Command gives it `#cmd-lead`, before `#cmd-tabs`.
  //   bare    the tabs over which the room draws no tab row (N1: Now).
  // Room files only draw: no room file changes these tables at runtime
  // (command.test.mjs checks the sources).
  var ROOMS = [
    { key: 'lab', label: 'Lab', letter: null, parts: ['lab'] },
    { key: 'now', label: 'Now', letter: 'N', icon: I + 'icon-player-indicator.png', parts: ['sitrep'], bare: ['now'] },
    { key: 'industry', label: 'Industry', letter: 'I', icon: I + 'icon-energy.png', parts: ['power', 'orders', 'cluster', 'ledger'], home: ['power'], lead: true,
      tabs: [{ key: 'overview', label: 'Overview' }, { key: 'flow', label: 'Flow' }, { key: 'harvest', label: 'Harvest' }, { key: 'alpha', label: 'Alpha' }, { key: 'power', label: 'Power' }, { key: 'market', label: 'Market' }, { key: 'replicate', label: 'Workforce' }],
      alias: { substations: 'power', infusions: 'power', reactors: 'power', agreements: 'market', workforce: 'replicate' },
      moved: { 'armada/replicate': 'power/replicate', 'ledger/balances': 'power/alpha', 'ledger/history': 'system/signing' } },
    { key: 'military', label: 'Military', letter: 'M', icon: I + 'icon-enemy-indicator.png', parts: ['war', 'armada'], home: ['war'], lead: true,
      tabs: [{ key: 'readiness', label: 'Readiness' }, { key: 'record', label: 'Record' }, { key: 'targets', label: 'Targets' }, { key: 'raids', label: 'Raids' }, { key: 'force', label: 'Force' }, { key: 'replicants', label: 'Replicants' }, { key: 'behaviours', label: 'Behaviours' }, { key: 'structs', label: 'Structs' }, { key: 'groups', label: 'Groups' }, { key: 'hangar', label: 'Hangar' }, { key: 'rivals', label: 'Rivals & allies' }, { key: 'doctrine', label: 'Doctrine' }],
      alias: { lists: 'rivals', posture: 'doctrine', after: 'raids' },
      moved: { armada: 'war/force', 'war/incidents': 'war/record' } },
    { key: 'galaxy', label: 'Guilds & Galaxy', said: 'Guilds and Galaxy', letter: 'G', icon: sprite('orb-shield'), sp: true, parts: ['guild', 'galaxy'], home: ['guild', 'galaxy'], start: { galaxy: 'galaxy' },
      tabs: [{ key: 'yours', label: 'Your guilds' }, { key: 'diplomacy', label: 'Diplomacy' }, { key: 'galaxy', label: 'Galaxy' }, { key: 'telemetry', label: 'Telemetry' }],
      alias: { members: 'yours', requests: 'yours', power: 'yours' },
      moved: { 'system/telemetry': 'galaxy/telemetry', 'guild/chronicle': 'guild/yours', 'guild/command': 'guild/yours',
        'guild/ranks': 'guild/yours', 'guild/treasury': 'guild/yours', 'galaxy/explore': 'galaxy/galaxy', 'galaxy/stats': 'galaxy/galaxy', 'galaxy/contest': 'galaxy/galaxy' } },
  ];
  var SYSTEM_ROOM = { key: 'system', label: 'System', letter: null, icon: sprite('generator'), sp: true, parts: ['system'], lead: true };
  var ALL_ROOMS = ROOMS.concat([SYSTEM_ROOM]);
  // Moves of no room's own: Signing lives in System (r24 5Y).
  var MOVED = { 'ledger/signing': 'system/signing' };
  function roomByKey(key) { for (var i = 0; i < ALL_ROOMS.length; i++) if (ALL_ROOMS[i].key === key) return ALL_ROOMS[i]; return null; }
  /* The room a section sits in. */
  function roomOf(sectionKey) {
    for (var i = 0; i < ALL_ROOMS.length; i++) if (ALL_ROOMS[i].parts.indexOf(sectionKey) >= 0) return ALL_ROOMS[i];
    return roomByKey('now');
  }
  function homeOf(room) { return room.home || room.parts; }
  function roomHasTab(room, key) { return !!room.tabs && room.tabs.some(function (t) { return t.key === key; }); }
  /* Where an older route lands now: [section, tab] or null. */
  function movedTo(sec, tab) {
    var tables = [MOVED].concat(ALL_ROOMS.map(function (r) { return r.moved || {}; }));
    var keys = tab ? [sec + '/' + tab, sec] : [sec];
    for (var k = 0; k < keys.length; k++) {
      for (var i = 0; i < tables.length; i++) {
        var to = tables[i][keys[k]];
        if (to) { var p = to.split('/'); return [p[0], p[1] || null]; }
      }
    }
    return null;
  }
  /* The room's tab a route opens, when the room draws it itself; null when
   * the section draws (a room without tabs, a part that is not home). */
  function roomTab(room, sec, tab) {
    if (!room || !room.tabs || homeOf(room).indexOf(sec) < 0) return null;
    if (tab && roomHasTab(room, tab)) return tab;
    return (room.start && room.start[sec]) || room.tabs[0].key;
  }
  // r24 Phase 7: `?rooms=0` (the old ten-section rail) is gone; a browser that
  // remembered it forgets it.
  try { window.localStorage.removeItem('structs.command.rooms'); } catch (e) { /* nothing kept */ }
  /* The section a room opens on: the last of its home sections visited there
   * (this window), else its first. */
  var lastPart = {};
  function partOf(room) { var p = lastPart[room.key], h = homeOf(room); return p && h.indexOf(p) >= 0 ? p : h[0]; }
  function tabOf(sec, key) {
    for (var i = 0; i < sec.tabs.length; i++) if (sec.tabs[i].key === key) return sec.tabs[i];
    return sec.tabs[0];
  }
  var DECK_PREFIX = 'cmd-';
  function isSectionDeck(ws) { return String(ws || '').indexOf(DECK_PREFIX) === 0; }
  /* A framed card's layout (FRAMED), as the Terminal reads a workspace. */
  function framedLayout(ws) {
    var list = FRAMED[ws];
    if (!list) return null;
    var seen = {};
    return { version: 0, cards: list.map(function (c) {
      var n = (seen[c[0]] = (seen[c[0]] || 0) + 1);
      return { id: c[0] + '-' + n, type: c[0], params: JSON.parse(JSON.stringify(c[1] || {})), w: c[2] || 1 };
    }) };
  }

  // ── Object kinds (DESIGN §5a: 13) ───────────────────────────────────────
  var KINDS = {
    player: 'Player', replicant: 'Replicant', guild: 'Guild', planet: 'Planet', fleet: 'Fleet',
    struct: 'Struct', substation: 'Substation', reactor: 'Reactor', provider: 'Provider',
    agreement: 'Agreement', raid: 'Raid', order: 'Order', behaviour: 'Behaviour',
  };
  var PREFIX_KIND = { 0: 'guild', 1: 'player', 2: 'planet', 3: 'reactor', 4: 'substation', 5: 'struct', 9: 'fleet', 10: 'provider', 11: 'agreement' };
  function kindOf(id) {
    var s = String(id || '');
    if (/^bh-/.test(s)) return 'behaviour';
    var m = /^(\d+)-\d+$/.exec(s);
    return m ? (PREFIX_KIND[Number(m[1])] || null) : null;
  }

  // ── The bridge: framed pages invoke and listen through this window ──────
  var T = null;                    // window.__TAURI__
  var deckFrame = null, paletteFrame = null, paletteHost = null;
  var deckWs = null;               // the workspace the deck shows
  var LAYOUT_KEY = 'structs.command.deck.';
  function store() { try { return window.localStorage; } catch (e) { return null; } }
  function savedLayout(ws) {
    var s = store();
    if (!s) return null;
    try { var l = JSON.parse(s.getItem(LAYOUT_KEY + ws) || 'null'); return l && Array.isArray(l.cards) ? l : null; } catch (e) { return null; }
  }
  function invoke(cmd, args) {
    return T && T.core ? T.core.invoke(cmd, args || {}) : Promise.reject('no bridge');
  }
  /* A framed card's layout and its card windows are answered here; every
   * other call goes to Rust unchanged. Returns a promise. */
  function route(cmd, args) {
    args = args || {};
    var ws = args.workspace != null ? args.workspace : args.name;
    // P6-D: a deck's tab (dk-‹deck›.‹tab›) and a code opened once (decks.js).
    var dk = window.StructsDecks ? window.StructsDecks.route(cmd, args, invoke) : null;
    if (dk) return dk;
    if (cmd === 'terminal_layout_get' && isSectionDeck(ws)) {
      return Promise.resolve(savedLayout(ws) || framedLayout(ws) || { version: 0, cards: [] });
    }
    if (cmd === 'terminal_layout_set' && isSectionDeck(ws)) {
      var l = args.layout || { cards: [] };
      var s = store();
      try { if (s) s.setItem(LAYOUT_KEY + ws, JSON.stringify(l)); } catch (e) { /* this browser keeps no arrangement */ }
      return Promise.resolve(l);
    }
    if (cmd === 'terminal_workspace_activate' && isSectionDeck(ws)) {
      return invoke('terminal_workspaces').catch(function () { return { names: [], active: null }; });
    }
    if ((cmd === 'open_terminal_card') && isSectionDeck(ws)) {
      // A framed card popped out: a card window of its own, made the way a
      // palette pick makes one (Rust appends it to a real workspace).
      var lay = savedLayout(ws) || framedLayout(ws) || { cards: [] };
      var card = lay.cards.filter(function (c) { return c.id === args.cardId; })[0];
      if (!card) return Promise.reject('no card ' + args.cardId);
      return invoke('open_terminal_card_new', { kind: card.type, params: card.params || {} });
    }
    if (cmd === 'open_terminal_workspace' && isSectionDeck(ws)) return Promise.reject('a framed card has no window of its own');
    if (cmd === 'events_listening') {
      frameNames = (args.names || []).slice();
      return announceEvents();
    }
    return invoke(cmd, args);
  }
  var frameNames = [];
  function announceEvents() {
    var own = window.StructsEvents ? window.StructsEvents.names() : [];
    var all = own.concat(frameNames.filter(function (n) { return own.indexOf(n) < 0; }));
    return invoke('events_listening', { names: all }).catch(function () { return null; });
  }

  function sameOrigin(ev) {
    var mine = String(location.origin || '');
    return ev.origin === mine || (mine === 'null' && (ev.origin === 'null' || ev.origin === ''));
  }
  function frameWindows() {
    var out = [];
    if (deckFrame && deckFrame.contentWindow) out.push(deckFrame.contentWindow);
    if (paletteFrame && paletteFrame.contentWindow) out.push(paletteFrame.contentWindow);
    return out;
  }
  function postTo(win, msg) {
    var mine = String(location.origin || '');
    try { win.postMessage(msg, mine === 'null' || !mine ? '*' : mine); } catch (e) { /* frame gone */ }
  }
  var subs = typeof WeakMap === 'function' ? new WeakMap() : null;
  function forward(name, payload) {
    // A framed workspace must not read itself as deleted when
    // another window re-lists the player's workspaces.
    if (name === 'terminal-workspaces' && (isSectionDeck(deckWs) || (window.StructsDecks && window.StructsDecks.isVirtual(deckWs))) && payload && Array.isArray(payload.names)) {   // P6-D: a deck's tab too
      payload = { names: payload.names.concat([deckWs]), active: payload.active };
    }
    return payload;
  }
  function answerFrame(ev) {
    if (!sameOrigin(ev)) return;
    var m = ev.data;
    if (!m || typeof m !== 'object') return;
    var src = ev.source;
    if (frameWindows().indexOf(src) < 0) return;
    if (m.structs === 'bridge' && m.kind === 'invoke') {
      Promise.resolve().then(function () { return route(String(m.cmd), m.args || {}); }).then(function (v) {
        postTo(src, { structs: 'bridge', kind: 'result', id: m.id, ok: true, value: v === undefined ? null : v });
      }, function (e) {
        postTo(src, { structs: 'bridge', kind: 'result', id: m.id, ok: false, error: String((e && e.message) || e) });
      });
      return;
    }
    if (m.structs === 'bridge' && m.kind === 'listen' && window.StructsEvents) {
      var s = subs && subs.get(src);
      if (!s) { s = {}; if (subs) subs.set(src, s); }
      if (s[m.name]) return;
      s[m.name] = true;
      var name = String(m.name);
      window.StructsEvents.listen(name, function (e) {
        postTo(src, { structs: 'bridge', kind: 'event', name: name, payload: forward(name, e && e.payload) });
      });
      return;
    }
    if (m.structs === 'palette' && paletteFrame && src === paletteFrame.contentWindow) {
      if (m.act === 'ready') { paletteReady = true; if (paletteOpen) postTo(src, { structs: 'palette', act: 'open' }); }
      if (m.act === 'close' || m.act === 'ran') closePalette();
      return;
    }
    if (m.structs === 'command') {
      if (m.act === 'dossier') { closePalette(); Command.openDossier(m.kind || null, m.id); }
      else if (m.act === 'key') onKey(m, true);
      else if (m.act === 'palette') togglePalette();
    }
  }

  // ── The palette: the real ⌘K (board.html?view=palette) over the window ──
  var paletteOpen = false, paletteReady = false;
  function ensurePalette() {
    if (paletteHost) return paletteHost;
    paletteHost = el('div', 'cmd-palette hidden');
    paletteFrame = el('iframe', 'cmd-palette-frame');
    paletteFrame.title = 'Command palette';
    paletteFrame.setAttribute('allowtransparency', 'true');
    paletteHost.appendChild(paletteFrame);
    doc.body.appendChild(paletteHost);
    paletteFrame.src = DECK_PAGE + '?view=palette';
    return paletteHost;
  }
  function openPalette() {
    ensurePalette().classList.remove('hidden');
    paletteOpen = true;
    if (paletteReady) postTo(paletteFrame.contentWindow, { structs: 'palette', act: 'open' });
    try { paletteFrame.contentWindow.focus(); } catch (e) { /* still loading */ }
  }
  function closePalette() {
    if (!paletteHost || !paletteOpen) return;
    paletteHost.classList.add('hidden');
    paletteOpen = false;
    if (paletteFrame.contentWindow) postTo(paletteFrame.contentWindow, { structs: 'palette', act: 'close' });
    try { window.focus(); var k = $('cmd-k'); if (k) k.focus(); } catch (e) { /* fine */ }
  }
  function togglePalette() { if (paletteOpen) closePalette(); else openPalette(); }

  // ── State ───────────────────────────────────────────────────────────────
  var state = { section: 'sitrep', tab: null, deck: null, via: null, myDecks: [], dossier: null, me: null, gPending: 0 };
  var HASH_RE = /^#\/?([a-z]+)(?:\/([A-Za-z0-9_-]+))?/;
  function rewrite(sec, tab) {
    var h = '#/' + sec + (tab ? '/' + tab : '');
    // A page whose history refuses it (a file: page) moves the hash instead:
    // its hashchange reads the new place again.
    try { history.replaceState(null, '', h); } catch (e) { location.hash = h; }
    return h;
  }
  /* The older route that landed on this hash, kept until a room draws it: a
   * room still asking its sources at load draws on a later render, and the
   * rewritten hash alone no longer says where the route came from. */
  var landed = null;   // {hash, via}
  function readHash() {
    var m = HASH_RE.exec(location.hash || '');
    if (!m) return;
    state.via = landed && landed.hash === location.hash ? landed.via : null;
    if (m[1] === 'code' && m[2]) { state.deck = 'code:' + m[2]; return; }   // P6-D: a code opened once (⌥↵)
    if (m[1] === 'deck' && m[2]) { state.deck = m[2]; return; }
    var sec = m[1], tab = m[2] || null;
    if (!sectionOf(sec)) return;
    // r24 Phase 5: an older route lands where its place lives now, and a home
    // section's old tab key on the room's tab; the hash says the new place.
    var to = movedTo(sec, tab);
    if (to && sectionOf(to[0])) { state.via = { section: sec, tab: tab }; sec = to[0]; tab = to[1]; landed = { hash: rewrite(sec, tab), via: state.via }; }
    var room = roomOf(sec);
    if (tab && room && room.alias && room.alias[tab] && homeOf(room).indexOf(sec) >= 0 && roomTab(room, sec, tab) !== tab) {
      tab = room.alias[tab];
      rewrite(sec, tab);
    }
    state.section = sec; state.tab = tab; state.deck = null;
  }
  /* What draws the main now: {room, tab} when a room draws itself (its file
   * registered window.CommandRoom[key]), else null. */
  function roomDraw() {
    if (state.deck) return null;
    var room = roomOf(state.section);
    var t = roomTab(room, state.section, state.tab);
    return t && roomNat(room) ? { room: room, tab: t } : null;
  }

  // ── Drawing ─────────────────────────────────────────────────────────────
  // Workspace labels follow the reviewed command layer. Route keys remain the
  // existing native renderer contracts, including older room/deep-link aliases.
  var WORKSPACES = [
    { key: 'now', label: 'Overview', section: 'sitrep', icon: I + 'icon-player-indicator.png' },
    { key: 'armada', label: 'Armada', section: 'war', tab: 'replicants' },
    { key: 'orders', label: 'Orders', section: 'orders' },
    { key: 'energy', label: 'Energy', section: 'power', tab: 'overview', icon: I + 'icon-energy.png' },
    { key: 'guild', label: 'Guild', section: 'guild', tab: 'yours' },
    { key: 'comms', label: 'Comms', window: 'open_chat_window' },
    { key: 'lab', label: 'Lab', section: 'lab', tab: 'growth' },
    { key: 'cluster', label: 'Cluster', section: 'cluster' },
    { key: 'spectator', label: 'Spectator', section: 'war', tab: 'raids' },
    { key: 'analytics', label: 'Analytics', section: 'galaxy', tab: 'galaxy' },
    { key: 'system', label: 'System', section: 'system' },
  ];
  function workspaceOf() {
    if (state.deck) return null;
    var activeTab = state.tab || roomTab(roomOf(state.section), state.section, null);
    if (state.section === 'sitrep') return 'now';
    if (state.section === 'war') return activeTab === 'raids' || activeTab === 'record' ? 'spectator' : 'armada';
    if (state.section === 'armada') return 'armada';
    if (state.section === 'power') return 'energy';
    if (state.section === 'galaxy' || state.section === 'guild') {
      if (activeTab === 'telemetry') return 'lab';
      if (activeTab === 'galaxy') return 'analytics';
      return 'guild';
    }
    if (state.section === 'ledger') return 'system';
    return state.section;
  }
  function workspaceLink(workspace) {
    var a = el('a');
    a.setAttribute('data-workspace', workspace.key);
    if (workspace.section) a.setAttribute('data-room', roomOf(workspace.section).key);
    a.href = workspace.window ? (window.__BOARD_WEB__ ? 'console/index.html#comms' : 'chat.html') : '#/' + workspace.section + (workspace.tab ? '/' + workspace.tab : '');
    if (workspace.icon) {
      var img = el('img'); img.src = workspace.icon; img.alt = ''; a.appendChild(img);
    }
    a.appendChild(doc.createTextNode(workspace.label));
    if (workspace.window) {
      if (window.__BOARD_WEB__) return a;
      a.setAttribute('aria-label', 'Comms, open chat window');
      a.addEventListener('click', function (event) {
        event.preventDefault();
        if (a.getAttribute('aria-busy') === 'true') return;
        a.setAttribute('aria-busy', 'true');
        var status = $('cmd-navigation-feedback');
        if (status) status.textContent = '';
        invoke(workspace.window).catch(function () {
          var feedback = $('cmd-navigation-feedback');
          if (feedback) feedback.textContent = 'Comms could not open. Try again.';
        }).then(function () { a.removeAttribute('aria-busy'); });
      });
    }
    return a;
  }
  function drawRail() {
    var rail = $('cmd-rail');
    rail.innerHTML = '';
    rail.setAttribute('aria-label', 'Workspaces');
    WORKSPACES.filter(function (w) { return w.key !== 'system'; }).forEach(function (w) { rail.appendChild(workspaceLink(w)); });
    rail.appendChild(el('span', 'sep'));
    rail.appendChild(el('span', 'rail-h', 'Decks'));
    state.myDecks.forEach(function (n) {
      var a = el('a', 'sm', window.StructsDecks ? window.StructsDecks.title(n) : n);
      a.href = '#/deck/' + encodeURIComponent(n);
      a.setAttribute('data-deck', n);
      rail.appendChild(a);
    });
    var add = el('a', 'sm', '+ New deck');
    add.href = '#/deck/new';
    add.id = 'cmd-new-deck';
    add.addEventListener('click', function (e) { e.preventDefault(); newDeck(); });
    rail.appendChild(add);
    rail.appendChild(el('span', 'grow'));
    rail.appendChild(el('span', 'sep'));
    rail.appendChild(workspaceLink(WORKSPACES[WORKSPACES.length - 1]));
    var feedback = el('span', 'sm'); feedback.id = 'cmd-navigation-feedback'; feedback.setAttribute('role', 'status'); rail.appendChild(feedback);
    markRail();
    paintNeeds();
  }
  /* Attention counts come from StructsNeeds; only its exact total is shown
   * in workspace navigation until the service supplies workspace scopes. */
  function badge(a, n, said) {
    var old = a.querySelector('.badge');
    if (old) a.removeChild(old);
    if (n > 0) {
      a.appendChild(el('span', 'badge', n));
      a.setAttribute('aria-label', said + ', ' + n + ' waiting');
    } else a.removeAttribute('aria-label');
  }
  function paintNeeds() {
    var N = window.StructsNeeds;
    var count = N ? N.count() : 0;
    // The native feed reports old room totals, not workspace totals. Show its
    // exact aggregate on Overview; never relabel Industry's count as Energy.
    var overview = $('cmd-rail').querySelector('[data-workspace="now"]');
    if (overview) badge(overview, count, 'Overview');
    var k = $('cmd-k');
    if (!k) return;
    var b = k.querySelector('.badge');
    if (b) k.removeChild(b);
    if (count > 0) {
      b = el('span', 'badge', count);
      b.setAttribute('aria-hidden', 'true');
      k.appendChild(b);
    }
    k.setAttribute('aria-label', 'Search or command. Command palette, ' + (count > 0 ? count + ' need you' : 'nothing needs you'));
    if (window.StructsScope && window.StructsScope.isOpen()) window.StructsScope.repaint();
  }
  function markRail() {
    var workspace = workspaceOf();
    Array.prototype.forEach.call($('cmd-rail').querySelectorAll('a'), function (a) {
      var on = state.deck ? a.getAttribute('data-deck') === state.deck : a.getAttribute('data-workspace') === workspace;
      a.classList.toggle('on', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }
  function drawTabs() {
    var bar = $('cmd-tabs');
    var focusedTab = document.activeElement && bar.contains(document.activeElement) && document.activeElement.getAttribute('role') === 'tab'
      ? document.activeElement.getAttribute('data-tab') : null;
    bar.innerHTML = '';
    var list = el('div');
    list.setAttribute('role', 'tablist');
    var sec = state.deck ? null : sectionOf(state.section);
    var rd = roomDraw();
    list.setAttribute('aria-label', state.section === 'power' ? 'Energy' : rd ? (rd.room.said || rd.room.label) : sec ? sec.label : state.deck);
    var tabs = sec ? sec.tabs : [{ key: state.deck, label: state.deck }];
    var current = sec ? tabOf(sec, state.tab).key : state.deck;
    // P6-D: a deck's own tabs (decks.js); + Tab and a section's ⋯ follow them.
    var DK = window.StructsDecks;
    if (!sec && DK) { tabs = DK.deckTabs(state.deck); current = DK.currentTab(state.deck) || tabs[0].key; }
    // P3-O: a native's own tab words (Orders: All 14 · Combat 4 · … · Activity);
    // r24 Phase 5: a room's own tabs (its native may word them: `Readiness 1`).
    var own = natTabs();
    if (rd) {
      tabs = own || rd.room.tabs;
      current = rd.tab;
    } else if (own) {
      tabs = own;
      current = own.some(function (t) { return t.key === state.tab; }) ? state.tab : own[0].key;
    }
    if ((state.section === 'galaxy' || state.section === 'guild') && state.tab === 'telemetry') {
      tabs = [{ key: 'telemetry', label: 'Growth · AARRR' }];
      list.setAttribute('aria-label', 'Lab');
    }
    if (!state.deck) {
      var workspace = workspaceOf();
      var allowed = workspace === 'guild' ? ['yours', 'diplomacy'] : workspace === 'analytics' ? ['galaxy'] :
        workspace === 'spectator' ? ['raids', 'record'] : workspace === 'armada' ? ['replicants', 'behaviours', 'structs', 'groups', 'hangar', 'readiness', 'targets', 'rivals', 'doctrine'] : null;
      if (allowed && rd) tabs = allowed.map(function (key) { return tabs.filter(function (t) { return t.key === key; })[0]; }).filter(Boolean);
      if (workspace === 'armada' && current === 'force') {
        var military = window.CommandRoom && window.CommandRoom.military;
        current = state.via && state.via.section === 'armada' && ['replicants','behaviours','structs','groups','hangar'].indexOf(state.via.tab) >= 0
          ? state.via.tab : military && military.forceView ? military.forceView() : 'replicants';
      }
      var named = WORKSPACES.filter(function (w) { return w.key === workspace; })[0];
      if (named) list.setAttribute('aria-label', named.label);
      tabs = tabs.map(function (t) { return { key:t.key, label: workspace === 'analytics' && t.key === 'galaxy' ? 'Galaxy overview' : workspace === 'spectator' && t.key === 'record' ? 'History' : t.label }; });
    }
    if (!tabs.some(function (tab) { return tab.key === focusedTab; })) focusedTab = null;
    tabs.forEach(function (t) {
      var b = el('button', t.key === current ? 'on' : null, t.label);
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', t.key === current ? 'true' : 'false');
      b.setAttribute('aria-controls', 'cmd-deckhost');
      b.setAttribute('data-tab', t.key);
      b.tabIndex = t.key === (focusedTab || current) ? 0 : -1;
      b.addEventListener('focus', function () {
        Array.prototype.forEach.call(list.querySelectorAll('[role=tab]'), function (tab) { tab.tabIndex = tab === b ? 0 : -1; });
        var bounds = b.getBoundingClientRect(), viewport = list.getBoundingClientRect();
        if (bounds.left < viewport.left) list.scrollLeft += bounds.left - viewport.left - 4;
        else if (bounds.right > viewport.right) list.scrollLeft += bounds.right - viewport.right + 4;
      });
      b.addEventListener('keydown', function (event) {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault(); event.stopPropagation();
          if (!event.repeat) b.click();
          return;
        }
        if (['ArrowLeft','ArrowRight','Home','End'].indexOf(event.key) < 0) return;
        var buttons = Array.prototype.slice.call(list.querySelectorAll('[role=tab]'));
        var index = buttons.indexOf(b), rtl = getComputedStyle(list).direction === 'rtl';
        var step = (event.key === 'ArrowRight' ? 1 : -1) * (rtl ? -1 : 1);
        var next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length-1 : (index+step+buttons.length)%buttons.length;
        event.preventDefault(); event.stopPropagation();
        buttons[next].focus({preventScroll:true});
      });
      if (sec) b.addEventListener('click', function () { location.hash = '#/' + sec.key + '/' + t.key; });
      else if (DK) b.addEventListener('click', function () { DK.selectTab(state.deck, t.key); });   // P6-D
      list.appendChild(b);
    });
    bar.appendChild(list);
    if (focusedTab) { var restore = list.querySelector('[tabindex="0"]'); if (restore) restore.focus({preventScroll:true}); }
    // r24 Phase 5: a room that draws no tab row over this tab (N1: Now).
    var r = sec ? roomOf(sec.key) : null;
    bar.classList.toggle('hidden', !!(r && r.bare && homeOf(r).indexOf(sec.key) >= 0 && r.bare.indexOf(current) >= 0));
    bar.appendChild(el('span', 'grow'));
    if (DK) DK.tabsTail(bar);   // P6-D: a deck's + Tab
    // System holds the one setting this window owns: whether it is the board.
    if (sec && sec.key === 'system') {
      var lab = el('label', 'ckl');
      var box = el('button', 'ck');
      box.type = 'button';
      box.id = 'cmd-layer';
      box.setAttribute('role', 'checkbox');
      box.setAttribute('aria-checked', 'true');
      box.addEventListener('click', function () {
        box.setAttribute('aria-checked', 'false');
        location.href = DECK_PAGE + '?command_layer=0';
      });
      lab.appendChild(box);
      lab.appendChild(el('span', null, 'Command layer'));
      bar.appendChild(lab);
    }
  }
  function title() {
    var key = workspaceOf();
    var sec = WORKSPACES.filter(function (w) { return w.key === key; })[0];
    var words = sec ? sec.label : (window.StructsDecks ? window.StructsDecks.title(state.deck) : state.deck);   // P6-D
    $('cmd-title').textContent = 'Command' + NBSP_DOT + words;
    doc.title = 'Command · ' + words;
  }

  // ── The deck frame ──────────────────────────────────────────────────────
  function wantedWs() {
    return window.StructsDecks ? window.StructsDecks.wsFor(state.deck) : state.deck;   // P6-D: a deck's tab
  }
  function deckUrl(ws) { return DECK_PAGE + '?view=terminal&host=command&ws=' + encodeURIComponent(ws); }

  // ── Sitrep, drawn here (sitrep.js) once its sources answer ──────────────
  // Sitrep · Now and Stream are Command's own cards (B2): Needs you, Since you
  // left, the Stream. If mcp_needs_you / mcp_feed_lines do not answer, it
  // says `Sitrep not read · Retry` (showDown), never the old Terminal cards.
  var sitrep = { live: null, host: null };
  function sitrepNative() { return !state.deck && state.section === 'sitrep' && sitrep.live === true && !!window.Sitrep; }
  function showSitrep() {
    var host = $('cmd-deckhost');
    var sec = sectionOf('sitrep');
    host.setAttribute('aria-label', sec.label + ' · ' + tabOf(sec, state.tab).label);
    if (deckFrame) deckFrame.classList.add('hidden');
    if (!sitrep.host) {
      sitrep.host = el('div', 'cmd-sitrep');
      sitrep.host.id = 'cmd-sitrep';
      host.appendChild(sitrep.host);
    }
    sitrep.host.classList.remove('hidden');
    window.Sitrep.render(sitrep.host, tabOf(sec, state.tab).key, { command: Command });
  }
  function hideSitrep() {
    if (sitrep.host) sitrep.host.classList.add('hidden');
    if (deckFrame) deckFrame.classList.remove('hidden');
  }

  // ── P3-O · native sections: a section that draws itself, as Sitrep does ──
  // A section file registers (load order free; command.html loads it first):
  //   window.CommandNative[sectionKey] = {
  //     ready()                      → Promise<bool>: its sources answer (false:
  //                                    `‹Section› not read · Retry`, natDown)
  //     tabs()                       → [{key, label}] its tab strip (optional)
  //     render(host, tab, {command}) · unmount(host) }
  // Each gets its own host `#cmd-native-‹key›` in the deck's place. orders.js
  // registers 'orders'.
  //
  // r24 Phase 5 · a room that draws itself registers the same shape by its
  // room key, in its own registry (a room key may be a section's: `galaxy`):
  //   window.CommandRoom[roomKey] = { ready(), tabs()?, render(host, tab, ctx), unmount(host) }
  // `tab` is one of the room's tabs (ROOMS above); ctx = {command, lead, via}:
  //   lead  the room's `#cmd-lead` (above the tabs) when the room has one
  //   via   the older route that landed here ({section, tab}), else null
  // Its host is its first home section's (`#cmd-native-power`, `-war`, `-guild`).
  var nat = { live: {}, host: {}, drew: {} };
  function natOf(key) { var R = window.CommandNative; return R && R[key] ? R[key] : null; }
  function roomNat(room) { var R = window.CommandRoom; return room && R && R[room.key] ? R[room.key] : null; }
  /* Who draws the main: a room's native, a section's, or nobody (a deck of
   * yours, or a section whose file is missing: `not read`). */
  function drawer() {
    if (state.deck) return null;
    var rd = roomDraw();
    var rn = rd ? roomNat(rd.room) : null;
    if (rn) return { live: 'room:' + rd.room.key, host: homeOf(rd.room)[0], n: rn, label: rd.room.label, tab: rd.tab, room: rd.room };
    var n = natOf(state.section);
    if (!n) return null;
    var sec = sectionOf(state.section);
    // P4-G: a native that owns only some tabs (`owns(tab)`) draws only those.
    if (n.owns && !n.owns(tabOf(sec, state.tab).key)) return null;
    var room = roomOf(state.section);
    return { live: state.section, host: state.section, n: n, label: sec.label, tab: state.tab, room: room && homeOf(room).indexOf(state.section) >= 0 ? room : null };
  }
  function natLive() {
    var d = drawer();
    return d && nat.live[d.live] === true ? d : null;
  }
  /* Asks a native's ready() once; true while that first answer is pending. */
  function natAsk() {
    var d = drawer();
    if (!d) return false;
    var key = d.live, n = d.n;
    if (nat.live[key] !== undefined) return nat.live[key] === null;
    nat.live[key] = null;
    Promise.resolve().then(function () { return n.ready(); })
      .then(function (ok) { nat.live[key] = !!ok; }, function () { nat.live[key] = false; })
      .then(function () { var now = drawer(); if (now && now.live === key) render(); });
    return true;
  }
  // r24 Phase 5: the lead above the tabs (I1, M1, Y1 draw the Orders band
  // there). Emptied when another room, a deck or a section is drawn.
  var lead = { el: null, room: null };
  function leadFor(room) {
    if (!room || !room.lead) {
      if (lead.el) { lead.el.textContent = ''; lead.el.classList.add('hidden'); }
      lead.room = null;
      return null;
    }
    if (!lead.el) {
      lead.el = el('div', 'col cmd-lead');
      lead.el.id = 'cmd-lead';
      $('cmd-main').insertBefore(lead.el, $('cmd-tabs'));
    }
    if (lead.room !== room.key) { lead.el.textContent = ''; lead.room = room.key; }
    lead.el.classList.remove('hidden');
    return lead.el;
  }
  function natShow() {
    var d = natLive(), key = d ? d.host : null;
    Object.keys(nat.host).forEach(function (k) {
      if (k === key) return;
      nat.host[k].classList.add('hidden');
      var o = nat.drew[k];
      if (o && o.unmount) { try { o.unmount(nat.host[k]); } catch (e) { /* gone */ } }
      delete nat.drew[k];
    });
    if (!d) { leadFor(null); return false; }
    var host = $('cmd-deckhost');
    if (deckFrame) deckFrame.classList.add('hidden');
    if (sitrep.host) sitrep.host.classList.add('hidden');
    if (!nat.host[key]) {
      nat.host[key] = el('div', 'cmd-native');
      nat.host[key].id = 'cmd-native-' + key;
      host.appendChild(nat.host[key]);
    }
    // One host, one drawer at a time.
    var was = nat.drew[key];
    if (was && was !== d.n && was.unmount) { try { was.unmount(nat.host[key]); } catch (e) { /* gone */ } }
    nat.drew[key] = d.n;
    nat.host[key].classList.remove('hidden');
    host.setAttribute('aria-label', d.label);
    d.n.render(nat.host[key], d.tab, { command: Command, lead: leadFor(d.room), via: state.via });
    landed = null;   // the route has been drawn
    return true;
  }
  /* A section never turns into Terminal cards: when its sources do not
   * answer, or its file is not loaded, it says so (`Orders not read · Retry`)
   * in the main's place. */
  var downEl = null;
  function hideDown() { if (downEl) downEl.classList.add('hidden'); }
  function showDown(label, retry) {
    var host = $('cmd-deckhost');
    if (deckFrame) deckFrame.classList.add('hidden');
    if (sitrep.host) sitrep.host.classList.add('hidden');
    if (!downEl) {
      downEl = el('div', 'cmd-native cmd-down');
      downEl.id = 'cmd-down';
      host.appendChild(downEl);
    }
    downEl.textContent = '';
    var p = downEl.appendChild(el('p', 'sm warn'));
    p.tabIndex = -1;
    p.appendChild(el('span', null, label + ' not read')).setAttribute('role', 'alert');
    p.appendChild(doc.createTextNode(' '));
    var b = p.appendChild(el('button', 'lb', 'Retry'));
    b.type = 'button';
    b.setAttribute('aria-label', 'Retry, read ' + label + ' again');
    b.addEventListener('click', retry);
    downEl.classList.remove('hidden');
    host.setAttribute('aria-label', label);
    return true;
  }
  function natDown() {
    var d = drawer();
    if (!d || nat.live[d.live] !== false) return false;
    var key = d.live;
    leadFor(null);
    return showDown(d.label, function () { delete nat.live[key]; render(); });
  }
  function natTabs() {
    var d = natLive();
    var t = d && d.n.tabs ? d.n.tabs() : null;
    return t && t.length ? t : null;
  }

  function showDeck() {
    hideDown();
    if (!natLive()) leadFor(null);   // the lead is a room's only while its native draws
    if (natAsk()) return;            // P3-O: a native section's first answer
    if (natShow()) return;           // P3-O: the section draws itself
    if (natDown()) return;           // its sources did not answer: say so
    if (!state.deck && state.section === 'sitrep' && sitrep.live === false) {
      showDown(sectionOf('sitrep').label, function () { sitrep.live = null; showDeck(); });
      return;
    }
    if (!state.deck && state.section === 'sitrep' && sitrep.live === null && window.Sitrep) {
      // Asked once at boot; the deck waits the moment it takes to answer.
      window.Sitrep.ready().then(function (ok) { sitrep.live = !!ok; showDeck(); });
      return;
    }
    if (sitrepNative()) { showSitrep(); return; }
    if (!state.deck) {
      // r24 Phase 7: no section is a deck; one with nobody to draw it says so.
      var down = sectionOf(state.section);
      showDown(down.label, function () { render(); });
      return;
    }
    hideSitrep();
    if (window.StructsDecks && window.StructsDecks.pending(state.deck)) return;   // P6-D: its tabs are still being read
    var ws = wantedWs();
    var host = $('cmd-deckhost');
    host.setAttribute('aria-label', ws);
    if (!deckFrame) {
      deckFrame = el('iframe', 'cmd-deck');
      deckFrame.id = 'cmd-deck';
      deckFrame.setAttribute('allowtransparency', 'true');
      host.appendChild(deckFrame);
    }
    deckFrame.title = host.getAttribute('aria-label');
    if (deckWs === ws) return;
    var prev = deckWs;
    deckWs = ws;
    // Same document: switch the Terminal's workspace in place (no reload, the
    // grass tail and caches stay warm). Otherwise (first open, or the frame is
    // still loading) load the frame at the workspace.
    var Term = null;
    try { Term = prev && deckFrame.contentWindow && deckFrame.contentWindow.Board && deckFrame.contentWindow.Board.Terminal; } catch (e) { Term = null; }
    if (Term && Term.state && Term.state.layout && typeof Term.switchWorkspace === 'function') {
      Term.switchWorkspace(ws);
    } else {
      deckFrame.src = deckUrl(ws);
    }
  }

  function newDeck() {
    if (window.StructsDecks) { window.StructsDecks.newDeck(); return; }   // P6-D: the New deck Ticket (B13:2a)
    var n = 1, name;
    do { name = 'Deck-' + n; n++; } while (state.myDecks.indexOf(name) >= 0);
    invoke('terminal_layout_set', { workspace: name, layout: { version: 0, cards: [] } }).catch(function () { return null; }).then(function () {
      if (state.myDecks.indexOf(name) < 0) state.myDecks.push(name);
      location.hash = '#/deck/' + encodeURIComponent(name);
    });
  }

  function render() {
    readHash();
    if (!state.deck) lastPart[roomOf(state.section).key] = state.section;
    drawRail();
    drawTabs();
    title();
    showDeck();
    if (window.StructsDecks) { window.StructsDecks.paint(state); drawStatus(); }   // P6-D: deck head, seat, Tickets
    applyContest();
  }

  // ── Command strip: SCOPE ▾, chips, the block clock ──────────────────────
  // r24 S2: ACTING AS left the strip. SCOPE ▾ (scope.js) sits in its place:
  // it filters what the rooms show and never decides who signs (the plan
  // names its signer: signer_for, the Ticket's Signs as). The Comms band's
  // `acting_as` stays for Comms identity only.
  function mountScope() {
    var host = $('cmd-scope-host'), Sc = window.StructsScope;
    if (!host || !Sc) return;
    Sc.mount(host, {
      rows: function () { return window.StructsNeeds ? window.StructsNeeds.rows() : []; },
      get me() { return state.me ? { id: String(state.me.player_id), name: window.StructsRef.playerName(state.me) || String(state.me.player_id) } : null; },
      get replicants() { return state.roster ? Math.max(0, state.roster.length - 1) : null; },
    });
    Sc.on(function () { render(); });
  }
  /* The menu's guilds: each one an identity of yours owns (mcp_held_guilds),
   * then the one your primary serves in (its roster row). */
  function readScopeGuilds() {
    var Sc = window.StructsScope;
    if (!Sc) return Promise.resolve(null);
    return invoke('mcp_held_guilds').catch(function () { return null; }).then(function (d) {
      var list = [];
      var me = state.me;
      if (me && me.guild_id) list.push({ id: String(me.guild_id), name: me.guild_name ? String(me.guild_name) : String(me.guild_id), role: 'member' });
      ((d && d.guilds) || []).forEach(function (g) {
        if (!g || !g.guild_id) return;
        var id = String(g.guild_id);
        var at = list.filter(function (x) { return x.id === id; })[0];
        if (at) { at.role = 'owner'; if (g.name) at.name = String(g.name); } else list.push({ id: id, name: g.name ? String(g.name) : id, role: 'owner' });
      });
      Sc.setGuilds(list);
      return list;
    });
  }
  /* Alert chips, at most three, each opening its object: a live raid on us
   * (red, fill) and Power used 90% or more (amber). Nothing else draws here
   * until its source exists (Needs you, the finished-raid chip: Phase 2). */
  var chips = { raid: null, power: null };
  // ── P6-S · the routing table's Alert column (B14:3) ─────────────────────
  // A chip draws only while its row's Alert is on; a row that fires with
  // Alert on (`notify-route`) leads with its own chip until opened.
  var routes = { rows: null, fired: [] };
  function alertOn(row) { var r = routes.rows && routes.rows[row]; return !r || !r.alert || r.alert.on !== false; }
  function readRoutes() {
    return invoke('mcp_notify_routes').then(function (d) {
      routes.rows = {};
      ((d && d.rows) || []).forEach(function (r) { if (r && r.row) routes.rows[r.row] = r.dests || {}; });
      drawChips();
    }).catch(function () {});
  }
  var ROW_GO = { join_request: ['guild', 'requests'], system_degraded: ['system', 'health'], seat_hold: ['orders'], order_blocked: ['orders'],
    agent_acted: ['orders'], order_acted: ['orders'], signing_failed: ['system', 'signing'], cluster_bounty: ['cluster'], power_used: ['power'], mention_direct: null };
  function onRouteFired(e) {
    var p = e && e.payload;
    if (!p || !p.alert || !p.row || p.row === 'raid_on_us' || p.row === 'power_used') return;   // those two are the live chips
    var conversation = p.row === 'mention_direct' && typeof p.target === 'string' && p.target.startsWith('comms/')
      ? p.target.split('/').slice(0, 3).join('/') : null;
    routes.fired = routes.fired.filter(function (f) {
      return f.row !== p.row || (conversation && f.conversation !== conversation);
    });
    routes.fired.unshift({ row: String(p.row), conversation: conversation, words: String(p.words || p.label || ''), target: p.target ? String(p.target) : null });
    routes.fired = routes.fired.slice(0, 3);
    drawChips();
  }
  function firedChip(f) {
    var go = ROW_GO[f.row];
    if (f.row === 'mention_direct') {
      var route = f.conversation ? f.target : 'comms';
      function dismiss() {
        routes.fired = routes.fired.filter(function (entry) { return entry !== f; });
        drawChips();
      }
      return { key: 'row:' + f.row, cls: '', words: f.error ? 'Retry opening ' + f.words : f.words,
        href: 'console/index.html#' + route,
        open: function () {
          if (f.opening) return;
          f.opening = true;
          invoke('open_console_workspace', { route: route }).then(dismiss, function () {
            f.opening = false; f.error = true; drawChips();
          });
        }, dismiss: dismiss };
    }
    return { key: 'row:' + f.row, cls: '', words: f.words, kind: f.target ? kindOf(f.target) : null, target: f.target,
      open: function () {
        routes.fired = routes.fired.filter(function (x) { return x !== f; });
        if (f.target && kindOf(f.target)) Command.openDossier(kindOf(f.target), f.target);
        else if (go) Command.go(go[0], go[1]);
        drawChips();
      } };
  }
  function drawChips() {
    var host = $('cmd-chips');
    host.innerHTML = '';
    var list = [];
    if (chips.raid && alertOn('raid_on_us')) list.push(chips.raid);   // P6-S
    routes.fired.forEach(function (f) { list.push(firedChip(f)); });   // P6-S
    if (chips.power && alertOn('power_used')) list.push(chips.power);   // P6-S
    list.slice(0, 3).forEach(function (c) {
      var a = el('a', 'pill ' + c.cls);
      a.href = 'javascript:void(0)';
      a.setAttribute('data-chip', c.key);
      a.appendChild(doc.createTextNode(c.words));
      if (c.id) { a.appendChild(doc.createTextNode(NBSP_DOT)); a.appendChild(el('span', 'id', c.id)); }
      if (c.href && window.__BOARD_WEB__) {
        a.href = c.href; a.target = '_blank'; a.rel = 'noopener';
        a.addEventListener('click', function () { setTimeout(c.dismiss, 0); });
      } else {
        a.addEventListener('click', function (e) { e.preventDefault(); if (c.open) c.open(); else Command.openDossier(c.kind, c.target); });
      }
      host.appendChild(a);
    });
  }
  var clock = { height: 0, at: 0 };
  function fmtInt(n) { return Number(n).toLocaleString('en-US'); }
  function hhmm(d) { function p(n) { return (n < 10 ? '0' : '') + n; } return p(d.getHours()) + ':' + p(d.getMinutes()); }
  function paintClock() {
    var c = $('cmd-clock');
    if (!c) return;
    if (!clock.height) {
      c.textContent = 'no block';
      c.removeAttribute('aria-label');
      c.classList.add('warn');
      return;
    }
    var quiet = Date.now() - clock.at > 45000;
    c.classList.toggle('warn', quiet);
    var t = hhmm(new Date());
    c.textContent = 'Block ' + fmtInt(clock.height) + NBSP_DOT + t;
    c.setAttribute('aria-label', 'Block ' + fmtInt(clock.height) + ', ' + t);
    var since = Math.round((Date.now() - clock.at) / 1000);
    c.title = window.StructsUnits ? window.StructsUnits.fmtDuration(since, { empty: 'now' }) + ' since the last block' : '';
  }
  function onBlockFrame(e) {
    var ev = e && e.payload;
    if (!ev || String(ev.category) !== 'block') return;
    var d = ev.detail;
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch (x) { d = null; } }
    var h = d && Number(d.height);
    if (!isFinite(h) || !h) return;
    clock.height = h;
    clock.at = Date.now();
    paintClock();
  }

  // ── Status strip: live counts where a source exists ─────────────────────
  // r24 S3: `Industry 6 running · 1 blocked by power · Military 4 running ·
  // 1 holding · Signing 3 queued · Work 12.4 MH/s · Cluster in sync · Hold ▾`
  // (orders.js draws the rooms' counts; System's Orders are counted in
  // Health, not here). While the machine is Stopped its verdict leads
  // (status.rs, the one verdict): `System stopped · signer link ›`.
  var status = { orders: null, signing: null, hashing: null, verdict: null };
  function verdictSeg(s) {
    var v = status.verdict;
    // Only Stopped: a Degraded machine's fallback carries the work, so it stays
    // in Health and the menu bar (CANON 07:13: N1's strip has no verdict while
    // relay 2 is down; Y1 note 2's calm rule).
    if (!v || v.verdict !== 'stopped' || !v.line) return;
    var a = el('a', 'warn', String(v.line) + ' ');
    a.href = 'javascript:void(0)';
    a.setAttribute('data-status', 'verdict');
    a.appendChild(el('span', 'opn', '›')).setAttribute('aria-hidden', 'true');
    a.setAttribute('aria-label', String(v.line) + ', open System Health');
    a.addEventListener('click', function (e) { e.preventDefault(); Command.go('system', 'health'); });
    s.insertBefore(a, s.firstChild);
  }
  function readVerdict() {
    return invoke('mcp_status').then(function (d) { status.verdict = d || null; drawStatus(); }).catch(function () { return null; });
  }
  // P4-G: `Cluster in sync` (DESIGN §3 status strip) after Hashing, from cluster.js's model.
  function clusterSeg(s) {
    var m = window.Cluster && window.Cluster.state && window.Cluster.state.model;
    if (!m || !m.cluster || !m.cluster.id) return;
    var seg = el('span', null, 'Cluster ' + window.Cluster.chip(m).value);
    seg.setAttribute('data-status', 'cluster');
    s.insertBefore(seg, s.querySelector('.grow'));
  }
  function drawStatus() {
    var s = $('cmd-status');
    s.innerHTML = '';
    if (window.StructsDecks && window.StructsDecks.strip(s, state)) return;   // P6-D: a seat's strip (B13:4b)
    // P3-O: once mcp_orders_status answers, Orders (orders.js) draws the Orders
    // and Signing counts, Resume n and the live Hold ▾ (DESIGN §1 rule 7).
    if (window.Orders && window.Orders.strip(s, status)) { clusterSeg(s); verdictSeg(s); return; }
    if (status.orders != null) s.appendChild(el('span', null, 'Orders ' + status.orders + ' running')).setAttribute('data-status', 'orders');
    if (status.signing != null) s.appendChild(el('span', null, 'Signing ' + status.signing + ' queued')).setAttribute('data-status', 'signing');
    if (status.hashing != null) s.appendChild(el('span', null, 'Work ' + status.hashing)).setAttribute('data-status', 'hashing');
    clusterSeg(s);
    verdictSeg(s);
    s.appendChild(el('span', 'grow'));
    // The one stop control (DESIGN §1.7) arrives with Orders (Phase 3).
    var hold = el('button', 'lb na');
    hold.type = 'button';
    hold.setAttribute('aria-disabled', 'true');
    hold.setAttribute('aria-haspopup', 'menu');
    hold.setAttribute('aria-label', 'Hold, menu');
    hold.appendChild(doc.createTextNode('Hold '));
    hold.appendChild(el('span', 'opn', '▾'));
    s.appendChild(hold);
  }
  function fmtHash(hps) {
    var mh = hps / 1e6;
    return (mh >= 100 ? fmtInt(Math.round(mh)) : mh.toFixed(1)) + ' MH/s';
  }
  function readRoster() {
    return invoke('mcp_roster').then(function (snap) {
      var rows = (snap && snap.rows) || [];
      var me = window.StructsRef.primary(rows);   // a stale primary row (err, old read) never wins
      var first = !state.me && me;
      state.me = me;
      state.roster = rows.filter(function (r) { return r && r.player_id; });
      // Feed lines say "your" for every identity on this roster (§1.6, §2e).
      if (window.StructsFeed) window.StructsFeed.setMe(rows.map(function (r) { return r && r.player_id; }).filter(Boolean));
      if (window.StructsScope) window.StructsScope.repaint();
      if (first) readScopeGuilds();
      var pct = me && Number(me.capacity) > 0 ? Math.round(100 * Number(me.load) / Number(me.capacity)) : null;
      chips.power = pct != null && pct >= 90 ? { key: 'power', cls: 'warn', words: 'Power used ' + pct + '%', kind: 'player', target: me.player_id } : null;
      drawChips();
    }).catch(function () { return null; });
  }
  function readRaids() {
    return invoke('mcp_raids').then(function (d) {
      var live = ((d && d.raids) || []).filter(function (r) { return r && r.live && r.our_side === 'defender'; })[0];
      chips.raid = live ? { key: 'raid', cls: 'fill-them', words: 'Raid on us', id: live.planet_id, kind: 'raid', target: live.planet_id } : null;
      drawChips();
    }).catch(function () {});
  }
  function readStatus() {
    var a = invoke('mcp_tx_snapshot').then(function (d) {
      var q = (d && d.queue) || {};
      status.signing = (q.in_flight ? 1 : 0) + ((q.action_queue || []).length) + ((q.immediate_queue || []).length);
    }).catch(function () {});
    var b = invoke('mcp_work').then(function (d) {
      var sum = ((d && d.pow_stats) || []).reduce(function (t, p) { return t + (Number(p.est_hashrate_hps) || 0); }, 0);
      status.hashing = sum > 0 ? fmtHash(sum) : null;
    }).catch(function () {});
    var c = invoke('mcp_config_bundle').then(function (d) {
      var loops = (d && d.loops) || {};
      status.orders = Object.keys(loops).filter(function (k) { return loops[k] && loops[k].enabled; }).length;
    }).catch(function () {});
    return Promise.all([a, b, c]).then(drawStatus);
  }
  function readDecks() {
    return invoke('terminal_workspaces').then(function (w) {
      state.myDecks = ((w && w.names) || []).filter(function (n) { return !isSectionDeck(n); });
      // P6-D: each deck's title and tabs (decks.js), then the rail and the deck.
      if (window.StructsDecks) return window.StructsDecks.loadMetas(state.myDecks).then(function () { render(); });
      drawRail();
    }).catch(function () {});
  }

  // ── The Dossier pane ────────────────────────────────────────────────────
  /* r24 K3: a keycap in words (Ticket.keycaps: `Cmd` `K`, never ⌘), or the
   * plain word when ticket.js is not loaded. */
  function keycap(key, words) {
    var T2 = window.Ticket;
    if (T2 && typeof T2.keycaps === 'function') { try { return T2.keycaps(key, { d: doc }); } catch (e) { /* the word */ } }
    var k = el('kbd', 'kbd v-key', words);
    return k;
  }
  function kindWord(kind) { return KINDS[kind] || 'Object'; }
  function drawDossierFallback(host, kind, id, where) {
    var head = el('div', 'pnl-h');
    head.appendChild(el('span', 't', 'Dossier'));
    head.appendChild(el('span', 'grow'));
    if (where !== 'window') head.appendChild(keycap('esc', 'Esc'));
    host.appendChild(head);
    var h = el('div', 'dos-h');
    var name = el('h2', 'lbl');
    name.appendChild(doc.createTextNode(kindWord(kind) + NBSP_DOT));
    name.appendChild(el('span', 'id', id));
    h.appendChild(name);
    host.appendChild(h);
  }
  function emitDossier(open) {
    var d = state.dossier;
    try { window.dispatchEvent(new CustomEvent('command-dossier', { detail: { kind: d && d.kind, id: d && d.id, open: open } })); } catch (e) { /* old engine */ }
  }

  // ── Keys (DESIGN §3): ⌘K, G then a letter, Esc ──────────────────────────
  function editable(t) {
    if (!t || !t.tagName) return false;
    var n = t.tagName.toLowerCase();
    return n === 'input' || n === 'textarea' || n === 'select' || t.isContentEditable;
  }
  function onKey(e, fromFrame) {
    var key = String(e.key || '');
    var low = key.toLowerCase();
    if ((e.metaKey || e.ctrlKey) && !e.altKey && low === 'k') {
      if (!fromFrame && e.preventDefault) e.preventDefault();
      togglePalette();
      return;
    }
    // r24: ⇧⌘H pressed in the deck is the strip's Hold all (orders.js owns it here).
    if (fromFrame && (e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && low === 'h') {
      if (window.Orders && window.Orders.toggleAll) { var p = window.Orders.toggleAll(); if (p && p.catch) p.catch(function () { return null; }); }
      return;
    }
    if (key === 'Escape') {
      if (paletteOpen) { closePalette(); return; }
      if (window.StructsScope && window.StructsScope.esc()) return;   // r24 S2: an open SCOPE ▾
      // P2-T: an open Ticket takes Esc itself (it closes the Ticket, not the Dossier).
      if (window.Ticket && window.Ticket.current) return;
      // P3-O: an open Hold ▾ menu takes Esc (focus returns to Hold ▾).
      if (window.Orders && window.Orders.esc()) return;
      if (window.StructsDecks && window.StructsDecks.esc()) return;   // P6-D: an open deck menu
      if (state.dossier) Command.closeDossier();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (!fromFrame && editable(e.target)) return;
    // G then a letter: a room (G N · G I · G M · G G).
    if (state.gPending && Date.now() - state.gPending < 1500) {
      state.gPending = 0;
      var room = ROOMS.filter(function (r) { return r.letter && r.letter.toLowerCase() === low; })[0];
      if (room) Command.goRoom(room.key);
      return;
    }
    if (low === 'g') state.gPending = Date.now();
  }

  // ── Public ──────────────────────────────────────────────────────────────
  var Command = window.Command = {
    WORKSPACES: WORKSPACES,
    workspaceOf: workspaceOf,
    SECTIONS: SECTIONS,
    SYSTEM: SYSTEM,
    ROOMS: ROOMS,
    SYSTEM_ROOM: SYSTEM_ROOM,
    MOVED: MOVED,
    roomOf: function (section) { return roomOf(section).key; },
    /* r24 Phase 5: the room's tab a route opens when the room draws it, else null. */
    roomTab: function (section, tab) { return roomTab(roomOf(section), section, tab || null); },
    KINDS: KINDS,
    kindOf: kindOf,
    FRAMED: FRAMED,
    route: route,
    state: state,
    redrawStatus: function () { drawStatus(); },   // P6-D
    /* A section (`war`, `system/signing`), or a room's key (`industry`):
     * a room opens the section it was last on, or its tab (`military`,
     * `doctrine` → `#/war/doctrine`). */
    go: function (section, tab) {
      if (!sectionOf(section) && roomByKey(section)) {
        if (!tab) { Command.goRoom(section); return; }
        section = partOf(roomByKey(section));
      }
      location.hash = '#/' + section + (tab ? '/' + tab : '');
    },
    goRoom: function (key) {
      var r = roomByKey(key);
      if (!r) return false;
      location.hash = '#/' + partOf(r);
      return true;
    },
    openPalette: openPalette,
    closePalette: closePalette,
    get dossier() { return state.dossier ? { kind: state.dossier.kind, id: state.dossier.id } : null; },
    dossierUrl: function (kind, id) {
      return 'command.html?view=dossier&kind=' + encodeURIComponent(kind || kindOf(id) || '') + '&id=' + encodeURIComponent(id || '');
    },
    openDossier: function (kind, id, opts) {
      id = id == null ? '' : String(id);
      kind = kind || kindOf(id);
      if (!kind || !KINDS[kind]) kind = kindOf(id) || kind;
      var pane = $('dossier-pane');
      if (!pane) return false;
      state.dossier = { kind: kind, id: id };
      pane.classList.remove('hidden');
      pane.setAttribute('data-kind', kind || '');
      pane.setAttribute('data-id', id);
      pane.setAttribute('aria-label', 'Dossier' + NBSP_DOT + kindWord(kind) + ' ' + id);
      pane.innerHTML = '';
      var D = window.Dossier;
      if (D && typeof D.render === 'function') {
        try { D.render(pane, kind, id, Object.assign({ where: 'pane', command: Command }, opts || {})); }
        catch (e) { pane.innerHTML = ''; drawDossierFallback(pane, kind, id, opts && opts.where); }
      } else {
        drawDossierFallback(pane, kind, id, opts && opts.where);
      }
      emitDossier(true);
      return true;
    },
    closeDossier: function () {
      var pane = $('dossier-pane');
      if (!pane || !state.dossier) return;
      if (window.Dossier && typeof window.Dossier.unmount === 'function') { try { window.Dossier.unmount(pane); } catch (e) { /* fine */ } }
      pane.classList.add('hidden');
      pane.innerHTML = '';
      pane.removeAttribute('data-kind');
      pane.removeAttribute('data-id');
      pane.setAttribute('aria-label', 'Dossier');
      emitDossier(false);
      state.dossier = null;
    },
  };

  // ── A popped-out Dossier: command.html?view=dossier&kind=…&id=… ─────────
  function bootDossierView() {
    doc.documentElement.setAttribute('data-view', 'dossier');
    var kind = param('kind'), id = param('id') || '';
    kind = kind && KINDS[kind] ? kind : kindOf(id);
    var win = $('command');
    // The window is the Dossier: its bar, then the pane at full size.
    ['cmd-strip', 'cmd-rail', 'cmd-main', 'cmd-status'].forEach(function (n) { var x = $(n); if (x && x.parentNode) x.parentNode.removeChild(x); });
    var pane = $('dossier-pane');
    win.appendChild(pane);
    $('cmd-title').textContent = 'Dossier' + NBSP_DOT + kindWord(kind) + ' ' + id;
    doc.title = 'Dossier · ' + kindWord(kind) + ' ' + id;
    var body = $('cmd-body');
    if (body && body.parentNode) body.parentNode.removeChild(body);
    Command.openDossier(kind, id, { where: 'window' });
  }

  // ── r24 K4 · the contest switch ─────────────────────────────────────────
  // `[data-ctx="contest"]` parts are in the page only while a contest runs
  // (mcp_contest at load, then contest-changed); with none the layout closes up.
  var contest = { on: null };
  function setContest(p) {
    contest.on = !!(p && p.running);
    applyContest();
  }
  function applyContest() {
    if (contest.on == null || !window.PixelKit) return;
    window.PixelKit.contest(doc.documentElement, contest.on);
  }
  function readContest() {
    return invoke('mcp_contest').then(setContest, function () { return null; });
  }

  // ── Boot ────────────────────────────────────────────────────────────────
  function boot() {
    T = window.__TAURI__ || null;
    if (!T || !T.core) { setTimeout(boot, 150); return; }
    window.addEventListener('message', answerFrame);
    window.addEventListener('keydown', function (e) { onKey(e, false); }, true);
    if (param('view') === 'dossier') { bootDossierView(); return; }
    // P4-P: an appliance window (command.html?view=appliance&kind=power|replicate|cluster).
    if (param('view') === 'appliance' && window.Appliance) {
      if (window.StructsNeeds && window.StructsNeeds.start) window.StructsNeeds.start();
      window.Appliance.page(param('kind') || 'power', { host: $('command') });
      return;
    }
    if (param('view') === 'deck' && window.StructsDecks) window.StructsDecks.deckWindow(param('deck'));   // P6-D: the deck window (B13:1c)
    if (window.StructsDecks) window.StructsDecks.start(Command);   // P6-D
    $('cmd-k').addEventListener('click', function () { togglePalette(); });
    // r24 K3: the ⌘K field's keycap in words (`Cmd K`; `Ctrl K` off a Mac).
    var kcap = $('cmd-k').querySelector('.v-keys, .kbd');
    if (kcap && window.Ticket && window.Ticket.keycaps) kcap.parentNode.replaceChild(window.Ticket.keycaps('⌘K', { d: doc }), kcap);
    // r24 K8: high contrast from the system (prefers-contrast / forced-colors).
    if (window.PixelKit) window.PixelKit.contrast(doc.documentElement);
    // r24 S2: SCOPE ▾ in ACTING AS's old place.
    mountScope();
    // Needs you and the feed: this window owns the one copy; ⌘K reads it.
    if (window.StructsNeeds) window.StructsNeeds.on(paintNeeds);
    if (window.Sitrep) window.Sitrep.ready();
    // P3-O: Orders reads mcp_orders_status, hears orders-changed and owns ⇧⌘H.
    if (window.Orders) window.Orders.start({ command: Command, onChange: drawStatus });
    window.addEventListener('hashchange', render);
    render();
    paintClock();
    drawStatus();
    if (window.StructsEvents) window.StructsEvents.listen('grass-event', onBlockFrame);
    setInterval(paintClock, 5000);
    // A deep link may name an object to open beside the deck: ?dossier=2-4410
    // or ?dossier=raid:2-4410.
    var dl = param('dossier');
    if (dl) { var at = dl.indexOf(':'); Command.openDossier(at > 0 ? dl.slice(0, at) : null, at > 0 ? dl.slice(at + 1) : dl); }
    readRoster(); readRaids(); readStatus(); readDecks(); readVerdict(); readContest();
    // P6-S: the routing table's Alert column and its fired rows (B14:3).
    readRoutes();
    if (window.StructsEvents) {
      window.StructsEvents.listen('notify-route', onRouteFired);
      window.StructsEvents.listen('notify-routes', function () { readRoutes(); });
      // r24 S3: the one verdict (status.rs StatusChanged).
      window.StructsEvents.listen('status-changed', function (e) { var p = e && e.payload; if (p && p.verdict) { status.verdict = p; drawStatus(); } else readVerdict(); });
      // r24 K4: contest parts only while a contest runs (contest.rs ContestChanged).
      window.StructsEvents.listen('contest-changed', function (e) { setContest(e && e.payload); });
    }
    if (window.Cluster) window.Cluster.read().then(drawStatus, function () { return null; });   // P4-G
    setInterval(readRoster, 30000);
    // ── P6-C: Tell ‹room› ▸ needs the guild's room; ACTING AS offers Comms' identity (§7, B12:4) ──
    if (window.StructsPing) {
      window.StructsPing.warm().then(function (r) { if (r) render(); });
      if (window.StructsEvents) window.StructsEvents.listen('matrix::acting_as', function (e) {
        var p = (e && e.payload) || {};
        if (p.from !== 'comms' || !p.player_id || !state.me) return;
        var cur = state.acting || { id: String(state.me.player_id), name: window.StructsRef.playerName(state.me) || String(state.me.player_id) };
        var P = window.StructsPing;
        P.acting.band($('command'), { other: 'Comms', who: { id: String(p.player_id), name: String(p.name || p.player_id) }, current: cur, before: $('cmd-body'),
          onAct: function (who) {
            var primary = String(who.id) === String(state.me.player_id);
            state.acting = primary ? null : who;
            P.actingAs = primary ? null : who;
            P.acting.announce('command', who);
          } });
      });
    }
    setInterval(readRaids, 30000);
    setInterval(readStatus, 15000);
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();
