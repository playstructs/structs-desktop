/* Structs.Tel — the Messages window: a comms device. Its keys at the left, the channel list, the conversation on its black
 * screen with the bulletin over it, and one side screen (people, a profile or a thread). It draws in #tel; #sx-root
 * holds only the tickets an act opens. This file is the frame, the routes, the doors to and from the app, and the keys.
 * → window.TelWindow */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell, C = window.Comms, T = window.Tel;
  const { STALE_MS, aboutOf, cue, density, entering, hub, listed, load, nameOf, opening, readRivals, refsFor, resolve, roomHash, say, setDensity, speakAs, tell, watch } = window.Comms;
  const { el, put, fill, verb, meta } = T;
  const enc = encodeURIComponent, PLANET = /^2-\d{1,9}$/, KEY = /^0-\d{1,9}(#1-\d{1,9})?$/, card = id => (hub.refs.get(id) || {}).card || null;
  const tauri = () => window.__TAURI__ || {};
  const invoke = (command, args) => { const c = tauri().core; return c && c.invoke ? Promise.resolve().then(() => c.invoke(command, args || {})) : Promise.reject(new Error('Desktop connection unavailable.')); };

  /* A window opened for one identity (?as=1-271) speaks only as that player. */
  const PINNED = (/[?&]as=(1-\d{1,9})(?:&|$)/.exec(location.search || '') || [])[1] || null;
  if (PINNED) { hub.as = PINNED; hub.key = null; }
  /* The Console remembers its last page on this machine; this window's routes are never it. */
  try {
    const own = new Set(['structs.console.last-room', 'structs.console.last-route']), set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) { return this === window.localStorage && own.has(String(k)) ? undefined : set.call(this, k, v); };
  } catch (e) { /* no storage */ }

  /* ── Doors: a Messages route stays here, everything else opens in the Console ── */
  const mine = h => /^#?(?:comms|messages)(?:\/|$)/.test(String(h || '')), goHere = Shell.go;
  const toConsole = route => invoke('open_console_window', route ? { route: String(route).replace(/^#/, '') } : {}).catch(e => { if (Shell.say) Shell.say(say(e)); });
  Shell.go = hash => (mine(hash) ? goHere(hash) : toConsole(hash));
  Shell.dossier = Shell.open = id => toConsole('lab/dossier/' + enc(String(id || '')));
  document.addEventListener('click', e => {
    const a = e.target && e.target.closest ? e.target.closest('a[href^="#"]') : null, href = a ? a.getAttribute('href') : '';
    if (!a || !/^#[a-z]/.test(href) || mine(href) || href === '#workspace') return;
    e.preventDefault(); toConsole(href);
  }, true);

  /* ── The device ───────────────────────────────────────────────────────── */
  const st = { ctx: null, room: null, target: null, view: null, page: '', thread: null, draft: null, viewed: '', booted: false, here: new Map(), panel: {}, more: new Set(), urgent: 0 };
  let dev = null;
  function device() {
    if (dev) return dev;
    const root = document.getElementById('tel');
    root.className = 'tel';
    dev = { root, box: el('div', 'tel-window'), rail: el('nav', 'tel-railbar'), side: el('aside', 'tel-side tel-screen'), main: el('main', 'tel-main tel-screen inset'), panel: el('aside', 'tel-panel tel-screen') };
    dev.rail.setAttribute('aria-label', 'Channel groups'); dev.side.setAttribute('aria-label', 'Channels'); dev.panel.setAttribute('aria-label', 'People');
    fill(root, put(dev.box, dev.rail, dev.side, dev.main)); dev.head = el('header', 'tel-tab'); dev.over = el('div', 'tel-top');
    return dev;
  }
  const wide = () => window.innerWidth / win.scale() >= 1400;
  const win = {
    ctx: () => st.ctx, room: () => (st.view ? st.view.room() || null : st.room), view: () => st.view, page: () => st.page, go: h => st.ctx.go(h),
    /* The device is drawn at whole pixels: its scale is the root's. */
    scale: () => { const r = dev && dev.root; return (r && r.offsetWidth && r.getBoundingClientRect().width / r.offsetWidth) || 1; },
    changed: () => { if (!st.ctx || !st.ctx.alive()) return; rooms.rail(dev.rail); rooms.list(dev.side); if (st.view) { head(); panel(); } },
    hereIn: room => (st.here.has(room.room_id) ? st.here.get(room.room_id) : null),
    goEvent: id => { clearWay(); if (st.view && st.view.goEvent(id)) return; if (win.room()) win.go(roomHash(win.room(), 'event/' + enc(id))); },
    /* To a rally's sheet: in this conversation, or in the one it was called in. */
    seeRally: (id, roomId) => { clearWay(); if (win.room() && win.room().room_id === roomId && st.view && st.view.goEvent(id)) return; const r = hub.rooms.find(q => q.room_id === roomId); if (r) win.go(roomHash(r, 'event/' + enc(id))); },
    speakAs(k) {
      /* A window kept for one identity does not change voice: another opens in its own window. */
      if (PINNED) { const p = (/#(1-\d{1,9})$/.exec(k) || [])[1]; return void (p ? S.openReplicantChat(p) : S.openChatWindow()).catch(e => { if (Shell.say) Shell.say(say(e)); }); }
      speakAs(k); hub.loaded = false; win.go('#comms/' + enc(k));
    },
  };
  win.live = T.live(win);
  const rooms = T.rooms(win), pages = T.pages(win);

  /* ── The conversation's tab ───────────────────────────────────────────── */
  /* A topic as people wrote it, less any address in it (a link, a server, a room's address) and the mark it leaves. */
  const cleanTopic = t => String(t || '').replace(/https?:\/\/\S+/gi, ' ').replace(/(^|\s)[#!@+][^\s:]+:[a-z0-9.-]+\.[a-z]{2,}\S*/gi, ' ').replace(/(^|\s)(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*)?(?=\s|$|[,;)])/gi, ' ')
    .replace(/\s*[\/|\u00b7:;,\u2013\u2014-]+\s*$/, '').replace(/^\s*[\/|\u00b7:;,\u2013\u2014-]+\s*/, '').replace(/\s*([\/|])\s*(?=[\/|]|$)/g, '').replace(/\s{2,}/g, ' ').trim();
  const personOf = () => { const r = win.room(); return (r && r.section === 'direct' && r.player_id) || (st.target && st.target.playerId) || ''; };
  function head() {
    const room = win.room(), t = st.target || {}, pid = personOf(), obj = room && !C.hidden() ? aboutOf(room) : t.objectId || '', held = dev.head.contains(document.activeElement) ? document.activeElement.dataset.act : '';
    const text = pid ? K.up(T.knownName(pid, (room && room.name) || t.name)) : room ? rooms.plain(room) : obj ? win.live.placeUp(obj) : K.up(t.name || ''), topic = el('span', 'topic');
    if (pid) { const r = win.live.raidBy(pid); put(topic, T.standing(pid), r ? put(el('span'), ' \u00b7 raiding ', T.place(r.planet_id)) : null); }
    else {
      const said = obj ? (obj[0] === '2' ? 'Planet channel' : 'Fleet channel') : room && room.topic ? cleanTopic(room.topic) : '', on = room ? win.hereIn(room) : null, n = room ? Number(room.members) || 0 : 0;
      T.either(topic, [said, on != null ? K.num(on) + ' on the line' : n ? K.num(n) + (n === 1 ? ' member' : ' members') : ''].filter(Boolean));
    }
    if (pid) topic.title = topic.textContent;
    const joined = room && room.joined, shown = panelOn(), n = !pid && joined ? st.urgent : 0;
    const planet = obj && PLANET.test(obj) ? obj : obj && PLANET.test((card(obj) || {}).location || '') ? card(obj).location : pid && (card(pid) || {}).planet_id;
    const tog = verb(pid ? 'PROFILE' : 'PEOPLE' + (n && !shown ? ' \u00b7 ' + n + ' LIVE' : ''), () => { const k = pid ? 'person' : 'room'; st.panel[k] = !shown; try { localStorage.setItem('structs.console.tel-' + k, shown ? '0' : '1'); } catch (e) { /* private mode */ } panel(); head(); }, { act: 'people', on: shown });
    const more = T.menuMark('Options for ' + text, () => T.menu(more, [[pid && T.personTone(pid) !== 'you' ? ['raid', 'CHALLENGE', () => S.challengePlayer(pid).catch(e => Shell.say && Shell.say(say(e)))] : null, joined ? [room.muted ? 'phone' : 'blocked', room.muted ? 'UNMUTE' : 'MUTE', async () => { try { const r = await S.commsMute({ network: hub.net, roomId: room.room_id, before: !!room.muted, muted: !room.muted }); room.muted = r.muted; win.changed(); } catch (e) { if (Shell.say) Shell.say(say(e)); } }] : null, joined ? ['settings', pid ? 'CONVERSATION SETTINGS' : 'CHANNEL SETTINGS', () => win.go(roomHash(room, 'manage'))] : null, ['detected', 'SEARCH MESSAGES', () => win.go('#comms/search')], ['menu', density() === 'compact' ? 'COZY LINES' : 'COMPACT LINES', () => setDensity(density() === 'compact' ? 'cozy' : 'compact')]].filter(Boolean)], { end: true }));
    const title = T.title(text, pid ? T.personTone(pid) : ''); title.title = text + (obj ? ' \u00b7 ' + obj : '') + (room && room.muted ? ' \u00b7 muted' : '');
    fill(dev.head, title, topic, put(el('span', 'acts'), room && room.muted ? T.tag('muted') : null, joined && !pid ? verb('PING', () => st.view.ping(), { act: 'ping' }) : null, planet ? verb('MAP', () => Shell.map(planet), { act: 'map', label: obj && !PLANET.test(obj) ? 'Watch the planet it is at on the map' : 'Watch their planet on the map' }) : null, tog, more));
    more.dataset.act = 'more'; if (held) { const b = dev.head.querySelector('[data-act="' + held + '"]'); if (b) b.focus({ preventScroll: true }); }
  }

  /* ── The side screen: people, a profile or a thread ───────────────────── */
  const panelOn = () => { const k = personOf() ? 'person' : 'room'; if (st.panel[k] != null) return st.panel[k]; let v = null; try { v = localStorage.getItem('structs.console.tel-' + k); } catch (e) { /* private mode */ } return v != null ? v === '1' : wide(); };
  let drawn = '', seq = 0;
  function side(on) { dev.box.classList.toggle('with-panel', on); if (on && !dev.panel.isConnected) dev.box.append(dev.panel); if (!on) { dev.panel.remove(); drawn = ''; seq++; } }
  /* Closing it gives the keys back to the verb that opens it. */
  function shutPanel() { st.panel[personOf() ? 'person' : 'room'] = false; panel(); head(); const b = dev.head.querySelector('[data-act="people"], [data-act="profile"]'); if (b) b.focus({ preventScroll: true }); }
  /* On a small window it lies over the conversation: going to a line there takes it away first. */
  const clearWay = () => { if (!wide() && !st.thread && dev.panel.isConnected) shutPanel(); };
  function panel() {
    const room = win.room(), pid = personOf(), k = pid || (room ? room.room_id : '');
    if (st.thread) return;
    if (!st.view || !k || !panelOn()) return side(false);
    side(true);
    const shut = T.menuMark('Close', shutPanel, 'close');
    if (pid) {
      if (drawn === pid) return;
      drawn = pid; const mineSeq = ++seq, body = el('div', 'body'), on = () => mineSeq === seq && !!st.view && st.ctx.alive(), extra = el('div');
      fill(dev.panel, put(el('div', 'tel-tab'), T.title('PROFILE'), put(el('span', 'acts'), shut)), body);
      T.profile(body, pid, (room && room.name) || (st.target && st.target.name), room, () => extra, on);
      win.live.between(pid).then(ns => { if (on()) fill(extra, ns.length ? T.sec('Between you') : null, ...ns); }).catch(() => {});
      return;
    }
    const fresh = drawn !== k; drawn = k; const mineSeq = ++seq, on = () => mineSeq === seq && !!st.view && st.ctx.alive();
    if (fresh) fill(dev.panel, put(el('div', 'tel-tab'), T.title('PEOPLE'), put(el('span', 'acts'), shut)), el('div', 'now'), el('div', 'pins'), put(el('div', 'here'), T.loading('Reading')));
    const [, nowBox, pinBox, hereBox] = dev.panel.children;
    if (!room || !room.joined) return fill(hereBox, T.empty('', 'Join to see who is here.'));
    peopleOf(room, hereBox, on); paintNow(room, nowBox, on);
    win.live.pins(room).then(list => { if (on()) fill(pinBox, ...(list.length ? [T.sec('Pinned', list.length), ...list.slice(-3).reverse().map(m => { const said = C.clean(m.body), n = T.press(put(el('div', 'tel-pinrow'), Object.assign(put(el('span', 'line'), said), { title: said }), meta(m.self ? 'You' : nameOf(m.sender_name || '', m.player_id))), 'Go to the pinned message: ' + said, () => win.goEvent(m.event_id)); n.dataset.pinned = m.event_id; return n; })] : [])); }).catch(() => {});
  }
  function paintNow(room, host, on) {
    win.live.now(room).then(({ rows, urgent }) => {
      if (!on()) return;
      if (st.urgent !== urgent) { st.urgent = urgent; head(); }
      if (!host) return;
      const open = st.more.has(room.room_id), N = win.live.NOW_SHOW;
      fill(host, ...(rows.length ? [T.sec('Now', rows.length), ...(open ? rows : rows.slice(0, N)), rows.length > N ? put(el('div', 'tel-more'), verb(open ? 'FEWER' : '+' + (rows.length - N) + ' MORE', () => { if (open) st.more.delete(room.room_id); else st.more.add(room.room_id); panel(); }, { act: 'more-now' })) : null] : []));
    }).catch(() => {});
  }
  function peopleOf(room, host, on) {
    win.live.members(room).then(list => {
      const known = hub.known, live = list.filter(win.live.here), n = known ? live.length : null;
      if (st.here.get(room.room_id) !== n) { st.here.set(room.room_id, n); if (st.view) head(); rooms.list(dev.side); win.live.bulletin(); }
      if (!host || !on()) return;
      const by = (a, b) => (b.power - a.power) || (!!b.is_self - !!a.is_self) || String(a.name || '').localeCompare(String(b.name || ''));
      const row = m => { const r = T.personRow(m.player_id, m.name, m.pfp_attrs, m.power >= 100 ? 'owner' : m.power >= 50 ? 'moderator' : m.presence && m.presence.state === 'unavailable' ? 'away' : m.is_self ? 'you' : '', { self: m.is_self, away: known && !win.live.here(m), room: () => win.room() }); r.dataset.member = m.player_id || ''; return r; };
      const off = known ? list.filter(m => !win.live.here(m)).sort((a, b) => ((b.presence && b.presence.state === 'unavailable') - (a.presence && a.presence.state === 'unavailable')) || by(a, b)) : [], on1 = (known ? live : list).slice().sort(by), total = Number(room.members) || list.length;
      fill(host, T.sec(known ? 'On the line' : 'Members', on1.length), ...on1.slice(0, 14).map(row), off.length ? T.sec('Off the line', off.length) : null, ...off.slice(0, Math.max(3, 14 - on1.length)).map(row), put(el('div', 'tel-more'), verb('ALL ' + K.num(total), () => win.go(roomHash(room, 'manage')), { act: 'all' })));
    }).catch(e => { if (host && on()) fill(host, T.trouble(say(e), () => panel())); });
  }
  function thread(root, id) {
    shutThread(true);
    const room = win.room(), v = T.log({ target: { room, ensure: async () => room }, thread: id || root.event_id, root, noAs: true, alive: st.ctx.alive, nav: win.go });
    st.thread = v; drawn = ''; seq++; side(true); dev.panel.classList.add('thread'); dev.box.classList.add('with-thread');
    fill(dev.panel, put(el('div', 'tel-tab'), T.title('THREAD'), put(el('span', 'acts'), T.menuMark('Close the thread', () => shutThread(), 'close'))), v.node); v.focus();
  }
  function shutThread(quiet) { if (!st.thread) return; st.thread.destroy(); st.thread = null; dev.panel.classList.remove('thread'); dev.box.classList.remove('with-thread'); fill(dev.panel); drawn = ''; if (!quiet && st.view) { panel(); st.view.focus(); } }

  /* ── The conversation ─────────────────────────────────────────────────── */
  function banner() {
    const bad = hub.health.ok === false || (hub.net && hub.net.state === 'stalled');
    fill(dev.over, bad ? T.trouble('Link lost \u00b7 retrying' + (hub.health.at ? ' since ' + K.ago(hub.health.at).toLowerCase() + ' ago' : ''), () => win.go('#comms/identity/connection')) : null);
  }
  /* A side screen that lies over the conversation starts under the bulletin, so its RESPOND is never covered. */
  let watching = null;
  function under(pin) {
    const set = () => { if (pin.isConnected) dev.box.style.setProperty('--tel-under', Math.round((pin.getBoundingClientRect().bottom - dev.box.getBoundingClientRect().top) / win.scale()) + 'px'); };
    if (watching) watching.disconnect(); watching = null;
    if (window.ResizeObserver) { watching = new ResizeObserver(set); watching.observe(pin); }
  }
  /* A page takes the conversation's screen; the side screen leaves with it. */
  function page(key, draw) { st.page = key; st.room = null; st.target = null; side(false); rooms.rail(dev.rail); rooms.list(dev.side); document.title = 'Structs \u00b7 Messages';
    /* (A raid on you stands over a page as it does over a conversation.) */
    const pin = el('div', 'tel-pins'), sheet = el('div', 'tel-pagebox'); fill(dev.main, pin, sheet); draw(sheet); if (key !== 'gate') { win.live.bulletin(pin); const at = st.ctx; readRivals().then(() => { if (at.alive() && st.page === key) win.live.bulletin(pin); }).catch(() => {}); } }
  /* What a cold open shows: your guild's own channel, and always it while you are being raided; a group picked on the
     rail opens on its most pressing conversation. */
  function first() {
    const home = hub.rooms.find(r => r.room_id === hub.rally && r.joined && listed(r)) || null;
    if (home && (win.live.raidOnYou() || !rooms.scope)) return home;
    return (rooms.scope && rooms.best(rooms.joined().filter(r => rooms.scopeOf(r) === rooms.scope))) || opening();
  }
  async function talk(opts, tail) {
    /* (The address this drawing is for: it may change while the drawing waits.) */
    const asked = location.hash;
    const ctx = st.ctx;
    st.page = ''; if (!st.view) fill(dev.main, T.loading());
    try {
      if (!opts) {
        /* The raids are read before the first channel is picked: a raid on you comes first. */
        if (!win.live.raidsRead()) { await Promise.race([win.live.raids(), new Promise(r => setTimeout(r, 2500))]); if (!ctx.alive() || st.view) return; }
        const r = first();
        if (!r) return page('', h => fill(h, T.empty('NO TRANSMISSIONS', 'No conversations yet.', put(el('div', 'acts'), verb('FIND A CHANNEL', () => win.go('#comms/inbox/rooms')), verb('NEW MESSAGE', () => win.go('#comms/inbox/new'))))));
        opts = { roomId: r.room_id };
      }
      const found = await entering(opts), target = await resolve(found);
      if (!ctx.alive()) return;
      const room = target.room || null, sc = room ? rooms.scopeOf(room) : target.playerId ? 'dm' : null;
      st.room = room; st.target = target; st.urgent = 0; drawn = '';
      /* (A person stays in your guild's list too: their conversation does not change which list is up.) */
      /* (Nor does any channel the list on show already holds: the list never changes under a press in it.) */
      if (sc && !(sc === 'dm' && rooms.scope && rooms.scope !== 'galaxy') && !(room && rooms.scope && rooms.holds(rooms.scope, room))) rooms.scope = !rooms.scope && (!room || rooms.holds('guild', room)) ? 'guild' : sc;
      document.title = 'Structs \u00b7 Messages \u00b7 ' + (room ? rooms.plain(room) : K.up(target.playerId ? T.knownName(target.playerId, target.name) : target.name || ''));
      const at = tail && tail[0] === 'event' && tail[2] !== 'thread' ? tail[1] : null, pin = el('div', 'tel-pins');
      const view = T.log({ target, at, alive: ctx.alive, nav: win.go, noAs: true, draft: found.draft || null, onThread: thread, onSpeakAs: win.speakAs,
        onGo: d => win.go(d.roomId ? '#comms/' + enc(hub.key) + '/' + enc(d.roomId) : d.playerId ? '#comms/dm/' + enc(d.playerId) : '#comms/object/' + enc(d.objectId)),
        onRoom: (r, why) => { if (st.view && st.view !== view) return; if (why === 'joined') { st.room = r; rooms.list(dev.side); report(); drawn = ''; } if (st.view) { head(); if (why === 'pins') win.live.bulletin(); if (why !== 'rooms') panel(); } } });
      st.view = view;
      ctx.cleanup(() => { shutThread(true); view.destroy(); if (st.view === view) { st.view = null; st.room = null; st.target = null; st.at = ''; } T.closeMenu(); report(); });
      rooms.rail(dev.rail); rooms.list(dev.side); banner(); head();
      fill(dev.main, dev.head, dev.over, room && room.invited && !room.joined ? pages.invitation(room) : null, pin, view.node);
      under(pin); win.live.bulletin(pin); win.live.plays(); panel();
      if (room && room.joined && !personOf() && !panelOn()) { const on = () => st.view === view && ctx.alive(); peopleOf(room, null, on); paintNow(room, null, on); }
      if (tail && tail[0] === 'thread' && tail[1]) thread(null, tail[1]); else if (tail && tail[0] === 'event' && tail[2] === 'thread') thread(null, tail[1]);
      st.at = asked;
      if (st.draft && (!st.draft.to || st.draft.to === st.at)) { view.draft(st.draft.text); st.draft = null; }
      if (!st.thread) view.focus();
      report();
      /* Rivals and raids may land after the first drawing: names, the tab and the list follow. */
      const pid = personOf();
      Promise.all([readRivals(), win.live.raids(), pid ? refsFor([pid]) : null]).then(() => { if (ctx.alive() && st.view === view) { head(); rooms.rail(dev.rail); rooms.list(dev.side); } }).catch(() => {});
    } catch (e) { if (ctx.alive()) { st.view = null; fill(dev.main, T.trouble(say(e), ctx.refresh)); } }
  }

  /* ── Routes ───────────────────────────────────────────────────────────── */
  function render(ctx) {
    st.ctx = ctx; device(); rooms.close(); T.closeMenu();
    const rest = ctx.rest; let want = ctx.sub === 'inbox' && KEY.test(rest[0] || '') ? rest[0] : null;
    if (PINNED && want && !want.endsWith('#' + PINNED)) want = null;
    if (want && want !== hub.key) { speakAs(want); hub.loaded = false; }
    ctx.cleanup(watch((n, p) => {
      if (['matrix::rooms', 'hub::read', 'hub::rooms', 'hub::presence', 'hub::rivals'].includes(n)) { rooms.rail(dev.rail); rooms.list(dev.side); }
      if (n === 'hub::presence' && st.view && win.room() && !personOf()) panel();
      if (n === 'matrix::timeline' && st.view && win.room() && p.room_id === win.room().room_id && (p.messages || []).some(m => m && (m.work || m.power_ask || m.ping))) { win.live.heard(); win.live.plays(); win.live.bulletin(); panel(); }
      if (n === 'hub::account' || n === 'hub::hide') ctx.refresh();
      if (n === 'matrix::sync_health') banner();
      if (n === 'hub::density' && st.view) head();
    }, ctx.alive));
    const minute = setInterval(() => { if (!ctx.alive()) return clearInterval(minute); if (document.hidden) return; if (!st.view) { if (st.page) win.live.bulletin(); return; } win.live.bulletin(); win.live.plays(); if (!personOf()) panel(); }, 60000);
    ctx.cleanup(() => clearInterval(minute));
    const draw = () => {
      if (!ctx.alive()) return;
      if (want && hub.key !== want) return page('', h => fill(h, T.trouble('No chat account for ' + want + '.', () => win.go('#comms'))));
      if (ctx.sub === 'identity' && hub.net) return page('identity', rest[0] === 'connection' ? pages.connection : pages.identity);
      if (!hub.net || !hub.net.logged_in) return page('gate', pages.gate);
      if (ctx.sub === 'people') return page('people', h => pages.people(h, C.PLAYER_ID.test(rest[0] || '') ? rest[0] : ''));
      if (ctx.sub === 'search') return page('search', h => pages.search(h, rest[0]));
      if (rest[0] === 'new') return page('new', pages.create);
      if (rest[0] === 'rooms') return page('rooms', pages.browse);
      if (rest[0] === 'object' && rest[1]) return talk({ objectId: rest[1] });
      if (rest[0] === 'dm' && rest[1]) return talk({ playerId: rest[1] });
      if (rest[0] === 'about' && rest[1]) return talk({ about: rest[1], playerId: rest[2] });
      if (want && rest[1]) {
        const room = hub.rooms.find(r => r.room_id === rest[1]) || hub.browsed.get(rest[1]);
        if (rest[2] === 'manage' && room && room.joined) return page('manage', h => pages.manage(h, room));
        return talk({ roomId: rest[1] }, rest.slice(2));
      }
      talk(null);
    };
    const fail = e => { if (ctx.alive()) page('', h => fill(h, T.trouble(say(e), ctx.refresh))); };
    if (hub.loaded && hub.net && hub.net.logged_in) {
      try { draw(); } catch (e) { fail(e); }
      boot();
      if (Date.now() - hub.at > STALE_MS) load().then(() => { if (!ctx.alive()) return; if (!hub.net || !hub.net.logged_in) ctx.refresh(); else tell('hub::rooms'); }).catch(() => {});
      return;
    }
    rooms.rail(dev.rail); rooms.list(dev.side); side(false); fill(dev.main, T.loading());
    load().then(() => { draw(); boot(); }).catch(fail);
  }

  /* ── The window and the app ───────────────────────────────────────────── */
  /* A conversation asked for from elsewhere: a route, or a room and its account. → whether it was opened. */
  function show(p) {
    if (!p || typeof p !== 'object') return false;
    if (typeof p.route === 'string' && !PINNED) { const r = '#' + p.route.replace(/^#/, ''); if (mine(r)) { Shell.go(r); return true; } }
    if (typeof p.room_id !== 'string' || !p.room_id) return false;
    const k = typeof p.guild_id === 'string' && KEY.test(p.guild_id) ? p.guild_id : hub.key;
    if (!k || (PINNED && k !== hub.key)) return false;
    Shell.go('#comms/' + enc(k) + '/' + enc(p.room_id)); return true;
  }
  /* A draft lands in the line on screen, never sent; with none on screen it waits for one. later: the conversation it was
     asked for with, which is the only one that may take it. */
  function compose(p, later) { const t = p && typeof p.text === 'string' ? p.text.trim() : ''; if (t) { if (st.view && (!later || later === st.at)) st.view.draft(t); else st.draft = { text: t, to: later || '' }; } }
  /* Which conversation is being read here: the app holds back a notification for it. */
  function report() {
    const room = st.view && st.view.room(), on = !document.hidden && document.hasFocus(), k = room && room.joined && on && hub.key ? hub.key + ' ' + room.room_id : '';
    if (k === st.viewed) return;
    st.viewed = k; invoke('matrix_viewed_room', k ? { guildId: hub.key, roomId: room.room_id } : {}).catch(() => { st.viewed = null; });
  }
  function keys(e) {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && String(e.key).toLowerCase() === 'k') { e.preventDefault(); e.stopImmediatePropagation(); if (rooms.tuning()) rooms.close(); else rooms.switcher(); }
    else if (e.altKey && !e.metaKey && !e.ctrlKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && !rooms.tuning()) { e.preventDefault(); e.stopImmediatePropagation(); rooms.step(e.key === 'ArrowUp' ? -1 : 1, e.shiftKey); }
  }
  function boot() {
    if (st.booted) return; st.booted = true;
    window.addEventListener('keydown', keys, true);
    /* A verb pressed plays the game's tile select (silent until a sound is set for it). */
    document.addEventListener('click', e => { const a = e.target && e.target.closest ? e.target.closest('#tel .tel-verb, #tel .tel-key, #tel .tel-cap') : null; if (a && a.getAttribute('aria-disabled') !== 'true') cue('ui.select.tile'); }, true);
    /* Escape closes a thread, or a side screen that lies over the conversation, once everything nearer has had it. */
    document.addEventListener('keydown', e => { if (e.key !== 'Escape' || e.defaultPrevented) return; if (st.thread) { e.preventDefault(); shutThread(); } else if (st.view && !wide() && dev.panel.isConnected) { e.preventDefault(); shutPanel(); } });
    const ev = tauri().event;
    if (ev && ev.listen) { ev.listen('matrix::show_room', e => show(e && e.payload)); ev.listen('matrix::compose', e => compose(e && e.payload)); }
    window.addEventListener('focus', report); window.addEventListener('blur', report); document.addEventListener('visibilitychange', report);
    window.addEventListener('beforeunload', () => { if (st.viewed) invoke('matrix_viewed_room', {}).catch(() => {}); });
    let size = 0; window.addEventListener('resize', () => { clearTimeout(size); size = setTimeout(() => { if (st.view) { panel(); head(); win.live.bulletin(); } }, 150); });
    /* What was asked for before this window listened. The room first: a draft asked for with it goes to that room. */
    if (!PINNED) invoke('matrix_take_pending_room').then(show, () => false).then(moved => invoke('matrix_take_pending_draft').then(d => compose(d, moved ? location.hash : ''))).catch(() => {});
  }
  if (!mine(location.hash)) { try { history.replaceState(history.state, '', '#comms'); } catch (e) { /* the route still draws */ } }

  window.TelWindow = { render, show, compose, pinned: PINNED, cleanTopic, switcher: () => rooms.switcher(), acted: () => win.live.acted(), raidOnYou: () => win.live.raidOnYou(), seeRally: (id, roomId) => win.seeRally(id, roomId) };
})();
