/* Structs Desktop — the Messages window (console/messages.html): the Console's Messages code in a window of its own.
 *
 * Four columns, drawn at the Console's scale: the guild rail (direct messages, your guild's net, the galaxy's open
 * rooms, browse) · the conversations (who you speak as on top, the rooms grouped under it) · the conversation (its
 * name and topic over it, the line under it) · what is happening now and who is here. The context column gives way
 * first on a narrow window, then the rail folds into the foot of the conversations.
 *
 * room-messages.js draws the conversation, the views and the hub (window.ConsoleMessages); this file lays them out,
 * and is where the window meets the app: a route from the Console (matrix_open's route, matrix::show_room), a draft
 * (matrix::compose), the conversation on screen (matrix_viewed_room). Every door to another area opens the Console
 * there; an act signs here, through its ticket, as it does in the Console (the window's labels, `messages` /
 * `messages-1-N`, are trusted like the Console's).
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell, M = window.ConsoleMessages;
  if (!M || !M.WINDOW || !Shell) return;
  const hub = M.hub, enc = encodeURIComponent;
  const css = (n, s) => { Object.assign(n.style, s); return n; };
  const put = (n, ...kids) => K.add(n, kids);
  const fill = (n, ...kids) => { n.replaceChildren(); return K.add(n, kids); };
  const PLAYER = /^1-\d{1,9}$/;
  const core = () => window.__TAURI__ && window.__TAURI__.core;
  const invoke = (command, args) => { const c = core(); return c && c.invoke ? Promise.resolve().then(() => c.invoke(command, args || {})) : Promise.reject(new Error('Desktop connection unavailable.')); };

  /* A window opened for one identity (open_chat_window_as: `?as=1-271`) speaks only as that player. */
  const AS = /[?&]as=(1-\d{1,9})(?:&|$)/.exec(location.search || '');
  const PINNED = AS ? AS[1] : null;
  if (PINNED) { hub.as = PINNED; hub.key = null; }

  /* This window's routes are its own: the Console's remembered screen is never one of them (shell.js keeps the
     last room it drew, and both windows share this machine's storage). */
  try {
    const SHELL_KEYS = new Set(['structs.console.last-room', 'structs.console.last-route']), set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) { if (this === window.localStorage && SHELL_KEYS.has(String(k))) return undefined; return set.call(this, k, v); };
  } catch (e) { /* no storage */ }

  /* Doors. A Messages route stays here; any other route, and an object's page, opens the Console there. */
  const mine = h => /^#?(?:comms|messages)(?:\/|$)/.test(String(h || ''));
  const goHere = Shell.go;
  const openConsole = route => invoke('open_console_window', route ? { route: String(route).replace(/^#/, '') } : {}).catch(e => { if (Shell.say) Shell.say(String((e && e.message) || e)); });
  Shell.go = hash => (mine(hash) ? goHere(hash) : openConsole(hash));
  Shell.dossier = Shell.open = id => openConsole('lab/dossier/' + enc(String(id || '')));
  /* A link written as a Console route (`#energy/offers`) opens the Console there. */
  document.addEventListener('click', e => {
    const a = e.target && e.target.closest ? e.target.closest('a[href^="#"]') : null, href = a ? a.getAttribute('href') : '';
    if (!a || !/^#[a-z]/.test(href) || mine(href) || href === '#workspace') return;
    e.preventDefault(); openConsole(href);
  }, true);

  /* ── Window state ─────────────────────────────────────────────────────── */
  const FOLD_KEY = 'structs.console.mw-fold';
  const st = { view: null, room: null, draft: null, scope: null, raids: null, raidsAt: 0, raidsBusy: null, members: new Map(), roles: new Map(), viewed: '', taken: false, listening: false };
  let folded = new Set();
  try { const v = JSON.parse(localStorage.getItem(FOLD_KEY) || '[]'); if (Array.isArray(v)) folded = new Set(v.filter(x => typeof x === 'string')); } catch (e) { /* none kept */ }
  let quietOpen = false;
  try { quietOpen = localStorage.getItem(M.QUIET_KEY) === '1'; } catch (e) { /* private mode */ }

  /* Which part of the list a room belongs to: your guild's net, the galaxy's, or a person. */
  const scopeOf = room => (!room ? null : room.section === 'direct' ? 'dm' : room.section === 'local' ? 'guild' : 'galaxy');
  const joinedRooms = () => hub.rooms.filter(r => M.listed(r) && r.joined);
  const tally = list => ({ n: list.reduce((t, r) => t + (Number(r.unread) || 0), 0), at: list.some(r => r.mention) });
  const countText = t => (t.at ? '@' + (t.n || 1) : t.n ? (t.n > 99 ? '99+' : String(t.n)) : '');
  const rivalRoom = room => !!room && room.section === 'direct' && M.rival(room.player_id);

  /* Live raids, read for the context column (mcp_raids), kept a minute. */
  function readRaids() {
    if (st.raidsBusy) return st.raidsBusy;
    if (st.raids && Date.now() - st.raidsAt < 60000) return Promise.resolve(st.raids);
    if (!S.raids) return Promise.resolve(null);
    st.raidsBusy = Promise.resolve().then(() => S.raids()).then(r => { st.raids = (r && Array.isArray(r.raids) ? r.raids : []); st.raidsAt = Date.now(); st.raidsBusy = null; return st.raids; },
      () => { st.raidsAt = Date.now(); st.raidsBusy = null; st.raids = st.raids || null; return st.raids; });
    return st.raidsBusy;
  }

  /* ── The frame ────────────────────────────────────────────────────────── */
  function panel(cls, theme) {
    const p = K.el('div', 'sui-panel sui-theme-' + (theme || 'player') + ' mw-col ' + cls), chunk = K.el('div', 'sui-panel-chunk sui-mod-grow sui-mod-shrink');
    const top = K.el('div', 'sui-screen sui-screen-full-width mw-top-screen'), mid = K.el('div', 'sui-screen sui-screen-full-width mw-mid');
    const body = K.el('div', 'sui-page-body-screen mw-scroll sx-scroll-y'), fit = K.el('div', 'mw-fit');
    top.hidden = true; body.append(fit); mid.append(body); chunk.append(top, mid);
    p.append(K.el('div', 'sui-panel-edge-left'), chunk, K.el('div', 'sui-panel-edge-right'));
    return { panel: p, top, body, fit };
  }
  /* The Console's frame holds this window's four columns and nothing else: the shell's rail and tab strip are not
     drawn here (the body that scrolls, and the wait it shows, stay the shell's own). */
  function mount(host) {
    const frame = document.getElementById('sx-frame'), body = host.parentElement;
    if (frame && body && body.parentElement !== frame) frame.replaceChildren(body);
    host.classList.add('mw-frame');
  }
  function layoutOf(f) {
    const w = f.host.clientWidth || 9999, wide = f.host.classList.contains('mw-wide');
    /* A small window (under 1152 px, drawn at ×1) keeps the conversation readable: the context column folds behind
       the head's PEOPLE / PROFILE act (Discord's member list), opened again by it. */
    const small = typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 1151px)').matches;
    f.host.classList.toggle('mw-small', small);
    const hadCtx = !f.host.classList.contains('mw-no-ctx');
    f.host.classList.toggle('mw-no-ctx', !wide && (w < 800 || (small && !f.ctxOpen)) && !f.thread);
    /* A column that just came back was measured while hidden: its fitted names (ChatCards.fitDown) measure again now. */
    if (!hadCtx && !f.host.classList.contains('mw-no-ctx') && window.ChatCards && window.ChatCards.refit) setTimeout(() => window.ChatCards.refit(), 0);
    f.host.classList.toggle('mw-no-rail', w < 660);
    /* A full-size layout (the window's own scale keeps it 900–1100 px wide): the conversations and the context take
       their wider measure. */
    f.host.classList.toggle('mw-roomy', w >= 900 && w < 9999);
    if (f.foot) f.foot.hidden = w >= 660;
    fitHead(f);
  }
  /* The head's acts keep their words while the name has the room for one line beside them; when it would not, the
     words give way (each act keeps its icon, its name and its title). */
  function fitHead(f) {
    const nav = f.talk && f.talk.top.querySelector('.mw-head'), name = nav && nav.querySelector('[data-head]');
    if (!nav || !name || f.talk.top.hidden) return;
    const left = nav.querySelector('.mw-head-left'), topic = nav.querySelector('[data-topic]');
    const wraps = n => { if (!n) return false; const lh = parseFloat(getComputedStyle(n).lineHeight) || 0; return lh > 0 && n.offsetHeight > lh * 1.5; };
    const crowded = () => nav.scrollWidth > nav.clientWidth + 1 || (left && left.scrollWidth > left.clientWidth + 1) || wraps(name);
    /* The name keeps one line, and the acts keep their names, wherever both can (R7-7): first the name steps down a
       size with the names kept; only if that is not enough do the names give way to icons (the name back at its own
       size), then the name steps down again, then to the chrome's size; only then may it wrap. The topic may take a
       second line before anything gives way; a third line makes the names give way (R4-11). */
    const lines = n => { if (!n) return 0; const lh = parseFloat(getComputedStyle(n).lineHeight) || 0; return lh > 0 ? Math.round(n.offsetHeight / lh) : 0; };
    const bad = () => crowded() || lines(topic) > 2;
    nav.classList.remove('mw-terse', 'mw-head-small', 'mw-head-smaller');
    dots(topic);
    if (bad()) {
      nav.classList.add('mw-head-small');
      if (bad()) {
        nav.classList.remove('mw-head-small'); nav.classList.add('mw-terse');
        if (crowded()) nav.classList.add('mw-head-small');
        if (crowded()) nav.classList.add('mw-head-smaller');
      }
    }
    dots(topic);
  }
  /* A separator that a line break left at the start of a line is not drawn (it would read as a list bullet). */
  function dots(topic) {
    if (!topic || !topic.offsetWidth) return;
    /* The shared pass (ChatCards.dots): a dot that would start a line is hidden and its word held at the line's start,
       with no reflow and no indent; a dot in mid-line is never touched. */
    if (window.ChatCards && window.ChatCards.dots) window.ChatCards.dots(topic, '.mw-dot', 'mw-dot-off', 'cc-break');
  }

  /* ── The rail ─────────────────────────────────────────────────────────── */
  function railItem(key, inner, label, count, act) {
    const a = K.el('a', 'mw-rail-it'); a.href = '#'; a.dataset.rail = key; a.setAttribute('role', 'button');
    const on = key === st.scope;
    a.setAttribute('aria-current', on ? 'page' : 'false');
    a.setAttribute('aria-label', label + (count ? ', ' + count + ' unread' : ''));
    a.title = label;
    put(a, inner);
    if (count) put(a, K.el('span', 'sui-text-tiny mw-n' + (count[0] === '@' ? ' mw-at' : ''), count));
    a.addEventListener('click', e => { e.preventDefault(); act(); });
    return a;
  }
  function railItems(f) {
    const rooms = joinedRooms(), net = hub.net || {};
    const pick = scope => () => {
      st.scope = scope; paintRail(f); paintList(f);
      if (scopeOf(st.room) === scope || (scope === 'guild' && st.room && st.room.section === 'direct')) return;
      const list = rooms.filter(r => scopeOf(r) === scope), first = openingOf(list);
      if (first) f.ctx.go(M.roomHash(first));
      else if (scope === 'dm') f.ctx.go('#comms/inbox/new');
      else if (scope === 'galaxy') f.ctx.go('#comms/inbox/rooms');
    };
    const tag = K.L(K.up(net.tag || 'GUILD').slice(0, 4), st.scope === 'guild' ? 'primary' : null);
    return [
      railItem('dm', K.ic('phone', 'md', 'accent-secondary'), 'Direct messages', countText(tally(rooms.filter(r => r.section === 'direct'))), pick('dm')),
      K.el('span', 'mw-rail-rule'),
      railItem('guild', tag, K.up(net.guild_name || net.tag || 'Your guild'), countText(tally(rooms.filter(r => r.section === 'local'))), pick('guild')),
      railItem('galaxy', K.ic('planet', 'md', 'accent-secondary'), 'The galaxy\'s open rooms', countText(tally(rooms.filter(r => r.section !== 'direct' && r.section !== 'local'))), pick('galaxy')),
      railItem('add', K.ic('add', 'md', 'accent-secondary'), 'Find a room', '', () => f.ctx.go('#comms/inbox/rooms')),
    ];
  }
  function paintRail(f) {
    if (!hub.net) { fill(f.rail.fit); if (f.foot) fill(f.foot); return; }
    fill(f.rail.fit, ...railItems(f));
    /* Folded (a narrow window): the same doors in one row at the foot of the conversations. */
    if (f.foot) fill(f.foot, ...railItems(f));
  }
  /* The conversation a part of the list opens on: one that named you, one with unread, where a person spoke last. */
  function openingOf(list) {
    return list.slice().sort((a, b) => ((b.mention ? 1 : 0) - (a.mention ? 1 : 0)) || ((b.unread > 0 ? 1 : 0) - (a.unread > 0 ? 1 : 0)) || (M.talkAt(b) - M.talkAt(a))
      || ((a.home_rank == null ? 99 : a.home_rank) - (b.home_rank == null ? 99 : b.home_rank)))[0] || null;
  }

  /* ── The conversations ────────────────────────────────────────────────── */
  /* Who you speak as: your portrait, name and id. Pressed, the SPEAK AS list opens under it. */
  function speaking(f) {
    const who = M.speaker(), said = K.up(who.name || who.id || 'YOU');
    const a = K.el('a', 'mw-me'); a.href = '#'; a.setAttribute('role', 'button'); a.setAttribute('aria-haspopup', 'true'); a.setAttribute('aria-expanded', 'false');
    a.setAttribute('aria-label', 'Speaking as ' + said + '. Change who you speak as'); a.dataset.speaker = who.id || '';
    const names = K.col(K.el('span', 'sui-text-tiny mw-hint', 'SPEAKING AS'), M.wrap1(said, 'accent'), who.name && who.id ? K.el('span', 'sui-text-tiny mw-hint', who.id) : null);
    names.classList.add('sx-flush'); names.style.flex = '1 1 0';
    put(a, M.pp(who.id, null, 36), names, K.ic('chevron-down', 'sm', 'accent-secondary'));
    const menu = K.col(); menu.hidden = true; menu.dataset.speakMenu = '1';
    const close = () => { menu.hidden = true; menu.replaceChildren(); a.setAttribute('aria-expanded', 'false'); };
    a.addEventListener('click', async e => {
      e.preventDefault();
      if (!menu.hidden) return close();
      menu.hidden = false; a.setAttribute('aria-expanded', 'true');
      const out = css(K.col(), { alignSelf: 'stretch' }), sec = K.sec('SPEAK AS', out);
      fill(menu, sec); put(out, K.loading('READING'));
      try { fill(out, ...(await M.speakRows(key => speakAs(f, key), h => f.ctx.go(h), close))); } catch (err) { fill(out, K.failed(err, null, true)); }
    });
    return [a, menu];
  }
  function speakAs(f, key) {
    /* A window kept for one identity does not change voice: the other identity opens in its own window. */
    if (PINNED) {
      const pid = (/#(1-\d{1,9})$/.exec(key) || [])[1];
      return void (pid ? S.openReplicantChat(pid) : S.openChatWindow()).catch(e => { if (Shell.say) Shell.say(String((e && e.message) || e)); });
    }
    M.speakAs(key); hub.loaded = false; f.ctx.go('#comms/' + enc(key));
  }
  function cat(f, key, label, n) {
    const shut = folded.has(key), a = K.el('a', 'mw-cat'); a.href = '#'; a.dataset.cat = key; a.setAttribute('role', 'button');
    a.setAttribute('aria-expanded', String(!shut)); a.setAttribute('aria-label', label + ', ' + n + ', ' + (shut ? 'show' : 'hide'));
    /* A quiet header: the caret, the group's name and its count in the hint tone, small. */
    put(a, K.ic(shut ? 'caret-right' : 'caret-down', 'sm', 'text-hint'), K.el('span', 'sui-text-label mw-cat-name', label), K.sp(), K.el('span', 'sui-text-label mw-cat-n', String(n)));
    a.addEventListener('click', e => {
      e.preventDefault();
      if (folded.has(key)) folded.delete(key); else folded.add(key);
      try { localStorage.setItem(FOLD_KEY, JSON.stringify([...folded])); } catch (err) { /* private mode */ }
      paintList(f);
      const again = f.list.querySelector('[data-cat="' + key + '"]'); if (again) again.focus();
    });
    return a;
  }
  function row(f, room, apart) {
    const on = !!st.room && st.room.room_id === room.room_id, n = Number(room.unread) || 0, quiet = M.quietOf(room), hidden = M.hidden();
    const full = M.roomName(room), obj = hidden ? null : M.aboutOf(room), direct = room.section === 'direct', them = rivalRoom(room);
    const card = obj ? (hub.refs.get(obj) || {}).card : null, raided = !!(card && card.kind === 'planet' && card.raided);
    const a = K.el('a', 'mw-ch'); a.href = '#'; a.dataset.room = room.room_id;
    if (on) { a.setAttribute('aria-current', 'true'); a.classList.add('mw-on'); }
    /* One line per conversation: what it is (a person's face with their presence on its corner, an object's mark, a
       room's #), its name, its count. */
    const st0 = direct && hub.known ? M.presenceOf(room.player_id) : null;
    const lead = K.el('span', 'mw-lead');
    if (direct) {
      const d = K.dot(st0 || 'off'); if (!hub.known) d.classList.add('mw-dot-none');
      put(lead, M.pp(room.player_id, room.pfp_attrs || null, 16), d);
      lead.classList.add('mw-lead-face');
    } else if (obj) put(lead, K.ic(obj[0] === '2' ? 'planet' : 'fleet-tile', 'sm', raided ? 'accent-destructive' : on ? 'accent-primary' : 'text-hint'));
    /* A long name has no room for a count beside it: it is drawn without one (the rail carries the count), amber when
       it named you. Only a name too long for the column at all wraps, between its words — it is never cut. */
    const long = full.length > 13 && (n > 0 || !!room.mention), amber = !!room.mention && long && !on;
    /* A person's row is in their side's colour (teal means a guild-mate, as everywhere); unread is the count beside it. */
    const tone = them ? 'destructive' : raided ? 'destructive' : amber ? 'warning' : direct ? (M.sideTone(room.player_id) || (room.muted || quiet ? 'hint' : null)) : room.muted || quiet ? 'hint' : on || n ? null : 'hint';
    const name = M.wrap1(full, tone); name.classList.add('mw-name');
    if (full.length <= 16) name.classList.add('mw-one');
    const invited = room.invited && !room.joined;
    const badge = invited || long ? null : room.mention ? K.B('@' + (n || 1), 'warning') : n ? K.B(n > 99 ? '99+' : String(n)) : null;
    /* (A room's own # stands where a face or a mark stands.) */
    const top = K.tight(lead.firstChild ? lead : null, name, badge);
    top.classList.add('mw-ch-top');
    put(a, top);
    /* What the row is besides its name (its object's id, who invited you, muted, stale) is on its title, read on
       hover; only what tells two rows of one name apart stays under it. */
    const meta = [obj && !full.includes(obj) ? (obj[0] === '2' ? 'PLANET ' : 'FLEET ') + obj : '', invited ? 'INVITED' + (room.invited_by ? ' · FROM ' + K.up(M.nameOf(room.invited_by)) : '') : '', room.muted ? 'MUTED' : '', quiet === 'stale' ? 'STALE' : quiet === 'empty' ? 'NO MESSAGES' : ''].filter(Boolean).join(' · ');
    a.title = [full, apart, meta].filter(Boolean).join(' · ');
    name.title = a.title;
    if (apart) put(a, K.el('span', 'sui-text-tiny mw-meta', apart));
    if (apart) a.dataset.apart = apart;
    if (quiet) a.dataset.quiet = quiet;
    if (invited) a.dataset.invited = '1';
    if (them) a.dataset.rival = '1';
    a.setAttribute('aria-label', [full, invited ? 'invited' + (room.invited_by ? ' by ' + K.up(M.nameOf(room.invited_by)) : '') : '', them ? 'rival' : '', room.mention ? 'named you' : '', n ? n + ' unread' : '', room.muted ? 'muted' : '', quiet === 'stale' ? 'stale' : quiet === 'empty' ? 'no messages' : ''].filter(Boolean).join(', '));
    a.addEventListener('click', e => { e.preventDefault(); f.ctx.go(M.roomHash(room)); });
    a.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); f.ctx.go(M.roomHash(room)); } });
    /* A name too long for one line takes a second (the list keeps one size); only a word wider than the column steps
       down, and the whole list with it (measured: ChatCards.fitDown, ChatCards.shape). */
    if (window.ChatCards && window.ChatCards.fitDown) window.ChatCards.fitDown(a, ['mw-ch-small'], () => !!window.ChatCards.shape && window.ChatCards.shape(name.querySelector('.sui-text-label') || name).broken);
    return a;
  }
  /* Your own planet's room, where one exists that you have not joined (found by a read, never made by it). */
  function homeRow(f) {
    const id = (hub.me && hub.me.planet_id) || ((hub.refs.get(M.mineId()) || {}).card || {}).planet_id || '', r = id && hub.homeRoom && hub.homeRoom.key === hub.key + ' ' + id ? hub.homeRoom.room : null;
    if (!r || hub.rooms.some(x => x.room_id === r.room_id && (x.joined || x.invited))) return null;
    const a = K.el('a', 'mw-ch'); a.href = '#'; a.dataset.home = id;
    const full = K.up(M.objectName(id)), name = M.wrap1(full, 'hint'); name.classList.add('mw-name');
    a.title = name.title = (full.includes(id) ? full : full + ' · PLANET ' + id) + ' · NOT JOINED';
    const lead = K.el('span', 'mw-lead'); put(lead, K.ic('planet', 'sm', 'text-hint'));
    const top = K.tight(lead, name); top.classList.add('mw-ch-top');
    put(a, top);
    a.setAttribute('aria-label', full + ', your planet, not joined');
    a.addEventListener('click', e => { e.preventDefault(); f.ctx.go('#comms/object/' + enc(id)); });
    a.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); f.ctx.go('#comms/object/' + enc(id)); } });
    return a;
  }
  function paintList(f) {
    const host = f.list;
    if (!hub.net || !hub.net.logged_in) { fill(host, ...(hub.net ? speaking(f) : [])); return; }
    M.nameRooms();
    const scope = st.scope || 'guild', all = hub.rooms.filter(r => M.listed(r) && (r.joined || r.invited));
    const apart = M.twins(all);
    /* An invitation is listed wherever you look (a room you have not joined yet has no net of its own); DIRECT is in both nets. */
    const inScope = r => (r.invited && !r.joined) || (scope === 'dm' ? r.section === 'direct' : scope === 'guild' ? r.section === 'local' || r.section === 'direct' || (r.home_rank != null && r.joined) : r.section !== 'local');
    const mine = all.filter(inScope), invited = mine.filter(r => r.invited && !r.joined), joined = mine.filter(r => r.joined), live = joined.filter(r => !M.quietOf(r));
    const order = list => list.map((r, n) => [r, n]).sort((a, b) => ((b[0].mention ? 1 : 0) - (a[0].mention ? 1 : 0)) || ((b[0].unread > 0 ? 1 : 0) - (a[0].unread > 0 ? 1 : 0)) || (M.talkAt(b[0]) - M.talkAt(a[0])) || (a[1] - b[1])).map(x => x[0]);
    const pinned = live.filter(r => r.home_rank != null && r.section !== 'direct').sort((a, b) => a.home_rank - b.home_rank), free = live.filter(r => r.home_rank == null || r.section === 'direct');
    const objects = order(free.filter(r => r.section !== 'direct' && M.aboutOf(r))), rooms = order(free.filter(r => r.section !== 'direct' && !M.aboutOf(r))), direct = order(free.filter(r => r.section === 'direct'));
    const home = scope === 'guild' ? homeRow(f) : null;
    const groups = scope === 'dm' ? [['invited', 'INVITED', invited], ['direct', 'DIRECT', direct]]
      : [['invited', 'INVITED', invited], ['pinned', 'PINNED', pinned], ['rooms', scope === 'guild' ? 'ROOMS' : 'GALAXY', rooms], ['objects', 'OBJECTS', objects, home], ['direct', 'DIRECT', direct]];
    const list = css(K.col(), { gap: '1px', alignSelf: 'stretch' });
    for (const [key, label, rows, extra] of groups) {
      if (!rows.length && !extra) continue;
      put(list, cat(f, scope + ':' + key, label, rows.length + (extra ? 1 : 0)));
      if (!folded.has(scope + ':' + key)) put(list, extra || null, ...rows.map(r => row(f, r, apart.get(r.room_id))));
    }
    /* QUIET: rooms nothing was said in and battle rooms gone stale, folded at the foot (open while one is on screen). */
    /* (One fold for the whole list, whichever part is on show: a quiet room is quiet wherever it lives.) */
    const quiet = all.filter(r => r.joined && M.quietOf(r)).sort((a, b) => (Number(b.created_ts) || 0) - (Number(a.created_ts) || 0));
    if (quiet.length) {
      const shown = quietOpen || quiet.some(r => st.room && st.room.room_id === r.room_id);
      const h = K.el('a', 'mw-cat'); h.href = '#'; h.dataset.quiet = String(quiet.length); h.setAttribute('role', 'button');
      h.setAttribute('aria-expanded', String(shown)); h.setAttribute('aria-label', 'Quiet, ' + quiet.length + (quiet.length === 1 ? ' room' : ' rooms') + ', ' + (shown ? 'hide' : 'show'));
      put(h, K.ic(shown ? 'caret-down' : 'caret-right', 'sm', 'text-hint'), K.L('QUIET', 'hint'), K.sp(), K.L(String(quiet.length), 'hint'));
      h.addEventListener('click', e => { e.preventDefault(); quietOpen = !shown; try { localStorage.setItem(M.QUIET_KEY, quietOpen ? '1' : '0'); } catch (err) { /* private mode */ } paintList(f); const again = f.list.querySelector('[data-quiet]'); if (again) again.focus(); });
      put(list, h, ...(shown ? quiet.map(r => row(f, r, apart.get(r.room_id))) : []));
    }
    if (!list.childNodes.length) put(list, !hub.loaded ? M.skeleton(9) : K.empty(scope === 'dm' ? 'NO CONVERSATIONS YET' : 'NO ROOMS YET'));
    const foot = css(K.tight(K.link('BROWSE', () => f.ctx.go('#comms/inbox/rooms')), K.sp(), M.iconBtn('add', 'New message', () => f.ctx.go('#comms/inbox/new'), 'md')), { flex: 'none', minHeight: '16px' });
    fill(host, ...speaking(f), list, K.sp(), foot);
  }

  /* ── The conversation's head ──────────────────────────────────────────── */
  /* A head act: its icon and its word (the word gives way on a narrow conversation; the name stays on it). */
  function navAct(icon, label, act, word) {
    const a = K.el('a', 'sui-screen-nav-close mw-act'); a.href = '#'; a.setAttribute('role', 'button'); a.setAttribute('aria-label', label); a.title = label;
    put(a, K.el('i', 'sui-icon-md icon-' + icon), word ? K.el('span', 'sui-text-label mw-act-word', word) : null);
    a.addEventListener('click', e => { e.preventDefault(); act(); });
    return a;
  }
  /* The head's topic as its pieces: each part a list of segments, {t} words that may wrap, {w} a whole piece (a tag, a
     place, an id, a count) that moves to the next line whole. */
  function topicParts(room, target) {
    if (!room && !target) return [];
    const pid = (room && room.section === 'direct' && room.player_id) || target.playerId;
    if (pid) {
      const card = (hub.refs.get(pid) || {}).card, tag = card && !M.hidden() ? M.guildOf(card) : '';
      const live = (st.raids || []).find(r => r && r.live && r.attacker === pid);
      /* Their id first, beside their name: after a place it read as the place's (R8-3). */
      return [M.idText(pid) && !M.roomName(room || {}).includes(pid) ? [{ w: pid }] : null, tag ? [{ w: tag }] : null, M.rival(pid) ? [{ t: 'RIVAL' }] : null,
        live ? [{ w: 'RAIDING ' + K.up(K.placeText(live.planet_id)) }] : null].filter(Boolean);
    }
    /* An object's room: what it is about (its subject card under the head says which, by name; the id is on the title). */
    const obj = room && !M.hidden() ? M.aboutOf(room) : target.objectId || '';
    /* What it is about (its topic, or the kind of object it is), then how many are in it. */
    const count = room && Number(room.members) > 0 ? K.num(room.members) + (Number(room.members) === 1 ? ' MEMBER' : ' MEMBERS') : '';
    return [obj ? [{ t: obj[0] === '2' ? 'PLANET' : 'FLEET' }] : room && room.topic ? [{ t: K.up(String(room.topic)) }] : null, count ? [{ w: count }] : null].filter(Boolean);
  }
  const topicOf = (room, target) => topicParts(room, target).map(p => p.map(x => x.t || x.w).join('')).join(' · ');
  /* The topic drawn: a whole piece is one .sx-id; a separator rides with the piece after it, so a line never ends on "·". */
  function topicNode(parts) {
    const topic = K.el('span', 'sui-text-tiny sui-text-hint mw-topic');
    parts.forEach((part, i) => {
      const segs = part.map(x => (x.w ? K.el('span', 'sx-id', x.w) : document.createTextNode(x.t)));
      if (i) {
        topic.append(document.createTextNode(' '));
        /* Every dot rides in a glue with what follows it: a whole piece, or the first word of the words after it. */
        const dot = K.el('span', 'mw-dot', '\u00b7\u00a0'), glue = K.el('span', 'mw-glue');
        if (part[0].w) glue.append(dot, segs.shift());
        else { const t = segs[0].nodeValue, m = /^(\S+)([\s\S]*)$/.exec(t) || [t, t, '']; glue.append(dot, m[1]); if (m[2]) segs[0].nodeValue = m[2]; else segs.shift(); }
        topic.append(glue);
      }
      topic.append(...segs);
    });
    return topic;
  }
  function paintHead(f, room, target) {
    const said = room ? M.roomName(room) : K.up(target.playerId ? M.nameOf(target.name, target.playerId) : target.name || '');
    const pid = (room && room.section === 'direct' && room.player_id) || target.playerId, them = !!pid && M.rival(pid);
    const name = M.wrap1(said, them ? 'destructive' : 'primary'); name.dataset.head = '1'; name.classList.add('mw-head-name');
    /* The topic wraps under the name (never cut, never under the acts); an id in it is one piece (.sx-id). */
    const said2 = topicOf(room, target), topic = topicNode(topicParts(room, target)), about = room && !M.hidden() ? M.aboutOf(room) : target.objectId || '';
    topic.dataset.topic = '1'; topic.title = said2 + (about ? ' · ' + about : '');
    const left = K.col(name, said2 ? topic : null); left.classList.add('sx-flush', 'mw-head-left');
    const acts = K.el('div', 'sui-screen-nav-right');
    if (pid && PLAYER.test(pid)) {
      const card = (hub.refs.get(pid) || {}).card;
      /* CHALLENGE is in the context column's ACTIONS: the head carries it only while that column is folded away. */
      const ch = navAct('smart-weapon', 'Challenge ' + K.up(M.nameOf((card && card.title) || said, pid)), () => S.challengePlayer(pid).catch(e => put(f.talk.fit, K.failed(e))), 'CHALLENGE');
      ch.classList.add('mw-act-dup'); put(acts, ch);
      if (card && /^2-\d{1,9}$/.test(card.planet_id || '')) {
        /* Named by the planet's own name once it is known (never "Map of PLANET 2-8812" while a name exists). */
        const said = () => { const pc = (hub.refs.get(card.planet_id) || {}).card, known = M.objectName(card.planet_id); return 'Map of ' + K.up(pc && (pc.planet_name || (!/^planet 2-/i.test(pc.title || '') && pc.title)) || known); };
        const mapAct = navAct('planet', said(), () => Shell.map(card.planet_id), 'MAP');
        put(acts, mapAct);
        const rename = () => { mapAct.setAttribute('aria-label', said()); mapAct.title = said(); };
        Promise.all([K.places && K.places.need ? K.places.need([card.planet_id]) : null, M.refsFor ? M.refsFor([card.planet_id]) : null]).then(rename, rename);
      }
    }
    if (room && room.joined) {
      if (room.section !== 'direct') { const pg = navAct('attention', 'Ping', () => st.view && st.view.ping(), 'PING'); pg.classList.add('ms-act-keep'); put(acts, pg); }
      /* MUTED is a switch. While the room is muted it says so (the badge); while it is not, the act is the plain word
         MUTE — a badge reading MUTED on a room that is not muted was read as its state. */
      if (!room.invited) {
        const flip = async () => {
          try { const x = await S.commsMute({ network: hub.net, roomId: room.room_id, before: !!room.muted, muted: !room.muted }); room.muted = x.muted; paintHead(f, room, target); paintList(f); }
          catch (e) { put(f.talk.fit, K.failed(e)); }
        };
        /* An act like the others: its icon and its word (the word gives way with theirs); while muted, the solid badge. */
        const m = navAct('signal-jam', room.muted ? 'Muted' : 'Mute', flip, room.muted ? null : 'MUTE');
        if (room.muted) { put(m, K.B('MUTED', 'solid')); m.classList.add('sui-mod-active'); }
        m.setAttribute('aria-pressed', String(!!room.muted));
        m.dataset.muted = room.muted ? '1' : '0'; m.classList.add('mw-mute');
        put(acts, m);
      }
      put(acts, navAct('menu', 'Run this room', () => f.ctx.go(M.roomHash(room, 'manage')), 'ROOM'));
    }
    /* On a small window the context column folds: this act opens it again (and closes it). */
    if (pid || (room && room.joined)) {
      const fold = navAct('member', (f.ctxOpen ? 'Hide ' : 'Show ') + (pid ? 'their profile' : 'who is here'), () => { f.ctxOpen = !f.ctxOpen; layoutOf(f); paintHead(f, room, target); }, pid ? 'PROFILE' : 'PEOPLE');
      fold.classList.add('mw-act-fold'); fold.classList.toggle('sui-mod-active', !!f.ctxOpen); fold.setAttribute('aria-pressed', String(!!f.ctxOpen)); acts.prepend(fold);
      /* Folded away, what is live now must still be seen: a count of its raids rides on the act (our trouble, yellow). */
      /* Exactly the rows the NOW box draws for this conversation, less our own raids (our trouble only); NOW sets it
         again from the rows it draws (its people may arrive after the head is painted). */
      fold.dataset.base = fold.title;
      foldCount(fold, nowRows(st.raids, room, pid));
    }
    const nav = K.el('div', 'sui-screen-nav mw-head');
    put(nav, left, acts);
    f.talk.top.hidden = false;
    fill(f.talk.top, nav);
    fitHead(f);
    /* The enemy theme on the panel AND its own pieces: the window's body is in the player theme, and SUI's themed
       frame rules only win over it when the piece itself carries the class (div.sui-panel-chunk.sui-theme-enemy). */
    const p = f.talk.panel;
    for (const n of [p, ...p.querySelectorAll(':scope > .sui-panel-edge-left, :scope > .sui-panel-edge-right, :scope > .sui-panel-chunk, :scope > .sui-panel-chunk > .sui-screen')]) { n.classList.toggle('sui-theme-enemy', them); n.classList.toggle('sui-theme-player', !them); }
  }

  /* ── The context column ───────────────────────────────────────────────── */
  /* The folded column's count: what NOW draws, less our own raids. */
  function foldCount(fold, rows) {
    fold = fold || document.querySelector('.mw-head .mw-act-fold');
    if (!fold) return;
    const live = (rows || []).filter(r => r.our_side !== 'attacker').length, base = fold.dataset.base || fold.title;
    const old = fold.querySelector('.mw-fold-n'); if (old) old.remove();
    fold.title = base; delete fold.dataset.live;
    if (!live) return;
    const b = K.B(String(live), 'warning'); b.classList.add('mw-fold-n'); b.setAttribute('aria-hidden', 'true'); put(fold, b);
    fold.title = base + ' · ' + live + (live === 1 ? ' RAID NOW' : ' RAIDS NOW'); fold.dataset.live = String(live);
  }
  /* What NOW lists for a conversation: one list for the box and for the folded column's count. */
  function nowRows(raids, room, pid) {
    const members = room ? st.members.get(room.room_id) : null, mates = new Set(((members && members.list) || []).filter(m => !m.is_self).map(m => m.player_id).filter(Boolean));
    return (raids || []).filter(r => r && r.live && /^2-\d{1,9}$/.test(r.planet_id || '') && (pid ? r.attacker === pid || r.defender === pid : r.our_side !== 'none' || mates.has(r.defender))).slice(0, 4);
  }
  function now(room, pid) {
    const sec = K.sec('NOW', K.loading('READING')); sec.dataset.now = '1'; sec.hidden = true;
    readRaids().then(raids => {
      if (!sec.isConnected && !sec.parentNode) return;
      const rows = nowRows(raids, room, pid);
      foldCount(null, rows);
      if (!rows.length) { sec.remove(); return; }
      K.places.need(rows.map(r => r.planet_id)).catch(() => {}).then(() => {
        const lines = rows.map(r => {
          const ours = r.our_side === 'attacker';
          const a = K.el('a', 'mw-now'); a.href = '#'; a.dataset.raid = r.planet_id; a.dataset.side = ours ? 'ours' : 'theirs'; a.setAttribute('role', 'button');
          /* The planet by its name (its room's name where the map knows none), its id on the title; then what it is. */
          const named = K.placeText(r.planet_id), roomOf = named === r.planet_id ? hub.rooms.find(x => M.aboutOf(x) === r.planet_id) : null;
          const place = K.up(named !== r.planet_id ? named : roomOf ? M.roomName(roomOf) : 'PLANET ' + r.planet_id);
          /* (One name for one raid, in every room: a raid on a guild-mate is RAID ON GUILD wherever it is read.) */
          const verb = ours ? 'YOUR RAID' : r.our_side === 'defender' || r.our_side === 'both' ? 'RAID ON YOU' : 'RAID ON GUILD';
          a.title = place.includes(r.planet_id) ? place : place + ' · ' + r.planet_id;
          /* The time is how long the raid's state has stood, said as elapsed ("3 MIN AGO"): a bare "3 MIN" read as time left. */
          const age = r.updated_ms ? K.ago(Number(r.updated_ms)) + ' AGO' : '';
          /* A raid on a planet of yours leads to RESPOND (the Raids page's acts), as its room's head does; any other to the map. */
          const respond = r.our_side === 'defender' || r.our_side === 'both';
          a.setAttribute('aria-label', (ours ? 'Our raid on ' : 'Raid on ') + place + (age ? ', ' + age : '') + (respond ? ', respond' : ''));
          if (respond) a.dataset.respond = r.planet_id;
          /* Two lines: the planet the column's full width, in its owner's colour (a rival's red; ours and a guild-mate's
             plain), a two-word name kept together; under it the stance in its colour (YOUR RAID teal, a raid on us
             yellow) and the age at that line's end. */
          const name = M.wrap1(place, ours ? 'destructive' : null); name.classList.add('mw-place');
          const head = K.tight(name); head.classList.add('mw-now-head');
          const said = K.tight(K.el('span', 'sui-text-tiny mw-verb ' + (ours ? 'mw-ours' : 'mw-warn-t'), verb), K.sp(), age ? (l => { l.classList.add('mw-age'); return l; })(K.el('span', 'sui-text-tiny mw-hint', age)) : null);
          said.classList.add('mw-now-said');
          const lines = K.col(head, said);
          lines.classList.add('sx-flush'); lines.style.flex = '1 1 0';
          put(a, K.ic('raid', 'sm', ours ? 'accent-primary' : 'accent-destructive'), lines);
          a.addEventListener('click', e => { e.preventDefault(); if (respond) Shell.go('#armada/raids/planet/' + enc(r.planet_id)); else Shell.map(r.planet_id); });
          return a;
        });
        fill(sec.lastChild, ...lines); sec.hidden = false;
      });
    });
    return sec;
  }
  /* mIRC's nick list, by the room's own ranks: owners (@), moderators (+), then members; a dot for who is here. */
  function people(f, room) {
    const sec = K.sec('PEOPLE', K.loading('READING')); sec.dataset.people = '1';
    const guild = hub.key;
    const memo = st.members.get(room.room_id) || {};
    if (!memo.read) { memo.read = S.commsMembers(guild, room.room_id).then(r => { memo.list = (r && r.members) || []; return memo.list; }, e => { memo.read = null; throw e; }); st.members.set(room.room_id, memo); }
    if (!memo.roles) memo.roles = S.commsRoles(guild, room.room_id).catch(() => null);
    Promise.all([memo.read, memo.roles]).then(([all, roles]) => {
      if (!sec.isConnected && !sec.parentNode) return;
      const lv = (roles && roles.levels) || null, users = (lv && lv.users) || {}, base = Number(lv && lv.users_default) || 0;
      const power = m => (users[m.user_id] != null ? Number(users[m.user_id]) : base);
      const here = m => !!m.presence && m.presence.state !== 'offline';
      const on = all.filter(here);
      /* One count for the room: the header's member count (the room's own), and how many of them are here. The list
         read may hold fewer than all of them, so ALL MEMBERS carries no figure of its own. */
      const total = Number(room.members) > 0 ? Number(room.members) : all.length;
      sec.firstChild.textContent = hub.known ? 'HERE · ' + K.num(on.length) + ' OF ' + K.num(total) : 'MEMBERS · ' + K.num(total);
      const rank = m => (!lv ? 0 : power(m) >= 100 ? 2 : power(m) >= 50 ? 1 : 0);
      const sorted = list => list.slice().sort((a, b) => ((here(b) ? 1 : 0) - (here(a) ? 1 : 0)) || String(a.name || '').localeCompare(String(b.name || '')));
      const nick = m => {
        const pid = m.player_id || null, r = rank(m), away = !!m.presence && m.presence.state === 'unavailable', off = hub.known && !here(m), them = M.rival(pid);
        const prefix = r === 2 ? '@' : r === 1 ? '+' : '';
        /* Their side's colour (the one rule: a rival red, a guild-mate teal, you the accent, anyone else plain); presence is the dot and AWAY. */
        const t = m.is_self ? 'accent' : M.sideTone(pid, m.tag);
        const said = prefix + K.up(m.is_self ? M.nameOf(m.name, pid, true) : M.nameOf(m.name, pid));
        /* A name opens the person's menu (M10); your own too (PROFILE · PLANET · FLEET). */
        const name = !PLAYER.test(pid || '') ? M.wrap1(said, t) : (a => { a.classList.remove('el'); a.classList.add('ms-wrap'); if (a.firstChild && a.firstChild.classList) { a.firstChild.classList.add('ms-wrap'); if (prefix) a.firstChild.textContent = said; } return a; })(M.who(m.name, pid, t, !!m.is_self));
        name.classList.add('mw-name');
        const tail = m.is_self ? 'YOU' : away ? 'AWAY' : '';
        const n = css(K.tight(hub.known ? K.dot(here(m) ? (away ? 'away' : 'here') : 'off') : null, M.face(pid, m.pfp_attrs, 16, m.name), name, tail ? K.el('span', 'sui-text-tiny mw-hint', tail) : null), { gap: 'var(--spacing-xs)', minHeight: '16px', alignItems: 'flex-start' });
        /* A long name steps down a size and stays beside its face (it breaks only at its hyphen, there). */
        /* A name that does not fit beside its face steps down a size, then gives up its YOU / AWAY word (kept on the
           row's title) before it would break: measured after layout (ChatCards.fitDown), never by its letter count. */
        n.classList.add('mw-nick'); n.dataset.nick = pid || ''; if (tail) n.title = said + ' · ' + tail;
        if (window.ChatCards && window.ChatCards.fitDown) window.ChatCards.fitDown(n, ['mw-notail', 'mw-long', 'mw-tight', 'mw-noface'], row => { const nm = row.querySelector('.mw-name'), id = nm && (nm.querySelector('.sx-id') || nm.querySelector('.sui-text-label') || nm); return !!nm && (id.scrollWidth > nm.clientWidth + 1 || window.ChatCards.tallerThan(id, 1)); }); if (them) n.dataset.rival = '1'; if (r) n.dataset.rank = r === 2 ? 'owner' : 'moderator';
        return n;
      };
      const groups = lv ? [['OWNERS', all.filter(m => rank(m) === 2)], ['MODERATORS', all.filter(m => rank(m) === 1)], ['MEMBERS', all.filter(m => rank(m) === 0)]] : [['MEMBERS', all]];
      const body = [];
      for (const [label, list] of groups) {
        if (!list.length) continue;
        const shown = sorted(hub.known ? list.filter(here).concat(list.filter(m => m.is_self && !here(m))) : list).slice(0, label === 'MEMBERS' ? 8 : 6);
        body.push(K.el('span', 'sui-text-tiny mw-hint mw-group', label + ' · ' + K.num(list.length)), ...shown.map(nick));
      }
      if (!all.length) body.push(K.empty('NOBODY HERE'));
      body.push(css(K.tight(K.link('ALL MEMBERS', () => f.ctx.go(M.roomHash(room, 'manage')))), { minHeight: '16px' }));
      fill(sec.lastChild, ...body);
      if (f.paintNow) f.paintNow();
    }).catch(e => { if (sec.isConnected) fill(sec.lastChild, K.failed(e)); });
    return sec;
  }
  function pins(f, room) {
    if (!(room.pinned || []).length) return null;
    const sec = K.sec('PINNED · ' + room.pinned.length, K.loading('READING'));
    /* Read once per room and set of pins, however often the column is drawn. */
    const memo = st.members.get(room.room_id) || {}, key = room.pinned.join(' ');
    if (!memo.pins || memo.pinKey !== key) { memo.pinKey = key; memo.pins = S.commsPinned(hub.key, room.room_id).catch(e => { memo.pins = null; throw e; }); st.members.set(room.room_id, memo); }
    memo.pins.then(r => {
      const list = (r && r.messages) || [];
      let i = list.length - 1;
      const paint = () => { const m = list[i]; fill(sec.lastChild, ...(m ? [K.T(K.gramsIn(String(m.body || ''), { exact: true }).slice(0, 160)), M.line(M.el1(K.up(m.self ? 'YOU' : M.nameOf(m.sender_name || '', m.player_id)), 'hint'), K.sp(), list.length > 1 ? K.link((i + 1) + ' / ' + list.length, () => { i = (i + list.length - 1) % list.length; paint(); }) : null, K.link('GO', () => f.ctx.go(M.roomHash(room, 'event/' + enc(m.event_id)))))] : [K.empty('NOTHING PINNED')])); };
      paint();
    }).catch(e => fill(sec.lastChild, K.failed(e)));
    return sec;
  }
  function paintContext(f, room, target, view) {
    const side = f.side.fit;
    const pid = target.playerId || (room && room.section === 'direct' && room.player_id) || null;
    if (pid) {
      M.sideColumn(f.ctx, side, room, target, view, () => now(room, pid));
      return;
    }
    side.replaceChildren();
    if (!room || !room.joined) return;
    /* NOW, who is here by rank, what is pinned. */
    /* (The topic is the head's: said once, there.) */
    const draw = () => { const n = now(room, null); side.replaceChildren(n, people(f, room)); const p = pins(f, room); if (p) put(side, p); };
    f.paintNow = () => { const old = side.querySelector('[data-now]'), n = now(room, null); if (old) old.replaceWith(n); else side.prepend(n); f.paintNow = null; };
    draw();
  }

  /* ── Routes ───────────────────────────────────────────────────────────── */
  function frame(ctx) {
    mount(ctx.host);
    ctx.host.classList.remove('mw-wide', 'mw-no-ctx', 'mw-no-rail');
    const rail = panel('mw-guilds'), list = panel('mw-list'), talk = panel('mw-talk'), side = panel('mw-ctx');
    const foot = K.el('div', 'mw-foot'); foot.hidden = true;
    const listBody = K.col(); listBody.classList.add('mw-list-body');
    put(list.fit, listBody, foot);
    put(ctx.host, rail.panel, list.panel, talk.panel, side.panel);
    const f = { ctx, host: ctx.host, rail, list: listBody, foot, talk, side, thread: false, paintNow: null };
    const lay = () => layoutOf(f);
    /* The pixel faces arrive after the first paint: the head is measured again once they have. */
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (ctx.alive()) fitHead(f); }).catch(() => {});
    if (window.ResizeObserver) { const ro = new ResizeObserver(lay); ro.observe(ctx.host); ctx.cleanup(() => ro.disconnect()); }
    window.addEventListener('resize', lay); ctx.cleanup(() => window.removeEventListener('resize', lay));
    lay();
    return f;
  }
  const child = (ctx, host) => Object.assign({}, ctx, { host, load: ctx.loadInto ? ctx.loadInto(host) : ctx.load });
  /* A screen that is not a conversation (people, search, identity, new message, rooms, a room's members) takes the
     conversation's column and the context column's room. */
  function screen(f, draw) {
    f.host.classList.add('mw-wide'); layoutOf(f);
    f.talk.top.hidden = true; f.talk.panel.classList.add('mw-pages');
    fill(f.talk.fit);
    draw(child(f.ctx, f.talk.fit));
  }
  function talkTo(f, opts, tail) {
    const ctx = f.ctx;
    if (!opts) {
      /* Messages opens where the Console's Messages opened (one that named you, unread, where a person spoke last, the
         guild's own room); a part of the list the player picked opens on its own best room. */
      const pick = (st.scope ? openingOf(joinedRooms().filter(r => scopeOf(r) === st.scope || (st.scope === 'guild' && r.section === 'direct'))) : null) || M.opening();
      if (!pick) { screen(f, c => put(c.host, K.empty('NO CONVERSATIONS YET'), K.tight(K.link('BROWSE', () => ctx.go('#comms/inbox/rooms')), K.link('NEW MESSAGE', () => ctx.go('#comms/inbox/new'))))); return; }
      opts = { roomId: pick.room_id };
    }
    f.talk.panel.classList.add('mw-fill');
    fill(f.talk.fit, M.skeleton(6, true));
    let draft = null;
    M.entering(opts).then(found => { draft = found.draft || null; return M.resolve(found); }).then(target => {
      if (!ctx.alive()) return;
      const room = target.room;
      st.room = room; if (room) st.scope = scopeOf(room); else if (target.playerId) st.scope = 'dm';
      /* The window's title names the conversation (the Dock, ⌘\`). */
      document.title = 'Structs · Messages · ' + (room ? M.roomName(room) : K.up(target.playerId ? M.nameOf(target.name, target.playerId) : target.name || ''));
      paintRail(f); paintList(f);
      let view = null, threadView = null;
      const closeThread = () => { if (threadView) { threadView.destroy(); threadView = null; } f.thread = false; f.side.panel.classList.remove('mw-thread'); layoutOf(f); paintContext(f, view.room(), target, view); };
      const openThread = (root, id) => {
        if (threadView) threadView.destroy();
        const r = view.room();
        threadView = M.conversation({ target: { room: r, ensure: async () => r }, compact: true, alive: ctx.alive, thread: id || root.event_id, root });
        f.thread = true; f.side.panel.classList.add('mw-thread'); layoutOf(f);
        fill(f.side.fit, css(K.tight(K.L('THREAD'), K.sp(), M.iconBtn('close', 'Close the thread', closeThread)), { flex: 'none' }), threadView.node);
      };
      view = M.conversation({ target, alive: ctx.alive, noAs: true, at: tail && tail[0] === 'event' ? tail[1] : null, onThread: openThread, draft,
        onGo: d => ctx.go(d.roomId ? '#comms/' + enc(hub.key) + '/' + enc(d.roomId) : d.playerId ? '#comms/dm/' + enc(d.playerId) : '#comms/object/' + enc(d.objectId)),
        onSpeakAs: key => speakAs(f, key),
        onRoom: (r, why) => { if (why === 'joined') { st.room = r; paintList(f); report(); } paintHead(f, r, target); if (!threadView && why !== 'rooms') paintContext(f, r, target, view); } });
      st.view = view;
      ctx.cleanup(() => { view.destroy(); if (threadView) threadView.destroy(); if (st.view === view) { st.view = null; st.room = null; } report(); });
      paintHead(f, room, target);
      /* A person's head names their guild and offers their map from their card: on a first visit that card is read
         now, and the head is drawn again when it lands. */
      const who = (room && room.section === 'direct' && room.player_id) || target.playerId;
      if (who && PLAYER.test(who) && !((M.hub.refs.get(who) || {}).card) && M.refsFor) M.refsFor([who]).then(() => { if (ctx.alive() && st.view === view) paintHead(f, view.room(), target); }).catch(() => {});
      const warn = M.stalled();
      fill(f.talk.fit, warn ? K.row(warn, K.sp(), K.btn('RECONNECT', 'secondary', () => ctx.go('#comms/identity/connection'))) : '', view.node);
      if (room && room.invited && !room.joined) view.node.prepend(M.invitation(ctx, room));
      paintContext(f, room, target, view);
      if (tail && tail[0] === 'thread' && tail[1]) openThread(null, tail[1]);
      else if (tail && tail[0] === 'event' && tail[2] === 'thread') openThread(null, tail[1]);
      if (st.draft) { view.draft(st.draft); st.draft = null; }
      view.focus();
      report();
      /* Who is a rival, and what is being raided, arrive after the room is drawn: the names and the head follow. */
      Promise.all([M.readRivals(), readRaids()]).then(() => { if (!ctx.alive() || st.view !== view) return; paintHead(f, view.room(), target); paintList(f); if (!threadView) paintContext(f, view.room(), target, view); });
    }).catch(e => { if (ctx.alive()) fill(f.talk.fit, K.failed(e, ctx.refresh)); });
  }

  function render(ctx) {
    const rest = ctx.rest;
    let wantKey = ctx.sub === 'inbox' && /^0-\d{1,9}(#1-\d{1,9})?$/.test(rest[0] || '') ? rest[0] : null;
    /* A window kept for one identity draws only that identity's rooms. */
    if (PINNED && wantKey && !wantKey.endsWith('#' + PINNED)) wantKey = null;
    if (wantKey && wantKey !== hub.key) { M.speakAs(wantKey); hub.loaded = false; }
    const f = frame(ctx);
    ctx.cleanup(M.watch((name, p) => {
      if (['matrix::rooms', 'hub::read', 'hub::rooms', 'hub::presence', 'hub::rivals'].includes(name)) { paintRail(f); paintList(f); }
      if (name === 'hub::presence' && st.room && st.view && !f.thread) { const old = f.side.fit.querySelector('[data-people]'); if (old) old.replaceWith(people(f, st.room)); }
      if (name === 'hub::account' || name === 'hub::hide') ctx.refresh();
      if (name === 'matrix::sync_health') { const old = f.talk.fit.querySelector('[data-stalled]'), w = M.stalled(); if (old) (old.closest('.ln') || old).remove(); if (w && st.view) f.talk.fit.prepend(K.row(w, K.sp(), K.btn('RECONNECT', 'secondary', () => ctx.go('#comms/identity/connection')))); }
    }, ctx.alive));
    const draw = () => {
      if (!ctx.alive()) return;
      paintRail(f); paintList(f);
      if (wantKey && hub.key !== wantKey) return screen(f, c => put(c.host, K.failed('No chat account for ' + wantKey, () => ctx.go('#comms'))));
      if (ctx.sub === 'identity' && hub.net) return screen(f, c => (rest[0] === 'connection' ? M.connectionView(c) : M.identityView(c)));
      const hold = K.col(); hold.classList.add('sx-gap');
      if (M.gate(hold, ctx.refresh)) { screen(f, c => put(c.host, hold)); ctx.cleanup(M.watch(name => { if (name === 'hub::account') ctx.refresh(); }, ctx.alive)); return; }
      if (ctx.sub === 'people') return screen(f, M.peopleView);
      if (ctx.sub === 'search') return screen(f, M.searchView);
      if (rest[0] === 'new') return screen(f, M.newView);
      if (rest[0] === 'rooms') return screen(f, M.browseView);
      if (rest[0] === 'object' && rest[1]) return talkTo(f, { objectId: rest[1] });
      if (rest[0] === 'dm' && rest[1]) return talkTo(f, { playerId: rest[1] });
      if (rest[0] === 'about' && rest[1]) return talkTo(f, { about: rest[1], playerId: rest[2] });
      if (wantKey && rest[1]) {
        const room = hub.rooms.find(r => r.room_id === rest[1]) || hub.browsed.get(rest[1]);
        if (rest[2] === 'manage' && room && room.joined) return screen(f, c => M.manageView(c, room));
        return talkTo(f, { roomId: rest[1] }, rest.slice(2));
      }
      talkTo(f, null);
    };
    const fail = e => { if (ctx.alive()) screen(f, c => put(c.host, K.failed(e, ctx.refresh))); };
    const after = () => { boot(); };
    if (hub.loaded && hub.net && hub.net.logged_in) {
      try { draw(); } catch (e) { fail(e); }
      after();
      if (Date.now() - hub.at > M.STALE_MS) M.load().then(() => { if (!ctx.alive()) return; if (!hub.net || !hub.net.logged_in) ctx.refresh(); else M.tell('hub::rooms'); }).catch(() => {});
      return;
    }
    fill(f.list, M.skeleton(12)); fill(f.talk.fit, M.skeleton(6, true));
    M.load().then(() => { draw(); after(); }).catch(fail);
  }

  /* ── The window and the app ───────────────────────────────────────────── */
  /* A conversation asked for from elsewhere: a Console route, or a room (matrix::show_room, or held for a window
     that was still booting). A window kept for one identity answers only for its own. */
  function show(p) {
    if (!p || typeof p !== 'object') return;
    if (typeof p.route === 'string' && !PINNED) {
      const r = '#' + p.route.replace(/^#/, '');
      if (mine(r)) { Shell.go(r); return true; }
    }
    if (typeof p.room_id === 'string' && p.room_id) {
      const key = typeof p.guild_id === 'string' && /^0-\d{1,9}(#1-\d{1,9})?$/.test(p.guild_id) ? p.guild_id : hub.key;
      if (!key || (PINNED && key !== hub.key)) return false;
      Shell.go('#comms/' + enc(key) + '/' + enc(p.room_id));
      return true;
    }
    return false;
  }
  /* A draft lands in the line of the conversation on screen, never sent; with none on screen it waits for one. */
  function compose(p, later) {
    const text = p && typeof p.text === 'string' ? p.text.trim() : '';
    if (!text) return;
    if (st.view && !later) st.view.draft(text); else st.draft = text;
  }
  /* Which conversation the player is reading here (the app holds a notification for it back). */
  function report() {
    const room = st.view && st.view.room && st.view.room(), focused = !document.hidden && (typeof document.hasFocus !== 'function' || document.hasFocus());
    const key = room && room.joined && focused && hub.key ? hub.key + ' ' + room.room_id : '';
    if (key === st.viewed) return;
    st.viewed = key;
    invoke('matrix_viewed_room', key ? { guildId: hub.key, roomId: room.room_id } : {}).catch(() => { st.viewed = null; });
  }
  function boot() {
    if (st.listening) return;
    st.listening = true;
    const ev = window.__TAURI__ && window.__TAURI__.event;
    if (ev && ev.listen) {
      ev.listen('matrix::show_room', e => show(e && e.payload));
      ev.listen('matrix::compose', e => compose(e && e.payload));
    }
    window.addEventListener('focus', report); window.addEventListener('blur', report);
    document.addEventListener('visibilitychange', report);
    window.addEventListener('beforeunload', () => { if (st.viewed) invoke('matrix_viewed_room', {}).catch(() => {}); });
    /* What was asked for before this window was listening (the door usually OPENS it). Only the primary's window. */
    if (!PINNED && !st.taken) {
      st.taken = true;
      /* The room first: a draft asked for with it goes to that room's line once it is drawn. */
      invoke('matrix_take_pending_room').then(show, () => false).then(moved => invoke('matrix_take_pending_draft').then(d => compose(d, !!moved))).catch(() => {});
    }
  }
  /* The window opens on Messages. */
  if (!/^#(?:comms|messages)(?:\/|$)/.test(location.hash || '')) { try { history.replaceState(history.state, '', '#comms'); } catch (e) { /* the route still draws */ } }

  window.MessagesWindow = { render, show, compose, pinned: PINNED };
})();
