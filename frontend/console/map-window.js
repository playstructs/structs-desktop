/* Structs Desktop — the map window.
 *
 * A `raid-*` window (and, in a browser, a tab of its own) is the map, edge to
 * edge, with the game's own HUD over it. Nothing stands beside the board.
 *
 *   the map        ../raidview.html, framed (`embed=1&hud=0&win=1`): the real board, the Unit Tile HUD, focus
 *                  brackets, both Action Bars (the owner's bottom left, the raider's mirrored bottom right),
 *                  the raid end banner and every animation are the Map Viewer's own
 *   top            the game's Status Bar: the place (the planet by name, or by its owner where it has none) · the
 *                  window's tools · the planet's readings, and under the place, while a raid is on, the raid.
 *                  Whose the planet is stands in the owner's Player Chunk at the foot of the map (tellSides)
 *   left edge      the ambit rail
 *   over the bar   the game's ticker
 *   drawers        MESSAGES, ROSTER (right edge), LOG (foot), shut until asked for; the Console kit is drawn
 *                  only inside them
 *   bottom left    the move ticket, docked, where the window may sign one (see `maySign`)
 *
 * map-window.html?planet=2-N | fleet=9-N [&label=raid-…] [&warning=<route>] [#struct=5-N]
 *
 * This window shows what other players wrote, so the desktop app lets it read and nothing more
 * (`require_trusted`). What it may do: press the map's own acts (mcp_struct_act), post a message to the place's
 * conversation, and open a Console route.
 */
(function () {
  'use strict';
  const K = window.Kit, CS = window.ConsoleServices;
  const PLANET = /^2-\d{1,9}$/, FLEET = /^9-\d{1,9}$/, PLAYER = /^1-\d{1,9}$/, STRUCT = /^5-\d{1,9}$/;
  const ACTIVE = new Set(['initiated', 'ongoing', 'shieldsVulnerable']);
  const AMBITS = ['space', 'air', 'land', 'water'];
  const q = new URLSearchParams(location.search);
  const web = window.__BOARD_WEB__ === true;
  const kind = FLEET.test(q.get('fleet') || '') ? 'fleet' : 'planet';
  const id = kind === 'fleet' ? q.get('fleet') : PLANET.test(q.get('planet') || '') ? q.get('planet') : '';
  /* The desktop app feeds a map window under the window's own label; a browser tab has none and watches for itself. */
  const feed = !web && /^raid-[A-Za-z0-9_-]{1,60}$/.test(q.get('label') || '') ? q.get('label') : '';
  const picked = STRUCT.test((/^#struct=(.+)$/.exec(location.hash || '') || [])[1] || '') ? /^#struct=(.+)$/.exec(location.hash)[1] : '';
  /* The app's files, from wherever this page is served (the harness page sits one folder up). */
  const ROOT = (() => { try { return new URL('../', document.currentScript.src).href; } catch (e) { return '../'; } })();
  const PAGE = ROOT + 'raidview.html';
  /* A fleet move, a raid and a recall are signed by a window the app trusts. A `raid-*` window is not one
     (`require_trusted` refuses terminal_fleet_where, terminal_fleet_move and the ticket commands there), so the
     move ticket is drawn only where this page is not such a window: the web dashboard's tab. In the app's own
     window the move button asks the Console for the planet's dossier with the ticket open (lab/dossier/<planet>/move). */
  const maySign = web;
  /* The Action Bar: 4 top edge, 80 contents, 8 bottom edge (sui.css). The ticker stands 16px over it. */
  const NARROW = 600;

  const invoke = (command, args) => {
    const core = window.__TAURI__ && window.__TAURI__.core;
    return core ? core.invoke(command, args || {}) : Promise.reject(new Error('Desktop connection unavailable.'));
  };
  const store = {
    get(key) { try { return localStorage.getItem(key); } catch (e) { return null; } },
    set(key, value) { try { if (value == null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch (e) { /* kept for this window only */ } },
  };
  const has = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);
  const words = s => K.up(String(s || '').replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' '));

  /* ── Text size: the Console's own setting, followed live (the drawers are drawn with the kit) ── */
  const TEXT_KEY = 'structs.console.text', TEXT_SIZES = ['small', 'medium', 'large', 'xlarge'];
  function textSize(next) {
    if (next && TEXT_SIZES.includes(next)) store.set(TEXT_KEY, next);
    let v = store.get(TEXT_KEY) || next || 'medium';
    if (!TEXT_SIZES.includes(v)) v = 'medium';
    document.documentElement.dataset.text = v;
    if (next) window.dispatchEvent(new Event('resize'));
    return v;
  }
  textSize();
  window.addEventListener('storage', e => { if (e.key === TEXT_KEY) { textSize(); window.dispatchEvent(new Event('resize')); } });
  window.ConsoleTextSize = v => textSize(v);

  /* ── Small builders: the game's own pieces ───────────────────────────── */
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = String(text); return n; };
  /* A glyph of the game's icon font, at the size the game gives an icon that stands alone. */
  const glyph = (name, ink) => { const i = el('i', 'sui-icon-md icon-' + name + ' mw-ink-' + (ink || 'secondary')); i.setAttribute('aria-hidden', 'true'); return i; };
  /* One of the game's sprite icons. */
  const sprite = (name, small) => { const i = el('i', 'sui-icon' + (small ? ' sui-icon-sm' : '') + ' sui-icon-' + name); i.setAttribute('aria-hidden', 'true'); return i; };
  /* A reading's value as the Status Bar writes it. */
  const val = (text, tone) => el('span', 'sui-text-paragraph' + (tone ? ' sui-text-' + tone : ''), text);
  /* A value with its unit in small type ("412" + "g"), as the game's formatter writes it. */
  function unitVal(text, tone) {
    const m = /^([+-]?[\d.,]+)\s*(.*)$/.exec(String(text)), v = val(m ? m[1] : text, tone);
    if (m && m[2]) v.append(el('small', 'sui-unit', m[2]));
    return v;
  }
  /* The game's Resource (a.sui-resource): icon first, then the value. With an act it is a button. */
  function res(kids, label, act, more) {
    const a = el('a', 'sui-resource'); a.href = 'javascript: void(0)';
    for (const k of kids) if (k) a.append(k);
    if (label) { a.setAttribute('aria-label', label); a.title = label; }
    if (act) { a.setAttribute('role', 'button'); a.addEventListener('click', e => { e.preventDefault(); act(e); }); }
    for (const k of Object.keys(more || {})) a.setAttribute(k, more[k]);
    return a;
  }
  /* One Status Bar cell (.sui-status-bar-panel), themed whole by the relation of whose it is. */
  function cell(key, theme, kids, cls) {
    const c = el('div', 'sui-status-bar-panel sui-theme-' + theme + (cls ? ' ' + cls : ''));
    c.dataset.hud = key;
    for (const k of kids) if (k) c.append(k);
    return c;
  }
  function portrait(attrs, size) {
    const p = K.pp(null, size);
    try {
      if (attrs && window.StructsPfp && window.StructsPfp.fillPortrait) { p.replaceChildren(); p.classList.remove('sx-icon'); window.StructsPfp.fillPortrait(p, attrs, null, ROOT); }
    } catch (e) { p.replaceChildren(K.ic('member')); p.classList.add('sx-icon'); }
    if (!p.childElementCount) { p.classList.add('sx-icon'); p.append(K.ic('member')); }
    return p;
  }

  /* ── The window ──────────────────────────────────────────────────────── */
  const win = document.getElementById('mw');
  const frame = el('iframe'); frame.id = 'mw-map';
  const hud = el('div'); hud.id = 'mw-hud';
  const top = el('div', 'sui-status-bar mw-top'); top.setAttribute('role', 'banner');
  const rail = el('div', 'sui-status-bar-panel mw-rail'); rail.dataset.hud = 'rail'; rail.setAttribute('role', 'navigation'); rail.setAttribute('aria-label', 'Ambits');
  const ticker = el('div', 'hud-ticker hidden'); ticker.id = 'hud-ticker'; ticker.dataset.hud = 'ticker'; ticker.setAttribute('aria-live', 'polite');
  const notice = el('div', 'mw-notice'); notice.setAttribute('role', 'status');
  const root = document.getElementById('sx-root');
  const live = el('div', 'sx-sr'); live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite');
  /* Focus order: the place, the tools, the readings, the rail, the map (its tiles, then its Action Bars). */
  hud.append(top, rail);
  const over = el('div'); over.id = 'mw-over'; over.append(ticker, notice);
  win.insertBefore(hud, root); win.insertBefore(frame, root); win.insertBefore(over, root);
  root.append(live);
  function say(text) { live.textContent = ''; setTimeout(() => { live.textContent = String(text || ''); }, 30); }
  K.say = say;

  /* The way back to the raid warning that opened this window (../raidview-origin.js drives these two by id). */
  const origin = el('button', 'sui-screen-btn sui-mod-secondary hidden', 'BACK TO WARNING'); origin.type = 'button'; origin.id = 'rv-warning-origin';
  const originStatus = el('span', 'sui-text-label sui-text-warning hidden'); originStatus.id = 'rv-warning-status'; originStatus.setAttribute('role', 'status');
  notice.append(origin, originStatus);   /* in the page from the start: that script finds them as it loads */

  /* The game's doubling: the HUD is drawn at 2x from 1152px and 4x from 2304px (main.css; map-window.css). */
  function tier() {
    const m = window.matchMedia ? q => window.matchMedia(q).matches : () => false;
    if (m('only screen and (min-width: 2304px), only screen and (min-height: 2048px)')) return 4;
    if (m('only screen and (min-width: 1152px), only screen and (min-height: 1024px)')) return 2;
    const w = window.innerWidth || 0, h = window.innerHeight || 0;
    return w >= 2304 || h >= 2048 ? 4 : w >= 1152 || h >= 1024 ? 2 : 1;
  }

  /* ── What is known ───────────────────────────────────────────────────── */
  const st = {
    snap: null, reason: '', err: null, reading: true, me: '', meName: '', height: 0, detached: '', feed: null,
    sel: picked || null, armed: null, log: null, logErr: null, logFor: '', logPartial: false, names: {}, raids: null, place: null,
    zoom: 0.5, bands: null, drawer: null, ticket: null, paused: false, narrow: false, wrap: false,
    cards: {}, cardsFor: '', cardsKnown: false, doorError: null,
  };
  let dead = false, reads = 0, timer = null;
  const stops = [];
  const R = () => { try { return frame.contentWindow ? frame.contentWindow.RaidView || null : null; } catch (e) { return null; } };
  const playing = () => { const r = R(); try { return !!(r && ((r._queue && r._queue().length) || (r._playing && r._playing()))); } catch (e) { return false; } };

  /* ── The Console, from here ──────────────────────────────────────────── */
  function refused(error) { st.doorError = error; say(String((error && error.message) || error)); paintNotice(); }
  async function openConsole(route) {
    route = String(route || '').replace(/^#/, '');
    st.doorError = null; paintNotice();
    try {
      if (web) { if (!window.open(ROOT + 'console/index.html' + (route ? '#' + route : ''), '_blank', 'noopener')) throw new Error('The browser blocked the new tab.'); }
      else await invoke('open_console_window', route ? { route } : {});
    } catch (e) { refused(e); }
  }
  const dossier = target => openConsole('lab/dossier/' + encodeURIComponent(String(target)));
  const hideNames = () => store.get('structs.console.hide-names') === '1';
  /* What the kit asks of a shell. Every route is a door into the Console; another place is another map window. */
  window.Shell = {
    solo: true,
    register() {},
    go: hash => openConsole(hash),
    dossier,
    map(target) {
      target = String(target || '');
      if (target === id || !(PLANET.test(target) || FLEET.test(target))) return Promise.resolve();
      if (web) { window.open(ROOT + 'console/map-window.html?' + (PLANET.test(target) ? 'planet=' : 'fleet=') + target, '_blank', 'noopener'); return Promise.resolve(); }
      return invoke('mcp_raid_view_open', PLANET.test(target) ? { planetId: target } : { fleetId: target }).catch(refused);
    },
    talk: () => setDrawer('messages'), objectRoom: () => setDrawer('messages'),
    hideNames,
    named: (name, pid, own) => (!own && pid && pid !== st.me && hideNames() ? String(pid) : String(name || pid || '')),
    ticket: () => Promise.resolve(false),
    textSize, textSizes: TEXT_SIZES, say,
    has: () => false,
  };
  /* A link written as a Console route (`#armada/orders/defend`) opens the Console there. */
  root.addEventListener('click', e => {
    const a = e.target && e.target.closest ? e.target.closest('a[href]') : null, href = a ? a.getAttribute('href') : '';
    if (!a || !/^#[a-z]/.test(href || '')) return;
    e.preventDefault(); openConsole(href);
  });

  /* The services the window reads through. Who is playing comes from the read this window may make (the Console's
     account read is refused here); the portrait for the composer comes with it. */
  const S = Object.create(CS);
  let account = null;
  S.accountContext = () => account || (account = invoke('mcp_inventory', { player: 'primary' }).then(d => {
    const p = d && d.player;
    if (!p || !PLAYER.test(String(p.player_id || ''))) throw new Error('Account unavailable.');
    st.me = p.player_id; st.meName = typeof p.name === 'string' ? p.name.trim() : ''; st.mePfp = p.pfp_attrs || null;
    return { player_id: p.player_id, name: p.name || '', pfp_attrs: p.pfp_attrs || null };
  }).catch(e => { account = null; throw e; }));

  /* ── Whose is whose ──────────────────────────────────────────────────── */
  const mine = pid => !!pid && (pid === st.me || has(st.snap && st.snap.local_owners, pid));
  function nameOf(pid) {
    const s = st.snap || {};
    if (!pid) return '—';
    if (s.local_owners && s.local_owners[pid]) return s.local_owners[pid];
    if (pid === st.me && st.meName) return st.meName;
    /* Another player: their id alone while names are hidden. */
    return window.Shell.named((pid === s.owner && s.owner_name) || (pid === s.raider_id && s.raider_name) || st.names[pid] || pid, pid, pid === st.me);
  }
  /* The guild tag a player's card carries ("[OH] PID #1-61"). */
  function tagOf(pid) {
    const c = pid && st.cards[pid], m = c && /^\[([^\]]{1,24})\]/.exec(String(c.subtitle || ''));
    return m ? m[1] : '';
  }
  /* The theme a panel takes: yours and your guild's are the player theme, anyone else's the enemy theme. Until the
     cards that say who is in which guild have been read, nothing is called hostile. */
  function relation(pid) {
    if (!pid || mine(pid)) return 'player';
    const theirs = tagOf(pid), ours = tagOf(st.me);
    if (theirs && ours && theirs === ours) return 'player';
    return st.cardsKnown ? 'enemy' : 'player';
  }
  function readCards() {
    const s = st.snap, want = s ? [s.planet_id, s.owner, s.raider_id, st.me].filter(Boolean).join(',') : '';
    if (!want || want === st.cardsFor || !S.objectSummaries) return;
    st.cardsFor = want;
    S.objectSummaries(want.split(',')).then(r => {
      if (dead) return;
      for (const c of (r && r.refs) || []) {
        if (!c || !c.id) continue;
        st.cards[c.id] = c;
        /* A planet's card says its own name where the names read has none. */
        if (PLANET.test(c.id) && typeof c.planet_name === 'string' && c.planet_name.trim() && !K.places.name(c.id)) K.places.set(c.id, c.planet_name);
      }
      st.cardsKnown = true; paint();
    }, () => { if (!dead) { st.cardsKnown = true; paint(); } });
  }

  /* ── Reading ─────────────────────────────────────────────────────────── */
  const target = kind === 'fleet' ? { fleetId: id } : { planetId: id };
  const attached = !!feed;
  const label = attached ? feed : (web ? 'board:web-map' : 'board:console-map') + Math.random().toString(36).slice(2, 14).padEnd(12, '0');
  let wasRaid = false;
  function accept(value) {
    value = value || {};
    const s = value.snapshot;
    if (s && s.planet_observed === false) { st.snap = null; st.reason = s.warning || 'Planet observation unavailable.'; }
    else if (s && s.planet_id) {
      if (st.snap && st.snap.planet_id === s.planet_id && (st.snap.fetched_at_ms || 0) > (s.fetched_at_ms || 0)) return;
      if (!Array.isArray(s.structs)) s.structs = [];
      st.snap = s; st.reason = ''; st.detached = '';
      /* The planet's name (kit.js K.places): the snapshot's own, else asked for once; the HUD is painted again when it
         arrives. A planet with no name is called by its owner, whom this observation names. */
      K.places.setOwner(s.planet_id, s.owner, (s.local_owners && s.local_owners[s.owner]) || s.owner_name);
      if (s.planet_name) K.places.set(s.planet_id, s.planet_name);
      else if (!K.places.known(s.planet_id)) K.places.need([s.planet_id]).then(() => { if (!dead) paint(); });
      if (Number(s.height) > st.height) st.height = Number(s.height);
      if (st.sel && !s.structs.some(u => u.id === st.sel)) st.sel = null;
      if (st.logFor !== s.planet_id) readLog();
      /* A raid that has just begun or ended is said once. */
      const raid = ACTIVE.has(s.raid_status);
      if (raid !== wasRaid) { wasRaid = raid; if (raid) say('Raid on ' + K.placeText(s.planet_id)); }
    } else { st.snap = null; st.reason = value.reason || 'No observation yet.'; }
    st.err = null; st.reading = false;
    paint();
    if (st.snap) { readPlace(); readCards(); }
  }
  async function read() {
    const mineRead = ++reads;
    try {
      const value = await (kind === 'fleet' ? S.fleetState(id) : S.raidState(id));
      if (dead || mineRead !== reads) return;
      accept(value);
    } catch (e) {
      if (dead || mineRead !== reads) return;
      st.err = e; st.reading = false; paint();
    }
  }
  function soon() { clearTimeout(timer); timer = setTimeout(read, 1500); }
  async function readLog() {
    const planet = st.snap && st.snap.planet_id;
    if (!planet) return;
    st.logFor = planet; st.log = null; st.logErr = null; paint();
    try {
      const r = await S.raidLog(planet);
      if (dead || st.logFor !== planet) return;
      st.log = Array.isArray(r && r.rows) ? r.rows : []; st.logPartial = !!(r && r.partial);
      learn(r && r.players);
    } catch (e) { if (dead || st.logFor !== planet) return; st.logErr = e; }
    paint();
  }
  /* The planet's own record, for what the map's observation does not carry: whether it is still a place. A planet
     that has been mined out ("complete") holds nothing and no fleet may move to it. Read once per planet; optional. */
  async function planetRecord(planet) {
    if (!S.objectRecords || !PLANET.test(String(planet || ''))) return null;
    const r = await S.objectRecords([planet]), rec = ((r && r.records) || []).find(x => x && x.id === planet);
    if (!rec || rec.absent) return { id: planet, absent: true };
    const p = (rec.record && (rec.record.Planet || rec.record.planet)) || {};
    if (p.name) K.places.set(planet, p.name);
    return { id: planet, status: String(p.status || ''), owner: String(p.owner || ''), minedOut: String(p.status || '').toLowerCase() === 'complete' };
  }
  async function readPlace() {
    const planet = st.snap && st.snap.planet_id;
    if (!planet || (st.place && st.place.id === planet)) return;
    try { const rec = await planetRecord(planet); if (!dead && rec && st.snap && st.snap.planet_id === planet) { st.place = rec; paint(); } } catch (e) { /* the map stands without it */ }
  }
  const minedOut = s => !!(st.place && s && st.place.id === s.planet_id && st.place.minedOut);
  /* Names the log and the raid list know: {pid: {name}}. */
  function learn(players) {
    if (!players || typeof players !== 'object') return;
    for (const pid of Object.keys(players)) { const n = players[pid] && players[pid].name; if (typeof n === 'string' && n.trim()) st.names[pid] = n.trim(); }
  }
  /* The raids the app knows of (live and finished), for this planet's last one. Optional. */
  async function readRaids() {
    try { const r = await S.raids(); if (dead) return; st.raids = Array.isArray(r && r.raids) ? r.raids : []; paint(); }
    catch (e) { if (!dead) st.raids = []; return; }
    const here = st.snap ? st.snap.planet_id : id, ids = new Set();
    for (const x of st.raids) if (x && x.planet_id === here) for (const pid of [x.attacker, x.defender]) if (PLAYER.test(String(pid || '')) && !st.names[pid]) ids.add(pid);
    if (!ids.size || !S.objectSummaries) return;
    try {
      const cards = await S.objectSummaries([...ids].slice(0, 8));
      if (dead) return;
      for (const c of (cards && cards.refs) || []) if (c && ids.has(c.id) && typeof c.title === 'string' && c.title.trim()) st.names[c.id] = c.title.trim();
      paint();
    } catch (e) { /* the ids stand in */ }
  }
  /* The last raid here that has ended. */
  function lastRaid(s) {
    return (st.raids || []).filter(r => r && r.planet_id === s.planet_id && !r.live && r.status).sort((a, b) => (Number(b.updated_ms) || 0) - (Number(a.updated_ms) || 0))[0] || null;
  }

  /* ── The live feed, shared with the frame under one label ────────────── */
  const E = window.__TAURI__ && window.__TAURI__.event;
  function listen(name, fn, into) {
    if (!E || !E.listen) return;
    Promise.resolve(E.listen(name, fn)).then(un => { if (typeof un !== 'function') return; if (dead) un(); else (into || stops).push(un); }).catch(() => {});
  }
  const scoped = name => name + '::' + label;
  function wireFeed() {
    listen(scoped('raid-snapshot'), e => accept(e.payload));
    listen(scoped('raid-delta'), soon);
    listen(scoped('raid-target-moved'), () => { st.detached = ''; soon(); });
    listen(scoped('raid-detached'), e => { st.detached = (e.payload && e.payload.reason) || 'No live location.'; paint(); });
    listen(scoped('raid-block'), e => { const h = Number(e.payload && e.payload.height); if (h > st.height) { st.height = h; if (st.snap && ACTIVE.has(st.snap.raid_status)) paint(); } });
    listen(scoped('raid-log'), e => {
      const rows = e.payload && e.payload.rows;
      learn(e.payload && e.payload.players);
      if (!Array.isArray(rows)) return;
      for (const r of rows) { if (st.log) st.log.unshift(r); const t = tell(r); tick(logIcon(t), logWords(t)); }
      paint();
    });
  }
  let renewing = false;
  async function watch() {
    if (dead || renewing || attached) return;
    renewing = true;
    try {
      const r = await invoke('mcp_raid_view_watch', { ...target, label });
      if (!r || r.ok !== true) throw new Error('Watch acknowledgement unavailable.');
      if (dead) invoke('mcp_raid_view_unwatch', { ...target, label }).catch(() => {});
      else if (st.feed) { st.feed = null; paint(); }
    } catch (e) { if (!dead) { st.feed = e; paint(); } }
    renewing = false;
  }

  /* ── The frame's desktop connection ──────────────────────────────────── */
  /* The framed Map Viewer has no desktop connection of its own (bridge.js): it asks this window to invoke and to
     listen for it, by message. Only the frame this window made is answered, and only the commands the Map Viewer
     really calls with its rails hidden. Nothing that writes to Comms. */
  const FRAME_CMDS = new Set(['events_listening', 'mcp_roster', 'mcp_inventory', 'mcp_raid_state', 'mcp_raid_log', 'mcp_struct_act',
    'mcp_dossier_window', 'mcp_raid_room', 'matrix_state', 'matrix_object_room', 'matrix_object_chatter', 'matrix_timeline',
    'sound_config_get', 'sound_bytes', 'sound_trace']);
  const frameSubs = new Set(), frameStops = [];
  function tell_(msg) {
    const here = String(location.origin || '');
    try { frame.contentWindow.postMessage(msg, here === 'null' || !here ? '*' : here); } catch (e) { /* the frame is gone */ }
  }
  function onMessage(ev) {
    if (dead || !frame.contentWindow || ev.source !== frame.contentWindow) return;
    const here = String(location.origin || '');
    if (!(ev.origin === here || (here === 'null' && (ev.origin === 'null' || ev.origin === '')))) return;
    const m = ev.data;
    if (!m || typeof m !== 'object') return;
    if (m.type === 'rv-select') {
      const next = typeof m.struct === 'string' && STRUCT.test(m.struct) ? m.struct : null;
      st.tile = !next && typeof m.tile === 'string' && m.tile ? m.tile : null;
      if (next !== st.sel) { st.sel = next; paint(); }
      return;
    }
    if (m.type === 'rv-armed') { st.armed = typeof m.struct === 'string' && m.action ? { struct: m.struct, action: String(m.action) } : null; return; }
    /* Where the board stands in the window: each band's first row, for the rail. */
    if (m.type === 'rv-view') {
      st.bands = m.bands && typeof m.bands === 'object' ? { height: Number(m.height) || 0, rows: m.bands } : null;
      const step = Number(m.zoom) === 1 ? 1 : Number(m.zoom) === 0.5 ? 0.5 : st.zoom;
      /* A pan moves only the rail's lights; a change of step repaints the zoom control too. */
      if (step !== st.zoom) { st.zoom = step; paint(); } else paintRail();
      return;
    }
    /* What the map has to say about an act: the ticker carries it. */
    if (m.type === 'rv-note') { if (typeof m.text === 'string' && m.text.trim()) tick(sprite(m.kind === 'sui-mod-destructive' || m.kind === 'sui-mod-warning' ? 'attention' : 'defender-block'), m.text.trim().slice(0, 120)); return; }
    /* A Player Chunk's portrait pressed: that player's dossier. */
    if (m.type === 'rv-dossier') { if (typeof m.player === 'string' && PLAYER.test(m.player)) dossier(m.player); return; }
    /* Escape pressed on the map with nothing of its own to shut. */
    if (m.type === 'rv-esc') { escape(); return; }
    if (m.structs !== 'bridge') return;
    if (m.kind === 'invoke') {
      const command = String(m.cmd || '');
      if (!FRAME_CMDS.has(command)) { tell_({ structs: 'bridge', kind: 'result', id: m.id, ok: false, error: command + ' is not available to an embedded page' }); return; }
      invoke(command, m.args || {}).then(value => {
        tell_({ structs: 'bridge', kind: 'result', id: m.id, ok: true, value: value === undefined ? null : value });
        if (command === 'mcp_struct_act' && !dead) soon();
      }, e => tell_({ structs: 'bridge', kind: 'result', id: m.id, ok: false, error: String((e && e.message) || e) }));
    } else if (m.kind === 'listen') {
      const name = String(m.name || '');
      if (!name || name.length > 120 || frameSubs.has(name)) return;
      frameSubs.add(name);
      listen(name, e => tell_({ structs: 'bridge', kind: 'event', name, payload: e && e.payload }), frameStops);
    }
  }

  /* ── The map's layers ────────────────────────────────────────────────── */
  /* The game lays its map in this order: terrain, ornaments, markers, structs, their HUD, the fog of war, the tile
     selection (MapComponent.renderHTML): the fog covers every marker on the side it hides. The framed Map Viewer
     gives a slot marker z-index 50 and the fog 30, so the art of a slot a planet does not have (an asteroid in
     space, clouds in the air) stood over the fog. The window puts the fog back over the markers, and a folded
     band's strip (which runs through the fog to the window's edge) back over the fog. */
  const LAYERS = { fog: 60, fold: 70 };
  function layMap() {
    let doc = null;
    try { doc = frame.contentDocument; } catch (e) { return; }
    if (!doc || !doc.head || doc.getElementById('mw-layers')) return;
    const css = doc.createElement('style'); css.id = 'mw-layers';
    css.textContent = 'html[data-win] #rv-map .rv-fog { z-index: ' + LAYERS.fog + '; } html[data-win] #rv-map .rv-fold { z-index: ' + LAYERS.fold + '; }';
    doc.head.append(css);
  }

  /* ── The map: zoom, camera, selection ────────────────────────────────── */
  /* Two steps, both pixel-exact: 1 is the game's own size (its doubling), 0.5 half of it. */
  function setZoom(step) {
    st.zoom = step === 1 ? 1 : 0.5;
    const r = R(); try { if (r && r.setZoomStep) r.setZoomStep(st.zoom); } catch (e) { /* the map is not ready */ }
    say(st.zoom === 1 ? 'The game\'s size' : 'Half size'); paint();
  }
  /* Where the Status Bar ends, in the window's own pixels: the map keeps what it shows clear of it. */
  function inset() { try { return Math.max(0, Math.round(top.getBoundingClientRect().bottom)); } catch (e) { return 0; } }
  function toBand(ambit) {
    const r = R(); try { if (r && r.cameraBand) r.cameraBand(ambit, inset()); } catch (e) { /* the map is not ready */ }
    say(K.up(ambit));
  }
  /* The ambits in view: the band's first row is at least half inside the window, under the Status Bar. Until the
     map has said where it stands, the default camera's three (space, air and land at half size). */
  function lit() {
    if (!st.bands) return st.zoom === 1 ? [] : ['space', 'air', 'land'];
    const from = inset(), to = st.bands.height || window.innerHeight || 0;
    return AMBITS.filter(a => { const b = st.bands.rows[a]; if (!b) return false; const mid = Number(b.y) + Number(b.h) / 2; return mid >= from && mid <= to; });
  }
  function select(structId) {
    st.sel = structId;
    const r = R(); try { if (r && r.showStruct) r.showStruct(structId); } catch (e) { /* the frame is not ready */ }
    paint();
  }
  function clearSelection() {
    const r = R(); try { if (r && r.clearSelection) r.clearSelection(); } catch (e) { /* the frame is not ready */ }
    st.sel = null; st.tile = null; st.armed = null; paint();
  }
  function setPaused(on) {
    const r = R(); try { if (r && r.setPaused) r.setPaused(!!on); } catch (e) { /* the map is not ready */ }
    st.paused = !!on; say(st.paused ? 'Map paused' : 'Map resumed'); paint();
  }
  /* How much of the window the HUD covers: the Status Bar's rows and a gap; the Action Bar (92px at the game's
     doubling) and a gap. The map lets its first and last bands be panned clear of them. */
  function tellInsets() {
    const r = R(); if (!r || !r.setInsets) return;
    const t = tier(), topPx = inset();
    try { r.setInsets(topPx > 0 ? topPx + 6 * t : 0, 100 * t); } catch (e) { /* the map is not ready */ }
  }
  /* The two Action Bars and the focus brackets take the theme of whose side they are, and the Player Chunks say who
     stands in them. The owner is always in one: bottom left on your own planet; on someone else's you stand bottom
     left and the owner bottom right, until a fleet is there (then the board's own sides: owner left, raider right).
     `viewer` is given only on a planet that is not yours; each portrait opens its player's dossier. */
  let sidesKey = '';
  const whoSays = (lead, pid) => { const tag = tagOf(pid), own = mine(pid) || pid === st.me; return lead + ': ' + nameOf(pid) + (tag && !(hideNames() && !own) ? ' of ' + tag : '') + '. Opens the dossier'; };
  function tellSides() {
    const s = st.snap; if (!s) return;
    const raider = s.raider_id || visitorOf(s), away = !!s.owner && !!st.me && !mine(s.owner);
    const sides = { def: relation(s.owner), atk: relation(raider),
      viewer: away ? { id: st.me, name: st.meName || '', pfp: st.mePfp || null } : null,
      says: { owner: s.owner ? whoSays('Owner', s.owner) : '', raider: raider ? whoSays('Raider', raider) : '', viewer: away ? whoSays('You', st.me) : '' } };
    const key = JSON.stringify(sides);
    const r = R(); if (!r || !r.setSides) return;
    if (key === sidesKey && r._sidesTold) return;
    try { r.setSides(sides); r._sidesTold = true; sidesKey = key; } catch (e) { /* the map is not ready */ }
  }
  /* Whoever else stands here: the raider, or the owner of a visiting fleet. */
  const visitorOf = s => (s.structs.find(u => u.category === 'fleet' && u.owner !== s.owner) || {}).owner || '';
  /* Escape: an open drawer shuts first, then the selection is cleared. */
  function escape() {
    if (st.ticket) { closeTicket(); return true; }
    if (st.drawer) { const was = st.drawer; setDrawer(null); const b = top.querySelector('[data-door="' + was + '"]'); if (b) b.focus(); return true; }
    if (st.sel || st.tile || st.armed) { clearSelection(); return true; }
    return false;
  }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !e.defaultPrevented && escape()) e.preventDefault(); });

  /* ── The planet's readings ───────────────────────────────────────────── */
  /* The raid's phase and its end, in the app's own words. */
  function shieldOf(s) {
    const r = window.ShieldReadout ? window.ShieldReadout.readout(s.owner_defenses_secure, s.raid_status, s.planetary_shield || 0, s.block_start_raid, st.height || s.height, false) : null;
    if (r && r.state) return r;
    if (s.owner_defenses_secure === true) return { state: 'secure', text: '', warning: false };
    if (s.owner_defenses_secure === false) return { state: ACTIVE.has(s.raid_status) ? 'breached' : 'vulnerable', text: '', warning: true };
    return { state: null, text: '', warning: false };
  }
  /* The owner's Command Ship is the raid gate: on station and online the planet cannot be raided, and nothing is
     said of it (its health is on its tile). It is read only while the gate is open: AWAY, DESTROYED or OFFLINE. */
  function commandOf(s) {
    const c = s.structs.find(u => u.is_command && u.owner === s.owner);
    if (!c) return ['Away', 'warning'];
    if (c.destroyed) return ['Destroyed', 'destructive'];
    if (c.online === false) return ['Offline', 'warning'];
    return null;
  }
  /* The owner's power as the game's HUD writes it (EnergyUsageComponent, NET mode): capacity less load, signed. */
  function netPower(s) {
    const m = /^\s*([\d.,]+)\s*([kKMGT]?)W?\s*\/\s*([\d.,]+)\s*([kKMGT]?)W?\s*$/.exec(String(s.owner_energy == null ? '' : s.owner_energy));
    if (!m) return null;
    const mul = { '': 1, k: 1e3, K: 1e3, M: 1e6, G: 1e9, T: 1e12 }, n = t => Number(String(t).replace(/,/g, ''));
    const net = n(m[3]) * mul[m[4]] - n(m[1]) * mul[m[2]];
    if (!isFinite(net)) return null;
    const mag = Math.abs(net), step = mag >= 1e12 ? [1e12, 'TW'] : mag >= 1e6 ? [1e6, 'MW'] : mag >= 1e3 ? [1e3, 'KW'] : [1, 'W'];
    return { value: (net < 0 ? '-' : '+') + (mag / step[0]).toFixed(2), unit: step[1], over: s.owner_overloaded === true || net < 0 };
  }
  const oreText = n => { const U = window.StructsUnits; return n == null ? '—' : U && U.fmtOre ? U.fmtOre(Number(n)) : K.num(n) + 'g'; };

  /* ── The Status Bar ──────────────────────────────────────────────────── */
  function whereCell(s) {
    const planet = s ? s.planet_id : kind === 'planet' ? id : '', theme = s ? relation(s.owner) : 'player';
    /* The planet by its name; one with none by its owner ("GARY-CARTER'S PLANET"); the id on hover, and alone only
       where the owner is unknown too. Whose it is stands in the owner's Player Chunk, at the foot of the map. */
    const pname = planet ? K.placeText(planet) : '', named = !!(planet && pname !== planet), real = !!(planet && K.places.name(planet));
    const kids = [];
    if (kind === 'fleet') kids.push(res([glyph('fleet-tile'), st.narrow ? null : K.L(s ? 'FLEET' : 'FLEET · IN TRANSIT')], 'Fleet ' + id + '. Opens its dossier', () => dossier(id)));
    if (planet) kids.push(res([glyph('planet'), st.narrow ? null : K.L(named ? K.up(pname) : 'PLANET ' + planet)],
      (real ? 'Planet ' + pname + ' ' : named ? pname + ' ' : 'Planet ') + planet + '. Opens its dossier', () => dossier(planet), { 'data-place': planet, 'data-named': real ? '1' : named ? 'owner' : '' }));
    const state = s ? placeState(s) : null;
    if (state) { const b = K.B(state[0], state[1]); b.classList.add('mw-state'); b.setAttribute('aria-label', 'State: ' + state[0]); kids.push(b); }
    if (s && s.structs.length) kids.push(res([sprite(theme === 'enemy' ? 'enemy-deployed-structs' : 'deployed-structs')], 'Roster', () => setDrawer(st.drawer === 'roster' ? null : 'roster'),
      { 'aria-pressed': String(st.drawer === 'roster'), 'data-door': 'roster' }));
    if (s && canMove(s)) kids.push(maySign
      ? res([glyph('fleet-tile', st.ticket ? 'primary' : 'secondary')], 'Move your fleet here', () => (st.ticket ? closeTicket() : openTicket()), { 'aria-pressed': String(!!st.ticket), 'data-door': 'move' })
      : res([glyph('fleet-tile', 'secondary')], 'Move your fleet here', () => openConsole('lab/dossier/' + encodeURIComponent(s.planet_id) + '/move'), { 'data-door': 'move' }));
    return cell('where', theme, kids, 'status-bar-panel-top-left');
  }
  /* The one state badge of the place, in the app's own words; none while nothing is the matter. During a raid the
     raid's cell carries the phase. */
  function placeState(s) {
    if (minedOut(s)) return ['MINED OUT', 'warning'];
    if (s.raid_status || raidCell(s)) return null;
    if (s.owner_defenses_secure === false) return ['VULNERABLE', 'warning'];
    return null;
  }
  /* Your fleet may be sent to a planet that is not yours and still stands. */
  const canMove = s => kind === 'planet' && !!st.me && !!s.owner && !mine(s.owner) && !minedOut(s);
  function toolsCell(s) {
    const count = unread(), log = Array.isArray(st.log) ? st.log.length : 0, ink = k => (st.drawer === k ? 'primary' : 'secondary');
    const subject = kind === 'fleet' ? id : s ? s.planet_id : id;
    const moving = playing() || st.paused;
    return cell('tools', 'player', [
      res([glyph(st.zoom < 1 ? 'add' : 'subtract')], st.zoom < 1 ? 'Zoom in to the game\'s size' : 'Zoom out to half size', () => setZoom(st.zoom < 1 ? 1 : 0.5), { 'data-zoom': String(st.zoom) }),
      res([glyph('phone', ink('messages')), count ? val(String(count)) : null], 'Messages' + (count ? ': ' + count + ' unread' : ''), () => setDrawer(st.drawer === 'messages' ? null : 'messages'),
        { 'aria-pressed': String(st.drawer === 'messages'), 'data-door': 'messages' }),
      log ? res([glyph('combat-log', ink('log'))], 'Battle log', () => setDrawer(st.drawer === 'log' ? null : 'log'), { 'aria-pressed': String(st.drawer === 'log'), 'data-door': 'log' }) : null,
      subject ? res([glyph('info')], 'Dossier', () => dossier(subject), { 'data-door': 'dossier' }) : null,
      moving ? res([K.L(st.paused ? 'RESUME' : 'PAUSE', 'accent')], st.paused ? 'Resume the map' : 'Pause the map', () => setPaused(!st.paused), { 'aria-pressed': String(st.paused), 'data-door': 'pause' }) : null,
    ]);
  }
  function readingsCell(s) {
    const theme = relation(s.owner), side = theme === 'enemy' ? 'raid_enemy' : 'player', own = mine(s.owner), raid = ACTIVE.has(s.raid_status);
    if (minedOut(s)) return null;
    const sh = shieldOf(s), kids = [];
    if (sh.state) {
      const wrap = el('div', 'planetary-shield-symbol-wrapper'), img = el('img');
      img.src = ROOT + 'img/non_standard_icons/shield_' + sh.state + '_' + side + '.png'; img.alt = sh.state;
      wrap.append(img);
      kids.push(res([wrap, sh.text ? val(sh.text, sh.warning ? 'warning' : null) : null], 'Planetary shield: ' + sh.state + (sh.text ? ' · ' + sh.text : ''), null,
        { 'data-sui-cheatsheet': 'shield-' + sh.state, 'data-sui-mod-placement': 'bottom', 'data-reading': 'shield', 'data-state': sh.state }));
    }
    const gate = commandOf(s);
    if (gate) kids.push(res([glyph('cmd-post', gate[1]), val(K.up(gate[0]), gate[1])], 'Owner\'s Command Ship: ' + gate[0], null, { 'data-sui-cheatsheet': 'icon-cmd-post', 'data-reading': 'command', 'data-state': gate[0].toLowerCase() }));
    kids.push(res([sprite('alpha-ore'), unitVal(oreText(s.stored_ore), raid && relation(s.raider_id) === 'enemy' && theme === 'player' ? 'warning' : null)], 'Alpha Ore: ' + oreText(s.stored_ore), null,
      { 'data-sui-tooltip': 'Alpha Ore', 'data-reading': 'ore' }));
    /* Power is the owner's business: it is read on your own planet only. */
    const p = own ? netPower(s) : null;
    if (p) {
      const net = el('span', 'energy-usage-net sui-text-paragraph' + (p.over ? ' sui-text-warning' : ''));
      net.append(el('span', 'energy-usage-value', p.value), el('small', 'energy-usage-unit', p.unit));
      kids.push(res([sprite(p.over ? 'energy-insufficient' : 'energy'), st.narrow ? null : net], 'Owner power, net: ' + p.value + ' ' + p.unit + (p.over ? ', overloaded' : ''), null,
        { 'data-sui-cheatsheet': p.over ? 'energy-supply-insufficient' : 'energy-supply-sufficient', 'data-reading': 'power' }));
    }
    return cell('readings', theme, kids, 'status-bar-panel-top-right');
  }
  /* Under the place, only while a raid is live, has just ended or is replayed: the raid glyph, the ONE state badge
     (the raid's phase in the app's own words; its result once over), who raids whom, and the raid clock in blocks
     since it armed. It counts up; it is not a deadline. A proof has no partial progress, so none is drawn. */
  function raidCell(s) {
    const live = ACTIVE.has(s.raid_status), last = live ? null : lastRaid(s);
    /* Once over: the raid the observation still names (with the app's record of it where it has one, for the ore);
       else, while its replay plays, the last one on record. */
    const done = live ? null : s.raid_status
      ? (last && last.status === s.raid_status ? Object.assign({}, last, { updated_ms: 0 }) : { status: s.raid_status, attacker: s.raider_id, defender: s.owner, seized_ore: null, updated_ms: 0 })
      : (playing() || st.paused) ? last : null;
    if (!live && !done) return null;
    const who = v => K.up(PLAYER.test(String(v || '')) ? nameOf(v) : String(v || '—'));
    if (live) {
      const ours = mine(s.raider_id), onUs = !ours && mine(s.owner), hostile = !ours && relation(s.raider_id) === 'enemy';
      const tone = ours ? 'primary' : hostile ? 'destructive' : null;
      const kids = [glyph('raid', hostile ? 'destructive' : 'secondary'), badge(words(s.raid_status), ours ? 'default' : 'destructive')];
      if (onUs) {
        if (!st.narrow) kids.push(K.L('RAID ON YOU', 'destructive'));
        kids.push(res([portrait(s.raider_pfp, 24), st.narrow ? null : K.L(who(s.raider_id))], 'Raider: ' + nameOf(s.raider_id) + (tagOf(s.raider_id) ? ' of ' + tagOf(s.raider_id) : '') + '. Opens the dossier', () => dossier(s.raider_id), { 'data-raider': s.raider_id }));
      } else if (!st.narrow) kids.push(K.L(ours ? 'YOUR RAID' : who(s.raider_id) + ' RAIDS ' + who(s.owner), tone));
      const age = Number(s.block_start_raid) > 0 && st.height >= Number(s.block_start_raid) ? st.height - Number(s.block_start_raid) : null;
      if (age != null) kids.push(res([glyph('in-progress'), K.L(K.num(age) + ' BLOCKS', 'primary')], 'Raid clock: ' + age + ' blocks', null, { 'data-sui-tooltip': 'Raid clock', 'data-reading': 'clock' }));
      /* The seat that is hashing sees what its proof must show now: leading zeros, falling as the raid ages. */
      if (ours && age != null && s.owner_defenses_secure === false) {
        const range = Math.max(Number(s.planetary_shield) || 0, 1), zeros = age <= 1 ? 64 : Math.max(1, 64 - Math.floor(Math.log10(age) / Math.log10(range) * 63));
        kids.push(K.L('PROOF'), K.L('DIFFICULTY ' + zeros, 'primary'));
      }
      return cell('raid', onUs ? 'enemy' : 'player', kids);
    }
    const end = K.raidEnd(done.status), us = mine(done.attacker) ? 'attacker' : mine(done.defender) ? 'defender' : done.our_side || '';
    const bad = (us === 'attacker' && end.won === 'defender') || (us === 'defender' && end.won === 'raider');
    const ore = Number(done.seized_ore) || 0, tone = bad ? 'destructive' : 'primary';
    const kids = [glyph('raid', bad ? 'destructive' : 'secondary'), badge(end.result, bad ? 'destructive' : 'default')];
    if (!st.narrow) kids.push(Number(done.updated_ms) > 0 ? K.L('LAST RAID · ' + K.ago(Number(done.updated_ms)) + ' AGO')
      : K.L(who(done.attacker) + ' RAIDED ' + (us === 'defender' && mine(done.defender) ? 'YOU' : who(done.defender)), tone));
    if (ore > 0) kids.push(K.L('ORE TAKEN'), unitVal(oreText(ore), tone));
    return cell('raid', bad ? 'enemy' : 'player', kids);
  }
  function badge(text, mod) { const b = K.B(text, mod); b.classList.add('mw-state'); b.setAttribute('aria-label', 'Raid: ' + text); return b; }

  /* The game's Status Bar: cells pushed to the corners; rows stack with the rims touching, the way the game's bar
     wraps to a second row. Narrow: every cell on its own row from the left. */
  let topKey = '', topSaid = '';
  function paintTop() {
    const s = st.snap;
    const where = whereCell(s), tools = toolsCell(s), readings = s ? readingsCell(s) : null, raid = s ? raidCell(s) : null;
    const said_ = [where, tools, readings, raid].map(c => (c ? c.outerHTML : '')).join('|') + '|' + st.narrow;
    /* What the bar says has changed: it is tried on one row again before it is wrapped. */
    if (said_ !== topSaid) { topSaid = said_; st.wrap = false; }
    const key = said_ + '|' + st.wrap;
    if (key === topKey) return;
    topKey = key;
    const at = document.activeElement, held = at && top.contains(at) ? at.getAttribute('aria-label') : '';
    const line = (left, right) => { const l = el('div', 'mw-line'); const side = c => (Array.isArray(c) ? (() => { const r = el('div', 'mw-row'); for (const x of c) if (x) r.append(x); return r; })() : c); if (left) l.append(side(left)); l.append(el('span', 'mw-gap')); if (right) l.append(side(right)); return l; };
    top.classList.toggle('mw-narrow', st.narrow);
    top.replaceChildren();
    if (st.narrow) {
      top.append(line([where, tools], null));
      if (raid) top.append(line(raid, null));
      if (readings) top.append(line(readings, null));
    } else if (st.wrap) {
      top.append(line(where, readings || tools));
      /* The raid and the tools share the second row while they fit; else the tools take a third, at the right edge. */
      if (st.wrap === 2 && raid && readings) { top.append(line(raid, null)); top.append(line(null, tools)); }
      else if (raid || readings) top.append(line(raid, readings ? tools : null));
    } else {
      top.append(line(where, [tools, readings]));
      if (raid) top.append(line(raid, null));
    }
    if (held) { const again = [...top.querySelectorAll('a, button')].find(n => n.getAttribute('aria-label') === held); if (again) { try { again.focus({ preventScroll: true }); } catch (e) { again.focus(); } } }
    fitTop(key);
  }
  /* A first row too long for the window: the window's own cell drops under the planet's. */
  function fitTop(key) {
    if (st.narrow) return;
    /* Nothing left between a row's two corners: the row is full. */
    const full = l => { const gap = l && l.querySelector('.mw-gap'); return !!gap && l.clientWidth > 0 && gap.getBoundingClientRect().width < 1; };
    const first = top.firstElementChild, second = first && first.nextElementSibling;
    if (!st.wrap && full(first)) { st.wrap = 1; topKey = ''; paintTop(); }
    else if (st.wrap === 1 && second && second.children.length > 2 && full(second)) { st.wrap = 2; topKey = ''; paintTop(); }
  }
  function measure() {
    const w = (window.innerWidth || document.documentElement.clientWidth || 0) / tier(), now = w > 0 && w < NARROW;
    topSaid = ''; topKey = '';
    st.narrow = now; paint();
  }

  /* ── The ambit rail ──────────────────────────────────────────────────── */
  /* The game's Status Bar cell turned on its side (the game has no such piece): the four ambit icons in the game's
     order. An icon is lit while its band is in view; pressing it scrolls the map to that band. Icons
     only: no counts beside them. */
  let railKey = '';
  function paintRail() {
    const s = st.snap, on = lit(), theme = s ? relation(s.owner) : 'player';
    const key = JSON.stringify([on, theme, !!s]);
    if (key === railKey) return;
    railKey = key;
    const at = document.activeElement, held = at && rail.contains(at) ? at.dataset.ambit : '';
    rail.className = 'sui-status-bar-panel mw-rail sui-theme-' + theme;
    rail.hidden = !s;
    rail.replaceChildren(...AMBITS.map(a => {
      const inView = on.includes(a);
      const b = res([sprite(a)], a[0].toUpperCase() + a.slice(1) + '.' + (inView ? ' In view' : ' Scrolls the map here'),
        () => toBand(a), { 'aria-current': String(inView), 'data-ambit': a });
      return b;
    }));
    if (held) { const again = rail.querySelector('[data-ambit="' + held + '"]'); if (again) again.focus(); }
  }

  /* ── The ticker (the game's Ticker.js, .hud-ticker) ──────────────────── */
  /* At most four lines, each an icon and a line of text; a line shows for six seconds and fades for two; lines come
     in half a second apart. The game feeds it ore, Alpha and deployments; here it carries the map's live events. */
  const TICK = { max: 4, show: 6000, fade: 2000, gap: 500 };
  const ticks = { lines: [], queue: [], timer: null };
  function tick(icon, text) {
    text = String(text || '').trim();
    if (!text) return;
    ticks.queue.push({ icon, text });
    while (ticks.queue.length > TICK.max) ticks.queue.shift();
    reveal();
  }
  function reveal() {
    if (ticks.timer !== null || !ticks.queue.length) return;
    const next = ticks.queue.shift(), node = el('div', 'hud-ticker-line');
    while (ticks.lines.length >= TICK.max) drop(ticks.lines[0]);
    if (next.icon) node.append(next.icon);
    node.append(el('span', 'hud-ticker-text', next.text));
    ticker.append(node); ticker.classList.remove('hidden');
    const line = { node, timer: null };
    ticks.lines.push(line);
    line.timer = setTimeout(() => { node.classList.add('sui-mod-hidden'); line.timer = setTimeout(() => drop(line), TICK.fade); }, TICK.show);
    ticks.timer = setTimeout(() => { ticks.timer = null; reveal(); }, TICK.gap);
  }
  function drop(line) {
    if (line.timer !== null) { clearTimeout(line.timer); line.timer = null; }
    line.node.remove();
    ticks.lines = ticks.lines.filter(l => l !== line);
    if (!ticks.lines.length) ticker.classList.add('hidden');
  }

  /* ── The battle log, in words ────────────────────────────────────────── */
  const typeName = u => u.type_name || (((st.snap || {}).struct_types || {})[String(u.type_id)] || {}).class_name || '';
  const full = u => (typeName(u) ? K.structName(typeName(u)) : u.id);
  /* The chain's own short name of a struct's class: the one name it has on the HUD. */
  const abbr = u => ((((st.snap || {}).struct_types || {})[String(u.type_id)] || {}).class_abbreviation) || typeName(u) || u.id;
  /* A struct as the log names it: by its type, whole ("PLANETARY DEFENSE CANNON"). The app writes "Tank 5-88" or a
     bare "5-88"; the type comes from the words, else from the struct on the map. The id is said only where nothing
     else is known of it. */
  function structWord(label) {
    const m = /^(.*?)\s*(5-\d{1,9})?$/.exec(String(label == null ? '' : label).trim()) || [], sid = m[2] || '';
    const u = sid ? ((st.snap || {}).structs || []).find(x => x.id === sid) : null;
    const type = (m[1] || '').trim() || (u ? typeName(u) : '');
    return type ? K.structName(type.replace(/([a-z])([A-Z])/g, '$1 $2')) : sid ? 'STRUCT ' + sid : '—';
  }
  /* A planet by its name, else by its owner ("LORRAINE-HAMILTON'S PLANET"); its id only where neither is known. */
  function placeWord(pid) { const t = K.placeText(pid); return t && t !== pid ? K.up(t) : 'PLANET ' + pid; }
  /* A struct's status flags as its state: "materialized, built, online" → BUILT · ONLINE. */
  function stateWords(flags) {
    const f = new Set(String(flags || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean));
    if (f.has('destroyed')) return ['DESTROYED'];
    if (!f.size || f.has('none')) return ['NONE'];
    const out = [f.has('built') ? 'BUILT' : 'BUILDING'];
    if (f.has('built')) out.push(f.has('online') ? 'ONLINE' : 'OFFLINE');
    for (const k of ['stored', 'hidden', 'locked']) if (f.has(k)) out.push(K.up(k));
    return out;
  }
  /* One volley: "A → B (weapon), N dmg[ over N shots][, X blocked for Y][, N evaded][, countered for N][ — DESTROYED X, Y]". */
  function attackWords(raw) {
    const m = /^(.+?) → (.+?)(?: \(([^)]*)\))?, (\d+) dmg(.*)$/.exec(raw);
    if (!m) return null;
    let rest = m[5], gone = [];
    const cut = /(?: — |, | )DESTROYED /.exec(rest);
    if (cut) { gone = rest.slice(cut.index + cut[0].length).split(', ').filter(Boolean); rest = rest.slice(0, cut.index); }
    const side = x => (/^\d+ targets$/.test(x) ? K.up(x) : structWord(x));
    const parts = [side(m[1]) + ' → ' + side(m[2])];
    if (m[3]) parts.push(words(m[3]));
    parts.push(m[4] + ' DMG');
    for (const seg of rest.replace(/^[\s,]+/, '').split(', ').map(x => x.trim()).filter(Boolean)) {
      let x;
      if ((x = /^over (\d+) shots$/.exec(seg))) parts.push(x[1] + ' SHOTS');
      else if ((x = /^(.+) blocked for (.+)$/.exec(seg))) parts.push(structWord(x[1]) + ' BLOCKED FOR ' + structWord(x[2]));
      else if ((x = /^(\d+) (blocked|evaded)$/.exec(seg))) parts.push(x[1] + ' ' + K.up(x[2]));
      else if ((x = /^(.+) blocked$/.exec(seg))) parts.push(structWord(x[1]) + ' BLOCKED');
      else if ((x = /^countered for (\d+)$/.exec(seg))) parts.push('COUNTERED ' + x[1]);
      else parts.push(K.up(seg));
    }
    for (const g of gone) parts.push(structWord(g) + ' DESTROYED');
    return { parts, destroyed: gone.length > 0, countered: /countered for/.test(rest), blocked: /blocked/.test(rest) };
  }
  /* One log row as state: who did it by name, structs by type, the planet by name, every word in capitals and the
     pieces set apart by " · ". The icon is the row's KIND; the alert icon stands only on what is hostile or wrong
     (a raid on our side, a shield that fell, a planet that became raidable). The line as the app wrote it, ids and
     all, is kept for the title. {who, parts, icon: [family, name], alert, tone, title} */
  function tell(r) {
    const s = st.snap || { structs: [] }, raw = String(r.detail == null ? '' : r.detail), c = String(r.category || '');
    const name = r.actor ? nameOf(r.actor) : '', by = name && name !== '—' ? K.up(name) : '';
    const out = { who: by, parts: null, icon: null, alert: false, tone: null, title: ((r.actor ? r.actor + ' · ' : '') + raw).slice(0, 400) };
    let m;
    if (c === 'struct_attack') {
      const a = attackWords(raw);
      if (a) { out.parts = a.parts; out.icon = ['sprite', a.destroyed ? 'destroyed' : a.countered ? 'counter-attack' : a.blocked ? 'defender-block' : 'attacker']; if (a.destroyed) { out.alert = true; out.tone = 'destructive'; } }
      else out.icon = ['sprite', 'attacker'];
    } else if (c === 'raid_status' && (m = /^raid (\w+)(?: by fleet (\S+))?(?: — seized ([\d.,]+) ore)?/.exec(raw))) {
      const end = K.raidEnd(m[1]), ours = mine(r.actor), home = relation(s.owner) === 'player';
      /* Hostile: someone else's raid on a planet of our side, unless it was beaten off; or our own raid, lost. */
      const bad = ours ? end.won === 'defender' : home && end.won !== 'defender';
      out.who = by || 'FLEET';
      out.parts = ['RAID ON ' + (mine(s.owner) && !ours ? 'YOU' : K.up(nameOf(s.owner))), end.result, end.cause || null, m[3] ? m[3] + ' ORE' : null];
      out.icon = bad ? ['sprite', 'attention'] : ['glyph', 'raid']; out.alert = bad; out.tone = bad ? 'destructive' : null;
    } else if (c === 'fleet_arrive' || c === 'fleet_depart') {
      out.parts = [c === 'fleet_arrive' ? 'FLEET ARRIVED' : 'FLEET LEFT']; out.icon = ['glyph', c === 'fleet_arrive' ? 'incoming' : 'outgoing'];
    } else if (c === 'shield_change') {
      out.who = '';
      if ((m = /^shield (\d+) → (\d+)(?: \(([+-]\d+)\))?$/.exec(raw))) {
        const down = Number(m[2]) < Number(m[1]);
        out.parts = ['SHIELD ' + m[1] + ' → ' + m[2], m[3] || null];
        out.icon = down ? ['sprite', 'attention'] : ['glyph', 'planetary-shield']; out.alert = down; out.tone = down ? 'warning' : null;
      } else { out.parts = [(m = /^shield now (\d+)$/.exec(raw)) ? 'SHIELD ' + m[1] : 'SHIELD CHANGED']; out.icon = ['glyph', 'planetary-shield']; }
    } else if (c === 'block_raid_start') {
      const open = /became raidable/.test(raw), shut = /no longer raidable/.test(raw);
      out.who = '';
      out.parts = [placeWord(s.planet_id || id), open ? 'RAIDABLE' : shut ? 'NOT RAIDABLE' : 'RAID WINDOW CHANGED'];
      out.icon = open ? ['sprite', 'attention'] : ['glyph', 'planetary-shield']; out.alert = open; out.tone = open ? 'warning' : null;
    } else if (c === 'struct_health' && (m = /^(\S+) health (?:(\d+) → )?(\d+|changed)$/.exec(raw))) {
      const down = m[2] != null && Number(m[3]) < Number(m[2]);
      out.parts = [structWord(m[1]), 'HEALTH ' + (m[2] != null ? m[2] + ' → ' : '') + K.up(m[3])];
      out.icon = down ? ['glyph', 'dmg'] : null;
    } else if (c === 'struct_status' && (m = /^(\S+) (?:(.+) → )?(.+)$/.exec(raw))) {
      if (m[3] === 'status changed') out.parts = [structWord(m[1]), 'STATUS CHANGED'];
      else {
        const now = stateWords(m[3]), was = m[2] ? stateWords(m[2]) : [];
        const dead_ = now[0] === 'DESTROYED', lost = !dead_ && was.includes('ONLINE') && now.includes('OFFLINE');
        out.parts = [structWord(m[1])].concat(now);
        out.icon = dead_ ? ['sprite', 'destroyed'] : lost ? ['glyph', 'unpowered'] : now.includes('ONLINE') ? ['glyph', 'okay'] : now.includes('BUILT') ? ['glyph', 'deploy'] : now[0] === 'BUILDING' ? ['glyph', 'in-progress'] : null;
        out.alert = dead_ || lost; out.tone = dead_ ? 'destructive' : lost ? 'warning' : null;
      }
    } else if (c === 'struct_defense_add' && (m = /^(\S+) now defends (\S+)$/.exec(raw))) {
      out.parts = [structWord(m[1]) + ' GUARDS ' + structWord(m[2])]; out.icon = ['sprite', 'defending'];
    } else if (c === 'struct_defense_remove' && (m = /^(\S+) stopped defending (\S+)$/.exec(raw))) {
      out.parts = [structWord(m[1]) + ' NO LONGER GUARDS ' + structWord(m[2])]; out.icon = ['sprite', 'defended'];
    } else if (c === 'struct_move' && (m = /^(\S+) moved to (\S*) slot (\S*) on (\S*)$/.exec(raw))) {
      const there = PLANET.test(m[4]) && m[4] !== s.planet_id ? placeWord(m[4]) : null;
      out.parts = [structWord(m[1]), 'MOVED', (m[2] ? K.up(m[2]) + ' ' : '') + (m[3] ? 'SLOT ' + m[3] : '') || null, there]; out.icon = ['glyph', 'move'];
    } else if (c === 'struct_block_build_start' && (m = /^(\S+) build started$/.exec(raw))) {
      out.parts = [structWord(m[1]), 'BUILD STARTED']; out.icon = ['glyph', 'deploy'];
    } else if ((c === 'struct_block_ore_mine_start' || c === 'struct_block_ore_refine_start') && (m = /^(\S+) (mining|refining) started$/.exec(raw))) {
      /* Since the ore clock moved to the planet the row names the planet; an older one names the rig. */
      out.who = '';
      out.parts = [PLANET.test(m[1]) ? placeWord(m[1]) : structWord(m[1]), K.up(m[2]) + ' STARTED']; out.icon = ['glyph', m[2] === 'mining' ? 'mine' : 'refine'];
    }
    /* A row this window has no words for is said by its kind alone (its detail may be a bare payload). */
    if (!out.parts) out.parts = [words(c) || 'EVENT'];
    out.parts = out.parts.filter(Boolean);
    return out;
  }
  const logWords = t => (t.who ? t.who + ' · ' : '') + t.parts.join(' · ');
  /* The icon of a row's kind: one of the game's reaction sprites, or a glyph of its icon font. Never read out. */
  function logIcon(t) {
    if (!t.icon) return null;
    const i = t.icon[0] === 'sprite' ? sprite(t.icon[1], true) : K.ic(t.icon[1]);
    if (t.icon[0] !== 'sprite' && t.tone) i.classList.add('sui-text-' + t.tone);
    i.setAttribute('aria-hidden', 'true');
    return i;
  }
  /* When a row happened, for folding repeats: its date and clock, as the app writes them (UTC). */
  function rowAt(r) { const t = Date.parse(String(r.date || '') + 'T' + String(r.time || '') + 'Z'); return isFinite(t) ? t : null; }
  /* The same words within a minute and a half are one event said more than once: one row, counted. */
  const FOLD_MS = 90000;
  function folded(rows) {
    const out = [], last = new Map();
    for (const r of rows) {
      const t = tell(r), key = String(r.category || '') + '|' + logWords(t), at = rowAt(r), g = last.get(key);
      if (g && at != null && g.at != null && Math.abs(g.at - at) <= FOLD_MS) { g.n++; continue; }
      const n = { r, t, n: 1, at };
      out.push(n); last.set(key, n);
    }
    return out;
  }

  /* ── Messages about this place ───────────────────────────────────────── */
  /* The same reads and the same two writes the window has always made: the place's own conversation once it is
     joined (matrix_timeline), every mention of the place until then (matrix_object_chatter); speaking joins it
     (matrix_object_room_create) and posts one line (matrix_send). Nothing else is written from here. */
  const C = window.StructsComms, EV = window.StructsEvents;
  const SEEN_KEY = 'structs.map-window.seen.' + (id || 'none');
  const msg = { rows: [], room: null, guild: null, connected: false, known: false, error: null, loading: false, again: false, sending: false, sendError: null, draft: '', seen: store.get(SEEN_KEY) || '' };
  const sessionKey = () => { const p = C && C.primary(); return p ? p.key : undefined; };
  const inRoom = () => !!(msg.room && msg.room.room_id && msg.room.joined);
  const reachable = () => !!(msg.room && (msg.room.joined || msg.room.room_id || msg.room.can_create));
  const said = () => msg.rows.filter(h => h && h.message && (h.message.kind || 'text') !== 'event');
  function unread() {
    const rows = said(), at = msg.seen ? rows.findIndex(h => h.message.event_id === msg.seen) : -1;
    return rows.slice(at + 1).filter(h => !h.message.self).length;
  }
  function markSeen() {
    const rows = said(), last = rows.length ? rows[rows.length - 1].message.event_id : '';
    if (last && last !== msg.seen) { msg.seen = last; store.set(SEEN_KEY, last); }
  }
  /* Does this text name THIS place, and not one whose id merely starts the same way (2-1 inside 2-15361)? */
  function mentions(text, target_) {
    text = String(text || '');
    for (let at = text.indexOf(target_); at !== -1; at = text.indexOf(target_, at + 1)) {
      const before = at === 0 ? '' : text[at - 1], after = text[at + target_.length] || '';
      if (!/[0-9A-Za-z-]/.test(before) && !/[0-9A-Za-z-]/.test(after)) return true;
    }
    return false;
  }
  async function resolveRoom() {
    try { msg.room = (await invoke('matrix_object_room', { objectId: id, guildId: sessionKey() })) || null; }
    catch (e) { msg.room = null; }
  }
  async function loadChat() {
    if (!id) return;
    if (C && C.known() && !C.signedIn()) { msg.connected = false; msg.error = null; msg.known = true; return paint(); }
    if (msg.loading) { msg.again = true; return; }
    msg.loading = true;
    const room = inRoom() ? msg.room : null, key = sessionKey(), guild = room ? room.guild_id || msg.guild || key : key;
    try {
      if (room) {
        const r = await invoke('matrix_timeline', { guildId: guild, roomId: room.room_id, limit: 40 });
        msg.rows = ((r && r.messages) || []).map(m => ({ message: m, room_id: room.room_id }));
        msg.guild = guild; msg.connected = true;
      } else {
        const r = await invoke('matrix_object_chatter', { objectId: id, guildId: guild });
        msg.guild = (r && r.guild_id) || null; msg.connected = !!(r && r.connected);
        msg.rows = Array.isArray(r && r.hits) ? r.hits : [];
      }
      msg.error = null;
    } catch (e) {
      /* A lost membership falls back to the mentions; a failed search is said as one. */
      if (room) { msg.room = null; msg.again = true; } else { msg.rows = []; msg.error = e; }
    }
    msg.loading = false; msg.known = true;
    if (msg.again) { msg.again = false; return loadChat(); }
    paint();
  }
  const canSend = () => msg.connected && reachable() && (!C || C.can('send'));
  async function send() {
    let text = msg.draft.trim();
    if (msg.sending || !text || !canSend()) return;
    /* A leading slash means what it means in Messages: `//` is a literal slash, `/me` an emote; any other command is not a message. */
    let msgtype = null;
    if (text.startsWith('//')) text = text.slice(1);
    else if (text[0] === '/') {
      const emote = /^\/me\s+([\s\S]+)$/.exec(text);
      if (!emote) { msg.sendError = new Error('A command is not a message.'); return paint(); }
      text = emote[1]; msgtype = 'm.emote';
    }
    const room = msg.room, guild = room.guild_id || msg.guild || sessionKey(), sent = msg.draft;
    msg.sending = true; msg.sendError = null; paint();
    try {
      let roomId = room.room_id;
      if (!inRoom()) {
        const got = await invoke('matrix_object_room_create', { objectId: id, guildId: guild });
        if (!got || !got.room_id) throw new Error('Could not open the conversation.');
        if (room.room_id && room.room_id !== got.room_id) throw new Error('Conversation changed. Review your message.');
        if (msg.room === room) msg.room = Object.assign({}, room, got, { joined: true });
        roomId = got.room_id;
      }
      await invoke('matrix_send', { guildId: guild, roomId, body: text, msgtype });
      if (msg.draft === sent) { msg.draft = ''; field.field.value = ''; }
      msg.sending = false;
      /* A joined conversation echoes the line straight back; the search is a beat behind. */
      if (inRoom()) loadChat(); else setTimeout(loadChat, 1200);
    } catch (e) { msg.sending = false; msg.sendError = e; }
    paint();
  }
  /* The composer is built once and kept, so a repaint never throws away what is being typed. */
  const face = K.el('span', 'mw-face');
  const field = K.entry('Message', 'MESSAGE', '', v => { msg.draft = v; });
  field.field.maxLength = 900;
  field.field.addEventListener('keydown', e => { if (e.isComposing || e.keyCode === 229) return; if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
  const sendBtn = K.btn('SEND', 'primary', send);
  const composer = K.row(face, field, sendBtn); composer.classList.add('mw-compose');
  const list = K.el('div', 'mw-msg-list'); list.setAttribute('role', 'log'); list.tabIndex = 0; list.setAttribute('aria-label', 'Messages about this ' + kind);
  function paintFace() {
    const who = account ? account.then(a => a, () => null) : Promise.resolve(null);
    who.then(a => {
      const p = portrait(a && a.pfp_attrs ? a.pfp_attrs : null, 22);
      p.title = 'SPEAKING AS ' + K.up((a && (a.name || a.player_id)) || 'YOU');
      face.replaceChildren(p); face.setAttribute('aria-label', p.title); face.setAttribute('role', 'img');
    });
  }
  function messageRow(h) {
    const m = h.message || {}, pid = PLAYER.test(String(m.player_id || '')) ? m.player_id : '';
    const name = m.self ? 'YOU' : K.up(window.Shell.named(m.sender_name || pid || m.sender || '—', pid));
    const tag = !m.self && m.sender_tag && !(pid && hideNames()) ? K.L('[' + K.up(m.sender_tag) + ']', 'hint') : null;
    const who = K.el('span', 'sui-text-label el' + (m.self ? ' sui-text-accent' : ' sui-text-primary'), name);
    const head = K.tight(who, tag, K.sp(), Number(m.ts) > 0 ? K.L(K.ago(Number(m.ts)), 'hint') : null);
    const text = K.P((m.kind === 'emote' ? name + ' ' : '') + String(m.body == null ? '' : m.body), m.kind === 'notice' ? 'hint' : null);
    const r = K.row(portrait(m.pfp_attrs || null, 20), K.col(head, text)); r.classList.add('mw-msg');
    if (m.event_id) r.dataset.message = m.event_id;
    return r;
  }
  function messagesBody() {
    const rows = said();
    markSeen();   /* what is on screen in this window has been seen */
    const follow = list.scrollHeight - list.scrollTop - list.clientHeight <= 4;
    const down = C && C.describe ? C.describe(C.primary()) : null;
    list.replaceChildren();
    if (!msg.known) K.add(list, [K.loading('READING', { quiet: true })]);
    else if (!msg.connected) K.add(list, [K.empty(K.up((down && down.title) || 'NOT SIGNED IN')), K.tight(K.link('MESSAGES', () => openConsole('comms')))]);
    else if (msg.error) K.add(list, [K.failed(msg.error, loadChat, true)]);
    else if (!rows.length) K.add(list, [K.empty('NO MESSAGES')]);
    else K.add(list, rows.map(messageRow));
    K.disable(sendBtn, msg.sending);
    if (follow) setTimeout(() => { list.scrollTop = list.scrollHeight; }, 0);
    return [list,
      msg.sendError ? K.failed(msg.sendError, null, true) : msg.sending ? K.loading('SENDING', { quiet: true }) : null,
      canSend() ? composer : null];
  }
  function wireMessages() {
    if (!id) return;
    paintFace();
    /* Whether Messages is signed in is read once (comms-state.js) before the conversation is: one read, not two. */
    let begun = false;
    const begin = () => { if (begun) return; begun = true; msg.connected = !C || C.signedIn(); resolveRoom().then(loadChat); };
    if (C) {
      C.onChange(() => {
        if (!begun) return;
        const up = C.signedIn();
        if (up && !msg.connected) { msg.connected = true; msg.error = null; resolveRoom().then(loadChat); return; }
        if (!up) msg.connected = false;
        paint();
      });
      Promise.resolve(C.refresh()).then(begin, begin);
    } else begin();
    if (EV) EV.listen('matrix::timeline', e => {
      const p = (e && e.payload) || {};
      if (!Array.isArray(p.messages)) return;
      const guild = (inRoom() && msg.room.guild_id) || msg.guild || sessionKey();
      if (p.guild_id && guild && p.guild_id !== guild) return;
      const hit = inRoom() ? p.room_id === msg.room.room_id && p.messages.length > 0 : p.messages.some(m => m && mentions(m.body, id));
      if (hit) loadChat();
    });
  }

  /* ── Drawers: shut until asked for; the Console kit is drawn only in here ── */
  const drawer = el('section', 'sui-panel sui-theme-player mw-drawer'); drawer.hidden = true; drawer.dataset.layer = 'drawer';
  const drawerBody = el('div', 'mw-drawer-body');
  {
    const chunk = el('div', 'sui-panel-chunk sui-mod-grow sui-mod-shrink'), screen = el('div', 'sui-screen sui-screen-full-width'), page = el('div', 'sui-page-body-screen');
    page.append(drawerBody); screen.append(page); chunk.append(screen);
    drawer.append(el('div', 'sui-panel-edge-left'), chunk, el('div', 'sui-panel-edge-right'));
    root.append(drawer);
  }
  /* The way out of a drawer: the close mark, named. */
  function shut(label_, act) {
    const a = K.el('a', 'door mw-shut'); a.href = '#'; a.setAttribute('role', 'button'); a.setAttribute('aria-label', label_);
    a.addEventListener('click', e => { e.preventDefault(); act(); });
    a.append(K.ic('close'));
    return a;
  }
  function setDrawer(which) {
    which = which === 'messages' || which === 'log' || which === 'roster' ? which : null;
    if (which === st.drawer) return;
    st.drawer = which; drawerKey = '';
    paint();
    if (which === 'messages' && canSend()) { try { field.field.focus({ preventScroll: true }); } catch (e) { /* not on screen */ } }
    else if (which) { const x = drawer.querySelector('.mw-shut'); if (x) { try { x.focus({ preventScroll: true }); } catch (e) { x.focus(); } } }
  }
  /* The game's health bar (.struct-health-bar in its 2px frame), as it stands on a Unit Tile. */
  function healthBar(u) {
    const max = Number(u.max_health) || 0, hp = u.destroyed ? 0 : Number(u.health == null ? max : u.health);
    const box = el('div', 'map-struct-hud-status-bars mw-health'), bar = el('div', 'struct-health-bar');
    for (let i = 0; i < max; i++) bar.append(el('div', 'struct-health-bar-segment' + (i < hp ? ' mod-filled' : '')));
    box.append(bar); box.setAttribute('role', 'img'); box.setAttribute('aria-label', 'Health ' + hp + ' of ' + max);
    return box;
  }
  function stateOf(u) {
    if (u.destroyed) return 'DESTROYED';
    if (!u.built) return 'BUILDING';
    if (!u.online) return 'OFFLINE';
    if (u.hidden) return 'HIDDEN';
    return '';
  }
  /* A struct type's picture, as the map draws its still (the game's StructStillRenderer; ../battle-art.js holds the
     same table the Map Viewer uses): the layers under the hull, the hull (the damaged one below full health, the
     hidden one for a hidden Submersible), the layers over it. null for a type the table does not know. */
  function typeArt(u) {
    const A = window.BattleArt, slug = String(u.type_slug || typeName(u) || '').toLowerCase().replace(/[^a-z0-9]+/g, '_'), art = A && A.ART ? A.ART[slug] : null;
    if (!art || !has(A.ART, slug)) return null;
    const box = el('span', 'mw-type' + (u.destroyed ? ' mw-wreck' : '')); box.setAttribute('aria-hidden', 'true'); box.dataset.type = slug;
    const max = Number(u.max_health) || 0, hp = Number(u.health == null ? max : u.health);
    const hull = u.hidden && art.hidden ? 'struct-hidden' : !u.destroyed && max > 0 && hp > 0 && hp < max ? 'struct-dmg' : 'struct-base';
    for (const suffix of [...(art.bottom || []), hull, ...(art.top || [])]) {
      const i = el('img'); i.alt = ''; i.decoding = 'async'; i.src = ROOT + A.artPath(art.dir, suffix);
      i.addEventListener('error', () => i.remove());
      box.append(i);
    }
    return box;
  }
  const byPlace = (a, b) => AMBITS.indexOf(a.ambit) - AMBITS.indexOf(b.ambit) || (a.slot || 0) - (b.slot || 0);
  function rosterRow(u) {
    const name = K.el('span', 'sui-text-label el', K.up(abbr(u))), state = stateOf(u);
    name.title = full(u);
    /* The row leads with the struct type's own picture (the still the map draws for it); the ambit is the small
       mark after the name. A type with no art leads with the ambit icon, as the row always did. */
    const amb = AMBITS.includes(u.ambit) ? u.ambit : 'space', art = typeArt(u);
    const lead = art || K.sic(amb); if (!art) lead.classList.add('mw-amb');
    const mark = art ? sprite(amb, true) : null; if (mark) { mark.classList.add('mw-amb-mark'); mark.dataset.ambit = amb; }
    /* Wreckage has no health left to draw: the word stands where the bar would. */
    const r = K.tight(lead, name, state ? K.L(state, u.destroyed ? 'destructive' : 'hint') : null, mark, u.destroyed ? null : healthBar(u));
    r.classList.add('mw-unit');
    r.setAttribute('aria-label', full(u) + ', ' + (mine(u.owner) ? 'yours' : nameOf(u.owner)) + ', health ' + (u.destroyed ? 0 : u.health == null ? '—' : u.health) + ' of ' + (u.max_health || '—') + (state ? ', ' + state.toLowerCase() : ''));
    r.tabIndex = 0; r.setAttribute('role', 'button'); r.dataset.struct = u.id;
    if (u.id === st.sel) { r.classList.add('sx-on'); r.setAttribute('aria-pressed', 'true'); }
    r.addEventListener('click', () => select(u.id));
    r.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(u.id); } });
    return r;
  }
  function fleetCount(ships) {
    const cmd = ships.filter(u => u.is_command).length, slots = ships.length - cmd;
    return [slots ? String(slots) : '', cmd ? (cmd > 1 ? cmd + ' ' : '') + 'CMD SHIP' + (cmd > 1 ? 'S' : '') : ''].filter(Boolean).join(' + ');
  }
  function rosterBody(s) {
    const planetary = s.structs.filter(u => u.category === 'planet').sort(byPlace);
    const fleetOf = pid => s.structs.filter(u => u.category === 'fleet' && u.owner === pid).sort((a, b) => (b.is_command ? 1 : 0) - (a.is_command ? 1 : 0) || byPlace(a, b));
    const home = s.owner ? fleetOf(s.owner) : [], visitors = [...new Set(s.structs.filter(u => u.category === 'fleet' && u.owner !== s.owner).map(u => u.owner))];
    return [
      K.sec('PLANET STRUCTS · ' + planetary.length, planetary.length ? planetary.map(rosterRow) : K.empty('NO STRUCTS SEEN')),
      home.length ? K.sec('FLEET · ' + fleetCount(home), home.map(rosterRow)) : null,
      visitors.map(pid => { const ships = fleetOf(pid); return K.sec((mine(pid) ? 'YOUR FLEET · ' : pid === s.raider_id ? 'RAIDING FLEET · ' : 'FLEET OF ' + K.up(nameOf(pid)) + ' · ') + fleetCount(ships), ships.map(rosterRow)); }),
      K.sp(), K.tight(K.link('DOSSIER', () => dossier(s.planet_id)))];
  }
  /* The log: a list that is read as a log. A row is its time, the icon of its kind (not read out), who, and the
     words; a long row wraps under itself (a name is never cut). */
  function logBody() {
    if (st.logErr) return [K.failed(st.logErr, readLog)];
    if (!st.log) return [K.loading('READING THE LOG')];
    if (!st.log.length) return [K.empty('NO ACTIVITY YET')];
    const box = K.el('div', 'mw-log'); box.setAttribute('role', 'log'); box.setAttribute('aria-label', 'Battle log');
    let day = '';
    for (const g of folded(st.log.slice(0, 60))) {
      const r = g.r, t = g.t;
      if (r.date && r.date !== day) { day = r.date; box.append(K.L(K.up(day), 'hint')); }
      const row = K.el('div', 'ln mw-log-row'), when = K.L(r.time ? String(r.time).slice(0, 5) : '—', 'hint'), icon = logIcon(t);
      when.classList.add('mw-log-when');
      const mark = K.el('span', 'mw-log-icon'); mark.setAttribute('aria-hidden', 'true'); if (icon) mark.append(icon);
      const line = K.el('span', 'sui-text-label mw-log-words' + (t.tone ? ' sui-text-' + t.tone : ''));
      if (t.who) line.append(K.el('span', 'mw-log-who sui-text-' + (r.actor && relation(r.actor) === 'enemy' ? 'destructive' : 'primary'), t.who), ' · ');
      line.append(t.parts.join(' · '));
      row.append(when, mark, line);
      if (g.n > 1) { const b = K.B('×' + g.n); b.classList.add('mw-log-n'); b.setAttribute('aria-label', g.n + ' times'); row.append(b); }
      row.title = t.title; row.dataset.kind = String(r.category || ''); if (t.alert) row.dataset.alert = '1';
      box.append(row);
    }
    if (st.logPartial) box.append(K.L('OLDER ROWS UNAVAILABLE', 'hint'));
    return [box];
  }
  let drawerKey = '';
  function paintDrawer() {
    const s = st.snap, which = st.drawer;
    drawer.hidden = !which;
    win.dataset.drawer = which || '';
    if (!which) { if (drawerKey) { drawerKey = ''; drawerBody.replaceChildren(); } return; }
    const key = which + '|' + (which === 'messages' ? JSON.stringify([msg.rows.length, msg.known, msg.connected, !!msg.error, msg.sending, !!msg.sendError, canSend(), (msg.rows[msg.rows.length - 1] || {}).message && msg.rows[msg.rows.length - 1].message.event_id])
      : which === 'log' ? JSON.stringify([st.log && st.log.length, !!st.logErr, st.cardsKnown, s && s.structs.length, s ? K.placeText(s.planet_id) : '', Object.keys(st.names).length]) : JSON.stringify([s && s.fetched_at_ms, st.sel, st.cardsKnown]));
    if (key === drawerKey) return;
    drawerKey = key;
    drawer.className = 'sui-panel sui-theme-player mw-drawer mw-drawer-' + which;
    drawer.setAttribute('aria-label', which === 'messages' ? 'Messages' : which === 'log' ? 'Battle log' : 'Roster');
    const title = which === 'messages' ? 'MESSAGES' : which === 'log' ? 'BATTLE LOG' + (Array.isArray(st.log) ? ' · ' + st.log.length : '') : 'ROSTER';
    const open = which === 'messages' && inRoom() ? K.name(K.link('OPEN', () => openConsole('comms/object/' + encodeURIComponent(id))), 'Open this conversation in Messages') : null;
    const head = K.tight(K.heading(K.L(title), 2), K.sp(), open, shut(which === 'messages' ? 'Close messages' : which === 'log' ? 'Close the battle log' : 'Close the roster', () => setDrawer(null)));
    head.classList.add('mw-head');
    const keep = drawerBody.scrollTop;
    drawerBody.replaceChildren(head);
    K.add(drawerBody, which === 'messages' ? messagesBody() : which === 'log' ? logBody() : s ? rosterBody(s) : [K.empty('NO STRUCTS SEEN')]);
    drawerBody.scrollTop = keep;
  }

  /* ── Moving your fleet: the ticket, docked where the Action Bar stands ── */
  const ticket = el('section', 'sui-panel sui-theme-player mw-ticket'); ticket.hidden = true; ticket.dataset.hud = 'ticket'; ticket.setAttribute('role', 'dialog'); ticket.setAttribute('aria-label', 'Move the fleet');
  const ticketBody = el('div', 'mw-drawer-body');
  {
    const chunk = el('div', 'sui-panel-chunk sui-mod-grow sui-mod-shrink'), screen = el('div', 'sui-screen sui-screen-full-width'), page = el('div', 'sui-page-body-screen');
    page.append(ticketBody); screen.append(page); chunk.append(screen);
    ticket.append(el('div', 'sui-panel-edge-left'), chunk, el('div', 'sui-panel-edge-right'));
    root.append(ticket);
  }
  function closeTicket() { st.ticket = null; paint(); const b = top.querySelector('[data-door="move"]'); if (b) b.focus(); }
  /* The fleet's place and the destination are read; the ticket says from where to where, that the move is a RAID,
     the ore to win against the ore left exposed, and that home is open while the fleet is away. The signed move is
     refused if the fleet moved in between (S.moveFleet reads it again). */
  async function openTicket() {
    const s = st.snap; if (!s || st.ticket) return;
    const destination = s.planet_id, t = st.ticket = { destination, reading: true, error: null, before: null, home: null, signing: false };
    paint();
    try {
      if (!PLAYER.test(st.me)) throw new Error('Account unavailable.');
      const before = await S.fleetPosition(st.me);
      if (st.ticket !== t) return;
      if (!before || !FLEET.test(String(before.fleet_id || ''))) throw new Error('No fleet to move.');
      if (before.at === destination) throw new Error('Your fleet is already at ' + K.placeText(destination) + '.');
      t.before = before;
      /* What is left behind: the ore stored at home, read from home's own observation. Optional. */
      if (before.home && before.at === before.home) { try { const h = await S.raidState(before.home); if (h && h.snapshot) t.home = h.snapshot; } catch (e) { /* the line stands without the figure */ } }
      if (st.ticket !== t) return;
    } catch (e) { if (st.ticket !== t) return; t.error = e; }
    t.reading = false; paint();
    const first = ticket.querySelector('.sui-screen-btn'); if (first) { try { first.focus({ preventScroll: true }); } catch (e) { first.focus(); } }
  }
  async function signTicket() {
    const t = st.ticket; if (!t || t.signing || !t.before) return;
    t.signing = true; t.error = null; paint();
    try {
      const r = await S.moveFleet({ player: st.me, before: t.before, destination: t.destination }, () => st.ticket === t && !dead);
      if (st.ticket !== t) return;
      st.ticket = null;
      tick(sprite('attacker', true), typeof r === 'string' && r.trim() ? r.split('\n')[0].slice(0, 80) : 'Fleet moving');
      say('Fleet moving'); read();
    } catch (e) { if (st.ticket !== t) return; t.signing = false; t.error = e; }
    paint();
  }
  let ticketKey = '';
  function paintTicket() {
    const t = st.ticket, s = st.snap;
    ticket.hidden = !t;
    if (!t || !s) { ticketKey = ''; if (!t) ticketBody.replaceChildren(); return; }
    const raidLive = ACTIVE.has(s.raid_status), gone = minedOut(s), no = raidLive || gone;
    const key = JSON.stringify([t.reading, t.signing, String(t.error || ''), !!t.before, !!t.home, raidLive, gone, st.cardsKnown]);
    if (key === ticketKey) return;
    ticketKey = key;
    const row = (k, v, tone, icon) => { const r = K.el('div', 'ln mw-trow'); r.append(K.L(k, 'hint'), K.sp()); if (icon) r.append(icon); r.append(v && v.nodeType ? v : K.L(v, tone)); return r; };
    const ore = (n, tone) => unitVal(oreText(n), tone);
    const b = t.before, raid = !!s.owner && !mine(s.owner), leaving = !!(b && b.home && b.at === b.home && t.destination !== b.home);
    const rows = [row('FLEET', K.up(nameOf(st.me))), b ? row('FROM', b.at ? K.up(K.placeText(b.at)) : '—') : null, row('TO', K.up(K.placeText(t.destination)), 'primary')];
    if (no) {
      rows.push(row('MOVE FLEET HERE', gone ? 'NO · MINED OUT' : 'NO · RAID LIVE', 'destructive'));
      if (raidLive && s.raider_id) rows.push(row('RAIDER', K.up(nameOf(s.raider_id)) + (tagOf(s.raider_id) ? ' [' + K.up(tagOf(s.raider_id)) + ']' : '')));
    } else {
      if (raid) rows.push(row('THIS IS', 'A RAID ON ' + K.up(nameOf(s.owner)), 'destructive'));
      rows.push(row('ORE TO WIN', ore(s.stored_ore), null, sprite('alpha-ore', true)));
      if (leaving && t.home) rows.push(row('ORE EXPOSED AT HOME', ore(t.home.stored_ore, 'warning'), null, sprite('alpha-ore', true)));
      if (leaving) { const l = K.el('div', 'ln mw-trow mw-wrap'); l.append(K.L(K.up(K.placeText(b.home)) + ' OPEN WHILE THE FLEET IS AWAY', 'warning')); rows.push(l); }
    }
    const move = K.btn('MOVE', 'primary', signTicket);
    K.disable(move, no || t.reading || t.signing || !b);
    ticketBody.replaceChildren();
    K.add(ticketBody, [K.sec(raid && !no ? 'MOVE THE FLEET · RAID' : 'MOVE THE FLEET', rows),
      t.reading ? K.loading('READING THE FLEET', { quiet: true }) : t.signing ? K.loading('SIGNING', { quiet: true }) : t.error ? K.failed(t.error, null, true) : null,
      K.sp(), K.row(K.btn('CANCEL', 'secondary', closeTicket), K.sp(), move)]);
  }

  /* ── What the window has to say that is not a reading ────────────────── */
  let noticeKey = '';
  function paintNotice() {
    const s = st.snap, lines = [];
    if (!id) lines.push(['NO PLANET OR FLEET CHOSEN', 'hint']);
    else if (st.reading) lines.push(['READING THE ' + K.up(kind), 'hint']);
    else if (st.err) lines.push([K.up(String((st.err && st.err.message) || st.err)).slice(0, 80), 'warning', 'READ AGAIN']);
    else if (!s) lines.push([K.up(st.reason).slice(0, 80), 'warning', 'READ AGAIN']);
    if (st.feed) lines.push([K.up(String((st.feed && st.feed.message) || st.feed)).slice(0, 80), 'warning']);
    if (st.detached) lines.push([K.up(st.detached).slice(0, 80), 'warning']);
    if (s && s.warning) lines.push([K.up(s.warning).slice(0, 80), 'warning']);
    if (st.doorError) lines.push([K.up(String((st.doorError && st.doorError.message) || st.doorError)).slice(0, 80), 'warning']);
    const key = JSON.stringify(lines);
    if (key === noticeKey) return;
    noticeKey = key;
    for (const n of [...notice.querySelectorAll('.mw-note')]) n.remove();
    for (const [text, tone, again] of lines) {
      const n = el('div', 'sui-status-bar-panel sui-theme-player mw-note');
      n.append(K.L(text, tone));
      if (again) n.append(res([K.L(again, 'accent')], 'Read again', () => { st.reading = true; st.err = null; paint(); read(); }));
      notice.append(n);
    }
  }

  /* ── Painting ────────────────────────────────────────────────────────── */
  function title() {
    const s = st.snap, planet = s ? s.planet_id : kind === 'planet' ? id : '';
    /* A named planet with its id; an unnamed one by its owner ("Gary-Carter's planet"); the id alone when the owner is unknown too. */
    const pn = planet ? K.placeText(planet) : '', place = planet ? (K.places.name(planet) ? pn + ' · ' + planet : pn !== planet ? pn : 'Planet ' + planet) : '';
    const t = 'Structs · Map · ' + (kind === 'fleet' ? 'Fleet ' + id + (place ? ' · at ' + place : '') : place || 'No planet or fleet chosen');
    try { if (document.title !== t) document.title = t; } catch (e) { /* the window keeps its title */ }
    if (s) frame.title = 'Map of ' + (pn || planet);
  }
  function paint() {
    if (dead) return;
    /* The drawer first: opening Messages reads them, and the count on its button goes in the same paint. */
    title(); paintDrawer(); paintTop(); paintRail(); paintTicket(); paintNotice(); tellSides(); tellInsets();
    /* The right-edge drawers start under the Status Bar: its foot, in the drawers' own (kit-scaled) pixels. */
    try { const k = root.offsetWidth ? root.getBoundingClientRect().width / root.offsetWidth : 1; if (inset() > 0) win.style.setProperty('--mw-top', Math.round(inset() / (k || 1)) + 'px'); } catch (e) { /* the default stands */ }
    /* The log drawer lies over the foot of the window: the ticker and the bars under it wait. */
    win.classList.toggle('mw-foot-covered', st.drawer === 'log');
    win.dataset.zoom = String(st.zoom);
    win.dataset.theme = st.snap ? relation(st.snap.owner) : 'player';
  }

  /* ── Start ───────────────────────────────────────────────────────────── */
  let started = false;
  function start() {
    if (started) return;
    started = true;
    st.narrow = (() => { const w = (window.innerWidth || 0) / tier(); return w > 0 && w < NARROW; })();
    if (!id) { st.reading = false; rail.hidden = true; frame.remove(); paint(); return; }
    frame.title = 'Map of ' + kind + ' ' + id;
    frame.src = PAGE + '?' + kind + '=' + encodeURIComponent(id) + '&label=' + encodeURIComponent(label) + '&embed=1&hud=0&win=1' + (st.sel ? '#struct=' + st.sel : '');
    frame.addEventListener('load', () => {
      const r = R();
      layMap();
      try { if (r && r.setZoomStep) r.setZoomStep(st.zoom); } catch (e) { /* not the Map Viewer */ }
      sidesKey = ''; tellSides(); tellInsets();
      if (st.paused) setPaused(true);
    });
    window.addEventListener('message', onMessage);
    wireFeed(); watch();
    const lease = web && !attached ? setInterval(watch, 20000) : null;
    /* A raid's replay is seen by looking: PAUSE comes and goes with it. */
    const beat = setInterval(() => { paintTop(); tellSides(); tellInsets(); }, 1000);
    window.addEventListener('resize', measure);
    window.addEventListener('beforeunload', () => {
      dead = true;
      clearTimeout(timer); clearInterval(beat); if (lease) clearInterval(lease);
      window.removeEventListener('message', onMessage);
      for (const un of stops.splice(0).concat(frameStops.splice(0))) { try { un(); } catch (e) { /* already gone */ } }
      if (!attached) invoke('mcp_raid_view_unwatch', { ...target, label }).catch(() => {});
    });
    /* The desktop app names what each window listens for (structs_system ▸ events). */
    if (feed) invoke('events_listening', { names: ['raid-snapshot', 'raid-delta', 'raid-target-moved', 'raid-detached', 'raid-block', 'raid-log'].map(n => n + '::' + feed) }).catch(() => {});
    /* The app points an open map window at a struct: `RaidView.showStruct(id)`. */
    window.RaidView = { showStruct(target_) { if (STRUCT.test(String(target_ || ''))) select(String(target_)); } };
    paint();
    S.accountContext().then(a => { if (dead || !a || !a.player_id) return; st.me = a.player_id; st.cardsFor = ''; if (st.snap) { readCards(); paint(); } }).catch(() => {});
    read().then(readRaids);
    wireMessages();
  }
  window.MapWindow = { start, state: () => st, messages: () => msg, setDrawer, setZoom, setPaused, select, clearSelection, escape, tick, openTicket, closeTicket, textSize, lit, relation };
  if (document.readyState === 'complete') setTimeout(start, 0);
  else window.addEventListener('load', start);
  document.addEventListener('DOMContentLoaded', () => setTimeout(start, 0));
})();
