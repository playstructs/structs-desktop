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
  const RAIL = [['armada', 'ARMADA'], ['energy', 'ENERGY'], ['guild', 'GUILD'], ['cluster', 'WORK'], ['lab', 'INTEL'], ['sim', 'SIM'], ['settings', 'SYSTEM']];
  /* Roots that are not on the rail but still route (messages is the icon). */
  const ALIAS = { spectator: ['armada', 'raids'], work: ['cluster'], intel: ['lab'], system: ['settings'], messages: ['comms'] };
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

  let frame, rail, main, dockPanel, over;
  function build() {
    const root = $('sx-root');
    frame = K.el('div'); frame.id = 'sx-frame';
    over = K.el('div'); over.id = 'sx-over';

    rail = panel('sx-rail');
    const rs = screen(true), rb = K.el('div', 'sui-page-body-screen sx-body'), list = K.el('nav', 'sx-rail-list');
    list.setAttribute('aria-label', 'Rooms');
    /* Top of the rail: who is playing. Filled in once the account is read; the rail keeps its shape meanwhile. */
    const who = K.el('div', 'sx-who'); who.id = 'sx-who';
    who.append(K.pp(null, 56));
    list.append(who);
    for (const [id, label] of RAIL) {
      const a = K.el('a', 'sx-rail-item'); a.href = '#' + id; a.dataset.room = id;
      a.append(RAIL_ICON[id] ? K.ic(RAIL_ICON[id]) : K.el('span'), K.L(label));
      list.append(a);
    }
    /* Bottom of the rail: the Structs mark. It turns red when the app reports a problem, and leads to Status. */
    const mark = K.el('a', 'sx-mark'); mark.id = 'sx-mark'; mark.href = '#settings/status';
    mark.setAttribute('aria-label', 'Structs: all running');
    list.append(K.sp(), mark);
    rb.append(list); rs.append(rb); rail.chunk.append(rs);

    main = framed('sx-main');
    main.fit.id = 'workspace';
    main.fit.setAttribute('role', 'main');
    const alerts = navIcon('sx-alerts', 'Needs you', () => Shell.needs());
    alerts.id = 'sx-alerts';
    const msgs = navIcon('sx-messages', 'Messages', () => Shell.messages());
    msgs.id = 'sx-messages';
    const close = navIcon('', 'Close this window', closeWindow);
    close.append(K.el('i', 'sui-icon-md icon-close'));
    main.right.append(alerts, msgs, close);

    frame.append(rail, main.panel);
    root.append(frame, over);
    paintCounts();
  }
  function closeWindow() {
    try { const w = window.__TAURI__ && window.__TAURI__.window; if (w && w.getCurrentWindow) return void Promise.resolve(w.getCurrentWindow().close()).catch(() => window.close()); } catch (e) { /* fall through */ }
    window.close();
  }

  function paintCounts() {
    const a = $('sx-alerts'), m = $('sx-messages');
    if (!a) return;
    const i = K.el('i', 'sui-icon sui-icon-attention'); i.setAttribute('aria-hidden', 'true');
    a.replaceChildren(i); if (state.counts.needs) a.append(K.B(String(state.counts.needs), 'warning'));
    a.setAttribute('aria-label', 'Needs you: ' + (state.counts.needs || 'nothing'));
    m.replaceChildren(K.el('i', 'sui-icon-md icon-phone')); if (state.counts.unread) m.append(K.B(String(state.counts.unread)));
    m.setAttribute('aria-label', 'Messages: ' + (state.counts.unread || 'none') + ' unread');
    m.classList.toggle('sx-on', state.room === 'comms' || !!state.dock);
  }
  /* The portrait and guild mark at the top of the rail. Each part is optional: no portrait attributes gives the
     member glyph, no guild logo gives no badge. A guild's logo is only ever drawn from the app's own data URL. */
  /* How big the Console draws. Kept on this machine; applied before the first paint. */
  const TEXT_KEY = 'structs.console.text', TEXT_SIZES = ['small', 'medium', 'large'];
  function textSize(next) {
    let v = 'medium';
    try { if (next && TEXT_SIZES.includes(next)) localStorage.setItem(TEXT_KEY, next); v = localStorage.getItem(TEXT_KEY) || 'medium'; } catch (e) { v = next || 'medium'; }
    if (!TEXT_SIZES.includes(v)) v = 'medium';
    document.documentElement.dataset.text = v;
    if (next) window.dispatchEvent(new Event('resize'));
    return v;
  }
  textSize();
  const RAIL_ICON = { armada: 'fleet-tile', energy: 'transfers', guild: 'guild', cluster: 'refine', lab: 'detected', sim: 'raid', settings: 'computer' };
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
    state.whoDone = true;
    let attrs = null, guild = null, picture = null;
    try { const p = await S.playerProfile(me.player_id); const pl = p && ((p.entity && p.entity.Player) || p.player || p); attrs = (pl && (pl.pfpClientRenderAttributes || pl.pfp_attrs)) || null; picture = pl && pl.pfp; } catch (e) { /* glyph */ }
    try { if (me.guild_id) guild = await S.guildMark(me.guild_id); } catch (e) { /* no badge */ }
    const face = K.el('a', 'sx-who-face'); face.href = '#'; face.setAttribute('aria-label', 'You: ' + (me.name || me.player_id));
    face.addEventListener('click', e => { e.preventDefault(); Shell.dossier(me.player_id); });
    const portrait = K.pp(attrs, 56); face.append(portrait); ownPicture(picture, face, portrait);
    if (guild && typeof guild.image === 'string' && guild.image.startsWith('data:image/')) {
      const g = K.el('a', 'sx-who-guild'); g.href = '#guild'; g.setAttribute('aria-label', 'Guild: ' + (guild.name || me.guild_id));
      const img = document.createElement('img'); img.alt = ''; img.src = guild.image;
      g.append(img); face.append(g);
    }
    const text = K.col(K.el('span', 'sui-text-label el', K.up(me.name || me.player_id)), K.el('span', 'sui-text-label sui-text-hint sx-who-guildname', K.up((guild && guild.name) || me.guild_id || '')));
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
  function parse() {
    let parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
    if (!parts.length) parts = [localStorage.getItem('structs.console.last-room') || 'armada'];
    if (ALIAS[parts[0]]) parts = ALIAS[parts[0]].concat(parts.slice(1));
    if (!rooms.has(parts[0])) {
      /* A root that is no room (a route kept from a room that has since left) opens the default room, and the
         address says so: the app reads this window's route back when it saves a layout. */
      const was = parts[0];
      parts = [rooms.has('armada') ? 'armada' : rooms.keys().next().value];
      if (!RAIL.some(r => r[0] === was) && !['comms', 'map'].includes(was)) { try { history.replaceState(history.state, '', '#' + parts[0]); } catch (e) { /* the route still draws */ } }
    }
    return parts;
  }
  function route() {
    const parts = parse(), def = rooms.get(parts[0]);
    state.gen++;
    for (const f of state.cleanup.splice(0)) { try { f(); } catch (e) { /* a failed cleanup must not stop the route */ } }
    closeFloats();
    const gen = state.gen, subs = def.subs || [];
    let sub = parts[1], rest = parts.slice(2);
    if (!subs.some(s => s[0] === sub)) { rest = parts.slice(1); sub = subs.length ? subs[0][0] : ''; if (def.owns && def.owns(parts[1])) { sub = def.owns(parts[1]); } }
    state.room = parts[0]; state.sub = sub;
    try { localStorage.setItem('structs.console.last-room', parts[0]); } catch (e) { /* private mode */ }
    for (const a of rail.querySelectorAll('.sx-rail-item')) {
      if (a.dataset.room === parts[0]) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
    main.items.replaceChildren(...subs.map(([id, label]) => {
      const a = K.el('a', 'sui-screen-nav-item' + (id === sub ? ' sui-mod-active' : ''), label);
      a.href = '#' + parts[0] + '/' + id;
      if (id === sub) a.setAttribute('aria-current', 'page');
      return a;
    }));
    const on = main.items.querySelector('[aria-current="page"]');
    if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    document.title = 'Structs · ' + def.title;
    const host = main.fit;
    host.classList.remove('sx-full');
    host.replaceChildren(K.el('h1', 'sx-sr', def.title));
    main.body.scrollTop = 0;
    paintCounts();
    const ctx = {
      host, sub, rest, K, S,
      alive: () => gen === state.gen,
      go: Shell.go,
      cleanup: f => state.cleanup.push(f),
      refresh: route,
      /* Draw a read: shows "reading", then the result of draw(data), or the failure with a retry. */
      async load(read, draw, what) {
        const slot = K.col(K.loading(what)); slot.classList.add('sx-gap');
        host.append(slot);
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
    try { def.render(ctx); } catch (e) { host.append(K.failed(e, route)); }
  }

  /* ── Floating panels, the dock ───────────────────────────────────────── */
  function closeFloats() { for (const f of [...state.floats]) f.close(); }
  /* opts: {x, y, w, h, scrim, render(fit, close)}. Coordinates are layout px. */
  function float(opts) {
    const f = framed(''), wrap = f.panel;
    wrap.classList.add('sx-float');
    f.items.parentElement.parentElement.remove(); /* no nav strip on a float */
    const rootW = $('sx-root').clientWidth, rootH = $('sx-root').clientHeight;
    const w = Math.min(opts.w || 300, rootW - 8), h = Math.min(opts.h || 300, rootH - 8);
    wrap.style.width = w + 'px'; wrap.style.height = h + 'px';
    wrap.style.left = Math.max(4, Math.min(opts.x == null ? (rootW - w) / 2 : opts.x < 0 ? rootW + opts.x - w : opts.x, rootW - w - 4)) + 'px';
    wrap.style.top = Math.max(4, Math.min(opts.y == null ? (rootH - h) / 2 : opts.y, rootH - h - 4)) + 'px';
    let scrim = null;
    if (opts.scrim) { scrim = K.el('div', 'sx-scrim'); scrim.addEventListener('click', () => handle.close()); over.append(scrim); }
    over.append(wrap);
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); handle.close(); } };
    document.addEventListener('keydown', onKey, true);
    /* opts.outside: a press anywhere else closes it. The press still reaches what was under it; a press on
       the control that opened it (opts.anchor) is left to that control's own toggle. */
    const onOut = e => { if (!wrap.contains(e.target) && !(opts.anchor && opts.anchor.contains(e.target))) handle.close(); };
    if (opts.outside) document.addEventListener('mousedown', onOut, true);
    const before = document.activeElement;
    const handle = {
      fit: f.fit, panel: wrap,
      close() {
        if (!state.floats.delete(handle)) return;
        document.removeEventListener('keydown', onKey, true);
        document.removeEventListener('mousedown', onOut, true);
        wrap.remove(); if (scrim) scrim.remove();
        if (opts.onClose) opts.onClose();
        if (before && before.focus && document.contains(before)) before.focus();
      },
    };
    state.floats.add(handle);
    opts.render(f.fit, handle.close);
    return handle;
  }

  /* The dock: a panel beside the room. tabs: [{label, render(fit)}]. */
  function dock(tabs, active, onExpand) {
    undock();
    const d = framed('sx-dock');
    const show = i => {
      d.items.replaceChildren(...tabs.map((t, j) => {
        const a = K.el('a', 'sui-screen-nav-item' + (i === j ? ' sui-mod-active' : ''), t.label);
        a.href = '#'; a.addEventListener('click', e => { e.preventDefault(); show(j); });
        return a;
      }));
      d.fit.replaceChildren();
      tabs[i].render(d.fit);
    };
    if (onExpand) { const x = navIcon('', 'Open in the full window', onExpand); x.append(K.el('i', 'sui-icon-md icon-link-out')); d.right.append(x); }
    const c = navIcon('', 'Close messages', undock); c.append(K.el('i', 'sui-icon-md icon-close')); d.right.append(c);
    frame.append(d.panel);
    state.dock = d;
    fitDock();
    show(active || 0);
    paintCounts();
    return d;
  }
  function undock() { if (state.dock) { state.dock.panel.remove(); state.dock = null; fitDock(); paintCounts(); } }
  /* A room needs ROOM_MIN layout px beside the rail and the dock; in a narrower window the dock lies over the room instead. */
  const ROOM_MIN = 400;
  function fitDock() {
    if (!frame) return;
    const on = main && main.items.querySelector('[aria-current="page"]');
    if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    frame.classList.toggle('sx-narrow', !!state.dock && frame.clientWidth > 0 && frame.clientWidth - rail.offsetWidth - state.dock.panel.offsetWidth - 8 < ROOM_MIN);
  }

  /* ── The ticket: every act that signs goes through one panel ────────────
     opts: {title, rows: [[k, v, tone]], verb, tone, note, refused, sign: async () => result}.
     Nothing is sent until the player presses the verb; a refusal stays on the
     ticket in its own words. `refused` is a preview the backend already turned
     down: its words are shown and there is no verb to press. Resolves true when signed. */
  function ticket(opts) {
    return new Promise(resolve => {
      let done = false;
      float({
        w: 300, h: Math.min(360, 150 + (opts.rows || []).length * 18 + (opts.note ? 30 : 0) + (opts.refused ? 34 : 0)), scrim: true,
        onClose: () => resolve(done),
        render(fit, close) {
          const status = K.col();
          const go = K.btn(opts.verb || 'SIGN', opts.tone === 'destructive' ? 'destructive' : 'primary', async () => {
            K.disable(go, true);
            status.replaceChildren(K.loading('SENDING'));
            try {
              const r = await opts.sign();
              done = true;
              status.replaceChildren(K.alert(K.up((r && (r.message || r.summary)) || 'SENT'), 'default', 'success'));
              go.replaceWith(K.btn('DONE', 'secondary', close));
            } catch (e) {
              status.replaceChildren(K.failed(e));
              K.disable(go, false);
            }
          });
          const card = K.sec(K.up(opts.title), ...(opts.rows || []).filter(Boolean).map(r => K.kv(K.up(r[0]), r[1] && r[1].nodeType ? r[1] : K.up(r[1]), r[2])), opts.note ? K.T(opts.note) : null);
          if (opts.refused) {
            const shut = K.btn('CLOSE', 'secondary', close);
            status.append(K.alert(opts.refused === true ? 'REFUSED' : K.up(String((opts.refused && opts.refused.message) || opts.refused)), 'destructive'));
            fit.append(card, status, K.sp(), K.row(K.sp(), shut));
            shut.focus();
            return;
          }
          fit.append(card, status, K.sp(), K.row(K.link('CANCEL', close), K.sp(), go));
          go.focus();
        },
      });
    });
  }

  /* ── Needs you ───────────────────────────────────────────────────────── */
  function needs() {
    const a = $('sx-alerts');
    if (a.classList.contains('sx-on')) return closeFloats();
    a.classList.add('sx-on');
    float({
      x: -4, y: 40, w: 316, h: 380, outside: true, anchor: a, onClose: () => a.classList.remove('sx-on'),
      render(fit) {
        const draw = Shell.needsView || (f => f.append(K.L('NEEDS YOU · ' + state.counts.needs, 'warning'), K.empty(state.counts.needs ? 'OPEN A ROOM TO SEE IT' : 'NOTHING NEEDS YOU')));
        draw(fit, state.needsData);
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
    if (typeof Shell.messagesDock !== 'function') return Shell.go('#comms');
    if (state.room === 'comms') return Shell.go(!o ? '#comms' : o.playerId ? '#comms/dm/' + encodeURIComponent(o.playerId) : o.objectId ? '#comms/object/' + encodeURIComponent(o.objectId) : '#comms');
    return Shell.messagesDock(o || undefined);
  }

  /* ── The menu (⌘K) ─────────────────────────────────────────────────────
     One list (menu.js), here in a float; the window over the game draws the
     same one alone. A pick is a route; the two acts that stay beside the room
     (needs-you, a conversation in the dock) are handed over as functions. */
  function menu() {
    if (state.menuOpen) return;
    state.menuOpen = true;
    let mounted = null;
    float({
      y: 4, w: 380, h: 420, scrim: true, onClose: () => { state.menuOpen = false; if (mounted) mounted.stop(); },
      render(fit, close) {
        mounted = window.ConsoleMenu.mount(fit, {
          close,
          go: r => Shell.go('#' + r),
          needs,
          talk: id => Shell.talk(id),
          rooms: () => RAIL.map(([id, label]) => { const def = rooms.get(id); return def ? { id, label, about: def.about, subs: def.subs || [] } : null; }).filter(Boolean),
          counts: () => state.counts,
          needsData: state.needsData,
        });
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
    /* Supplied by rooms once they load. */
    dossier(id) { Shell.go('#lab/lookup/object/' + encodeURIComponent(id)); },
    map(target) { return rooms.has('map') ? Shell.go('#map/' + encodeURIComponent(String(target))) : S.openMap(String(target)); },
    talk, objectRoom: id => talk(id),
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
    window.addEventListener('hashchange', route);
    window.addEventListener('resize', fitDock);
    document.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); menu(); } });
    route();
    refreshCounts();
    const t = setInterval(refreshCounts, 30000);
    window.addEventListener('focus', refreshCounts);
    window.addEventListener('beforeunload', () => clearInterval(t));
  }
  /* Rooms are script tags after this one, so wait for the document even when it has already parsed this far. */
  if (document.readyState === 'complete') setTimeout(boot, 0);
  else window.addEventListener('load', boot);
  document.addEventListener('DOMContentLoaded', () => setTimeout(boot, 0));
})();
