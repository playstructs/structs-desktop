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
  const st = { view: null, room: null, draft: null, scope: null, raids: null, raidsAt: 0, raidsBusy: null, members: new Map(), roles: new Map(), viewed: '', taken: false, listening: false, calls: null, hereN: new Map(), nowOpen: new Set(), nowN: new Map() };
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
    /* (The head sits inside the column's one screen, over its body: one frame, its rule under the head — never a
       second screen stacked on the first.) */
    const top = K.el('div', 'mw-headslot'), mid = K.el('div', 'sui-screen sui-screen-full-width mw-mid');
    const body = K.el('div', 'sui-page-body-screen mw-scroll sx-scroll-y'), fit = K.el('div', 'mw-fit');
    top.hidden = true; body.append(top, fit); mid.append(body); chunk.append(mid);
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
    /* C · Focus (2026-12-21): two columns, the rooms and the conversation. What the context column held (who is here,
       what is live, a person's card, a thread) is a slide-over, opened by the head's PEOPLE / PROFILE (or a thread)
       and closed by its ✕ or Escape. */
    const over = !wide && (!!f.ctxOpen || !!f.thread);
    f.host.classList.toggle('mw-no-ctx', !over);
    f.host.classList.toggle('mw-over', over);
    if (typeof placeOver === 'function') placeOver(f);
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
    /* (The title keeps one line: cut with … only when even the acts' icons leave it no room.) */
    const crowded = () => nav.scrollWidth > nav.clientWidth + 1 || (left && left.scrollWidth > left.clientWidth + 1) || wraps(name) || name.scrollWidth > name.clientWidth + 1;
    /* The name keeps one line, and the acts keep their names, wherever both can (R7-7): first the name steps down a
       size with the names kept; only if that is not enough do the names give way to icons (the name back at its own
       size), then the name steps down again, then to the chrome's size; only then may it wrap. The topic may take a
       second line before anything gives way; a third line makes the names give way (R4-11). */
    const lines = n => { if (!n) return 0; const lh = parseFloat(getComputedStyle(n).lineHeight) || 0; return lh > 0 ? Math.round(n.offsetHeight / lh) : 0; };
    nav.classList.remove('mw-terse');
    /* (r3 M14) A person's sub-line keeps one line: their id, which their name already says, goes first (whole, never cut). */
    const drop = topic && topic.querySelector('[data-drop]');
    if (drop) { drop.style.display = ''; if (lines(topic) > 1) drop.style.display = 'none'; }
    /* The name never steps down a size (design language): when it and the acts' words do not share the line, the words
       give way (each act keeps its icon and its name); then the name wraps between its words. */
    if (crowded()) nav.classList.add('mw-terse');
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
    a.setAttribute('aria-label', label + (count === 'RAID' ? ', a raid on you' : count ? ', ' + count + ' unread' : ''));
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
      /* (The guild's door opens a guild room even from a direct conversation: the one holding the raid, else the guild's own.) */
      if (scope === 'guild' && st.room && st.room.section === 'direct') { const g = hub.rooms.find(r => r.room_id === hub.rally && r.joined) || openingOf(rooms.filter(r => r.section === 'local')); if (g) f.ctx.go(M.roomHash(g)); return; }
      if (scopeOf(st.room) === scope) return;
      const list = rooms.filter(r => scopeOf(r) === scope), first = openingOf(list);
      if (first) f.ctx.go(M.roomHash(first));
      else if (scope === 'dm') f.ctx.go('#comms/inbox/new');
      else if (scope === 'galaxy') f.ctx.go('#comms/inbox/rooms');
    };
    const tag = K.L(K.up(net.tag || 'GUILD').slice(0, 4), st.scope === 'guild' ? 'primary' : null);
    /* (A live raid on you is said on the guild's door: RAID in yellow, where its count was.) */
    const raidOnYou = (st.raids || []).some(r => r && r.live && (r.our_side === 'defender' || r.our_side === 'both'));
    const g = railItem('guild', tag, K.up(net.guild_name || net.tag || 'Your guild'), raidOnYou ? 'RAID' : countText(tally(rooms.filter(r => r.section === 'local'))), pick('guild'));
    if (raidOnYou) { const n = g.querySelector('.mw-n'); if (n) n.classList.add('mw-warn'); g.dataset.raid = '1'; }
    return [
      railItem('dm', K.ic('phone', 'md', 'accent-secondary'), 'Direct messages', countText(tally(rooms.filter(r => r.section === 'direct'))), pick('dm')),
      K.el('span', 'mw-rail-rule'),
      g,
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
  /* You, at the foot of the list (Discord's user panel): your face and your name in teal; pressed, SPEAK AS opens over
     it. Your id is on its title. */
  function speaking(f) {
    const who = M.speaker(), said = K.up(who.name || who.id || 'YOU');
    const a = K.el('a', 'mw-me'); a.href = '#'; a.setAttribute('role', 'button'); a.setAttribute('aria-haspopup', 'true'); a.setAttribute('aria-expanded', 'false');
    a.setAttribute('aria-label', 'Speaking as ' + said + '. Change who you speak as'); a.dataset.speaker = who.id || '';
    a.title = 'SPEAKING AS ' + said + (who.name && who.id ? ' · ' + who.id : '');
    const name = M.wrap1(said, 'primary'); name.classList.add('mw-name');
    put(a, M.pp(who.id, null, 16), name, K.ic('chevron-up', 'sm', 'accent-secondary'));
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
    /* (The list opens upward, over the foot: drawn before you in the column.) */
    return [menu, a];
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
    /* SECTION HEAD: the label in hint, its count in tertiary, a rule under it; folded, a caret says so. */
    put(a, K.el('span', 'sui-text-label mw-cat-name', label), K.el('span', 'sui-text-tiny mw-cat-n', String(n)), K.sp(), shut ? K.ic('caret-right', 'sm', 'text-hint') : null);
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
    /* (A raid on one of yours, or a guild-mate's, is our trouble: RAID in yellow. Our own raid on theirs is not.) */
    const card = obj ? (hub.refs.get(obj) || {}).card : null, owner = card && card.owner && card.owner.id, raided = !!(card && card.kind === 'planet' && card.raided && owner && (owner === M.mineId() || M.sideOf(owner) === 'mate'));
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
    } else if (obj) put(lead, K.ic(obj[0] === '2' ? 'planet' : 'fleet-tile', 'sm', raided ? 'text-warning' : 'text-hint'));
    else if (room.player_id && room.invited) put(lead, M.pp(room.player_id, room.pfp_attrs || null, 16));
    else { const h = K.L('#', 'hint'); h.classList.add('mw-hash'); put(lead, h); }
    /* C1 (chat r3): every row with unread says how many at its right, whatever the length of its name (a long name
       wraps between its words beside it, never cut); a row that named you says it with "@", teal. A muted room shows
       none. The name of a room with unread stands out. */
    /* A person's row is in their side's colour (teal means a guild-mate, as everywhere). */
    /* The name's colour (one rule): a rival red; read and quiet rooms in hint; one with something unread, or open, in
       the body colour. (A guild-mate is not teal: teal is you.) */
    const tone = them ? 'destructive' : room.muted || quiet ? 'hint' : on || n || room.mention ? null : 'hint';
    /* (A side list cuts a long name with …: the whole name is on the row's title and in its menu.) */
    /* (A room's own # is its lead: the name after it is said without it.) */
    /* (An object's room is said by the object's own name — a planet by its name, never its id — once that is known.) */
    const objSaid = obj && obj[0] === '2' && K.places && K.places.name && K.places.name(obj) ? K.up(K.places.name(obj)) : null;
    /* (…else its room's name less a trailing chain id: ASHFALL, never "ASHFALL …" from "Ashfall 2-8812"; the id is on the title.) */
    const objName = obj && !objSaid ? (noId(full) || full) : null;
    const name = M.wrap1(objSaid || objName || (!direct && !obj && !(room.player_id && room.invited) ? full.replace(/^#\s*/, '') : full), tone); name.classList.add('mw-name'); name.title = full;
    const invited = room.invited && !room.joined, loud = !invited && !room.muted && (n > 0 || !!room.mention);
    /* Its count in META at the right: the body colour, a teal "@" where it named you. */
    const badge = raided ? K.el('span', 'sui-text-tiny mw-raid-n', 'RAID') : !loud ? null : K.el('span', 'sui-text-tiny mw-unread-n', room.mention ? '@' + (n || 1) : n > 99 ? '99+' : String(n));
    if (badge) { if (room.mention && !raided) badge.classList.add('mw-at-n'); badge.setAttribute('aria-hidden', 'true'); }
    if (loud) a.classList.add('mw-unread');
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
  /* The guild's own head at the top of the list (Discord's server banner): its mark and name, how many are here and in
     all (the guild channel's own counts). */
  function guildHead() {
    const net = hub.net || {}, home = hub.rooms.find(r => r.room_id === hub.rally && r.joined) || null;
    /* (Hide names: the guild's own name is a stand-in too.) */
    const name = M.hidden() ? 'YOUR GUILD' : K.up(net.guild_name || net.tag || 'YOUR GUILD'), here = home ? st.hereN.get(home.room_id) : null, all = home && Number(home.members) > 0 ? Number(home.members) : null;
    const h = K.el('div', 'mw-ghead'), top = K.el('div', 'mw-ghead-top'), nm = M.wrap1(name, null); nm.classList.add('mw-name');
    put(top, K.ic('guild', 'sm', 'accent-primary'), nm);
    const sub = [here != null ? K.num(here) + ' HERE' : '', all != null ? K.num(all) + ' IN ALL' : ''].filter(Boolean).join(' \u00b7 ');
    put(h, top, sub ? K.el('span', 'sui-text-tiny mw-hint mw-ghead-sub', sub) : null);
    h.dataset.guildHead = net.guild_id || ''; h.title = name + (sub ? ' · ' + sub : '');
    return h;
  }
  /* FIND OR START, with its key: the quick switcher (⌘K). */
  function findRow() {
    const a = K.el('a', 'mw-ch mw-find'); a.href = '#'; a.setAttribute('role', 'button'); a.setAttribute('aria-label', 'Find or start a conversation (⌘K)'); a.dataset.find = '1';
    const lead = K.el('span', 'mw-lead'); put(lead, K.ic('detected', 'sm', 'text-hint'));
    const nm = K.el('span', 'sui-text-tiny mw-name', 'FIND OR START');
    put(a, lead, nm, K.el('span', 'sui-text-tiny mw-ter', '\u2318K'));
    a.addEventListener('click', e => { e.preventDefault(); switcher(); });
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
    /* (Fixed groups and a fixed order: reading a room never moves the list under the cursor. Rooms and objects by name,
       the guild's own pinned rooms first; people by who spoke last.) */
    const byName = (a, b) => M.roomName(a).replace(/^#\s*/, '').localeCompare(M.roomName(b).replace(/^#\s*/, ''));
    const rank = r => (r.home_rank == null ? 99 : r.home_rank);
    const rooms = live.filter(r => r.section !== 'direct' && !M.aboutOf(r)).sort((a, b) => (rank(a) - rank(b)) || byName(a, b));
    const objects = live.filter(r => r.section !== 'direct' && M.aboutOf(r)).sort(byName);
    const direct = live.filter(r => r.section === 'direct').sort((a, b) => (M.talkAt(b) - M.talkAt(a)) || byName(a, b));
    const home = scope === 'guild' ? homeRow(f) : null;
    const groups = scope === 'dm' ? [['direct', 'DIRECT', direct], ['invited', 'INVITED', invited]]
      : [['rooms', scope === 'guild' ? 'ROOMS' : 'GALAXY', rooms], ['objects', 'OBJECTS', objects, home], ['direct', 'DIRECT', direct], ['invited', 'INVITED', invited]];
    const list = css(K.col(), { gap: '0', alignSelf: 'stretch' });
    let first = true;
    for (const [key, label, rows, extra] of groups) {
      if (!rows.length && !extra) continue;
      const h = cat(f, scope + ':' + key, label, rows.length + (extra ? 1 : 0)); if (first) h.classList.add('mw-cat-first'); first = false;
      put(list, h);
      if (!folded.has(scope + ':' + key)) put(list, extra || null, ...rows.map(r => row(f, r, apart.get(r.room_id))));
    }
    /* QUIET: rooms nothing was said in and battle rooms gone stale, folded at the foot (open while one is on screen). */
    /* (One fold for the whole list, whichever part is on show: a quiet room is quiet wherever it lives.) */
    const quiet = all.filter(r => r.joined && M.quietOf(r)).sort((a, b) => (Number(b.created_ts) || 0) - (Number(a.created_ts) || 0));
    if (quiet.length) {
      const shown = quietOpen || quiet.some(r => st.room && st.room.room_id === r.room_id);
      const h = K.el('a', 'mw-cat'); h.href = '#'; h.dataset.quiet = String(quiet.length); h.setAttribute('role', 'button');
      h.setAttribute('aria-expanded', String(shown)); h.setAttribute('aria-label', 'Quiet, ' + quiet.length + (quiet.length === 1 ? ' room' : ' rooms') + ', ' + (shown ? 'hide' : 'show'));
      put(h, K.el('span', 'sui-text-label mw-cat-name', 'QUIET'), K.el('span', 'sui-text-tiny mw-cat-n', String(quiet.length)), K.sp(), shown ? null : K.ic('caret-right', 'sm', 'text-hint'));
      h.addEventListener('click', e => { e.preventDefault(); quietOpen = !shown; try { localStorage.setItem(M.QUIET_KEY, quietOpen ? '1' : '0'); } catch (err) { /* private mode */ } paintList(f); const again = f.list.querySelector('[data-quiet]'); if (again) again.focus(); });
      put(list, h, ...(shown ? quiet.map(r => row(f, r, apart.get(r.room_id))) : []));
    }
    if (!list.childNodes.length) put(list, !hub.loaded ? M.skeleton(9) : K.empty(scope === 'dm' ? 'NO CONVERSATIONS YET' : 'NO ROOMS YET'));
    fill(host, guildHead(), findRow(), list, K.sp(), ...speaking(f));
  }

  /* ── The conversation's head ──────────────────────────────────────────── */
  /* A head act: its icon and its word (the word gives way on a narrow conversation; the name stays on it). */
  function navAct(icon, label, act, word) {
    const a = K.el('a', 'sui-screen-nav-close mw-act'); a.href = '#'; a.setAttribute('role', 'button'); a.setAttribute('aria-label', label); a.title = label;
    put(a, K.el('i', 'sui-icon-md icon-' + icon), word ? K.el('span', 'sui-text-label mw-act-word', word) : null);
    a.addEventListener('click', e => { e.preventDefault(); act(); });
    return a;
  }
  /* MORE: the head's other acts in a floating layer under it (the person menu's rows). Escape, a press outside or a
     pick closes it; the arrow keys walk it. */
  let moreOpen = null;
  function moreMenu(anchor, items) {
    if (moreOpen) { const was = moreOpen.anchor; moreOpen.close(); if (was === anchor) return; }
    const root = document.getElementById('sx-root') || document.body, box = K.el('div', 'ms-pmenu mw-more-menu');
    box.setAttribute('role', 'menu'); box.setAttribute('aria-label', anchor.getAttribute('aria-label') || 'More');
    for (const it of items) {
      const a = K.el('a', 'ln ms-pmenu-row'); a.href = '#'; a.setAttribute('role', 'menuitem'); a.dataset.more = it.key; a.setAttribute('aria-label', it.aria || it.label);
      if (it.pressed != null) a.setAttribute('aria-pressed', String(!!it.pressed));
      if (it.key === 'mute') { a.classList.add('mw-mute'); a.dataset.muted = it.pressed ? '1' : '0'; }
      put(a, K.ic(it.icon, 'sm', 'accent-secondary'), K.L(it.label, 'accent'));
      a.addEventListener('click', e => { e.preventDefault(); close(); it.act(); });
      box.append(a);
    }
    root.append(box);
    const r = anchor.getBoundingClientRect(), rr = root.getBoundingClientRect(), k = (root.offsetWidth && rr.width / root.offsetWidth) || 1;
    box.style.left = Math.max(4, (r.right - rr.left) / k - box.offsetWidth) + 'px'; box.style.top = ((r.bottom - rr.top) / k + 2) + 'px';
    anchor.setAttribute('aria-expanded', 'true');
    const onDown = e => { if (!box.contains(e.target) && !anchor.contains(e.target)) close(); };
    const onKey = e => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); anchor.focus(); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const l = [...box.querySelectorAll('[role="menuitem"]')], i = l.indexOf(document.activeElement); const n = l[(i + (e.key === 'ArrowDown' ? 1 : l.length - 1)) % l.length]; if (n) n.focus(); }
    };
    function close() { box.remove(); anchor.setAttribute('aria-expanded', 'false'); document.removeEventListener('mousedown', onDown, true); moreOpen = null; }
    document.addEventListener('mousedown', onDown, true); box.addEventListener('keydown', onKey);
    moreOpen = { anchor, close };
    const first = box.querySelector('[role="menuitem"]'); if (first) first.focus();
  }
  /* The head's topic as its pieces: each part a list of segments, {t} words that may wrap, {w} a whole piece (a tag, a
     place, an id, a count) that moves to the next line whole. */
  function topicParts(room, target) {
    if (!room && !target) return [];
    const pid = (room && room.section === 'direct' && room.player_id) || target.playerId;
    if (pid) {
      const card = (hub.refs.get(pid) || {}).card, tag = card && !M.hidden() ? M.guildOf(card) : '';
      /* (H4) Their live raid on YOU is said once, in BETWEEN YOU, while the column is on screen; folded, the head says it. */
      const shown = !(fNow && fNow.host.classList.contains('mw-no-ctx'));
      /* (C · Focus: a raid of theirs on you is pinned over the log, so the head does not say it again.) */
      const live = (st.raids || []).find(r => r && r.live && r.attacker === pid && !(r.defender === M.mineId() || r.our_side === 'defender' || r.our_side === 'both'));
      /* Their id first, beside their name: after a place it read as the place's (R8-3). */
      return [M.idText(pid) && !M.roomName(room || {}).includes(pid) ? [{ w: pid }] : null, tag ? [{ w: tag }] : null, M.rival(pid) ? [{ t: 'RIVAL' }] : null,
        live ? [{ w: 'RAIDING ' + K.up(K.placeText(live.planet_id)) }] : null].filter(Boolean);
    }
    /* An object's room: what it is about (its subject card under the head says which, by name; the id is on the title). */
    const obj = room && !M.hidden() ? M.aboutOf(room) : target.objectId || '';
    /* What it is about (its topic, or the kind of object it is), then how many are here (chat r3 A3: once presence is
       known), else how many are in it. The topic never carries a server's address. */
    const hereN = room ? st.hereN.get(room.room_id) : null, topic = room && room.topic ? cleanTopic(room.topic) : '';
    const count = room && hereN != null ? K.num(hereN) + ' HERE' : room && Number(room.members) > 0 ? K.num(room.members) + (Number(room.members) === 1 ? ' MEMBER' : ' MEMBERS') : '';
    return [obj ? [{ t: obj[0] === '2' ? 'PLANET' : 'FLEET' }] : topic ? [{ t: K.up(topic) }] : null, count ? [{ w: count }] : null].filter(Boolean);
  }
  /* A topic as people wrote it, less the addresses in it: a link, a server ("crew.oh.energy"), a room address
     ("#ops:matrix.oh.test"), and the separator left hanging ("PUBLIC CHAT FOR ORBITALHYDRO / CREW.OH.ENERGY"). */
  function cleanTopic(t) {
    return String(t || '')
      .replace(/https?:\/\/\S+/gi, ' ')
      .replace(/(^|\s)[#!@+][^\s:]+:[a-z0-9.-]+\.[a-z]{2,}\S*/gi, ' ')
      .replace(/(^|\s)(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*)?(?=\s|$|[,;)])/gi, ' ')
      .replace(/\s*[\/|\u00b7:;,-]+\s*$/, '').replace(/^\s*[\/|\u00b7:;,-]+\s*/, '')
      .replace(/\s*([\/|])\s*(?=[\/|]|$)/g, '')
      .replace(/\s{2,}/g, ' ').trim();
  }
  const topicOf = (room, target) => topicParts(room, target).map(p => p.map(x => x.t || x.w).join('')).join(' · ');
  /* The topic drawn: a whole piece is one .sx-id; a separator rides with the piece after it, so a line never ends on "·". */
  function topicNode(parts) {
    const topic = K.el('span', 'sui-text-tiny sui-text-hint mw-topic');
    parts.forEach((part, i) => {
      const segs = part.map(x => { if (!x.w) return document.createTextNode(x.t); const n = K.el('span', 'sx-id', x.w); if (!i && PLAYER.test(x.w)) n.dataset.drop = '1'; return n; });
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
    f.head = [room, target];
    const said = room ? M.roomName(room) : K.up(target.playerId ? M.nameOf(target.name, target.playerId) : target.name || '');
    const pid = (room && room.section === 'direct' && room.player_id) || target.playerId, them = !!pid && M.rival(pid);
    /* The pane's one TITLE, in the body colour (a rival's name red). */
    const name = M.wrap1(said, them ? 'destructive' : null); name.dataset.head = '1'; name.classList.add('mw-head-name', 'mw-title');
    /* The topic wraps under the name (never cut, never under the acts); an id in it is one piece (.sx-id). */
    const said2 = topicOf(room, target), topic = topicNode(topicParts(room, target)), about = room && !M.hidden() ? M.aboutOf(room) : target.objectId || '';
    topic.dataset.topic = '1'; topic.title = said2 + (about ? ' · ' + about : '');
    const left = K.col(name, said2 ? topic : null); left.classList.add('sx-flush', 'mw-head-left');
    const acts = K.el('div', 'sui-screen-nav-right');
    /* The acts (C · Focus): quiet verbs with their icons — a room's PING · PEOPLE N · MORE; a person's MAP · PROFILE ·
       MORE. MORE holds the rest (MUTE, RUN THIS ROOM, CHALLENGE). PEOPLE / PROFILE opens the slide-over. */
    const more = [];
    if (pid && PLAYER.test(pid)) {
      const card = (hub.refs.get(pid) || {}).card;
      more.push({ key: 'challenge', icon: 'smart-weapon', label: 'CHALLENGE', aria: 'Challenge ' + K.up(M.nameOf((card && card.title) || said, pid)), act: () => S.challengePlayer(pid).catch(e => put(f.talk.fit, K.failed(e))) });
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
      /* MUTE is a switch in MORE: while muted the row says UNMUTE and the topic says MUTED. */
      if (!room.invited) more.push({ key: 'mute', icon: 'signal-jam', label: room.muted ? 'UNMUTE' : 'MUTE', aria: room.muted ? 'Muted' : 'Mute', pressed: !!room.muted, act: async () => {
        try { const x = await S.commsMute({ network: hub.net, roomId: room.room_id, before: !!room.muted, muted: !room.muted }); room.muted = x.muted; paintHead(f, room, target); paintList(f); }
        catch (e) { put(f.talk.fit, K.failed(e)); } } });
      more.push({ key: 'manage', icon: 'menu', label: 'RUN THIS ROOM', aria: 'Run this room', act: () => f.ctx.go(M.roomHash(room, 'manage')) });
    }
    /* PEOPLE · N (one count for the room: who is here once known, else its members) / PROFILE: the slide-over. */
    if (pid || (room && room.joined)) {
      const n = !pid && room ? (st.hereN.get(room.room_id) != null ? st.hereN.get(room.room_id) : Number(room.members) > 0 ? Number(room.members) : null) : null;
      const fold = navAct(pid ? 'member' : 'member', (f.ctxOpen ? 'Hide ' : 'Show ') + (pid ? 'their profile' : 'who is here and what is live'), () => { f.ctxOpen = !f.ctxOpen; layoutOf(f); paintHead(f, room, target); if (f.ctxOpen) paintContext(f, st.view ? st.view.room() : room, target, st.view); }, pid ? 'PROFILE' : 'PEOPLE');
      if (n != null) { const c = K.el('span', 'sui-text-tiny mw-act-n', K.num(n)); c.dataset.count = String(n); put(fold, c); }
      fold.classList.add('mw-act-fold'); fold.setAttribute('aria-pressed', String(!!f.ctxOpen)); put(acts, fold);
      fold.dataset.base = fold.title;
      if (pid) fold.dataset.foldPerson = '1';
    }
    if (more.length) {
      const m = navAct('menu', 'More for ' + said, () => moreMenu(m, more), 'MORE');
      m.classList.add('mw-more'); m.setAttribute('aria-haspopup', 'menu'); m.setAttribute('aria-expanded', 'false');
      if (room && room.muted) m.dataset.muted = '1';
      put(acts, m);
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
  /* H5 (r3 W2): on a small window the column folds behind the head's toggle, which is named for what it opens: NOW with
     its count in yellow (our trouble) while something needs you there, else PEOPLE. Prior art: Discord's member-list
     toggle and Slack's Activity badge — the toggle carries the count, the column stays one press away. */
  /* (C · Focus) What is live is pinned in the log (the raid on you) and listed in the slide-over: the PEOPLE act keeps
     its word and its count; it only notes how many live things the slide-over lists (data-live), for its title. */
  function foldCount(fold, n) {
    fold = fold || document.querySelector('.mw-head .mw-act-fold');
    if (!fold || fold.dataset.foldPerson === '1') return;
    const base = fold.dataset.base || fold.title;
    if (!n) { delete fold.dataset.live; fold.title = base; fold.setAttribute('aria-label', base); return; }
    fold.dataset.live = String(n); fold.title = base + ' · ' + n + ' LIVE'; fold.setAttribute('aria-label', fold.title);
  }
  /* The live raids a channel's NOW lists: ours, on us, and on this room's members. */
  function nowRows(raids, room) {
    const members = room ? st.members.get(room.room_id) : null, mates = new Set(((members && members.list) || []).filter(m => !m.is_self).map(m => m.player_id).filter(Boolean));
    return (raids || []).filter(r => r && r.live && /^2-\d{1,9}$/.test(r.planet_id || '') && (r.our_side !== 'none' || mates.has(r.defender)));
  }
  /* ── NOW (chat r3 A1 + W2): what the room is about right now ───────────────────────────────────────────────────
     A guild channel's column beside the talk (Discord's member list beside a raid tracker; EVE's fleet panel): one
     compact row per thing happening — art · name, the verb and the menu door at its right; one reading under it. Three
     rows, then "+N MORE" opens the rest in place, so PINNED and HERE stay on screen. Every row has a source the app
     already holds, most urgent first:
       a raid on you (RESPOND) · a rally (ANSWER / CLAIM / RAID: the timeline's own acts) · a raid on a guild-mate (VIEW)
       · a guild-mate's power ask (ADD POWER) · a Cluster call in this room (CONTRIBUTE) · your own raid (VIEW) · Sector
       Blitz while one runs (STANDINGS).
     One fight is one row (H1): a rally carries the raid it answers and your raid on its target. Every row is ChatCards'
     side row (one anatomy, one verb width, ☰ on all). Absent when empty; never in a direct conversation (H4). */
  const NOW_SHOW = 3, NOW_TTL = 30000;
  function readCalls() {
    const gid = (hub.me && /^0-\d{1,9}$/.test(hub.me.guild_id || '') ? hub.me.guild_id : String(hub.key || '').split('#')[0]) || '';
    if (st.calls && st.calls.gid === gid && Date.now() - st.calls.at < NOW_TTL) return st.calls.p;
    const quiet = p => Promise.resolve().then(p).catch(() => null);
    const p = Promise.all([
      /^0-\d{1,9}$/.test(gid) && S.guildCommand ? quiet(() => S.guildCommand(gid)) : null,
      S.powerAskState ? quiet(() => S.powerAskState()) : null,
      S.contest ? quiet(() => S.contest()).then(c => {
        const run = c && c.running; if (!run || !/^\d+$/.test(String(run.contest_id || '')) || !S.influence) return null;
        return quiet(() => S.influence('contests/' + run.contest_id + '/guilds', { limit: 1000, scored_only: 0 })).then(g => {
          const rows = (g && Array.isArray(g.data) ? g.data : []), mine = rows.find(x => x && x.guild_id === gid);
          return mine ? { id: run.contest_id, rank: Number(mine.rank) || null, points: Number(mine.points) || 0, of: rows.length } : null;
        });
      }) : null,
    ]).then(([cmd, asks, contest]) => ({ cmd: cmd && (!cmd.guild || cmd.guild === gid) ? cmd : null, asks: (asks && Array.isArray(asks.answerable) ? asks.answerable : []), contest }));
    st.calls = { gid, at: Date.now(), p };
    return p;
  }
  /* Where a raid stands, from its chain status (RaidStatus): said where the status says more than "it runs". */
  const STAGE = { requested: 'REQUESTED', initiated: 'STARTING', shieldsVulnerable: 'SHIELD DOWN' };
  /* A planet by its name: the map's, else its room's name less its chain id ("ASHFALL", not "ASHFALL 2-8812"). */
  const noId = t => { const n = String(t || '').replace(/\s+\d{1,2}-\d{1,9}$/, '').trim(); return /^(planet|fleet|player|struct)$/i.test(n) ? String(t || '').trim() : n; };
  const placeOf = id => { const named = K.placeText(id), roomOf = named === id ? hub.rooms.find(x => M.aboutOf(x) === id) : null; return K.up(named !== id ? noId(named) || named : roomOf && noId(M.roomName(roomOf)) ? noId(M.roomName(roomOf)) : 'PLANET ' + id); };
  function raidRow(cards, r) {
    const ours = r.our_side === 'attacker', onUs = r.our_side === 'defender' || r.our_side === 'both';
    const place = placeOf(r.planet_id);
    /* (One name for one raid, in every room: a raid on a guild-mate is RAID ON GUILD wherever it is read.) */
    /* (C · Focus: one raid, one name everywhere — RAID ON <PLANET>.) */
    const stance = ours ? 'YOUR RAID' : 'RAID ON ' + place;
    const attacker = !ours && PLAYER.test(r.attacker || '') ? r.attacker : '', who = attacker ? K.up(M.nameOf(((hub.refs.get(attacker) || {}).card || {}).title || attacker, attacker)) : '';
    /* The stage where the chain says one (M8), else how long it has stood ("3 MIN AGO", never a bare "3 MIN"). */
    const stage = STAGE[r.status] || '', age = r.updated_ms ? K.ago(Number(r.updated_ms)) + ' AGO' : '';
    const roomOf = hub.rooms.find(x => M.aboutOf(x) === r.planet_id && x.joined);
    /* H3: ours teal; a raid on you or a guild-mate is our trouble (yellow) — red is only the rival's own name. */
    const n = cards.side.row({ key: 'raid:' + r.planet_id, kind: 'raid', icon: 'raid', side: ours ? 'ours' : 'warn', art: stance, name: ours ? place : stance, tone: ours && M.rival(r.defender) ? 'destructive' : ours ? null : 'warning',
      read: [ours ? [stance, 'primary'] : null, stage ? [stage, 'hint'] : age && !who ? [age, 'hint'] : null, who ? ['BY ' + who, 'destructive'] : null],
      /* A raid on a planet of yours leads to RESPOND (the Raids page's acts), as its room's head does; any other to the map. */
      verb: onUs ? ['RESPOND', () => Shell.go('#armada/raids/planet/' + enc(r.planet_id)), 'Respond to the raid on ' + place] : ['VIEW', () => Shell.map(r.planet_id), 'View the raid on ' + place],
      menu: [['VIEW ON MAP', () => Shell.map(r.planet_id)], roomOf ? ['OPEN ITS ROOM', () => f0().ctx.go(M.roomHash(roomOf))] : null, attacker && attacker !== M.mineId() ? ['MESSAGE ' + who, () => Shell.go('#comms/dm/' + enc(attacker))] : null, ['OPEN ' + place, () => Shell.dossier(r.planet_id)]].filter(Boolean) });
    n.dataset.raid = r.planet_id; n.dataset.side = ours ? 'ours' : 'theirs'; if (onUs) n.dataset.respond = r.planet_id;
    const nm = n.querySelector('.cc-name'); if (nm) nm.title = (place.includes(r.planet_id) ? place : place + ' \u00b7 ' + r.planet_id) + (age ? ' \u00b7 ' + age : '');
    return n;
  }
  let fNow = null;
  const f0 = () => fNow;
  function now(room, pid, done) {
    const sec = K.sec('NOW', K.loading('READING')); sec.dataset.now = '1'; sec.hidden = true;
    const guildRoom = !pid && !!room && (room.section === 'local' || room.room_id === hub.rally);
    const view = st.view, cards = view && view.cards ? view.cards() : null;
    const finish = (n, node) => { if (room && !pid) st.nowN.set(room.room_id, n); if (!pid) foldCount(null, n); if (done) done(node); };
    if (pid || !cards || !cards.side) { sec.remove(); finish(0, null); return sec; }
    Promise.all([readRaids(), guildRoom ? readCalls() : null]).then(([raids, calls]) => {
      if (!done && !sec.isConnected && !sec.parentNode) return;
      const rows = nowRows(raids, room);
      /* (The places by name and the raiders by name, read once each, before the rows are drawn.) */
      const raiders = [...new Set(rows.map(r => r.attacker).filter(p => PLAYER.test(p || '') && p !== M.mineId()))];
      return Promise.all([K.places.need(rows.map(r => r.planet_id)).catch(() => {}), raiders.length && M.refsFor ? M.refsFor(raiders).catch(() => {}) : null]).then(() => {
        const items = [], me = M.mineId();
        const rallies = calls && calls.cmd && Array.isArray(calls.cmd.rallies) ? calls.cmd.rallies.filter(r => r && !r.closed && r.rally && String(r.event_id || '').startsWith('$')) : [];
        /* H1: a raid the rally answers is the rally's row; your raid on the rally's target is said on it. */
        const defended = new Set(rallies.map(r => r.rally.raid && r.rally.raid.planet).filter(Boolean)), homes = new Set(rallies.map(r => r.rally.home).filter(Boolean));
        for (const r of rows) {
          /* (A raid on YOU keeps its own row: its RESPOND is yours alone.) */
          if (defended.has(r.planet_id) && r.our_side === 'none') continue;
          if (homes.has(r.planet_id) && r.our_side === 'attacker') continue;
          const onUs = r.our_side === 'defender' || r.our_side === 'both';
          /* (The raid on you is pinned at the top of the log: the slide-over lists the rest of what is live.) */
          if (onUs && guildRoom) continue;
          items.push({ rank: onUs ? 0 : r.our_side === 'attacker' ? 5 : 2, at: Number(r.updated_ms) || 0, urgent: r.our_side !== 'attacker', node: () => raidRow(cards, r), kind: 'raid' });
        }
        for (const r of rallies) {
          const yours = rows.some(x => x.our_side === 'attacker' && x.planet_id === r.rally.home);
          const m = { event_id: r.event_id, room_id: r.room_id, ping: r.rally, sender: '@' + (r.poster || '') + ':', sender_name: r.poster_name || r.poster || '', player_id: r.poster, ts: Number(r.at_ms) || 0, self: r.poster === me, yourRaid: yours };
          items.push({ rank: 1, at: m.ts, urgent: true, node: () => cards.side.rally(m), kind: 'rally' });
        }
        for (const a of (calls && calls.asks) || []) {
          if (!a || !String(a.event_id || '').startsWith('$') || a.player_id === me) continue;
          const m = { event_id: a.event_id, power_ask: { kind: 'ask', player: a.player_id, station: a.substation_id, need_mw: a.need_mw, short_mw: a.short_mw }, sender: '@' + a.player_id + ':', sender_name: a.name || a.player_id, player_id: a.player_id, ts: Number(a.at_ms) || 0 };
          items.push({ rank: 3, at: m.ts, urgent: true, node: () => cards.side.ask(m), kind: 'power_ask' });
        }
        /* A Cluster call in this room, from the last hour, nobody has finished (its row says whether it still runs). */
        const msgs = guildRoom && view.msgs ? view.msgs() : [];
        for (const m of msgs) {
          if (!m || !m.work || m.work.kind !== 'offer' || m.self || !String(m.event_id || '').startsWith('$') || Date.now() - Number(m.ts) > 3600000) continue;
          const w = m.work, fin = msgs.some(x => x && x.work && x.work.kind === 'done' && x.work.object === w.object && x.work.task === w.task && Number(x.work.block_start) === Number(w.block_start));
          if (!fin) items.push({ rank: 4, at: Number(m.ts) || 0, urgent: true, node: () => cards.side.work(m), kind: 'cluster' });
        }
        if (calls && calls.contest) {
          const c = calls.contest;
          items.push({ rank: 6, at: 0, kind: 'contest', node: () => cards.side.row({ key: 'blitz:' + c.id, kind: 'contest', icon: 'guild', side: c.rank === 1 ? 'ours' : '', art: 'Sector Blitz', name: 'SECTOR BLITZ',
            read: [c.rank ? ['RANK ' + c.rank + (c.of ? ' OF ' + c.of : ''), c.rank === 1 ? 'primary' : null] : null, [K.num(c.points) + ' POINTS', 'hint']], verb: ['OPEN · STANDINGS', () => Shell.go('#lab/stats/contest'), 'Sector Blitz standings'],
            menu: [['STANDINGS', () => Shell.go('#lab/stats/contest')]] }) });
        }
        items.sort((a, b) => (a.rank - b.rank) || (b.at - a.at));
        const nodes = [];
        for (const it of items) { try { const n = it.node(); if (n) { if (it.kind) n.dataset.now = it.kind; n.classList.add('mw-nowrow'); nodes.push(n); } } catch (e) { /* a row that cannot be drawn is left out */ } }
        const urgent = items.filter(i => i.urgent).length;
        if (!nodes.length) { sec.remove(); finish(0, null); return; }
        /* Three on show; the rest a press away, opened in place (and kept open for this room while the window lives). */
        const open = st.nowOpen.has(room.room_id), more = nodes.length - NOW_SHOW;
        nodes.forEach((n, i) => { if (i >= NOW_SHOW && !open) n.hidden = true; });
        const kids = nodes.slice();
        if (more > 0) {
          const l = K.link(open ? 'FEWER' : '+' + more + ' MORE', () => { if (st.nowOpen.has(room.room_id)) st.nowOpen.delete(room.room_id); else st.nowOpen.add(room.room_id); const on = st.nowOpen.has(room.room_id); nodes.forEach((n, i) => { if (i >= NOW_SHOW) n.hidden = !on; }); l.textContent = on ? 'FEWER' : '+' + more + ' MORE'; l.setAttribute('aria-expanded', String(on)); });
          l.classList.add('mw-now-more'); l.setAttribute('aria-expanded', String(open)); l.dataset.more = String(more);
          kids.push(css(K.tight(l), { minHeight: '16px' }));
        }
        fill(sec.lastChild, ...kids); sec.hidden = false;
        evenVerbs(sec);
        finish(urgent, sec);
      });
    }).catch(() => { sec.remove(); finish(0, null); });
    return sec;
  }
  /* H2: one verb width down the column (the widest verb's), as the log's chips keep one slot. */
  function evenVerbs(sec) {
    const run = () => {
      const slots = [...sec.querySelectorAll('.cc-now .cc-slot')];
      for (const s of slots) s.style.width = '';
      let w = 0;
      for (const s of slots) { const v = s.querySelector('.cc-side-verb, .cc-verb'); if (v && v.offsetWidth) w = Math.max(w, v.offsetWidth); }
      if (w) for (const s of slots) s.style.width = w + 'px';
    };
    setTimeout(run, 0); setTimeout(run, 300);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(run).catch(() => {});
  }
  /* ── BETWEEN YOU (chat r3 A2): the record with this player where the app has it ──────────────────────────────
     The raids between you (mcp_raids: live and finished, by attacker and defender) and the attacks the war lists
     count (a grudge's attacks on yours): how often they hit you, how often you hit them, the last battle and its
     VIEW. Absent when there is nothing. */
  const OUTCOME = { attackerDefeated: 'defender', attackerRetreated: 'defender', raidSuccessful: 'attacker' };
  function between(pid) {
    const sec = K.sec('BETWEEN YOU', K.loading('READING')); sec.dataset.between = '1'; sec.hidden = true;
    Promise.all([readRaids(), M.readRivals ? M.readRivals().catch(() => null) : null]).then(([raids]) => {
      if (!sec.isConnected && !sec.parentNode) return;
      const me = M.mineId();
      const onMe = r => r.defender === me || r.our_side === 'defender' || r.our_side === 'both', byMe = r => r.attacker === me || r.our_side === 'attacker';
      const all = (raids || []).filter(r => r && /^2-\d{1,9}$/.test(r.planet_id || '') && ((r.attacker === pid && onMe(r)) || (r.defender === pid && byMe(r))));
      const theirs = all.filter(r => r.attacker === pid).length, mine = all.filter(r => r.defender === pid).length, hits = Math.max(M.hitsBy ? M.hitsBy(pid) : 0, theirs);
      const out = [];
      const count = (label, n, tone, key) => { const l = css(K.tight(K.L(label, 'hint'), K.sp(), K.L(K.num(n) + (n === 1 ? ' TIME' : ' TIMES'), tone)), { flexWrap: 'wrap', columnGap: 'var(--spacing-sm)' }); l.firstChild.style.flex = 'none'; l.dataset[key] = String(n); return l; };
      if (hits) out.push(count('HIT YOU', hits, 'destructive', 'hit'));
      if (mine) out.push(count('YOU HIT', mine, 'primary', 'youHit'));
      const last = all.slice().sort((a, b) => (Number(b.updated_ms) || 0) - (Number(a.updated_ms) || 0))[0];
      if (last) {
        const theyAttacked = last.attacker === pid, winner = OUTCOME[last.status];
        /* WON teal (you won), LOST yellow (our own trouble), RAIDING while it runs; any other end said as the chain says it. */
        const won = winner ? (winner === 'attacker') === !theyAttacked : null;
        const word = last.live ? (theyAttacked ? 'RAIDING YOU' : 'YOUR RAID') : won == null ? (last.status === 'demilitarized' ? 'VOIDED' : K.up(String(last.status || 'ENDED'))) : won ? 'WON' : 'LOST';
        const tone = last.live ? (theyAttacked ? 'warning' : 'primary') : won == null ? 'hint' : won ? 'primary' : 'warning';
        const place = placeOf(last.planet_id);
        const ore = Number(last.seized_ore) > 0 && window.StructsUnits && window.StructsUnits.fmtOre ? window.StructsUnits.fmtOre(Number(last.seized_ore)) + ' ORE' : '';
        /* (One raid, one name everywhere: RAID ON <PLANET>.) */
        const name = M.wrap1('RAID ON ' + place, last.live && theyAttacked ? 'warning' : null); name.classList.add('mw-place'); name.title = place.includes(last.planet_id) ? place : place + ' \u00b7 ' + last.planet_id;
        /* (H4) A raid of theirs on you, live: its act is RESPOND (the Raids page), said here once. */
        const respond = !!last.live && theyAttacked, go = respond ? K.link('RESPOND', () => Shell.go('#armada/raids/planet/' + enc(last.planet_id))) : K.link('VIEW', () => Shell.map(last.planet_id));
        go.setAttribute('aria-label', (respond ? 'Respond to the raid on ' : 'View the raid on ') + place);
        /* Two lines (Chat-DirC-RivalDM): LAST … how long ago; then the raid by its name, its outcome in its colour, the haul, its act. */
        /* (Its act rides on the LAST line, so the raid and its outcome keep one line of their own.) */
        const head = K.tight(K.L('LAST', 'hint'), last.updated_ms ? K.el('span', 'sui-text-tiny mw-age', K.ago(Number(last.updated_ms)) + ' AGO') : null, K.sp(), go);
        /* (The outcome in META, in its colour: the raid's name and its outcome keep one line in the slide-over.) */
        const said = K.tight(name, K.el('span', 'sui-text-tiny mw-verb sui-text-' + tone, word), ore ? K.el('span', 'sui-text-tiny mw-hint', ore) : null);
        said.classList.add('mw-now-said', 'mw-last-said');
        const row = css(K.col(head, said), { gap: '0', alignSelf: 'stretch' });
        if (respond) row.dataset.respond = last.planet_id;
        row.dataset.last = last.planet_id; row.dataset.outcome = word;
        row.firstChild.classList.add('sx-flush');
        out.push(row);
      }
      if (!out.length) { sec.remove(); return; }
      fill(sec.lastChild, ...out); sec.hidden = false;
    }).catch(() => sec.remove());
    return sec;
  }
  /* A rival's one act (Chat-DirC-RivalDM): their home planet as its chip (its reading and its verb are the chip's own:
     the planet's card from matrix_refs). Absent for anyone else, and until their card names a planet. */
  function homeOf(pid, view) {
    if (!M.rival(pid) || !view || !view.cards) return null;
    const card = (hub.refs.get(pid) || {}).card, planet = card && /^2-\d{1,9}$/.test(card.planet_id || '') ? card.planet_id : '';
    if (!planet) return null;
    const box = K.col(); box.dataset.home = planet; box.classList.add('mw-home');
    /* Chat-DirC-RivalDM: one tinted row with the rival's red bar — the planet by name; HOME · its shield; RAID while its
       shield is down (the raid ticket says the rest), else VIEW on the map. */
    const draw = () => {
      const pc = (hub.refs.get(planet) || {}).card; if (!pc) return;
      const shield = Number(pc.shield), down = Number.isFinite(shield) && shield <= 0;
      const words = K.col(K.L(placeOf(planet), 'destructive'), K.tight(K.el('span', 'sui-text-tiny mw-hint', 'HOME'), Number.isFinite(shield) ? K.el('span', 'sui-text-tiny ' + (down ? 'sui-text-warning' : 'mw-hint'), '\u00b7 ' + (down ? 'SHIELD DOWN' : 'SHIELD ' + K.num(shield))) : null));
      words.classList.add('mw-home-words');
      const go = down && window.ObjPages && window.ObjPages.raidTicket ? K.link('RAID', () => window.ObjPages.raidTicket(null, planet)) : K.link('VIEW', () => Shell.map(planet));
      go.dataset.act = down ? 'raid' : 'view'; go.setAttribute('aria-label', (down ? 'Raid ' : 'View ') + placeOf(planet));
      const row = K.el('div', 'mw-tint mw-riv mw-homechip'), art = K.el('span', 'mw-home-art'); put(art, K.ic('planet', 'sm', 'accent-destructive'));
      put(row, art, words, go); row.title = placeOf(planet) + ' · ' + planet;
      fill(box, row);
    };
    draw();
    if (!(hub.refs.get(planet) || {}).card && M.refsFor) M.refsFor([planet]).then(draw).catch(() => {});
    return box;
  }
  /* mIRC's nick list, by the room's own ranks: owners (@), moderators (+), then members; a dot for who is here. */
  function people(f, room) {
    const sec = K.sec('HERE', K.loading('READING')); sec.dataset.people = '1';
    const guild = hub.key;
    const memo = st.members.get(room.room_id) || {};
    /* (Who they are is learned too — their faces by name, for a rally's answers and the pinned raid's defenders.) */
    if (!memo.read) { memo.read = S.commsMembers(guild, room.room_id).then(r => { memo.list = (r && r.members) || []; if (M.learnAll) M.learnAll(memo.list); return memo.list; }, e => { memo.read = null; throw e; }); st.members.set(room.room_id, memo); }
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
      const rank = m => (!lv ? 0 : power(m) >= 100 ? 2 : power(m) >= 50 ? 1 : 0);
      const nick = m => {
        const pid = m.player_id || null, r = rank(m), away = !!m.presence && m.presence.state === 'unavailable', off = hub.known && !here(m), them = M.rival(pid);
        const prefix = r === 2 ? '@' : r === 1 ? '+' : '';
        /* Their side's colour (the one rule: a rival red, a guild-mate teal, you the accent, anyone else plain); presence is the dot and AWAY. */
        const t = m.is_self ? 'primary' : M.sideTone(pid, m.tag);
        const said = prefix + K.up(m.is_self ? M.nameOf(m.name, pid, true) : M.nameOf(m.name, pid));
        /* A name opens the person's menu (M10); your own too (PROFILE · PLANET · FLEET). */
        const name = !PLAYER.test(pid || '') ? M.wrap1(said, t) : (a => { a.classList.remove('el'); a.classList.add('ms-wrap'); if (a.firstChild && a.firstChild.classList) { a.firstChild.classList.add('ms-wrap'); if (prefix) { a.firstChild.textContent = said; if (M.whole) M.whole(a.firstChild); } } return a; })(M.who(m.name, pid, t, !!m.is_self));
        name.classList.add('mw-name');
        const tail = m.is_self ? 'YOU' : away ? 'AWAY' : '';
        /* (M3) One stop per person: the name; the face beside it is the same door, out of the tab order. */
        const fc = M.face(pid, m.pfp_attrs, 16, m.name); if (fc.tagName === 'A') { fc.tabIndex = -1; fc.setAttribute('aria-hidden', 'true'); }
        const n = css(K.tight(hub.known ? K.dot(here(m) ? (away ? 'away' : 'here') : 'off') : null, fc, name, tail ? K.el('span', 'sui-text-tiny mw-hint', tail) : null), { gap: 'var(--spacing-xs)', minHeight: '16px', alignItems: 'flex-start' });
        /* A long name steps down a size and stays beside its face (never broken at its hyphen: r3 B2). */
        /* A name that does not fit beside its face steps down a size, then gives up its YOU / AWAY word (kept on the
           row's title) before it would break: measured after layout (ChatCards.fitDown), never by its letter count. */
        n.classList.add('mw-nick'); n.dataset.nick = pid || ''; if (tail) n.title = said + ' · ' + tail;
        /* (A long name is cut with …, whole on the row's title and in its menu: it never steps down a size.) */
        n.title = said + (tail ? ' · ' + tail : '');
        if (them) n.dataset.rival = '1'; if (r) n.dataset.rank = r === 2 ? 'owner' : 'moderator';
        return n;
      };
      /* HERE (chat r3 A1): everyone online, owners and moderators first (@ and +), then how many are away, then ALL. With
         nobody's presence known, the members as the room lists them. */
      const body = [];
      const away = hub.known ? all.filter(m => here(m) && m.presence.state === 'unavailable' && !m.is_self) : [];
      const online = hub.known ? all.filter(m => (here(m) && m.presence.state !== 'unavailable') || m.is_self) : all;
      const order = list => list.slice().sort((a, b) => (rank(b) - rank(a)) || ((b.is_self ? 1 : 0) - (a.is_self ? 1 : 0)) || String(a.name || '').localeCompare(String(b.name || '')));
      /* (M1) HERE is who is online — the away are one count under them — and the head says the same number. */
      sec.firstChild.textContent = hub.known ? 'HERE · ' + K.num(online.length) : 'MEMBERS · ' + K.num(total);
      const shown = order(online).slice(0, 12);
      body.push(...shown.map(nick));
      /* (M2) More online than are listed: said, and a press away (the room's members). */
      if (online.length > shown.length) { const more = K.link('+' + K.num(online.length - shown.length) + ' MORE', () => f.ctx.go(M.roomHash(room, 'manage'))); more.dataset.more = String(online.length - shown.length); body.push(css(K.tight(more), { minHeight: '16px' })); }
      if (away.length) { const a = K.L(K.num(away.length) + ' AWAY', 'hint'); a.classList.add('mw-away'); a.dataset.away = String(away.length); a.title = order(away).slice(0, 20).map(m => K.up(M.nameOf(m.name, m.player_id))).join(', '); body.push(css(K.tight(K.dot('away'), a), { gap: 'var(--spacing-xs)', minHeight: '16px' })); }
      if (!all.length) body.push(K.empty('NOBODY HERE'));
      const allLink = K.link('ALL ' + K.num(total), () => f.ctx.go(M.roomHash(room, 'manage'))); allLink.dataset.all = String(total);
      body.push(css(K.tight(allLink), { minHeight: '16px' }));
      /* The head says how many are here ("· 4 HERE"): drawn again once the count is known. */
      const hereN = hub.known ? online.length : null;
      if (st.hereN.get(room.room_id) !== hereN) { st.hereN.set(room.room_id, hereN); if (f.head && st.room && st.room.room_id === room.room_id) paintHead(f, f.head[0], f.head[1]); paintList(f); if (f.ctxOpen) layerHead(f, room, null); }
      fill(sec.lastChild, ...body);
      if (f.paintNow) f.paintNow();
      paintPin(f);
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
      const paint = () => { const m = list[i]; fill(sec.lastChild, ...(m ? [K.T(K.gramsIn(String(m.body || ''), { exact: true }).slice(0, 160)), M.line(M.el1(K.up(m.self ? 'YOU' : M.nameOf(m.sender_name || '', m.player_id)), 'hint'), K.sp(), list.length > 1 ? K.link((i + 1) + ' / ' + list.length, () => { i = (i + list.length - 1) % list.length; paint(); }) : null, (g => { g.setAttribute('aria-label', 'Go to ' + (m.self ? 'your' : K.up(M.nameOf(m.sender_name || '', m.player_id)) + '\'s') + ' pinned message'); return g; })(K.link('GO', () => f.ctx.go(M.roomHash(room, 'event/' + enc(m.event_id))))))] : [K.empty('NOTHING PINNED')])); };
      paint();
    }).catch(e => fill(sec.lastChild, K.failed(e)));
    return sec;
  }
  /* NOW drawn again in place (a channel's; a person's is part of their column): the new box replaces the old once read,
     so the column never empties while it reads. Also once a minute while the window is open. */
  function nowSoon(f, ms) {
    clearTimeout(f.nowTimer);
    f.nowTimer = setTimeout(() => {
      const room = st.room, side = f.side.fit;
      if (!room || !st.view || f.thread || !f.ctx.alive() || room.section === 'direct') return;
      now(room, null, sec => {
        if (!f.ctx.alive() || st.room !== room || f.thread) return;
        const old = side.querySelector('[data-now]');
        if (sec) { if (old) old.replaceWith(sec); else side.prepend(sec); } else if (old) old.remove();
      });
    }, ms == null ? 1200 : ms);
  }
  /* The slide-over's own head: what it is (PEOPLE · N, or a person's PROFILE, which opens their full profile) and ✕. */
  function closeOver(f) {
    if (!f.ctxOpen) return false;
    f.ctxOpen = false; layoutOf(f);
    if (f.head) paintHead(f, f.head[0], f.head[1]);
    const back = document.querySelector('.mw-head .mw-act-fold'); if (back && back.focus) back.focus();
    return true;
  }
  function layerHead(f, room, pid) {
    const top = f.side.top;
    if (f.thread) { top.hidden = true; top.replaceChildren(); return; }
    const n = !pid && room ? (st.hereN.get(room.room_id) != null ? st.hereN.get(room.room_id) : Number(room.members) > 0 ? Number(room.members) : null) : null;
    const title = pid ? K.link('PROFILE', () => Shell.dossier(pid)) : K.L('PEOPLE', 'hint');
    if (pid) { title.prepend(K.ic('link-out', 'sm', 'accent-secondary')); title.classList.add('mw-verb'); title.setAttribute('aria-label', 'Open the full profile'); }
    const row = K.tight(title, n != null ? K.el('span', 'sui-text-tiny mw-ter', K.num(n)) : null, K.sp(), M.iconBtn('close', pid ? 'Close the profile' : 'Close who is here', () => closeOver(f)));
    row.classList.add('mw-layer-head');
    top.hidden = false; fill(top, row);
  }
  function paintContext(f, room, target, view) {
    const side = f.side.fit;
    const pid = target.playerId || (room && room.section === 'direct' && room.player_id) || null;
    layerHead(f, room, pid);
    if (pid) {
      /* (H4: no NOW in a direct conversation — the person, their acts, then what is between you.) */
      M.sideColumn(f.ctx, side, room, target, view, null, () => [between(pid), homeOf(pid, view)]);
      return;
    }
    side.replaceChildren();
    if (!room || !room.joined) return;
    /* NOW, what is pinned, who is here (chat r3 A1: the situation first). */
    /* (The topic is the head's: said once, there.) */
    const draw = () => { const n = now(room, null), p = pins(f, room); side.replaceChildren(n); if (p) put(side, p); put(side, people(f, room)); };
    f.paintNow = () => { const old = side.querySelector('[data-now]'), n = now(room, null); if (old) old.replaceWith(n); else side.prepend(n); f.paintNow = null; };
    draw();
  }

  /* ── THE LIVE RAID, pinned at the top of the log (C · Focus) ────────────────────────────────────────────────────
     While a raid is on you it is pinned in EVERY room and direct conversation; a raid on a guild-mate in the guild's own
     rooms. One raid, one name everywhere: RAID ON <PLANET>. Its parts, each from what the app reads:
       RAID ON <PLANET> · its stage (mcp_raids status) · the clock (mcp_raid_race: their proof at their rate) · RESPOND
       (yours; the Raids page) or DEFEND (a mate's) · the fold;
       the two sides face to face: the raider and his fleet (mcp_raid_state's snapshot) · who defends (the rally's
       DEFENDING answers);
       the rally: how many answered, the counter-raid on their home and who holds it, SEE RALLY / LAUNCH.
     It blinks when it first appears and plays the game's raid alert (raid.base_raided.alert) for a raid on you. */
  const pinFold = new Set(), pinOpen = new Set(), pinSeen = new Map();
  /* (Below 1500 wide the card starts folded to its one line, so the log keeps the height; the chevron opens it.) */
  const pinFolded = id => pinFold.has(id) || (window.innerWidth < 1500 && !pinOpen.has(id));
  st.race = new Map(); st.snap = new Map();
  function readFor(map, key, ttl, read) {
    const e = map.get(key); if (e && (e.p || Date.now() - e.at < ttl)) return e;
    const n = { at: e ? e.at : 0, v: e ? e.v : null, p: null };
    n.p = Promise.resolve().then(read).then(v => { n.v = v; }, () => {}).then(() => { n.at = Date.now(); n.p = null; });
    map.set(key, n); return n;
  }
  function pinRaid(room, raids, calls) {
    const live = (raids || []).filter(r => r && r.live && /^2-\d{1,9}$/.test(r.planet_id || '')), late = (a, b) => (Number(b.updated_ms) || 0) - (Number(a.updated_ms) || 0);
    const onUs = live.filter(r => r.our_side === 'defender' || r.our_side === 'both').sort(late)[0];
    if (onUs) return { r: onUs, mine: true };
    if (!room || room.section !== 'local') return null;
    const members = st.members.get(room.room_id), mates = new Set(((members && members.list) || []).filter(m => !m.is_self).map(m => m.player_id).filter(Boolean));
    const rallied = new Set(((calls && calls.cmd && calls.cmd.rallies) || []).filter(x => x && !x.closed && x.rally && x.rally.raid).map(x => x.rally.raid.planet));
    const mate = live.filter(r => r.our_side === 'none' && (mates.has(r.defender) || rallied.has(r.planet_id))).sort(late)[0];
    return mate ? { r: mate, mine: false } : null;
  }
  const clockText = secs => { const t = Math.max(0, Math.round(secs)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
  function fleetSaid(snap, raider) {
    const s = snap && snap.snapshot, hulls = s && Array.isArray(s.structs) ? s.structs.filter(x => x && x.category === 'fleet' && x.owner === raider && !x.destroyed) : [];
    if (!hulls.length) return '';
    const by = new Map(); for (const h of hulls) { const k = K.up(h.type_name || 'HULL'); by.set(k, (by.get(k) || 0) + 1); }
    const kinds = [...by].map(([k, n]) => n + ' ' + k + (n > 1 && !/S$/.test(k) ? 'S' : '')), ambits = [...new Set(hulls.map(h => K.up(h.ambit || '')).filter(Boolean))];
    return kinds.slice(0, 2).join(', ') + (ambits.length ? ' \u00b7 ' + ambits.join(', ') : '');
  }
  function paintPin(f) {
    const slot = f.pin; if (!slot) return;
    const room = st.room;
    Promise.all([readRaids(), room && room.section === 'local' ? readCalls() : null]).then(([raids, calls]) => {
      if (f.pin !== slot || !f.ctx.alive()) return;
      const pick = pinRaid(room, raids, calls);
      /* (The share slot follows: an old result waits while a raid is on you.) */
      if (st.view && st.view.share) st.view.share();
      if (!pick) { clearInterval(f.pinTick); delete slot.dataset.pin; return void paintPinned(f, slot, room); }
      const id = pick.r.planet_id;
      const race = readFor(st.race, id, 20000, () => (S.raidRace ? S.raidRace(id) : null)), snap = readFor(st.snap, id, 20000, () => (S.raidState ? S.raidState(id) : null));
      const draw = () => { if (f.pin === slot && f.ctx.alive()) drawPin(f, pick, calls, race, snap); };
      draw();
      Promise.all([race.p, snap.p, K.places && K.places.need ? K.places.need([id]).catch(() => {}) : null, PLAYER.test(pick.r.attacker || '') && M.refsFor ? M.refsFor([pick.r.attacker]).catch(() => {}) : null]).then(draw, draw);
    }).catch(() => {});
  }
  /* With nothing live, the room's newest pinned message stands in the slot (Chat-DirC-Quiet): PINNED · its words ·
     who · GO (matrix_pinned, read once per room and set of pins). */
  function paintPinned(f, slot, room) {
    if (!room || !room.joined || !(room.pinned || []).length) { slot.replaceChildren(); return; }
    const memo = st.members.get(room.room_id) || {}, key = room.pinned.join(' ');
    if (!memo.pins || memo.pinKey !== key) { memo.pinKey = key; memo.pins = S.commsPinned(hub.key, room.room_id).catch(e => { memo.pins = null; throw e; }); st.members.set(room.room_id, memo); }
    memo.pins.then(r => {
      if (f.pin !== slot || !f.ctx.alive() || slot.dataset.pin) return;
      const m = ((r && r.messages) || []).slice(-1)[0];
      if (!m) { slot.replaceChildren(); return; }
      const said = K.gramsIn(String(m.body || ''), { exact: true }), who = K.up(m.self ? (hub.selfName || M.speaker().name || 'YOU') : M.nameOf(m.sender_name || '', m.player_id));
      const go = K.link('GO', () => { if (st.view && st.view.goEvent && st.view.goEvent(m.event_id)) return; f.ctx.go(M.roomHash(room, 'event/' + enc(m.event_id))); });
      go.setAttribute('aria-label', 'Go to the pinned message');
      const words = K.el('span', 'sui-text-tiny sx-body-text mw-pinned-words', said); words.title = said;
      const line = K.el('div', 'mw-pinned'); line.dataset.pinned = m.event_id;
      put(line, K.el('span', 'mw-pinned-g', null), K.L('PINNED', 'hint'), words, K.el('span', 'sui-text-tiny mw-ter mw-pinned-who', who), K.sp(), go);
      line.firstChild.append(K.ic('attention', 'sm', 'text-hint'));
      fill(slot, line);
    }).catch(() => slot.replaceChildren());
  }
  function drawPin(f, pick, calls, race, snap) {
    const r = pick.r, id = r.planet_id, place = placeOf(id), raidName = 'RAID ON ' + place, folded = pinFolded(id);
    const attacker = PLAYER.test(r.attacker || '') ? r.attacker : '', who = attacker ? K.up(M.nameOf(((hub.refs.get(attacker) || {}).card || {}).title || M.nameFor(attacker) || attacker, attacker)) : '';
    const rally = ((calls && calls.cmd && calls.cmd.rallies) || []).find(x => x && !x.closed && x.rally && x.rally.raid && x.rally.raid.planet === id) || null;
    const card = K.el('div', 'mw-pin mw-tint mw-warn'); card.dataset.pin = id; card.dataset.side = pick.mine ? 'you' : 'mate'; card.setAttribute('role', 'alert'); card.setAttribute('aria-label', raidName);
    const top = K.el('div', 'mw-pin-top'), stage = STAGE[r.status] || '';
    /* ONE clock (ChatCards' shared ticker): the raider's proof estimate; with none, the stage alone says where it stands. */
    const est = race && race.v && race.v.est_seconds_at_their_rate != null && Number.isFinite(Number(race.v.est_seconds_at_their_rate)) ? Number(race.v.est_seconds_at_their_rate) : null;
    if (est != null && window.ChatCards && window.ChatCards.clockSet) window.ChatCards.clockSet(id, est, race.at);
    const clock = est != null && window.ChatCards && window.ChatCards.clockEl ? window.ChatCards.clockEl(id, 'sui-text-label sui-text-warning mw-pin-clock') : null;
    const name = K.L(raidName, 'warning'); name.classList.add('mw-pin-name');
    /* A raid on you: RESPOND (the Raids page). A guild-mate's: only its owner's fleet defends it (one visiting fleet; since
       v0.21 fleets alone defend), so the guild's acts are the rally's — the map stands here. */
    /* (Folded, RESPOND is its quiet lavender word: the one line keeps the raid, the raider and the clock.) */
    const respondBtn = folded ? (l, act) => K.link(l, act) : (l, act) => K.btn(l, 'secondary', act);
    const verbOf = pick.mine
      ? (b => { if (!folded) b.classList.add('mw-btn'); b.dataset.respond = id; b.setAttribute('aria-label', 'Respond to the ' + raidName.toLowerCase()); return b; })(respondBtn('RESPOND', () => { Shell.go('#armada/raids/planet/' + enc(id)); if (st.view && st.view.offer) st.view.offer({ key: 'respond:' + id, kind: 'defend', parts: [[K.up(M.speaker().name || 'YOU'), 'n', 'primary'], ['IS RESPONDING TO THE', 'v'], [raidName, 'o', 'warning']], text: 'is responding to the raid on ' + place }); }))
      : (l => { l.dataset.view = id; l.setAttribute('aria-label', 'View the raid on ' + place); return l; })(K.link('VIEW', () => Shell.map(id)));
    const fold = M.iconBtn(folded ? 'caret-down' : 'caret-up', folded ? 'Show the raid' : 'Fold the raid to one line', () => { if (pinFolded(id)) { pinFold.delete(id); pinOpen.add(id); } else { pinOpen.delete(id); pinFold.add(id); } drawPin(f, pick, calls, race, snap); placeOver(f); });
    fold.setAttribute('aria-expanded', String(!folded)); fold.classList.add('mw-pin-fold');
    /* Folded: RAID ON DOCKSIDE · KESTREL · 3:10 LEFT · RESPOND ▾ (the stage stands in for a missing clock). */
    const stageEl = stage && (!folded || !clock) ? K.el('span', 'sui-text-tiny mw-hint mw-pin-stage', '\u00b7 ' + stage) : null;
    put(top, folded ? null : K.ic('raid', 'sm', 'text-warning'), name, folded && who ? K.el('span', 'sui-text-tiny sui-text-destructive mw-pin-who', '\u00b7 ' + who) : null, stageEl, folded ? null : K.sp(), clock, verbOf, fold);
    if (folded) card.classList.add('mw-pin-folded');
    put(card, top);
    if (!folded) {
      const sides = K.el('div', 'mw-pin-sides'), fleet = fleetSaid(snap && snap.v, attacker);
      /* The defending side is the owner's own fleet: home or away (its card from matrix_refs). */
      const owner = pick.mine ? M.mineId() : r.defender, oc = owner && (hub.refs.get(owner) || {}).card, fid = oc && /^9-\d{1,9}$/.test(oc.fleet_id || '') ? oc.fleet_id : '';
      const fc = fid ? (hub.refs.get(fid) || {}).card : null;
      if (fid && !fc && M.refsFor && !fleetAsked.has(fid)) { fleetAsked.add(fid); M.refsFor([fid]).then(n => { if (n && f.pin && f.pin.dataset.pin === id) drawPin(f, pick, calls, race, snap); }).catch(() => {}); }
      const ownerSaid = pick.mine ? 'YOUR FLEET' : (oc ? K.up(M.nameOf(oc.title || owner, owner)) + '\'S FLEET' : '');
      const fleetState = fc ? (fc.away ? K.el('span', 'sui-text-tiny sui-text-warning', 'AWAY' + (fc.location ? ' \u00b7 ' + placeOf(fc.location) : '')) : K.el('span', 'sui-text-tiny mw-hint', 'HOME')) : null;
      put(sides, K.el('span', 'mw-pin-gut'), attacker ? M.pp(attacker, null, 16) : null, who ? K.L(who, 'destructive') : null, fleet ? K.el('span', 'sui-text-tiny mw-hint', fleet) : null, K.sp(),
        ownerSaid && fc ? put(K.el('span', 'mw-pin-def'), K.ic('fleet-tile', 'sm', pick.mine ? 'accent-primary' : 'text-hint'), K.L(ownerSaid, pick.mine ? 'primary' : null), fleetState) : null);
      put(card, sides);
      if (rally) {
        const home = rally.rally.home, hn = /^2-\d{1,9}$/.test(home || '') ? placeOf(home) : '', claim = rally.claim, yours = !!claim && claim.player === M.mineId();
        const n = rally.tally && Number.isFinite(Number(rally.tally.total)) ? Number(rally.tally.total) : null;
        const line = K.el('div', 'mw-pin-rally');
        const see = K.link('SEE RALLY', () => seeRally(rally.event_id, rally.room_id));
        see.dataset.seeRally = rally.event_id;
        /* LAUNCH is the sheet's own: the same guard (your planet under raid asks first), opened where the sheet is. */
        const launch = yours && hn ? K.link('LAUNCH', () => { seeRally(rally.event_id, rally.room_id); const s0 = document.querySelector('.mw-talk [data-rally="' + String(rally.event_id).replace(/["\\]/g, '') + '"]'), u0 = s0 && s0.closest('.cc-sheet-unit'); if (u0 && u0.ccLaunch) u0.ccLaunch(); }) : null;
        if (launch) launch.dataset.launch = home;
        put(line, K.el('span', 'mw-pin-gut'), K.el('span', 'sui-text-tiny mw-hint', 'RALLY' + (n != null ? ' \u00b7 ' + n + ' ANSWERED' : '') + (hn ? ' \u00b7 COUNTER-RAID ON' : '')), hn ? K.L(hn, 'destructive') : null,
          hn ? (yours ? K.L('YOURS', 'primary') : claim ? K.el('span', 'sui-text-tiny mw-hint', 'TAKEN BY ' + K.up(claim.name || '')) : K.el('span', 'sui-text-tiny mw-hint', 'OPEN')) : null, K.sp(), launch || see);
        put(card, line);
      }
    }
    /* (Drawn again while it still blinks — its reads landing, a fold — the blink carries on where it was, never restarts.) */
    if (!pinSeen.has(id)) { pinSeen.set(id, Date.now()); if (pick.mine && M.cue) M.cue('raid.base_raided.alert'); }
    const since = Date.now() - pinSeen.get(id);
    if (since < 1200) { card.classList.add('mw-blink'); if (since > 0) card.style.animationDelay = '-' + since + 'ms'; }
    f.pin.dataset.pin = id;
    fill(f.pin, card);
    /* (Folded and still too long: the raider's name gives way first, whole, rather than be cut to a letter.) */
    const fitFold = () => { if (folded && who && top.isConnected && top.clientWidth && (top.scrollWidth > top.clientWidth + 1 || name.scrollWidth > name.clientWidth + 1)) { const rn = top.querySelector(':scope > .sui-text-destructive'); if (rn) rn.remove(); name.title = raidName + ' · ' + who; } };
    fitFold();
    if (folded && who) { if (typeof requestAnimationFrame === 'function') requestAnimationFrame(fitFold); if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitFold).catch(() => {}); }
    placeOver(f);
  }
  const fleetAsked = new Set();
  /* SEE RALLY (the pinned raid's, NOW's): the slide-over closes and the log comes to the sheet; in another room, that room. */
  function seeRally(eventId, roomId) {
    const f = fNow; if (!f) return;
    if (f.ctxOpen) closeOver(f);
    if (st.room && roomId === st.room.room_id && st.view && st.view.goEvent && st.view.goEvent(eventId)) return;
    const rr = hub.rooms.find(x => x.room_id === roomId); if (rr) f.ctx.go(M.roomHash(rr, 'event/' + enc(eventId)));
  }
  /* The slide-over starts under the pinned raid, so its clock and RESPOND stay in sight. */
  function placeOver(f) {
    const panel = f && f.side && f.side.panel; if (!panel) return;
    const p = f.pin && f.pin.firstElementChild;
    if (!f.host.classList.contains('mw-over') || f.thread || !p || !p.getBoundingClientRect) { panel.style.top = ''; panel.style.maxHeight = ''; return; }
    const hr = f.host.getBoundingClientRect(), k = (f.host.offsetWidth && hr.width / f.host.offsetWidth) || 1, top = (p.getBoundingClientRect().bottom - hr.top) / k;
    if (!(top > 0)) { panel.style.top = ''; panel.style.maxHeight = ''; return; }
    panel.style.top = Math.round(top + 8) + 'px'; panel.style.maxHeight = 'calc(100% - ' + Math.round(top + 120) + 'px)';
  }
  /* Play lines the window knows (C · Focus): a rally's answers, drawn under the rally in its room — who defends, who
     hashes the counter-raid's proof, who claimed it (Guild command's rally rows: names, no times). */
  function paintPlays(f) {
    const room = st.room, view = st.view;
    if (!room || !view || !view.plays || room.section !== 'local') return;
    readCalls().then(calls => {
      if (st.view !== view || !f.ctx.alive()) return;
      const out = [], me = K.up(hub.selfName || M.speaker().name || '');
      for (const x of ((calls && calls.cmd && calls.cmd.rallies) || [])) {
        if (!x || x.closed || x.room_id !== room.room_id || !x.rally || !x.rally.raid) continue;
        const place = placeOf(x.rally.raid.planet), home = /^2-\d{1,9}$/.test(x.rally.home || '') ? placeOf(x.rally.home) : '', at = Number(x.at_ms) || 0, keys = (x.tally && x.tally.keys) || [];
        const names = k => ((keys.find(y => y && y.key === k) || {}).names || []);
        const tone = nm => (K.up(nm) === me ? 'primary' : null);
        let i = 0;
        const add = (play, parts) => out.push({ local: 'play', event_id: '~play:' + x.event_id + ':' + (++i), ts: at + i, play, parts });
        /* One line per kind of answer, its people named together, at the rally's time (the answers carry no time of their
           own: they answer that call). */
        const at0 = at ? M.hhmm(at) : '';
        const who = list => (list.length > 3 ? list.slice(0, 3).map(K.up).join(', ') + ' +' + (list.length - 3) : list.map(K.up).join(', '));
        const toneOf = list => (list.length === 1 ? tone(list[0]) : null);
        /* (No "defending" line: a planet holds one visiting fleet and only its owner's fleet defends. HASH is a pledge —
           WILL HASH — until someone holds the counter-raid; then the proof exists to hash.) */
        const hsh = names(':contributing:'), held = !!x.claim;
        if (home && hsh.length) add('hash', [[who(hsh), 'n', toneOf(hsh)], [held ? (hsh.length > 1 ? 'ARE HASHING THE PROOF ON' : 'IS HASHING THE PROOF ON') : 'WILL HASH THE PROOF ON', 'v'], [home, 'o', 'destructive'], [at0, 't']]);
        /* (Who claimed the counter-raid is said by the sheet's COUNTER row and the pinned raid; the claimer TELLs the room.) */
      }
      view.plays(out);
    }).catch(() => {});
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
    fNow = f;
    const tick = setInterval(() => { if (ctx.alive()) { nowSoon(f, 0); paintPin(f); paintPlays(f); } }, 60000); ctx.cleanup(() => { clearInterval(tick); clearTimeout(f.nowTimer); clearInterval(f.pinTick); });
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
      /* (C · Focus) A live raid on you comes first: the window opens on the guild's own room, its card pinned on top.
         The raids are read once before the first room is picked (kept a minute). */
      if (!st.raidsAt && S.raids && !f.raidAsked) {
        f.raidAsked = true; fill(f.talk.fit, M.skeleton(6, true));
        /* (Only while nothing else was asked for meanwhile: a route taken on boot wins.) */
        const at = location.hash, again = () => { if (ctx.alive() && location.hash === at && !st.view) talkTo(f, null, tail); };
        readRaids().then(again, again); return;
      }
      const onUs = (st.raids || []).some(r => r && r.live && (r.our_side === 'defender' || r.our_side === 'both'));
      /* (A raid on you wins whatever part of the list was picked; with nothing urgent a cold open lands in the guild's own
         room — a DM that named you keeps its @ on the rail and in the list.) */
      const guildHome = hub.rooms.find(r => r.room_id === hub.rally && r.joined && M.listed(r)) || null;
      const home = onUs ? guildHome : !st.scope ? guildHome : null;
      /* Messages opens where the Console's Messages opened (one that named you, unread, where a person spoke last, the
         guild's own room); a part of the list the player picked opens on its own best room. */
      const pick = home || (st.scope ? openingOf(joinedRooms().filter(r => scopeOf(r) === st.scope || (st.scope === 'guild' && r.section === 'direct'))) : null) || M.opening();
      if (!pick) { screen(f, c => put(c.host, K.empty('NO CONVERSATIONS YET'), K.tight(K.link('BROWSE', () => ctx.go('#comms/inbox/rooms')), K.link('NEW MESSAGE', () => ctx.go('#comms/inbox/new'))))); return; }
      opts = { roomId: pick.room_id };
    }
    f.talk.panel.classList.add('mw-fill');
    fill(f.talk.fit, M.skeleton(6, true));
    let draft = null;
    M.entering(opts).then(found => { draft = found.draft || null; return M.resolve(found); }).then(target => {
      if (!ctx.alive()) return;
      const room = target.room;
      /* (A direct conversation keeps the guild's channels in the list: DIRECT is in the guild's part too.) */
      st.room = room;
      const sc = room ? scopeOf(room) : target.playerId ? 'dm' : null;
      if (sc && !(sc === 'dm' && st.scope && st.scope !== 'dm')) st.scope = sc === 'dm' && !st.scope ? 'guild' : sc;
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
      /* The live raid's slot, pinned over the log (paintPin). */
      f.pin = K.el('div', 'mw-pinslot');
      fill(f.talk.fit, warn ? K.row(warn, K.sp(), K.btn('RECONNECT', 'secondary', () => ctx.go('#comms/identity/connection'))) : '', f.pin, view.node);
      paintPin(f); paintPlays(f);
      if (room && room.invited && !room.joined) view.node.prepend(M.invitation(ctx, room));
      paintContext(f, room, target, view);
      if (tail && tail[0] === 'thread' && tail[1]) openThread(null, tail[1]);
      else if (tail && tail[0] === 'event' && tail[2] === 'thread') openThread(null, tail[1]);
      if (st.draft) { view.draft(st.draft); st.draft = null; }
      view.focus();
      report();
      /* Who is a rival, and what is being raided, arrive after the room is drawn: the names and the head follow. */
      Promise.all([M.readRivals(), readRaids()]).then(() => { if (!ctx.alive() || st.view !== view) return; paintHead(f, view.room(), target); paintList(f); if (!threadView) paintContext(f, view.room(), target, view); paintPin(f); });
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
      /* NOW follows what the window already hears: a call in this room (a rally, a power ask, a Cluster call, a ping). */
      if (name === 'matrix::timeline' && st.room && p.room_id === st.room.room_id && (p.messages || []).some(m => m && (m.work || m.power_ask || m.ping))) { st.calls = null; nowSoon(f); paintPlays(f); paintPin(f); }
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
  /* ── D1: the quick switcher (Discord's / Slack's ⌘K) ───────────────────────────────────────────────────────
     In this window ⌘K (Ctrl+K) opens a centred list of the conversations and people, filtered as you type, unread
     first; Enter opens, Escape closes. (The Console's own ⌘K menu stays the Console's: this window has no other use
     for the key.) */
  function switcherRows(q) {
    const low = String(q || '').trim().toLowerCase(), out = [], seen = new Set();
    const rooms = hub.rooms.filter(r => M.listed(r) && (r.joined || r.invited));
    const score = r => (r.mention ? 2 : 0) + (Number(r.unread) > 0 && !r.muted ? 1 : 0);
    for (const r of rooms.slice().sort((a, b) => (score(b) - score(a)) || (M.talkAt(b) - M.talkAt(a)))) {
      /* (r3 L2) The conversation on screen is not a place to switch to. */
      if (st.room && st.room.room_id === r.room_id) { if (r.section === 'direct' && r.player_id) seen.add(r.player_id); continue; }
      const name = M.roomName(r), hay = (name + ' ' + (r.player_id || '') + ' ' + (r.canonical_alias || '')).toLowerCase();
      if (low && !hay.includes(low)) continue;
      out.push({ kind: r.section === 'direct' ? 'dm' : 'room', room: r, name, go: () => Shell.go(M.roomHash(r)) });
      if (r.section === 'direct' && r.player_id) seen.add(r.player_id);
    }
    /* People this window knows (the members read for a room here) that you have no conversation with yet. */
    for (const memo of st.members.values()) for (const m of (memo && memo.list) || []) {
      const pid = m && m.player_id;
      if (!PLAYER.test(pid || '') || m.is_self || seen.has(pid)) continue;
      const name = K.up(M.nameOf(m.name || pid, pid));
      if (low && !(name.toLowerCase().includes(low) || pid.includes(low))) continue;
      seen.add(pid); out.push({ kind: 'person', pid, name, attrs: m.pfp_attrs, go: () => Shell.go('#comms/dm/' + enc(pid)) });
    }
    return out.slice(0, 40);
  }
  function switcher() {
    if (st.switching || !hub.net || !hub.net.logged_in || !Shell.float) return;
    st.switching = true;
    /* (r3 M4) Closed without a pick, the keys go back where they were (else to the line). */
    const had = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
    Shell.float({ y: 48, w: 420, h: 400, scrim: true, label: 'Switch conversation', onClose: () => { st.switching = false; setTimeout(() => { const at = document.activeElement; if (at && at !== document.body && at.isConnected && !/^H\d$/.test(at.tagName)) return; if (had && had.isConnected && had.focus) had.focus(); else if (st.view) st.view.focus(); }, 0); }, render(fit, close) {
      fit.classList.add('mw-qs'); fit.dataset.switcher = '1';
      const field = K.input('Find a conversation or a person', 'ROOMS · DIRECT · PEOPLE', ''); field.classList.add('mw-qs-field'); field.style.minWidth = '0';
      const list = K.el('div', 'mw-qs-list'); list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', 'Conversations');
      let rows = [], at = 0, extra = [], asked = '';
      const pick = r => { close(); r.go(); };
      const mark = () => { [...list.children].forEach((n, i) => { n.setAttribute('aria-selected', String(i === at)); n.classList.toggle('mw-on', i === at); if (i === at && n.scrollIntoView) { try { n.scrollIntoView({ block: 'nearest' }); } catch (e) { /* no scrolling here */ } } }); const n = list.children[at]; if (n) field.field.setAttribute('aria-activedescendant', n.id); };
      const paint = () => {
        rows = switcherRows(field.field.value).concat(extra.filter(x => !switcherRows(field.field.value).some(y => y.pid && y.pid === x.pid)));
        at = Math.min(at, Math.max(0, rows.length - 1));
        list.replaceChildren(...rows.map((r, i) => {
          const a = K.el('a', 'mw-qs-row'); a.href = '#'; a.id = 'mw-qs-' + i; a.setAttribute('role', 'option'); a.dataset.qs = r.kind;
          const n = r.room ? Number(r.room.unread) || 0 : 0, loud = !!r.room && !r.room.muted && (n > 0 || !!r.room.mention);
          /* (As the list draws them: a person's face, an object's mark; a room's own # stands where a mark would.) */
          const lead = r.kind === 'room' ? (M.aboutOf(r.room) ? K.ic(M.aboutOf(r.room)[0] === '2' ? 'planet' : 'fleet-tile', 'sm', 'text-hint') : null) : M.pp(r.kind === 'dm' ? r.room.player_id : r.pid, r.kind === 'dm' ? r.room.pfp_attrs : r.attrs, 16);
          const name = M.wrap1(r.name, r.kind === 'dm' ? M.sideTone(r.room.player_id) : r.kind === 'person' ? M.sideTone(r.pid) : loud ? null : 'hint'); name.classList.add('mw-qs-name');
          const tail = loud ? (b => { b.classList.add('mw-unread-n'); if (r.room.mention) b.classList.add('mw-at-n'); return b; })(K.B(r.room.mention ? '@' + (n || 1) : n > 99 ? '99+' : String(n))) : r.kind === 'person' ? K.L('NEW DIRECT', 'hint') : null;
          put(a, lead, name, K.sp(), tail);
          a.setAttribute('aria-label', r.name + (loud ? ', ' + (r.room.mention ? 'named you' : n + ' unread') : '') + (r.kind === 'person' ? ', new direct message' : ''));
          a.addEventListener('mousedown', e => e.preventDefault());
          a.addEventListener('click', e => { e.preventDefault(); pick(r); });
          a.addEventListener('mousemove', () => { if (at !== i) { at = i; mark(); } });
          return a;
        }));
        if (!rows.length) list.append(K.empty('NO MATCH'));
        mark();
        /* (r3 L1) The panel is as tall as what it lists, up to its full height. */
        const panel = fit.closest('.sx-float');
        if (panel) { panel.style.height = 'auto'; panel.style.maxHeight = '400px'; }
      };
      /* Past two letters, the directory too (your guild's chat service), once per word. */
      const lookup = () => {
        const q = field.field.value.trim();
        if (q.length < 2 || q === asked || !S.people) return;
        asked = q;
        S.people(hub.key, q).then(r => {
          if (!fit.isConnected || field.field.value.trim() !== q) return;
          extra = ((r && r.people) || []).filter(x => PLAYER.test(x.player_id || '') && x.player_id !== M.mineId()).slice(0, 8)
            .map(x => ({ kind: 'person', pid: x.player_id, name: K.up(M.nameOf(x.username || x.name || x.player_id, x.player_id)), attrs: x.pfp_attrs, go: () => Shell.go('#comms/dm/' + enc(x.player_id)) }));
          paint();
        }).catch(() => {});
      };
      let wait = 0;
      field.field.addEventListener('input', () => { at = 0; extra = []; paint(); clearTimeout(wait); wait = setTimeout(lookup, 250); });
      field.field.addEventListener('keydown', e => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (rows.length) { at = (at + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length; mark(); } }
        else if (e.key === 'Enter') { e.preventDefault(); if (rows[at]) pick(rows[at]); }
      });
      field.field.setAttribute('role', 'combobox'); field.field.setAttribute('aria-expanded', 'true'); field.field.setAttribute('aria-controls', 'mw-qs-list'); list.id = 'mw-qs-list';
      put(fit, field, list);
      paint();
      setTimeout(() => { try { field.field.focus(); } catch (e) { /* not focusable yet */ } }, 0);
    } });
  }
  /* D2: Alt+↑/↓ the room above / below in the list; Alt+Shift+↑/↓ the one above / below with unread. */
  function stepRoom(dir, unread) {
    const rows = [...document.querySelectorAll('.mw-list .mw-ch[data-room]')];
    if (!unread) {
      if (!rows.length) return;
      const cur = rows.findIndex(r => r.getAttribute('aria-current') === 'true');
      const next = rows[cur + dir];
      const room = next && hub.rooms.find(r => r.room_id === next.dataset.room);
      if (room) Shell.go(M.roomHash(room));
      return;
    }
    /* (r3 M5) The next room with unread, as Slack's: the list on screen in its order, then every other part of the list
       (direct, your guild, the galaxy), wrapping round; muted rooms are skipped. */
    const shown = rows.map(r => r.dataset.room), loud = r => !!r && r.joined && !r.muted && M.listed(r) && (Number(r.unread) > 0 || !!r.mention);
    const rest = joinedRooms().filter(r => !shown.includes(r.room_id)).sort((a, b) => ['dm', 'guild', 'galaxy'].indexOf(scopeOf(a)) - ['dm', 'guild', 'galaxy'].indexOf(scopeOf(b)));
    const ring = shown.map(id => hub.rooms.find(r => r.room_id === id)).filter(Boolean).concat(rest);
    if (!ring.length) return;
    const cur = Math.max(-1, ring.findIndex(r => st.room && r.room_id === st.room.room_id));
    for (let k = 1; k <= ring.length; k++) {
      const r = ring[((cur + dir * k) % ring.length + ring.length) % ring.length];
      if (loud(r) && !(st.room && r.room_id === st.room.room_id)) return void Shell.go(M.roomHash(r));
    }
  }
  function keys(e) {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && String(e.key).toLowerCase() === 'k') {
      e.preventDefault(); e.stopImmediatePropagation(); switcher(); return;
    }
    if (e.altKey && !e.metaKey && !e.ctrlKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && !st.switching) {
      e.preventDefault(); e.stopImmediatePropagation(); stepRoom(e.key === 'ArrowUp' ? -1 : 1, e.shiftKey);
    }
  }
  function boot() {
    if (st.listening) return;
    st.listening = true;
    window.addEventListener('keydown', keys, true);
    /* A quiet verb pressed plays the game's tile select (ui.select.tile; silent until a sound is mapped to it). */
    document.addEventListener('click', e => { const a = e.target && e.target.closest ? e.target.closest('.mw-frame a.mw-verb, .mw-frame a.cc-verb, .mw-frame [data-act], .mw-frame a[data-respond], .mw-frame a[data-see-rally]') : null; if (a && !a.hasAttribute('aria-disabled') && M.cue) M.cue('ui.select.tile'); }, true);
    /* Escape closes the slide-over (after the line, the palette and a menu have had theirs). */
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !e.defaultPrevented && !st.switching && fNow && closeOver(fNow)) e.preventDefault(); });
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

  /* An act taken in the conversation (TELL was offered): what is live is read again soon. */
  function acted() { st.calls = null; st.raidsAt = 0; setTimeout(() => { if (fNow && fNow.ctx.alive()) { paintPin(fNow); paintPlays(fNow); nowSoon(fNow, 0); } }, 150); }
  const raidOnYou = () => (st.raids || []).some(r => r && r.live && (r.our_side === 'defender' || r.our_side === 'both'));
  window.MessagesWindow = { render, show, compose, pinned: PINNED, switcher, cleanTopic, acted, raidOnYou, seeRally };
})();
