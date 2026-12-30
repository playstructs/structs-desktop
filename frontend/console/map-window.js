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
 *   bottom left    the ticket, docked where the Action Bar stands: every act this window offers signs there
 *   right edge     RESPOND (a raid on you), beside MESSAGES, ROSTER and LOG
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
  /* (F) A fleet move, a raid, a retreat, a recall and an explore are signed HERE, through the map's own door
     (mcp_struct_act accepts fleet_move, retreat, recall, explore, trash and deactivate_batch from a `raid-*` window;
     players.rs). Nothing hands a move to the Console any more. */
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
    /* R4: the raid proof race (mcp_raid_race) for the planet in view, and the armed weapon's IN REACH (mcp_in_reach). */
    race: null, raceKey: '', raceAt: 0, reach: null, reachKey: '', reachWas: null,
    /* AS: the siege plan (mcp_siege_plan) of a shut planet, read when a weapon is armed at it. */
    siege: null, siegeKey: '',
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
  /* An object's ONE page, opened in the Console over the room it shows (the address every window may send; shell.js rewrites it to #<room>/@<id>). */
  const dossier = target => openConsole('lab/dossier/' + encodeURIComponent(String(target)));
  const hideNames = () => store.get('structs.console.hide-names') === '1';
  /* What the kit asks of a shell. Every route is a door into the Console; another place is another map window. */
  window.Shell = {
    solo: true,
    register() {},
    go: hash => openConsole(hash),
    dossier,
    open: dossier,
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
      /* A raid on you opens RESPOND once (a drawer already open stays). */
      if (raidOnYou(s) && respondedTo !== s.planet_id + '@' + s.block_start_raid) { respondedTo = s.planet_id + '@' + s.block_start_raid; if (!st.drawer) { st.drawer = 'respond'; drawerKey = ''; } }
      if (st.drawer === 'respond' && !raidOnYou(s) && !ACTIVE.has(s.raid_status)) { st.drawer = null; drawerKey = ''; }
      readDrained();
      readRace();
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
    if (m.type === 'rv-armed') { st.armed = typeof m.struct === 'string' && m.action ? { struct: m.struct, action: String(m.action), weapon: m.weapon === 'secondary' ? 'secondary' : 'primary' } : null; armedReach(); return; }
    /* Where the board stands in the window: each band's first row, for the rail. */
    if (m.type === 'rv-view') {
      st.bands = m.bands && typeof m.bands === 'object' ? { height: Number(m.height) || 0, rows: m.bands } : null;
      const step = Number(m.zoom) === 1 ? 1 : Number(m.zoom) === 0.5 ? 0.5 : st.zoom;
      /* A pan moves only the rail's lights; a change of step repaints the zoom control too. */
      if (step !== st.zoom) { st.zoom = step; paint(); } else paintRail();
      return;
    }
    /* What the map has to say about an act: the ticker carries it. */
    if (m.type === 'rv-note') { if (typeof m.text === 'string' && m.text.trim()) tick(/^sui-mod-(destructive|warning)$/.test(m.kind) ? K.ic('attention', 'md', 'text-warning') : K.ic('info', 'md'), m.text.trim().slice(0, 120)); return; }
    /* A Player Chunk's portrait pressed: that player's dossier. */
    if (m.type === 'rv-dossier') { if (typeof m.player === 'string' && PLAYER.test(m.player)) dossier(m.player); return; }
    /* Escape pressed on the map with nothing of its own to shut. */
    if (m.type === 'rv-esc') { escape(); return; }
    if (m.structs !== 'bridge') return;
    if (m.kind === 'invoke') {
      const command = String(m.cmd || '');
      if (!FRAME_CMDS.has(command)) { tell_({ structs: 'bridge', kind: 'result', id: m.id, ok: false, error: command + ' is not available to an embedded page' }); return; }
      /* An Action Bar act waits here for its ticket: the verb signs it, CANCEL answers the map "not sent". */
      const a = m.args || {};
      if (command === 'mcp_struct_act' && VERB[a.action] && PLAYER.test(String(a.player || ''))) {
        actTicket(a.player, a.action, a.args || {}, (ok, value) => {
          if (ok) { tell_({ structs: 'bridge', kind: 'result', id: m.id, ok: true, value: value === undefined ? null : value }); if (!dead) soon(); }
          else tell_({ structs: 'bridge', kind: 'result', id: m.id, ok: false, error: 'Not sent.' });
        });
        return;
      }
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
  const whoSays = (lead, pid) => { const tag = tagOf(pid), own = mine(pid) || pid === st.me; return lead + ': ' + nameOf(pid) + (tag && !(hideNames() && !own) ? ' of ' + tag : '') + '. Opens their page'; };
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
    if (kind === 'fleet') kids.push(res([glyph('fleet-tile'), st.narrow ? null : K.L(s ? 'FLEET' : 'FLEET · IN TRANSIT')], 'Fleet ' + id + '. Opens its page', () => dossier(id)));
    if (planet) kids.push(res([glyph('planet'), st.narrow ? null : K.L(named ? K.up(pname) : 'PLANET ' + planet)],
      (real ? 'Planet ' + pname + ' ' : named ? pname + ' ' : 'Planet ') + planet + '. Opens its page', () => dossier(planet), { 'data-place': planet, 'data-named': real ? '1' : named ? 'owner' : '' }));
    const state = s ? placeState(s) : null;
    if (state) { const b = K.B(state[0], state[1]); b.classList.add('mw-state'); b.setAttribute('aria-label', 'State: ' + state[0]); kids.push(b); }
    if (s && s.structs.length) kids.push(res([sprite(theme === 'enemy' ? 'enemy-deployed-structs' : 'deployed-structs')], 'Roster', () => setDrawer(st.drawer === 'roster' ? null : 'roster'),
      { 'aria-pressed': String(st.drawer === 'roster'), 'data-door': 'roster' }));
    const open_ = k => !!st.ticket && st.ticket.kind === k;
    if (s && canMove(s)) kids.push(res([glyph('fleet-tile', open_('move') ? 'primary' : 'secondary')], 'Move your fleet here', () => (open_('move') ? closeTicket() : moveTicket()), { 'aria-pressed': String(open_('move')), 'data-door': 'move' }));
    if (s && homeable(s)) kids.push(res([glyph('incoming', open_('recall') ? 'primary' : 'secondary'), st.narrow ? null : K.L('HOME', 'accent')], 'Bring your fleet home', () => (open_('recall') ? closeTicket() : fleetHomeTicket('recall')), { 'aria-pressed': String(open_('recall')), 'data-door': 'recall' }));
    if (drained(s)) kids.push(res([glyph('planet', open_('explore') ? 'primary' : 'secondary'), K.L('EXPLORE', 'accent')], 'Explore a new planet', () => (open_('explore') ? closeTicket() : exploreTicket()), { 'aria-pressed': String(open_('explore')), 'data-door': 'explore' }));
    return cell('where', theme, kids, 'status-bar-panel-top-left');
  }
  /* The one state badge of the place, in the app's own words; none while nothing is the matter. During a raid the
     raid's cell carries the phase. */
  function placeState(s) {
    if (minedOut(s)) return ['MINED OUT', 'warning'];
    if (drained(s)) return ['DRAINED', 'warning'];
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
      subject ? res([glyph('info')], 'Open its page', () => dossier(subject), { 'data-door': 'dossier' }) : null,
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
      /* Over capacity: the reading is the way to give power back (POWER OFF SEVERAL). */
      kids.push(res([sprite(p.over ? 'energy-insufficient' : 'energy'), st.narrow ? null : net], 'Owner power, net: ' + p.value + ' ' + p.unit + (p.over ? ', overloaded. Power off several' : ''), p.over ? () => (st.ticket && st.ticket.kind === 'shed' ? closeTicket() : shedTicket()) : null,
        Object.assign({ 'data-sui-cheatsheet': p.over ? 'energy-supply-insufficient' : 'energy-supply-sufficient', 'data-reading': 'power' }, p.over ? { 'data-door': 'power' } : {})));
    }
    return cell('readings', theme, kids, 'status-bar-panel-top-right');
  }
  /* Under the place, only while a raid is live, has just ended or is replayed: the raid glyph, the ONE state badge
     (the raid's phase in the app's own words; its result once over), who raids whom, and the raid clock in blocks
     since it armed. It counts up; it is not a deadline. A proof has no partial progress, so none is drawn. */
  function raidCell(s) {
    const live = ACTIVE.has(s.raid_status), last = live ? null : lastRaid(s);
    /* X3: a raid played back takes the cell until it is ended (a live raid comes first). */
    if (!live && st.replay && st.replay.planet === s.planet_id) return replayCell(s);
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
        kids.push(res([portrait(s.raider_pfp, 24), st.narrow ? null : K.L(who(s.raider_id))], 'Raider: ' + nameOf(s.raider_id) + (tagOf(s.raider_id) ? ' of ' + tagOf(s.raider_id) : '') + '. Opens their page', () => dossier(s.raider_id), { 'data-raider': s.raider_id }));
        kids.push(res([st.narrow ? glyph('defend', st.drawer === 'respond' ? 'primary' : 'secondary') : K.L('RESPOND', st.drawer === 'respond' ? 'primary' : 'accent')], 'Respond', () => setDrawer(st.drawer === 'respond' ? null : 'respond'), { 'aria-pressed': String(st.drawer === 'respond'), 'data-door': 'respond' }));
      } else if (!st.narrow) kids.push(K.L(ours ? (s.owner_defenses_secure === true ? 'YOUR SIEGE' : 'YOUR RAID') : who(s.raider_id) + ' RAIDS ' + who(s.owner), tone));
      const age = Number(s.block_start_raid) > 0 && st.height >= Number(s.block_start_raid) ? st.height - Number(s.block_start_raid) : null;
      /* AS: your siege before their Command Ship dies: the raid clock is not armed yet. */
      if (ours && age == null && s.owner_defenses_secure === true) kids.push(K.L(st.narrow ? 'CLOCK NOT ARMED' : 'THEIR CMD SHIP UP · CLOCK NOT ARMED', 'warning'));
      /* #96: the clock runs against you on a raid on you: it and its glyph are warning there; teal on a raid of yours. */
      if (age != null) kids.push(res([glyph('in-progress', onUs ? 'warning' : null), K.L(K.num(age) + ' BLOCKS', onUs ? 'warning' : 'primary')], 'Raid clock: ' + age + ' blocks', null, { 'data-sui-tooltip': 'Raid clock', 'data-reading': 'clock' }));
      /* The seat that is hashing sees what its proof must show now: leading zeros, falling as the raid ages. */
      if (ours && age != null && s.owner_defenses_secure === false) {
        /* R4: the chain's own integer difficulty and when the proof lands at our rate (mcp_raid_race), else the estimate here. */
        const r = raceFor(s), shield = Number(s.planetary_shield) || 0, range = shield - Math.ceil(Math.min(Math.max(shield - 25, 0), 200) / 4);
        const zeros = r && r.difficulty_now != null ? r.difficulty_now : age < 2 || range < 2 ? 64 : age >= range ? 1 : Math.floor((256 - Math.floor(Math.log(age) / Math.log(range) * 252)) / 4);
        const eta = r ? raceRange(r.est_range_at_their_rate || r.est_range_at_our_rate) : '';
        kids.push(K.L('PROOF'), K.L('DIFFICULTY ' + zeros + (eta && !st.narrow ? ' · IN ' + eta : ''), 'primary'));
      }
      /* Your raid: RETREAT ends it here (FleetMove home; the raid ends as retreated). */
      if (ours) kids.push(res([st.narrow ? glyph('outgoing', 'secondary') : K.L('RETREAT', st.ticket && st.ticket.kind === 'retreat' ? 'primary' : 'accent')], 'Retreat', () => (st.ticket && st.ticket.kind === 'retreat' ? closeTicket() : fleetHomeTicket('retreat')), { 'data-door': 'retreat' }));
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
      out.icon = bad ? ['glyph', 'attention'] : ['glyph', 'raid']; out.alert = bad; out.tone = bad ? 'destructive' : null;
    } else if (c === 'fleet_arrive' || c === 'fleet_depart') {
      out.parts = [c === 'fleet_arrive' ? 'FLEET ARRIVED' : 'FLEET LEFT']; out.icon = ['glyph', c === 'fleet_arrive' ? 'incoming' : 'outgoing'];
    } else if (c === 'shield_change') {
      out.who = '';
      if ((m = /^shield (\d+) → (\d+)(?: \(([+-]\d+)\))?$/.exec(raw))) {
        const down = Number(m[2]) < Number(m[1]);
        out.parts = ['SHIELD ' + m[1] + ' → ' + m[2], m[3] || null];
        out.icon = down ? ['glyph', 'attention'] : ['glyph', 'planetary-shield']; out.alert = down; out.tone = down ? 'warning' : null;
      } else { out.parts = [(m = /^shield now (\d+)$/.exec(raw)) ? 'SHIELD ' + m[1] : 'SHIELD CHANGED']; out.icon = ['glyph', 'planetary-shield']; }
    } else if (c === 'block_raid_start') {
      const open = /became raidable/.test(raw), shut = /no longer raidable/.test(raw);
      out.who = '';
      out.parts = [placeWord(s.planet_id || id), open ? 'RAIDABLE' : shut ? 'NOT RAIDABLE' : 'RAID WINDOW CHANGED'];
      out.icon = open ? ['glyph', 'attention'] : ['glyph', 'planetary-shield']; out.alert = open; out.tone = open ? 'warning' : null;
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
  const field = K.entry('Message', 'Message', '', v => { msg.draft = v; }); field.classList.add('sx-said');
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
    const text = K.P((m.kind === 'emote' ? name + ' ' : '') + window.StructsChatText.flat(m.body), m.kind === 'notice' ? 'hint' : null);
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
    which = which === 'messages' || which === 'log' || which === 'roster' || which === 'respond' || which === 'reach' ? which : null;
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
      K.sp(), K.tight(K.link('OPEN ' + K.up(K.placeText(s.planet_id)), () => dossier(s.planet_id)))];
  }
  /* The log: a list that is read as a log. A row is its time, the icon of its kind (not read out), who, and the
     words; a long row wraps under itself (a name is never cut). */
  function logBody() {
    /* X3: while a raid is played back the log is that raid's rows alone. */
    const rp = replayRows();
    if (rp && st.replay.err) return [K.failed(st.replay.err, () => replayRaid(st.replay.block))];
    if (rp && !st.replay.data) return [K.loading('READING THE RAID')];
    if (!rp && st.logErr) return [K.failed(st.logErr, readLog)];
    const rows = rp || st.log;
    if (!rows) return [K.loading('READING THE LOG')];
    if (!rows.length) return [K.empty(rp ? 'NOTHING RECORDED FOR THIS RAID' : 'NO ACTIVITY YET')];
    const box = K.el('div', 'mw-log'); box.setAttribute('role', 'log'); box.setAttribute('aria-label', rp ? 'Battle log of the raid played back' : 'Battle log');
    let day = '';
    for (const g of folded(rows.slice(0, rp ? 200 : 60))) {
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
    if (rp ? st.replay.data.partial : st.logPartial) box.append(K.L(rp ? 'ITS START NOT FOUND' : 'OLDER ROWS UNAVAILABLE', 'hint'));
    return [box];
  }
  let drawerKey = '';
  function paintDrawer() {
    const s = st.snap, which = st.drawer;
    drawer.hidden = !which;
    win.dataset.drawer = which || '';
    if (!which) { if (drawerKey) { drawerKey = ''; drawerBody.replaceChildren(); } return; }
    const key = which + '|' + (which === 'messages' ? JSON.stringify([msg.rows.length, msg.known, msg.connected, !!msg.error, msg.sending, !!msg.sendError, canSend(), (msg.rows[msg.rows.length - 1] || {}).message && msg.rows[msg.rows.length - 1].message.event_id])
      : which === 'log' ? JSON.stringify([st.log && st.log.length, !!st.logErr, st.cardsKnown, s && s.structs.length, s ? K.placeText(s.planet_id) : '', Object.keys(st.names).length, st.replay ? [st.replay.block, !!st.replay.data, !!st.replay.err] : null]) : JSON.stringify([s && s.fetched_at_ms, st.sel, st.cardsKnown, which === 'respond' ? st.height : 0, which === 'respond' ? st.raceAt : 0, which === 'reach' ? st.reachKey + '|' + !!st.reach : '']));
    if (key === drawerKey) return;
    drawerKey = key;
    drawer.className = 'sui-panel sui-theme-player mw-drawer mw-drawer-' + which;
    drawer.setAttribute('aria-label', which === 'messages' ? 'Messages' : which === 'log' ? 'Battle log' : which === 'respond' ? 'Respond' : which === 'reach' ? 'In reach' : 'Roster');
    const rp = which === 'log' ? replayRows() : null;
    const title = which === 'messages' ? 'MESSAGES' : which === 'log' ? (rp ? 'THE RAID' + (st.replay.data ? ' · ' + rp.length : '') : 'BATTLE LOG' + (Array.isArray(st.log) ? ' · ' + st.log.length : '')) : which === 'respond' ? 'RESPOND' : which === 'reach' ? reachTitle() : 'ROSTER';
    const open = which === 'messages' && inRoom() ? K.name(K.link('OPEN', () => openConsole('comms/object/' + encodeURIComponent(id))), 'Open this conversation in Messages') : null;
    const head = K.tight(K.heading(K.L(title), 2), K.sp(), open, shut(which === 'messages' ? 'Close messages' : which === 'log' ? 'Close the battle log' : which === 'respond' ? 'Close respond' : which === 'reach' ? 'Close in reach' : 'Close the roster', () => setDrawer(null)));
    head.classList.add('mw-head');
    const keep = drawerBody.scrollTop;
    drawerBody.replaceChildren(head);
    K.add(drawerBody, which === 'messages' ? messagesBody() : which === 'log' ? logBody() : which === 'respond' ? (raidOnYou(s) ? respondBody(s) : [K.empty('NO RAID ON YOU')]) : which === 'reach' ? reachBody() : s ? rosterBody(s) : [K.empty('NO STRUCTS SEEN')]);
    drawerBody.scrollTop = keep;
  }

  /* ── Signing here: the ticket, docked where the Action Bar stands ────────
     Every act this window offers is signed in place, through the map's own door (mcp_struct_act, which a `raid-*`
     window may use): a fleet move or a raid (FleetMove), RETREAT and HOME (FleetMove to the owner's planet), EXPLORE
     (PlanetExplore), power off several (StructDeactivateBatch), and every act of the Action Bar (power, guard, stop
     guarding, move the Command Ship, stealth, fire, scrap, build, cancel a build), which the framed Map Viewer sends
     through this window and which waits here for the verb. Nothing opens the Console to sign. */
  const ticket = el('section', 'sui-panel sui-theme-player mw-ticket'); ticket.hidden = true; ticket.dataset.hud = 'ticket'; ticket.setAttribute('role', 'dialog'); ticket.setAttribute('aria-label', 'Ticket');
  const ticketBody = el('div', 'mw-drawer-body');
  {
    const chunk = el('div', 'sui-panel-chunk sui-mod-grow sui-mod-shrink'), screen = el('div', 'sui-screen sui-screen-full-width'), page = el('div', 'sui-page-body-screen');
    page.append(ticketBody); screen.append(page); chunk.append(screen);
    ticket.append(el('div', 'sui-panel-edge-left'), chunk, el('div', 'sui-panel-edge-right'));
    root.append(ticket);
  }
  /* One struct act, signed as its owner. The façade answers in prose; a refusal that came back as text is one. */
  async function structAct(player, action, args) {
    if (!PLAYER.test(String(player || ''))) throw new Error('An exact player ID is required.');
    const r = await invoke('mcp_struct_act', { player, exactPlayer: true, action, args });
    const t = String(r == null ? '' : r).trim();
    if (/^error:|^blocked:/i.test(t) || / failed|refused|rejected/i.test(t)) throw new Error(t);
    return t;
  }
  /* Who this install signs for, with each one's fleet and home (mcp_roster: a read this window may make). */
  let rosterRead = null;
  const roster = (fresh) => (!fresh && rosterRead) || (rosterRead = Promise.resolve(S.rosterNow()).then(r => (Array.isArray(r && r.rows) ? r.rows : []), e => { rosterRead = null; throw e; }));
  const rowOf = (rows, pid) => rows.find(r => r && r.player_id === pid) || null;
  const typeOf = u => ((st.snap || {}).struct_types || {})[String(u && u.type_id)] || {};
  const drawOf = u => Number(typeOf(u).build_draw) || 0;   /* watts (spectator.rs normalises the chain's milliwatts) */
  /* Watts (the snapshot's unit) in words, for a ticket row or a sentence. */
  const W_ = w => { const n = Number(w), a = Math.abs(n); if (!Number.isFinite(n)) return '—'; return a >= 1e6 ? (n / 1e6).toFixed(2) + ' MW' : a >= 1e3 ? (n / 1e3).toFixed(2) + ' KW' : Math.round(n) + ' W'; };
  const livingU = u => !!u && !u.destroyed && u.built !== false;
  const guardsOf = (s, u) => s.structs.filter(x => livingU(x) && x.protects === u.id);
  /* The owner's spare power in watts ("141M/166M"), signed; null when unread. */
  function spare(s) { const p = netPower(s); if (!p) return null; const mul = { W: 1, KW: 1e3, MW: 1e6, TW: 1e12 }; return Number(p.value) * (mul[p.unit] || 1); }
  /* A player's charge as the map knows it: the owner's, the raider's, else the roster's. */
  function chargeOf(pid, rows) {
    const s = st.snap || {};
    if (pid && pid === s.owner && s.owner_charge != null) return Number(s.owner_charge);
    if (pid && pid === s.raider_id && s.raider_charge != null) return Number(s.raider_charge);
    const r = rows ? rowOf(rows, pid) : null;
    return r && r.charge != null ? Number(r.charge) : null;
  }
  /* Charge as the chain spends it: any charged act empties the battery; enough is judged on the battery's levels. */
  function chargeRow(need, have) {
    if (!need) return ['CHARGE', 'NONE', 'primary'];
    return ['CHARGE', need + ' · HAVE ' + (have == null ? '—' : have) + ' · EMPTIES', have != null && K.charge(have) < K.charge(need) ? 'destructive' : null];
  }
  const shipName = u => (u ? K.up(abbr(u)) : '—');
  const AMB = a => K.up(String(a || '—'));
  /* What goes off first when the owner must give power back: online structs by draw, never the Command Ship. */
  function shedPlan(s) {
    const cmd = s.structs.find(u => u.is_command && u.owner === s.owner), net = spare(s);
    const need = net == null ? null : Math.max(0, (cmd && livingU(cmd) && cmd.online === false ? drawOf(cmd) : 0) - net);
    const can = s.structs.filter(u => u.owner === s.owner && livingU(u) && u.online !== false && !u.is_command && drawOf(u) > 0).sort((a, b) => drawOf(b) - drawOf(a));
    const pick = [];
    let freed = 0;
    if (need) for (const u of can) { if (freed >= need) break; pick.push(u.id); freed += drawOf(u); }
    return { cmd, net, need, can, pick, freed };
  }

  let ticketKey = '';
  function closeTicket(quiet) {
    const t = st.ticket;
    st.ticket = null;
    if (t && t.reply) t.reply(false);
    paint();
    if (!quiet) { const b = top.querySelector('[data-door="' + ((t && t.door) || 'move') + '"]'); if (b) b.focus(); }
  }
  function openTicket(t) {
    if (st.ticket) closeTicket(true);
    st.ticket = Object.assign({ v: 0, reading: false, error: null, signing: false }, t);
    paint();
    if (t.load) Promise.resolve().then(() => t.load(st.ticket)).then(() => { if (st.ticket === t || (st.ticket && st.ticket.load === t.load)) { st.ticket.reading = false; st.ticket.v++; paint(); focusTicket(); } }, e => { if (st.ticket && st.ticket.load === t.load) { st.ticket.reading = false; st.ticket.error = e; st.ticket.v++; paint(); } });
    else focusTicket();
  }
  function focusTicket() { const f = ticket.querySelector('select, input, .sui-screen-btn'); if (f) { try { f.focus({ preventScroll: true }); } catch (e) { f.focus(); } } }
  async function signTicket() {
    const t = st.ticket; if (!t || t.signing || t.reading) return;
    const d = t.draw(t);
    if (d.refused) return;
    t.signing = true; t.error = null; t.v++; paint();
    try {
      const r = await t.sign(t);
      if (st.ticket !== t) return;
      st.ticket = null;
      const said = typeof r === 'string' && r.trim() ? r.split('\n')[0].slice(0, 80) : d.verb + ' SENT';
      tick(K.ic(t.kind === 'move' || t.kind === 'retreat' || t.kind === 'recall' ? 'move' : 'success'), said);
      say(said); read();
    } catch (e) { if (st.ticket !== t) return; t.signing = false; t.error = e; t.v++; }
    paint();
  }
  function paintTicket() {
    const t = st.ticket;
    ticket.hidden = !t;
    if (!t) { ticketKey = ''; ticketBody.replaceChildren(); return; }
    const key = JSON.stringify([t.kind, t.v, t.reading, t.signing, String(t.error || ''), st.cardsKnown, !!st.snap]);
    if (key === ticketKey) return;
    ticketKey = key;
    const row = (k, v, tone, icon) => { const r = K.el('div', 'ln mw-trow'); r.append(K.L(k, 'hint'), K.sp()); if (icon) r.append(icon); r.append(v && v.nodeType ? v : K.L(v == null || v === '' ? '—' : v, tone)); return r; };
    const d = t.reading ? { title: t.title || 'READING', rows: [], verb: t.verb || 'SIGN' } : t.draw(t);
    ticket.setAttribute('aria-label', d.title);
    const go = K.btn(d.verb, d.tone === 'destructive' ? 'destructive' : 'primary', signTicket);
    K.disable(go, !!d.refused || t.reading || t.signing || !!d.off);
    ticketBody.replaceChildren();
    K.add(ticketBody, [K.sec(d.title, (d.rows || []).filter(Boolean).map(r => (r.nodeType ? r : row(r[0], r[1], r[2], r[3])))),
      t.reading ? K.loading('READING', { quiet: true }) : t.signing ? K.loading('SIGNING', { quiet: true }) : t.error ? K.failed(t.error, null, true) : null,
      K.sp(), K.row(K.btn(d.cancel || 'CANCEL', 'secondary', () => closeTicket()), K.sp(), go)]);
  }

  /* ── The move: THE raid ticket where the planet is another player's ─────
     LEAD (you or a replicant: whose fleet goes) · FROM · TO · TARGET · ORE TO WIN · SHIELD · THEIR COMMAND SHIP ·
     WHILE AWAY (home exposed) · THE PLACE THERE (one visiting fleet a planet) · YOUR COMMAND SHIP · MOVE CHARGE NONE.
     Refused for its true reason: a fleet is there, your Command Ship is offline or destroyed, mined out. */
  function moveTicket() {
    const s = st.snap; if (!s) return;
    const destination = s.planet_id;
    openTicket({
      kind: 'move', door: 'move', title: 'MOVE THE FLEET', verb: 'MOVE', leads: [], lead: null, at: {},
      async load(t) {
        const rows = await roster();
        t.leads = rows.filter(r => r && PLAYER.test(r.player_id || '') && FLEET.test(r.fleet_id || ''));
        if (!t.leads.length) throw new Error('No fleet of yours to move.');
        t.lead = rowOf(t.leads, st.me) || t.leads[0];
        await where(t, t.lead);
      },
      draw: t => drawMove(t, destination),
      sign: t => structAct(t.lead.player_id, 'fleet_move', { fleet_id: t.lead.fleet_id, destination_id: destination }),
      race: {},
    });
  }
  /* Where a lead's fleet stands and its Command Ship, from the fleet's own observation (read once a lead). */
  async function where(t, lead) {
    /* R4: the proof race from arrival for this lead (a raid only: another player's planet). */
    const s0 = st.snap;
    if (t.race && !(lead.player_id in t.race) && s0 && s0.owner && !mine(s0.owner)) {
      t.race[lead.player_id] = null;
      Promise.resolve(S.raidRace(s0.planet_id, lead.player_id)).then(r => { if (st.ticket === t && r && r.planet_id === s0.planet_id) { t.race[lead.player_id] = r; t.v++; paint(); } }, () => {});
    }
    if (t.at[lead.player_id]) return;
    const info = { at: '', cmd: null, ships: 0 };
    try {
      const v = await S.fleetState(lead.fleet_id), f = v && v.snapshot;
      if (f && f.planet_id) {
        info.at = f.planet_id;
        const mine_ = (f.structs || []).filter(u => u.owner === lead.player_id && u.category === 'fleet' && !u.destroyed);
        info.ships = mine_.length; info.cmd = (f.structs || []).find(u => u.owner === lead.player_id && u.is_command) || null;
        /* F11: it heads that planet's raid: moving off ends the raid as retreated (msg_server_fleet_move.go). */
        info.heads = !!f.raiding_fleet && f.raiding_fleet === lead.fleet_id;
      }
    } catch (e) { /* the rows say what is unread */ }
    t.at[lead.player_id] = info;
  }
  function leadPick(t, after) {
    const sel = K.el('select', 'sui-text-label mw-pick');
    sel.setAttribute('aria-label', 'Lead');
    for (const r of t.leads) { const o = K.el('option', null, K.up(r.player_id === st.me ? st.meName || nameOf(r.player_id) : r.name || r.player_id)); o.value = r.player_id; if (r === t.lead) o.selected = true; sel.append(o); }
    sel.addEventListener('change', async () => {
      const next = rowOf(t.leads, sel.value); if (!next || next === t.lead) return;
      t.lead = next; t.reading = true; t.v++; paint();
      await where(t, next);
      if (st.ticket !== t) return;
      t.reading = false; t.v++; paint(); focusTicket();
    });
    return sel;
  }
  function drawMove(t, destination) {
    const s = st.snap || {}, lead = t.lead || {}, info = t.at[lead.player_id] || {}, raid = !!s.owner && !mine(s.owner);
    const ore = (n, tone) => unitVal(oreText(n), tone);
    const here = s.structs || [], visitor = here.find(u => u.category === 'fleet' && u.owner !== s.owner && u.owner !== lead.player_id);
    const home = lead.planet_id || '', at = info.at || '', leaving = !!home && at === home && destination !== home;
    const cmd = info.cmd, cmdWord = !cmd ? (at ? 'NONE' : '—') : cmd.destroyed ? 'DESTROYED' : cmd.online === false ? 'OFFLINE' : 'ONLINE';
    let no = '';
    if (minedOut(s)) no = 'NO · MINED OUT';
    else if (at === destination) no = 'NO · ALREADY THERE';
    else if (visitor) no = 'NO · A FLEET IS THERE';
    else if (cmd && (cmd.destroyed || cmd.online === false)) no = 'NO · YOUR COMMAND SHIP IS ' + cmdWord;
    const gate = commandOf(s), theirs = gate ? K.up(gate[0]) : 'ONLINE';
    const rows = [['LEAD', leadPick(t)], ['FROM · TO', (at ? K.up(K.placeText(at)) : '—') + ' → ' + K.up(K.placeText(destination)), 'primary']];
    if (raid) rows.push(['TARGET', K.up(nameOf(s.owner)) + (tagOf(s.owner) ? ' [' + K.up(tagOf(s.owner)) + ']' : ''), 'destructive']);
    if (no) {
      rows.push(['MOVE HERE', no, 'destructive']);
      if (visitor) rows.push(['ITS ONE PLACE', K.up(nameOf(visitor.owner)) + '\'S FLEET'], ['FREE AGAIN', 'WHEN IT LEAVES', 'hint']);
    } else {
      if (raid) rows.push(['ORE TO WIN', ore(s.stored_ore, 'primary'), null, sprite('alpha-ore', true)], ['SHIELD', K.num(s.planetary_shield)], ['THEIR COMMAND SHIP', theirs, gate ? 'primary' : 'warning']);
      if (leaving) rows.push(['WHILE AWAY', K.up(K.placeText(home)) + ' EXPOSED' + (lead.ore != null ? ' ' + K.num(lead.ore) + ' ORE' : ''), 'warning']);
      if (info.heads && at && at !== home) rows.push(['LEAVING', 'YOUR RAID ON ' + K.up(K.placeText(at)) + ' ENDS · RETREATED', 'warning']);
      rows.push(['THE PLACE THERE', 'FREE · 0 OF 1', 'primary'], ['YOUR COMMAND SHIP', cmdWord, cmdWord === 'ONLINE' ? 'primary' : 'warning'], ['MOVE CHARGE', 'NONE', 'primary']);
      const race = raid && t.race ? t.race[lead.player_id] : null, proof = race ? raceRange(race.est_range_at_our_rate) : '';
      if (raid && proof) rows.push(['PROOF ON ARRIVAL', '≈ ' + proof], ['THEY CAN ANSWER FOR', race.answer_window_seconds == null ? '—' : '≈ ' + K.span(race.answer_window_seconds), 'warning']);
      else if (raid) rows.push(['THE RAID PROOF', 'SIGNS ITSELF ON ARRIVAL']);
    }
    /* The raid is our act: its plan on the commit, in the primary tone (RAID · 124 ORE · NO CHARGE; a FleetMove is not charged). */
    const oreN = Number(s.stored_ore), raidVerb = 'RAID' + (s.stored_ore != null && Number.isFinite(oreN) ? ' · ' + K.num(oreN) + ' ORE' : '') + ' · NO CHARGE';
    return { title: raid && !no ? 'RAID ' + K.up(K.placeText(destination)) : 'MOVE THE FLEET', rows, verb: raid && !no ? raidVerb : raid ? 'RAID' : 'MOVE', tone: null, refused: !!no };
  }

  /* ── RETREAT (a raid of yours, live here) and HOME (your fleet, here after it) ── */
  function fleetHomeTicket(kind) {
    const s = st.snap; if (!s) return;
    const who = kind === 'retreat' ? s.raider_id : visitorOf(s);
    openTicket({
      kind, door: kind, title: kind === 'retreat' ? 'RETREAT' : 'BRING THE FLEET HOME', verb: kind === 'retreat' ? 'RETREAT' : 'HOME', row: null,
      async load(t) {
        const rows = await roster();
        t.row = kindIsFleet ? rows.find(r => r.fleet_id === id) || null : rowOf(rows, who);
        if (!t.row) throw new Error('That fleet is not one this install signs for.');
        t.fleet = kindIsFleet ? id : (kind === 'retreat' && FLEET.test(String(s.raiding_fleet || '')) ? s.raiding_fleet : t.row.fleet_id);
      },
      draw(t) {
        const r = t.row || {}, home = r.planet_id || '', name = K.up(r.player_id === st.me ? st.meName || nameOf(r.player_id) : r.name || nameOf(r.player_id));
        const won = lastRaid(s), took = won && won.status === 'raidSuccessful' && won.attacker === r.player_id ? Number(won.seized_ore) || 0 : 0;
        const rows = [['FLEET', name + '\'S FLEET'], ['FROM · TO', K.up(K.placeText(s.planet_id)) + ' → ' + (home ? K.up(K.placeText(home)) : '—'), 'primary']];
        if (kind === 'retreat') rows.push(['THE RAID ENDS', 'RETREATED', 'warning'], ['ORE WON', 'NONE', 'warning'], ['THE PLACE THERE', 'FREED']);
        else { if (took) rows.push(['ORE TAKEN', K.num(took) + ' · STORED', 'primary']); if (home) rows.push([K.up(K.placeText(home)), 'SHUT AGAIN ON LANDING', 'primary']); }
        rows.push(['CHARGE', 'NONE', 'primary']);
        return { title: kind === 'retreat' ? 'RETREAT · ' + name + '\'S FLEET' : 'BRING THE FLEET HOME', rows, verb: kind === 'retreat' ? 'RETREAT' : 'HOME', tone: kind === 'retreat' ? 'destructive' : null, cancel: kind === 'retreat' ? 'KEEP RAIDING' : 'CANCEL', refused: !home };
      },
      sign: t => structAct(t.row.player_id, kind, { fleet_id: t.fleet }),
    });
  }
  const kindIsFleet = kind === 'fleet';
  /* A fleet of yours that may come home from here: a raid of yours that has ended, or your fleet visiting. */
  function homeable(s) {
    if (!s || ACTIVE.has(s.raid_status) || mine(s.owner)) return false;
    return kindIsFleet ? true : !!visitorOf(s) && mine(visitorOf(s));
  }

  /* ── EXPLORE: your planet has nothing left in the ground (the roster's planet_ore reads 0) ── */
  let drainedFor = '';
  function drained(s) { return !!s && mine(s.owner) && drainedFor === s.planet_id; }
  function readDrained() {
    const s = st.snap; if (!s || !mine(s.owner)) return;
    roster().then(rows => {
      const r = rowOf(rows, s.owner), was = drainedFor;
      drainedFor = r && r.planet_id === s.planet_id && r.planet_ore != null && Number(r.planet_ore) <= 0 ? s.planet_id : '';
      if (was !== drainedFor) paint();
    }, () => {});
  }
  function exploreTicket() {
    const s = st.snap; if (!s) return;
    const field_ = K.entry('Name of the new planet', 'NAME', '', () => {});
    field_.field.maxLength = 25;
    openTicket({
      kind: 'explore', door: 'explore', title: 'EXPLORE', online: null, reading: true,
      /* R10G: PlanetExplore's ReadinessCheck refuses an offline player: read their power from the chain records. */
      async load(t) { t.online = await onlineNow(s.owner); },
      draw(t) {
        const on = (t && t.online) || { online: null, words: '' };
        const lost = s.structs.filter(u => u.category === 'planet' && u.owner === s.owner && !u.destroyed).length;
        const guests = [...new Set(s.structs.filter(u => u.category === 'fleet' && u.owner !== s.owner).map(u => u.owner))];
        const home = s.structs.some(u => u.is_command && u.owner === s.owner);
        return { title: 'EXPLORE · LEAVE ' + K.up(K.placeText(s.planet_id)), verb: 'EXPLORE', tone: 'destructive',
          rows: [['PLANET STRUCTS', lost + ' DESTROYED', lost ? 'destructive' : 'hint'], guests.length ? ['VISITORS SENT HOME', guests.length + ' · ' + guests.map(p => K.up(nameOf(p))).join(', ')] : null,
            ['YOUR FLEET', home ? 'COMES WITH YOU' : 'NOT HOME', home ? 'primary' : 'destructive'], ['STORED ORE', K.num(s.stored_ore) + ' · STAYS YOURS', 'primary'],
            ['GROUND EMPTY', drained(s) ? 'YES' : 'NOT READ', drained(s) ? 'primary' : 'warning'],
            ['YOU ONLINE', on.online === true ? 'YES' : on.online === false ? 'NO · OFFLINE DUE TO POWER' : 'NOT READ', on.online === true ? 'primary' : on.online === false ? 'destructive' : 'warning'],
            on.online === false ? ['REFUSED', on.words, 'destructive'] : null,
            ['CHARGE', 'NONE', 'primary'], row_('NAME', field_)], refused: !home || on.online === false };
      },
      sign: () => structAct(s.owner, 'explore', field_.field.value.trim() ? { name: field_.field.value.trim() } : {}),
    });
  }
  const row_ = (k, node) => { const r = K.el('div', 'ln mw-trow'); r.append(K.L(k, 'hint'), K.sp(), node); return r; };
  /* R10G: whether a player is online as the chain rules it (player_cache.go: load + structsLoad ≤ capacity + the
     station's connection share), from their and their station's records. {online: true | false | null, words}: words
     are the chain's own refusal. */
  async function onlineNow(pid) {
    const n = v => { const k = Number(v); return v == null || v === '' || !Number.isFinite(k) ? null : k; };
    const recOf = async id => { const a = await S.objectRecords([id]), r = ((a && a.records) || []).find(x => x && x.id === id); return r && r.record && !r.error ? r.record : null; };
    const words = 'player (' + pid + ') is offline due to power';
    if (!PLAYER.test(String(pid || ''))) return { online: null, words };
    const rec = await recOf(pid).catch(() => null), g = (rec && rec.gridAttributes) || null, p = (rec && rec.Player) || {};
    if (!g || n(g.capacity) == null || n(g.load) == null) return { online: null, words };
    const sub = /^4-\d{1,9}$/.test(String(p.substationId || '')) ? p.substationId : '';
    const st = sub ? await recOf(sub).catch(() => null) : null, share = sub ? n(st && st.gridAttributes && st.gridAttributes.connectionCapacity) : 0;
    if (share == null) return { online: null, words };
    return { online: n(g.load) + (n(g.structsLoad) || 0) <= n(g.capacity) + share, words };
  }

  /* ── POWER OFF SEVERAL: your online structs by draw, ticked, the headroom they give back ── */
  function shedTicket(picks) {
    const s = st.snap; if (!s) return;
    const plan = shedPlan(s), on = new Set(picks || plan.pick);
    openTicket({
      kind: 'shed', door: 'power', title: 'POWER OFF SEVERAL',
      draw(t) {
        const snap = st.snap || s, p = shedPlan(snap), cmd = p.cmd;
        const freed = p.can.filter(u => on.has(u.id)).reduce((n, u) => n + drawOf(u), 0), after = p.net == null ? null : p.net + freed, cmdNeed = cmd && cmd.online === false && !cmd.destroyed ? drawOf(cmd) : 0;
        const list = K.col(...p.can.map(u => {
          const c = K.chk(shipName(u) + ' · ' + W_(drawOf(u)) + (/extractor/i.test(u.type_name || '') ? ' · NO MINE STEP' : /refinery/i.test(u.type_name || '') ? ' · NO REFINE STEP' : u.defending ? ' · A GUARD' : ''), on.has(u.id), v => { if (v) on.add(u.id); else on.delete(u.id); t.v++; paint(); });
          c.dataset.struct = u.id; return c;
        }));
        list.classList.add('mw-shed');
        return { title: 'POWER OFF SEVERAL' + (cmdNeed ? ' · COMMAND SHIP OFFLINE' : ''), verb: 'POWER OFF ' + on.size, tone: 'destructive', off: !on.size,
          rows: [p.can.length ? list : ['ONLINE', 'NOTHING TO POWER OFF', 'hint'], ['PICKED', on.size + ' · FREES ' + W_(freed)], p.net != null && p.net < 0 ? ['YOU ARE', W_(-p.net) + ' OVER', 'warning'] : null,
            after != null ? ['AFTER', (after >= 0 ? '+' + W_(after) + ' SPARE' : W_(-after) + ' OVER'), after >= 0 ? 'primary' : 'warning'] : null,
            cmdNeed ? ['CMD SHIP NEEDS', W_(cmdNeed) + (after != null && after >= cmdNeed ? ' · OK' : ' · NOT YET'), after != null && after >= cmdNeed ? 'primary' : 'warning'] : null, ['CHARGE', 'NONE', 'primary']] };
      },
      sign: () => structAct(s.owner, 'deactivate_batch', { struct_ids: [...on] }),
    });
  }

  /* ── An Action Bar act: its ticket, the act's own facts from the planet's reading ── */
  const VERB = { activate: 'POWER ON', deactivate: 'POWER OFF', defend: 'GUARD', defense_clear: 'STOP GUARDING', deploy: 'MOVE', stealth_activate: 'STEALTH ON', stealth_deactivate: 'REVEAL',
    attack: 'FIRE', trash: 'SCRAP', build: 'BUILD', build_cancel: 'CANCEL BUILD', generator_infuse: 'CONSUME' };
  const HARSH = new Set(['deactivate', 'defense_clear', 'attack', 'trash', 'build_cancel', 'generator_infuse']);
  /* AS: a shot into a siege's ladder (their Command Ship or one of its guards): the target and the plan's first guard
     in line, from the siege plan; null when the target is not part of a siege the window holds. The shot itself is
     mcp_in_reach's (M9: drawAct), the ladder only says who is next. */
  function siegeFire(s, args) {
    const p = st.siege;
    if (!p || p.error || !p.their_cmd || !s || p.planet_id !== s.planet_id || !shutHere(s)) return null;
    const c = Object.assign({ is_cmd: true }, p.their_cmd), guards = (p.guards || []).filter(g => g.blocks && (g.health == null || g.health > 0)).sort((x, y) => (x.order || 0) - (y.order || 0));
    const target = args.target_id === c.struct_id ? c : guards.find(g => g.struct_id === args.target_id) || null;
    if (!target) return null;
    /* A guard is not blocked for itself; it is struck straight. */
    const blocker = target.is_cmd ? guards[0] || null : null;
    return { target, blocker };
  }
  /* M9: a plain FIRE's shot as the chain resolves it (mcp_in_reach, r4_reads.rs shot_at): the armed weapon's reading
     when the drawer already holds it, else read now. A refusal comes back as { error } in the backend's words. */
  function fireReach(args) {
    const s = st.snap, wk = args.weapon || 'primary';
    if (!s) return Promise.resolve({ error: 'The planet is not read yet.' });
    if (st.reach && st.reachKey === s.planet_id + '|' + args.attacker_id + '|' + wk) return Promise.resolve(st.reach);
    return Promise.resolve(S.inReach(s.planet_id, args.attacker_id, wk)).then(r => (r && Array.isArray(r.targets) ? r : { error: 'In reach unavailable.' }), e => ({ error: String((e && e.message) || e) }));
  }
  function actTicket(player, action, args, reply) {
    const s = st.snap || { structs: [] };
    openTicket({
      kind: 'act', door: 'act', title: VERB[action] || K.up(action), reply, rows: null,
      async load(t) {
        const fire = action === 'attack';
        const [rows, reach] = await Promise.all([roster().catch(() => []), fire ? fireReach(args) : null]);
        t.rosterRows = rows; if (fire) t.reach = reach;
      },
      draw: t => drawAct(t, player, action, args),
      sign: async t => { const r = await structAct(player, action, args); if (t.reply) { const f = t.reply; t.reply = null; f(true, r); } return r; },
    });
    void s;
  }
  function drawAct(t, player, action, args) {
    const s = st.snap || { structs: [] }, find = sid => s.structs.find(u => u.id === sid) || null;
    const u = find(args.struct_id || args.defender_id || args.attacker_id), ty = typeOf(u), have = chargeOf(player, t.rosterRows), net = spare(s);
    const rows = [], verb = VERB[action] || K.up(action);
    let title = verb + (u ? ' · ' + shipName(u) : '');
    if (action === 'activate') {
      rows.push(['YOU', net == null ? '—' : net >= 0 ? 'ONLINE · ' + W_(net) + ' SPARE' : W_(-net) + ' OVER', net != null && net < drawOf(u) ? 'warning' : 'primary'], ['IT DRAWS', W_(drawOf(u))]);
      if (u && u.is_command && ACTIVE.has(s.raid_status) && mine(s.owner)) rows.push(['THE RAID', 'CAN\'T WIN WHILE ONLINE', 'primary']);
      if (u && u.is_command) rows.push(['YOUR FLEET', 'CAN MOVE AGAIN', 'primary']);
      rows.push(chargeRow(ty.activate_charge, have));
    } else if (action === 'deactivate') {
      if (/extractor/i.test((u && u.type_name) || '')) rows.push(['TODAY\'S MINE STEP', 'NOT FINISHED', 'warning']);
      if (/refinery/i.test((u && u.type_name) || '')) rows.push(['TODAY\'S REFINE STEP', 'NOT FINISHED', 'warning']);
      if (u && u.is_command && mine(s.owner)) rows.push(['THE PLANET', 'OPEN TO A RAID', 'destructive']);
      rows.push(['FREES', W_(drawOf(u)), 'primary'], ['POWER ON AGAIN', (ty.activate_charge || 0) + ' CHARGE'], ['CHARGE', 'NONE', 'primary']);
    } else if (action === 'defend') {
      const ward = find(args.protected_id), was = u && u.protects ? find(u.protects) : null, same = !!ward && !!u && ward.ambit === u.ambit;
      title = 'GUARD · ' + shipName(u);
      rows.push(['PROTECTS', ward ? shipName(ward) + ' · ' + AMB(ward.ambit) : '—'], ['NOW GUARDS', was ? shipName(was) : 'NOTHING'], ['BLOCKS', same ? 'YES · BOTH IN ' + AMB(u.ambit) : 'NO · NOT IN ' + AMB(ward && ward.ambit), same ? 'primary' : 'warning'],
        ['COUNTERS', Number(ty.counter_attack) > 0 ? 'SHOTS AT IT · ' + ty.counter_attack + ' BACK' : 'NO'], ['YOU', overloadedNow(s, player) ? 'OVERLOADED' : 'ONLINE', overloadedNow(s, player) ? 'destructive' : 'primary'], chargeRow(ty.defend_change_charge, have));
    } else if (action === 'defense_clear') {
      const ward = u && u.protects ? find(u.protects) : null, rest = ward ? guardsOf(s, ward).filter(x => x.id !== u.id) : [];
      rows.push(['STOPS GUARDING', ward ? shipName(ward) : '—']);
      if (ward) rows.push([shipName(ward) + ' THEN', rest.length ? rest.length + ' GUARD' + (rest.length > 1 ? 'S' : '') + ' LEFT' : 'NO GUARD IN ' + AMB(ward.ambit), rest.length ? null : 'warning']);
      rows.push(chargeRow(ty.defend_change_charge, have));
    } else if (action === 'deploy') {
      const to = String(args.ambit || '').toLowerCase(), from = String((u && u.ambit) || '').toLowerCase(), lost = u ? guardsOf(s, u).filter(g => g.ambit === u.ambit && g.ambit !== to) : [];
      rows.push(['FROM · TO', AMB(from) + ' → ' + AMB(to), 'primary'], ['SLOT', u && u.is_command ? 'COMMAND · ONE PER FLEET' : String((Number(args.slot) || 0) + 1)]);
      if (u && u.is_command && Number(ty.primary_weapon_ambits) === 32) rows.push(['ITS GUN THEN', 'HITS ' + AMB(to) + ' ONLY']);
      for (const g of lost) rows.push([shipName(g) + '\'S BLOCK', 'LOST · ' + shipName(g) + ' IN ' + AMB(g.ambit), 'warning']);
      rows.push(chargeRow(ty.move_charge, have));
    } else if (action === 'stealth_activate') {
      rows.push(['HIDDEN', 'FROM OTHER AMBITS', 'primary'], ['STILL HIT', 'FROM ' + AMB(u && u.ambit)], ['FIRING', 'REVEALS IT', 'warning'], chargeRow(ty.stealth_activate_charge, have));
    } else if (action === 'stealth_deactivate') {
      rows.push(['THEN', 'ANY AMBIT CAN HIT IT', 'warning'], chargeRow(ty.stealth_activate_charge, have));
    } else if (action === 'attack') {
      /* M9: the shot as the chain resolves it (mcp_in_reach), read the same as the object page's FIRE (objects.js),
         into a siege's ladder or not: whether it connects and why it may not, the first same-ambit guard taking the WHOLE
         volley and the target nothing, what lands after armour (a landed volley does at least 1), the counters before and
         after, recoil, the planet's cannon, and what is left of the shooter. In a siege the ladder adds who is next in line
         (mcp_siege_plan). Unread, it says so and guesses no health. */
      const sf = siegeFire(s, args), tgt = find(args.target_id), second = args.weapon === 'secondary', r = t.reach && !t.reach.error && Array.isArray(t.reach.targets) ? t.reach : null;
      const x = r ? r.targets.find(y => y.struct_id === args.target_id) || null : null;
      const n = v => { const k = Number(v); return v == null || v === '' || typeof v === 'boolean' || !Number.isFinite(k) ? null : k; };
      const int = v => (n(v) == null ? '—' : String(Math.round(n(v))));
      const pct = v => (n(v) == null ? '—' : Math.round(n(v) * 100) + '%');
      /* A struct on the map by its own name; one the map does not hold (a siege's ladder) by its type and id. */
      const who = (id, type) => { const v = id && find(id); return v ? shipName(v) : id ? shortType(type) + ' ' + id : '—'; };
      const named = p => (p ? who(p.struct_id, p.type_name) : '—');
      const tp = x || (sf && sf.target) || null, me = who(args.attacker_id, (r && r.struct_type) || (u && u.type_name));
      const label = (r && (r.weapon_label || r.weapon_name)) || (second ? ty.secondary_weapon_label || ty.secondary_weapon : ty.primary_weapon_label || ty.primary_weapon) || (second ? 'SECONDARY' : 'PRIMARY');
      const dmg = r ? r.damage : second ? ty.secondary_weapon_damage : ty.primary_weapon_damage, shots = n(r ? r.shots : second ? ty.secondary_weapon_shots : ty.primary_weapon_shots) || 1;
      const fleetTarget = tgt ? tgt.category === 'fleet' : !!sf;   /* a siege's ladder is their Command Ship and its guards */
      title = 'FIRE · ' + me + ' → ' + who(args.target_id, tp && tp.type_name);
      rows.push(['WEAPON', K.up(String(label).replace(/([a-z])([A-Z])/g, '$1 $2')) + ' · ' + int(dmg) + (shots > 1 ? ' × ' + shots : '') + ' DAMAGE'
        + (r && r.control && r.control !== '?' ? ' · ' + K.up(r.control) : '') + (r && r.armour_piercing ? ' · PIERCES ARMOUR' : '')]);
      if (u && u.hidden) rows.push(['STEALTH', 'FIRING REVEALS IT', 'warning']);
      const amb = (tp && tp.ambit) || (tgt && tgt.ambit);
      rows.push(['TARGET', who(args.target_id, tp && tp.type_name) + (amb ? ' · ' + AMB(amb) : '') + ' · ' + int(tp ? tp.health : tgt && tgt.health)]);
      /* The ladder after the struct this volley lands on: the next guard in line, then their Command Ship. */
      const nextRow = hitId => {
        const p = st.siege; if (!sf || !p || !hitId) return null;
        const line = (p.guards || []).filter(g => g.blocks && (g.health == null || g.health > 0)).sort((a, b) => (a.order || 0) - (b.order || 0)), i = line.findIndex(g => g.struct_id === hitId);
        const nx = i < 0 ? null : line[i + 1] || (p.their_cmd && p.their_cmd.struct_id !== args.target_id ? p.their_cmd : null);
        return nx ? ['NEXT IN LINE', who(nx.struct_id, nx.type_name) + ' · ' + int(nx.health) + ' OF ' + int(nx.max_health)] : null;
      };
      if (!x || x.lands_on == null) {
        const why = t.reach === undefined ? ['READING', 'hint'] : t.reach && t.reach.error ? ['NOT READ · ' + t.reach.error, 'hint'] : r && !x ? ['NOT IN REACH OF THIS WEAPON', 'warning'] : ['—', 'hint'];
        /* Unread, a siege's ladder still knows its first guard in line (the plan's reading, not a guess). */
        const hit = x ? named(x) : sf && sf.blocker ? who(sf.blocker.struct_id, sf.blocker.type_name) + ' · GUARD · FIRST IN LINE' : who(args.target_id, tp && tp.type_name);
        rows.push(['THE HIT LANDS ON', hit], ['LIKELY', why[0], why[1]], nextRow(sf && (sf.blocker || sf.target).struct_id),
          ['IT CONNECTS', '—'], ['FIRES BACK', '—'], ['PLANET CANNON', '—'], ['YOU AFTER', '—']);
      } else {
        const on = x.lands_on, blocked = !!x.blocker, d = x.damage || {}, spread = n(d.min) != null && n(d.max) != null && d.min !== d.max ? ' · ' + d.min + '–' + d.max + ' DMG' : '';
        rows.push(['THE HIT LANDS ON', named(on) + (blocked ? ' · GUARD · TAKES THE WHOLE VOLLEY' : ''), blocked ? 'warning' : null]);
        rows.push(['LIKELY', x.dies_before_firing ? 'NOTHING · THE COUNTERS KILL IT FIRST'
          : named(on) + ' ' + int(on.health) + ' → ' + int(x.health_after) + (x.health_after === 0 ? ' · DESTROYED' : '') + spread
            + (x.pierced ? ' · ARMOUR PIERCED' : n(x.armour) ? ' · ARMOUR −' + x.armour : '') + (blocked ? ' · ' + named(x) + ' UNTOUCHED' : '')
            + (n(x.kill_chance) > 0 && n(x.kill_chance) < 1 ? ' · KILL ' + pct(x.kill_chance) : ''),
          x.dies_before_firing ? 'destructive' : x.health_after === 0 ? 'primary' : null]);
        rows.push(nextRow(on.struct_id));
        const why = [n(x.evade_unit) > 0 ? 'IT DODGES ' + K.up(r.control || '') + ' ' + pct(x.evade_unit) : '', n(x.evade_jammed) > 0 ? 'JAMMED ' + pct(x.evade_jammed) : '',
          n(r.shots) > 1 && n(r.guaranteed) < n(r.shots) ? int(r.guaranteed) + ' OF ' + int(r.shots) + ' SHOTS SURE' + (Array.isArray(r.success) ? ' · ' + r.success[0] + '/' + r.success[1] + ' EACH' : '') : ''].filter(Boolean);
        rows.push(['IT CONNECTS', (n(x.hit_chance) >= 1 ? 'ALWAYS' : pct(x.hit_chance)) + (why.length ? ' · ' + why.join(' · ') : ''), n(x.hit_chance) < 1 ? 'warning' : 'primary']);
        const cs = Array.isArray(x.counters) ? x.counters : [];
        rows.push(['FIRES BACK', cs.length ? cs.map(c => named(c) + ' ' + c.damage + (c.when === 'after' ? ' AFTER' : '')).join(' · ') : 'NONE', cs.length ? 'warning' : 'primary']);
        rows.push(['PLANET CANNON', n(x.cannon) ? x.cannon + ' ON YOU' : fleetTarget ? 'NO · A FLEET TARGET' : 'NONE', n(x.cannon) ? 'warning' : 'primary']);
        const a = r.attacker || {};
        rows.push(['YOU AFTER', me + ' ' + int(a.health) + ' → ' + int(x.attacker_after) + (n(x.recoil) ? ' · RECOIL ' + x.recoil : '') + (x.attacker_dies ? ' · DESTROYED' : ''),
          x.attacker_dies ? 'destructive' : n(x.attacker_after) < n(a.health) ? 'warning' : null]);
      }
      const cost = n(second ? ty.secondary_weapon_charge : ty.primary_weapon_charge);
      rows.push(chargeRow(cost != null ? cost : r && r.charge, have));
    } else if (action === 'trash') {
      rows.push(['DESTROYED', 'FOR GOOD', 'destructive'], ['GIVES BACK', 'NOTHING', 'warning'], ['SLOT', AMB(u && u.ambit) + ' · FREE']);
      if (u && u.online !== false && u.built !== false) rows.push(['FREES', W_(drawOf(u)), 'primary']);
      rows.push(chargeRow(ty.build_charge, have));
    } else if (action === 'build') {
      const bt = Object.values(s.struct_types || {}).find(x => String(x.type_name || x.class_name).toLowerCase() === String(args.struct_type || '').toLowerCase()) || {};
      title = 'BUILD · ' + K.up(args.struct_type || '—');
      rows.push(['WHERE', AMB(args.ambit) + ' · SLOT ' + ((Number(args.slot) || 0) + 1)], ['YOU', net == null ? '—' : net >= 0 ? 'ONLINE · ' + W_(net) + ' SPARE' : W_(-net) + ' OVER', net != null && net < 0 ? 'destructive' : 'primary'],
        bt.build_draw != null ? ['IT DRAWS', W_(bt.build_draw)] : null, ['THEN', 'PROOF IN THE WORK QUEUE'], chargeRow(bt.build_charge != null ? bt.build_charge : 1, have));
    } else if (action === 'build_cancel') {
      rows.push(['THE BUILD', 'LOST', 'destructive'], ['SLOT', AMB(u && u.ambit) + ' · FREE'], u ? ['STOPS DRAWING', W_(drawOf(u))] : null, ['CHARGE', 'NONE', 'primary']);
    } else if (action === 'generator_infuse') {
      const ua = Number(String(args.amount || '').replace(/ualpha$/, '')) || 0;
      rows.push(['ALPHA', ua ? K.grams(ua) : '—'], ['INTO', shipName(u)], ['GIVES BACK', 'NOTHING', 'warning'], ['CHARGE', 'NONE', 'primary']);
    }
    if (player !== s.owner && player !== st.me) rows.push(['SIGNED FOR', K.up(nameOf(player))]);
    return { title, rows, verb, tone: HARSH.has(action) ? 'destructive' : null, cancel: action === 'build_cancel' ? 'KEEP BUILDING' : 'CANCEL' };
  }
  function overloadedNow(s, pid) { return pid === s.owner ? s.owner_overloaded === true : pid === s.raider_id ? s.raider_overloaded === true : false; }

  /* ── RESPOND: a raid on you, its three acts in order, and the race ───── */
  function respondBody(s) {
    const plan = shedPlan(s), cmd = plan.cmd, ty = typeOf(cmd), have = s.owner_charge == null ? null : Number(s.owner_charge), need = Number(ty.activate_charge) || 0;
    const off = !!cmd && !cmd.destroyed && cmd.online === false;
    const cmdWord = !cmd ? 'AWAY' : cmd.destroyed ? 'DESTROYED' : off ? 'OFFLINE' : 'ONLINE';
    const age = Number(s.block_start_raid) > 0 && st.height >= Number(s.block_start_raid) ? st.height - Number(s.block_start_raid) : null;
    const wait = off && need && have != null ? Math.max(0, need - have) : null;
    const guards = s.structs.filter(u => u.owner === s.owner && u.category === 'fleet' && livingU(u) && u.online !== false && cmd && u.id !== cmd.id).sort((a, b) => (a.ambit === (cmd && cmd.ambit) ? 0 : 1) - (b.ambit === (cmd && cmd.ambit) ? 0 : 1));
    const g = guards[0], gty = typeOf(g), guarded = cmd ? guardsOf(s, cmd).length : 0;
    const fact_ = (k, v, tone) => K.kv(k, v, tone);
    const step = (n, label, words_, verb, act, done) => {
      const r = K.col(K.tight(K.L(String(n), 'hint'), K.L(label, done ? 'hint' : 'primary'), ...(act && !done ? [] : [K.sp(), K.L(words_, 'hint')])), act && !done ? K.tight(K.L(words_), K.sp(), K.btn(verb, 'secondary', act)) : null);
      r.dataset.step = String(n); return r;
    };
    /* R4: the race in seconds: the raider's proof (mcp_raid_race: their rate when knowable, else ours) against how long
       your three signs take to land (one a block, the power-on waiting for its charge). Unread, it is drawn in blocks. */
    const r = raceFor(s), their = r && (r.est_range_at_their_rate || r.est_range_at_our_rate);
    const youBlocks = (plan.pick.length ? 1 : 0) + (off ? Math.max(1, wait || 0) : 0) + (g && cmd && !cmd.destroyed && !guarded ? Math.max(1, Number(gty.defend_change_charge) || 0) : 0);
    const spb = (r && Number(r.secs_per_block)) || window.StructsUnits.blockSecs(), youSecs = youBlocks ? Math.round(youBlocks * spb) : null;
    const race = their ? raceStrip(K.up(nameOf(s.raider_id)), their, youSecs, r.answer_basis === 'our_rate')
      : K.col(K.tight(K.L('RACE', 'hint'), K.sp(), K.L('IN BLOCKS', 'hint')),
        K.tight(K.L(K.up(nameOf(s.raider_id)), 'destructive'), K.sp(), K.L(age == null ? '—' : 'RAID ' + K.num(age) + ' BLOCKS IN', 'destructive')),
        K.tight(K.L('YOU', 'primary'), K.sp(), K.L(off ? (wait ? 'CHARGE IN ' + wait + ' BLOCKS' : 'CHARGE READY') : cmdWord, 'primary')));
    race.dataset.race = '1';
    return [K.tight(K.L(K.num(s.stored_ore) + ' ORE AT STAKE', 'warning')), fact_('COMMAND SHIP', cmdWord, off || !cmd || cmd.destroyed ? 'warning' : 'primary'),
      plan.net != null ? fact_('POWER', plan.net < 0 ? W_(-plan.net) + ' OVER' : W_(plan.net) + ' SPARE', plan.net < 0 ? 'warning' : 'primary') : null,
      fact_('CHARGE', have == null ? '—' : K.charge(have) + ' OF 5'), race,
      step(1, plan.pick.length ? 'POWER OFF ' + plan.pick.length : 'POWER OFF', plan.pick.length ? W_(plan.freed) + ' · NO CHARGE' : plan.need ? 'NOTHING TO GIVE' : 'NOT NEEDED', 'POWER OFF', () => shedTicket(plan.pick), !plan.pick.length),
      step(2, 'POWER ON CMD SHIP', off ? (need ? need + ' CHARGE' : 'NO CHARGE') : cmdWord, 'POWER ON', () => actTicket(s.owner, 'activate', { struct_id: cmd.id }), !off),
      step(3, 'GUARD IT' + (g ? ' · ' + shipName(g) : ''), guarded ? guarded + ' GUARDING' : g ? (gty.defend_change_charge ? gty.defend_change_charge + ' CHARGE' : 'NO CHARGE') : 'NO SHIP TO GUARD', 'GUARD',
        g && cmd ? () => actTicket(s.owner, 'defend', { defender_id: g.id, protected_id: cmd.id }) : null, !g || !cmd || cmd.destroyed),
      plan.can.length ? K.tight(K.link('CHANGE WHAT GOES OFF', () => shedTicket(plan.pick))) : null];
  }

  /* ── R4: the raid race (mcp_raid_race) and the armed weapon's IN REACH (mcp_in_reach) ── */
  function raceFor(s) { const r = st.race; return r && s && r.planet_id === s.planet_id ? r : null; }
  /* Seconds as the canvas says a range: "40–90 S", "2–5 MIN". */
  function raceRange(lohi) {
    if (!Array.isArray(lohi) || lohi.length !== 2 || lohi.some(x => !Number.isFinite(Number(x)))) return '';
    const [lo, hi] = lohi.map(Number);
    if (hi < 120) return Math.round(lo) + '–' + Math.round(hi) + ' S';
    if (lo >= 60 && Math.round(lo / 60) === Math.round(hi / 60)) return K.span(hi);
    return lo < 60 ? Math.round(lo) + ' S–' + K.span(hi) : Math.round(lo / 60) + '–' + K.span(hi);
  }
  function readRace() {
    const s = st.snap;
    if (!s || !ACTIVE.has(s.raid_status)) { if (st.race) { st.race = null; st.raceKey = ''; } return; }
    const key = s.planet_id + '@' + s.block_start_raid, now = Date.now();
    if (key === st.raceKey && now - st.raceAt < 15000) return;
    st.raceKey = key; st.raceAt = now;
    Promise.resolve(S.raidRace(s.planet_id)).then(r => {
      if (dead || st.raceKey !== key || !r || r.planet_id !== s.planet_id) return;
      st.race = r; st.raceAt = Date.now(); drawerKey = ''; paint();
    }, () => { if (st.raceKey === key) st.raceAt = now; });
  }
  /* The RACE strip: the raider's proof window as a bar against your answer, in seconds on one scale. */
  function raceStrip(who, lohi, youSecs, ourRate) {
    const [lo, hi] = lohi.map(Number), top = Math.max(hi, youSecs || 0, 1);
    const bar = (a, b, tone) => { const box = el('span', 'mw-race-bar'), fill = el('span', 'mw-race-fill mod-' + tone); fill.style.left = (100 * a / top).toFixed(1) + '%'; fill.style.width = Math.max(1, 100 * (b - a) / top).toFixed(1) + '%'; box.append(fill); return box; };
    const line = (label, tone, b, sub) => { const r = K.tight(K.L(label, 'hint'), b, K.L(sub, 'hint')); r.classList.add('mw-race'); return r; };
    return K.col(K.tight(K.L('RACE · SECONDS', 'hint'), K.sp(), ourRate ? K.L('AT OUR RATE', 'hint') : null, K.L('0 · ' + Math.round(top / 2) + ' · ' + Math.round(top), 'hint')),
      line(who, 'raider', bar(lo, hi, 'raider'), raceRange([lo, hi])),
      line('YOU', 'you', youSecs == null ? bar(0, 0, 'you') : bar(0, youSecs, 'you'), youSecs == null ? '—' : youSecs + ' S'));
  }
  /* A weapon armed in the map: its IN REACH beside the map (never over a struct), the drawer the player had restored after. */
  function armedReach() {
    const a = st.armed, s = st.snap;
    if (!a || a.action !== 'attack' || !s) {
      if (st.drawer === 'reach') { const back = st.reachWas; st.reachWas = null; st.reach = null; st.reachKey = ''; st.drawer = back || null; drawerKey = ''; paint(); }
      return;
    }
    const key = s.planet_id + '|' + a.struct + '|' + a.weapon;
    if (st.drawer !== 'reach') { st.reachWas = st.drawer; }
    /* AS: a shut planet of someone else's: the siege's ladder for the armed struct's owner, beside IN REACH. */
    const lead = ownerOfStruct(s, a.struct), skey = s.planet_id + '|' + lead;
    if (shutHere(s) && PLAYER.test(String(lead || '')) && skey !== st.siegeKey) {
      st.siegeKey = skey; st.siege = null;
      Promise.resolve(S.siegePlan(s.planet_id, lead)).then(p => { if (!dead && st.siegeKey === skey) { st.siege = p && p.planet_id === s.planet_id ? p : { error: 'Siege plan unavailable.' }; drawerKey = ''; paint(); } },
        e => { if (!dead && st.siegeKey === skey) { st.siege = { error: String((e && e.message) || e) }; drawerKey = ''; paint(); } });
    } else if (!shutHere(s)) { st.siege = null; st.siegeKey = ''; }
    if (key !== st.reachKey) {
      st.reachKey = key; st.reach = null;
      Promise.resolve(S.inReach(s.planet_id, a.struct, a.weapon)).then(r => { if (!dead && st.reachKey === key) { st.reach = r && Array.isArray(r.targets) ? r : { error: 'In reach unavailable.' }; drawerKey = ''; paint(); } },
        e => { if (!dead && st.reachKey === key) { st.reach = { error: String((e && e.message) || e) }; drawerKey = ''; paint(); } });
    }
    /* Opened without taking the focus: the map keeps the keyboard while it waits for a target. */
    st.drawer = 'reach'; drawerKey = ''; paint();
  }
  function reachTitle() { const r = st.reach; if (siegeOn()) return 'WHO SOAKS THE SHOT · IN ORDER'; return 'IN REACH' + (r && r.damage != null ? ' · ' + r.damage + (Number(r.shots) > 1 ? ' × ' + r.shots : '') + ' DMG A SHOT' : ''); }
  function reachBody() {
    const r = st.reach, s = st.snap, a = st.armed;
    if (siegeOn()) return siegeBody();
    if (!r) return [K.loading('READING WHAT IT REACHES', { quiet: true })];
    if (r.error) return [K.failed(r.error)];
    const guards = r.targets.reduce((n, t) => n + ((t.guards && t.guards.length) || 0), 0), away = s && !s.structs.some(u => u.owner === s.owner && u.category === 'fleet' && livingU(u));
    const facts = [K.kv('GUARDS', guards ? String(guards) : 'NONE' + (away ? ' · FLEET AWAY' : ''), guards ? 'warning' : 'primary')];
    if (r.cannon_fires_back) facts.push(K.kv('EVERY SHOT', 'PDC FIRES ' + r.cannon_fires_back + ' BACK', 'warning'));
    /* R10G: the shooter refused outright (it or its owner offline), in the chain's words; and what stands beyond where
       it may reach (isReachable: from home, the first fleet in line; from the back of the line, the fleets next to it). */
    if (r.ready === false && r.refusal) facts.push(K.kv('REFUSED', String(r.refusal), 'destructive'));
    const lineWords = r.reach_rule === 'neighbours' ? 'ONLY THE FLEETS NEXT TO YOURS' : r.reach_rule === 'first_visitor' ? 'ONLY THE FIRST FLEET IN LINE' : '';
    const beyond = Number(r.beyond_line) > 0 && lineWords ? K.tight(K.L(r.beyond_line + ' BEYOND · ' + lineWords, 'hint')) : null;
    if (!r.targets.length) return [...facts, K.empty('NOTHING IN REACH'), beyond];
    const EFFECT = { cmd: ['RAID WINDOW', 'primary'], cannon: ['CANNON GOES', 'primary'] };
    const rows = r.targets.slice(0, 12).map(t => {
      const eff = t.effect === 'shield' ? ['SHIELD −' + (t.shield_drop || ''), 'primary'] : EFFECT[t.effect] || null;
      const odds = Number(t.evade) > 0 ? Math.round(100 * (1 - Number(t.evade))) + '%' : null;
      const line = K.tight(K.L(K.up(t.type_name || t.struct_id)), t.blocked_by && t.blocked_by.length ? K.L('BLOCKED', 'warning') : null, eff ? K.L(eff[0], eff[1]) : null, K.sp(),
        odds ? K.L(odds, 'hint') : null, t.fires_back ? K.L('BACK ' + t.fires_back, 'warning') : null, K.L(t.shots_to_kill == null ? '—' : String(t.shots_to_kill)));
      line.dataset.target = t.struct_id;
      const go = a && s ? K.link('', () => actTicket(ownerOfStruct(s, a.struct), 'attack', { attacker_id: a.struct, target_id: t.struct_id, weapon: a.weapon })) : null;
      if (go) { go.replaceChildren(line); go.setAttribute('aria-label', 'Fire at ' + (t.type_name || t.struct_id)); go.classList.add('mw-reach-row'); return go; }
      return line;
    });
    return [...facts, K.tight(K.sp(), K.L('SHOTS TO KILL', 'hint')), ...rows, r.out_of_reach ? K.tight(K.L(r.out_of_reach + ' OUT OF REACH', 'hint')) : null, beyond];
  }
  function ownerOfStruct(s, sid) { const u = s.structs.find(x => x.id === sid); return (u && u.owner) || st.me; }

  /* ── AS: a siege (canvas MapWin-Siege-Target / -Fire) ────────────────────
     Someone else's planet whose Command Ship is home, online and on station is shut: the raid clock cannot arm until
     that Command Ship dies. With a weapon armed at it, the drawer is the siege's ladder: AIM AT their Command Ship, then
     who soaks the shot in order (the first ready guard in its ambit, by id), each with its health and the shots it
     takes, what stands in another ambit and cannot block, what one shot does and draws back, the other hulls, and the
     charge race: your shots and proof against their answer and their rebuild (mcp_siege_plan). */
  const shutHere = s => !!s && !!s.owner && !mine(s.owner) && s.owner_defenses_secure === true;
  const siegeOn = () => { const p = st.siege, s = st.snap; return !!p && !!s && shutHere(s) && (!!p.error || (p.planet_id === s.planet_id && !p.open && !!p.their_cmd)); };
  const shortType = t => { const n = K.structName(t || '', true); return !n || n === '—' ? K.up(t || '—') : n; };
  const hpWords = u => (u && u.health != null ? u.health + '/' + (u.max_health == null ? '—' : u.max_health) : '—');
  function siegeRange(lohi) { return raceRange(lohi) || '—'; }
  function siegeBody() {
    const p = st.siege, r = st.reach && Array.isArray(st.reach.targets) ? st.reach : null, s = st.snap, a = st.armed, c = p.their_cmd;
    if (p.error) return [K.failed(p.error)];
    /* The plan's own counts when the armed struct is the plan's shooter; else the rules' shots for this weapon (IN REACH). */
    const same = !!p.shooter && !!a && p.shooter.struct_id === a.struct;
    const tgt = id => (r ? r.targets.find(t => t.struct_id === id) || null : null);
    const shots = id => { if (same) { const n = (p.shots || []).filter(x => x.hit === id).length; return n || null; } const t = tgt(id); return t && t.shots_to_kill != null ? t.shots_to_kill : null; };
    const fire = id => (a && s ? () => actTicket(ownerOfStruct(s, a.struct), 'attack', { attacker_id: a.struct, target_id: id, weapon: a.weapon }) : null);
    const row = (kids, id, label) => { const line = K.tight(...kids); line.dataset.target = id; const act = fire(id); if (!act) return line; const go = K.link('', act); go.replaceChildren(line); go.setAttribute('aria-label', label); go.classList.add('mw-reach-row'); return go; };
    const live = (p.guards || []).filter(g => g.blocks && (g.health == null || g.health > 0)).sort((x, y) => (x.order || 0) - (y.order || 0));
    const out = [K.tight(K.sp(), K.L('SHOTS', 'hint'))];
    out.push(row([K.L('AIM AT', 'hint'), K.L('CMD SHIP ' + c.struct_id + ' · ' + hpWords(c) + ' · ' + AMB(c.ambit), 'accent')], c.struct_id, 'Fire at their Command Ship'));
    const ladder = [...live.map(g => ({ id: g.struct_id, name: shortType(g.type_name) + ' ' + g.struct_id, hp: hpWords(g) })), { id: c.struct_id, name: 'CMD SHIP ' + c.struct_id, hp: hpWords(c) }];
    ladder.forEach((x, i) => { const n = shots(x.id); out.push(row([K.L(String(i + 1), 'hint'), K.L(x.name), K.L(x.hp, 'hint'), K.L(i === 0 ? 'NEXT' : 'THEN', i === 0 ? 'warning' : 'hint'), K.sp(), K.L(n == null ? '—' : String(n))], x.id, 'Fire at ' + x.name)); });
    for (const g of (p.guards || []).filter(g => !g.blocks && g.why_not !== 'away')) out.push(K.tight(K.L('–', 'hint'), K.L(shortType(g.type_name) + ' ' + g.struct_id, 'hint'), K.L(hpWords(g), 'hint'), K.L(g.why_not === 'offline' ? 'OFFLINE · NO' : AMB(g.ambit) + ' · NO', 'hint')));
    const sh = p.shooter, t0 = tgt(live.length ? live[0].struct_id : c.struct_id);
    const dmg = r && r.damage != null ? r.damage * (Number(r.shots) > 1 ? Number(r.shots) : 1) : same && sh ? sh.damage * (sh.shots || 1) : null;
    const always = same ? !!(sh && sh.certain && sh.hit_chance >= 1) : !!(t0 && !(Number(t0.evade) > 0));
    const back = same ? p.counters_first_shot : t0 ? t0.fires_back : null;
    out.push(K.kv('A SHOT', (dmg == null ? '—' : dmg + ' DMG') + ' · ' + (always ? 'ALWAYS HITS' : t0 && Number(t0.evade) > 0 ? Math.round(100 * (1 - Number(t0.evade))) + '% HITS' : '—') + ' · ' + (back == null ? '—' : back) + ' BACK', back ? 'warning' : 'primary'));
    const others = Array.isArray(p.others) ? p.others : [];
    if (others.length) out.push(K.kv('OTHERS', others.slice(0, 3).map(o => shortType(o.type_name) + (o.dies_at_shot != null ? ' DIES' : ' ' + (o.back_per_shot == null ? '—' : o.back_per_shot) + ' BACK')).join(' · ')));
    /* The charge race, minutes from arrival on one scale. */
    const kill = p.kill_seconds != null ? Number(p.kill_seconds) : null, seized = Array.isArray(p.seized_seconds_range) ? p.seized_seconds_range.map(Number) : null;
    const ans = p.their_answer, ansAt = ans && ans.kill_seconds != null ? Number(ans.kill_seconds) : null, rebuilt = Array.isArray(p.rebuilt_seconds_range) ? p.rebuilt_seconds_range.map(Number) : null;
    const top = Math.max(60, ...[kill, seized && seized[1], ansAt, rebuilt && rebuilt[1]].filter(x => x != null && Number.isFinite(x))), mins = Math.ceil(top / 60) || 1;
    const bar = (lo, hi, tone) => { const box = el('span', 'mw-race-bar'), f = el('span', 'mw-race-fill mod-' + tone); if (lo != null && hi != null) { f.style.left = (100 * lo / (mins * 60)).toFixed(1) + '%'; f.style.width = Math.max(1, 100 * (hi - lo) / (mins * 60)).toFixed(1) + '%'; } else f.style.width = '0'; box.append(f); return box; };
    const line = (label, b, sub) => { const x = K.tight(K.L(label, 'hint'), b, K.L(sub, 'hint')); x.classList.add('mw-race'); return x; };
    const dies = ans && ans.dies_at_shot != null && ans.dies_at_shot <= (ans.shots || 0) ? (ans.dies_at_shot === 1 ? ' DIES ON 1ST' : ' DIES ON ' + ans.dies_at_shot) : '';
    out.push(K.tight(K.L('CHARGE RACE · MIN', 'hint'), K.sp(), K.L('0 · ' + Math.round(mins / 2) + ' · ' + mins, 'hint')),
      line(sh ? 'YOU · ' + (p.shots_total == null ? '—' : p.shots_total) + ' × ' + sh.charge : 'YOU', bar(kill == null ? null : 0, kill, 'you'), kill == null ? '—' : '≈ ' + K.span(kill)),
      line('YOUR PROOF', bar(kill, seized && seized[1], 'you'), p.proof ? siegeRange(p.proof.seconds_range) : '—'),
      line(ans ? 'THEM · ' + ans.shots + ' × ' + ans.charge + dies : 'THEM', bar(ansAt == null ? null : 0, ansAt, 'raider'), ans ? (ansAt == null ? '—' : '≈ ' + K.span(ansAt)) : 'NONE'),
      line('THEY REBUILD', bar(kill, rebuilt && rebuilt[1], 'raider'), p.rebuild ? siegeRange(p.rebuild.seconds_range) : '—'));
    return out;
  }
  const raidOnYou = s => !!s && ACTIVE.has(s.raid_status) && mine(s.owner) && !mine(s.raider_id);
  let respondedTo = '';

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

  /* ── X3: one raid played back ────────────────────────────────────────────
     `?raid=<block>` (or the app's window.replayRaid(block) on a window already open): the raid on this planet that
     ended at that block, or at that moment in ms where the log names no block (raid_view/replay.rs mcp_raid_replay). Its shots are handed to the framed Map Viewer to play
     in order, the LOG drawer shows that raid's rows alone, and the raid cell says how it ended from your side. Once the
     shots have played, the board goes back to what stands now; END REPLAY does that at once. */
  const RAID_AT = /^\d{1,13}$/.test(q.get('raid') || '') ? Number(q.get('raid')) : 0;
  const replayRows = () => (st.replay && st.replay.planet === (st.snap ? st.snap.planet_id : id) ? (st.replay.data ? (Array.isArray(st.replay.data.rows) ? st.replay.data.rows : []) : []) : null);
  async function replayRaid(block) {
    block = Number(block);
    const planet = kind === 'planet' ? id : (st.snap && st.snap.planet_id) || '';
    if (!(block > 0) || !PLANET.test(planet)) return;
    const my = st.replay = { block, planet, data: null, err: null, fed: false, playing: false };
    st.drawer = 'log'; drawerKey = '';
    paint();
    try {
      const d = await invoke('mcp_raid_replay', { planetId: planet, endBlock: block });
      if (dead || st.replay !== my) return;
      my.data = d && typeof d === 'object' ? d : { rows: [], attacks: [] };
      learn(my.data.players);
    } catch (e) { if (dead || st.replay !== my) return; my.err = e; }
    drawerKey = ''; paint();
    if (my.data) feedReplay(my);
  }
  /* The shots go to the Map Viewer once it holds the planet; when its queue has drained the board is put back. */
  function feedReplay(my) {
    let tries = 0, idle = 0;
    const back = () => {
      if (dead || st.replay !== my) return;
      if (playing()) { idle = 0; setTimeout(back, 400); return; }
      if (++idle < 2) { setTimeout(back, 400); return; }
      my.playing = false; restoreNow(); paint();
    };
    const feedNow = () => {
      if (dead || st.replay !== my) return;
      const r = R();
      if (!(r && typeof r._applyAttacks === 'function' && r._state && r._state.snapshot)) { if (++tries < 60) setTimeout(feedNow, 500); return; }
      const attacks = Array.isArray(my.data.attacks) ? my.data.attacks : [];
      my.fed = true; my.playing = attacks.length > 0;
      try { if (attacks.length) r._applyAttacks({ generation: r._state.generation, attacks }); } catch (e) { my.playing = false; }
      paint();
      if (my.playing) setTimeout(back, 400);
    };
    feedNow();
  }
  /* The board as it stands now: the Map Viewer's own last snapshot, laid again. */
  function restoreNow() {
    const r = R();
    try { if (r && typeof r._applySnapshot === 'function' && r._state && r._state.snapshot) r._applySnapshot({ generation: r._state.generation, snapshot: r._state.snapshot }); } catch (e) { /* the next snapshot lays it */ }
  }
  function endReplay() {
    st.replay = null; drawerKey = '';
    if (st.drawer === 'log') st.drawer = null;
    restoreNow(); paint();
  }
  /* How the raid played back ended, from your side: your raid (you, your replicants, your guild's tag) WON · THEY HELD ·
     CALLED OFF; a raid on your side's planet LOST · HELD OFF; anyone else's TAKEN · HELD; VOIDED for all. */
  function replayWord(status, raider, owner, players) {
    const tag = pid => String(((players || {})[pid] || {}).tag || tagOf(pid) || '');
    const myTag = tag(st.me), same = pid => !!pid && (mine(pid) || (!!myTag && tag(pid) === myTag));
    if (status === 'demilitarized') return ['VOIDED', null];
    const side = same(raider) ? 'us' : same(owner) ? 'home' : 'none';
    const W = { us: { raidSuccessful: ['WON', 'good'], attackerDefeated: ['THEY HELD', 'bad'], attackerRetreated: ['CALLED OFF', null] },
      home: { raidSuccessful: ['LOST', 'bad'], attackerDefeated: ['HELD OFF', 'good'], attackerRetreated: ['HELD OFF', 'good'] },
      none: { raidSuccessful: ['TAKEN', null], attackerDefeated: ['HELD', null], attackerRetreated: ['HELD', null] } };
    return W[side][status] || [words(status) || 'ENDED', null];
  }
  function replayCell(s) {
    const my = st.replay, d = my.data, kids = [glyph('raid', 'secondary')];
    const who = v => K.up(PLAYER.test(String(v || '')) ? nameOf(v) : String(v || '—'));
    let bad = false;
    if (my.err) kids.push(badge('REPLAY', 'default'), K.L('NOT READ', 'warning'));
    else if (!d) kids.push(badge('REPLAY', 'default'), st.narrow ? null : K.L('READING THE RAID', 'hint'));
    else {
      const rows = Array.isArray(d.rows) ? d.rows : [];
      const end = rows.find(r => r && r.category === 'raid_status' && (d.to_block != null ? Number(r.block) === Number(d.to_block) : r.at_ms != null && Number(r.at_ms) === Number(d.to_ms)) && /^raid (raidSuccessful|attackerDefeated|attackerRetreated|demilitarized)\b/.test(String(r.detail || ''))) || {};
      const w = replayWord(String(d.status || ''), end.actor, s.owner, d.players), ore = Number(d.seized_ore) || 0;
      bad = w[1] === 'bad';
      kids.push(badge(w[0], bad ? 'destructive' : 'default'));
      if (!st.narrow) kids.push(K.L('REPLAY' + (end.date ? ' · ' + K.up(end.date) : '')), end.actor ? K.L(who(end.actor) + ' RAIDED ' + (mine(s.owner) ? 'YOU' : who(s.owner)), bad ? 'destructive' : 'primary') : null);
      if (ore > 0) kids.push(K.L('ORE TAKEN'), unitVal(oreText(ore), bad ? 'destructive' : 'primary'));
      if (my.fed && !(d.attacks || []).length && !st.narrow) kids.push(K.L('NO SHOTS RECORDED', 'hint'));
    }
    kids.push(res([st.narrow ? glyph('close', 'secondary') : K.L('END REPLAY', 'accent')], 'End the replay', endReplay, { 'data-door': 'end-replay' }));
    const c = cell('raid', bad ? 'enemy' : 'player', kids); c.dataset.replay = String(my.block);
    return c;
  }
  window.replayRaid = block => replayRaid(block);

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
    /* X3: the raid this window was opened on (or one the app asked for before the page was ready). */
    const pending = Number(window.pendingRaidReplay) || RAID_AT;
    if (pending > 0 && kind === 'planet') replayRaid(pending);
  }
  window.MapWindow = { start, replayRaid, state: () => st, messages: () => msg, setPaused, select, clearSelection, escape, tick, moveTicket, exploreTicket, closeTicket, textSize, lit, relation };
  if (document.readyState === 'complete') setTimeout(start, 0);
  else window.addEventListener('load', start);
  document.addEventListener('DOMContentLoaded', () => setTimeout(start, 0));
})();
