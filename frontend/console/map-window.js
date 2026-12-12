/* Structs Desktop — the map window.
 *
 * A `raid-*` window (and, in a browser, the pop-out's tab) is the Console's
 * map screen standing alone: the same kit, the same panels (room-map.js draws
 * them; this file only lays them out), no menu down the side.
 *
 *   title strip   name · id · owner [tag] · one state badge · PAUSE while a raid plays
 *                 ✉ n · LOG · PANELS · FULL MAP · OPEN IN CONSOLE
 *   left panel    the place: owner, shield, ore, power, structs, fleets, last raid
 *   the map       ../raidview.html, framed (`embed=1&hud=0`)
 *   right panel   the selected struct; else a live raid's facts; else Messages
 *   battle log    a drawer over the map's foot
 *
 * map-window.html?planet=2-N | fleet=9-N [&label=raid-…] [&warning=<route>] [#struct=5-N]
 *
 * This window shows what other players wrote, so the desktop app lets it read
 * and nothing more (`require_trusted`): it signs no move, raid or recall. What
 * it may do is what the old window did: press the map's own acts, post a
 * message to the place's conversation, and open the Console.
 *
 * Loaded BEFORE room-map.js: it supplies the few things that file asks of the
 * Console's shell, then mounts `ConsoleMap` once the page has parsed.
 */
(function () {
  'use strict';
  const K = window.Kit, CS = window.ConsoleServices;
  const PLANET = /^2-\d{1,9}$/, FLEET = /^9-\d{1,9}$/, PLAYER = /^1-\d{1,9}$/, STRUCT = /^5-\d{1,9}$/;
  const q = new URLSearchParams(location.search);
  const web = window.__BOARD_WEB__ === true;
  const kind = FLEET.test(q.get('fleet') || '') ? 'fleet' : 'planet';
  const id = kind === 'fleet' ? q.get('fleet') : PLANET.test(q.get('planet') || '') ? q.get('planet') : '';
  /* The desktop app feeds a map window under the window's own label; a browser tab has none and watches for itself. */
  const feed = !web && /^raid-[A-Za-z0-9_-]{1,60}$/.test(q.get('label') || '') ? q.get('label') : '';
  const picked = STRUCT.test((/^#struct=(.+)$/.exec(location.hash || '') || [])[1] || '') ? /^#struct=(.+)$/.exec(location.hash)[1] : '';
  const NARROW = 1100;

  const invoke = (command, args) => {
    const core = window.__TAURI__ && window.__TAURI__.core;
    return core ? core.invoke(command, args || {}) : Promise.reject(new Error('Desktop connection unavailable.'));
  };
  const store = {
    get(key) { try { return localStorage.getItem(key); } catch (e) { return null; } },
    set(key, value) { try { if (value == null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch (e) { /* kept for this window only */ } },
  };

  /* ── Text size: the Console's own setting, followed live ─────────────── */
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

  /* ── The frame of the window ─────────────────────────────────────────── */
  const root = document.getElementById('sx-root');
  const win = K.el('div', 'sui-panel sui-theme-player'); win.id = 'mw';
  const chunk = K.el('div', 'sui-panel-chunk sui-mod-grow sui-mod-shrink'), screen = K.el('div', 'sui-screen sui-screen-full-width mw-screen');
  win.append(K.el('div', 'sui-panel-edge-left'), chunk, K.el('div', 'sui-panel-edge-right'));
  const strip = K.el('div', 'mw-strip'); strip.setAttribute('role', 'banner');
  const line = K.el('div', 'mw-line'); line.setAttribute('aria-label', 'Planet in one line'); line.hidden = true;
  const body = K.el('div', 'mw-body');
  const aside = K.el('div', 'mw-right'); aside.hidden = true;
  const msgHost = K.el('section', 'mw-msgs'); msgHost.setAttribute('aria-label', 'Messages'); msgHost.hidden = true;
  const live = K.el('div', 'sx-sr'); live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite');
  screen.append(strip, line, body); chunk.append(screen); root.append(win, live);
  function say(text) { live.textContent = ''; setTimeout(() => { live.textContent = String(text || ''); }, 30); }
  K.say = say;

  /* The way back to the raid warning that opened this window (../raidview-origin.js drives these two by id). */
  const origin = K.el('button', 'sui-screen-btn sui-mod-secondary hidden', 'BACK TO WARNING'); origin.type = 'button'; origin.id = 'rv-warning-origin';
  const originStatus = K.el('span', 'sui-text-label sui-text-warning hidden'); originStatus.id = 'rv-warning-status'; originStatus.setAttribute('role', 'status');
  strip.append(origin, originStatus);   /* in the page from the start: that script finds them as it loads */
  /* The way out of a panel that lies over something: the close mark, named. */
  function shut(label, act) {
    const a = K.el('a', 'door mw-shut'); a.href = '#'; a.setAttribute('role', 'button'); a.setAttribute('aria-label', label);
    a.addEventListener('click', e => { e.preventDefault(); act(); });
    a.append(K.ic('close'));
    return a;
  }
  /* A door that would not open says why, in the backend's words. */
  const doorStatus = K.el('span', 'mw-door-status');
  function refused(error) { doorStatus.replaceChildren(K.L(K.up(String((error && error.message) || error)).slice(0, 80), 'warning')); say(String((error && error.message) || error)); }

  /* ── The Console, from here ──────────────────────────────────────────── */
  async function openConsole(route) {
    route = String(route || '').replace(/^#/, '');
    doorStatus.replaceChildren();
    try {
      if (web) { if (!window.open('index.html' + (route ? '#' + route : ''), '_blank', 'noopener')) throw new Error('The browser blocked the new tab.'); }
      else await invoke('open_console_window', route ? { route } : {});
    } catch (e) { refused(e); }
  }
  let me = '';
  const hideNames = () => store.get('structs.console.hide-names') === '1';
  /* What room-map.js asks of the Console's shell. Every route is a door into the Console; nothing here signs. */
  window.Shell = {
    solo: true,
    register() {},
    go: hash => openConsole(hash),
    dossier: target => openConsole('lab/lookup/object/' + encodeURIComponent(String(target))),
    map(target) {
      target = String(target || '');
      if (target === id || !(PLANET.test(target) || FLEET.test(target))) return Promise.resolve();
      if (web) { window.open('map-window.html?' + (PLANET.test(target) ? 'planet=' : 'fleet=') + target, '_blank', 'noopener'); return Promise.resolve(); }
      return invoke('mcp_raid_view_open', PLANET.test(target) ? { planetId: target } : { fleetId: target }).catch(refused);
    },
    talk: () => setMessages(true), objectRoom: () => setMessages(true),
    hideNames,
    named: (name, pid, own) => (!own && pid && pid !== me && hideNames() ? String(pid) : String(name || pid || '')),
    ticket: () => Promise.resolve(false),
    textSize, textSizes: TEXT_SIZES, say,
    has: area => area === 'map',
  };
  /* A link written as a Console route (`#armada/orders/defend`) opens the Console there. */
  root.addEventListener('click', e => {
    const a = e.target && e.target.closest ? e.target.closest('a[href]') : null, href = a ? a.getAttribute('href') : '';
    if (!a || !/^#[a-z]/.test(href || '')) return;
    e.preventDefault(); openConsole(href);
  });

  /* The services the panels read through. Who is playing comes from the read this window may make (the Console's
     account read is refused here); the portrait for the composer comes with it. */
  const S = Object.create(CS);
  let account = null;
  S.accountContext = () => account || (account = invoke('mcp_inventory', { player: 'primary' }).then(d => {
    const p = d && d.player;
    if (!p || !PLAYER.test(String(p.player_id || ''))) throw new Error('Account unavailable.');
    me = p.player_id;
    return { player_id: p.player_id, name: p.name || '', pfp_attrs: p.pfp_attrs || null };
  }).catch(e => { account = null; throw e; }));

  /* ── What this window remembers (per place, on this machine) ─────────── */
  const PREF_KEY = 'structs.map-window.' + (id || 'none');
  const prefs = { left: true, right: true, full: false, msgs: null };
  try { const saved = JSON.parse(store.get(PREF_KEY) || 'null'); if (saved && typeof saved === 'object') for (const k of Object.keys(prefs)) if (typeof saved[k] === 'boolean') prefs[k] = saved[k]; } catch (e) { /* the defaults stand */ }
  const save = () => store.set(PREF_KEY, JSON.stringify(prefs));

  let handle = null, view = null, narrow = false, paused = false, menu = null, cards = {}, cardsFor = '';
  const frameView = () => { try { return handle && handle.frame.contentWindow ? handle.frame.contentWindow.RaidView : null; } catch (e) { return null; } };
  const playing = () => { const R = frameView(); try { return !!(R && R._queue && R._queue().length); } catch (e) { return false; } };

  /* ── Messages about this place ───────────────────────────────────────── */
  /* The same reads and the same two writes the old rail made: the place's own conversation once it is joined
     (matrix_timeline), every mention of the place until then (matrix_object_chatter); speaking joins it
     (matrix_object_room_create) and posts one line (matrix_send). Nothing else is written from here. */
  const C = window.StructsComms, E = window.StructsEvents;
  const SEEN_KEY = 'structs.map-window.seen.' + (id || 'none');
  const msg = { rows: [], room: null, guild: null, connected: false, known: false, error: null, loading: false, again: false, sending: false, sendError: null, draft: '', seen: store.get(SEEN_KEY) || '' };
  const sessionKey = () => { const p = C && C.primary(); return p ? p.key : undefined; };
  const inRoom = () => !!(msg.room && msg.room.room_id && msg.room.joined);
  const reachable = () => !!(msg.room && (msg.room.joined || msg.room.room_id || msg.room.can_create));
  const said = () => msg.rows.filter(h => h && h.message && (h.message.kind || 'text') !== 'event');
  /* Open by the player's own choice once they have made one; until then, open only when something has been said. */
  const messagesOpen = () => (prefs.msgs == null ? said().length > 0 : prefs.msgs);
  function unread() {
    const rows = said(), at = msg.seen ? rows.findIndex(h => h.message.event_id === msg.seen) : -1;
    return rows.slice(at + 1).filter(h => !h.message.self).length;
  }
  function markSeen() {
    const rows = said(), last = rows.length ? rows[rows.length - 1].message.event_id : '';
    if (last && last !== msg.seen) { msg.seen = last; store.set(SEEN_KEY, last); }
  }
  /* Does this text name THIS place, and not one whose id merely starts the same way (2-1 inside 2-15361)? */
  function mentions(text, target) {
    text = String(text || '');
    for (let at = text.indexOf(target); at !== -1; at = text.indexOf(target, at + 1)) {
      const before = at === 0 ? '' : text[at - 1], after = text[at + target.length] || '';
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
    if (C && C.known() && !C.signedIn()) { msg.connected = false; msg.error = null; msg.known = true; return paintMessages(); }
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
    paintMessages();
  }
  async function send() {
    let text = msg.draft.trim();
    if (msg.sending || !text || !msg.connected || !reachable() || (C && !C.can('send'))) return;
    /* A leading slash means what it means in Messages: `//` is a literal slash, `/me` an emote; any other command is not a message. */
    let msgtype = null;
    if (text.startsWith('//')) text = text.slice(1);
    else if (text[0] === '/') {
      const emote = /^\/me\s+([\s\S]+)$/.exec(text);
      if (!emote) { msg.sendError = new Error('A command is not a message.'); return paintMessages(); }
      text = emote[1]; msgtype = 'm.emote';
    }
    const room = msg.room, guild = room.guild_id || msg.guild || sessionKey(), sent = msg.draft;
    msg.sending = true; msg.sendError = null; paintMessages();
    try {
      let roomId = room.room_id;
      if (!inRoom()) {
        const res = await invoke('matrix_object_room_create', { objectId: id, guildId: guild });
        if (!res || !res.room_id) throw new Error('Could not open the conversation.');
        if (room.room_id && room.room_id !== res.room_id) throw new Error('Conversation changed. Review your message.');
        if (msg.room === room) msg.room = Object.assign({}, room, res, { joined: true });
        roomId = res.room_id;
      }
      await invoke('matrix_send', { guildId: guild, roomId, body: text, msgtype });
      if (msg.draft === sent) { msg.draft = ''; field.field.value = ''; }
      msg.sending = false;
      /* A joined conversation echoes the line straight back; the search is a beat behind. */
      if (inRoom()) loadChat(); else setTimeout(loadChat, 1200);
    } catch (e) { msg.sending = false; msg.sendError = e; }
    paintMessages();
  }
  function setMessages(open) {
    prefs.msgs = !!open; save();
    if (open && !prefs.right) { prefs.right = true; save(); }
    if (open && prefs.full) { prefs.full = false; save(); }
    paintMessages(); apply();
    if (open && canSend()) { try { field.field.focus({ preventScroll: true }); } catch (e) { /* not on screen */ } }
  }
  const canSend = () => msg.connected && reachable() && (!C || C.can('send'));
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
      const p = K.pp(a && a.pfp_attrs ? a.pfp_attrs : null, 22);
      p.title = 'SPEAKING AS ' + K.up((a && (a.name || a.player_id)) || 'YOU');
      face.replaceChildren(p); face.setAttribute('aria-label', p.title); face.setAttribute('role', 'img');
    });
  }
  function messageRow(h) {
    const m = h.message || {}, pid = PLAYER.test(String(m.player_id || '')) ? m.player_id : '';
    const name = m.self ? 'YOU' : K.up(window.Shell.named(m.sender_name || pid || m.sender || '—', pid));
    const tag = !m.self && m.sender_tag && !(pid && hideNames()) ? K.L('[' + K.up(m.sender_tag) + ']', 'hint') : null;
    const who = K.el('span', 'sui-text-label el' + (m.self ? ' sui-text-primary' : ''), name);
    const head = K.tight(who, tag, K.sp(), Number(m.ts) > 0 ? K.L(K.ago(Number(m.ts)), 'hint') : null);
    const text = K.P((m.kind === 'emote' ? name + ' ' : '') + String(m.body == null ? '' : m.body), m.kind === 'notice' ? 'hint' : null);
    const words = K.col(head, text);
    const r = K.row(K.pp(m.pfp_attrs || null, 20), words); r.classList.add('mw-msg');
    if (m.event_id) r.dataset.message = m.event_id;
    return r;
  }
  function paintMessages() {
    const rows = said(), open = messagesOpen();
    /* What is on screen in this window has been seen. */
    if (open) markSeen();
    if (open) {
      const follow = list.scrollHeight - list.scrollTop - list.clientHeight <= 4;
      const title = K.heading(K.L('MESSAGES' + (rows.length ? ' · ' + rows.length : '')), 2);
      const away = shut('Close messages', () => setMessages(false));
      const where = inRoom() ? K.name(K.link('OPEN', () => openConsole('comms/object/' + encodeURIComponent(id))), 'Open this conversation in Messages') : null;
      const down = C && C.describe ? C.describe(C.primary()) : null;
      list.replaceChildren();
      if (!msg.known) K.add(list, [K.loading('READING', { quiet: true })]);
      else if (!msg.connected) K.add(list, [K.empty(K.up((down && down.title) || 'NOT SIGNED IN')), K.tight(K.link('MESSAGES', () => openConsole('comms')))]);
      else if (msg.error) K.add(list, [K.failed(msg.error, loadChat, true)]);
      else if (!rows.length) K.add(list, [K.empty('NO MESSAGES')]);
      else K.add(list, rows.map(messageRow));
      K.disable(sendBtn, msg.sending);
      const head = K.tight(title, K.sp(), where, away); head.classList.add('mw-head');
      K.put(msgHost, head, list,
        msg.sendError ? K.failed(msg.sendError, null, true) : msg.sending ? K.loading('SENDING', { quiet: true }) : null,
        canSend() ? composer : null);
      if (follow) list.scrollTop = list.scrollHeight;
    }
    paintStrip(); apply();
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
        paintMessages();
      });
      Promise.resolve(C.refresh()).then(begin, begin);
    } else begin();
    if (E) E.listen('matrix::timeline', e => {
      const p = (e && e.payload) || {};
      if (!Array.isArray(p.messages)) return;
      const guild = (inRoom() && msg.room.guild_id) || msg.guild || sessionKey();
      if (p.guild_id && guild && p.guild_id !== guild) return;
      const hit = inRoom() ? p.room_id === msg.room.room_id && p.messages.length > 0 : p.messages.some(m => m && mentions(m.body, id));
      if (hit) loadChat();
    });
  }

  /* ── The title strip ─────────────────────────────────────────────────── */
  /* The place's name and the owner's guild tag come from the cards every screen draws (matrix_refs). Optional. */
  function readCards() {
    const s = view && view.snap, want = s ? [s.planet_id, s.owner].filter(Boolean).join(',') : '';
    if (!want || want === cardsFor || !S.objectSummaries) return;
    cardsFor = want;
    S.objectSummaries(want.split(',')).then(r => { for (const c of (r && r.refs) || []) if (c && c.id) cards[c.id] = c; paintStrip(); }).catch(() => {});
  }
  let placeAsked = '';
  function placeTitle() {
    const s = view && view.snap, planet = s ? s.planet_id : kind === 'planet' ? id : '';
    const card = planet && cards[planet], raw = card && typeof card.title === 'string' ? card.title.replace(planet, '').trim() : '';
    /* The planet's name: the card's own, else the one K.places knows (kit.js; asked for once, the strip is painted again when it arrives). */
    const known = planet ? K.placeText(planet, (card && card.planet_name) || (s && s.planet_name)) : '';
    if (planet && known === planet && !K.places.known(planet) && placeAsked !== planet) { placeAsked = planet; K.places.need([planet]).then(() => { if (K.places.name(planet)) paintStrip(); }); }
    const named = raw && !/^planet$/i.test(raw) ? K.up(raw) + ' · ' + planet : known && known !== planet ? K.up(known) + ' · ' + planet : planet ? 'PLANET ' + planet : '';
    if (kind === 'fleet') return 'FLEET ' + id + (named ? ' · AT ' + named : view && !view.reading ? ' · IN TRANSIT' : '');
    return named || 'NO PLANET OR FLEET CHOSEN';
  }
  function ownerTag() {
    const c = view && view.owner && cards[view.owner], m = c && /^\[([^\]]{1,24})\]/.exec(String(c.subtitle || ''));
    return m && !(hideNames() && !view.mine(view.owner)) ? m[1] : '';
  }
  let stripKey = '';
  function paintStrip() {
    const v = view || {}, s = v.snap, title = placeTitle(), tag = s ? ownerTag() : '';
    const mine = !!(s && v.mine(s.owner)), raid = !!v.raid, moving = raid || paused || playing();
    const count = unread(), open = messagesOpen(), log = Array.isArray(v.log) ? v.log.length : 0;
    const key = JSON.stringify([title, s && s.owner, s && v.ownerName, tag, mine, v.state, moving, paused, count, open, log, v.logOpen, prefs.left, prefs.right, prefs.full, v.sel, !!menu]);
    if (key === stripKey) return;
    stripKey = key;
    const at = document.activeElement, held = at && strip.contains(at) ? at.getAttribute('aria-label') || at.textContent : '';
    try {
      /* Words go to sentence case; a planet's name keeps its own ("Structs · Map · Oymop Major · 2-223"). */
      const pid = s ? s.planet_id : kind === 'planet' ? id : '', pn = pid ? K.places.name(pid) : '';
      const low = (title[0] || '') + title.slice(1).toLowerCase(), at = pn ? low.toLowerCase().indexOf(pn.toLowerCase()) : -1;
      const t = 'Structs · Map · ' + (at >= 0 ? low.slice(0, at) + pn + low.slice(at + pn.length) : low);
      if (document.title !== t) document.title = t; } catch (e) { /* the window keeps its title */ }
    const name = K.heading(K.el('span', 'sui-text-label el', title), 1); name.title = title;
    const who = !s || !s.owner ? null : mine
      ? K.tight(K.L(s.owner === v.me ? 'YOURS' : 'YOURS · ' + K.up(v.ownerName), 'primary'))
      : K.tight(K.L('OWNER', 'hint'), K.name(K.link(K.up(v.ownerName) + (v.ownerName === s.owner ? '' : ' ' + s.owner), () => window.Shell.dossier(s.owner)), 'Owner ' + v.ownerName + ' ' + s.owner + ', dossier'), tag ? K.L('[' + K.up(tag) + ']', 'hint') : null);
    if (who) who.classList.add('mw-owner');
    const state = v.state ? K.name(K.B(v.state[0], v.state[1]), 'State: ' + v.state[0]) : null;
    if (state) state.classList.add('mw-state');
    const pause = moving ? K.name(K.chip(paused ? 'RESUME' : 'PAUSE', paused, () => setPaused(!paused)), paused ? 'Resume the map' : 'Pause the map') : null;
    const mail = K.door(count ? String(count) : '', null, () => setMessages(!messagesOpen()), 'Messages' + (count ? ', ' + count + ' unread' : ''));
    mail.setAttribute('aria-label', 'Messages' + (count ? ': ' + count + ' unread' : '')); mail.setAttribute('aria-pressed', String(open)); mail.classList.toggle('sx-on', open); mail.classList.add('mw-mail');
    const logChip = log ? K.name(K.chip('LOG · ' + log, !!v.logOpen, () => setLog(!v.logOpen)), 'Battle log, ' + log + ' rows') : null;
    const panels = K.name(K.chip('PANELS', !!menu, togglePanels), 'Side panels'); panels.setAttribute('aria-haspopup', 'true'); panels.setAttribute('aria-expanded', String(!!menu)); panels.classList.add('mw-panels');
    const full = K.name(K.chip('FULL MAP', prefs.full, () => setFull(!prefs.full)), prefs.full ? 'Bring the panels back' : 'Full map');
    const door = id ? K.link('OPEN IN CONSOLE', () => openConsole('map/' + id + (v.sel ? '/struct/' + v.sel : ''))) : null;
    const lead = K.tight(K.ibox(kind === 'fleet' ? 'fleet-tile' : 'planet', raid ? 'accent-destructive' : null), name, who); lead.classList.add('mw-lead');
    const tools = K.tight(mail, logChip, panels, full, door); tools.classList.add('mw-tools'); tools.setAttribute('role', 'toolbar'); tools.setAttribute('aria-label', 'Window');
    strip.replaceChildren(); K.add(strip, [lead, state, pause, origin, originStatus, doorStatus, K.sp(), tools]);
    if (held) { const again = [...strip.querySelectorAll('a, button')].find(n => (n.getAttribute('aria-label') || n.textContent) === held); if (again) { try { again.focus({ preventScroll: true }); } catch (e) { again.focus(); } } }
  }
  function setPaused(on) {
    const R = frameView();
    try { if (R && R.setPaused) R.setPaused(!!on); } catch (e) { /* the map is not ready */ }
    paused = !!on; say(paused ? 'Map paused' : 'Map resumed'); paintStrip();
  }
  function setLog(open) { if (handle) handle.log(!!open); }
  function setFull(on) { prefs.full = !!on; save(); closePanels(); paintStrip(); apply(); say(prefs.full ? 'Full map' : 'Panels back'); }
  /* PANELS: which side panels this window keeps open. */
  function closePanels() { if (!menu) return; menu.remove(); menu = null; document.removeEventListener('mousedown', outside, true); paintStrip(); }
  function outside(e) { if (menu && !menu.contains(e.target) && !(e.target.closest && e.target.closest('.mw-panels'))) closePanels(); }
  function togglePanels() {
    if (menu) return closePanels();
    const pick = (side, on) => { prefs[side] = on; if (on && prefs.full) prefs.full = false; save(); paintStrip(); apply(); };
    menu = K.bx(K.chk('LEFT PANEL', prefs.left, on => pick('left', on)), K.chk('RIGHT PANEL', prefs.right, on => pick('right', on)));
    menu.classList.add('mw-menu'); menu.setAttribute('role', 'group'); menu.setAttribute('aria-label', 'Side panels');
    screen.append(menu);
    document.addEventListener('mousedown', outside, true);
    paintStrip();
    const first = menu.querySelector('input'); if (first) first.focus();
  }
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    if (menu) { e.preventDefault(); closePanels(); const p = strip.querySelector('.mw-panels'); if (p) p.focus(); }
    else if (view && view.logOpen) { e.preventDefault(); setLog(false); }
  });

  /* ── Layout: what is on screen now ───────────────────────────────────── */
  let hosts = null;
  /* FULL MAP gives the map back its own corner HUD; with the panels it stands down (they carry the readings). */
  function setHud(on) {
    try {
      const doc = hosts && hosts.frame.contentDocument, html = doc && doc.documentElement;
      if (!html) return;
      const off = html.getAttribute('data-hud') === 'off';
      if (on && off) html.removeAttribute('data-hud'); else if (!on && !off) html.setAttribute('data-hud', 'off'); else return;
      const w = hosts.frame.contentWindow; if (w && w.dispatchEvent) w.dispatchEvent(new w.Event('resize'));
    } catch (e) { /* the frame is between pages */ }
  }
  function apply() {
    if (!hosts) return;
    const v = view || {}, full = !!prefs.full, open = messagesOpen(), facts = !!v.right;
    win.classList.toggle('mw-full', full); win.classList.toggle('mw-narrow', narrow);
    hosts.left.hidden = full || !prefs.left || narrow;
    line.hidden = !(narrow && !full && prefs.left && Array.isArray(v.line) && v.line.length);
    hosts.right.hidden = !facts;
    msgHost.hidden = !open;
    aside.hidden = full || !prefs.right || !(facts || open);
    aside.classList.toggle('mw-drawer', narrow);
    hosts.log.hidden = full || !v.logOpen;
    win.dataset.left = String(!hosts.left.hidden); win.dataset.right = String(!aside.hidden);
    setHud(full);
  }
  function paintLine() {
    const v = view || {};
    line.replaceChildren();
    if (!Array.isArray(v.line)) return;
    const row = K.el('div', 'ln sx-tight mw-line-row');
    for (const [k, value, tone] of v.line) { const pair = K.tight(K.L(k, 'hint'), K.L(value, tone)); pair.classList.add('mw-pair'); row.append(pair); }
    line.append(row);
  }
  function measure() {
    const now = (window.innerWidth || document.documentElement.clientWidth || NARROW) < NARROW;
    if (now === narrow) return;
    narrow = now; apply();
  }

  /* ── Start ───────────────────────────────────────────────────────────── */
  function start() {
    if (handle || !window.ConsoleMap) return;
    measure();
    if (!id) { strip.replaceChildren(K.heading(K.L('MAP'), 1)); body.append(K.empty('NO PLANET OR FLEET CHOSEN')); return; }
    const cleanups = [];
    let alive = true;
    handle = window.ConsoleMap.mount({
      host: body, rest: picked ? [id, 'struct', picked] : [id], S, K, alive: () => alive, cleanup: fn => cleanups.push(fn),
    }, {
      label: feed, attached: !!feed,
      place(h) {
        hosts = h;
        h.left.classList.add('mw-left', 'mw-side'); h.mid.classList.add('mw-mid'); h.right.classList.add('mw-facts'); h.log.classList.add('mw-log');
        aside.classList.add('mw-side'); aside.append(h.right, msgHost);
        h.mid.append(h.log);
        body.append(h.left, h.mid, aside);
        h.frame.addEventListener('load', () => { apply(); if (paused) setPaused(true); });
      },
      painted(v) {
        view = v;
        /* The log drawer has its own head: what it is, how much, and the way out. */
        if (v.logOpen && hosts) { const head = K.tight(K.heading(K.L('BATTLE LOG' + (Array.isArray(v.log) ? ' · ' + v.log.length : '')), 2), K.sp(), shut('Close the battle log', () => setLog(false))); head.classList.add('mw-head'); hosts.log.prepend(head); }
        readCards(); paintLine(); paintStrip(); apply();
      },
      messages: () => setMessages(true),
    });
    window.addEventListener('beforeunload', () => { alive = false; for (const fn of cleanups.splice(0)) { try { fn(); } catch (e) { /* closing */ } } });
    window.addEventListener('resize', measure);
    /* A raid's replay is seen by looking: PAUSE comes and goes with it. */
    const tick = setInterval(paintStrip, 1000);
    cleanups.push(() => clearInterval(tick));
    /* The desktop app names what each window listens for (structs_system ▸ events). */
    if (feed) invoke('events_listening', { names: ['raid-snapshot', 'raid-delta', 'raid-target-moved', 'raid-detached', 'raid-block', 'raid-log'].map(n => n + '::' + feed) }).catch(() => {});
    /* The app points an open map window at a struct: `RaidView.showStruct(id)`. */
    window.RaidView = { showStruct(target) { if (STRUCT.test(String(target || ''))) handle.select(String(target)); } };
    wireMessages();
  }
  window.MapWindow = { start, state: () => ({ prefs, view, narrow, paused, msg }), setMessages, setFull, setLog, setPaused, textSize };
  if (document.readyState === 'complete') setTimeout(start, 0);
  else window.addEventListener('load', start);
  document.addEventListener('DOMContentLoaded', () => setTimeout(start, 0));
})();
