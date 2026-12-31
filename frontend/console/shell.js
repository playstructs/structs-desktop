/* Structs Desktop — the shell: rail, router, the two icons at the top right,
 * the dock, floating panels, the ticket every signed act goes through, and the
 * menu (⌘K). Rooms register themselves; the shell owns no game data.
 *
 *   Shell.register('armada', {
 *     label: 'ARMADA',
 *     subs: [['orders', 'ORDERS'], ['roster', 'ROSTER']],
 *     render(ctx) { ctx.host.append(...) }     // ctx: {host, sub, rest, K, S, alive, go, cleanup, refresh}
 *   });
 *
 * Routes are hashes: #<room>/<sub>/<rest…>. The room ids are the ones the
 * desktop app already opens (armada, energy, guild, comms, lab, cluster,
 * spectator, settings), so every door outside this window still lands; the
 * rail shows the new names.
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices;
  const rooms = new Map();
  /* The rail, in order. `id` is the route root; the rest is the name drawn. */
  const RAIL = [['command', 'COMMAND'], ['armada', 'ARMADA'], ['war', 'WAR'], ['energy', 'ENERGY'], ['guild', 'GUILD'], ['cluster', 'WORK'], ['lab', 'INTEL'], ['sim', 'SIM'], ['metrics', 'METRICS'], ['settings', 'SYSTEM']];
  /* An area drawn on the rail only once its file has registered it. */
  const OPTIONAL = new Set(['command', 'war', 'metrics']);
  /* The room a window opens on when nothing says which: Command where it is loaded. */
  const firstRoom = () => (rooms.has('command') ? 'command' : rooms.has('armada') ? 'armada' : rooms.keys().next().value);
  const railNow = () => RAIL.filter(r => !OPTIONAL.has(r[0]) || rooms.has(r[0]));
  /* The Simulator is opened from a target, a fight and Find: it has no place of its own on the rail, and lights War's. */
  const UNDER = { sim: 'war' }, onRail = () => railNow().filter(r => !(UNDER[r[0]] && rooms.has(UNDER[r[0]])));
  /* Roots that are not on the rail but still route (messages is the icon). */
  const ALIAS = { spectator: ['war', 'fights'], work: ['cluster'], intel: ['lab'], system: ['settings'], messages: ['comms'] };
  const state = { gen: 0, cleanup: [], room: '', sub: '', counts: { needs: 0, unread: 0 }, dock: null, floats: new Set() };
  const $ = id => document.getElementById(id);

  function panel(id) {
    const p = K.el('div', 'sui-panel sui-theme-player');
    p.id = id;
    const chunk = K.el('div', 'sui-panel-chunk sui-mod-grow sui-mod-shrink');
    p.append(K.el('div', 'sui-panel-edge-left'), chunk, K.el('div', 'sui-panel-edge-right'));
    p.chunk = chunk;
    return p;
  }
  function screen(grow) {
    const s = K.el('div', 'sui-screen sui-screen-full-width');
    if (grow) { s.style.flexGrow = '1'; s.style.minHeight = '0'; }
    return s;
  }
  /* A panel with an optional nav strip and a scrolling body. Returns the parts. */
  function framed(id) {
    const p = panel(id), top = screen(false), nav = K.el('div', 'sui-screen-nav'), items = K.el('div', 'sui-screen-nav-items'), right = K.el('div', 'sui-screen-nav-right');
    nav.append(items, right); top.append(nav);
    const mid = screen(true), body = K.el('div', 'sui-page-body-screen sx-body'), fit = K.el('div', 'sx-fit');
    body.append(fit); mid.append(body);
    p.chunk.append(top, mid);
    return { panel: p, items, right, body, fit };
  }
  function navIcon(cls, label, act) {
    const a = K.el('a', 'sui-screen-nav-close sx-nav-icon ' + cls);
    a.href = '#'; a.setAttribute('aria-label', label); a.setAttribute('role', 'button');
    a.addEventListener('click', e => { e.preventDefault(); act(); });
    return a;
  }

  let frame, rail, main, over;
  function build() {
    const root = $('sx-root');
    frame = K.el('div'); frame.id = 'sx-frame';
    over = K.el('div'); over.id = 'sx-over';

    rail = panel('sx-rail');
    const rs = screen(true), rb = K.el('div', 'sui-page-body-screen sx-body'), list = K.el('nav', 'sx-rail-list');
    list.setAttribute('aria-label', 'Console');
    /* Top of the rail: who is playing. Filled in once the account is read; the rail keeps its shape meanwhile. */
    const who = K.el('div', 'sx-who'); who.id = 'sx-who';
    who.append(K.pp(null, 56));
    list.append(who);
    for (const [id, label] of onRail()) {
      const a = K.el('a', 'sx-rail-item'); a.href = '#' + id; a.dataset.room = id;
      a.setAttribute('aria-label', label[0] + label.slice(1).toLowerCase()); a.title = a.getAttribute('aria-label');
      a.append(RAIL_ICON[id] ? K.ic(RAIL_ICON[id]) : K.el('span'), K.L(label));
      list.append(a);
    }
    /* Bottom of the rail: the Structs mark. It turns red when the app reports a problem, and leads to Status. */
    const mark = K.el('a', 'sx-mark'); mark.id = 'sx-mark'; mark.href = '#settings/health';
    mark.setAttribute('aria-label', 'Structs: all running');
    list.append(K.sp(), mark);
    rb.append(list); rs.append(rb); rail.chunk.append(rs);

    main = framed('sx-main');
    main.fit.id = 'workspace';
    main.fit.setAttribute('role', 'main');
    /* The tabs of the area on screen are a second navigation; the three icons beside them are a toolbar. */
    main.items.setAttribute('role', 'navigation');
    main.right.setAttribute('role', 'toolbar'); main.right.setAttribute('aria-label', 'Window');
    /* One polite live region for the whole window: Shell.say(text). */
    live = K.el('div', 'sx-live'); live.id = 'sx-live';
    live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite'); live.setAttribute('aria-atomic', 'true');
    const alerts = navIcon('sx-alerts', 'Needs you', () => Shell.needs());
    alerts.id = 'sx-alerts';
    const msgs = navIcon('sx-messages', 'Messages', () => Shell.messages());
    msgs.id = 'sx-messages';
    const close = navIcon('', 'Close this window', closeWindow);
    close.append(K.el('i', 'sui-icon-md icon-close'));
    main.right.append(alerts, msgs, close);

    frame.append(rail, main.panel);
    /* The first stop of the keys in the window: past the rail and the tabs, to the screen on show. */
    const skip = K.el('a', 'sui-screen-btn sui-mod-secondary sx-skip', 'SKIP TO THE SCREEN');
    skip.href = '#workspace';
    skip.addEventListener('click', e => { e.preventDefault(); const h = main.fit.querySelector('h2[tabindex]') || main.fit.querySelector('h1[tabindex]'); if (h) { try { h.focus({ preventScroll: true }); } catch (err) { h.focus(); } } });
    root.append(skip, frame, over, live);
    /* The Console's own page draws its frame over these same parts (rooms/frame.js): the rail's readings, the bar at the
       foot, the scale. A window that has not loaded it keeps the plain frame above. */
    if (window.ConsoleFrame) window.ConsoleFrame.build({ root, frame, rail, main, state, panel, screen, navIcon });
    /* What was pressed last. (WebKit does not give a link the keys when it is pressed with the pointer, so
       "where the keys were" is the page; a float that closes hands them to what opened it all the same.) */
    document.addEventListener('pointerdown', notePress, true);
    document.addEventListener('mousedown', notePress, true);
    paintCounts();
    watchFocus();
  }
  /* What changed, said once to a screen reader: a route that loaded, an act that was signed or refused, a wait.
     The same words within three seconds are said once. */
  let live = null, saidLast = '', saidAt = 0;
  function say(text) {
    text = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    if (!live || !text) return;
    const now = Date.now();
    if (text === saidLast && now - saidAt < 3000) return;
    saidLast = text; saidAt = now;
    live.textContent = '';
    setTimeout(() => { if (saidLast === text) live.textContent = text; }, 30);
  }
  /* Focus never falls to the page: when the control that had it is redrawn (a route, a row choice, a filter),
     it goes to the same control in the new drawing, or else to the screen's heading. */
  const keyOf = n => !n || n.nodeType !== 1 ? '' : [n.tagName, n.getAttribute('role') || '', (n.getAttribute('aria-label') || n.getAttribute('placeholder') || n.textContent || '').replace(/[\d\s.,·:%]+/g, ' ').trim().slice(0, 60)].join('|');
  let lastFocus = null;
  function refocus() {
    const host = main && main.fit, d = document;
    if (!host || !lastFocus || state.floats.size) return;
    if (d.activeElement && d.activeElement !== d.body && d.activeElement.isConnected) return;
    const want = lastFocus.key;
    let next = null;
    if (want) for (const n of host.querySelectorAll('a[href], button, input, select, textarea, [tabindex]')) { if (keyOf(n) === want && !n.hasAttribute('aria-disabled') && !n.disabled) { next = n; break; } }
    next = next || host.querySelector('h2[tabindex]') || host.querySelector('h1[tabindex]');
    if (next && next.focus) { try { next.focus({ preventScroll: true }); } catch (e) { next.focus(); } }
  }
  function watchFocus() {
    document.addEventListener('focusin', e => {
      const n = e.target;
      if (n && main.fit.contains(n) && !/^H[12]$/.test(n.tagName)) lastFocus = { key: keyOf(n), at: Date.now() };
      else if (n && !main.fit.contains(n)) lastFocus = null;
    });
    if (typeof MutationObserver !== 'function') return;
    let queued = false;
    new MutationObserver(() => {
      if (queued || !lastFocus) return;
      queued = true;
      setTimeout(() => { queued = false; refocus(); }, 0);
    }).observe(main.fit, { childList: true, subtree: true });
  }
  let lastPress = null;
  function notePress(e) {
    const n = e.target && e.target.closest && e.target.closest('a, button, [role="button"], [tabindex], input, select, textarea');
    lastPress = n && !(over && over.contains(n)) ? { node: n, at: Date.now() } : lastPress && over && over.contains(e.target) ? lastPress : null;
  }
  function closeWindow() {
    try { const w = window.__TAURI__ && window.__TAURI__.window; if (w && w.getCurrentWindow) return void Promise.resolve(w.getCurrentWindow().close()).catch(() => window.close()); } catch (e) { /* fall through */ }
    window.close();
  }

  function paintCounts() {
    if (window.ConsoleFrame) window.ConsoleFrame.counts(state);
    const a = $('sx-alerts'), m = $('sx-messages');
    if (!a) return;
    a.replaceChildren(K.ic('attention', 'md', 'text-warning')); if (state.counts.needs) a.append(K.B(String(state.counts.needs), 'warning'));
    a.setAttribute('aria-label', 'Needs you: ' + (state.counts.needs || 'nothing'));
    m.replaceChildren(K.el('i', 'sui-icon-md icon-phone')); if (state.counts.unread) m.append(K.B(String(state.counts.unread)));
    m.setAttribute('aria-label', 'Messages: ' + (state.counts.unread || 'none') + ' unread');
    m.classList.toggle('sx-on', state.room === 'comms' || !!state.dock);
  }
  /* The portrait and guild mark at the top of the rail. Each part is optional: no portrait attributes gives the
     member glyph, no guild logo gives no badge. A guild's logo is only ever drawn from the app's own data URL. */
  /* How big the Console draws. Kept on this machine; applied before the first paint. */
  const TEXT_KEY = 'structs.console.text', TEXT_SIZES = ['small', 'medium', 'large', 'xlarge'];
  function textSize(next) {
    let v = 'medium';
    try { if (next && TEXT_SIZES.includes(next)) localStorage.setItem(TEXT_KEY, next); v = localStorage.getItem(TEXT_KEY) || 'medium'; } catch (e) { v = next || 'medium'; }
    if (!TEXT_SIZES.includes(v)) v = 'medium';
    /* Only when it changes: writing the same word again still wakes the frame, which fits itself and redraws the room. */
    if (document.documentElement.dataset.text !== v) document.documentElement.dataset.text = v;
    if (next) window.dispatchEvent(new Event('resize'));
    return v;
  }
  textSize();
  const PREF = 'structs.console.pref.';
  function pref(key, value) {
    key = String(key || '').replace(/[^a-z0-9-]/gi, '');
    if (!key) return null;
    const attr = 'pref' + key.split('-').map(p => p ? p[0].toUpperCase() + p.slice(1) : '').join('');
    if (arguments.length > 1) {
      try { if (value == null || value === false) localStorage.removeItem(PREF + key); else localStorage.setItem(PREF + key, JSON.stringify(value)); } catch (e) { /* kept for this window only */ }
      if (value == null || value === false) delete document.documentElement.dataset[attr]; else document.documentElement.dataset[attr] = String(value);
      try { window.dispatchEvent(new CustomEvent('sx-pref', { detail: { key, value: value == null ? null : value } })); } catch (e) { /* no listeners */ }
      return value == null ? null : value;
    }
    try { const raw = localStorage.getItem(PREF + key); return raw == null ? null : JSON.parse(raw); } catch (e) { return document.documentElement.dataset[attr] || null; }
  }
  /* Every stored choice is on <html> before the first paint. */
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith(PREF)) pref(k.slice(PREF.length), JSON.parse(localStorage.getItem(k))); } } catch (e) { /* none stored */ }
  const RAIL_ICON = { command: 'cmd-post', armada: 'fleet-tile', war: 'raid', energy: 'transfers', guild: 'guild', cluster: 'refine', lab: 'detected', metrics: 'stats', settings: 'computer' };
  /* A player's own picture, when they set one: fetched by the app (never by the page) and only ever drawn
     from the data URL it hands back. Anything else leaves the generated portrait in place. */
  async function ownPicture(url, face, portrait) {
    if (typeof url !== 'string' || !/^https:\/\//i.test(url.trim()) || !S.remoteImage) return;
    try {
      const r = await S.remoteImage(url.trim()), src = r && r.data_url;
      if (typeof src !== 'string' || !src.startsWith('data:image/')) return;
      const img = document.createElement('img'); img.alt = ''; img.className = 'sx-who-pic';
      img.onerror = () => img.replaceWith(portrait);
      img.src = src; portrait.replaceWith(img);
    } catch (e) { /* the generated portrait stays */ }
  }
  async function paintWho() {
    const host = $('sx-who'); if (!host) return;
    let me;
    try { me = await S.accountContext(); } catch (e) { return; }
    if (!me || !me.player_id) return;
    state.me = me.player_id;
    /* The app can know who is signed in a moment before it knows their name and guild (a fresh launch): the
       profile fills what is missing, and the box is drawn again on later refreshes until all of it has arrived. */
    let attrs = null, guild = null, picture = null, name = me.name || '', guildId = me.guild_id || '';
    try {
      const p = await S.playerProfile(me.player_id); const pl = p && ((p.entity && p.entity.Player) || p.player || p);
      attrs = (pl && (pl.pfpClientRenderAttributes || pl.pfp_attrs)) || null; picture = pl && pl.pfp;
      if (!name && pl) name = String(pl.name || pl.username || pl.callsign || '');
      if (!guildId && pl) guildId = String(pl.guildId || pl.guild_id || '');
    } catch (e) { /* glyph */ }
    if (!/^0-\d+$/.test(guildId)) guildId = '';
    try { if (guildId) guild = await S.guildMark(guildId); } catch (e) { /* no badge */ }
    const key = JSON.stringify([me.player_id, name, guildId, guild && guild.name, !!(guild && guild.image), !!attrs, picture || '']);
    state.whoTries = (state.whoTries || 0) + 1;
    state.whoDone = (!!name && (!guildId || !!guild)) || state.whoTries >= 20;
    if (key === state.whoKey) return;
    state.whoKey = key;
    me = Object.assign({}, me, { name: name || null, guild_id: guildId || null });
    /* Two links side by side in one box: the portrait (your dossier) and, on its corner, the guild's mark. */
    const face = K.el('div', 'sx-who-face'), you = K.el('a', 'sx-who-you');
    you.href = '#you/balances'; you.setAttribute('aria-label', 'You: ' + (me.name || me.player_id) + '. Balances, send and history');
    const portrait = K.pp(attrs, 56); you.append(portrait); face.append(you); ownPicture(picture, face, portrait);
    if (guild && typeof guild.image === 'string' && guild.image.startsWith('data:image/')) {
      const g = K.el('a', 'sx-who-guild'); g.href = '#guild'; g.setAttribute('aria-label', 'Guild: ' + (guild.name || me.guild_id));
      const img = document.createElement('img'); img.alt = ''; img.src = guild.image;
      g.append(img); face.append(g);
    }
    const mine = K.el('a', 'sui-text-label el', K.up(me.name || me.player_id)); mine.href = '#'; mine.setAttribute('role', 'button'); mine.setAttribute('aria-label', 'Your own page'); mine.addEventListener('click', e => { e.preventDefault(); Shell.dossier(me.player_id); });
    const text = K.col(mine, K.el('span', 'sui-text-label sui-text-hint sx-who-guildname', K.up((guild && guild.name) || me.guild_id || '')));
    text.classList.add('sx-flush');
    host.replaceChildren(face, text);
  }

  /* The two counts and the app's health. Each source is optional: a read that
     fails leaves the last good number, it never blanks the icon. */
  async function refreshCounts() {
    try {
      const n = await S.needsYou();
      const list = Array.isArray(n) ? n : (n && (n.items || n.rows || n.needs)) || [];
      state.counts.needs = typeof (n && n.count) === 'number' ? n.count : list.length;
      state.needsData = n;
    } catch (e) { /* keep the last count */ }
    try { if (Shell.unreadSource) state.counts.unread = await Shell.unreadSource(); } catch (e) { /* keep */ }
    try {
      const h = await S.networkHealth(), v = h && h.verdict, word = v && (v.verdict || v.state);
      const bad = !!word && word !== 'ok' && word !== 'healthy';
      const m = $('sx-mark');
      if (m) { m.classList.toggle('sx-bad', bad); m.setAttribute('aria-label', 'Structs: ' + (bad ? (v.line || v.word || word) : 'all running')); m.title = bad ? String(v.line || v.word || word) : ''; }
    } catch (e) {
      /* The app itself did not answer: that is a problem worth showing. */
      const m = $('sx-mark'); if (m) { m.classList.add('sx-bad'); m.setAttribute('aria-label', 'Structs: not answering'); }
    }
    if (!state.whoDone) paintWho();
    paintCounts();
  }

  /* ── Router ──────────────────────────────────────────────────────────── */
  /* The parts of the address, decoded, without its query. */
  const rawParts = hash => String(hash == null ? location.hash : hash).replace(/^[^#]*#?\/?/, '').split('?')[0].split('/').filter(Boolean).map(p => { try { return decodeURIComponent(p); } catch (e) { return p; } });
  /* Targets and Raids were Armada's: every address they had opens the same thing in War, and says so. */
  const warOf = p => {
    const a = p[0] === 'spectator' ? ['armada', 'raids'].concat(p.slice(1)) : p, r = a.slice(a[1] === 'orders' ? 2 : 1), at = k => a.slice(a.indexOf(k));
    if (a[0] !== 'armada') return null;
    if (r[0] === 'targets') return ['war', 'targets'].concat(at('targets').slice(1));
    if (r[0] === 'raid' && /^2-\d+$/.test(r[1] || '')) return ['war', 'targets', r[1]].concat(/^1-\d+$/.test(r[2] || '') ? [r[2]] : []);
    if (a[1] === 'raids') return ['war', 'fights'].concat(/^(planet|fleet)$/.test(a[2] || '') ? a.slice(3, 4) : []);
    return null;
  };
  function warParts(parts) {
    if (!rooms.has('war')) return parts;
    const cut = parts.findIndex(p => p[0] === '@'), head = cut < 0 ? parts : parts.slice(0, cut), to = warOf(head);
    if (!to) return parts;
    const next = to.concat(cut < 0 ? [] : parts.slice(cut));
    try { if (rawParts().join('/') === parts.join('/')) history.replaceState(history.state, '', '#' + next.map(encodeURIComponent).join('/').replace(/%40/g, '@') + (location.hash.includes('?') ? '?' + location.hash.split('?')[1] : '')); } catch (e) { /* the route still draws */ }
    return next;
  }
  function parse(given) {
    /* A route may carry a query (…/allocate/4-1?need=10300&for=1-4384): the parts are read without it (see query()). */
    let parts = given ? given.slice() : rawParts();
    parts = warParts(parts);
    if (!parts.length) parts = [localStorage.getItem('structs.console.last-room') || firstRoom()];
    if (ALIAS[parts[0]]) parts = ALIAS[parts[0]].concat(parts.slice(1));
    /* Holdings, Send and History were Assets, and before that Energy's vault: the old addresses open them in You. */
    if (parts[0] === 'energy' && parts[1] === 'vault') parts = parts[2] === 'to' && parts[3] ? ['assets', 'send', 'to', parts[3]] : ['assets'];
    if (parts[0] === 'assets' && rooms.has('you')) {
      const p = parts.slice(1); parts = p[0] === 'ore' ? ['armada', 'field', 'by', 'ore'] : p[0] === 'send' || p[0] === 'history' ? ['you'].concat(p) : p[0] === 'sweep' ? ['you', 'balances', 'sweep'] : ['you', 'balances'];
      try { history.replaceState(history.state, '', '#' + parts.map(encodeURIComponent).join('/') + objTail); } catch (e) { /* the route still draws */ }
    }
    /* Telemetry was a tab of Intel before Metrics was a room; its views are named for what they ask now. */
    if (parts[0] === 'lab' && ['telemetry', 'growth', 'network'].includes(parts[1]) && rooms.has('metrics')) {
      const v = parts[1] === 'network' ? 'data' : parts[2];
      parts = ['metrics'].concat({ join: ['first', 'signup'], acquisition: ['first', 'signup'], learn: ['first', 'training'], activation: ['first', 'training'], stay: ['staying'], retention: ['staying'], leaving: ['quiet'], data: ['data'] }[v] || ['funnel']);
      try { history.replaceState(history.state, '', '#' + parts.join('/')); } catch (e) { /* the route still draws */ }
    }
    if (!rooms.has(parts[0])) {
      /* A root that is no room (a route kept from a room that has since left) opens the default room, and the
         address says so: the app reads this window's route back when it saves a layout. */
      const was = parts[0];
      parts = [firstRoom()];
      if (!RAIL.some(r => r[0] === was) && !['comms', 'map', 'you'].includes(was)) { try { history.replaceState(history.state, '', '#' + parts[0] + objTail); } catch (e) { /* the route still draws */ } }
    }
    return parts;
  }
  /* What the address carries after `?`, as a plain object of strings ({} when nothing). Screens get it as ctx.query. */
  function query() {
    const out = {};
    try { for (const [k, v] of new URLSearchParams(location.hash.split('?')[1] || '')) out[k] = v; } catch (e) { /* none */ }
    return out;
  }
  /* ── Maps ──────────────────────────────────────────────────────────────
     A planet or a fleet is shown in its own window (map-window.html: the map edge to edge under the game's HUD);
     the Console draws no map. Every door to one (Shell.map(id), a `#map/...` route typed, restored or handed over
     by the app, the menu, a notification) opens that window and leaves this one on the route it was on. Where no
     native window can open (the web dashboard) the same page opens in a tab of its own. `#map/sim` is the Simulator. */
  const MAP_PAGE = (() => { try { return new URL('map-window.html', document.currentScript.src).href; } catch (e) { return 'map-window.html'; } })();
  function openMap(target, structId) {
    target = String(target == null ? '' : target).trim();
    if (target === 'sim') return Promise.resolve(S.openSimulator());
    if (!/^(2|9)-\d{1,9}$/.test(target)) return Promise.resolve();
    structId = /^5-\d{1,9}$/.test(String(structId || '')) ? String(structId) : null;
    if (window.__BOARD_WEB__ === true) {
      if (!window.open(MAP_PAGE + '?' + (target[0] === '2' ? 'planet=' : 'fleet=') + target + (structId ? '#struct=' + structId : ''), '_blank', 'noopener')) return Promise.reject(new Error('The browser blocked the new tab.'));
      return Promise.resolve();
    }
    return Promise.resolve(S.openMap(target, structId || undefined));
  }
  /* A `#map/...` address: the window is opened and the address goes back to the screen on show. True when it was one. */
  function mapRoute() {
    const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(p => { try { return decodeURIComponent(p); } catch (e) { return p; } });
    if (parts[0] !== 'map') return false;
    /* Back to the address of the screen on show; on a cold start, Armada. */
    try { history.replaceState(history.state, '', (state.room && state.shown) || '#armada'); } catch (e) { /* the address stays; the screen does not change */ }
    if (parts[1]) openMap(parts[1], parts[2] === 'struct' ? parts[3] : null).catch(e => { say('Map: ' + String((e && e.message) || e)); main.fit.prepend(K.failed(e, null, true)); });
    return true;
  }
  /* ── A: object pages ─────────────────────────────────────────────────────
     ONE page per object, opened where you are: an `@<id>` part anywhere in the address mounts that object's page in
     the room's content area, the rail and the sub-tab still lit.
       #guild/members/@1-61            TERN's page over Guild ▸ Members
       #armada/orders/targets/@2-8840/raids   SALTMARSH's RAIDS tab over Armada ▸ Orders ▸ Targets
       #@1-88                          over the room last shown (the map window, a notification, ⌘K over the game)
     Shell.open(id, tab) pushes the page; the crumbs are kept in history.state. A kind's page is supplied by
     Obj.register(prefix, {tabs, render(ctx, id, tab)}). The old Intel ▸ Dossier addresses are rewritten once. */
  const OBJ_ID = /^\d{1,2}-\d{1,9}$/;
  const OBJ_KIND = { 0: 'guild', 1: 'player', 2: 'planet', 3: 'reactor', 4: 'substation', 5: 'struct', 6: 'allocation', 7: 'infusion', 8: 'address', 9: 'fleet', 10: 'provider', 11: 'agreement', 12: 'depot' };
  const objKinds = new Map();
  const objNames = new Map();
  let objTail = '';
  const Obj = {
    /* Obj.register('2', {tabs: ['OVERVIEW', 'RAIDS', 'STRUCTS'], render(ctx, id, tab) {…}}). '*' is the page of any
       kind nobody registered. The last to register a prefix wins. */
    register(prefix, def) { prefix = String(prefix).replace(/-$/, ''); if (def && typeof def.render === 'function') objKinds.set(prefix, def); },
    find(id) { const m = /^(\d{1,2})-/.exec(String(id || '')); return (m && objKinds.get(m[1])) || objKinds.get('*') || null; },
    has(prefix) { return objKinds.has(String(prefix).replace(/-$/, '')); },
    kindOf(id) { const m = /^(\d{1,2})-\d{1,9}$/.exec(String(id || '')); return m ? OBJ_KIND[Number(m[1])] || 'object' : null; },
    /* A tab's address word: OVERVIEW → overview, AFTER ACTION → after-action. */
    tabWord: name => String(name || '').trim().toLowerCase().replace(/\s+/g, '-'),
    /* The name the page last gave an object in this window (its crumb), or ''. */
    name: id => objNames.get(String(id)) || '',
  };
  window.Obj = Obj;
  const enc = p => encodeURIComponent(p);
  /* The address split at its object: {base: ['guild','members'], id, tab, extra}, or null. */
  function objectOf(parts) {
    const i = parts.findIndex(p => p[0] === '@' && p.length > 1);
    return i < 0 ? null : { base: parts.slice(0, i), id: parts[i].slice(1), tab: parts[i + 1] || '', extra: parts.slice(i + 2) };
  }
  /* The room screen an object opens over when nothing says which: the last one this window showed. */
  function lastBase() {
    /* (only a room this window has: a route kept from a room that has since left opens the default room) */
    const here = h => { const r = String(h || '').replace(/^#/, '').split(/[/?]/)[0]; return rooms.has(ALIAS[r] ? ALIAS[r][0] : r); };
    if (state.base && here(state.base)) return state.base;
    try { const b = localStorage.getItem('structs.console.last-route'); if (b && /^#[a-z]/.test(b) && !b.includes('/@') && here(b)) return b; } catch (e) { /* none kept */ }
    let room = firstRoom();
    try { room = localStorage.getItem('structs.console.last-room') || room; } catch (e) { /* the first room */ }
    return '#' + (here('#' + room) ? room : firstRoom());
  }
  /* What the old Intel ▸ Dossier addresses name: {id, view, other, find, move}. */
  const OLD_VIEWS = ['overview', 'awards', 'hulls', 'versus'];
  function oldTarget(p) {
    if (p[0] === 'record' && p[1] === 'lookup') p = p.slice(1);
    if (p[0] === 'dossier') {
      if (p[1] === 'find') return { find: p.slice(2).join('/') };
      const view = OLD_VIEWS.includes(p[2]) ? p[2] : p[2] === 'move' ? 'move' : 'overview';
      return { id: p[1] || null, view, other: view === 'versus' && p[3] ? p[3] : null };
    }
    if (p[0] === 'lookup') {
      if (p[1] === 'find') return { find: p.slice(2).join('/') };
      return { id: (p[1] === 'object' || p[1] === 'request' ? p[2] : p[1]) || null, view: 'overview' };
    }
    if (p[0] === 'record') {
      const view = p[1] === 'hulls' ? 'hulls' : p[1] === 'versus' ? 'versus' : 'awards';
      const ids = (view === 'awards' ? p.slice(1, 2) : p.slice(2, view === 'versus' ? 4 : 3)).filter(Boolean);
      return { id: ids[ids.length - 1] || null, view, other: ids.length === 2 ? ids[0] : null };
    }
    return null;
  }
  /* ── R10G: an object opened from OUTSIDE this window lands in its home room ──────────────────────────────────────
     The map window, ⌘K over the game, the Comms windows and notifications hand an object over as #lab/dossier/<id>
     (or #@<id>). Those open in the room that owns the kind, not over whatever room was last on screen:
       player   → ARMADA ▸ TARGETS (a rival) · ARMADA ▸ FIELD (you, your replicants) · GUILD ▸ MEMBERS (a guild-mate)
       planet · fleet · struct → ARMADA        guild → GUILD ▸ DIPLOMACY (your own: the Guild room)
       substation · allocation · offer · rental · reactor → ENERGY        device → SYSTEM ▸ ACCOUNTS
     Inside the Console (a link or button pressed here, ⌘K in this window) an object still opens in place. */
  let insideAt = 0;
  const markInside = () => { insideAt = Date.now(); };
  document.addEventListener('click', markInside, true);
  const inside = () => Date.now() - insideAt < 1500;
  const HOME_OF_KIND = { 2: '#armada', 5: '#armada', 9: '#armada', 3: '#energy/network', 7: '#energy/network', 4: '#energy/stations', 6: '#energy/network', 10: '#energy/market', 11: '#energy/market', 8: '#settings/accounts', 12: '#guild/depot' };
  /* Only a room this window has; else the room last shown. */
  const homeOr = h => { const r = String(h || '').replace(/^#/, '').split('/')[0]; return rooms.has(ALIAS[r] ? ALIAS[r][0] : r) ? h : lastBase(); };
  const recordOf = async id => { const a = await S.objectRecords([id]), r = ((a && a.records) || []).find(x => x && x.id === id); return r && r.record && !r.error ? r.record : null; };
  async function playerHome(id) {
    /* F11: the three reads at once (one round trip, not two), so the home is known sooner and the screen on show is
       kept the shorter while it is read. */
    const soft = f => Promise.resolve().then(f).catch(() => null);
    const [me, roster, rec] = await Promise.all([soft(() => S.accountContext()), soft(() => S.rosterNow()), soft(() => recordOf(id))]), mine = me && me.player_id;
    if (id === 'me' || (mine && id === mine)) return '#armada/field';
    if (roster && Array.isArray(roster.rows) && roster.rows.some(r => r && r.player_id === id)) return '#armada/field';
    let gid = rec && rec.Player ? rec.Player.guildId : null;
    if (gid == null) { const p = await Promise.resolve().then(() => S.playerProfile(id)).catch(() => null); gid = p && p.entity && p.entity.Player ? p.entity.Player.guildId : null; }
    return me && /^0-\d{1,9}$/.test(String(me.guild_id || '')) && gid === me.guild_id ? '#guild/members' : '#war/targets';
  }
  async function guildHome(id) {
    const me = await Promise.resolve().then(() => S.accountContext()).catch(() => null);
    return me && me.guild_id === id ? '#guild/rivalry' : '#guild/join';
  }
  /* The home room of an object: a string now, or a promise of one (a player's and a guild's need a read). */
  function homeOf(id) {
    if (id === 'me') return '#armada/field';
    const m = /^(\d{1,2})-\d{1,9}$/.exec(String(id || '')), k = m ? Number(m[1]) : -1;
    if (k === 1) return { wait: playerHome(id), now: '#war/targets' };
    if (k === 0) return { wait: guildHome(id), now: '#guild/rivalry' };
    return HOME_OF_KIND[k] || lastBase();
  }
  let homePending = '';
  /* An old address, or an object with no room before it, is rewritten once: from outside to the object's home room
     (R10G), from inside to the page over the room last shown. True when the address changed; 'wait' while the home is
     being read (the route is drawn once it is). (`find` opens the menu with the words typed.) */
  function objectAlias() {
    const parts = rawParts();
    let hash = null, find = null, id = null, tail = '';
    const root = ALIAS[parts[0]] ? ALIAS[parts[0]][0] : parts[0];
    if (root === 'lab' && ['dossier', 'record', 'lookup'].includes(parts[1])) {
      const t = oldTarget(parts.slice(1));
      if (t && t.find != null) { hash = lastBase(); find = t.find; }
      else if (t) { id = t.id || 'me'; tail = '/@' + enc(id) + (t.view && t.view !== 'overview' ? '/' + t.view : '') + (t.other ? '/' + enc(t.other) : ''); }
    } else if (parts[0] && parts[0][0] === '@') { id = parts[0].slice(1); tail = '/@' + parts.map(enc).join('/').slice(3); }
    if (id != null) {
      const home = inside() ? lastBase() : homeOf(id);
      if (typeof home === 'string') hash = homeOr(home) + tail;
      else {
        const asked = location.hash;
        if (homePending === asked) return 'wait';
        homePending = asked;
        const late = new Promise(res => setTimeout(() => res(home.now), 2500));
        Promise.race([home.wait.catch(() => home.now), late]).then(h => {
          if (homePending === asked) homePending = '';
          if (location.hash !== asked) return;
          try { history.replaceState(history.state, '', homeOr(h) + tail); } catch (e) { location.hash = homeOr(h) + tail; return; }
          route();
        });
        return 'wait';
      }
    }
    if (hash == null) return false;
    try { history.replaceState(history.state, '', hash); } catch (e) { location.hash = hash; return true; }
    if (find != null) setTimeout(() => menu(find), 0);
    return true;
  }
  /* The crumbs of the objects opened, from history.state when it is this page's; else this object alone. */
  function objTrail(o) {
    const st = history.state, list = st && Array.isArray(st.sxTrail) ? st.sxTrail.filter(c => c && OBJ_ID.test(String(c.id || ''))) : [];
    if (list.length && list[list.length - 1].id === o.id) return list.map(c => ({ id: c.id, label: String(c.label || objNames.get(c.id) || '') }));
    return [{ id: o.id, label: objNames.get(o.id) || '' }];
  }
  /* A tab may carry more after it (versus/1-61): each part is its own segment. */
  const objHash = (base, id, tab) => base + '/@' + enc(id) + (tab ? '/' + String(tab).split('/').filter(Boolean).map(enc).join('/') : '');
  const tabPath = tab => { const p = String(tab || '').split('/').filter(Boolean); return p.length ? [Obj.tabWord(p[0])].concat(p.slice(1)).join('/') : ''; };
  /* Open an object's page where you are. tab: a tab word (awards, raids…). opts.replace keeps the history entry. */
  function openObject(id, tab, opts) {
    id = String(id == null ? '' : id).trim();
    if (!OBJ_ID.test(id) && id !== 'me') return;
    const parts = rawParts(), cur = objectOf(parts);
    let base, trail;
    if (cur && cur.base.length) { base = '#' + cur.base.map(enc).join('/'); trail = objTrail(cur); }
    else { base = state.room && parts.length && parts[0] !== 'map' ? '#' + parts.map(enc).join('/') : lastBase(); trail = []; }
    const at = trail.findIndex(c => c.id === id);
    trail = at >= 0 ? trail.slice(0, at + 1) : trail.concat([{ id, label: objNames.get(id) || '' }]);
    const hash = objHash(base, id, tabPath(tab));
    try { history[opts && opts.replace ? 'replaceState' : 'pushState']({ sxTrail: trail, sxBase: base }, '', hash); } catch (e) { location.hash = hash; return; }
    route();
  }
  /* The page: the trail at the head, then whatever the kind's page draws (heading, tabs, body, ACTIONS). */
  function mountObject(ctx, o, base) {
    /* @me: your own player, once the app says who that is. */
    if (o.id === 'me') {
      const wait = K.loading('READING');
      ctx.host.append(wait);
      Promise.resolve().then(() => S.accountContext()).then(me => {
        if (!ctx.alive()) return;
        const pid = me && /^1-\d{1,9}$/.test(String(me.player_id || '')) ? me.player_id : '';
        if (!pid) return void wait.replaceWith(K.failed('No player selected.', route));
        try { history.replaceState({ sxTrail: [{ id: pid, label: objNames.get(pid) || '' }], sxBase: base }, '', objHash(base, pid, tabPath(o.tab)) + (o.extra.length ? '/' + o.extra.map(enc).join('/') : '')); } catch (e) { return; }
        route();
      }, e => { if (ctx.alive()) wait.replaceWith(K.failed(e, route)); });
      return;
    }
    const page = K.el('div', 'sx-obj'), trailSlot = K.el('div', 'col'), body = K.el('div', 'sx-obj-body');
    page.dataset.id = o.id; page.dataset.kind = Obj.kindOf(o.id) || '';
    page.append(trailSlot, body);
    ctx.host.append(page);
    let trail = objTrail(o);
    /* The room's own crumbs: its tab, and the screen under the tab when the address names one (TARGETS). */
    const def = rooms.get(state.room) || {}, subLabel = ((def.subs || []).find(s => s[0] === state.sub) || [])[1] || def.title || '';
    const bp = rawParts(base), word = bp[2] && /^[a-z][a-z-]{1,20}$/.test(bp[2]) && !/^\d/.test(bp[2]) ? bp[2] : '';
    const roomCrumbs = [{ label: K.up(subLabel), act: '#' + bp.slice(0, 2).map(enc).join('/') }].concat(word ? [{ label: K.up(word.replace(/-/g, ' ')), act: base }] : []);
    const save = () => { try { history.replaceState({ sxTrail: trail, sxBase: base }, '', location.hash); } catch (e) { /* the crumbs stay on screen */ } };
    const toCrumb = i => {
      const c = trail[i];
      trail = trail.slice(0, i + 1);
      try { history.pushState({ sxTrail: trail, sxBase: base }, '', objHash(base, c.id, c.tab || '')); } catch (e) { return; }
      route();
    };
    const paintTrail = () => {
      const objs = trail.map((c, i) => ({ label: c.label || objNames.get(c.id) || c.id, act: i < trail.length - 1 ? () => toCrumb(i) : null }));
      const all = roomCrumbs.concat(objs);
      trailSlot.replaceChildren(K.trail(all, () => (trail.length > 1 ? toCrumb(trail.length - 2) : Shell.go(all[all.length - 2].act))));
    };
    save(); paintTrail();
    const kindDef = Obj.find(o.id);
    const obj = {
      id: o.id, tab: Obj.tabWord(o.tab), extra: o.extra, kind: Obj.kindOf(o.id), base,
      /* A page with panels of its own puts the crumbs in the first of them. */
      trail: trailSlot,
      href: tab => objHash(base, o.id, tabPath(tab)),
      /* The page names its object: the crumb and every later crumb that points back to it say the name. */
      name(text) {
        text = String(text == null ? '' : text).trim(); if (!text) return;
        objNames.set(o.id, text);
        const last = trail[trail.length - 1];
        if (last && last.label !== text) { last.label = text; save(); paintTrail(); }
      },
      /* The tabs under the heading; pressing one keeps the crumbs. */
      tabs(names, shut, on) {
        const now = on || names.find(n => Obj.tabWord(n) === obj.tab) || names[0];
        const t = K.objTabs(names, now, shut, n => obj.setTab(n));
        for (const a of t.querySelectorAll('a[data-tab]:not(.sx-shut)')) a.href = obj.href(a.dataset.tab === names[0] ? '' : a.dataset.tab);
        return t;
      },
      setTab(name) {
        const w = Obj.tabWord(name), first = kindDef && Array.isArray(kindDef.tabs) && Obj.tabWord(kindDef.tabs[0]) === w;
        last0().tab = first ? '' : w;
        try { history.replaceState({ sxTrail: trail, sxBase: base }, '', obj.href(first ? '' : w)); } catch (e) { return; }
        route();
      },
      /* A deep route's act (…/@2-8840/move), taken once: the address loses it, so a redraw does not open it again. */
      take(word) {
        if (obj.tab !== word) return false;
        obj.tab = '';
        try { history.replaceState({ sxTrail: trail, sxBase: base }, '', obj.href('')); } catch (e) { /* it may open again on a redraw */ }
        /* (the address on show is this one now: a back/forward check must not take it for a step) */
        state.shown = location.hash;
        return true;
      },
      open: (id, tab) => openObject(id, tab),
      /* The trail's own BACK. */
      back: () => (trail.length > 1 ? toCrumb(trail.length - 2) : Shell.go(roomCrumbs[roomCrumbs.length - 1].act)),
    };
    const last0 = () => trail[trail.length - 1];
    const octx = Object.assign({}, ctx, { host: body, obj, load: ctx.loadInto(body) });
    if (!kindDef) { body.append(K.empty('NO PAGE FOR ' + (obj.kind ? K.up(obj.kind) : 'THIS ID'))); return; }
    try { kindDef.render(octx, o.id, obj.tab); } catch (e) { body.append(K.failed(e, route)); }
  }

  function route() {
    /* A map is a window of its own: the screen on show stays (on a cold start, the first screen is drawn). */
    if (mapRoute() && state.room) return;
    /* (R10G: an object from outside waits for its home room to be read; the screen on show stays until then.) */
    if (objectAlias() === 'wait') return;
    /* The same screen read again (after an act, or by its own watch) is not a wait: what is on show stays put. */
    const again = state.shown === location.hash && !!state.room;
    state.shown = location.hash;
    /* An object's page stands over the room screen before its `@`: that screen's rail and tab stay lit. */
    const objAt = objectOf(rawParts());
    objTail = objAt ? location.hash.slice(location.hash.indexOf('/@')).split('?')[0] : '';
    const parts = parse(objAt ? objAt.base : null), def = rooms.get(parts[0]);
    objTail = '';
    state.shown = location.hash;
    state.gen++;
    for (const f of state.cleanup.splice(0)) { try { f(); } catch (e) { /* a failed cleanup must not stop the route */ } }
    closeFloats();
    /* The full Messages page takes over from the dock: one conversation, one composer. */
    if (parts[0] === 'comms' && state.dock) undock();
    const gen = state.gen, subs = def.subs || [];
    let sub = parts[1], rest = parts.slice(2);
    if (!subs.some(s => s[0] === sub)) { rest = parts.slice(1); sub = subs.length ? subs[0][0] : ''; if (def.owns && def.owns(parts[1])) { sub = def.owns(parts[1]); } }
    state.room = parts[0]; state.sub = sub;
    try { localStorage.setItem('structs.console.last-room', parts[0]); } catch (e) { /* private mode */ }
    /* (A) The room screen this window shows (or shows an object over): where an object with no room opens. */
    const base = objAt && objAt.base.length ? '#' + objAt.base.map(enc).join('/') : objAt ? '#' + parts.map(enc).join('/') : (location.hash.split('?')[0] || '#' + parts.map(enc).join('/'));
    state.base = base;
    try { localStorage.setItem('structs.console.last-route', base); } catch (e) { /* private mode */ }
    for (const a of rail.querySelectorAll('.sx-rail-item')) {
      if (a.dataset.room === (rooms.has(UNDER[parts[0]]) ? UNDER[parts[0]] : parts[0])) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
    /* A screen with no tab of its own ([id, label, tab]) stands under another's: that tab is the one lit. */
    const lit = (subs.find(s => s[0] === sub) || [])[2] || sub;
    main.items.replaceChildren(...subs.filter(s => !s[2]).map(([id, label]) => {
      const a = K.el('a', 'sui-screen-nav-item' + (id === lit ? ' sui-mod-active' : ''), label);
      /* An area may say where its own tab leads now (Guild: the tab of the guild on show). */
      a.href = (def.tab && def.tab(id)) || '#' + parts[0] + '/' + id;
      if (id === lit) a.setAttribute('aria-current', 'page');
      return a;
    }));
    const on = main.items.querySelector('[aria-current="page"]');
    if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    main.items.setAttribute('aria-label', def.title);
    const subLabel = (subs.find(x => x[0] === sub) || [])[1] || '', subTitle = subLabel ? subLabel[0] + subLabel.slice(1).toLowerCase() : '';
    document.title = 'Structs · ' + def.title + (subTitle ? ' · ' + subTitle : '');
    const host = main.fit;
    host.classList.remove('sx-full');
    if (window.ConsoleFrame) window.ConsoleFrame.route(parts[0], objAt ? { bare: !!(Obj.find(objAt.id) || {}).bare } : { bare: typeof def.bare === 'function' ? def.bare(sub, rest) : def.bare });
    /* The area is the H1; the sub-screen on show is the H2 under it; a section's tag is a heading under that. */
    const h1 = K.el('h1', 'sx-sr', def.title); h1.tabIndex = -1;
    keepPrevious(host, parts[0], again);
    host.replaceChildren(h1);
    if (subTitle) { const h2 = K.el('h2', 'sx-sr', subTitle); h2.tabIndex = -1; host.append(h2); }
    /* The same screen read again keeps its place: a page that refreshes itself must not jump to its top. */
    const keepTop = again ? main.body.scrollTop : 0;
    main.body.scrollTop = 0;
    state.keepTop = keepTop ? () => { if (gen === state.gen) main.body.scrollTop = keepTop; } : null;
    if (state.keepTop) setTimeout(state.keepTop, 0);
    const where = def.title + (subTitle ? ', ' + subTitle : '');
    if (where !== state.where) { state.where = where; say(where); }
    paintCounts();
    const ctx = {
      host, sub, rest, K, S, query: query(),
      alive: () => gen === state.gen,
      go: Shell.go,
      cleanup: f => state.cleanup.push(f),
      refresh: route,
      /* Draw a read: shows "reading", then the result of draw(data), or the failure with a retry. */
      load: null,
      /* (A) The same, into another place (an object's page body). */
      loadInto: into => async (read, draw, what) => {
        const slot = K.col(K.loading(what, { retry: route })); slot.classList.add('sx-gap');
        into.append(slot);
        try {
          const data = await read();
          if (gen !== state.gen) return;
          slot.replaceChildren(); K.add(slot, [draw(data)]);
        } catch (e) {
          if (gen !== state.gen) return;
          slot.replaceChildren(K.failed(e, route));
        }
        return slot;
      },
    };
    ctx.load = ctx.loadInto(host);
    if (objAt) {
      /* (A) The object's page, over this room screen. */
      ctx.rest = [];
      mountObject(ctx, objAt, base);
    } else {
      try { def.render(ctx); } catch (e) { host.append(K.failed(e, route)); }
    }
    watchPrevious(host);
  }

  /* A screen that is being read shows nothing of the screen before (it was easy to take for the one asked for):
     the page is empty but for one centred line, large, that changes while the wait lasts. The new screen is laid
     out beneath, unseen, and shown the moment it holds no wait of its own (or after PREV_MS, whatever it holds).
     A screen that draws at once never shows the line. Rooms know nothing of it. */
  const PREV_MS = 6000, WAIT_SHOW_MS = 120, WAIT_LINE_MS = 1100;
  const WAITS = ['petting cats', 'petting dogs', 'painting miniatures', 'brewing beer', 'pouring coffee', 'counting sheep', 'collecting gems', 'casting spells',
    'rubbing on rectangle', 'doom scrolling', 'hydrating', 'checking landing', 'casting shadow', 'throwing ball', 'reading book', 'writing book', 'eating snacks',
    'ironing laundry', 'sweeping launchpad', 'preventing overload', 'unplugging cables', 'organizing cables', 'running wire', 'charging batteries', 'crushing cans',
    'smelting smeltables', 'drinking water', 'filtering water', 'illuminating darkness', 'commenting on threads', 'liking photos', 'watering plants', 'repotting plants',
    'touching grass', 'hailing cab', 'authoring comedic sentences', 'tuning guitar', 'stirring sauces', 'changing oil', 'wagging tail', 'opening mail',
    'returning to sender', 'enhancing calm', 'eating candy', 'flipping pancakes', 'brushing teeth', 'painting walls', 'retiling floor', 'opening hot tub',
    'chlorinating water', 'oxygenating oxygen', 'hydrating water', 'freezing solids', 'writing nonsense', 'journaling nonsense', 'cataloging thoughts',
    'waving to the wrong person', 'comprising with strangers', 'winning sports', 'losing sports', 'practicing sports', 'catching balls', 'throwing balls',
    'parallel parking', 'scheduling conflicts', 'scheduling appointments', 'reviewing confirmations', 'programming functions', 'broadcasting information',
    'agreeing with others', 'disagreeing with others', 'tying shoes', 'locking doors', 'unlocking doors', 'leaving windows ajar', 'spreading peanut butter',
    'chopping veggies', 'turning off the lights', 'finishing beginnings', 'beginning finishes', 'finding nemows', 'defining eras', 'defining genres',
    'establishing communities', 'greeting strangers', 'defrosting heatpumps', 'shovelling snow', 'skipping rope', 'pumping iron', 'enhancing photos',
    'calibrating pixels', 'rendering jpegs', 'mining for pixels', 'sourcing pixels', 'organizing zeros', 'hacking the gibson', 'hacking the planet',
    'contacting the underverse', 'opening portals', 'programming matter', 'bridging spacetime', 'authoring fan fiction', 'assembling robots', 'calibrating satire',
    'firing engines', 'pressing buttons', 'writing jargon', 'establishing neural links', 'notifying overlords', 'swearing oaths', 'betraying oaths', 'inventing nouns',
    'clearing tubes', 'clearing cart', 'clearing snow', 'connecting calls', 'calling long distance', 'replicating', 'replacing characters', 'replacing irreplaceable',
    'replacing replicas', 'tooting horns', 'pressing matters', 'cleaning desk', 'draining battery', 'failing captchas', 'writing fiction', 'reading fiction',
    'repotting fake plants', 'voiding'];
  let prev = null, lastWait = -1;
  function nextWait() {
    let i = Math.floor(Math.random() * WAITS.length);
    if (i === lastWait) i = (i + 1) % WAITS.length;
    lastWait = i;
    return K.up(WAITS[i]);
  }
  function dropPrevious() {
    if (!prev) return;
    const p = prev; prev = null;
    clearTimeout(p.timer); clearTimeout(p.show); clearInterval(p.tick); if (p.watch) p.watch.disconnect();
    p.layer.remove();
    main.fit.classList.remove('sx-wait');
    main.body.removeAttribute('aria-busy');
    if (state.keepTop) { try { state.keepTop(); } catch (e) { /* the page stays where it is */ } }
    refocus();
  }
  function keepPrevious(host, room, again) {
    /* A wait already on show stays, its line still changing. */
    if (prev) { clearTimeout(prev.timer); if (prev.watch) prev.watch.disconnect(); prev.timer = 0; prev.watch = null; return; }
    if (room === 'map') return;            /* a framed map says its own wait */
    /* The same screen, read again: its last drawing stays on show, whole and inert, until the new one is ready.
       No line, no blank: a page that keeps itself fresh must not flicker. */
    const kids = again ? [...host.children].filter(n => !/^H[12]$/.test(n.tagName)) : [];
    if (again && kids.length && !host.querySelector('iframe') && !host.querySelector(':scope > .sx-loading, :scope > .col > .sx-loading:only-child')) {
      const kept = K.el('div', 'sx-fit sx-prev sx-prev-same');
      kept.setAttribute('aria-hidden', 'true'); kept.inert = true; kept.setAttribute('inert', '');
      kept.append(...kids);
      main.body.append(kept);
      prev = { layer: kept, timer: 0, watch: null, tick: 0, show: 0 };
      return;
    }
    const layer = K.el('div', 'sx-fit sx-prev');
    const line = K.el('span', 'sui-text-display sx-wait-line', nextWait()); line.setAttribute('aria-hidden', 'true');
    const said = K.el('span', 'sx-sr', 'Loading');
    const box = K.el('div', 'sx-wait-screen'); box.setAttribute('role', 'status');
    box.append(K.ic('in-progress', 'lg', 'accent-primary'), line, said);
    layer.append(box);
    /* Unseen for a moment: a screen that answers at once never flashes a line. */
    layer.hidden = true;
    main.body.append(layer);
    prev = { layer, timer: 0, watch: null, tick: 0, show: 0 };
    const mine = prev;
    mine.show = setTimeout(() => { if (prev === mine) layer.hidden = false; }, WAIT_SHOW_MS);
    mine.tick = setInterval(() => { if (prev === mine && layer.isConnected) line.textContent = nextWait(); else clearInterval(mine.tick); }, WAIT_LINE_MS);
  }
  function watchPrevious(host) {
    if (!prev) return;
    host.classList.add('sx-wait');
    main.body.setAttribute('aria-busy', 'true');
    const gen = state.gen, ready = () => { if (gen === state.gen && prev && !host.querySelector('.sx-loading')) dropPrevious(); };
    prev.timer = setTimeout(() => { if (gen === state.gen) dropPrevious(); }, PREV_MS);
    if (typeof MutationObserver === 'function') { prev.watch = new MutationObserver(ready); prev.watch.observe(host, { childList: true, subtree: true }); }
    setTimeout(ready, 0);
  }

  /* ── Floating panels, the dock ───────────────────────────────────────── */
  function closeFloats() { for (const f of [...state.floats]) f.close(); }
  /* opts: {x, y, w, h, scrim, render(fit, close)}. Coordinates are layout px. */
  function float(opts) {
    const f = framed(''), wrap = f.panel;
    wrap.classList.add('sx-float');
    wrap.removeAttribute('id');
    /* A float is a dialog: named, focus moves into it and goes back to what opened it when it closes. */
    wrap.setAttribute('role', 'dialog'); wrap.tabIndex = -1;
    if (opts.label) wrap.setAttribute('aria-label', opts.label);
    if (opts.scrim) wrap.setAttribute('aria-modal', 'true');
    /* A float has no nav strip, unless it is a side panel with a title: SUI's offcanvas, its header and its close. */
    if (opts.title) {
      f.items.append(K.el('div', 'sui-screen-nav-item sui-mod-header', opts.title));
      const c = navIcon('', 'Close', () => handle.close()); c.append(K.el('i', 'sui-icon-sm icon-close')); f.right.append(c);
    } else f.items.parentElement.parentElement.remove();
    /* (A page that has not been laid out yet measures 0: the design size stands in.) */
    const rootW = $('sx-root').clientWidth || 840, rootH = $('sx-root').clientHeight || 525;
    /* A float given a top keeps it: it is made shorter, never moved up over the window's own icons. */
    const top = opts.y == null ? null : Math.max(4, opts.y);
    const w = Math.min(opts.w || 300, rootW - 8), h = Math.min(opts.h || 300, rootH - 8 - (top && rootH > top + 120 ? top - 4 : 0));
    wrap.style.width = w + 'px'; wrap.style.height = h + 'px';
    /* x < 0 is measured from the far edge; a right-to-left window mirrors both. */
    let x = opts.x;
    try { if (x != null && getComputedStyle($('sx-root')).direction === 'rtl') x = x < 0 ? -x : -(x || 4); } catch (e) { /* left to right */ }
    wrap.style.left = Math.max(4, Math.min(x == null ? (rootW - w) / 2 : x < 0 ? rootW + x - w : x, rootW - w - 4)) + 'px';
    wrap.style.top = Math.max(4, Math.min(top == null ? (rootH - h) / 2 : top, rootH - h - 4)) + 'px';
    let scrim = null;
    if (opts.scrim) { scrim = K.el('div', 'sx-scrim'); scrim.addEventListener('click', () => handle.close()); over.append(scrim); }
    over.append(wrap);
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); handle.close(); } };
    document.addEventListener('keydown', onKey, true);
    /* opts.outside: a press anywhere else closes it. The press still reaches what was under it; a press on
       the control that opened it (opts.anchor) is left to that control's own toggle. */
    const onOut = e => { if (!wrap.contains(e.target) && !(opts.anchor && opts.anchor.contains(e.target))) handle.close(); };
    if (opts.outside) document.addEventListener('mousedown', onOut, true);
    /* What opened it: the control that had the keys, else the one just pressed, else the caller's anchor. */
    const had = document.activeElement, pressed = lastPress && Date.now() - lastPress.at < 1500 && lastPress.node.isConnected ? lastPress.node : null;
    const before = had && had !== document.body ? had : opts.anchor || pressed || had;
    lastPress = null;
    const beforeKey = main && before && main.fit.contains(before) ? keyOf(before) : '';
    const handle = {
      fit: f.fit, panel: wrap,
      close() {
        if (!state.floats.delete(handle)) return;
        document.removeEventListener('keydown', onKey, true);
        document.removeEventListener('mousedown', onOut, true);
        wrap.remove(); if (scrim) scrim.remove();
        if (opts.onClose) opts.onClose();
        if (before && before.focus && before !== document.body && document.contains(before)) return void before.focus();
        if (opts.anchor && opts.anchor.focus && document.contains(opts.anchor)) return void opts.anchor.focus();
        /* What opened it is gone (the menu that led here closed, the screen was drawn again): the keys go to the same
           control in the new drawing, else to the screen's heading; never to the page. */
        setTimeout(() => {
          const d = document, at = d.activeElement;
          if (state.floats.size || !main || (at && at !== d.body && at.isConnected)) return;
          let next = null;
          if (beforeKey) for (const n of main.fit.querySelectorAll('a[href], button, input, select, textarea, [tabindex]')) { if (keyOf(n) === beforeKey && !n.hasAttribute('aria-disabled') && !n.disabled) { next = n; break; } }
          next = next || main.fit.querySelector('h2[tabindex]') || main.fit.querySelector('h1[tabindex]');
          if (next && next.focus) { try { next.focus({ preventScroll: true }); } catch (e) { next.focus(); } }
        }, 0);
      },
    };
    state.floats.add(handle);
    /* A float whose content runs past its foot says so: its lower edge is marked while there is more below. */
    const cue = () => { const b = f.body; if (b.isConnected) wrap.classList.toggle('sx-more-down', b.scrollHeight - b.clientHeight - b.scrollTop > 2); };
    f.body.addEventListener('scroll', cue, { passive: true });
    if (typeof ResizeObserver === 'function') { try { const ro = new ResizeObserver(cue); ro.observe(f.body); ro.observe(f.fit); } catch (e) { /* it still scrolls */ } }
    if (typeof MutationObserver === 'function') new MutationObserver(cue).observe(f.fit, { childList: true, subtree: true });
    opts.render(f.fit, handle.close);
    setTimeout(cue, 0);
    if (!wrap.contains(document.activeElement)) { try { wrap.focus({ preventScroll: true }); } catch (e) { wrap.focus(); } }
    if (opts.label) say(opts.label);
    return handle;
  }

  /* The dock: a panel beside the room. tabs: [{label, render(fit)}]. */
  function dock(tabs, active, onExpand) {
    undock();
    const d = framed('sx-dock');
    const show = i => {
      d.items.replaceChildren(...tabs.map((t, j) => {
        const a = K.el('a', 'sui-screen-nav-item' + (i === j ? ' sui-mod-active' : ''), t.label);
        /* A tab is cut to its width by the stylesheet; what it is called in full is its title and its spoken name. */
        a.href = '#'; a.title = String(t.name || t.label || ''); a.setAttribute('aria-label', String(t.name || t.label || ''));
        a.setAttribute('role', 'tab'); a.setAttribute('aria-selected', String(i === j));
        a.addEventListener('click', e => { e.preventDefault(); show(j); });
        return a;
      }));
      d.fit.replaceChildren();
      tabs[i].render(d.fit);
    };
    d.panel.setAttribute('role', 'complementary'); d.panel.setAttribute('aria-label', 'Messages beside the screen');
    d.items.setAttribute('role', 'tablist');
    if (onExpand) { const x = navIcon('', 'Open in the full window', onExpand); x.append(K.el('i', 'sui-icon-md icon-link-out')); d.right.append(x); }
    const c = navIcon('', 'Close messages', undock); c.append(K.el('i', 'sui-icon-md icon-close')); d.right.append(c);
    frame.append(d.panel);
    state.dock = d;
    fitDock();
    show(active || 0);
    paintCounts();
    return d;
  }
  function undock() {
    if (!state.dock) return;
    const had = state.dock.panel.contains(document.activeElement);
    state.dock.panel.remove(); state.dock = null; fitDock(); paintCounts();
    if (had) { const m = $('sx-messages'); if (m) m.focus(); }
  }
  /* A screen is drawn for ROOM_MIN layout px: with less than that left beside the rail and the dock, the dock
     lies over the screen instead of squeezing it (a table's last column, a title, a pager stay whole). */
  const ROOM_MIN = 420;
  function fitDock() {
    if (!frame) return;
    const on = main && main.items.querySelector('[aria-current="page"]');
    if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    frame.classList.toggle('sx-narrow', !!state.dock && frame.clientWidth > 0 && frame.clientWidth - rail.offsetWidth - state.dock.panel.offsetWidth - 8 < ROOM_MIN);
    /* Beside the dock the screen keeps a layout width of its own (kit.css .sx-docked): the dock never folds it. */
    frame.classList.toggle('sx-docked', !!state.dock && !frame.classList.contains('sx-narrow'));
    /* Lying over the screen it starts under the window's own strip (needs-you, messages, close), measured, never over it. */
    try {
      const strip = main.items.parentElement, a = frame.getBoundingClientRect(), b = strip.getBoundingClientRect(), k = frame.offsetWidth ? a.width / frame.offsetWidth : 1;
      const top = b.height > 0 && k > 0 ? Math.round((b.bottom - a.top) / k) : 0;
      if (top > 0) frame.style.setProperty('--sx-dock-top', top + 'px'); else frame.style.removeProperty('--sx-dock-top');
    } catch (e) { /* the stylesheet's own figure stands */ }
  }

  /* ── The ticket: every act that signs goes through one panel ────────────
     opts: {title, rows: [[k, v, tone]], verb, tone, note, refused, sign: async () => result,
            groups?: [[tag, rows]] (more tagged cards after the first: TARGET · PLAN · RACE · COST), gcols?: n (cards across),
            verbOf?: () => words (the commit's label, read again on each input/change in the ticket), cancel?: the dismiss link's words,
            lead?: node (what stands above the rows: the pick, when the pick is the choice), label?: the dialog's name
            when the first card's tag is not it}. A row may be a node (full width; dataset.lines its height in lines).
     Nothing is sent until the player presses the verb; a refusal stays on the
     ticket in its own words. `refused` is a preview the backend already turned
     down: its words are shown and there is no verb to press. Resolves true when signed. */
  /* A ticket row: the label keeps to its words, the value takes the rest and wraps onto as many lines as it needs. */
  function ticketRow(row) {
    row.classList.add('sx-ticket-row');
    /* The label is read whole as well: it wraps, it is never cut to "L…". */
    if (row.firstChild && row.firstChild.classList) { row.firstChild.classList.remove('el'); row.firstChild.classList.add('sx-ticket-label'); }
    const v = row.lastChild;
    if (v && v.classList) v.classList.add('sx-ticket-value');
    return row;
  }
  /* About 30 label characters fit beside a ticket's label; each further 30 is another line. */
  function ticketHeight(opts) {
    const per = Math.max(18, Math.round(30 * ((opts.w || 300) / 300)));
    /* A row is as tall as the taller of its two sides: the value beside its label, or the label wrapped in its 45%. */
    const lines = (opts.rows || []).filter(Boolean).reduce((n, r) => { if (r.nodeType) return n + (Number(r.dataset && r.dataset.lines) || Math.max(1, Math.ceil(String(r.textContent || '').length / per))); const k = String(r[0] == null ? '' : r[0]).length, v = String(r[1] && r[1].nodeType ? r[1].textContent : r[1] == null ? '' : r[1]).length; return n + Math.max(1, Math.ceil(v / Math.max(8, per - Math.min(k, 13))), Math.ceil(k / 13)); }, 0);
    const note = opts.note ? 14 + Math.ceil(String(opts.note).length / 52) * 12 : 0, refused = opts.refused ? 34 + Math.ceil(String((opts.refused && opts.refused.message) || opts.refused).length / 40) * 8 : 0;
    /* Each further group is its own tagged card (its tag and padding ~30), its rows counted as the first card's are;
       laid gcols across, the groups' rows share the height. A lead (the pick) is ~40 more. */
    const groups = ticketGroups(opts), gcols = Math.max(1, Number(opts.gcols) || 1);
    const more = groups.length ? Math.ceil(groups.reduce((n, g) => n + ticketHeight({ w: (opts.w || 300) / gcols, rows: g[1] }) - 132 + 30, 0) / gcols) : 0;
    return Math.max(150, 132 + lines * 18 + note + refused + more + (opts.lead ? 40 : 0));
  }
  /* opts.groups: [[tag, rows], …] — more cards after the first, each tagged (TARGET · PLAN · RACE · COST). */
  const ticketGroups = opts => (Array.isArray(opts.groups) ? opts.groups.filter(g => Array.isArray(g) && Array.isArray(g[1]) && g[1].some(Boolean)) : []);
  /* One tagged card of ticket rows. */
  function ticketCard(title, rows, note) {
    /* A row may be a node of its own (names in two columns, a line of words): it takes the card's whole width. */
    const card = K.sec(K.up(title), ...(rows || []).filter(Boolean).map(r => r.nodeType ? r : ticketRow(K.kv(K.up(r[0]), r[1] && r[1].nodeType ? r[1] : K.up(r[1]), r[2]))), note ? K.P(note) : null);
    card.classList.add('sx-ticket-rows');
    return card;
  }
  function ticket(opts) {
    return new Promise(resolve => {
      let done = false;
      float({
        /* Tall enough for its rows as they wrap (a value is never cut); past the window's height the rows scroll
           and the verb stays in view. opts.w widens a ticket whose values are long. */
        w: opts.w || 300, h: ticketHeight(opts), scrim: true,
        label: String(opts.label || opts.title || 'Confirm'),
        onClose: () => resolve(done),
        render(fit, close) {
          const status = K.col();
          const go = K.btn(opts.verb || 'SIGN', opts.tone === 'destructive' ? 'destructive' : 'primary', async () => {
            sending = true;
            K.disable(go, true);
            status.replaceChildren(K.loading('SENDING'));
            try {
              const r = await opts.sign();
              done = true;
              /* What the backend says it did, a planet in its words said by name (K.places.words). */
              const words = r && (r.message || r.summary);
              const told = K.places.words(words || 'sent');
              say(String(opts.label || opts.title || '') + ': ' + told);
              /* Done with nothing more to say (leave a room, a plain "sent"): the ticket puts itself away (owner
                 2026-12-21: no DONE to press for an act that is finished). */
              if (!words) { close(); return; }
              /* Done with words of its own: they stay to be read; the only act left is DONE (CANCEL has nothing to cancel). */
              status.replaceChildren(K.alert(K.up(told), 'default', 'success'));
              const shut = K.btn('DONE', 'secondary', close);
              (go.parentElement || fit).replaceChildren(K.sp(), shut);
              shut.focus();
            } catch (e) {
              status.replaceChildren(K.failed(e));
              say(String(opts.label || opts.title || '') + ' refused: ' + String((e && e.message) || e));
              sending = false;
              K.disable(go, false);
              judge();
            }
          });
          /* opts.why(): why what is in the ticket cannot be signed (words, or true when the ticket already says it); null when
             it can. The verb is off while there is a reason, so it never signs anything but what is on show. */
          const why = K.L('', 'warning'); why.classList.add('sx-ticket-why'); why.hidden = true;
          let sending = false;
          const judge = () => { if (sending || typeof opts.why !== 'function') return; let q = null; try { q = opts.why(); } catch (e) { q = true; } const t = typeof q === 'string' ? q : ''; K.disable(go, !!q); why.hidden = !t; if (why.textContent !== K.up(t)) why.textContent = K.up(t); };
          /* opts.verbOf(): the commit's words read again on every input and change in the ticket (the plan on the
             commit follows the fields: SEND 5 ALPHA TO TERN). */
          if (typeof opts.verbOf === 'function') {
            const relabel = () => { if (!go.isConnected) return; let t = null; try { t = opts.verbOf(); } catch (e) { t = null; } if (t && go.textContent !== String(t)) go.textContent = String(t); };
            fit.addEventListener('input', relabel); fit.addEventListener('change', relabel); setTimeout(relabel, 0);
          }
          const first = ticketCard(opts.title, opts.rows, opts.note), groups = ticketGroups(opts);
          /* Grouped rows (opts.groups): each group its own tagged card, all in one lane that scrolls as a whole,
             opts.gcols across. opts.lead (a node: the pick, when the pick is the choice) stands above them. */
          let card = first;
          if (groups.length) {
            card = K.col(first, ...groups.map(g => ticketCard(g[0], g[1])));
            card.classList.add('sx-ticket-lane');
            const gcols = Math.max(1, Number(opts.gcols) || 1);
            if (gcols > 1) { card.classList.add('sx-ticket-cols'); card.style.gridTemplateColumns = 'repeat(' + gcols + ', minmax(0, 1fr))'; }
          }
          const lead = opts.lead && opts.lead.nodeType ? opts.lead : null;
          if (lead) lead.classList.add('sx-ticket-lead');
          fit.parentElement.classList.add('sx-ticket');
          /* The estimate of its height is only that: once laid out, a ticket whose rows do not all show grows to
             hold them (up to the window), and stays centred. Past the window the rows scroll in their own lane. */
          const grow = () => {
            const body = groups.length ? card : card.querySelector(':scope > .sui-data-card-body'), wrap = fit.closest('.sx-float'), root = $('sx-root');
            if (!body || !wrap || !wrap.isConnected) return;
            const short = body.scrollHeight - body.clientHeight;
            if (!(short > 0)) return;
            const rootH = root.clientHeight || 525, h = Math.min(rootH - 8, (parseFloat(wrap.style.height) || wrap.offsetHeight) + short + 2);
            wrap.style.height = h + 'px'; wrap.style.top = Math.max(4, (rootH - h) / 2) + 'px';
          };
          setTimeout(grow, 0); setTimeout(grow, 120);
          if (typeof ResizeObserver === 'function') { try { new ResizeObserver(() => requestAnimationFrame(grow)).observe(card); } catch (e) { /* the rows scroll */ } }
          if (opts.refused) {
            const shut = K.btn('CLOSE', 'secondary', close);
            status.append(K.alert(opts.refused === true ? 'REFUSED' : K.up(String((opts.refused && opts.refused.message) || opts.refused)), 'destructive'));
            say(String(opts.label || opts.title || '') + ' refused' + (opts.refused === true ? '' : ': ' + String((opts.refused && opts.refused.message) || opts.refused)));
            fit.append(...(lead ? [lead] : []), card, status, K.sp(), K.row(K.sp(), shut));
            shut.focus();
            return;
          }
          const cancel = K.link(opts.cancel || 'CANCEL', close);
          /* Taller than the window: its last lines are under the fold, and it says so until they are reached. */
          const more = K.L('', 'hint'); more.classList.add('sx-ticket-why'); more.hidden = true;
          fit.append(...(lead ? [lead] : []), card, more, status, why, K.sp(), K.row(cancel, K.sp(), go));
          const long = card.querySelector('.sui-data-card-body'), under = () => { if (long) more.hidden = !(long.scrollHeight - long.clientHeight - long.scrollTop > 8); more.textContent = more.hidden ? '' : 'MORE BELOW'; };
          if (long && typeof ResizeObserver === 'function') { long.addEventListener('scroll', under, { passive: true }); const seen = new ResizeObserver(() => requestAnimationFrame(under)); seen.observe(long); for (const x of long.querySelectorAll('.sx-ticket-value, .sx-ticket-full')) seen.observe(x); }
          if (typeof opts.why === 'function') { fit.addEventListener('input', judge); fit.addEventListener('change', judge); if (typeof MutationObserver === 'function') new MutationObserver(judge).observe(card, { subtree: true, childList: true, characterData: true }); judge(); }
          /* The keys never start on the act that signs: they start in the ticket's first field, else on CANCEL
             (Enter there puts the ticket away; the verb is a deliberate Tab on). */
          const field = (lead && lead.querySelector('input:not([type="hidden"]), select, textarea')) || card.querySelector('input:not([type="hidden"]), select, textarea');
          (field || cancel).focus();
        },
      });
    });
  }

  /* ── Needs you ───────────────────────────────────────────────────────── */
  /* needs({focus: 'hold'}) opens it with the keys on HOLD ALL (the menu's "Hold all Orders"). */
  function needs(want) {
    const a = $('sx-alerts');
    if (a.classList.contains('sx-on')) { if (!(want && want.focus)) return closeFloats(); closeFloats(); }
    a.classList.add('sx-on'); a.setAttribute('aria-expanded', 'true');
    float({
      x: -4, y: 40, w: 380, h: 400, outside: true, anchor: a, label: 'Needs you', onClose: () => { a.classList.remove('sx-on'); a.setAttribute('aria-expanded', 'false'); },
      render(fit) {
        const draw = Shell.needsView || (f => f.append(K.L('NEEDS YOU · ' + state.counts.needs, 'warning'), K.empty(state.counts.needs ? 'OPEN A ROOM TO SEE IT' : 'NOTHING NEEDS YOU')));
        draw(fit, state.needsData, want && want.focus ? { focus: want.focus } : undefined);
      },
    });
  }
  /* The message icon. The comms room supplies the dock; until it has loaded,
     the icon opens the window. */
  function messages() {
    if (state.dock) return undock();
    if (state.room !== 'comms' && Shell.messagesDock) return Shell.messagesDock();
    Shell.go('#comms');
  }

  /* Every message icon and "message" action in a room: the conversation beside
     the room. target: a game id, or {objectId | playerId | roomId, guildId}.
     Planets and fleets have a room and players a direct conversation; any other
     object opens with its owner when the caller knows one, else the inbox. */
  function talk(target, owner) {
    let o = null;
    if (target && typeof target === 'object') o = target;
    else {
      const id = String(target || '');
      if (/^1-\d{1,9}$/.test(id)) o = { playerId: id };
      else if (/^(2|9)-\d{1,9}$/.test(id)) o = { objectId: id };
      else if (/^1-\d{1,9}$/.test(String(owner || ''))) o = { playerId: String(owner) };
    }
    /* Any other object (a guild, a substation, a struct, an offer, an agreement, a reactor) opens where it is
       talked about, with the object attached and its owner as the one to talk to. */
    const about = typeof target === 'string' && /^(?:0|3|4|5|10|11)-\d{1,9}$/.test(target) ? target : '';
    if (about && typeof Shell.messagesDock === 'function') {
      const from = /^1-\d{1,9}$/.test(String(owner || '')) ? String(owner) : '';
      if (state.room === 'comms') return Shell.go('#comms/about/' + encodeURIComponent(about) + (from ? '/' + encodeURIComponent(from) : ''));
      return Shell.messagesDock({ about, playerId: from || undefined });
    }
    if (typeof Shell.messagesDock !== 'function') return Shell.go('#comms');
    if (state.room === 'comms') return Shell.go(!o ? '#comms' : o.playerId ? '#comms/dm/' + encodeURIComponent(o.playerId) : o.objectId ? '#comms/object/' + encodeURIComponent(o.objectId) : '#comms');
    return Shell.messagesDock(o || undefined);
  }

  /* ── The menu (⌘K) ─────────────────────────────────────────────────────
     One list (menu.js), here in a float; the window over the game draws the
     same one alone. A pick is a route; the two acts that stay beside the room
     (needs-you, a conversation in the dock) are handed over as functions. */
  function menu(words) {
    if (state.menuOpen) return;
    state.menuOpen = true;
    let mounted = null;
    float({
      /* Wide enough for the placeholder and a row's description in full. */
      y: 4, w: 600, h: 440, scrim: true, label: 'Menu', onClose: () => { state.menuOpen = false; if (mounted) mounted.stop(); },
      render(fit, close) {
        mounted = window.ConsoleMenu.mount(fit, {
          close,
          /* (R10G: a pick here opens in place, as a press in this window does.) */
          go: r => { markInside(); Shell.go('#' + r); },
          needs,
          holdAll: () => needs({ focus: 'hold' }),
          directory: true,
          inside: true,
          talk: id => Shell.talk(id),
          /* You opens from your portrait, not the rail; Find offers its screens all the same. */
          rooms: () => railNow().flatMap(r => (r[0] === 'energy' ? [r, ['you', 'YOU']] : [r])).map(([id, label]) => { const def = rooms.get(id); return def ? { id, label, about: def.about, subs: def.subs || [] } : null; }).filter(Boolean),
          /* What only this window can do from the menu: the text size. */
          text: { now: () => textSize(), sizes: TEXT_SIZES, set: v => { textSize(v); say('Text size ' + v); } },
          counts: () => state.counts,
          needsData: state.needsData,
        });
        /* (A) Opened with words already typed (an old find address). */
        if (typeof words === 'string' && words && mounted && mounted.field) { mounted.field.value = words; mounted.field.dispatchEvent(new Event('input')); }
      },
    });
  }

  const Shell = {
    register(id, def) { def.title = def.title || (RAIL.find(r => r[0] === id) || [id, id.toUpperCase()])[1]; def.title = def.title[0] + def.title.slice(1).toLowerCase(); rooms.set(id, def); },
    go(hash) { if (location.hash === hash) route(); else location.hash = hash; },
    float, dock, undock, ticket, needs, messages, menu,
    /* A row kept at the top of the menu, in this window and over the game: a name and the route it opens. */
    pin(name, desc, route) { return window.ConsoleMenu.pin(name, desc, route); },
    refreshCounts,
    textSize, textSizes: TEXT_SIZES,
    say,
    /* Whether other people's names are hidden (Messages ▸ Identity sets it; that area replaces this reader when it loads). */
    hideNames() { try { return localStorage.getItem('structs.console.hide-names') === '1'; } catch (e) { return false; } },
    /* A person's name as it may be shown: the name, or their id alone while names are hidden. Your own is always shown
       (the shell knows your player; an area passes own = true for your replicants). */
    named(name, id, own) { return !own && id && id !== state.me && Shell.hideNames() ? String(id) : String(name || id || ''); },
    /* A planet's name as it is shown: "Oymop Major", or its id when it has no name (kit.js K.places). With room,
       "Oymop Major · 2-223". Shell.placeName(id) · Shell.placeName(id, row.planet_name, true) */
    placeName(id, name, room) { return K.placeText(id, name, room); },
    /* A choice kept on this machine for the whole Console: Shell.pref('hide-names') reads it, Shell.pref('hide-names', true)
       sets it. It is mirrored on <html data-pref-hide-names="…"> for CSS, and `sx-pref` is fired on the window ({detail: {key, value}}). */
    pref,
    /* Where an area's line on the rail leads (null: the area's own first screen). Shell.home('guild', '#guild/command/0-9') */
    home(id, hash) { const a = rail && rail.querySelector('.sx-rail-item[data-room="' + id + '"]'); if (a) a.href = hash || '#' + id; },
    /* The area ids on the rail now, in order (an area whose file is absent is left out). */
    areas: () => railNow().map(r => r[0]),
    /* Is this area (or the map, or messages) loaded in this window? Shell.has('assets') */
    has: id => rooms.has(String(id)),
    /* (A) An object's ONE page, opened where you are (see Object pages): Shell.open('1-61') · Shell.open('2-8840', 'raids').
       Shell.dossier is the same door under its old name. */
    open(id, tab, opts) { openObject(id, tab, opts); },
    dossier(id, tab) { openObject(id, tab); },
    /* The address of an object's page over the screen on show (for an href; pressing it should still call open()). */
    objectHref(id, tab) { const cur = objectOf(rawParts()); const base = cur && cur.base.length ? '#' + cur.base.map(enc).join('/') : state.base || lastBase(); return objHash(base, String(id || ''), tabPath(tab)); },
    Obj,
    /* A planet or a fleet on the map: its own window (see Maps, above). Shell.map('2-223') · Shell.map('2-223', '5-812') */
    map(target, structId) { return openMap(target, structId); },
    talk, objectRoom: id => talk(id),
    /* ONE struct switched off or on, through the ticket: Shell.structSwitch({id, type, owner, ownerName, online}).
       Resolves true when it was signed. (Activating is a charged act on the chain; deactivating is not.) */
    structSwitch(st) {
      const id = String((st && st.id) || ''), on = !(st && st.online), name = K.structName(st && st.type);
      return ticket({
        title: on ? 'Activate' : 'Deactivate',
        rows: [['STRUCT', name === '—' ? id : name], ['ID', id], st && st.ownerName ? ['OWNER', st.ownerName] : null, ['NOW', on ? 'OFFLINE' : 'ONLINE'], ['AFTER', on ? 'ONLINE' : 'OFFLINE', on ? 'primary' : 'warning'], ['SPENDS CHARGE', on ? 'YES' : 'NO']],
        verb: on ? 'ACTIVATE' : 'DEACTIVATE', tone: on ? null : 'destructive',
        sign: async () => { const r = await S.structSwitch(st.owner, id, on); return { message: typeof r === 'string' ? r : (r && (r.message || r.summary)) || (on ? 'ACTIVATED' : 'DEACTIVATED') }; },
      });
    },
    get state() { return state; },
  };
  window.Shell = Shell;

  /* The desktop app tells a window when it had to move or resize it. */
  window.ConsoleWindowRecovery = function (what) {
    if (what === 'clear') return;
    const note = K.alert(what === 'failed' ? 'THIS WINDOW COULD NOT BE PUT BACK WHERE IT WAS' : 'THIS WINDOW WAS MOVED TO FIT THE SCREEN', 'warning');
    main.fit.prepend(note);
    setTimeout(() => note.remove(), 8000);
  };

  let booted = false;
  function boot() {
    if (booted) return;
    booted = true;
    build();
    /* (A) Back and forward between object pages (pushState entries) route too, once: the hashchange that comes with
       the same step routes first, and the step is then already on show. */
    window.addEventListener('popstate', () => setTimeout(() => { if (location.hash !== state.shown) route(); }, 0));
    window.addEventListener('hashchange', route);
    window.addEventListener('resize', fitDock);
    document.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); menu(); } });
    /* Escape puts the dock away when nothing floats over the window (a float takes its own Escape first). */
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || e.defaultPrevented || !state.dock || state.floats.size) return;
      /* …when the keys are inside the dock, or no field elsewhere has them (Escape in a screen's own field is that field's). */
      const at = document.activeElement, inside = !!at && state.dock.panel.contains(at);
      if (!inside && at && /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName) && String(at.value || '') !== '') return;
      e.preventDefault(); undock();
    });
    /* The native menu bar: View ▸ Text Size. */
    window.ConsoleTextSize = v => { textSize(v); say('Text size ' + v); };
    route();
    refreshCounts();
    /* The backend says when Needs you or the verdict changes; the timer is only a backstop for a missed event. */
    const t = setInterval(refreshCounts, 120000);
    window.addEventListener('focus', refreshCounts);
    window.addEventListener('beforeunload', () => clearInterval(t));
    try {
      const ev = window.__TAURI__ && window.__TAURI__.event;
      if (ev && ev.listen) {
        let soon = null;
        const nudge = () => { if (soon) return; soon = setTimeout(() => { soon = null; refreshCounts(); }, 250); };
        ev.listen('needs-you-changed', nudge);
        ev.listen('status-changed', nudge);
      }
    } catch (e) { /* no event bridge: the backstop still reads */ }
  }
  /* The kit says what it waits on through the window's live region, and a wait with no retry of its own is
     offered this one: the screen drawn again (inside a float there is none: the float closes and reopens). */
  K.say = say;
  K.stuck = node => (node && node.closest && node.closest('.sx-float') ? null : () => route());
  /* Rooms are script tags after this one, so wait for the document even when it has already parsed this far. */
  if (document.readyState === 'complete') setTimeout(boot, 0);
  else window.addEventListener('load', boot);
  document.addEventListener('DOMContentLoaded', () => setTimeout(boot, 0));
})();
