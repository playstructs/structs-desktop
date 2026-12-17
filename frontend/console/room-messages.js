/* Structs Desktop — messages: the icon's count, the dock, and the window.
 *
 * One hub holds the chat account, the conversation list and the live events;
 * one conversation component draws a room wherever it is shown (the window,
 * the dock, a thread). Bodies are plain text, media only arrives as data from
 * the desktop app, and a room is joined or made by SENDING, never by opening.
 *
 *   Shell.messagesDock()                       the inbox beside any room
 *   Shell.messagesDock({objectId: '2-8812'})   that planet's conversation
 *   Shell.messagesDock({playerId: '1-61'})     a direct conversation
 *   Shell.messagesDock({roomId, guildId})      a room
 *   Shell.messagesDock({about: '4-1', playerId?})   where that object is talked about, with it attached
 *   Shell.hideNames()                          whether names are hidden (Messages ▸ Identity ▸ HIDE NAMES)
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell;
  const EVENTS = ['matrix::timeline', 'matrix::edited', 'matrix::redacted', 'matrix::rooms', 'matrix::sync_health', 'matrix::reactions', 'matrix::state', 'matrix::typing', 'matrix::seen', 'matrix::status'];
  const ICONS = new Set('add adv-counter alert armour arrow attention ballistic-weapon beacon blocked close cmd-post combat-log computer copy counter defend deploy detected disabled dmg edit enemy-tile fleet-tile guild guild-directory in-progress incoming indirect info key kinetic-barrier link-out member menu mine move okay ore-ready outgoing phone planet planetary-shield raid range refine scroll send-alpha signal-jam smart-weapon stealth subtract success tip transfers undiscovered-ore unknown unpowered wreckage'.split(' '));
  const QUICK = [':okay:', ':blocked:', ':detected:', ':alert:', ':raid:', ':defend:', ':mine:', ':wreckage:'];
  const PINGS = {
    raid_warning: ['raid', 'RAID WARNING', 'destructive', 'accent-destructive', 'sx-bad'],
    need_power: ['unpowered', 'NEED POWER', 'warning', 'text-warning', 'sx-warn'],
    cluster_call: ['computer', 'CLUSTER CALL', 'primary', 'accent-primary', ''],
    target: ['smart-weapon', 'TARGET', 'accent', 'accent-secondary', ''],
    status: ['okay', 'STATUS', 'hint', 'accent-secondary', 'sx-quiet'],
    rally: ['raid', 'RALLY', 'destructive', 'accent-destructive', 'sx-bad'],
  };
  const KIND_OF = { 0: 'guild', 1: 'player', 2: 'planet', 3: 'reactor', 4: 'substation', 5: 'struct', 9: 'fleet', 10: 'provider', 11: 'agreement' };
  const COMMANDS = [['/dm', 'PLAYER'], ['/join', 'ROOM'], ['/ref', 'NAME OR ID'], ['/ping', 'KIND'], ['/pin', 'LAST MESSAGE'], ['/mute', ''], ['/as', 'IDENTITY'], ['/whois', 'ID'], ['/leave', ''], ['/help', '']];
  const ANY_ID = /^(?:10|11|[0-59])-\d{1,9}$/, PLAYER_ID = /^1-\d{1,9}$/;
  const RECENT_KEY = 'structs.console.recent-refs', HIDE_KEY = 'structs.console.hide-names', QUIET_KEY = 'structs.console.quiet-open';

  const css = (n, s) => { Object.assign(n.style, s); return n; };
  /* replaceChildren that skips what is absent, as the kit's builders do. */
  const fill = (n, ...kids) => { n.replaceChildren(); return K.add(n, kids); };
  const put = (n, ...kids) => K.add(n, kids);
  /* SUI gives a text field a 256px floor at a specificity the kit's reset cannot reach. */
  /* A field that takes the width its row gives it. SUI pads a focused input by 24px on the left; sized by its
     content box that padding ran the input out from under its own label, beneath SEND and the EVERYWHERE chip (L7). */
  const inp = (...a) => { const f = K.input(...a); f.style.minWidth = '0'; f.style.overflow = 'hidden'; f.field.style.minWidth = '0'; f.field.style.width = '100%'; f.field.style.boxSizing = 'border-box'; return f; };
  const isLine = m => !!m && (m.local === 'note' || m.kind === 'event' || m.kind === 'guild_plan' || m.gone || (m.kind === 'notice' && m.body === 'message removed') || !!(m.work && m.work.kind !== 'offer') || !!(m.invite && m.invite.kind !== 'offer') || !!(m.power_ask && m.power_ask.kind === 'done'));
  const say = e => String((e && e.message) || e || 'Unavailable');
  const STALE_MS = 20000;
  /* Sim's own rule (room-sim.js): a battle nobody answered in a week is stale; a live invite's lobby waits 15 minutes. */
  const SIM_STALE_MS = 7 * 86400000, SIM_FRESH_MS = 900000;
  /* A table's rows, named for a screen reader (the kit makes them reachable and Enter opens them). */
  function label(table, names) { [...table.querySelectorAll('tbody tr')].forEach((tr, n) => { if (names[n]) tr.setAttribute('aria-label', K.up(names[n])); }); return table; }
  const enc = encodeURIComponent;
  const pad = n => String(n).padStart(2, '0');
  const MONTHS = 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ');
  function hhmm(ts) { if (!ts) return '—'; const d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function dayOf(ts) {
    const d = new Date(ts), n = new Date(), day = x => Math.floor(new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime() / 86400000);
    const gap = day(n) - day(d);
    return gap <= 0 ? 'TODAY' : gap === 1 ? 'YESTERDAY' : MONTHS[d.getMonth()] + ' ' + d.getDate() + (d.getFullYear() === n.getFullYear() ? '' : ' ' + d.getFullYear());
  }
  /* A battle link is carried for the app, not for the reader: the card under the message is the link. */
  const clean = body => String(body == null ? '' : body).replace(/\s*[—–-]?\s*https?:\/\/structs\.app\/\S+/g, '').trim();
  /* Alpha is written one way (K.alpha). A reading that arrives as words ("240.43Kα") is read back to its figure. */
  function alphaOf(value) {
    const m = /^\s*(-?[\d,]*\.?\d+)\s*([KMB]?)\s*(?:α|Α|ALPHA)?\s*$/i.exec(String(value == null ? '' : value));
    if (!m) return null;
    const n = Number(m[1].replace(/,/g, '')) * ({ K: 1e3, M: 1e6, B: 1e9 }[m[2].toUpperCase()] || 1);
    return Number.isFinite(n) ? n : null;
  }
  /* One fact on a card. The label is never the part that gives way (L5: "ENERGY" was cut to "E…" so its value
     could fit): where the two do not fit on a line the value drops under it. A row the backend marks with a
     state (a draw over what the player can power) is drawn in that tone, with the state word beside it. */
  const reading = r => {
    const a = /^alpha$/i.test(r.label || '') ? alphaOf(r.value) : null, tone = r.state ? (r.tone === 'warning' ? 'warning' : 'destructive') : null;
    const row = K.tight(K.L(K.up(r.label), 'hint'), K.sp(), a == null ? K.L(K.up(r.value), tone) : K.alpha(a));
    row.firstChild.style.flex = 'none'; row.lastChild.style.marginLeft = 'auto'; row.style.flexWrap = 'wrap'; row.style.columnGap = 'var(--spacing-sm)'; row.dataset.fact = String(r.label || '').toLowerCase();
    if (!r.state) return row;
    row.dataset.state = String(r.state);
    return [row, K.tight(K.sp(), K.B(K.up(r.state), tone))];
  };
  const when = ts => (dayOf(ts) === 'TODAY' ? hhmm(ts) : dayOf(ts));
  /* Exact game ids in a sentence: never a prefix, never part of a longer id. */
  function idsIn(text) {
    const out = [], re = /(^|[^\w-])((?:10|11|[0-59])-\d{1,9})(?![\w-])/g;
    let m;
    while ((m = re.exec(String(text || '')))) { if (!out.includes(m[2])) out.push(m[2]); re.lastIndex = m.index + m[0].length; }
    return out;
  }
  /* Portraits. A player's portrait attributes arrive on whatever names them: a message, a member, a
     conversation, a directory row, an object card, the chat account's own profile. They are a stranger's
     data: kept as given, keyed by player id, and only ever handed to K.pp. */
  const faces = new Map();
  const pidOf = userId => { const m = /^@(1-\d{1,9}):/.exec(String(userId || '')); return m ? m[1] : null; };
  function learn(pid, attrs) { if (PLAYER_ID.test(pid || '') && attrs && (typeof attrs === 'string' || typeof attrs === 'object')) faces.set(pid, attrs); }
  /* Hide names (a stream, a class): other people's names, portraits and room names are drawn as stand-ins
     that stay the same while the window is open. One switch (Messages ▸ Identity), kept on this machine, off
     unless switched on. What people WRITE is not touched. */
  const hide = { on: false, people: new Map(), rooms: new Map(), byName: new Map() };
  try { hide.on = localStorage.getItem(HIDE_KEY) === '1'; } catch (e) { /* private mode */ }
  const learnAll = list => { for (const x of list || []) { if (!x) continue; const pid = x.player_id || pidOf(x.user_id || x.sender), n = x.sender_name || x.username || x.name; learn(pid, x.pfp_attrs); if (pid && n && !x.room_id) hide.byName.set(String(n).toLowerCase(), pid); } };
  const mineId = () => { const s = speaker(); return s.id || (hub.me && hub.me.player_id) || ''; };
  const masked = pid => hide.on && pid !== mineId();
  /* A person's name as it is drawn. */
  function nameOf(name, pid, self) {
    if (!hide.on || self || (pid && pid === mineId()) || (name && (name === hub.selfName || name === 'YOU'))) return name || pid || '—';
    const key = pid || hide.byName.get(String(name || '').toLowerCase()) || 'n:' + String(name || '').toLowerCase();
    if (key === mineId()) return name || pid;
    if (!hide.people.has(key)) hide.people.set(key, 'PLAYER ' + (hide.people.size + 1));
    return hide.people.get(key);
  }
  const idText = pid => (masked(pid) ? '' : pid || '');
  const pp = (pid, own, size) => K.pp(masked(pid) ? null : own || (pid && faces.get(pid)) || null, size);
  /* A name that opens that player's dossier. */
  function who(name, pid, t, self) {
    const text = K.up(nameOf(name, pid, self));
    if (!PLAYER_ID.test(pid || '')) return el1(text, t);
    const a = K.el('a', 'el'); a.href = '#'; a.title = text; a.dataset.dossier = pid; a.setAttribute('aria-label', 'Open ' + text);
    put(a, K.L(text, t));
    a.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); Shell.dossier(pid); });
    return a;
  }
  function face(pid, own, size, name) {
    const p = pp(pid, own, size);
    if (!PLAYER_ID.test(pid || '')) return p;
    const a = K.el('a'); a.href = '#'; a.dataset.dossier = pid; a.style.flex = 'none'; a.setAttribute('aria-label', 'Open ' + K.up(nameOf(name, pid)));
    put(a, p);
    a.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); Shell.dossier(pid); });
    return a;
  }
  /* What an object is called in a row: a player by name, anything else by its title. */
  /* A planet by its name (the card's own, else the one K.places knows); "Planet 2-8812" when it has none. */
  const planetSaid = (id, given) => { const n = K.placeText(id, given); return n !== id ? n : ''; };
  /* A fleet has no name of its own: it is its owner's ("Trendy's fleet"; your own is "Your fleet"). The owner
     is the one its card names; a fleet whose owner is not known yet is "Fleet 9-1" until the card lands. */
  function fleetSaid(id) {
    const me = mineId(), mine = me && (hub.refs.get(me) || {}).card, card = (hub.refs.get(id) || {}).card, o = card && card.owner;
    if ((mine && mine.fleet_id === id) || (me && o && o.id === me)) return 'Your fleet';
    return o && o.name && o.name !== o.id ? nameOf(o.name, o.id) + '\'s fleet' : '';
  }
  const objectName = id => (id[0] === '2' ? planetSaid(id) || 'Planet ' + id : fleetSaid(id) || 'Fleet ' + id);
  /* A player card's guild, from its sub-line ("[OH] PID #1-61" → "[OH]"; "[OH] Orbital Hydro" as it is). */
  const guildOf = card => String((card && card.subtitle) || '').replace(/\s*PID\s*#?\s*\d{1,2}-\d{1,9}/i, '').trim();
  const refTitle = (card, id) => (!card ? (K.places.is(id) && planetSaid(id)) || id : card.kind === 'player' ? nameOf(card.title, card.id) : (card.kind === 'planet' && planetSaid(card.id || id, card.planet_name)) || card.title || id);
  function recent(add) {
    let list = [];
    try { const v = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); if (Array.isArray(v)) list = v.filter(x => typeof x === 'string' && ANY_ID.test(x)); } catch (e) { /* none kept */ }
    if (add && ANY_ID.test(add)) { list = [add].concat(list.filter(x => x !== add)).slice(0, 8); try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch (e) { /* private mode */ } }
    return list;
  }
  /* Rows standing in for what is being read. */
  function skeleton(n, tall) {
    const c = css(K.col(), { gap: tall ? 'var(--spacing-md)' : '3px', alignSelf: 'stretch' });
    c.dataset.skeleton = '1'; c.setAttribute('aria-busy', 'true'); c.setAttribute('aria-label', 'Reading');
    for (let i = 0; i < n; i++) put(c, css(K.el('div', 'bx sx-quiet'), { height: tall ? '26px' : '12px', padding: '0', opacity: String(0.7 - i * (0.5 / n)), width: tall ? (86 - (i % 3) * 18) + '%' : '100%' }));
    return c;
  }
  const flush = (...kids) => { const c = K.col(...kids); c.classList.add('sx-flush'); return c; };
  const line = (...kids) => css(K.tight(...kids), { minHeight: '14px', gap: 'var(--spacing-sm)' });
  /* A label that may be cut by its box says its whole text (title and spoken name). */
  const el1 = (text, t) => { const l = K.L(text, t), full = String(text == null ? '' : text); l.classList.add('el'); l.title = full; if (full) l.setAttribute('aria-label', full); return l; };
  /* A name that is never cut: it wraps between words onto a second line. */
  const wrap1 = (text, t) => { const l = K.L(text, t); l.classList.add('ms-wrap'); l.title = String(text == null ? '' : text); return l; };
  function divider(text, t) { const d = K.el('div', 'dv'); put(d, K.L(text, t || 'hint')); if (t === 'warning') d.style.color = 'var(--text-warning)'; return d; }
  /* People coming and going: one quiet line for a run of the same thing, each person named. */
  const whoOf = m => (m.self ? 'YOU' : nameOf(m.sender_name || pidOf(m.sender) || m.sender || '—', m.player_id || pidOf(m.sender)));
  /* Machine lines: a proof found or sent. A run of them is one quiet line. */
  const machine = m => !!(m && m.work && m.work.kind !== 'offer');
  function membershipLine(run) {
    const names = [...new Set(run.map(whoOf))], body = run[0].body || '';
    const text = names.length === 1 ? names[0] + ' ' + body + ' · ' + hhmm(run[run.length - 1].ts)
      : names.length + ' ' + body + ' · ' + names.slice(0, 4).join(', ') + (names.length > 4 ? ' +' + (names.length - 4) : '');
    const l = eventLine('info', text);
    l.dataset.event = run[0].event_id; l.dataset.count = String(names.length);
    return l;
  }
  function eventLine(icon, text, t) { const l = line(K.ic(icon, 'sm', 'text-hint'), el1(K.up(text).slice(0, 90), t || 'hint')); l.dataset.kind = 'event'; return l; }
  function menuRows(items) {
    const c = css(K.col(), { gap: '0', alignSelf: 'stretch', background: 'var(--surface-default)' });
    for (const [label, act, t] of items) {
      const a = K.el('a', 'ln'); a.href = '#';
      css(a, { minHeight: '20px', padding: '0 var(--spacing-sm)', borderTop: '1px solid var(--border-subtle)' });
      put(a, K.L(label, t), K.sp(), K.ic('chevron-right', 'sm', 'accent-secondary'));
      a.addEventListener('click', e => { e.preventDefault(); act(); });
      put(c, a);
    }
    return c;
  }
  function iconBtn(icon, label, act, size) {
    const a = K.el('a'); a.href = '#'; a.setAttribute('role', 'button'); a.setAttribute('aria-label', label);
    put(a, K.ic(icon, size || 'sm', 'accent-secondary'));
    a.addEventListener('click', e => { e.preventDefault(); act(e); });
    return a;
  }

  /* ── The hub: who we speak as, the conversations, the live events ───────── */
  const hub = { status: null, net: null, key: null, rooms: [], rally: null, activity: {}, at: 0, presence: {}, known: false, sharing: null, health: { ok: true }, steps: null, typing: {},
    handlers: new Set(), viewing: new Map(), browsed: new Map(), refs: new Map(), sent: [], me: null, stops: null, selfName: '', draft: null };
  try { hub.key = localStorage.getItem('structs.console.speak-as') || null; } catch (e) { /* private mode */ }
  const listed = r => r && !r.system && !r.sim_match && !r.superseded;
  const unreadTotal = () => hub.rooms.filter(r => listed(r) && r.joined).reduce((n, r) => n + (Number(r.unread) || 0), 0);
  const objectOf = room => { const m = /^#(?:planet|fleet)-(\d{1,2}-\d{1,9}):/.exec((room && room.canonical_alias) || ''); return m ? m[1] : null; };
  /* The object a room is about, for its name and mark in the list: its address, else a name that is only an id ("Planet 2-22432"). */
  const OBJ_NAME = /^(?:planet|fleet) ((?:2|9)-\d{1,9})$/i;
  const aboutOf = room => objectOf(room) || ((OBJ_NAME.exec(String((room && room.name) || '').trim()) || [])[1] || null);
  /* A battle's own room ("Live · Spearpoint"). It says LIVE only while its lobby can still be open, and is STALE
     after the week Sim gives a battle nobody answered (simCard's rule). A room whose age is not known is left as named. */
  const LIVE = /^live\s*·\s*/i;
  function liveOf(room) {
    const n = String((room && room.name) || '').trim();
    if (!LIVE.test(n)) return null;
    const at = Number(room.created_ts) || heardAt(room) || 0, age = at ? Date.now() - at : NaN;
    return { name: n.replace(LIVE, ''), at, age, fresh: !at || age <= SIM_FRESH_MS, stale: age > SIM_STALE_MS };
  }
  function roomName(room) {
    if (!room) return '—';
    if (hide.on) {
      if (room.section === 'direct') return K.up(nameOf(room.name, room.player_id));
      if (!hide.rooms.has(room.room_id)) hide.rooms.set(room.room_id, 'ROOM ' + (hide.rooms.size + 1));
      return hide.rooms.get(room.room_id);
    }
    const n = K.up(named(room) || room.canonical_alias || unnamed(room));
    return room.section === 'direct' || aboutOf(room) || n.startsWith('#') ? n : '#' + n;
  }
  /* A room's own name. The chat layer answers "Untitled room" for one with no name, no address and nobody else
     in it to be named after (matrix/client.rs): that is no name at all, and several of them read alike (W4). */
  function named(room) {
    const n = String((room && room.name) || '').trim(), m = OBJ_NAME.exec(n), live = liveOf(room);
    /* A planet's or a fleet's room is named after its id ("Planet 2-8812", "Fleet 9-194"): it is said by the planet's
       name, else by whose it is; the id stays on the row's second line and its title. */
    if (m) return objectName(m[1]);
    if (live) return (live.fresh ? 'Live · ' : 'Battle · ') + live.name;
    return n && !/^untitled room$/i.test(n) ? n : '';
  }
  /* What an unnamed room is called instead: the object it is about, who asked you in, or how many are in it. */
  function unnamed(room) {
    const obj = objectOf(room);
    if (obj) return K.up(objectName(obj));
    if (room.invited_by) return 'ROOM FROM ' + nameOf(room.invited_by);
    const n = Number(room.members) || 0;
    return n > 1 ? 'ROOM OF ' + K.num(n) : 'EMPTY ROOM';
  }
  const roomHash = (room, tail) => '#comms/' + enc(hub.key) + '/' + enc(room.room_id) + (tail ? '/' + tail : '');
  /* Who the chat account speaks as: the player id, and the name the chat service knows them by. */
  function speaker() {
    const net = hub.net || {}, prof = (hub.status && hub.status.profile) || null, mine = prof && (!prof.user_id || prof.user_id === net.user_id);
    const id = net.as_player || pidOf(net.user_id) || (hub.me && hub.me.player_id) || '';
    const name = (mine && (prof.display_name || prof.displayname)) || (!net.as_player && hub.me && hub.me.name) || '';
    if (mine) learn(id, prof.pfp_attrs);
    return { id, name: name && name !== id ? name : '' };
  }
  const presenceOf = pid => { const p = pid && hub.presence[pid]; return !p ? null : p.state === 'online' ? 'here' : p.state === 'unavailable' ? 'away' : 'off'; };
  /* When a person last spoke in a room (the app reads it from what sync holds); 0 when it has not said. */
  const talkAt = r => { const a = r && hub.activity[r.room_id]; return (a && Number(a.last_talk_ts)) || 0; };
  /* When a room last heard anything: a person, else a machine line. One rule for the age on every row. */
  function heardAt(r) { const a = r && hub.activity[r.room_id]; return talkAt(r) || (a && Number(a.last_ts)) || 0; }
  /* A room nothing was ever said in, and a battle room gone stale, are QUIET: one folded group at the foot of the
     list. Never a pinned room, the guild's own, one with unread, or any room while the app has said nothing of
     activity at all (then nothing is known to be empty). Nothing is left or deleted. → '' | 'empty' | 'stale' */
  function quietOf(room) {
    if (!room || !room.joined || room.home_rank != null || room.room_id === hub.rally || Number(room.unread) > 0 || room.mention) return '';
    const live = liveOf(room);
    if (live && live.stale) return 'stale';
    /* A battle room whose lobby can still be open is not folded away, though nothing has been said in it yet. */
    if (live && live.fresh) return '';
    /* Empty: nothing heard in it at all, or a room with no name and nobody else in it that no person spoke in. */
    if (!Object.keys(hub.activity || {}).length) return '';
    return !heardAt(room) || (!talkAt(room) && !named(room) && !room.canonical_alias && !room.invited_by && !(Number(room.members) > 1)) ? 'empty' : '';
  }
  /* The conversation Messages opens on: one that named you, one with unread, the one a person spoke in last,
     the guild's own room, then the pinned order. Never a room only machines write in while people talk elsewhere. */
  function opening() {
    const rank = r => (r.home_rank == null ? 99 : r.home_rank);
    return hub.rooms.filter(r => listed(r) && r.joined).sort((a, b) => ((b.mention ? 1 : 0) - (a.mention ? 1 : 0)) || ((b.unread > 0 ? 1 : 0) - (a.unread > 0 ? 1 : 0)) || (talkAt(b) - talkAt(a))
      || ((b.room_id === hub.rally ? 1 : 0) - (a.room_id === hub.rally ? 1 : 0)) || (rank(a) - rank(b)))[0] || null;
  }
  const tell = (name, p) => { for (const h of [...hub.handlers]) { try { h(name, p || {}); } catch (e) { /* one view must not stop the others */ } } };
  Shell.hideNames = () => hide.on;
  function setHide(on) { hide.on = !!on; try { localStorage.setItem(HIDE_KEY, hide.on ? '1' : '0'); } catch (e) { /* private mode */ } tell('hub::hide'); }

  let recount = 0;
  function countSoon() { clearTimeout(recount); recount = setTimeout(() => { Shell.state.counts.unread = hub.net && hub.net.logged_in ? unreadTotal() : Shell.state.counts.unread; Shell.refreshCounts(); }, 400); }
  function dispatch(name, p) {
    p = p || {};
    const mine = !p.guild_id || p.guild_id === hub.key;
    if (name === 'matrix::rooms' && mine && Array.isArray(p.rooms)) { hub.rooms = p.rooms; if (p.activity && typeof p.activity === 'object') hub.activity = p.activity; learnAll(p.rooms); countSoon(); }
    if (name === 'matrix::sync_health' && mine) hub.health = { ok: p.ok !== false, reason: p.reason || '', at: Date.now() };
    if (name === 'matrix::typing' && mine) hub.typing[p.room_id] = Array.isArray(p.names) ? p.names : [];
    if (name === 'matrix::status' && Array.isArray(p.steps)) hub.steps = { steps: p.steps, connecting: !!p.connecting, error: p.error || null, as_player: p.as_player || null };
    if (name === 'matrix::state' && hub.net && p.identities && p.identities[hub.key]) {
      const id = p.identities[hub.key];
      if (id.phase && id.phase !== hub.net.state) { hub.net.state = id.phase; hub.net.reason = id.reason || null; hub.net.logged_in = ['idle', 'live', 'stalled'].includes(id.phase) && !!hub.net.user_id; name = 'hub::account'; }
    }
    if (name === 'matrix::timeline' && mine) {
      learnAll(p.messages); maybePreview(p);
      /* What was just said moves the room up the order, before the next list arrives. */
      const said = (p.messages || []).filter(m => m && !machine(m) && ['text', 'emote'].includes(m.kind)).reduce((t, m) => Math.max(t, Number(m.ts) || 0), 0);
      if (said && p.room_id) { const a = hub.activity[p.room_id] || (hub.activity[p.room_id] = {}); a.last_talk_ts = Math.max(Number(a.last_talk_ts) || 0, said); }
    }
    tell(name, p);
  }
  function listen() {
    if (hub.stops) return;
    const ev = window.__TAURI__ && window.__TAURI__.event;
    if (!ev || !ev.listen) return;
    hub.stops = EVENTS.map(n => ev.listen(n, e => dispatch(n, e.payload)));
    window.addEventListener('beforeunload', () => { for (const s of hub.stops || []) Promise.resolve(s).then(f => typeof f === 'function' && f()).catch(() => {}); });
  }
  /* A view watches while it is on screen; the route's cleanup (or a closed dock) stops it. */
  function watch(handler, alive) {
    const h = (name, p) => { if (alive && !alive()) return void hub.handlers.delete(h); handler(name, p); };
    hub.handlers.add(h);
    return () => hub.handlers.delete(h);
  }
  /* The account and its conversations are asked for together; who is around follows on its own and repaints.
     What was read last stays on screen until the new reading lands. */
  async function load(key) {
    listen();
    const want = key || hub.key || undefined;
    const early = want ? S.commsRooms(want).catch(() => null) : null, mine = hub.me ? null : S.accountContext().catch(() => null);
    const status = await S.commsStatus(want);
    const nets = (status && status.networks) || [];
    const net = nets.find(n => n.guild_id === want) || nets.find(n => n.guild_id === status.selected) || nets[0] || null;
    if (!net || net.guild_id !== hub.key || !net.logged_in) { hub.rooms = []; hub.activity = {}; hub.rally = null; hub.loaded = false; }
    hub.status = status; hub.net = net; hub.key = net ? net.guild_id : null;
    /* Remembered, so the next cold read can ask for the account and its conversations at once. */
    if (hub.key) { try { localStorage.setItem('structs.console.speak-as', hub.key); } catch (e) { /* private mode */ } }
    if (mine) hub.me = await mine;
    if (net && net.logged_in) {
      const r = (early && want === hub.key && await early) || await S.commsRooms(hub.key);
      hub.rooms = (r && r.rooms) || []; hub.rally = (r && r.rally_room_id) || null; hub.activity = (r && r.activity && typeof r.activity === 'object' && r.activity) || {};
      hub.loaded = true; hub.at = Date.now(); learnAll(hub.rooms);
      speaker();
      const who = hub.key;
      S.commsPresence(who).then(p => { if (hub.key !== who) return; hub.presence = (p && p.presence) || {}; hub.known = !!(p && p.known); hub.sharing = p ? !!p.sharing : null; tell('hub::presence'); })
        .catch(() => { if (hub.key === who) { hub.presence = {}; hub.known = false; tell('hub::presence'); } });
    }
    return hub;
  }
  function speakAs(key) { hub.key = key; try { localStorage.setItem('structs.console.speak-as', key); } catch (e) { /* private mode */ } }
  async function refsFor(ids) {
    const want = ids.filter(id => !hub.refs.has(id));
    for (let i = 0; i < want.length; i += 8) {
      const chunk = want.slice(i, i + 8);
      try {
        const r = await S.objectSummaries(chunk), got = (r && r.refs) || [];
        for (const id of chunk) { const card = got.find(c => c.id === id) || null; hub.refs.set(id, { card, at: Date.now() }); if (card && card.kind === 'player') learn(id, card.pfp_attrs);
          /* Whose a planet is, for "<OWNER>'S PLANET" where it has no name of its own. */
          if (card && card.kind === 'planet' && card.owner && !card.planet_name && /^planet 2-\d{1,9}$/i.test(card.title || '') && K.places.setOwner) K.places.setOwner(id, card.owner.id, card.owner.name); }
      } catch (e) { /* a row that cannot be read is not drawn */ }
    }
    return want.length;
  }

  /* Rooms about an object are said by name: a planet by its own, else its owner's; a fleet by its owner's. What is
     not known yet is read once per list (planet names and owners in one read, then the cards of what is still
     unnamed), and the lists are drawn again when it lands. The same pass asks, once, whether your own planet
     has a room you are not in (a read: nothing is made or joined by it). */
  let namedFor = '';
  function nameRooms() {
    if (!hub.net || !hub.net.logged_in || !hub.loaded) return;
    const key0 = hub.key, me = mineId(), home = (hub.me && hub.me.planet_id) || '';
    const ids = [...new Set(hub.rooms.filter(r => listed(r) && (r.joined || r.invited)).map(aboutOf).filter(Boolean))];
    const key = [key0, me, home].concat(ids).join(' ');
    if (key === namedFor) return;
    namedFor = key;
    Promise.resolve(K.places.need(ids.concat(home ? [home] : []).filter(id => K.places.is(id)))).catch(() => {}).then(async () => {
      await refsFor(ids.filter(id => id[0] === '9' || !planetSaid(id)).concat(me ? [me] : []));
      const hid = home || ((hub.refs.get(me) || {}).card || {}).planet_id || '', hk = key0 + ' ' + hid;
      if (hub.key === key0 && K.places.is(hid) && !(hub.homeRoom && hub.homeRoom.key === hk) && !hub.rooms.some(r => objectOf(r) === hid && r.joined)) {
        try { const review = await S.commsObjectRoom(key0, hid, hub.net.user_id); hub.homeRoom = { key: hk, room: review && review.connected === true && review.room_id ? { room_id: review.room_id } : null }; }
        catch (e) { /* not known: the row is not drawn */ }
      }
      if (hub.key === key0) tell('hub::rooms');
    }).catch(() => {});
  }

  /* What is attached to the line goes with the player from one conversation to the next until it is sent or
     taken off (M2): attached in a direct conversation, it is still on the line in the guild's room. `about` is
     the object whose message icon was pressed: while it is attached (or its own room is on screen) the line
     offers where it can go. Kept ten minutes. */
  const CARRY_MS = 600000;
  function carried() { const c = hub.carry; if (c && Date.now() - c.at > CARRY_MS) hub.carry = null; return hub.carry || null; }
  function carry(ids, aboutId, owner) {
    const was = carried(), about = aboutId ? { id: aboutId, owner: owner || null } : was && was.about;
    hub.carry = ids.length || about ? { ids: ids.slice(0, 3), about: about || null, at: Date.now() } : null;
  }
  /* Where an object can be talked about: its own room (a planet, a fleet), its owner, the guild's room. */
  function destinations(c) {
    const id = c.about.id, card = (hub.refs.get(id) || {}).card, me = mineId(), out = [];
    if (/^(2|9)-/.test(id)) out.push({ key: 'room', label: K.up(card ? refTitle(card, id) === id ? objectName(id) : card.kind === 'fleet' ? objectName(id) : refTitle(card, id) : objectName(id)), open: { objectId: id }, is: (t, room) => (t.objectId || objectOf(room)) === id });
    const owner = [c.about.owner, card && card.owner && card.owner.id].find(p => PLAYER_ID.test(p || '') && p !== me);
    if (owner) {
      const oc = (hub.refs.get(owner) || {}).card, name = (oc && oc.title) || (card && card.owner && card.owner.id === owner && card.owner.name) || owner;
      out.push({ key: 'owner', label: K.up(nameOf(name, owner)), open: { playerId: owner }, is: (t, room) => (t.playerId || (room && room.section === 'direct' && room.player_id)) === owner });
    }
    const home = homeRoom();
    if (home) out.push({ key: 'guild', label: roomName(home), open: { roomId: home.room_id }, is: (t, room) => !!room && room.room_id === home.room_id });
    return out;
  }
  const homeRoom = () => hub.rooms.find(r => r.room_id === hub.rally && r.joined) || hub.rooms.filter(r => listed(r) && r.joined && r.section === 'local' && !objectOf(r)).sort((a, b) => (a.home_rank == null ? 99 : a.home_rank) - (b.home_rank == null ? 99 : b.home_rank))[0] || null;

  Shell.unreadSource = async () => {
    listen();
    if (hub.net && hub.net.logged_in && hub.loaded) return unreadTotal();
    const u = await S.unread();
    return Number(u && u.count) || 0;
  };

  /* ── Pieces ─────────────────────────────────────────────────────────────── */
  function reactionLabel(key) {
    const m = /^:([a-z-]+):$/.exec(key || '');
    if (m && ICONS.has(m[1])) return K.ic(m[1]);
    return K.L(K.up(String(key || '').replace(/^:|:$/g, '')).slice(0, 10));
  }
  /* The approved unfurl: one row per object, one verb, and the more menu. */
  function refRow(card, readAt, acts) {
    const wrap = css(K.col(), { gap: '0', alignSelf: 'stretch', marginTop: '2px' });
    wrap.dataset.ref = card.id;
    const box = K.el('div', 'bx sx-row sx-quiet');
    css(box, { padding: '3px var(--spacing-sm)' });
    const bad = card.kind === 'planet' && card.raided;
    /* A card's own sub-line names its owner: with names hidden it says what the thing is instead. */
    const plain = hide.on && (card.kind === 'player' ? masked(card.id) : !!card.owner) ? K.up(card.kind) : card.subtitle;
    const sub = card.kind === 'planet' ? (bad ? 'RAIDED · SHIELD ' + K.num(card.shield) : plain)
      : card.kind === 'fleet' ? (card.away ? 'AWAY' : 'ON STATION') + (card.location ? ' · ' + K.placeText(card.location) : '')
      : card.kind === 'struct' ? (card.destroyed ? 'DESTROYED' : plain) : plain;
    /* A player's row: the name, then the guild and the id once (a card whose only name is the id says it once, W2). */
    const person = card.kind === 'player' ? [masked(card.id) ? '' : guildOf(card), K.up(refTitle(card, card.id)) === K.up(card.id) ? '' : idText(card.id)].filter(Boolean).join(' · ') || 'PLAYER' : null;
    const names = css(flush(el1(K.up(refTitle(card, card.id))), el1(K.up(person || sub || idText(card.id) || card.kind), bad || card.destroyed ? 'destructive' : 'hint')), { flex: '1' });
    /* A planet said by name keeps its id on the row's title. */
    if (card.kind === 'planet' && planetSaid(card.id, card.planet_name)) names.title = K.placeText(card.id, card.planet_name, true);
    const icon = card.kind === 'player' ? pp(card.id, card.pfp_attrs, 22) : K.ibox(String(card.icon || 'icon-unknown').replace(/^icon-/, ''), bad ? 'accent-destructive' : null);
    const more = K.col(); more.hidden = true;
    const caret = iconBtn('menu', 'More for ' + card.id, () => {
      more.hidden = !more.hidden;
      if (more.hidden || more.childNodes.length) return;
      for (const r of card.rows || []) put(more, reading(r));
      put(more, line(K.L('READ ' + K.ago(readAt) + ' AGO', 'hint'), K.sp(), K.link('COPY ID', () => { try { navigator.clipboard.writeText(card.id); } catch (e) { /* no clipboard */ } })), menuRows(acts.more));
      css(more, { border: '1px solid var(--border-subtle)', borderTop: '0', padding: 'var(--spacing-xs) var(--spacing-sm)' });
    });
    put(box, icon, names, acts.verb ? K.link(acts.verb[0], acts.verb[1]) : null, caret);
    put(wrap, box, more);
    return wrap;
  }
  /* The line: a face, one field, SEND. The face is who you speak as (press it to switch). "#" in the field,
     or /ref, opens the picker that attaches an object without its id being typed; what is attached rides
     above the line and travels in the message, where it unfurls as a row like any object named in one.
     c: {ph, small, off, commands, complete(), onSend(text), onEscape(), onSpeakAs(key), nav(hash), named()} */
  function composer(c) {
    const field = inp('Message', c.ph || 'MESSAGE · # ATTACH · /HELP', '');
    css(field, { flex: '1 1 0', width: '0' });
    const i = field.field, hint = K.col(), chip = K.col(), tray = K.col(), pick = K.col(), refs = [];
    hint.hidden = true; css(hint, { gap: '0', border: '1px solid var(--border)', alignSelf: 'stretch' });
    pick.hidden = true; css(pick, { alignSelf: 'stretch', maxHeight: '190px', overflowY: 'auto' });
    let recall = -1, pseq = 0, first = null, byToken = false;
    /* E: an amount of Alpha riding the line until SEND signs it ({amount, from}); only where the line goes to one person. */
    let pay = null;
    const closePick = () => { pseq++; pick.hidden = true; pick.replaceChildren(); delete pick.dataset.open; first = null; byToken = false; };
    function paintTray() {
      tray.replaceChildren();
      if (pay) {
        const amt = inp('Amount of Alpha', 'α', pay.amount, v => { pay.amount = v; });
        css(amt, { width: '84px', flex: 'none' });
        const from = c.treasury && c.treasury() ? K.chips(K.chip('YOU', pay.from === 'you', () => { pay.from = 'you'; paintTray(); }), K.chip('TREASURY', pay.from === 'treasury', () => { pay.from = 'treasury'; paintTray(); })) : null;
        const row = css(K.tight(K.L('ATTACH · ALPHA', 'hint'), amt, K.L('α', 'hint'), from, K.sp(), iconBtn('close', 'Remove the amount', () => { pay = null; paintTray(); })), { gap: 'var(--spacing-sm)', padding: '0 var(--spacing-sm)', flexWrap: 'wrap' });
        row.dataset.pay = '1';
        put(tray, row);
      }
      if (!refs.length) return;
      put(tray, css(K.tight(K.L('ATTACHED', 'hint'), ...refs.map(id => {
        const card = (hub.refs.get(id) || {}).card;
        const b = css(K.tight(el1(K.up(refTitle(card, id))), iconBtn('close', 'Remove ' + id, () => { refs.splice(refs.indexOf(id), 1); paintTray(); if (c.onRefs) c.onRefs(refs.slice(), 'remove'); })), { gap: '2px', minWidth: '0', minHeight: '14px', padding: '0 var(--spacing-xs)', border: '1px solid var(--border-subtle)' });
        b.dataset.attached = id;
        return b;
      })), { gap: 'var(--spacing-sm)', flexWrap: 'wrap', padding: '0 var(--spacing-sm)' }));
    }
    /* A message unfurls three objects at most, so three is what a line carries. */
    function attach(id) {
      if (!ANY_ID.test(id || '') || refs.includes(id) || refs.length >= 3 || c.off) return false;
      refs.push(id); recent(id); paintTray();
      if (c.onRefs) c.onRefs(refs.slice(), 'attach');
      refsFor([id]).then(n => { if (n) paintTray(); });
      return true;
    }
    function choose(id) {
      if (byToken) i.value = i.value.replace(/(^|\s)#[^\s#]*$/, '$1');
      closePick(); attach(id); i.focus();
    }
    /* The picker: yours and recent before anything is typed; then people by name (with their planet and
       fleet), guilds by name, your structs by type, or the object an id names. */
    async function picker(q, token) {
      const mine = ++pseq, me = mineId(), guild = hub.key, out = css(K.col(), { alignSelf: 'stretch' }), live = () => mine === pseq && pick.isConnected;
      q = String(q || '').trim(); byToken = !!token; first = null;
      pick.hidden = false; pick.dataset.open = 'attach';
      const sec = K.sec('ATTACH', out); css(sec, { flex: 'none' });
      fill(pick, sec);
      const row = (id, group) => {
        const card = (hub.refs.get(id) || {}).card;
        if (!card || refs.includes(id)) return null;
        const a = K.el('a', 'ln'); a.href = '#'; a.dataset.pick = id; a.setAttribute('aria-label', 'Attach ' + K.up(card.kind) + ' ' + K.up(refTitle(card, id)));
        css(a, { minHeight: '18px', gap: 'var(--spacing-sm)', padding: '0 var(--spacing-xs)', alignSelf: 'stretch' });
        /* The kind and the id are said once: a title that already carries them ("PLANET 2-223") is enough. */
        const title = K.up(refTitle(card, id)), kind = K.up(card.kind), tail = group || idText(id) || '';
        put(a, card.kind === 'player' ? pp(id, card.pfp_attrs, 14) : K.ic(String(card.icon || 'icon-unknown').replace(/^icon-/, ''), 'sm', 'accent-secondary'), el1(title), title.startsWith(kind) ? null : K.L(kind, 'hint'), K.sp(), tail && !title.includes(tail) ? K.L(tail, 'hint') : null);
        a.addEventListener('click', e => { e.preventDefault(); choose(id); });
        if (!first) first = id;
        return a;
      };
      const group = (label, ids, tag) => { const rows = ids.map(id => row(id, tag)).filter(Boolean); if (rows.length) put(out, K.L(label, 'hint'), ...rows.slice(0, 6)); return rows.length; };
      const soft = p => Promise.resolve().then(p).catch(() => null);
      put(out, K.loading('READING'));
      try {
        if (!q) {
          const [energy, subs] = await Promise.all([soft(() => S.energy()), soft(() => S.energySubstations()), refsFor([me, hub.me && hub.me.guild_id].filter(Boolean))]);
          if (!live()) return;
          const my = (hub.refs.get(me) || {}).card || {};
          const stations = [energy && energy.substation && energy.substation.id].concat(((subs && subs.substations) || []).filter(s => s.owner === me).map(s => s.id)).filter((id, n, all) => ANY_ID.test(id || '') && all.indexOf(id) === n).slice(0, 4);
          const mineIds = [my.planet_id, my.fleet_id, ...stations, hub.me && hub.me.guild_id, me].filter(id => ANY_ID.test(id || ''));
          const seen = [...new Set((c.named ? c.named() : []).concat(recent()))].filter(id => !mineIds.includes(id)).slice(0, 6);
          await refsFor(mineIds.concat(seen));
          if (!live()) return;
          out.replaceChildren();
          let n = group('MINE', mineIds) + group('RECENT', seen);
          /* E: a deal they can sign: your offers, a rank your guild sells, an amount of Alpha (to one person). */
          const [offers] = await Promise.all([S.energyProviders ? soft(() => S.energyProviders()) : null]);
          if (!live()) return;
          const offerIds = ((offers && offers.providers) || []).filter(x => x && /^10-\d{1,9}$/.test(x.id || '') && (!x.owner || x.owner === me)).map(x => x.id).filter(id => !refs.includes(id)).slice(0, 3);
          await refsFor(offerIds);
          if (!live()) return;
          const deals = offerIds.map(id => row(id, 'OFFER')).filter(Boolean);
          const gid = hub.me && hub.me.guild_id;
          if (/^0-\d{1,9}$/.test(gid || '') && !refs.includes(gid) && (hub.refs.get(gid) || {}).card) { const r = row(gid, 'RANK FOR SALE'); if (r) { r.dataset.deal = 'rank'; deals.push(r); } }
          if (c.payTo && c.payTo() && !pay) {
            const a = K.el('a', 'ln'); a.href = '#'; a.dataset.deal = 'alpha'; a.setAttribute('aria-label', 'Attach an amount of Alpha');
            css(a, { minHeight: '18px', gap: 'var(--spacing-sm)', padding: '0 var(--spacing-xs)', alignSelf: 'stretch' });
            put(a, K.sic('alpha-matter'), el1('ALPHA'), K.sp(), K.L('AN AMOUNT', 'hint'));
            a.addEventListener('click', e => { e.preventDefault(); if (byToken) i.value = i.value.replace(/(^|\s)#[^\s#]*$/, '$1'); closePick(); pay = { amount: '', from: 'you' }; paintTray(); const f = tray.querySelector('[data-pay] input'); if (f) f.focus(); });
            deals.push(a);
          }
          if (deals.length) { put(out, K.L('A DEAL THEY CAN SIGN', 'hint'), ...deals); n += deals.length; }
          if (!n) put(out, K.empty('NOTHING TO ATTACH'));
        } else if (/^\d{1,2}-\d{1,9}$/.test(q)) {
          await refsFor([q]);
          if (!live()) return;
          out.replaceChildren();
          if (!group('OBJECT', [q])) put(out, K.empty('NOTHING BY THAT ID'));
        } else {
          const low = q.toLowerCase();
          const [people, servers, hulls] = await Promise.all([soft(() => S.people(guild, q)), soft(() => S.commsServers()), me ? soft(() => S.hullReadiness([me], 'all', 0)) : null]);
          if (!live()) return;
          const hits = ((people && people.people) || []).slice(0, 4).map(p => p.player_id), guilds = ((servers && servers.servers) || []).filter(s => String(s.name || '').toLowerCase().includes(low) || String(s.tag || '').toLowerCase().includes(low)).map(s => s.guild_id).slice(0, 3);
          const structs = ((hulls && hulls.rows) || []).filter(r => String(r.type || '').toLowerCase().includes(low)).map(r => r.id).slice(0, 4);
          learnAll(people && people.people);
          await refsFor(hits.concat(guilds, structs));
          if (!live()) return;
          const theirs = hits.flatMap(id => { const card = (hub.refs.get(id) || {}).card || {}; return [card.planet_id, card.fleet_id].filter(x => ANY_ID.test(x || '')).map(x => [x, id]); });
          await refsFor(theirs.map(x => x[0]));
          if (!live()) return;
          out.replaceChildren();
          let n = group('PEOPLE', hits);
          const rows = theirs.map(([id, owner]) => row(id, K.up(nameOf(((hub.refs.get(owner) || {}).card || {}).title, owner)))).filter(Boolean);
          if (rows.length) { put(out, K.L('THEIRS', 'hint'), ...rows.slice(0, 6)); n += rows.length; }
          n += group('GUILDS', guilds) + group('YOUR STRUCTS', structs);
          if (!n) put(out, K.empty('NOTHING BY THAT NAME'));
        }
      } catch (e) { if (live()) fill(out, K.failed(e, null, true)); }
    }
    /* Who you speak as: every identity that can send, from the face. */
    async function speakMenu() {
      if (pick.dataset.open === 'as') return closePick();
      const mine = ++pseq;
      pick.hidden = false; pick.dataset.open = 'as'; first = null; byToken = false;
      const out = css(K.col(), { alignSelf: 'stretch' }), sec = K.sec('SPEAK AS', out); css(sec, { flex: 'none' });
      fill(pick, sec); put(out, K.loading('READING'));
      try {
        const d = await identities();
        if (mine !== pseq) return;
        const me = (hub.me && hub.me.player_id) || '', rows = d.rows.filter(r => r.send || r.key === hub.key);
        fill(out, ...rows.map(r => {
          const on = r.key === hub.key, b = css(K.tight(pp(r.pid || me, null, 16), el1(r.pid ? K.up(r.name) : 'YOU', on ? 'primary' : null), r.pid ? K.L('REPLICANT', 'hint') : null, K.sp(),
            on ? K.B('SPEAKING', 'solid') : K.link('SPEAK AS', () => { closePick(); if (c.onSpeakAs) c.onSpeakAs(r.key); })), { minHeight: '18px', gap: 'var(--spacing-sm)', alignSelf: 'stretch' });
          b.dataset.speak = r.key;
          return b;
        }), K.tight(K.sp(), K.link('IDENTITY', () => (c.nav || Shell.go)('#comms/identity'))));
      } catch (e) { if (mine === pseq) fill(out, K.failed(e, null, true)); }
    }
    const submit = () => {
      const v = i.value.trim();
      /* E: with an amount attached, SEND opens its ticket; the line goes once the Alpha is sent. */
      if (pay && !c.off && v[0] !== '/') {
        const to = c.payTo && c.payTo(), amount = pay.amount, from = pay.from;
        if (!to) { pay = null; paintTray(); return; }
        return void Promise.resolve(ES.send(to.id, to.name, amount, from)).then(done => {
          if (!done) return;
          pay = null; paintTray();
          if (!i.value.trim() && !refs.length) i.value = 'SENT ' + String(amount).trim() + ' α';
          submit();
        });
      }
      if (c.off || (!v && !refs.length)) return;
      const cmd = /^\/(?:ref|attach)(?:\s+(.*))?$/i.exec(v);
      if (cmd) { i.value = ''; hints(); return void picker(cmd[1] || '', false); }
      i.value = ''; recall = -1; hints(); closePick();
      if (v[0] === '/') return void c.onSend(v);
      /* What is attached travels as the ids a message already unfurls. */
      const named = idsIn(v), body = [v].concat(refs.filter(id => !named.includes(id))).filter(Boolean).join(' ');
      refs.length = 0; paintTray();
      if (c.onRefs) c.onRefs([], 'sent');
      c.onSend(body);
    };
    function hints() {
      const v = i.value;
      hint.replaceChildren();
      hint.hidden = !(c.commands && /^\/\S*$/.test(v));
      const tok = v[0] === '/' || c.off || c.attach === false ? null : /(?:^|\s)#([^\s#]*)$/.exec(v);
      if (tok) picker(tok[1], true); else if (byToken) closePick();
      if (hint.hidden) return;
      for (const [cmd, arg] of c.commands.filter(x => x[0].startsWith(v.toLowerCase()))) {
        const r = css(K.tight(K.L(K.up(cmd)), K.sp(), K.L(arg, 'hint')), { minHeight: '18px', padding: '0 var(--spacing-sm)' });
        put(hint, r);
      }
      if (hint.firstChild) hint.firstChild.classList.add('sx-on'); else hint.hidden = true;
    }
    i.addEventListener('input', hints);
    i.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); if (pick.dataset.open === 'attach' && byToken) { if (first) choose(first); } else submit(); }
      else if (e.key === 'Tab' && i.value) {
        const v = i.value, cut = v.lastIndexOf(' ') + 1, token = v.slice(cut).toLowerCase();
        if (!token) return;
        const pool = cut === 0 && v[0] === '/' ? (c.commands || []).map(x => x[0]) : (c.complete ? c.complete() : []);
        const hit = pool.find(w => w.toLowerCase().startsWith(token) && w.toLowerCase() !== token);
        e.preventDefault();
        if (hit) { i.value = v.slice(0, cut) + hit + ' '; hints(); }
      } else if (e.key === 'ArrowUp' && hub.sent.length && (recall >= 0 || !i.value)) { e.preventDefault(); recall = Math.min(hub.sent.length - 1, recall + 1); i.value = hub.sent[hub.sent.length - 1 - recall]; }
      else if (e.key === 'ArrowDown' && recall >= 0) { e.preventDefault(); recall--; i.value = recall < 0 ? '' : hub.sent[hub.sent.length - 1 - recall]; }
      else if (e.key === 'Escape') {
        if (!pick.hidden) { if (byToken) i.value = i.value.replace(/(^|\s)#[^\s#]*$/, '$1'); closePick(); e.stopPropagation(); e.preventDefault(); }
        else if (c.onEscape && c.onEscape()) { e.stopPropagation(); e.preventDefault(); }
      }
    });
    const send = K.btn('SEND', 'primary', submit);
    const bar = K.el('div', 'bx sx-row'); css(bar, { gap: 'var(--spacing-sm)', padding: c.small ? 'var(--spacing-xs)' : 'var(--spacing-sm)' });
    const who = speaker(), said = K.up(who.name || who.id || 'YOU');
    const me = K.el('a'); me.href = '#'; me.style.flex = 'none'; me.dataset.speaker = who.id || ''; me.title = 'SPEAKING AS ' + said;
    me.setAttribute('role', 'button'); me.setAttribute('aria-haspopup', 'true'); me.setAttribute('aria-label', 'Speaking as ' + said + '. Switch who you speak as');
    put(me, pp(who.id, null, c.small ? 20 : 28));
    me.addEventListener('click', e => { e.preventDefault(); if (c.onSpeakAs) speakMenu(); else (c.nav || Shell.go)('#comms/identity'); });
    put(bar, me, field, send);
    const as = c.small || !who.id ? null : line(K.L('SPEAKING AS', 'hint'), el1(K.up(who.name || who.id), 'accent'), who.name ? K.L(who.id, 'hint') : null);
    if (as) as.dataset.speaking = who.id;
    const dest = K.col(); dest.dataset.to = '1';
    const node = css(K.col(pick, hint, chip, tray, dest, as, bar), { gap: '2px', alignSelf: 'stretch', flex: 'none' });
    if (c.off) { i.disabled = true; K.disable(send, true); }
    return { node, field: i, attach, dest, attached: () => refs.slice(), pick: q => picker(q, false), setChip(kind, who, text, clear) {
      chip.replaceChildren();
      if (!kind) return;
      const t = K.el('span', 'sui-text-tiny el', text); css(t, { color: 'var(--text-hint)', flex: '1' });
      put(chip, css(K.tight(K.L(kind, 'hint'), K.L(K.up(who), 'primary'), t, iconBtn('close', 'Cancel ' + kind.toLowerCase(), clear)), { gap: 'var(--spacing-sm)', padding: '0 var(--spacing-sm)', background: 'var(--surface-default)' }));
    } };
  }

  /* ── E: what a message lets you sign, in place ─────────────────────────────────────────────────────────────────
     A rental after RENT (renew, set power, end), the seller's LET <NAME> RENT on a guild-only offer, a person's
     ADD POWER / SEND / INVITE, a rank bought from a guild card. Every act signs through Shell.ticket over the
     conversation; nothing here navigates away. */
  const ES = {};
  const blockSecs = 5.28;
  ES.lasts = blocks => (Number(blocks) > 0 ? K.span(Number(blocks) * blockSecs) : '—');
  /* An agreement's cost: capacity (mW) × blocks × rate (base units per mW per block), exact. */
  ES.cost = (terms, blocks) => { try { return window.EnergyMath ? BigInt(window.EnergyMath.cost(terms.capacity, blocks, terms.rate)) : BigInt(String(terms.capacity)) * BigInt(blocks) * BigInt(String(terms.rate)); } catch (e) { return null; } };
  ES.coin = (base, denom) => (base == null ? '—' : /^ualpha$/.test(String(denom || 'ualpha')) ? K.alpha(Number(base) / 1e6).textContent : String(base) + ' ' + K.up(String(denom || '')));
  ES.watts = text => { const m = /^\s*([\d.,]+)\s*(gw|mw|kw|w)?\s*$/i.exec(String(text || '')), n = m ? Number(m[1].replace(/,/g, '')) : NaN; return n > 0 ? Math.round(n * ({ gw: 1e12, mw: 1e9, kw: 1e6, w: 1e3 }[(m[2] || 'w').toLowerCase()])) : 0; };
  const unconfirmed = (r, done) => ({ message: r && r.state === 'unconfirmed' ? 'UNCONFIRMED · ' + (r.reason || '') : done });
  async function termsOr(title, id) { try { return await S.agreementTerms(id); } catch (e) { Shell.ticket({ title, rows: [], refused: say(e) }); return null; } }
  /* RENEW: blocks added at the offer's rate, the new end — AgreementDurationIncrease. */
  ES.renew = async (id, a, max) => {
    const terms = await termsOr('RENEW RENTAL ' + id, id); if (!terms) return false;
    let add = 1000;
    const ends = K.L(''), cost = K.L(''), limit = K.L('');
    const paint = () => {
      const ok = Number.isSafeInteger(add) && add > 0, len = ok && a ? Number(a.end_block) - Number(a.start_block) + add : null;
      ends.textContent = ok ? 'IN ' + ES.lasts((Number(a && a.blocks_remaining) || 0) + add) : '—';
      cost.textContent = ok ? ES.coin(ES.cost(terms, add), terms.denom) : '—';
      limit.textContent = max && len != null ? (len <= max ? max.toLocaleString('en-US') + ' BLOCKS · FITS' : max.toLocaleString('en-US') + ' BLOCKS · TOO LONG') : '—';
    };
    const field = K.input('Blocks to add', 'BLOCKS', String(add), v => { add = Math.round(Number(String(v).replace(/,/g, ''))); paint(); });
    paint();
    return Shell.ticket({ title: 'RENEW RENTAL ' + id, verb: 'RENEW', w: 320,
      rows: [['RENTAL', id + ' · ' + K.watts(Number(terms.capacity)).textContent], ['ENDS NOW', 'IN ' + ES.lasts(a && a.blocks_remaining), 'warning'], ['ADD BLOCKS', field], ['ENDS AFTER', ends, 'primary'], ['COSTS', cost], max ? ['TERM LIMIT', limit] : null],
      sign: async () => {
        if (!(add > 0)) throw Error('Name the blocks to add.');
        return unconfirmed(await S.extendAgreement(terms, (BigInt(String(terms.end_block)) + BigInt(add)).toString(), () => true), 'RENEWED');
      } });
  };
  /* SET POWER: less runs longer at no cost, more runs shorter; more is shut when the term would fall under the
     offer's minimum — AgreementCapacityDecrease / Increase. */
  ES.setPower = async (id, a, min) => {
    const terms = await termsOr('SET POWER · RENTAL ' + id, id); if (!terms) return false;
    const now = Number(terms.capacity), left = Number(a && a.blocks_remaining) || 0;
    let mw = Math.max(1000, Math.round(now / 2000) * 1000);
    const ends = K.L(''), why = K.L('');
    const leftAfter = () => (mw > 0 ? Math.floor((left * now) / mw) : 0);
    const shut = () => (mw > now && min && leftAfter() < min ? 'THE TERM WOULD FALL UNDER THE OFFER\'S ' + min.toLocaleString('en-US') + ' BLOCKS' : '');
    const paint = () => { ends.textContent = mw > 0 ? 'IN ' + ES.lasts(leftAfter()) : '—'; why.textContent = shut() || (mw > now ? 'RUNS SHORTER' : 'RUNS LONGER'); };
    const field = K.input('Power', 'POWER · 250 W', K.watts(mw).textContent, v => { mw = ES.watts(v); paint(); });
    paint();
    return Shell.ticket({ title: 'SET POWER · RENTAL ' + id, verb: 'SET POWER', w: 320,
      rows: [['NOW', K.watts(now).textContent + ' · ENDS IN ' + ES.lasts(left)], ['SET TO', field], ['ENDS AFTER', ends, 'primary'], ['COSTS', 'NOTHING MORE'], ['SO', why]],
      sign: async () => {
        if (!(mw > 0) || mw === now) throw Error('Name a different power.');
        if (shut()) throw Error(shut());
        return unconfirmed(await S.changeAgreement(terms, 'capacity', String(mw), () => true), mw > now ? 'MORE POWER' : 'LESS POWER');
      } });
  };
  /* END: the power goes now, and the allocation with it — AgreementClose. */
  ES.end = async (id, a) => {
    const terms = await termsOr('END RENTAL ' + id, id); if (!terms) return false;
    return Shell.ticket({ title: 'END RENTAL ' + id, verb: 'END RENTAL', tone: 'destructive',
      rows: [['POWER', K.watts(Number(terms.capacity)).textContent], ['TIME LEFT UNUSED', ES.lasts(a && a.blocks_remaining)], ['YOU LOSE', K.watts(Number(terms.capacity)).textContent, 'warning'], a && a.allocation_id ? ['ENDS WITH IT', 'ALLOCATION ' + a.allocation_id] : null],
      sign: async () => unconfirmed(await S.changeAgreement(terms, 'close', null, () => true), 'ENDED') });
  };
  /* LET <NAME> RENT: that player may rent this guild-only offer; everyone else stays shut — PermissionGrantOnObject
     (the offer's rent right, by name, ADDED to whatever else they hold on it). */
  ES.letRent = async (provider, pid, name) => {
    const title = 'LET ' + K.up(name || pid) + ' RENT';
    let p;
    try { p = await S.objectGrantPreview(provider, pid, 262144); } catch (e) { return Shell.ticket({ title, rows: [], refused: say(e) }); }
    const rows = [['OFFER', provider], ['WHO', K.up(name || pid) + (name && name !== pid ? ' · ' + pid : '')], ['MAY', 'RENT FROM THIS OFFER'], ['EVERYONE ELSE', 'STILL GUILD ONLY'], ['COSTS', 'NOTHING']]
      .concat(((p && p.rows) || []).filter(r => Array.isArray(r) && r[0] != null).slice(0, 4).map(r => [r[0], r[1] == null ? '—' : String(r[1]), r[2] || null]));
    if (!p || !p.ok) return Shell.ticket({ title, rows, refused: K.up(String(((p && p.problems) || [])[0] || 'Not possible.')) });
    return Shell.ticket({ title, rows, verb: title, note: (p.warnings || [])[0] || null, sign: async () => { const r = await p.sign(); return { message: r && r.tx ? 'LET IN · ' + String(r.tx).slice(0, 10) : 'LET IN' }; } });
  };
  /* SEND Alpha to a person, from you (PlayerSend) or from a treasury you may spend (VaultSend). */
  ES.send = async (pid, name, given, from0) => {
    let me, ctx;
    try { ctx = await S.accountContext(); me = ctx && ctx.player_id; if (!PLAYER_ID.test(me || '')) throw Error('Account unavailable.'); } catch (e) { return Shell.ticket({ title: 'SEND TO ' + K.up(name || pid), rows: [], refused: say(e) }); }
    const guild = ctx.guild_id && /^0-\d{1,9}$/.test(ctx.guild_id) ? ctx.guild_id : null;
    let amount = given || '', from = from0 === 'treasury' && guild ? 'treasury' : 'you', pv = null, turn = 0;
    const lines = K.col();
    const mk = () => { const base = Math.round(Number(String(amount).replace(/,/g, '')) * 1e6); if (!(base > 0)) return null; const to = [{ player: pid, amount: base }]; return from === 'treasury' ? { act: 'guild_send', args: { guild, denom: 'ualpha', to } } : { act: 'send', args: { from: me, denom: 'ualpha', to } }; };
    async function read() {
      const mine = ++turn, m = mk();
      if (!m) { pv = null; return void lines.replaceChildren(); }
      let p = null, err = null;
      try { p = await S.previewTransfer(m.act, m.args); } catch (e) { err = e; }
      if (mine !== turn) return;
      pv = p && !p.refusal && !p.none_held ? { p, m } : null;
      lines.replaceChildren(...(err ? [K.alert(K.up(say(err)))] : p && (p.refusal || p.none_held) ? [K.alert(K.up((p.refusal && p.refusal.words) || 'NO HELD KEY CAN SIGN THIS'))] : p ? [K.kv('SIGNS AS', K.up((p.signs_as && p.signs_as.words) || 'YOU'))] : []));
    }
    const field = K.input('Amount of Alpha', 'α', String(amount), v => { amount = v; read(); });
    const pick = guild ? K.chips(K.chip('YOU', from === 'you', () => { from = 'you'; repaint(); }), K.chip('TREASURY', from === 'treasury', () => { from = 'treasury'; repaint(); })) : K.L('YOU');
    function repaint() { if (pick.replaceChildren && guild) pick.replaceChildren(K.chip('YOU', from === 'you', () => { from = 'you'; repaint(); }), K.chip('TREASURY', from === 'treasury', () => { from = 'treasury'; repaint(); })); read(); }
    read();
    return Shell.ticket({ title: 'SEND TO ' + K.up(name || pid), verb: 'SEND', w: 320,
      rows: [['AMOUNT · α', field], ['FROM', pick], ['TO', K.up(name || pid) + (name && name !== pid ? ' · ' + pid : '')], ['ARRIVES', 'AT ONCE · CANNOT BE TAKEN BACK', 'warning'], ['', lines]],
      sign: async () => {
        if (!pv) throw Error('Name the amount to send.');
        const r = await S.sendTransfer({ act: pv.m.act, args: pv.m.args, preview: pv.p, operator: me }, () => true);
        if (!r || r.ok !== true) throw Error((r && r.refusal && r.refusal.words) || 'Not confirmed.');
        return { message: (r.result && r.result.words) || 'SENT' };
      } });
  };
  /* INVITE a player to your guild: the rank and station they land on, that it costs them nothing — GuildMembershipInvite. */
  ES.invite = async (pid, name) => {
    let ctx, pv;
    const title = 'INVITE ' + K.up(name || pid);
    try { ctx = await S.accountContext(); if (!ctx || !/^0-\d{1,9}$/.test(ctx.guild_id || '')) throw Error('You are in no guild.'); pv = await S.guildPreview(ctx.guild_id, 'invite', { player: pid }); } catch (e) { return Shell.ticket({ title, rows: [], refused: say(e) }); }
    const im = (pv && pv.impact) || {}, as = (pv && pv.signed_as) || {};
    const rows = [['WHO', K.up(name || pid) + (name && name !== pid ? ' · ' + pid : '')], ['TO', K.up((hub.me && hub.me.guild_name) || ctx.guild_name || ctx.guild_id)], im.substation ? ['LANDS ON', im.substation] : null,
      Number.isFinite(im.share_now_mw) && Number.isFinite(im.share_after_mw) ? ['EACH THERE', K.watts(im.share_now_mw).textContent + ' → ' + K.watts(im.share_after_mw).textContent] : null,
      ['THEY PAY', 'NOTHING'], ['AS', as.player_id || ctx.player_id]];
    if (!pv || pv.ok !== true) return Shell.ticket({ title, rows, refused: ((pv && pv.problems) || []).join('; ') || 'Refused.' });
    return Shell.ticket({ title, rows, verb: 'INVITE', note: (pv.warnings || []).join(' · ') || null,
      sign: async () => { await S.guildApply({ guildId: ctx.guild_id, operator: ctx.player_id, action: 'invite', args: { player: pid }, preview: pv }); return { message: 'INVITED' }; } });
  };
  /* ADD POWER for a person short of it: an allocation from your spare to the station they are on — AllocationCreate + Connect. */
  ES.addPower = async (pid, name) => {
    const title = 'ADD POWER FOR ' + K.up(name || pid);
    let me, sid;
    try {
      const [ctx, prof] = await Promise.all([S.accountContext(), S.playerProfile(pid)]);
      me = ctx && ctx.player_id;
      const p = (prof && ((prof.entity && prof.entity.Player) || prof.player)) || {};
      sid = /^4-\d{1,9}$/.test(p.substationId || '') ? p.substationId : '';
      if (!PLAYER_ID.test(me || '')) throw Error('Account unavailable.');
    } catch (e) { return Shell.ticket({ title, rows: [], refused: say(e) }); }
    if (!sid) return Shell.ticket({ title, rows: [], refused: 'ON NO STATION' });
    let mw = 0, pv = null, turn = 0;
    const lines = K.col();
    async function read() {
      const mine = ++turn;
      if (!(mw > 0)) { pv = null; return void lines.replaceChildren(); }
      let r = null, err = null;
      try { r = await S.gridPreview('allocate', { source: me, to: sid, power_mw: mw }); } catch (e) { err = e; }
      if (mine !== turn) return;
      pv = r;
      const e = (r && r.effect) || {};
      lines.replaceChildren(...[e.station ? K.kv('EACH THERE', K.watts(e.station.share_mw).textContent + ' → ' + K.watts(e.station.share_after_mw).textContent, 'primary') : null,
        e.source ? K.kv('YOUR SPARE', K.watts(e.source.spare_mw).textContent + ' → ' + K.watts(e.source.spare_after_mw).textContent) : null,
        ...((r && r.problems) || []).map(x => K.alert(K.up(x))), err ? K.alert(K.up(say(err))) : null].filter(Boolean));
    }
    const field = K.input('Power', 'POWER · 21.6 KW', '', v => { mw = ES.watts(v); read(); });
    return Shell.ticket({ title, verb: 'ALLOCATE', w: 330,
      rows: [['FROM', 'YOU · YOUR SPARE'], ['TO', 'STATION ' + sid], ['POWER', field], ['THEN', lines], ['SIGNS', 'TWICE: NEW, CONNECT']],
      sign: async () => {
        if (!pv || pv.ok !== true) throw Error(((pv && pv.problems) || ['Name the power to add.']).join('. '));
        const r = await S.gridAct('allocate', { source: me, to: sid, power_mw: mw }, pv.review_key);
        if (!r || r.ok !== true) throw Error((r && r.error) || 'Not confirmed.');
        return { message: 'POWER ADDED' };
      } });
  };
  /* BUY RANK on a guild that sells one (BUY IN from outside it): the best rank on sale, at most the price quoted —
     GuildRankPurchase / GuildMembershipJoinByRankPurchase. */
  ES.buyRank = async (gid, label) => {
    const title = 'BUY RANK · ' + K.up(label || gid);
    let me, q;
    try {
      const ctx = await S.accountContext(); me = ctx && ctx.player_id;
      const first = await S.guildRankQuote(gid, 101), best = Number(first && first.minimum_rank) || 0;
      if (!(best > 0)) throw Error('This guild sells no rank.');
      q = best === 101 ? first : await S.guildRankQuote(gid, best);
    } catch (e) { return Shell.ticket({ title, rows: [], refused: say(e) }); }
    const token = K.up((q.denom_info && q.denom_info.display_name) || 'TOKENS'), units = v => (v == null ? '—' : (Number(v) / 1e6).toLocaleString('en-US', { maximumFractionDigits: 6 }));
    const rows = [['GUILD', K.up(label || gid)], ['RANK', (q.current_rank == null ? '—' : q.current_rank) + ' → ' + q.target_rank, 'primary'], ['PRICE', units(q.price) + ' ' + token], ['AT MOST', units(q.price) + ' ' + token], ['YOU HOLD', units(q.balance) + ' ' + token],
      !q.member && q.current_guild_id ? ['YOU LEAVE', q.current_guild_id, 'warning'] : null];
    if (q.ok !== true) return Shell.ticket({ title, rows, refused: q.refusal || 'Refused.' });
    return Shell.ticket({ title, rows, verb: q.member ? 'BUY RANK' : 'BUY IN',
      sign: async () => { const r = await S.guildRankPurchase({ guildId: gid, operator: me, quote: q }); return { message: r && r.tx && r.tx !== '(pending)' ? 'SENT · ' + String(r.tx).slice(0, 12) : 'SENT' }; } });
  };
  /* A person's acts by relationship: ADD POWER first when they are short of it, then SEND, then INVITE when they are
     outside your guild. The last line opens their one page here. */
  function personDo(pid, name, card) {
    if (!PLAYER_ID.test(pid || '') || pid === mineId()) return null;
    const short = ((card && card.rows) || []).some(r => r && /short of power/i.test(String(r.state || '')));
    const box = K.col(), acts = K.tight(), status = K.col();
    const run = f => () => Promise.resolve().then(f).catch(e => fill(status, K.failed(e)));
    put(acts, short ? K.btn('ADD POWER', 'primary', run(() => ES.addPower(pid, name))) : null, K.btn('SEND', short ? 'secondary' : 'primary', run(() => ES.send(pid, name))));
    acts.style.flexWrap = 'wrap'; acts.style.gap = 'var(--spacing-sm)';
    put(box, short ? K.L('SHORT OF POWER', 'warning') : null, acts, status);
    /* INVITE when they are in no guild of yours (read once). */
    Promise.all([S.accountContext(), S.playerProfile(pid)]).then(([ctx, prof]) => {
      const p = (prof && ((prof.entity && prof.entity.Player) || prof.player)) || {};
      if (!acts.isConnected && !box.parentNode) return;
      if (ctx && /^0-\d{1,9}$/.test(ctx.guild_id || '') && p.guildId !== ctx.guild_id) put(acts, K.btn('INVITE', p.guildId ? 'secondary' : 'primary', run(() => ES.invite(pid, name))));
    }).catch(() => { /* no invite offered */ });
    const sec = K.sec('DO', box);
    sec.dataset.do = pid;
    return sec;
  }
  /* ── end E ── */

  /* ── The conversation: one component for the window, the dock and a thread ──
     o: {target, compact, alive(), at, thread, root, onThread(message), onRoom(room), nav(hash)} */
  function conversation(o) {
    const t = o.target, compact = !!o.compact, net = hub.net, guild = hub.key, actor = net.user_id;
    let room = t.room || null, msgs = [], state = 'reading', failure = '', reply = null, editing = null, seen = null, newAt = null, dead = false,
      hasOlder = true, cursor = null, olderBusy = false, opened = null, picking = null, pinging = null, lseq = 0, marked = '', at = o.at || null;
    const notes = [], unfolded = new Set();
    const alive = () => !dead && o.alive();
    const joined = () => !!(room && room.joined);
    const nav = o.nav || (h => Shell.go(h));
    const box = css(K.col(), { flex: '1', minHeight: '0', gap: 'var(--spacing-sm)', alignSelf: 'stretch' });
    const top = K.col(), list = css(K.col(), { flex: '1', minHeight: '0', overflowY: 'auto', overflowX: 'hidden', gap: 'var(--spacing-sm)' }), under = K.col(); list.classList.add('sx-scroll-y');
    list.setAttribute('role', 'log'); list.setAttribute('aria-label', 'Messages');
    const comp = composer({
      small: compact, ph: o.thread ? 'REPLY' : compact ? 'MESSAGE' : 'MESSAGE · # ATTACH · /HELP', off: !!t.unavailable,
      commands: o.thread ? null : COMMANDS, onSend: submit, onSpeakAs: o.onSpeakAs, nav,
      /* E: the one person a direct conversation goes to (an amount of Alpha is sent to them), and whether a treasury may be spent from. */
      payTo: () => { const pid = room && room.section === 'direct' && PLAYER_ID.test(room.player_id || '') ? room.player_id : PLAYER_ID.test(t.playerId || '') ? t.playerId : null; return pid && pid !== mineId() ? { id: pid, name: nameOf(((hub.refs.get(pid) || {}).card || {}).title || (room && room.name) || pid, pid) } : null; },
      treasury: () => !!(hub.me && /^0-\d{1,9}$/.test(hub.me.guild_id || '')),
      complete: () => [...new Set(msgs.map(m => m.sender_name).filter(Boolean).concat(msgs.flatMap(m => idsIn(m.body))))],
      named: () => [...new Set(msgs.slice(-40).flatMap(m => idsIn(m.body)).reverse())],
      onEscape: () => { if (reply || editing) { reply = editing = null; comp.setChip(); return true; } return false; },
      onRefs: (ids, why) => { if (o.thread || !ready) return; const c = carried(), own = ownObject(); if (why === 'sent') hub.carry = null; else carry(ids.concat(c && own && c.ids.includes(own) ? [own] : [])); routes(); },
    });
    put(box, top, list, under, comp.node);
    /* This conversation's own object is its subject, never an attachment to itself. */
    const ownObject = () => t.objectId || objectOf(room) || '';
    let ready = false;
    if (!o.thread) {
      const c = carried(), own = ownObject();
      /* The offer of where it goes lasts while the object is attached, or while its own room is on screen. */
      if (c && c.about && !c.ids.includes(c.about.id) && c.about.id !== own) c.about = null;
      for (const id of [...new Set(((c && c.ids) || []).concat(o.draft || []))]) if (id !== own) comp.attach(id);
    }
    ready = true;
    /* TO: where the attached object goes. Picking one opens that conversation with it still attached. */
    function routes() {
      const c = carried(), own = ownObject();
      comp.dest.replaceChildren();
      if (o.thread || !o.onGo || !c || !c.about || !(c.ids.includes(c.about.id) || c.about.id === own)) return;
      const list = destinations(c);
      if (list.length < 2) return;
      const chips = K.chips(...list.map(d => { const on = d.is(t, room), a = K.chip(d.label, on, () => { if (on) return; const now = carried(); if (now) carry([...new Set(now.ids.concat(now.about ? [now.about.id] : []))]); o.onGo(d.open); }); a.dataset.dest = d.key; a.title = d.label; return a; }));
      put(comp.dest, css(K.tight(K.L('TO', 'hint'), chips), { gap: 'var(--spacing-sm)', padding: '0 var(--spacing-sm)', alignItems: 'flex-start' }));
    }
    if (!o.thread && carried() && carried().about) { routes(); const c = carried(); refsFor([c.about.id].concat(c.about.owner ? [c.about.owner] : [])).then(() => { const card = (hub.refs.get(c.about.id) || {}).card, ow = card && card.owner && card.owner.id; return ow ? refsFor([ow]) : 0; }).then(() => { if (alive()) routes(); }).catch(() => {}); }
    if (room) hub.viewing.set(box, room.room_id);

    function note(text) { notes.push({ local: 'note', event_id: '~n' + (++lseq), body: text, ts: Date.now() }); draw(); }
    function subject() {
      top.replaceChildren();
      const id = t.objectId || objectOf(room), ref = id && hub.refs.get(id), card = ref && ref.card;
      if (!card) return;
      const bad = card.kind === 'planet' && card.raided;
      const b = K.el('div', 'bx' + (bad ? ' sx-bad' : '')); css(b, { padding: 'var(--spacing-sm)' });
      b.dataset.subject = id;
      const owner = card.owner && card.owner.id;
      put(b, css(K.tight(K.ibox(String(card.icon || 'icon-planet').replace(/^icon-/, ''), bad ? 'accent-destructive' : null),
        css(flush((n => { if (card.kind === 'planet' && planetSaid(id, card.planet_name)) n.title = K.placeText(id, card.planet_name, true); return n; })(el1(K.up(refTitle(card, id)))), line(owner ? who(card.owner.name || owner, owner, 'hint') : el1(K.up(hide.on ? '' : card.subtitle || ''), 'hint'), K.sp(), bad ? K.B('RAIDED', 'destructive') : null)), { flex: '1' })), { minHeight: '22px' }));
      if (card.kind === 'planet' && Number.isFinite(Number(card.shield))) put(b, K.bar(Math.min(100, Number(card.shield)), 'struct-health-bar-health'), line(K.L('SHIELD ' + K.num(card.shield), 'hint'), K.L('ORE ' + K.up(card.ore_text || '—'), 'hint'), K.sp(), K.link('WATCH', () => Shell.map(card.id))));
      if (card.kind === 'fleet') put(b, line(K.L(card.away ? 'AWAY' : 'ON STATION', 'hint'), K.L(K.up(K.placeText(card.location || '')), 'hint'), K.sp(), K.link('VIEW', () => Shell.map(card.id))));
      put(top, b);
    }

    /* Structured kinds a message can carry. */
    function pingCard(m) {
      const p = m.ping, def = PINGS[p.kind] || PINGS.status, b = K.el('div', 'bx ' + def[4]);
      css(b, { marginTop: '2px', alignSelf: 'stretch', padding: 'var(--spacing-sm) var(--spacing-md)' });
      b.dataset.card = 'ping';
      const sid = p.kind === 'rally' ? p.raid && p.raid.planet : p.subject && p.subject.id, ref = sid && hub.refs.get(sid), card = ref && ref.card;
      let verb = null;
      if (p.kind === 'rally') verb = K.btn('ANSWER', 'primary', () => nav('#guild'));
      else if (sid && /^(2|9)-/.test(sid)) verb = K.link(p.kind === 'target' ? 'VIEW' : 'WATCH', () => Shell.map(sid));
      else if (p.kind === 'need_power') verb = K.link('OPEN', () => nav('#energy'));
      else if (p.kind === 'cluster_call') verb = K.link('OPEN', () => nav('#cluster/cluster'));
      else if (sid) verb = K.link('OPEN', () => Shell.dossier(sid));
      put(b, css(K.tight(K.ic(def[0], 'sm', def[3]), K.L(def[1], def[2]), K.sp(), verb), { minHeight: '18px' }));
      if (sid) put(b, line(el1(K.up(card ? card.title : sid), 'hint'), card && card.raided ? K.L('RAIDED', 'destructive') : null, K.sp(), p.kind === 'rally' && p.asks && p.asks.length ? K.L(K.up(p.asks.join(' · ')), 'hint') : null));
      for (const r of p.refs || []) { const c = hub.refs.get(r.id); put(b, line(K.L(K.up(r.kind), 'hint'), el1(K.up(c && c.card ? c.card.title : r.id)), K.sp(), K.link('OPEN', () => Shell.dossier(r.id)))); }
      for (const r of p.comparison || []) put(b, K.kv(K.up((idText(r.player_id) || nameOf('', r.player_id)) + (r.order_name ? ' · ' + r.order_name : '')), K.up(r.outcome || '—')));
      if (p.note) put(b, K.T(p.note));
      return b;
    }
    /* G1: an ask for power (Energy ▸ ASK THE GUILD): who, what they need, where it lands. ADD POWER where this player may
       add power for the guild (the ask stands in their Needs you), opening the same prefilled ticket; ANSWERED once a
       follow-up closed it. */
    function askCard(m) {
      const f = m.power_ask, b = K.el('div', 'bx'); css(b, { marginTop: '2px', alignSelf: 'stretch', padding: 'var(--spacing-sm) var(--spacing-md)' });
      b.dataset.card = 'power_ask';
      const answered = msgs.some(x => x.power_ask && x.power_ask.kind === 'done' && x.power_ask.ask === m.event_id), slot = K.tight();
      put(b, css(K.tight(K.ic('unpowered', 'sm', 'text-warning'), K.L('ASKS FOR POWER', 'warning'), K.sp(), answered ? K.B('ANSWERED') : slot), { minHeight: '18px' }),
        K.kv('NEEDS', K.LN(K.watts(Number(f.need_mw)), 'primary')), Number(f.short_mw) > 0 ? K.kv('SHORT BY', K.LN(K.watts(Number(f.short_mw)), 'warning')) : null,
        K.kv('STATION', K.link(f.station, () => Shell.open(f.station))));
      if (!answered && !m.self && S.powerAskState) S.powerAskState().then(st => {
        const a = alive() && st && Array.isArray(st.answerable) ? st.answerable.find(x => x && x.event_id === m.event_id) : null;
        if (!a || !window.NeedsView || !window.NeedsView.addPower) return;
        fill(slot, K.btn('ADD POWER', 'primary', () => window.NeedsView.addPower({ kind: 'power_ask', subject: { kind: 'player', id: a.player_id, label: a.name || whoOf(m) }, since_ms: a.at_ms,
          plan: { label: 'Add power', act: 'feed_player', args: { player_id: a.player_id, substation_id: a.substation_id, need_mw: a.need_mw, short_mw: a.short_mw, add_mw: a.add_mw, ask_event: a.event_id } } })));
      }).catch(() => {});
      return b;
    }
    function workCard(m) {
      const w = m.work, b = K.el('div', 'bx sx-on'); css(b, { marginTop: '2px', alignSelf: 'stretch', background: 'none' });
      b.dataset.card = 'work';
      const badge = K.col(), status = K.col();
      const go = K.btn('CONTRIBUTE', 'primary', async () => {
        K.disable(go, true); fill(status, K.loading('STARTING'));
        try {
          const r = await S.acceptWork(guild, room.room_id, m.event_id, w);
          if (!alive()) return;
          fill(status, line(K.ic('success', 'sm', 'accent-primary'), K.L(r && r.already ? 'ALREADY CONTRIBUTING' : 'CONTRIBUTING', 'primary')));
        } catch (e) { if (!alive()) return; fill(status, K.failed(e)); K.disable(go, false); }
      });
      put(b, css(K.tight(K.ic('computer', 'sm', 'accent-primary'), K.L('CLUSTER CALL', 'primary'), K.sp(), badge), { minHeight: '18px' }),
        K.kv('PROOF', K.up(w.task + ' ' + w.object)), w.target ? K.kv('TARGET', w.target) : null, K.kv('CYCLE', K.num(w.block_start)), K.tight(K.link('OPEN', () => nav('#cluster/cluster')), K.sp(), go), status);
      S.workStatus(w).then(s => {
        if (!alive()) return;
        if (!s || !s.known) return void fill(badge, K.B('UNKNOWN'));
        const live = s.live && Number(s.current) === Number(w.block_start);
        fill(badge, K.B(live ? 'OPEN' : 'MOVED ON', live ? 'default' : 'warning'));
        if (!live) K.disable(go, true);
      }).catch(() => { if (alive()) fill(badge, K.B('UNKNOWN')); });
      return b;
    }
    function simCard(m) {
      const f = m.sim, b = K.el('div', 'bx'); css(b, { marginTop: '2px', alignSelf: 'stretch' });
      b.dataset.card = 'sim';
      const acts = K.col(), out = f.outcome;
      const labels = { practice: 'PRACTICE', guest: 'JOIN', watch: 'WATCH' };
      const open = K.btn('OPEN', 'primary', async () => {
        K.disable(open, true); fill(acts, K.loading('READING'));
        try {
          const view = await S.simulation(guild, room.room_id, m.thread_root || m.event_id);
          if (!alive()) return;
          const roles = window.ConsoleSimulationRoles(view), best = (view.ladder || [])[0];
          fill(acts, view.live && view.live.state ? K.kv('MATCH', K.up(view.live.state)) : null, best ? K.kv('BEST', K.up(nameOf(best.name || best.sender, best.player_id || pidOf(best.sender), best.sender === view.me) + ' · ' + ((best.outcome && best.outcome.time) || '—'))) : null,
            roles.length ? K.tight(K.sp(), ...roles.map(role => { const a = K.btn(labels[role], 'primary', async () => {
              K.disable(a, true);
              try { await S.openSimulation(view, role, alive); if (alive()) put(acts, line(K.ic('success', 'sm', 'accent-primary'), K.L('SIMULATOR OPENED', 'primary'))); }
              catch (e) { if (alive()) { put(acts, K.failed(e)); K.disable(a, false); } }
            }); return a; })) : K.empty('NOT OPEN TO YOU'));
          open.remove();
        } catch (e) { if (!alive()) return; fill(acts, K.failed(e)); K.disable(open, false); }
      });
      /* The badge is the battle's state as Sim lists it, not its kind (W3): a live invite is LIVE only while its
         lobby can still be open, a challenge nobody answered in a week is STALE, and neither then leads with OPEN. */
      const age = Date.now() - Number(m.ts), old = f.kind !== 'result' && Number.isFinite(age) && age > SIM_STALE_MS;
      const badge = f.kind === 'result' ? K.B('RESULT') : old ? K.B('STALE') : f.kind === 'invite' ? (age <= SIM_FRESH_MS ? K.B('LIVE', 'warning') : K.B('INVITE')) : K.B('SIMULATION', 'warning');
      b.dataset.sim = f.kind === 'result' ? 'result' : old ? 'stale' : f.kind === 'invite' ? (age <= SIM_FRESH_MS ? 'live' : 'invite') : 'challenge';
      if (old) { open.textContent = 'SEE BATTLE'; open.classList.remove('sui-mod-primary'); open.classList.add('sui-mod-secondary'); }
      put(b, css(K.tight(K.ic('smart-weapon', 'sm', 'accent-secondary'), el1(K.up(f.name || 'BATTLE')), K.sp(), old ? K.L(K.ago(Number(m.ts)) + ' OLD', 'hint') : null, badge), { minHeight: '18px' }),
        K.kv(f.kind === 'result' ? 'RESULT' : f.kind === 'invite' ? 'INVITE' : 'CHALLENGE', K.up(f.difficulty || '—')),
        Array.isArray(f.units) ? K.kv('UNITS', f.units.join(' V ')) : null,
        out ? K.kv(K.up(out.verdict || 'RESULT'), K.up((out.time || '—') + ' · LOST ' + K.num(out.lost)), out.winner === 'player' ? 'primary' : 'destructive') : null,
        K.tight(K.sp(), open), acts);
      return b;
    }
    /* A power offer named in a message. Its maths is the Market's: capacity is asked in watts and held in
       whole milliwatts, the cost is rate × milliwatts × blocks, exact (a large rent passes 2^53), and the
       power lands on a substation the player picks. window.EnergyMath (the Energy area) does the sum and
       says where power can land; where that file is not loaded the same sum is done here and the choice is
       the station the player is joined to and the ones they own. The rent itself is the Market's own act. */
    function dealCard(card) {
      const p = card.provider || {}, b = K.el('div', 'bx'); css(b, { marginTop: '2px', alignSelf: 'stretch' });
      b.dataset.card = 'deal';
      const int = v => (Number.isSafeInteger(v) && v >= 0 ? v : null), terms = ['rate_amount', 'capacity_min', 'capacity_max', 'duration_min', 'duration_max'];
      const sound = terms.every(k => int(p[k]) != null) && !!p.rate_denom && p.capacity_min <= p.capacity_max && p.duration_min <= p.duration_max;
      const open = card.policy ? card.policy === 'openMarket' && p.open !== false : !!p.open;
      const state = open ? ['OPEN', 'default'] : card.policy === 'guildMarket' ? ['GUILD ONLY', 'warning'] : ['CLOSED', 'warning'];
      const micro = /^u/.test(p.rate_denom || '');
      const coin = (cost, tone) => {
        if (cost == null) return K.L('—');
        if (p.rate_denom === 'ualpha') return K.alpha(Number(cost / 1000000n) + Number(cost % 1000000n) / 1e6, tone, { exact: cost <= BigInt(Number.MAX_SAFE_INTEGER) });
        const whole = micro ? cost / 1000000n : cost, part = micro ? String(cost % 1000000n).padStart(6, '0').replace(/0+$/, '') : '';
        return K.L(whole.toLocaleString('en-US') + (part ? '.' + part : '') + ' ' + K.up(p.denom_label || p.rate_denom || ''), tone);
      };
      const owner = card.owner && card.owner.id;
      put(b, css(K.tight(K.ic('unpowered', 'sm', 'accent-secondary'), K.L('POWER OFFER'), owner ? who(card.owner.name || owner, owner, 'hint') : null, K.sp(), K.B(state[0], state[1])), { minHeight: '18px' }));
      if (!sound || !open) {
        for (const r of card.rows || []) put(b, reading(r));
        /* E: the seller's own guild-only offer in a conversation with someone: let that one player rent it. */
        const other = room && room.section === 'direct' && PLAYER_ID.test(room.player_id || '') ? room.player_id : PLAYER_ID.test(t.playerId || '') ? t.playerId : null;
        const mineOffer = owner && (owner === mineId() || owner === (hub.me && hub.me.player_id));
        const otherName = other ? nameOf(((hub.refs.get(other) || {}).card || {}).title || (room && room.name) || other, other) : '';
        const let_ = mineOffer && card.policy === 'guildMarket' && other && other !== owner ? K.btn('LET ' + K.up(otherName) + ' RENT', 'primary', () => ES.letRent(card.id, other, otherName)) : null;
        if (let_) { let_.dataset.letRent = other; put(b, K.kv('WHO MAY RENT', 'GUILD ONLY', 'warning')); }
        put(b, K.tight(K.link('MARKET', () => nav('#energy/market/' + enc(card.id))), K.sp(), K.link('AGREEMENTS', () => nav('#energy/offers')), let_));
        return b;
      }
      let watts = Math.ceil(p.capacity_min / 1000), dur = p.duration_min, land = null, ground = null;
      const facts = K.col(), where = K.col(), status = K.col();
      const cap = inp('Capacity in watts', '', String(watts), v => { watts = Math.round(Number(v)); paint(); }), blk = inp('Blocks', '', String(dur), v => { dur = Math.round(Number(v)); paint(); });
      css(cap, { width: '84px' }); css(blk, { width: '84px' });
      const mw = () => (Number.isSafeInteger(watts) && watts > 0 ? watts * 1000 : null);
      const fits = () => mw() != null && Number.isSafeInteger(mw()) && mw() >= p.capacity_min && mw() <= p.capacity_max && Number.isSafeInteger(dur) && dur >= p.duration_min && dur <= p.duration_max;
      const EM = window.EnergyMath;
      const cost = () => (!fits() ? null : EM && typeof EM.cost === 'function' ? BigInt(EM.cost(mw(), dur, p.rate_amount)) : BigInt(p.rate_amount) * BigInt(mw()) * BigInt(dur));
      const go = K.btn('RENT', 'primary', () => {
        const capacity = mw(), duration = dur, total = cost(), onto = land, me = ground && ground.e && ground.e.player_id;
        if (total == null || !onto || !me) return;
        const secs = Number(ground.e.block_secs) || 0;
        Shell.ticket({ title: 'Rent power', verb: 'RENT',
          rows: [['PROVIDER', card.id], owner ? ['FROM', K.up(nameOf(card.owner.name || owner, owner))] : null, ['POWER', K.watts(capacity)], ['BLOCKS', duration.toLocaleString('en-US')], secs ? ['LASTS', K.span(duration * secs)] : null, ['LANDS ON', onto + (ground.seller ? ' · NOT THE SELLER\'S' : '')], ['TOTAL', coin(total), 'primary'],
            /* E: renting is two acts, and the second lands the power. */
            ['SIGNS', 'TWICE: RENT, THEN CONNECT'], ['THEN', K.watts(capacity).textContent + ' ARRIVES AT ' + onto, 'primary']],
          sign: async () => { if (onto === ground.seller) throw Error('Cannot land on ' + onto + ', the seller\'s station (source_destination_match). Pick another station.'); const r = await S.rentEnergy(Object.assign({ player: me, substation: onto, provider: card.id, capacity, duration, terms: Object.fromEntries(terms.concat('rate_denom').map(k => [k, p[k]])) }, onto === ground.joined ? {} : { landing: onto }), alive); return { message: r.note || 'RENTED' + (r.agreement_id ? ' · ' + r.agreement_id : '') }; },
        }).then(done => { if (done && alive()) { fill(status, line(K.ic('success', 'sm', 'accent-primary'), K.L('RENTED · LANDS ON ' + onto, 'primary'), K.sp(), K.link('AGREEMENTS', () => nav('#energy/offers')))); readRental(); } });
      });
      function paint() {
        const total = cost(), short = total != null && p.rate_denom === 'ualpha' && ground && ground.e && Number.isFinite(Number(ground.e.wallet_g)) && Number(total) > Number(ground.e.wallet_g) * 1e6;
        fill(facts,
          K.kv('POWER', K.up(K.watts(p.capacity_min).textContent + '–' + K.watts(p.capacity_max).textContent), mw() == null || mw() < p.capacity_min || mw() > p.capacity_max ? 'destructive' : 'hint'),
          K.kv('BLOCKS', p.duration_min.toLocaleString('en-US') + '–' + p.duration_max.toLocaleString('en-US'), !Number.isSafeInteger(dur) || dur < p.duration_min || dur > p.duration_max ? 'destructive' : 'hint'),
          K.kv('RATE · KW · BLOCK', p.rate_denom === 'ualpha' ? K.alpha(p.rate_amount) : p.rate_amount + ' ' + K.up(p.denom_label || p.rate_denom)),
          K.kv('YOU SEND', coin(total, 'primary')),
          short ? K.kv('YOU HAVE', K.alpha(Number(ground.e.wallet_g), 'destructive')) : null);
        K.disable(go, total == null || !land);
      }
      /* Where it lands: read once per card, joined first. */
      function paintWhere() {
        if (!ground) return void fill(where, K.kv('LANDS ON', K.L('READING', 'hint')));
        if (ground.failed) return void fill(where, K.failed(ground.failed, () => { ground = null; paintWhere(); readGround(); }, true));
        const joined = ground.joined, all = ground.all;
        if (!all.includes(land)) land = all[0] || null;
        /* R10E: the seller's own station is never a landing; on it with nowhere else, the fix is to connect elsewhere. */
        if (!all.length && ground.seller && joined === ground.seller) fill(where, K.kv('LANDS ON', 'NOWHERE BUT ' + ground.seller, 'destructive'), K.tight(K.L('THE SELLER\'S STATION', 'hint'), K.sp(), K.link('CONNECT TO ANOTHER STATION', () => nav('#energy/stations'))));
        else if (!all.length) fill(where, K.kv('LANDS ON', 'NOT CONNECTED', 'destructive'));
        else if (all.length === 1) fill(where, K.kv('LANDS ON', K.link(all[0], () => nav('#energy/stations/' + all[0]), 'primary')));
        else { const pick = K.chips(...all.slice(0, 6).map(id => K.chip(id + (id === joined ? ' · JOINED' : ''), id === land, () => { land = id; paintWhere(); paint(); }))); pick.dataset.landing = '1'; fill(where, K.L('LANDS ON', 'hint'), pick); }
        paint();
      }
      /* R10E: the station the offer sells from (its card, else the Market's row): a rental can never land there. */
      const STATION = /^4-\d{1,9}$/;
      const sellerOf = () => (STATION.test(p.substation_id || '') ? Promise.resolve(p.substation_id) : Promise.resolve().then(() => (S.energyMarket ? S.energyMarket() : null)).catch(() => null)
        .then(m => { const o = m && Array.isArray(m.providers) ? m.providers.find(x => x && x.id === card.id) : null, id = o && o.provider && o.provider.substation_id; return STATION.test(id || '') ? id : null; }));
      function readGround() {
        const read = sellerOf().then(seller => Promise.all([seller, S.energy(), EM && typeof EM.landing === 'function' ? EM.landing(seller).then(rows => rows.map(s => s.id)) : S.energySubstations().catch(() => null).then(subs => ((subs && subs.substations) || []).filter(s => !s.closing).map(s => ({ id: s.id, owner: s.owner })))]));
        read.then(([seller, e, rows]) => {
          if (!alive()) return;
          const joined = (e.substation && e.substation.id) || null, more = rows.map(s => (typeof s === 'string' ? s : s.owner === e.player_id ? s.id : null));
          ground = { e, joined, seller, all: [joined].concat(more).filter((id, n, list) => STATION.test(id || '') && id !== seller && list.indexOf(id) === n) };
          paintWhere();
          readRental();
        }).catch(e => { if (!alive()) return; ground = { failed: say(e) }; paintWhere(); });
      }
      /* E: once rented, the card is the rental: power arrived, ends in, and RENEW · SET POWER · END sign here. */
      function readRental() {
        const me = ground && ground.e && ground.e.player_id;
        if (!me || !S.energyAgreements) return;
        Promise.resolve().then(() => S.energyAgreements(me, true)).then(ag => {
          const a = ((ag && ag.bought) || []).find(x => x && x.provider_id === card.id && x.active && (!x.owner || x.owner === me) && /^11-\d{1,9}$/.test(x.id || ''));
          if (a && alive()) rented(a);
        }).catch(() => { /* the card stays the offer */ });
      }
      function rented(a) {
        const again = pr => Promise.resolve(pr).then(done => { if (done && alive()) readRental(); });
        const end = K.btn('END', 'destructive', () => again(ES.end(a.id, a))), more = K.btn('SET POWER', 'secondary', () => again(ES.setPower(a.id, a, p.duration_min))), renew = K.btn('RENEW', 'primary', () => again(ES.renew(a.id, a, p.duration_max)));
        b.dataset.rental = a.id;
        fill(b, css(K.tight(K.ic('unpowered', 'sm', 'accent-secondary'), K.L('POWER OFFER'), owner ? who(card.owner.name || owner, owner, 'hint') : null, K.sp(), K.B('RENTED')), { minHeight: '18px' }),
          K.kv(K.watts(Number(a.capacity)).textContent + ' ARRIVED', ground && ground.joined ? ground.joined : '—', 'primary'),
          K.kv('RENTAL', a.id + ' · FOR YOU'),
          K.kv('ENDS IN', ES.lasts(a.blocks_remaining), Number(a.blocks_remaining) * blockSecs < 3600 ? 'warning' : null),
          K.tight(K.link('AGREEMENT', () => nav('#energy/offers/' + enc(a.id))), K.sp(), end, more, renew), status);
      }
      put(b, K.tight(K.L('CAPACITY · W', 'hint'), K.sp(), cap), K.tight(K.L('BLOCKS', 'hint'), K.sp(), blk), facts, where,
        K.tight(K.link('MARKET', () => nav('#energy/market/' + enc(card.id))), K.link('AGREEMENTS', () => nav('#energy/offers')), K.sp(), go), status);
      paint(); paintWhere(); readGround();
      return b;
    }
    function refActs(card) {
      const id = card.id, more = [['OPEN ' + K.up(refTitle(card, id).split(' ' + id).join('')), () => Shell.dossier(id)]];
      let verb = ['OPEN', () => Shell.dossier(id)];
      if (card.kind === 'planet' || card.kind === 'fleet') {
        verb = [card.kind === 'planet' ? 'WATCH' : 'VIEW', () => Shell.map(id)];
        more.unshift(['WATCH LIVE', () => Shell.map(id)], ['MESSAGES', () => nav('#comms/object/' + enc(id))]);
      } else if (card.kind === 'player') {
        verb = ['MESSAGE', () => nav('#comms/dm/' + enc(id))];
        if (card.planet_id) more.unshift(['WATCH PLANET', () => Shell.map(card.planet_id)]);
      } else if (card.kind === 'struct' && card.planet_id) more.unshift(['WATCH PLANET', () => Shell.map(card.planet_id)]);
      if (joined() && !o.thread) more.push(['PING ABOUT IT', () => { pinging = { kind: 'status', id }; drawPing(); }]);
      return { verb, more };
    }

    function reactions(m) {
      if (m.local || !String(m.event_id).startsWith('$')) return null;
      const rs = m.reactions || [];
      if (!rs.length && picking !== m.event_id) return null;
      const row = css(K.el('div'), { display: 'flex', flexWrap: 'wrap', gap: 'var(--spacing-xs)', marginTop: '2px' });
      const chip = (key, n, on) => {
        const c = K.el('a', 'rx' + (on ? ' sx-on' : '')); c.href = '#'; c.setAttribute('role', 'button');
        c.setAttribute('aria-label', 'React ' + key + (n ? ', ' + n : '')); c.setAttribute('aria-pressed', String(!!on));
        put(c, reactionLabel(key)); if (n) put(c, K.L(String(n)));
        c.addEventListener('click', e => { e.preventDefault(); react(m, key, !on, row); });
        return c;
      };
      for (const r of rs) put(row, chip(r.key, r.count, r.mine));
      if (picking === m.event_id) for (const k of QUICK.filter(k => !rs.some(r => r.key === k))) put(row, chip(k, 0, false));
      else if (joined()) { const a = K.el('a', 'rx'); a.href = '#'; a.setAttribute('aria-label', 'Add a reaction'); put(a, K.ic('add')); a.addEventListener('click', e => { e.preventDefault(); picking = m.event_id; draw(); }); put(row, a); }
      return row;
    }
    async function react(m, key, on, row) {
      if (row.dataset.busy) return;
      row.dataset.busy = '1';
      try {
        const r = await S.commsReact({ guildId: guild, roomId: room.room_id, userId: actor, eventId: m.event_id, key, on, current: alive });
        m.reactions = r.reactions; picking = null;
      } catch (e) { m.refusal = say(e); }
      if (alive()) draw();
    }
    function actions(m) {
      const own = m.self, items = [];
      if (joined()) items.push(K.link('REPLY', () => { reply = m; editing = null; opened = null; comp.setChip('REPLY TO', whoOf(m), clean(m.body), () => { reply = null; comp.setChip(); }); draw(); comp.field.focus(); }));
      if (joined() && !o.thread && o.onThread) items.push(K.link('THREAD', () => { opened = null; o.onThread(m); }));
      if (joined() && !(m.reactions || []).length) items.push(K.link('REACT', () => { picking = m.event_id; opened = null; draw(); }));
      if (room && room.can_pin_messages === true) { const on = (room.pinned || []).includes(m.event_id); items.push(K.link(on ? 'UNPIN' : 'PIN', () => moderate(m, on ? 'unpin' : 'pin'))); }
      if (own && ['text', 'emote'].includes(m.kind)) items.push(K.link('EDIT', () => { editing = m; reply = null; opened = null; comp.field.value = m.body; comp.setChip('EDITING', m.sender_name, m.body, () => { editing = null; comp.field.value = ''; comp.setChip(); }); draw(); comp.field.focus(); }));
      if (own || (room && room.can_redact_others === true)) items.push(K.link('DELETE', () => {
        Shell.ticket({ title: 'Delete message', verb: 'DELETE', tone: 'destructive', rows: [['from', whoOf(m)], ['sent', when(m.ts)], ['in', roomName(room)]], note: String(m.body).slice(0, 120),
          sign: () => S.commsModerate({ action: 'remove', guildId: guild, roomId: room.room_id, userId: actor, eventId: m.event_id, sender: m.sender, current: alive }) }).then(ok => { if (ok && alive()) { m.kind = 'notice'; m.body = 'message removed'; m.gone = true; draw(); } });
      }, 'destructive'));
      return line(...items);
    }
    async function moderate(m, action) {
      opened = null;
      try {
        const r = await S.commsModerate({ action, guildId: guild, roomId: room.room_id, userId: actor, eventId: m.event_id, sender: m.sender, current: alive });
        if (Array.isArray(r.pinned)) room.pinned = r.pinned;
        if (o.onRoom) o.onRoom(room, 'pins');
      } catch (e) { m.refusal = say(e); }
      if (alive()) draw();
    }
    function media(m) {
      const slot = K.col(), show = K.link('SHOW IMAGE', async () => {
        fill(slot, K.loading('READING'));
        try {
          const r = await S.commsMedia(guild, m.mxc, 320);
          if (!alive()) return;
          if (!r || !/^data:image\/(png|jpeg|gif|webp);base64,/.test(r.data_url || '')) throw Error('Image unavailable.');
          const img = K.el('img'); img.alt = 'Image from ' + (whoOf(m) || 'a player'); img.src = r.data_url;
          css(img, { maxWidth: '100%', maxHeight: '160px', alignSelf: 'flex-start', outline: '1px solid var(--border)' });
          fill(slot, img);
        } catch (e) { if (alive()) fill(slot, K.failed(e)); }
      });
      put(slot, show);
      return slot;
    }

    function extras(m, wide) {
      const out = [];
      if (m.reply_to && (m.reply_sender || m.reply_excerpt)) {
        const q = K.el('div', 'el'); css(q, { borderLeft: '2px solid var(--border)', paddingLeft: 'var(--spacing-sm)' });
        const tx = K.el('span', 'sui-text-tiny', ' ' + (m.reply_excerpt || '')); tx.style.color = 'var(--text-hint)';
        put(q, K.L(K.up(m.reply_sender ? nameOf(m.reply_sender) : ''), 'hint'), tx); out.push(q);
      }
      if (m.mxc) out.push(media(m));
      if (m.ping) wide.push(pingCard(m));
      if (m.work && m.work.kind === 'offer' && room) wide.push(workCard(m));
      if (m.sim && room) wide.push(simCard(m));
      if (m.power_ask && m.power_ask.kind === 'ask' && room) wide.push(askCard(m)); // G1
      if (m.invite && m.invite.kind === 'offer' && room) wide.push(window.GuildInvites.offer(m.event_id, { alive, guild: m.invite.guild, answers: msgs.filter(x => x.invite && x.invite.offer === m.event_id).length }));
      let rows = 0;
      for (const id of m.ping || m.invite || m.power_ask ? [] : idsIn(m.body)) {
        const ref = hub.refs.get(id);
        if (!ref || !ref.card || rows >= 3) continue;
        rows++;
        wide.push(ref.card.kind === 'provider' ? dealCard(ref.card) : refRow(ref.card, ref.at, refActs(ref.card)));
      }
      const rx = reactions(m); if (rx) out.push(rx);
      if (m.replies) out.push(line(K.link(m.replies.n + (m.replies.n === 1 ? ' REPLY' : ' REPLIES'), () => o.onThread && o.onThread(m)), K.L('LAST ' + hhmm(m.replies.last), 'hint')));
      if (m.local === 'echo' && m.state === 'sending') out.push(line(K.ic('in-progress', 'sm', 'text-warning'), K.L('WAITING TO SEND', 'warning')));
      if (m.local === 'echo' && m.state === 'failed') out.push(line(K.ic('alert', 'sm', 'accent-destructive'), el1('NOT SENT · ' + K.up(m.error).slice(0, 60), 'destructive'), K.sp(), K.link('RETRY', () => deliver(m)), K.link('DELETE', () => { msgs = msgs.filter(x => x !== m); draw(); }, 'destructive')));
      if (m.refusal) out.push(line(K.ic('alert', 'sm', 'accent-destructive'), el1(K.up(m.refusal).slice(0, 80), 'destructive')));
      if (opened === m.event_id) out.push(actions(m));
      return out;
    }
    function drawOne(m, prev) { const n = drawMsg(m, prev); n.dataset.event = m.event_id; return n; }
    function drawMsg(m, prev) {
      if (m.local === 'note') {
        const b = K.el('div', 'bx sx-quiet'); css(b, { borderStyle: 'dashed', padding: 'var(--spacing-xs) var(--spacing-sm)', alignSelf: 'stretch' });
        put(b, css(K.tight(K.L('ONLY YOU SEE THIS', 'hint')), { minHeight: '12px' }), K.T(m.body));
        return b;
      }
      if (m.invite && m.invite.kind !== 'offer' && !m.gone) { const a = window.GuildInvites.answered(m.invite); return eventLine(a[0], a[1] + ' · ' + hhmm(m.ts), a[2]); }
      if (m.power_ask && m.power_ask.kind === 'done' && !m.gone) { // G1: an ask answered
        const asked = msgs.find(x => x.event_id === m.power_ask.ask);
        return eventLine('success', 'POWER ADDED FOR ' + (asked ? whoOf(asked) : idText(m.power_ask.player) || nameOf('', m.power_ask.player)) + ' BY ' + whoOf(m) + ' · ' + hhmm(m.ts), 'primary');
      }
      if (m.kind === 'guild_plan') return eventLine('guild', m.body + ' · ' + (m.sender_name || ''));
      if (machine(m)) return eventLine(m.work.kind === 'done' ? 'success' : 'computer', (m.work.kind === 'done' ? 'PROOF SENT BY ' + (PLAYER_ID.test(m.work.helper || '') ? idText(m.work.helper) || nameOf('', m.work.helper) : whoOf(m)) : 'PROOF FOUND BY ' + whoOf(m)) + ' · ' + m.work.task + ' ' + m.work.object + ' · ' + hhmm(m.ts), m.work.kind === 'done' ? 'primary' : 'hint');
      if (m.kind === 'event' || m.gone || (m.kind === 'notice' && m.body === 'message removed')) return eventLine(m.kind === 'event' ? 'info' : 'close', m.kind === 'event' ? m.body + ' · ' + hhmm(m.ts) : 'MESSAGE REMOVED · ' + hhmm(m.ts));
      /* A battle message is its card: the words around its link say what the card says. */
      const wide = [], said = m.sim ? '' : clean(m.body), body = m.kind === 'emote' ? '* ' + whoOf(m) + ' ' + said : said;
      const text = m.ping || ((m.sim || m.invite || (m.power_ask && m.power_ask.kind === 'ask')) && room) ? null : K.T(body || '');
      if (text && m.kind === 'notice') text.style.color = 'var(--text-hint)';
      const ex = extras(m, wide);
      const run = prev && !isLine(prev) && prev.sender === m.sender && Math.abs(m.ts - prev.ts) < 300000 && dayOf(prev.ts) === dayOf(m.ts);
      const node = css(K.col(), { gap: '2px', alignSelf: 'stretch' });
      node.dataset.event = m.event_id;
      if (m.event_id === at) css(node, { background: 'var(--surface-player-highlight)', padding: 'var(--spacing-xs) 0' });
      const menu = !m.local && String(m.event_id).startsWith('$') && room ? iconBtn('menu', 'Actions for the message from ' + whoOf(m), () => { opened = opened === m.event_id ? null : m.event_id; draw(); }) : null;
      const size = compact ? 20 : 24, pid = m.player_id || pidOf(m.sender);
      if (run) {
        const c = css(K.col(css(K.el('div'), { display: 'flex', gap: 'var(--spacing-sm)', alignItems: 'flex-start' }), ...ex), { paddingLeft: (size + 8) + 'px', gap: '2px', alignSelf: 'stretch' });
        put(c.firstChild, css(K.col(text), { flex: '1' }), menu || '');
        put(node, c, ...wide);
      } else {
        /* Your own messages say YOU, once; anyone else's name and portrait open their dossier. */
        const head = line(m.self ? el1('YOU', 'accent') : who(m.sender_name || m.sender, pid, 'primary'), !m.self && m.sender_tag && !hide.on ? K.L(K.up(m.sender_tag), 'hint') : null, m.admin ? K.L('ADMIN', 'hint') : null,
          K.sp(), m.mentions_me ? K.L('NAMED YOU', 'warning') : null, m.edited ? K.L('EDITED', 'hint') : null, K.L(hhmm(m.ts), 'hint'), menu);
        const r = css(K.el('div'), { display: 'flex', gap: 'var(--spacing-md)', alignItems: 'flex-start', alignSelf: 'stretch' });
        put(r, m.self ? pp(pid, m.pfp_attrs, size) : face(pid, m.pfp_attrs, size, m.sender_name), css(K.col(head, text, ...ex), { flex: '1', gap: '2px', minWidth: '0' }));
        put(node, r, ...wide);
      }
      return node;
    }
    /* A run of machine lines is one quiet line with its count; pressing it shows each. */
    function machineFold(run) {
      const key = run[0].event_id, open = unfolded.has(key), names = [...new Set(run.map(whoOf))], tasks = [...new Set(run.map(m => m.work.task))];
      const a = K.el('a', 'ln'); a.href = '#'; a.dataset.fold = String(run.length); a.dataset.event = key; a.dataset.kind = 'event';
      a.setAttribute('role', 'button'); a.setAttribute('aria-expanded', String(open)); a.setAttribute('aria-label', run.length + ' proofs, ' + (open ? 'hide' : 'show'));
      css(a, { minHeight: '14px', gap: 'var(--spacing-sm)' });
      put(a, K.ic('computer', 'sm', 'text-hint'), el1(K.up(run.length + ' PROOFS · ' + names.slice(0, 2).join(', ') + (names.length > 2 ? ' +' + (names.length - 2) : '') + ' · ' + tasks.slice(0, 2).join(', ') + ' · ' + hhmm(run[0].ts) + '–' + hhmm(run[run.length - 1].ts)).slice(0, 90), 'hint'), K.sp(), K.ic(open ? 'caret-up' : 'caret-down', 'sm', 'text-hint'));
      a.addEventListener('click', e => { e.preventDefault(); if (open) unfolded.delete(key); else unfolded.add(key); draw(); });
      if (!open) return [a];
      return [a].concat(run.map(m => { const n = drawOne(m, null); n.style.paddingLeft = 'var(--spacing-lg)'; return n; }));
    }
    function shown() {
      /* Thread replies are counted on their root in the room, and drawn in the thread. */
      const tally = new Map(), out = [];
      for (const m of msgs) {
        if (!o.thread && m.thread_root && !m.local) { const x = tally.get(m.thread_root) || { n: 0, last: 0 }; x.n++; x.last = Math.max(x.last, m.ts); tally.set(m.thread_root, x); continue; }
        out.push(m);
      }
      for (const m of out) m.replies = tally.get(m.event_id) || null;
      return out.concat(notes).sort((a, b) => a.ts - b.ts);
    }
    function draw() {
      if (!alive()) return;
      const stick = list.scrollHeight - list.scrollTop - list.clientHeight < 24;
      list.replaceChildren();
      if (state === 'reading') put(list, skeleton(compact ? 4 : 6, true));
      else if (state === 'failed') put(list, K.failed(failure, loadTimeline));
      else {
        const all = shown();
        if (at) put(list, line(K.L('AROUND ' + when((msgs.find(m => m.event_id === at) || {}).ts), 'hint'), K.sp(), K.link('LATEST', () => { at = null; loadTimeline(); })));
        else if (joined() && hasOlder && msgs.length && !o.thread) put(list, line(K.sp(), olderBusy ? K.loading('READING') : K.link('EARLIER', older), K.sp()));
        if (o.thread && o.root) put(list, drawOne(Object.assign({}, o.root, { replies: null }), null), divider(msgs.length + (msgs.length === 1 ? ' REPLY' : ' REPLIES')));
        if (!all.length && !(o.thread && o.root)) put(list, K.empty(t.unavailable ? 'NO ROOM FOR THIS' : joined() || !room ? 'NO MESSAGES YET' : 'NOT JOINED'));
        let prev = null, day = '';
        const skip = new Set();
        for (const m of all) {
          if (skip.has(m)) continue;
          const d = dayOf(m.ts);
          if (d !== day && !o.thread) { put(list, divider(d)); day = d; prev = null; }
          if (newAt && m.event_id === newAt) { put(list, divider('NEW · ' + all.slice(all.indexOf(m)).filter(x => !x.self && !x.local).length, 'warning')); prev = null; }
          if (m.kind === 'event' && !m.gone) {
            /* The run ends at another kind of line, another thing done, the day's edge or the unread line. */
            const i = all.indexOf(m), run = [m];
            for (let j = i + 1; j < all.length; j++) { const x = all[j]; if (x.kind !== 'event' || x.gone || x.body !== m.body || dayOf(x.ts) !== d || x.event_id === newAt) break; run.push(x); }
            for (const x of run.slice(1)) skip.add(x);
            put(list, membershipLine(run));
          } else if (machine(m)) {
            const i = all.indexOf(m), run = [m];
            for (let j = i + 1; j < all.length; j++) { const x = all[j]; if (!machine(x) || dayOf(x.ts) !== d || x.event_id === newAt) break; run.push(x); }
            for (const x of run.slice(1)) skip.add(x);
            put(list, run.length > 1 ? machineFold(run) : drawOne(m, prev));
          } else put(list, drawOne(m, prev));
          prev = m;
        }
        const last = msgs.filter(m => m.self && !m.local).pop();
        if (seen && last && seen.event_id === last.event_id && seen.names && seen.names.length) put(list, el1('SEEN BY ' + K.up(seen.names.slice(0, 3).map(n => nameOf(n)).join(', ')) + (seen.names.length > 3 ? ' +' + (seen.names.length - 3) : ''), 'hint'));
      }
      const typing = room && hub.typing[room.room_id];
      under.replaceChildren();
      if (typing && typing.length) put(under, el1(K.up(typing.slice(0, 2).map(n => nameOf(n)).join(', ')) + (typing.length > 1 ? ' ARE WRITING' : ' IS WRITING'), 'hint'));
      if (stick) list.scrollTop = list.scrollHeight;
    }

    /* Ping: the form above the line, and the card it lands as. */
    function drawPing() {
      const old = box.querySelector('[data-ping-form]'); if (old) old.remove();
      if (!pinging) return;
      const kinds = ['raid_warning', 'need_power', 'cluster_call', 'target', 'status'];
      /* What the ping is about: the object attached to the line, else this room's own, else one typed. */
      if (!pinging.id) pinging.id = comp.attached()[0] || objectOf(room) || '';
      const about = inp('About', 'ID', pinging.id || '', v => { pinging.id = v.trim(); }), noteF = inp('Note', 'NOTE', pinging.note || '', v => { pinging.note = v; });
      pinging.id = about.field.value; css(noteF, { flex: '1' }); css(about, { width: '90px' });
      const status = K.col(), picks = css(K.tight(), { gap: 'var(--spacing-sm)' });
      for (const k of kinds) {
        const a = K.el('a', 'bx' + (pinging.kind === k ? ' sx-on' : '')); a.href = '#'; a.setAttribute('aria-label', PINGS[k][1]); a.setAttribute('aria-pressed', String(pinging.kind === k));
        css(a, { flex: '1', height: '26px', alignItems: 'center', justifyContent: 'center', padding: '0' });
        put(a, K.ic(PINGS[k][0], 'md', pinging.kind === k ? 'accent-primary' : 'accent-secondary'));
        a.addEventListener('click', e => { e.preventDefault(); pinging.kind = k; drawPing(); });
        put(picks, a);
      }
      const go = K.btn('PING', 'primary', async () => {
        const id = (pinging.id || '').trim(), m = /^(\d{1,2})-\d{1,9}$/.exec(id), kind = m && KIND_OF[m[1]];
        if (!kind) return void fill(status, K.failed('Name an object by its id'));
        K.disable(go, true); fill(status, K.loading('SENDING'));
        const ref = { kind: pinging.kind === 'raid_warning' && kind === 'planet' ? 'raid' : kind, id };
        try {
          await S.postObjectMessage({ network: net, room, current: alive, ping: { kind: pinging.kind, subject: pinging.kind === 'status' ? null : ref, refs: pinging.kind === 'status' ? [ref] : [], note: (pinging.note || '').trim() } });
          if (!alive()) return;
          pinging = null; drawPing();
        } catch (e) { if (!alive()) return; fill(status, K.failed(e)); K.disable(go, false); }
      });
      const s = K.sec('PING', picks, K.kv(PINGS[pinging.kind][1], about, PINGS[pinging.kind][2]), K.kv('TELL', roomName(room) + (room.members ? ' · ' + K.num(room.members) : '')), K.tight(noteF, go), status, K.tight(K.link('CANCEL', () => { pinging = null; drawPing(); })));
      s.dataset.pingForm = '1'; css(s, { flex: 'none' });
      box.insertBefore(s, comp.node);
    }

    /* Reading. */
    async function loadTimeline() {
      state = 'reading'; failure = ''; draw();
      try {
        if (o.thread) { const p = await S.commsThread(guild, room.room_id, o.thread, null, actor); msgs = (p.messages || []).filter(m => !(o.root && m.event_id === o.thread)); }
        else if (at) { const c = await S.commsContext(guild, room.room_id, at, actor); msgs = c.messages || []; }
        else if (joined()) {
          const r = await S.commsTimeline(guild, room.room_id);
          msgs = (r && r.messages) || []; seen = (r && r.seen) || null; hasOlder = true; cursor = null;
          const main = msgs.filter(m => !m.thread_root), n = Number(room.unread) || 0;
          newAt = n > 0 && n < main.length ? main[main.length - n].event_id : null;
        } else msgs = [];
        if (!alive()) return;
        learnAll(msgs);
        const me = msgs.find(m => m.self); if (me) hub.selfName = me.sender_name || hub.selfName;
        state = 'ok'; draw(); list.scrollTop = list.scrollHeight;
        /* What the lines name is beside the room as soon as they are drawn (cards already read are not read again). */
        if (o.onRoom && room && !o.thread) o.onRoom(room, 'lines');
        markRead(); unfurl();
        if (at) { const n = list.querySelector('[data-event="' + String(at).replace(/["\\]/g, '') + '"]'); if (n && n.scrollIntoView) n.scrollIntoView({ block: 'center' }); }
      } catch (e) { if (!alive()) return; state = 'failed'; failure = say(e); draw(); }
    }
    async function older() {
      const first = msgs.find(m => String(m.event_id).startsWith('$'));
      if (!first || olderBusy) return;
      olderBusy = true; draw();
      try {
        const p = await S.commsHistory(guild, room.room_id, actor, cursor ? null : first.event_id, cursor);
        if (!alive()) return;
        const have = new Set(msgs.map(m => m.event_id));
        learnAll(p.messages);
        msgs = (p.messages || []).filter(m => !have.has(m.event_id)).concat(msgs);
        cursor = p.next || null; hasOlder = !!p.more && !!cursor;
        unfurl();
      } catch (e) { if (!alive()) return; note(say(e)); }
      olderBusy = false; draw();
    }
    async function unfurl() {
      const ids = [...new Set(msgs.flatMap(m => idsIn(m.body).slice(0, 3).concat(m.ping ? [m.ping.subject && m.ping.subject.id, m.ping.raid && m.ping.raid.planet, ...(m.ping.refs || []).map(r => r.id)] : [])).concat([t.objectId || objectOf(room)]).filter(Boolean))];
      if (await refsFor(ids) && alive()) { subject(); draw(); if (o.onRoom) o.onRoom(room, 'refs'); }
    }
    function markRead() {
      if (at || o.thread || !joined()) return;
      const last = msgs.filter(m => !m.local && String(m.event_id).startsWith('$')).pop();
      if (!last || marked === last.event_id || (last.self && !(Number(room.unread) > 0))) return;
      marked = last.event_id;
      S.commsMarkRead({ network: net, roomId: room.room_id, eventId: last.event_id }).then(() => {
        const live = hub.rooms.find(r => r.room_id === room.room_id);
        if (live) { live.unread = 0; live.mention = false; }
        room.unread = 0; countSoon();
        for (const h of [...hub.handlers]) h('hub::read', { room_id: room.room_id });
      }).catch(() => { marked = ''; });
    }

    /* Sending: it shows at once; a refusal stays on screen with RETRY. */
    async function deliver(echo) {
      echo.state = 'sending'; echo.error = ''; draw();
      try {
        if (!joined()) { room = await t.ensure(); hub.viewing.set(box, room.room_id); if (o.onRoom) o.onRoom(room, 'joined'); }
        const plan = { guildId: guild, roomId: room.room_id, userId: actor, body: echo.body };
        if (o.thread) { plan.threadRoot = o.thread; const lastIn = msgs.filter(m => !m.local).pop() || o.root; plan.reply = echo.reply || (lastIn && { event_id: lastIn.event_id, sender: lastIn.sender, body: lastIn.body }) || null; }
        else if (echo.reply) plan.reply = echo.reply;
        const r = await S.commsSend(plan);
        if (!alive()) return;
        if (msgs.some(m => m.event_id === r.event_id)) msgs = msgs.filter(m => m !== echo);
        else Object.assign(echo, { event_id: r.event_id, local: false, state: 'sent', sender: actor, kind: 'text', thread_root: o.thread || undefined });
      } catch (e) { if (!alive()) return; echo.state = 'failed'; echo.error = say(e); }
      draw(); list.scrollTop = list.scrollHeight;
    }
    function submit(text) {
      hub.sent.push(text); if (hub.sent.length > 50) hub.sent.shift();
      if (text[0] === '/' && !o.thread) return void command(text);
      if (editing) {
        const m = editing; editing = null; comp.setChip();
        return void S.commsModerate({ action: 'edit', guildId: guild, roomId: room.room_id, userId: actor, eventId: m.event_id, sender: m.sender, kind: m.kind, body: text, current: alive })
          .then(() => { m.body = text; m.edited = true; m.refusal = ''; }, e => { m.refusal = say(e); }).then(() => alive() && draw());
      }
      const echo = { local: 'echo', event_id: '~' + (++lseq), body: text, ts: Date.now(), self: true, sender: actor, sender_name: hub.selfName || speaker().name || 'YOU', player_id: speaker().id || undefined, kind: 'text', state: 'sending',
        reply: reply ? { event_id: reply.event_id, sender: reply.sender, body: reply.body } : null };
      if (reply) { echo.reply_to = reply.event_id; echo.reply_sender = reply.sender_name; echo.reply_excerpt = clean(reply.body).slice(0, 80); }
      reply = null; comp.setChip(); newAt = null;
      msgs.push(echo);
      deliver(echo);
    }
    /* The line is also the command line. */
    async function command(text) {
      const [cmd, ...rest] = text.split(/\s+/), arg = rest.join(' ').trim(), c = cmd.toLowerCase();
      try {
        if (c === '/help') note(COMMANDS.map(x => x[0] + (x[1] ? ' ' + x[1].toLowerCase() : '')).join(' · '));
        else if (c === '/dm' || c === '/msg') {
          let id = arg.split(/\s+/)[0] || '';
          if (!/^1-\d{1,9}$/.test(id)) { const r = await S.people(guild, id), hit = ((r && r.people) || []).find(p => String(p.username).toLowerCase() === id.toLowerCase()); if (!hit) throw Error('No player by that name. Use an id like 1-61.'); id = hit.player_id; }
          nav('#comms/dm/' + enc(id));
        } else if (c === '/join') {
          if (!arg) throw Error('Name a room.');
          const r = await S.commsBrowse(guild, arg.replace(/^#/, ''), null), q = arg.replace(/^#/, '').toLowerCase();
          const hit = ((r && r.rooms) || []).find(x => String(x.name).toLowerCase() === q || String(x.canonical_alias || '').toLowerCase().startsWith('#' + q + ':')) || ((r && r.rooms) || [])[0];
          if (!hit) throw Error('No room by that name.');
          hub.browsed.set(hit.room_id, hit); nav(roomHash(hit));
        } else if (c === '/leave') {
          if (!joined()) throw Error('You are not in this room.');
          const ok = await Shell.ticket({ title: 'Leave room', verb: 'LEAVE', tone: 'destructive', rows: [['room', roomName(room)]], sign: () => S.leaveRoom(guild, room.room_id, actor) });
          if (ok) nav('#comms');
        } else if (c === '/ping') {
          if (!joined()) throw Error('Join the room before pinging it.');
          const k = (rest[0] || '').toLowerCase(), kind = { raid: 'raid_warning', power: 'need_power', cluster: 'cluster_call', target: 'target', status: 'status' }[k] || 'raid_warning';
          /* /ping raid 2-8812 a note · /ping raid a note (about what is attached, else this room's object). */
          const typed = ANY_ID.test(rest[1] || '');
          pinging = { kind, id: typed ? rest[1] : '', note: rest.slice(typed ? 2 : 1).join(' ') }; drawPing();
        } else if (c === '/pin') {
          const last = msgs.filter(m => !m.local && !m.gone && String(m.event_id).startsWith('$')).pop();
          if (!last) throw Error('Nothing to pin.');
          await S.commsModerate({ action: 'pin', guildId: guild, roomId: room.room_id, userId: actor, eventId: last.event_id, sender: last.sender, current: alive }).then(r => { if (Array.isArray(r.pinned)) room.pinned = r.pinned; if (o.onRoom) o.onRoom(room, 'pins'); });
          note('Pinned: ' + String(last.body).slice(0, 60));
        } else if (c === '/mute') {
          if (!joined()) throw Error('You are not in this room.');
          const r = await S.commsMute({ network: net, roomId: room.room_id, before: !!room.muted, muted: !room.muted });
          room.muted = r.muted; note(r.muted ? 'Muted.' : 'Unmuted.'); if (o.onRoom) o.onRoom(room, 'mute');
        } else if (c === '/as') nav('#comms/identity');
        else if (c === '/whois') {
          if (!/^\d{1,2}-\d{1,9}$/.test(arg)) throw Error('Use an id like 1-61.');
          hub.refs.delete(arg); await refsFor([arg]);
          const card = (hub.refs.get(arg) || {}).card;
          if (!card) throw Error('Nothing known about ' + arg + '.');
          note([card.title, card.subtitle].concat((card.rows || []).map(r => r.label + ' ' + r.value)).filter(Boolean).join(' · '));
        } else throw Error('Unknown command ' + cmd + '. Try /help.');
      } catch (e) { if (alive()) note(say(e)); }
    }

    const stop = watch((name, p) => {
      if (name === 'matrix::rooms') { const live = room && hub.rooms.find(r => r.room_id === room.room_id); if (live) { room = live; if (o.onRoom) o.onRoom(room, 'rooms'); } return; }
      if (name === 'hub::hide') return void draw();
      if (!room || p.room_id !== room.room_id || (p.guild_id && p.guild_id !== guild)) return;
      if (name === 'matrix::timeline' && !at && state === 'ok') {
        let fresh = false;
        for (const m of p.messages || []) {
          if (o.thread && m.thread_root !== o.thread) continue;
          const i = msgs.findIndex(x => x.event_id === m.event_id);
          if (i >= 0) msgs[i] = Object.assign(m, { reactions: m.reactions || msgs[i].reactions });
          else { msgs.push(m); if (!m.self) fresh = true; }
        }
        msgs.sort((a, b) => a.ts - b.ts);
        draw(); unfurl(); if (fresh && !o.thread) markRead();
      } else if (name === 'matrix::edited') { const m = msgs.find(x => x.event_id === p.event_id); if (m) { m.body = p.body; m.edited = true; draw(); } }
      else if (name === 'matrix::redacted') { const m = msgs.find(x => x.event_id === p.event_id); if (m) { m.gone = true; m.body = 'message removed'; m.kind = 'notice'; draw(); } }
      else if (name === 'matrix::reactions') { const m = msgs.find(x => x.event_id === p.event_id); if (m) { m.reactions = p.reactions || []; draw(); } }
      else if (name === 'matrix::typing') draw();
      else if (name === 'matrix::seen') { seen = p.seen || null; draw(); }
    }, alive);

    subject();
    if (room && (joined() || at || o.thread)) loadTimeline(); else { state = 'ok'; draw(); unfurl(); }
    return { node: box, focus: () => comp.field.focus(), ping: () => { if (joined()) { pinging = pinging ? null : { kind: 'raid_warning', id: objectOf(room) || '' }; drawPing(); } }, room: () => room,
      attach: id => comp.attach(id), destroy() { dead = true; stop(); hub.viewing.delete(box); } };
  }

  /* "Messages about <object>": where that is talked about, and the object itself ready on the line.
     A planet or a fleet has a room of its own and a player a direct conversation; anything else opens with
     its owner (the one the caller names, else the one its card names), or failing that in the guild's own
     room, with the object attached. The attachment is carried (carry()), so it stays on the line when the
     player picks another place for it. → what resolve() takes. */
  async function about(opts) {
    const id = String(opts.about || '');
    if (!ANY_ID.test(id)) throw Error('Invalid object ID.');
    if (PLAYER_ID.test(id)) return { playerId: id };
    await refsFor([id]);
    const card = (hub.refs.get(id) || {}).card, me = mineId();
    const owner = [opts.playerId, card && card.owner && card.owner.id].find(p => PLAYER_ID.test(p || '') && p !== me);
    /* A planet's or a fleet's own room: the object is its subject there; the line offers its owner and the guild's room. */
    if (/^(2|9)-/.test(id)) { carry([], id, owner); return { objectId: id }; }
    carry([id], id, owner);
    if (owner) return { playerId: owner };
    const home = homeRoom();
    if (!home) throw Error('No conversation to open about ' + id + '.');
    return { roomId: home.room_id };
  }

  /* How a conversation is entered: "about an object" finds its place; a planet's or a fleet's own room offers
     the other places it can be talked about (what is already on the line stays on it). */
  function entering(opts) {
    if (opts.about) return about(opts);
    /* Coming back to it from the line's own TO keeps what is attached; another object's room starts clean. */
    if (/^(2|9)-\d{1,9}$/.test(opts.objectId || '')) { const c = carried(), same = c && c.about && c.about.id === opts.objectId; carry(same ? c.ids : [], opts.objectId, same ? c.about.owner : null); }
    return Promise.resolve(opts);
  }
  /* Where a conversation is found, and how sending joins or makes it. */
  async function resolve(opts) {
    const net = hub.net;
    if (opts.roomId) {
      let room = hub.rooms.find(r => r.room_id === opts.roomId) || hub.browsed.get(opts.roomId) || null;
      if (!room) throw Error('That conversation is not in your list.');
      return { room, ensure: async () => { if (room.joined) return room; await S.commsRoomMembership({ network: net, room, action: 'join' }); room = Object.assign({}, room, { joined: true, invited: false }); return room; } };
    }
    if (opts.playerId) {
      const pid = opts.playerId;
      if (!/^1-\d{1,9}$/.test(pid)) throw Error('Invalid player ID.');
      let room = hub.rooms.find(r => r.section === 'direct' && r.joined && r.player_id === pid) || null;
      await refsFor([pid]);
      const card = (hub.refs.get(pid) || {}).card, name = (room && room.name) || (card && card.title) || pid;
      return { room, playerId: pid, name, card, ensure: async () => {
        if (room) return room;
        const r = await S.commsDirect({ network: net, player: pid });
        room = hub.rooms.find(x => x.room_id === r.room_id) || { room_id: r.room_id, name, joined: true, section: 'direct', player_id: pid, unread: 0, members: 2, pinned: [] };
        return room;
      } };
    }
    const id = opts.objectId;
    if (!/^(2|9)-\d{1,9}$/.test(id || '')) throw Error('Only planets and fleets have a room.');
    const review = await S.commsObjectRoom(hub.key, id, net.user_id);
    if (!review || review.connected !== true) throw Error('Comms is not connected.');
    let room = review.room_id ? (hub.rooms.find(r => r.room_id === review.room_id) || { room_id: review.room_id, name: objectName(id), canonical_alias: review.alias, joined: !!review.joined, section: 'local', unread: 0, pinned: [] }) : null;
    if (room && review.joined) room.joined = true;
    return { room, objectId: id, name: K.up(objectName(id)), unavailable: !review.alias && !review.room_id, ensure: async () => {
      if (room && room.joined) return room;
      const r = await S.openObjectConversation({ network: net, id, room: review }, () => true);
      room = hub.rooms.find(x => x.room_id === r.room_id) || Object.assign(room || { name: objectName(id), canonical_alias: review.alias, section: 'local', unread: 0, pinned: [] }, { room_id: r.room_id, joined: true });
      return room;
    } };
  }

  /* Conversations that read the same get a short hint each: who it is with, else when it was made,
     else the end of its id. The first that tells every one of them apart is used. */
  function twins(rooms) {
    const groups = new Map(), out = new Map();
    for (const r of rooms) { const n = roomName(r); groups.set(n, (groups.get(n) || []).concat(r)); }
    const made = r => { const d = new Date(Number(r.created_ts)); return Number(r.created_ts) > 0 ? 'MADE ' + MONTHS[d.getMonth()] + ' ' + d.getDate() : ''; };
    /* Which part of the list a room belongs to: a pinned room and one of the same name in its home group differ by this first. */
    const net = r => (r.section === 'direct' ? 'DIRECT' : r.section === 'local' ? 'LOCAL NET' : 'GALAXY NET');
    const tail = r => K.up(String(r.room_id || '').split(':')[0].replace(/[^A-Za-z0-9]/g, '').slice(-4));
    /* Where a room lives (the guild's own chat service or another's), then how many are in it: what tells two
       "#SN CORP" apart is which service each is on, before the day it was made (W4). */
    const host = r => { const m = /:([^:]+)$/.exec(String(r.canonical_alias || r.room_id || '')); return m ? K.up(m[1].replace(/^matrix\./, '')) : ''; };
    const size = r => (r.section !== 'direct' && Number(r.members) > 0 ? K.num(Number(r.members)) + (Number(r.members) === 1 ? ' MEMBER' : ' MEMBERS') : '');
    const ways = [r => (r.section === 'direct' && r.player_id) || '', net, host, size, made, r => (made(r) ? made(r) + ' ' + hhmm(Number(r.created_ts)) : ''), tail];
    for (const g of groups.values()) {
      if (g.length < 2) continue;
      const way = ways.find(w => { const v = g.map(w); return v.every(Boolean) && new Set(v).size === v.length; }) || tail;
      for (const r of g) out.set(r.room_id, way(r));
    }
    return out;
  }

  /* ── The inbox: one list for the window and the dock ────────────────────── */
  function inbox(o) {
    const node = css(K.col(), { gap: '1px', alignSelf: 'stretch', minHeight: '0', overflowY: 'auto', overflowX: 'hidden' }); node.classList.add('sx-scroll-y');
    let filter = '';
    const find = inp('Find a conversation', 'FIND', '', v => { filter = v.trim().toLowerCase(); paint(); });
    css(find, { flex: '1' });
    const rows = css(K.col(), { gap: '1px' });
    let apart = new Map();
    let open = false;
    try { open = localStorage.getItem(QUIET_KEY) === '1'; } catch (e) { /* private mode */ }
    function conv(room) {
      const on = o.active && o.active() === room.room_id, unread = Number(room.unread) || 0, quiet = quietOf(room), live = liveOf(room);
      const a = K.el('a', 'col'); a.href = '#'; a.dataset.room = room.room_id;
      a.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); o.onPick(room); } });
      a.classList.add('sx-conv'); if (on) a.classList.add('sx-on');
      if (on) a.setAttribute('aria-current', 'true');
      /* What kind of conversation it is leads the row: a person's portrait, a planet's or a fleet's mark, # for a channel. */
      const full = roomName(room), obj = hide.on ? null : aboutOf(room), direct = room.section === 'direct', chan = !direct && !obj && full.startsWith('#');
      const lead = K.el('span', 'sx-conv-lead'); lead.setAttribute('aria-hidden', 'true');
      put(lead, direct ? pp(room.player_id, false, 14) : obj ? K.ic(obj[0] === '2' ? 'planet' : 'fleet-tile', 'sm', on ? 'accent-primary' : 'text-hint') : chan ? K.L('#', 'hint') : null);
      /* The name is never cut: it wraps onto a second line (W2: "KILGORE CRABLA – GUIL…"). An object's room keeps its id on the title. */
      const name = wrap1(chan ? full.slice(1) : full, on || unread ? 'primary' : room.muted || quiet ? 'hint' : null); name.classList.add('ms-name'); name.title = obj && !full.includes(obj) ? full + ' · ' + obj : full;
      const twin = apart.get(room.room_id);
      const n = Number(room.unread) || 0;
      const asked = room.invited && !room.joined && room.invited_by ? 'FROM ' + K.up(nameOf(room.invited_by)) : '';
      const badge = room.invited && !room.joined ? null : room.mention ? K.B('@' + (n || 1), 'warning') : n ? K.B(n > 99 ? '99+' : String(n)) : null;
      const st = room.section === 'direct' && hub.known ? presenceOf(room.player_id) : null;
      if (twin) a.dataset.apart = twin;
      if (quiet) a.dataset.quiet = quiet;
      /* Every joined row says when it last heard anything, the same way; "—" where the app has not said. A stale
         battle room's age is the room's own. */
      const at = quiet === 'stale' ? live.at : heardAt(room) || (live ? live.at : 0), age = room.joined ? K.L(at ? K.ago(at) : '—', 'hint') : null;
      if (age) { age.classList.add('ms-age'); age.dataset.age = String(at || 0); }
      a.setAttribute('aria-label', [full, room.invited && !room.joined ? 'invited' : '', room.mention ? 'named you' : '', unread ? unread + ' unread' : '', room.muted ? 'muted' : '',
        quiet === 'stale' ? 'stale' : quiet === 'empty' ? 'no messages' : '', at && room.joined ? 'last heard ' + K.ago(at) + ' ago' : ''].filter(Boolean).join(', '));
      const top = css(K.tight(lead, name, st ? K.dot(st) : null, age, badge), { gap: 'var(--spacing-sm)' }); top.classList.add('ms-top');
      put(a, top);
      /* What tells two of one name apart, the id of an object named by its owner, and what state the room is in
         stand under the name, small, never in the name's way. */
      const under = [twin, obj && !full.includes(obj) ? (obj[0] === '2' ? 'PLANET ' : 'FLEET ') + obj : '', asked, room.muted ? 'MUTED' : '', quiet === 'stale' ? 'STALE' : quiet === 'empty' ? 'NO MESSAGES' : ''].filter(Boolean).join(' · ');
      if (under) put(a, K.el('span', 'sui-text-tiny sx-conv-apart ms-meta', under));
      a.addEventListener('click', e => { e.preventDefault(); o.onPick(room); });
      return a;
    }
    /* Your own planet's room, where one exists that you have not joined: found by one read, never made by it. */
    function home() {
      const id = (hub.me && hub.me.planet_id) || ((hub.refs.get(mineId()) || {}).card || {}).planet_id || '', r = id && hub.homeRoom && hub.homeRoom.key === hub.key + ' ' + id ? hub.homeRoom.room : null;
      if (!r || hub.rooms.some(x => x.room_id === r.room_id && (x.joined || x.invited))) return null;
      const a = K.el('a', 'col'); a.href = '#'; a.dataset.home = id; a.classList.add('sx-conv');
      const full = K.up(objectName(id)), lead = K.el('span', 'sx-conv-lead'), name = wrap1(full); name.classList.add('ms-name'); name.title = full.includes(id) ? full : full + ' · ' + id;
      lead.setAttribute('aria-hidden', 'true'); put(lead, K.ic('planet', 'sm', 'text-hint'));
      a.setAttribute('aria-label', full + ', your planet, not joined');
      const top = css(K.tight(lead, name), { gap: 'var(--spacing-sm)' }); top.classList.add('ms-top');
      put(a, top, K.el('span', 'sui-text-tiny sx-conv-apart ms-meta', (full.includes(id) ? '' : 'PLANET ' + id + ' · ') + 'NOT JOINED'));
      const go = () => (o.onObject ? o.onObject(id) : Shell.go('#comms/object/' + enc(id)));
      a.addEventListener('click', e => { e.preventDefault(); go(); });
      a.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
      return a;
    }
    function paint() {
      rows.replaceChildren();
      nameRooms();
      apart = twins(hub.rooms.filter(r => listed(r) && (r.joined || r.invited)));
      const all = hub.rooms.filter(r => listed(r) && (r.joined || r.invited) && (!filter || roomName(r).toLowerCase().includes(filter)));
      const group = (label, list, t, extra) => { if (!list.length && !extra) return; const h = K.tight(K.L(label, t || 'hint'), K.sp(), /·/.test(label) ? null : K.L(String(list.length + (extra ? 1 : 0)), 'hint')); h.classList.add('sx-conv-group'); put(rows, h, extra, ...list.map(conv)); };
      const invited = all.filter(r => r.invited && !r.joined), joined = all.filter(r => r.joined), rest = joined.filter(r => !quietOf(r));
      /* Inside a group: what named you, what is unread, then where a person spoke last. The order it arrived in breaks ties. */
      const pinned = rest.filter(r => r.home_rank != null).sort((a, b) => a.home_rank - b.home_rank),
        free = rest.filter(r => r.home_rank == null).map((r, n) => [r, n]).sort((a, b) => ((b[0].mention ? 1 : 0) - (a[0].mention ? 1 : 0)) || ((b[0].unread > 0 ? 1 : 0) - (a[0].unread > 0 ? 1 : 0)) || (talkAt(b[0]) - talkAt(a[0])) || (a[1] - b[1])).map(x => x[0]);
      const mine = filter ? null : home();
      group('INVITED · ' + invited.length, invited, 'warning');
      group('PINNED', pinned);
      group('DIRECT', free.filter(r => r.section === 'direct'));
      group('LOCAL NET', free.filter(r => r.section === 'local'), null, mine);
      group('GALAXY NET', free.filter(r => r.section !== 'direct' && r.section !== 'local'));
      /* QUIET: rooms nothing was said in and battle rooms gone stale, folded into one line at the foot. Pressed, it
         opens (kept on this machine); it is open while the room on screen is one of them or a search finds one. */
      const quiet = joined.filter(r => quietOf(r)).sort((a, b) => (Number(b.created_ts) || 0) - (Number(a.created_ts) || 0));
      if (quiet.length) {
        const shown = open || !!filter || quiet.some(r => o.active && o.active() === r.room_id);
        const h = K.el('a', 'ln sx-tight sx-conv-group ms-fold'); h.href = '#'; h.dataset.quiet = String(quiet.length);
        h.setAttribute('role', 'button'); h.setAttribute('aria-expanded', String(shown)); h.setAttribute('aria-label', 'Quiet, ' + quiet.length + (quiet.length === 1 ? ' room' : ' rooms') + ', ' + (shown ? 'hide' : 'show'));
        put(h, K.L('QUIET · ' + quiet.length, 'hint'), K.sp(), K.ic(shown ? 'caret-up' : 'caret-down', 'sm', 'text-hint'));
        const flip = () => { open = !shown; try { localStorage.setItem(QUIET_KEY, open ? '1' : '0'); } catch (e) { /* private mode */ } paint(); const again = rows.querySelector('.ms-fold'); if (again) again.focus(); };
        h.addEventListener('click', e => { e.preventDefault(); flip(); });
        h.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } });
        put(rows, h, ...(shown ? quiet.map(conv) : []));
      }
      if (!rows.childNodes.length) put(rows, !hub.loaded && !filter ? skeleton(9) : K.empty(filter ? 'NOTHING MATCHES' : 'NO CONVERSATIONS YET'));
    }
    put(node, css(K.tight(find, iconBtn('add', 'New message', o.onNew, 'md')), { gap: 'var(--spacing-sm)', flex: 'none' }), rows, K.sp(), css(K.tight(K.link('BROWSE', o.onBrowse), K.sp(), o.compact ? K.btn('NEW', 'primary', o.onNew) : null), { flex: 'none' }));
    paint();
    return { node, paint };
  }

  /* What stands in for the conversation when the chat account cannot speak. */
  function gate(host, again) {
    const net = hub.net;
    if (!net) { put(host, K.empty('NO CHAT SERVICE FOR THIS GUILD')); return true; }
    if (net.logged_in) return false;
    const busy = net.state === 'connecting', status = K.col();
    const go = K.btn('SIGN IN', 'primary', async () => {
      K.disable(go, true); fill(status, K.loading('SIGNING IN'));
      try { await S.commsConnectionChange({ network: net, operator: hub.me && hub.me.player_id, action: 'connect' }); again(); }
      catch (e) { fill(status, K.failed(e)); K.disable(go, false); }
    });
    if (busy) K.disable(go, true);
    put(host, K.row(K.alert(busy ? 'SIGNING IN' : net.state === 'expired' ? 'SESSION EXPIRED' : 'SIGNED OUT OF MESSAGES', busy ? 'default' : 'warning'), K.sp(), go),
      net.reason || (hub.status && hub.status.error) ? K.T(net.reason || hub.status.error) : null, status, K.tight(K.link('CONNECTION', () => Shell.go('#comms/identity/connection'))));
    return true;
  }
  function stalled() {
    if (hub.health.ok !== false && !(hub.net && hub.net.state === 'stalled')) return null;
    const a = K.alert('CHAT STALLED' + (hub.health.at ? ' · ' + K.ago(hub.health.at) : ''), 'warning');
    a.dataset.stalled = '1';
    return a;
  }
  function fitHeight(node, scroller, less) {
    const set = () => { const h = scroller ? scroller.clientHeight : 0; node.style.height = (h > 200 ? h - (less || 16) : 408) + 'px'; };
    set(); window.addEventListener('resize', set);
    return () => window.removeEventListener('resize', set);
  }

  /* ── The dock ───────────────────────────────────────────────────────────── */
  Shell.messagesDock = function (opts) {
    opts = opts || {};
    const st = { expand: '#comms' }, tabs = [], targeted = !!(opts.objectId || opts.playerId || opts.roomId || opts.about);
    let dock = null;
    const redock = o => Shell.messagesDock(o);
    /* The dock's tab holds about ten letters beside INBOX and its two icons: a longer name is cut with its mark. */
    const short = s => (s.length > 11 ? s.slice(0, 10) + '…' : s);
    function shell(fit, body) {
      const wrap = css(K.col(), { alignSelf: 'stretch', gap: 'var(--spacing-sm)' });
      put(fit, wrap);
      const stopFit = fitHeight(wrap, fit.parentElement, 12), alive = () => wrap.isConnected;
      const draw = async () => {
        if (!alive()) return void stopFit();
        wrap.replaceChildren();
        if (gate(wrap, () => redock(opts))) return;
        await body(wrap, alive);
      };
      const fail = e => { if (alive()) fill(wrap, K.failed(e, () => redock(opts), true)); };
      if (opts.guildId && opts.guildId !== hub.key && /^0-\d{1,9}(#1-\d{1,9})?$/.test(opts.guildId)) { speakAs(opts.guildId); hub.loaded = false; }
      /* What was read last is drawn at once; a list older than a few seconds is read again behind it. */
      if (hub.loaded && hub.net && hub.net.logged_in) { draw().catch(fail); if (Date.now() - hub.at > STALE_MS) load().then(() => tell('hub::rooms')).catch(() => {}); return; }
      put(wrap, skeleton(9));
      load().then(draw).catch(fail);
    }
    if (targeted) tabs.push({ label: short(K.up(opts.label || (hide.on ? 'ROOM' : (opts.objectId && K.placeText(opts.objectId)) || opts.playerId || opts.about || 'ROOM'))), render: fit => shell(fit, async (wrap, alive) => {
      const found = await entering(opts), target = await resolve(found);
      if (!alive()) return;
      const name = target.room ? roomName(target.room) : K.up(target.playerId ? nameOf(target.name, target.playerId) : target.name);
      /* The tab is cut to fit; its whole name is what it is called (title and spoken name). */
      tabs[0].label = short(name); tabs[0].name = name;
      if (dock && dock.items.firstChild) { dock.items.firstChild.textContent = tabs[0].label; dock.items.firstChild.title = name; dock.items.firstChild.setAttribute('aria-label', name); }
      st.expand = target.room ? roomHash(target.room) : target.playerId ? '#comms/dm/' + enc(target.playerId) : '#comms/object/' + enc(target.objectId);
      const nav = h => { Shell.undock(); Shell.go(h); };
      let view = null;
      const main = () => { if (view) view.destroy(); view = conversation({ target, compact: true, alive, nav, onThread: thread, draft: found.draft, onGo: d => redock(d), onSpeakAs: key => { speakAs(key); hub.loaded = false; redock(); } }); fill(wrap, stalled() || '', view.node); };
      const thread = root => {
        if (view) view.destroy();
        const r = view.room();
        view = conversation({ target: { room: r, ensure: async () => r }, compact: true, alive, nav, thread: root.event_id, root });
        fill(wrap, css(K.tight(K.back('BACK', main), K.L('THREAD')), { flex: 'none' }), view.node);
      };
      main();
    }) });
    tabs.push({ label: 'INBOX', render: fit => shell(fit, async (wrap, alive) => {
      const box = inbox({ compact: true, onPick: room => redock({ roomId: room.room_id }), onObject: id => redock({ objectId: id }), onNew: () => { Shell.undock(); Shell.go('#comms/inbox/new'); }, onBrowse: () => { Shell.undock(); Shell.go('#comms/inbox/rooms'); } });
      css(box.node, { flex: '1' });
      put(wrap, stalled() || '', box.node);
      watch(name => { if (['matrix::rooms', 'hub::read', 'hub::rooms', 'hub::presence', 'hub::hide'].includes(name)) box.paint(); }, alive);
    }) });
    dock = Shell.dock(tabs, 0, () => { const h = st.expand; Shell.undock(); Shell.go(h); });
    return dock;
  };
  /* ("Messages about <object>" from any area is the shell's own Shell.talk(id, owner): it opens this dock with
     {about, playerId}, or the route #comms/about/<id>[/<owner>] when Messages is the area on screen. Esc on the dock is the shell's too.) */

  /* A message arrives while you are elsewhere: a preview you can answer from. */
  let preview = null;
  function maybePreview(p) {
    const room = hub.rooms.find(r => r.room_id === p.room_id);
    if (!room || room.muted || !listed(room) || !hub.net || !hub.net.logged_in || [...hub.viewing].some(([box, id]) => (box.isConnected ? id === room.room_id : (hub.viewing.delete(box), false)))) return;
    const m = (p.messages || []).filter(x => !x.self && Date.now() - x.ts < 60000 && (room.section === 'direct' || x.mentions_me)).pop();
    if (!m || Shell.state.floats.size) return;
    const net = hub.net, guild = hub.key;
    preview = Shell.float({ x: -4, y: 44, w: 268, h: 150, onClose: () => { preview = null; }, render(fit, close) {
      fit.dataset.preview = room.room_id;
      const status = K.col();
      const comp = composer({ small: true, ph: 'REPLY', onSend: async text => {
        fill(status, K.loading('SENDING'));
        try { await S.commsSend({ guildId: guild, roomId: room.room_id, userId: net.user_id, body: text }); close(); }
        catch (e) { fill(status, K.failed(e)); comp.field.value = text; }
      } });
      const head = line(el1(K.up(whoOf(m)), 'primary'), m.sender_tag && !hide.on ? K.L(K.up(m.sender_tag), 'hint') : null, K.sp(), el1(roomName(room), 'hint'));
      const r = css(K.el('div'), { display: 'flex', gap: 'var(--spacing-md)', alignItems: 'flex-start', alignSelf: 'stretch' });
      put(r, pp(m.player_id || pidOf(m.sender), m.pfp_attrs, 20), css(K.col(head, K.T((m.sim ? 'BATTLE · ' + (m.sim.name || '') : clean(m.body)).slice(0, 200))), { flex: '1', gap: '2px' }));
      put(fit, r, K.sp(), status, comp.node, line(K.link('OPEN', () => { close(); Shell.messagesDock({ roomId: room.room_id }); }), K.link('LATER', close), K.sp(),
        K.link('MUTE', async () => { try { await S.commsMute({ network: net, roomId: room.room_id, before: false, muted: true }); close(); } catch (e) { fill(status, K.failed(e)); } })));
    } });
  }

  /* ── The window ─────────────────────────────────────────────────────────── */
  function header(ctx, room, target, acts) {
    const obj = room && !hide.on ? aboutOf(room) : null, said = room ? roomName(room) : K.up(target.playerId ? nameOf(target.name, target.playerId) : target.name);
    const sub = !room ? '' : room.section === 'direct' ? (said === K.up(room.player_id || '') ? '' : idText(room.player_id)) : obj ? (obj[0] === '2' ? 'PLANET' : 'FLEET') + (said.includes(obj) ? '' : ' ' + obj) : aboutOf(room) ? '' : room.members ? K.num(room.members) : '';
    const name = wrap1(said); name.classList.add('ms-name'); name.dataset.head = '1';
    return css(K.tight(name, sub ? K.L(sub, 'hint') : null, room && room.encrypted ? K.L('SEALED', 'warning') : null, K.sp(), ...acts), { flex: 'none', gap: 'var(--spacing-sm)' });
  }
  /* A person, drawn once: portrait, name, guild; the id a single quiet line (and not at all where the id is the
     only name known). The same content as the player card (frontend/playercard.js), built from the kit: that
     file and its sheet are not loaded in the Console page. */
  function person(pid, card, given, attrs, size, tag) {
    const known = [card && card.title, given].find(n => n && n !== pid) || '', name = nameOf(known || pid, pid), guild = masked(pid) ? '' : guildOf(card) || (tag ? '[' + tag + ']' : '');
    const n = who(name, pid); n.classList.remove('el'); n.classList.add('ms-wrap'); if (n.firstChild && n.firstChild.classList) n.firstChild.classList.add('ms-wrap');
    const b = css(K.tight(face(pid, (card && card.pfp_attrs) || attrs, size || 32, name), css(flush(n, guild ? wrap1(K.up(guild), 'hint') : null, known && idText(pid) ? K.L(idText(pid), 'hint') : null), { flex: '1 1 0' })), { minHeight: '36px', alignItems: 'flex-start', gap: 'var(--spacing-md)' });
    b.classList.add('ms-person'); b.dataset.person = pid;
    return b;
  }
  function sideColumn(ctx, side, room, target, view) {
    side.replaceChildren();
    const guild = hub.key;
    if (target.playerId || (room && room.section === 'direct' && room.player_id)) {
      const pid = target.playerId || room.player_id, ref = hub.refs.get(pid), card = ref && ref.card;
      const s = K.sec('DIRECT', person(pid, card, room && room.name, (room && room.pfp_attrs) || null));
      for (const r of (card && card.rows) || []) put(s.lastChild, reading(r));
      if (hub.known && presenceOf(pid)) put(s.lastChild, K.kv('SEEN', seenText(pid)));
      /* E: the person's acts by relationship, then the way to their one page here (OPEN <NAME>). */
      const named = nameOf([card && card.title, room && room.name].find(n => n && n !== pid) || pid, pid);
      put(side, s, personDo(pid, named, card), K.sec('MORE', K.tight(K.link('CHALLENGE', () => S.challengePlayer(pid).catch(e => put(side, K.failed(e))))), K.tight(K.link('OPEN ' + K.up(named), () => Shell.dossier(pid)))));
      if (!card) refsFor([pid]).then(n => { if (n && ctx.alive()) sideColumn(ctx, side, room, target, view); });
      return;
    }
    if (!room || !room.joined) return;
    const here = K.sec('HERE', K.loading('READING')), pins = K.sec('PINNED · ' + ((room.pinned || []).length), (room.pinned || []).length ? K.loading('READING') : K.empty('NOTHING PINNED'));
    put(side, here);
    if ((room.pinned || []).length) put(side, pins);
    /* The column is redrawn as the conversation changes; its two reads are made once per room. */
    const memo = view.side && view.side.room === room.room_id ? view.side : (view.side = { room: room.room_id });
    const pinKey = (room.pinned || []).join(' ');
    if (!memo.members) memo.members = S.commsMembers(guild, room.room_id).catch(e => { memo.members = null; throw e; });
    if ((room.pinned || []).length && (!memo.pins || memo.pinKey !== pinKey)) { memo.pinKey = pinKey; memo.pins = S.commsPinned(guild, room.room_id).catch(e => { memo.pins = null; throw e; }); }
    memo.members.then(r => {
      if (!ctx.alive() || !here.isConnected) return;
      const all = (r && r.members) || [], on = all.filter(m => m.presence && m.presence.state !== 'offline');
      learnAll(all);
      here.firstChild.textContent = hub.known ? 'HERE · ' + K.num(on.length) : 'PEOPLE · ' + K.num(all.length);
      fill(here.lastChild, ...(hub.known ? on : all).slice(0, 6).map(m => { const pid = m.player_id || pidOf(m.user_id); return css(K.tight(m.is_self ? pp(pid, m.pfp_attrs, 16) : face(pid, m.pfp_attrs, 16, m.name), hub.known ? K.dot(m.presence.state === 'online' ? 'here' : 'away') : null, m.is_self ? (l => { l.classList.add('ms-name'); return l; })(wrap1(K.up(m.name), 'accent')) : (a => { a.classList.remove('el'); a.classList.add('ms-wrap', 'ms-name'); if (a.firstChild && a.firstChild.classList) a.firstChild.classList.add('ms-wrap'); return a; })(who(m.name, pid)), K.L(m.is_self ? 'YOU' : hide.on ? '' : K.up(m.tag || ''), 'hint')), { minHeight: '18px', alignItems: 'flex-start' }); }),
        (hub.known ? on : all).length ? null : K.empty('NOBODY HERE NOW'), K.tight(K.link('ALL ' + K.num(all.length), () => Shell.go(roomHash(room, 'manage')))));
    }).catch(e => { if (ctx.alive() && here.isConnected) fill(here.lastChild, K.failed(e)); });
    if ((room.pinned || []).length) memo.pins.then(r => {
      if (!ctx.alive() || !pins.isConnected) return;
      const list = (r && r.messages) || [];
      let i = list.length - 1;
      const paint = () => { const m = list[i]; fill(pins.lastChild, ...(m ? [K.T(clean(m.body).slice(0, 160)), line(el1(K.up(whoOf(m)), 'hint'), K.sp(), list.length > 1 ? K.link((i + 1) + ' / ' + list.length, () => { i = (i + list.length - 1) % list.length; paint(); }) : null, K.link('GO', () => Shell.go(roomHash(room, 'event/' + enc(m.event_id)))))] : [K.empty('NOTHING PINNED')])); };
      paint();
    }).catch(e => { if (ctx.alive() && pins.isConnected) fill(pins.lastChild, K.failed(e)); });
    const named = new Map();
    for (const n of view.node.querySelectorAll('[data-ref]')) named.set(n.dataset.ref, (named.get(n.dataset.ref) || 0) + 1);
    if (named.size) put(side, K.sec('NAMED HERE', ...[...named].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, n]) => { const l = wrap1(K.up(refTitle((hub.refs.get(id) || {}).card, id)), 'hint'), r = css(K.tight(l, K.L(String(n))), { alignItems: 'flex-start' }); l.classList.add('ms-name'); if (!l.title.includes(id)) l.title += ' · ' + id; r.dataset.named = id; return r; })));
  }
  /* When a person was last seen, from what the chat service has said of them: NOW, AWAY, or how long ago. */
  function seenText(pid) {
    const p = pid && hub.presence[pid], s = presenceOf(pid);
    if (!s) return '—';
    if (s === 'here') return 'NOW';
    const ago = p && Number.isFinite(Number(p.last_active_ago)) ? K.span(Number(p.last_active_ago) / 1000) : '';
    return s === 'away' ? 'AWAY' + (ago ? ' · ' + ago : '') : ago || 'OFF';
  }

  function windowView(ctx, opts, tail) {
    const frame = K.grid('150px minmax(0, 1fr)'); css(frame, { alignItems: 'stretch', gap: 'var(--spacing-md)' });
    ctx.cleanup(fitHeight(frame, ctx.host.parentElement));
    let current = null, view = null, threadView = null;
    const box = inbox({ active: () => current && current.room_id, onPick: room => ctx.go(roomHash(room)), onObject: id => ctx.go('#comms/object/' + enc(id)), onNew: () => ctx.go('#comms/inbox/new'), onBrowse: () => ctx.go('#comms/inbox/rooms') });
    css(box.node, { borderRight: '1px solid var(--border-subtle)', paddingRight: 'var(--spacing-md)' });
    const mid = css(K.col(), { minHeight: '0', gap: 'var(--spacing-sm)' }), side = css(K.col(), { minHeight: '0', overflowY: 'auto', gap: 'var(--spacing-md)' }); side.classList.add('sx-scroll-y');
    put(frame, box.node, mid);
    put(ctx.host, frame);
    ctx.cleanup(watch((name, p) => {
      if (['matrix::rooms', 'hub::read', 'hub::rooms', 'hub::presence'].includes(name)) box.paint();
      if (name === 'hub::account' || name === 'hub::hide') ctx.refresh();
      if (name === 'matrix::sync_health') { const old = mid.querySelector('[data-stalled]'), now = stalled(); if (old) old.remove(); if (now) mid.prepend(K.row(now, K.sp(), K.btn('RECONNECT', 'secondary', () => ctx.go('#comms/identity/connection')))); }
    }, ctx.alive));
    ctx.cleanup(() => { if (view) view.destroy(); if (threadView) threadView.destroy(); });
    if (!opts) {
      const pick = opening();
      if (!pick) { put(mid, K.empty('NO CONVERSATIONS YET'), K.tight(K.link('BROWSE', () => ctx.go('#comms/inbox/rooms')), K.link('NEW MESSAGE', () => ctx.go('#comms/inbox/new')))); return; }
      opts = { roomId: pick.room_id };
    }
    /* The list stays; only the conversation waits. */
    put(mid, skeleton(6, true));
    let draft = null;
    entering(opts).then(found => { draft = found.draft || null; return resolve(found); }).then(target => {
      if (!ctx.alive()) return;
      current = target.room; box.paint();
      const room = target.room, head = K.col(); css(head, { flex: 'none' });
      /* Beside the dock the window is narrow: the conversation keeps its width, the columns give way. */
      let wide = null;
      const layout = () => {
        const w = frame.clientWidth || 9999, showSide = !!wide && (w >= 520 || (threadView && w >= 380)), showInbox = w >= (showSide ? 560 : 380) && !(threadView && w < 620);
        box.node.hidden = !showInbox; side.hidden = !showSide;
        frame.style.gridTemplateColumns = (showInbox ? '196px ' : '') + 'minmax(0, 1fr)' + (showSide ? ' ' + wide : '');
      };
      const setSide = v => { wide = v; if (v && !side.isConnected) put(frame, side); layout(); };
      if (window.ResizeObserver) { const ro = new ResizeObserver(layout); ro.observe(frame); ctx.cleanup(() => ro.disconnect()); }
      /* PING is a button (it opens the form; nothing is sent until its own PING), MUTED a switch that shows its state. */
      const paintHead = r => fill(head, header(ctx, r, target, r && r.joined ? [K.btn('PING', 'secondary', () => view.ping()), r.invited ? null : K.chip('MUTED', !!r.muted, async () => {
        try { const x = await S.commsMute({ network: hub.net, roomId: r.room_id, before: !!r.muted, muted: !r.muted }); r.muted = x.muted; paintHead(r); box.paint(); } catch (e) { put(head, K.failed(e)); }
      }), iconBtn('menu', 'Run this room', () => ctx.go(roomHash(r, 'manage')))] : []));
      const closeThread = () => { if (threadView) { threadView.destroy(); threadView = null; } setSide('172px'); sideColumn(ctx, side, view.room(), target, view); css(side, { borderLeft: '', paddingLeft: '' }); };
      const openThread = (root, id) => {
        if (threadView) threadView.destroy();
        const r = view.room();
        threadView = conversation({ target: { room: r, ensure: async () => r }, compact: true, alive: ctx.alive, thread: id || root.event_id, root });
        setSide('226px'); css(side, { borderLeft: '1px solid var(--border-subtle)', paddingLeft: 'var(--spacing-md)' });
        fill(side, css(K.tight(K.L('THREAD'), K.sp(), iconBtn('close', 'Close the thread', closeThread)), { flex: 'none' }), threadView.node);
      };
      view = conversation({ target, alive: ctx.alive, at: tail && tail[0] === 'event' ? tail[1] : null, onThread: openThread, draft,
        onGo: d => ctx.go(d.roomId ? '#comms/' + enc(hub.key) + '/' + enc(d.roomId) : d.playerId ? '#comms/dm/' + enc(d.playerId) : '#comms/object/' + enc(d.objectId)),
        onSpeakAs: key => { speakAs(key); hub.loaded = false; ctx.go('#comms/' + enc(key)); },
        onRoom: (r, why) => { if (why === 'joined') { current = r; box.paint(); } paintHead(r); if (!threadView && why !== 'rooms') sideColumn(ctx, side, r, target, view); } });
      paintHead(room);
      const warn = stalled();
      fill(mid, warn ? K.row(warn, K.sp(), K.btn('RECONNECT', 'secondary', () => ctx.go('#comms/identity/connection'))) : '', head, view.node);
      if (room && room.invited && !room.joined) view.node.prepend(invitation(ctx, room));
      setSide('172px'); sideColumn(ctx, side, room, target, view);
      if (tail && tail[0] === 'thread' && tail[1]) openThread(null, tail[1]);
      else if (tail && tail[0] === 'event' && tail[2] === 'thread') openThread(null, tail[1]);
      view.focus();
    }).catch(e => { if (ctx.alive()) fill(mid, K.failed(e, ctx.refresh)); });
  }
  function invitation(ctx, room) {
    const status = K.col();
    const act = (action, b) => async () => {
      K.disable(b, true); fill(status, K.loading(action === 'join' ? 'JOINING' : 'DECLINING'));
      try { await S.commsRoomMembership({ network: hub.net, room, action }); if (ctx.alive()) ctx.go(action === 'join' ? roomHash(room) : '#comms'); if (ctx.alive() && action === 'join') ctx.refresh(); }
      catch (e) { if (ctx.alive()) { fill(status, K.failed(e)); K.disable(b, false); } }
    };
    const join = K.btn('JOIN', 'primary', () => act('join', join)()), no = K.link('DECLINE', () => act('decline', no)(), 'destructive');
    const s = K.sec('INVITED', el1(roomName(room)), el1('FROM ' + K.up(room.invited_by ? nameOf(room.invited_by) : '—') + (room.members ? ' · ' + K.num(room.members) + ' HERE' : ''), 'hint'), K.tight(no, K.sp(), join), status);
    css(s, { flex: 'none' });
    return s;
  }

  /* Running a room: who is here, what they may do, and your own settings for it. */
  function manageView(ctx, room) {
    const guild = hub.key, net = hub.net, status = K.col();
    /* The count is the list's own: the room's summary can say 0 for a room that has people in it. */
    const people = K.col();
    put(ctx.host, K.row(K.back(roomName(room), roomHash(room)), K.L(room.my_power >= 100 ? 'YOUR ROOM' : 'ROOM'), K.sp(), people));
    let sel = null;
    ctx.load(async () => { const [m, roles] = await Promise.all([S.commsMembers(guild, room.room_id), S.commsRoles(guild, room.room_id)]); learnAll(m && m.members); return { members: (m && m.members) || [], roles }; }, d => {
      fill(people, K.B(K.num(d.members.length) + (d.members.length === 1 ? ' PERSON' : ' PEOPLE')));
      const levels = (d.roles && d.roles.levels) || {}, users = levels.users || {}, base = Number(levels.users_default) || 0;
      const power = m => (users[m.user_id] != null ? Number(users[m.user_id]) : base), role = m => (power(m) >= 100 ? 'OWNER' : power(m) >= 50 ? 'MODERATOR' : 'MEMBER');
      const mine = Number(room.my_power) || 0, canKick = mine >= (levels.kick != null ? Number(levels.kick) : 50), canInvite = mine >= (levels.invite != null ? Number(levels.invite) : 0), canRole = mine >= 100;
      const left = K.col(), acts = K.col(); left.classList.add('sx-gap');
      const act = (label, fn, t) => K.link(label, fn, t);
      function paint() {
        const m = sel != null ? d.members[sel] : null;
        const tbl = K.table([['WHO', 40], ['ROLE', 28], ['STATE', 32]], d.members.map(x => [x.is_self ? K.up(x.name) : css(K.tight(who(x.name, x.player_id), K.L(idText(x.player_id), 'hint')), { gap: 'var(--spacing-sm)' }), x.is_self ? 'YOU · ' + role(x) : role(x), !x.presence ? '—' : x.presence.state === 'online' ? K.B('HERE') : x.presence.state === 'unavailable' ? K.B('AWAY', 'warning') : K.L(x.presence.last_active_ago != null ? K.ago(Date.now() - x.presence.last_active_ago) : 'OFF', 'hint')]), { on: sel, onRow: i => { sel = i; paint(); } });
        label(tbl, d.members.map(x => (x.is_self ? 'You' : nameOf(x.name, x.player_id)) + ', ' + role(x).toLowerCase()));
        fill(acts, m && !m.is_self ? K.tight(who(m.name, m.player_id, 'primary'), K.sp(),
          m.player_id ? act('MESSAGE', () => ctx.go('#comms/dm/' + enc(m.player_id))) : null,
          canRole && power(m) < 50 ? act('PROMOTE', () => setRole(m, 50)) : null, canRole && power(m) >= 50 && power(m) < 100 ? act('DEMOTE', () => setRole(m, 0)) : null,
          canKick && power(m) < mine ? act('REMOVE', () => member(m, 'kick'), 'destructive') : null, canKick && power(m) < mine ? act('BAN', () => member(m, 'ban'), 'destructive') : null) : K.empty(d.members.length ? 'PICK A MEMBER' : 'NOBODY HERE'));
        fill(left, tbl, acts, status);
      }
      const setRole = (m, level) => Shell.ticket({ title: level ? 'Promote' : 'Demote', verb: level ? 'PROMOTE' : 'DEMOTE', rows: [['who', nameOf(m.name, m.player_id)], ['room', roomName(room)], ['becomes', level ? 'MODERATOR' : 'MEMBER', 'primary']],
        sign: () => S.commsRoleSet({ guildId: guild, roomId: room.room_id, userId: m.user_id, level, snapshot: { levels: d.roles.levels, actor: d.roles.actor } }) }).then(ok => ok && ctx.alive() && ctx.refresh());
      const member = (m, action) => Shell.ticket({ title: action === 'kick' ? 'Remove from room' : 'Ban from room', verb: action === 'kick' ? 'REMOVE' : 'BAN', tone: 'destructive', rows: [['who', nameOf(m.name, m.player_id)], ['room', roomName(room)]],
        sign: () => S.commsMembership({ guildId: guild, roomId: room.room_id, userId: m.user_id, action, actor: net.user_id }) }).then(ok => ok && ctx.alive() && ctx.refresh());
      paint();
      const whom = inp('Invite a player', 'PLAYER ID', ''), invStatus = K.col();
      const invite = K.btn('INVITE', 'secondary', async () => {
        const pid = whom.field.value.trim();
        if (!/^1-\d{1,9}$/.test(pid)) return void fill(invStatus, K.failed('Use an id like 1-61'));
        const server = String(net.user_id || '').split(':').slice(1).join(':');
        K.disable(invite, true); fill(invStatus, K.loading('INVITING'));
        try { await S.commsMembership({ guildId: guild, roomId: room.room_id, userId: '@' + pid + ':' + server, action: 'invite', actor: net.user_id }); if (ctx.alive()) { fill(invStatus, line(K.ic('success', 'sm', 'accent-primary'), K.L('INVITED ' + pid, 'primary'))); whom.field.value = ''; } }
        catch (e) { if (ctx.alive()) fill(invStatus, K.failed(e)); }
        K.disable(invite, false);
      });
      const yours = K.col();
      const paintYours = () => fill(yours, 
        K.chk('MUTED', !!room.muted, async on => { try { const r = await S.commsMute({ network: net, roomId: room.room_id, before: !on, muted: on }); room.muted = r.muted; } catch (e) { put(yours, K.failed(e)); } paintYours(); }),
        K.chk('PINNED TO THE TOP', room.home_rank != null, async on => { try { const r = await S.commsRoomPin({ network: net, roomId: room.room_id, action: 'pin', pinned: on }); hub.rooms = r.rooms; room = hub.rooms.find(x => x.room_id === room.room_id) || room; } catch (e) { put(yours, K.failed(e)); } paintYours(); }));
      paintYours();
      /* Leaving is not a setting: it sits apart from MUTED and PINNED, as a button, behind its ticket. */
      const leave = K.row(K.sp(), K.btn('LEAVE THE ROOM', 'destructive', () => Shell.ticket({ title: 'Leave room', verb: 'LEAVE', tone: 'destructive', rows: [['room', roomName(room)], ['people', K.num(d.members.length)]], sign: () => S.leaveRoom(guild, room.room_id, net.user_id) }).then(ok => ok && ctx.alive() && ctx.go('#comms'))));
      leave.classList.add('sx-set-apart'); leave.dataset.leave = '1';
      const right = K.stack(canInvite ? K.sec('INVITE', whom, K.tight(K.sp(), invite), invStatus) : null, K.sec('FOR YOU', yours), leave);
      return K.grid('minmax(0, 1fr) 210px', left, right);
    }, 'READING THE ROOM');
  }

  /* New message and groups. The conversation is made by the first message. */
  function newView(ctx) {
    const guild = hub.key, net = hub.net, to = [];
    put(ctx.host, K.row(K.back('INBOX', '#comms'), K.L('NEW MESSAGE')));
    const results = K.col(), right = K.col(); right.classList.add('sx-gap');
    let seq = 0, people = [];
    const find = inp('To', 'NAME OR ID', '', v => search(v.trim()));
    function paintResults(state) {
      results.replaceChildren();
      if (state) return void put(results, state);
      if (!people.length) return void put(results, K.empty('NOBODY BY THAT NAME'));
      for (const p of people.slice(0, 9)) {
        const added = to.some(x => x.player_id === p.player_id), st = hub.known ? presenceOf(p.player_id) : null;
        const b = K.bxrow(face(p.player_id, p.pfp_attrs, 16, p.username), st ? K.dot(st) : null, who(p.username || p.player_id, p.player_id), K.L(idText(p.player_id), 'hint'), K.L(hide.on ? '' : K.up(p.tag || ''), 'hint'), K.sp(), added ? K.B('ADDED', 'solid') : K.link('ADD', () => { to.push(p); paintResults(); paintRight(); }));
        if (added) b.classList.add('sx-on');
        put(results, b);
      }
    }
    function search(q) {
      const mine = ++seq;
      paintResults(skeleton(6));
      setTimeout(async () => {
        if (mine !== seq || !ctx.alive()) return;
        try { const r = await S.people(guild, q); if (mine !== seq || !ctx.alive()) return; people = ((r && r.people) || []).filter(p => q || p.replicant !== true); learnAll(people); paintResults(); }
        catch (e) { if (mine === seq && ctx.alive()) paintResults(K.failed(e)); }
      }, q ? 140 : 0);
    }
    function paintRight() {
      const status = K.col(), name = inp('Group name', 'GROUP NAME', ''), first = inp('First message', 'MESSAGE', '');
      const send = K.btn('SEND', 'primary', async () => {
        const body = first.field.value.trim();
        if (!body || !to.length) return;
        K.disable(send, true); fill(status, K.loading('SENDING'));
        try {
          let roomId;
          if (to.length === 1) roomId = (await S.commsDirect({ network: net, player: to[0].player_id }, ctx.alive)).room_id;
          else { const r = await S.group(guild, to.map(p => p.player_id), name.field.value.trim()); roomId = r && r.room_id; if (!roomId) throw Error('The group could not be confirmed.'); }
          await S.commsSend({ guildId: guild, roomId, userId: net.user_id, body });
          if (ctx.alive()) ctx.go('#comms/' + enc(guild) + '/' + enc(roomId));
        } catch (e) { if (ctx.alive()) { fill(status, K.failed(e)); K.disable(send, false); } }
      });
      first.field.addEventListener('keydown', e => { if (e.key === 'Enter') send.click(); });
      fill(right, K.sec('TO · ' + to.length, ...(to.length ? to.map(p => css(K.tight(pp(p.player_id, p.pfp_attrs, 16), el1(K.up(nameOf(p.username || p.player_id, p.player_id))), K.sp(), iconBtn('close', 'Remove ' + nameOf(p.username || p.player_id, p.player_id), () => { to.splice(to.indexOf(p), 1); paintResults(); paintRight(); })), { minHeight: '20px' })) : [K.empty('NOBODY YET')])),
        to.length ? K.sec(to.length > 1 ? 'GROUP' : 'DIRECT', to.length > 1 ? name : null, first, K.tight(K.sp(), send), status) : null);
    }
    put(ctx.host, K.grid('minmax(0, 1fr) 210px', K.col(find, results), right));
    paintRight(); search('');
    find.field.focus();
  }

  /* Browse rooms and answer invitations. Opening a room does not join it. */
  function browseView(ctx) {
    const guild = hub.key;
    put(ctx.host, K.row(K.back('INBOX', '#comms'), K.L('ROOMS')));
    let server = null, query = '', servers = [], seq = 0, page = null, since = null;
    const chips = K.chips(), out = K.col(); out.classList.add('sx-gap');
    const find = inp('Find a room', 'FIND A ROOM', '', v => { query = v.trim(); since = null; read(140); });
    css(find, { flex: '1' });
    function paintChips() {
      fill(chips, ...servers.map(s => K.chip(s.mine ? 'LOCAL' : K.up(s.tag || s.name).slice(0, 10), (s.mine && !server) || server === s.server, () => { server = s.mine ? null : s.server; since = null; paintChips(); read(0); })));
    }
    function read(wait) {
      const mine = ++seq;
      fill(out, skeleton(8));
      setTimeout(async () => {
        if (mine !== seq || !ctx.alive()) return;
        try {
          page = await S.commsBrowse(guild, query, server, since);
          if (mine !== seq || !ctx.alive()) return;
          const rooms = (page && page.rooms) || [];
          if (page && page.directory_available === false) return void fill(out, K.empty('THIS SERVER LISTS NO ROOMS'));
          if (!rooms.length) return void fill(out, K.empty(query ? 'NO ROOM BY THAT NAME' : 'NO ROOMS LISTED'));
          for (const r of rooms) hub.browsed.set(r.room_id, r);
          /* The room's name is the row's button (K.table rowDoor); the row is named by what it opens. */
          fill(out, K.table([['ROOM', 44], ['NET', 16], ['PEOPLE', 16], ['YOU', 24]], rooms.map(r => { const live = hub.rooms.find(x => x.room_id === r.room_id) || r; return [roomName(r), server ? 'GALAXY' : 'LOCAL', K.num(r.members), live.joined ? K.B(live.muted ? 'MUTED' : 'JOINED') : live.invited ? K.B('INVITED', 'warning') : K.L('OPEN', 'accent')]; }),
            { onRow: i => ctx.go(roomHash(rooms[i])), rowDoor: true, rowName: (r, i) => K.up(roomName(rooms[i]) + ', ' + K.num(rooms[i].members) + ' people') }), K.tight(K.L(K.num(rooms.length) + ' LISTED', 'hint'), K.sp(), page.next_batch ? K.link('MORE', () => { since = page.next_batch; read(0); }) : null));
        } catch (e) { if (mine === seq && ctx.alive()) fill(out, K.failed(e, () => read(0))); }
      }, wait);
    }
    const invited = hub.rooms.filter(r => r.invited && !r.joined && listed(r));
    const right = K.stack(invited.length ? K.col(...invited.map(r => invitation(ctx, r))) : K.sec('INVITED · 0', K.empty('NO INVITATIONS')));
    put(ctx.host, K.grid('minmax(0, 1fr) 210px', K.stack(K.tight(find, chips), out), right));
    S.commsServers().then(r => { if (!ctx.alive()) return; servers = (r && r.servers) || []; paintChips(); }).catch(() => {});
    read(0);
  }

  /* ── People ─────────────────────────────────────────────────────────────── */
  /* The directory: who is here now first, then guild-mates, then everyone else; replicants are not listed
     until asked for. The app sends the first 200 of its own ordering and says how many there are in all. */
  function peopleView(ctx) {
    const guild = hub.key, pane = (ctx.host.closest && ctx.host.closest('.sx-body')) || ctx.host;
    /* A page is as many rows as the pane shows without scrolling (the roster's FIT rule): its height less the find
       line, the table's head and the pager, at a row's 21px. Measured again when the window changes size. */
    const fit = () => { const h = pane.clientHeight || 0; return h ? Math.max(8, Math.min(60, Math.floor((h - 100) / 21))) : 12; };
    let PAGE = fit();
    const refit = () => { const n = fit(); if (n === PAGE || !ctx.alive()) return; PAGE = n; from = Math.floor(from / PAGE) * PAGE; if (people.length) paint(); };
    window.addEventListener('resize', refit); ctx.cleanup(() => window.removeEventListener('resize', refit));
    let query = '', only = 'all', bots = false, people = [], total = null, sel = ctx.rest[0] || null, from = 0, seq = 0, carded = false;
    const out = K.col(), right = K.col(), chips = K.chips(); out.classList.add('sx-gap'); right.classList.add('sx-gap');
    const find = inp('Find a player', 'NAME OR ID', '', v => { query = v.trim(); from = 0; read(140); });
    css(find, { flex: '1' });
    const mine = () => (hub.me && hub.me.guild_id) || String(guild || '').split('#')[0];
    const rank = p => [p.replicant === true ? 1 : 0, presenceOf(p.player_id) === 'here' ? 0 : presenceOf(p.player_id) === 'away' ? 1 : 2, p.guild_id === mine() ? 0 : 1, p.username ? 0 : 1];
    const ordered = list => list.map((p, n) => [p, n, rank(p)]).sort((a, b) => { for (let k = 0; k < 4; k++) if (a[2][k] !== b[2][k]) return a[2][k] - b[2][k]; return a[1] - b[1]; }).map(x => x[0]);
    const known = () => people.some(p => typeof p.replicant === 'boolean');
    const shown = () => ordered(people.filter(p => (bots || p.replicant !== true || !!query) && (only === 'all' || (only === 'guild' ? p.guild_id === mine() : presenceOf(p.player_id) === 'here'))));
    function paintChips() {
      fill(chips, ...[['guild', 'GUILD'], ['all', 'ALL']].concat(hub.known ? [['here', 'HERE NOW']] : []).map(([id, label]) => K.chip(label, only === id, () => { only = id; from = 0; paintChips(); paint(); })),
        known() ? K.chip('REPLICANTS', bots, () => { bots = !bots; from = 0; paintChips(); paint(); }) : null);
    }
    function paint() {
      const list = shown(), rows = list.slice(from, from + PAGE);
      if (!list.length) return void fill(out, K.empty(query ? 'NOBODY BY THAT NAME' : only === 'here' ? 'NOBODY HERE NOW' : 'NOBODY LISTED'));
      /* SEEN is drawn only when the chat service has said something of someone on the list. */
      const seen = hub.known && list.some(p => presenceOf(p.player_id));
      const seenOf = p => { const s = presenceOf(p.player_id); return s === 'here' ? K.B('NOW') : s === 'away' ? K.B('AWAY', 'warning') : s ? K.L(seenText(p.player_id), 'hint') : K.L('—', 'hint'); };
      const tbl = K.table([['PLAYER', seen ? 50 : 62], ['GUILD', seen ? 28 : 38]].concat(seen ? [['SEEN', 22]] : []), rows.map(p => [css(K.tight(face(p.player_id, p.pfp_attrs, 16, p.username), (a => { if (a.dataset && a.dataset.dossier) { a.classList.add('sx-row-door'); a.setAttribute('role', 'button'); } return a; })(who(p.username || p.player_id, p.player_id)), K.L(idText(p.player_id), 'hint'), p.replicant === true ? K.L('REPLICANT', 'hint') : null), { gap: 'var(--spacing-sm)', minHeight: '18px' }), K.up(p.tag || p.guild_id || '—')].concat(seen ? [seenOf(p)] : [])),
        /* A row is a person: pressing it opens their dossier (MESSAGE and CHALLENGE are there); the row ends with the
           map of their planet, when a card already read names one, and the message door. */
        { on: rows.findIndex(p => p.player_id === sel), onRow: i => Shell.dossier(rows[i].player_id), rowName: (r, i) => K.up(nameOf(rows[i].username || rows[i].player_id, rows[i].player_id) + ', ' + (rows[i].tag || rows[i].guild_id || '')),
          doors: (r, i) => K.personDoors(rows[i].player_id, ((hub.refs.get(rows[i].player_id) || {}).card || {}).planet_id, rows[i].username, nameOf(rows[i].username || rows[i].player_id, rows[i].player_id)) });
      /* The count is the app's when it gives one; a full page of 200 without one is said as that. */
      const of = !query && only === 'all' && Number.isFinite(total) && total > people.length ? K.num(list.length) + ' LISTED OF ' + K.num(total) : K.num(list.length) + (people.length >= 200 && !Number.isFinite(total) ? '+' : '');
      fill(out, tbl, K.tight(K.L((from + 1) + '–' + (from + rows.length) + ' OF ' + of, 'hint'), K.sp(), from > 0 ? K.link('BACK', () => { from -= PAGE; paint(); }) : null, from + PAGE < list.length ? K.link('NEXT', () => { from += PAGE; paint(); }) : null));
    }
    function read(wait) {
      const mineSeq = ++seq;
      fill(out, skeleton(PAGE));
      setTimeout(async () => {
        if (mineSeq !== seq || !ctx.alive()) return;
        try { const r = await S.people(guild, query); if (mineSeq !== seq || !ctx.alive()) return; people = (r && r.people) || []; total = r && Number.isFinite(Number(r.total)) ? Number(r.total) : null; learnAll(people); paintChips(); paint(); if (sel && !carded) { carded = true; card(); } }
        catch (e) { if (mineSeq === seq && ctx.alive()) fill(out, K.failed(e, () => read(0))); }
      }, wait);
    }
    function you() {
      const s = K.sec('YOU', K.chk('SHOW I AM HERE', !!hub.sharing, async on => {
        try { const r = await S.statusSharing(guild, on); hub.sharing = !!(r && r.enabled); } catch (e) { put(s.lastChild, K.failed(e)); }
        if (ctx.alive()) card();
      }));
      return hub.sharing == null ? null : s;
    }
    async function card() {
      if (!sel) return void fill(right, you());
      const p = people.find(x => x.player_id === sel) || { player_id: sel }, wanted = sel;
      fill(right, K.sec(K.up(nameOf(p.username || sel, sel)), K.loading('READING')), you());
      await refsFor([sel]);
      if (!ctx.alive() || sel !== wanted) return;
      const c = (hub.refs.get(sel) || {}).card, status = K.col(), name = nameOf(p.username || (c && c.title) || sel, sel);
      /* The id is written whole on its own line: a number is never cut. */
      fill(right, K.sec('PLAYER', person(sel, c, p.username, p.pfp_attrs, 32, p.tag),
        ...((c && c.rows) || []).map(reading), hub.known && presenceOf(sel) ? K.kv('SEEN', seenText(sel)) : null, K.btn('MESSAGE', 'primary', () => ctx.go('#comms/dm/' + enc(sel))), status),
        personDo(sel, name, c),
        K.sec('MORE', K.tight(K.link('CHALLENGE', async () => { try { await S.challengePlayer(sel); } catch (e) { fill(status, K.failed(e)); } })), K.tight(K.link('OPEN ' + K.up(name), () => Shell.dossier(sel))), c && c.planet_id ? K.tight(K.link('WATCH PLANET', () => Shell.map(c.planet_id))) : null), you());
    }
    put(ctx.host, K.grid('minmax(0, 1fr) 210px', K.stack(K.tight(find, chips), out), right));
    ctx.cleanup(watch(name => { if (name === 'hub::presence') { paintChips(); if (people.length) paint(); card(); } }, ctx.alive));
    paintChips(); card(); read(0);
  }

  /* ── Search ─────────────────────────────────────────────────────────────── */
  /* A hit's words with the term marked: text nodes and a SUI tone, never markup. */
  function marked(text, term) {
    const s = K.el('span', 'sui-text-tiny sx-body-text'), low = text.toLowerCase(), t = String(term || '').toLowerCase();
    let at = 0;
    while (t && at < text.length) {
      const i = low.indexOf(t, at);
      if (i < 0) break;
      s.append(text.slice(at, i));
      const m = K.el('mark', 'sui-text-warning', text.slice(i, i + t.length)); css(m, { background: 'none', color: 'var(--text-warning)' });
      s.append(m); at = i + t.length;
    }
    s.append(text.slice(at));
    return s;
  }
  function searchView(ctx) {
    const guild = hub.key, actor = hub.net.user_id;
    let hits = [], next = null, busy = false, query = ctx.rest[0] || '';
    const out = K.col(), right = K.col(); out.classList.add('sx-gap'); right.classList.add('sx-gap');
    const find = inp('Search messages', 'SEARCH', query);
    css(find, { flex: '1' });
    find.field.addEventListener('keydown', e => { if (e.key === 'Enter') { query = find.field.value.trim(); hits = []; next = null; run(); } });
    /* The room as it is named everywhere else (and hidden with the names). */
    const where = h => { const r = hub.rooms.find(x => x.room_id === h.room_id); return r ? roomName(r) : hide.on ? 'ROOM' : K.up(h.room_name || ''); };
    function paint(fail) {
      out.replaceChildren();
      /* Nothing searched yet: the field says what it is; no sentence tells the player how to use it (T9). */
      if (!query) return;
      for (const h of hits) {
        const m = h.message, a = K.el('a', 'col'); a.href = '#comms/' + enc(guild) + '/' + enc(h.room_id) + '/event/' + enc(m.event_id);
        css(a, { paddingBottom: 'var(--spacing-sm)', borderBottom: '1px solid var(--border-subtle)' });
        /* A battle message is found by its link; what is shown is the battle, not the address. */
        const words = m.sim ? ['BATTLE', m.sim.name, m.sim.difficulty, Array.isArray(m.sim.units) ? m.sim.units.join(' V ') : ''].filter(Boolean).join(' · ') : clean(m.body);
        a.setAttribute('aria-label', K.up(whoOf(m)) + ' in ' + where(h) + ', ' + when(m.ts));
        put(a, K.tight(el1(K.up(whoOf(m)), 'primary'), el1(where(h), 'hint'), K.sp(), K.L(when(m.ts), 'hint')), marked(words.slice(0, 240), query));
        put(out, a);
      }
      if (busy) put(out, hits.length ? K.loading('SEARCHING') : skeleton(5, true));
      else if (fail) put(out, K.failed(fail, run));
      else if (!hits.length) put(out, K.empty('NOTHING FOUND'));
      else put(out, K.tight(K.L(K.num(hits.length) + ' FOUND', 'hint'), K.sp(), next ? K.link('MORE', run) : null));
      const rooms = new Map(); for (const h of hits) rooms.set(where(h), (rooms.get(where(h)) || 0) + 1);
      const ids = idsIn(query).filter(id => (hub.refs.get(id) || {}).card);
      fill(right, ...ids.slice(0, 1).map(id => { const c = hub.refs.get(id).card; return K.sec('OBJECTS', css(K.tight(K.ibox(String(c.icon || '').replace(/^icon-/, '') || 'unknown'), flush(el1(K.up(refTitle(c, id))), el1(K.up(hide.on ? c.kind : c.subtitle || ''), 'hint'))), { minHeight: '26px' }), /^(2|9)-/.test(id) ? K.tight(K.link('MESSAGES', () => ctx.go('#comms/object/' + enc(id)))) : null, K.tight(K.link('OPEN ' + K.up(refTitle(c, id).split(' ' + id).join('')), () => Shell.dossier(id)))); }),
        rooms.size ? K.sec('WHERE', ...[...rooms].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([n, c]) => K.kv(K.up(n), String(c)))) : null);
    }
    async function run() {
      if (!query || busy) return;
      busy = true; paint();
      let fail = null;
      try {
        const [p] = await Promise.all([S.commsSearch(guild, null, query, next, actor), refsFor(idsIn(query))]);
        if (!ctx.alive()) return;
        hits = hits.concat((p && p.hits) || []); next = (p && p.next_batch) || null;
        learnAll(hits.map(h => h.message));
      } catch (e) { if (!ctx.alive()) return; fail = e; }
      busy = false; paint(fail);
    }
    put(ctx.host, K.grid('minmax(0, 1fr) 200px', K.stack(K.tight(find, K.B('EVERYWHERE', 'solid')), out), right));
    paint(); if (query) run(); else find.field.focus();
  }

  /* ── Identity and connection ────────────────────────────────────────────── */
  const PHASE = { live: ['CONNECTED', 'default'], idle: ['CONNECTED', 'default'], stalled: ['STALLED', 'warning'], connecting: ['SIGNING IN', 'warning'], expired: ['EXPIRED', 'destructive'], signed_out: ['SIGNED OUT', 'destructive'] };
  const phaseOf = (phase, signedIn) => (signedIn === false && (phase === 'idle' || !phase) ? ['NEVER SIGNED IN', 'warning'] : PHASE[phase] || ['—', 'default']);
  async function identities() {
    const [state, roster] = await Promise.all([S.commsIdentities(), S.production(false).catch(() => null)]);
    const names = new Map(((roster && roster.rows) || []).map(r => [r.player_id, r.name || r.player_id]));
    const base = String(hub.key || '').split('#')[0], ids = (state && state.identities) || {};
    const rows = Object.keys(ids).filter(k => k.split('#')[0] === base).map(k => { const id = ids[k], pid = id.as_player || k.split('#')[1] || null; return { key: k, pid, name: pid ? names.get(pid) || pid : null, phase: id.phase, since: id.since_ms, reason: id.reason, step: id.step, send: !!(id.capabilities && id.capabilities.send), user: id.user_id }; });
    if (!rows.some(r => r.key === base)) rows.unshift({ key: base, pid: null, name: null, phase: hub.key === base ? hub.net.state : null, send: hub.key === base && hub.net.logged_in });
    rows.sort((a, b) => (a.pid ? 1 : 0) - (b.pid ? 1 : 0) || String(a.name).localeCompare(String(b.name)));
    return { rows, total: names.size, state };
  }
  function identityView(ctx) {
    const net = hub.net;
    ctx.load(identities, d => {
      const me = (hub.me && hub.me.player_id) || '', myName = (hub.me && hub.me.name && hub.me.name !== me && hub.me.name) || '', status = K.col();
      const row = r => {
        const on = r.key === hub.key, ph = phaseOf(r.phase, !!r.user || r.send);
        const b = K.el('div', 'bx sx-row' + (on ? ' sx-on' : '')); css(b, { padding: 'var(--spacing-sm) var(--spacing-md)' });
        b.dataset.identity = r.key;
        /* One status per row: the one you speak as says SPEAKING while it can; otherwise the row says what state it is in. */
        put(b, pp(r.pid || me, null, 28), css(flush(el1(r.pid ? K.up(r.name) : K.up(myName || me) + ' · YOU', on ? 'primary' : null), el1(r.pid ? r.pid + ' · REPLICANT' : (myName ? me + ' · ' : '') + K.up(net.guild_name || ''), 'hint')), { flex: '1' }),
          on && r.send ? K.B('SPEAKING', 'solid') : K.B(ph[0], ph[1]),
          on ? null : r.send ? K.link('SPEAK AS', () => { speakAs(r.key); hub.loaded = false; ctx.refresh(); }) : r.pid ? K.link('OPEN', () => openOwn(r.pid)) : K.link('CONNECTION', () => ctx.go('#comms/identity/connection')));
        return b;
      };
      const openOwn = async pid => { fill(status, K.loading('OPENING')); try { await S.openReplicantChat(pid); if (ctx.alive()) status.replaceChildren(); } catch (e) { if (ctx.alive()) fill(status, K.failed(e)); } };
      const add = inp('Replicant id', 'REPLICANT ID', '');
      css(add, { width: '110px' });
      const left = K.stack(K.tight(K.L('SPEAK AS'), K.sp(), K.L(d.rows.filter(r => r.send).length + (d.total ? ' OF ' + K.num(d.total) : '') + ' SIGNED IN', 'hint')), css(K.col(...d.rows.map(row)), { gap: 'var(--spacing-sm)' }),
        K.tight(add, K.link('OPEN IN ITS OWN WINDOW', () => openOwn(add.field.value.trim())), K.sp()), status);
      const ph = phaseOf(net.state, !!net.user_id);
      const muted = hub.rooms.filter(r => r.muted && r.joined && listed(r));
      const right = K.stack(K.sec(net.as_player ? K.up(speaker().name || net.as_player) : K.up(myName || me) + ' · YOU', K.kv('STATE', ph[0], ph[1] === 'default' ? 'primary' : ph[1]), K.kv('TAG', K.up(net.tag || '—')), K.kv('HOME', K.up(net.guild_name || '—')), K.kv('ROOMS', K.num(hub.rooms.filter(r => r.joined && listed(r)).length)), K.tight(K.link('CONNECTION', () => ctx.go('#comms/identity/connection')))),
        /* Hide names: one switch for Messages and the dock, kept on this machine. */
        K.sec('SHOWN', K.chk('HIDE NAMES', hide.on, on => { setHide(on); if (ctx.alive()) ctx.refresh(); })),
        K.sec('MUTED', ...(muted.length ? muted.slice(0, 6).map(r => css(K.tight(el1(roomName(r)), K.sp(), K.link('UNMUTE', async () => { try { await S.commsMute({ network: net, roomId: r.room_id, before: true, muted: false }); r.muted = false; } catch (e) { fill(status, K.failed(e)); } if (ctx.alive()) ctx.refresh(); })), { minHeight: '16px' })) : [K.empty('NOTHING MUTED')])));
      return K.grid('minmax(0, 1fr) 200px', left, right);
    }, 'READING IDENTITIES');
  }
  function connectionView(ctx) {
    const net = hub.net, operator = hub.me && hub.me.player_id, ph = phaseOf(net.state, !!net.user_id);
    put(ctx.host, K.row(K.back('IDENTITY', '#comms/identity'), K.L('CONNECTION'), K.sp(), K.B(ph[0], ph[1])));
    const steps = K.col(), status = K.col(), table = K.col();
    function paintSteps() {
      const s = hub.steps;
      steps.replaceChildren();
      if (!s || !s.steps.length) return;
      put(steps, K.L(s.connecting ? 'SIGNING IN' : 'LAST SIGN-IN', 'hint'), ...s.steps.map((x, i) => K.bxrow(K.L(String(i + 1), 'hint'), el1(K.up(x.label || x.key)), K.sp(), K.B({ done: 'DONE', active: 'NOW', failed: 'REFUSED', todo: 'WAITING' }[x.state] || K.up(x.state), x.state === 'failed' ? 'destructive' : x.state === 'done' ? 'default' : 'warning'))), s.error ? K.T(s.error) : null);
    }
    const change = (action, b) => async () => {
      K.disable(b, true); fill(status, K.loading(action === 'connect' ? 'SIGNING IN' : 'SIGNING OUT'));
      try { await S.commsConnectionChange({ network: net, operator, action }); if (ctx.alive()) ctx.refresh(); }
      catch (e) { if (ctx.alive()) { fill(status, K.failed(e)); K.disable(b, false); } }
    };
    const signIn = K.btn(net.logged_in ? 'RECONNECT' : 'SIGN IN', net.logged_in ? 'secondary' : 'primary', () => change('connect', signIn)());
    if (net.state === 'connecting') K.disable(signIn, true);
    const left = K.stack(net.logged_in ? (stalled() ? K.row(stalled(), K.sp()) : null) : K.row(K.alert(net.state === 'connecting' ? 'SIGNING IN' : 'SIGNED OUT OF MESSAGES', net.state === 'connecting' ? 'default' : 'warning'), K.sp(), signIn),
      net.reason || (hub.status && hub.status.error) ? K.T(net.reason || hub.status.error) : null, steps, status, table);
    const right = K.stack(K.sec('SERVICE', K.kv('CHAT', ph[0], ph[1] === 'default' ? 'primary' : ph[1]), K.kv('SINCE', net.since_ms ? K.ago(net.since_ms) : '—'), K.kv('HOME', K.up(String(net.homeserver || '—').replace(/^https?:\/\//, '').replace(/\/$/, ''))), K.kv('SYNC', hub.health.ok === false ? 'STALLED' : net.logged_in ? 'IN SYNC' : '—', hub.health.ok === false ? 'warning' : 'primary'),
      net.next_try_ms ? K.kv('NEXT TRY', K.clock(Math.max(0, (net.next_try_ms - Date.now()) / 1000))) : null, net.logged_in ? K.tight(K.sp(), signIn) : null),
      K.sec('ACCOUNT', K.kv('ID', el1(net.user_id || '—')), K.kv('GUILD', K.up(net.guild_name || '—'))),
      net.logged_in ? K.tight(K.link('SIGN OUT', () => Shell.ticket({ title: 'Sign out of messages', verb: 'SIGN OUT', tone: 'destructive', rows: [['account', net.user_id || '—'], ['home', net.guild_name || '—']], sign: () => S.commsConnectionChange({ network: net, operator, action: 'disconnect' }) }).then(ok => ok && ctx.alive() && ctx.refresh()), 'destructive')) : null);
    put(ctx.host, K.grid('minmax(0, 1fr) 210px', left, right));
    paintSteps();
    identities().then(d => { if (!ctx.alive()) return; fill(table, K.table([['IDENTITY', 40], ['STATE', 34], ['SINCE', 26]], d.rows.map(r => { const p = phaseOf(r.phase, !!r.user || r.send); return [r.pid ? K.up(r.name) : 'YOU', K.B(p[0], p[1]), r.since ? K.ago(r.since) : '—']; }))); }).catch(e => { if (ctx.alive()) fill(table, K.failed(e)); });
    ctx.cleanup(watch(name => { if (name === 'matrix::status') paintSteps(); if (name === 'hub::account') ctx.refresh(); }, ctx.alive));
  }

  Shell.register('comms', {
    title: 'Messages', about: 'Inbox, people, search, identity',
    subs: [['inbox', 'INBOX'], ['people', 'PEOPLE'], ['search', 'SEARCH'], ['identity', 'IDENTITY']],
    render(ctx) {
      const rest = ctx.rest, wantKey = ctx.sub === 'inbox' && /^0-\d{1,9}(#1-\d{1,9})?$/.test(rest[0] || '') ? rest[0] : null;
      if (wantKey && wantKey !== hub.key) { speakAs(wantKey); hub.loaded = false; }
      /* While the account is read for the first time the screen keeps its shape: the list and the conversation
         as rows, never a bare line. Afterwards what was read last is drawn at once (a room switch never blanks
         the list) and a list older than a few seconds is read again behind it. */
      const inboxLike = ctx.sub === 'inbox' && !['new', 'rooms'].includes(rest[0]);
      const slot = inboxLike ? K.grid('150px minmax(0, 1fr)', skeleton(12), skeleton(6, true)) : K.col(skeleton(8)); slot.classList.add('sx-gap');
      slot.dataset.reading = '1';
      const draw = () => {
        if (!ctx.alive()) return;
        slot.remove();
        if (wantKey && hub.key !== wantKey) return void put(ctx.host, K.failed('No chat account for ' + wantKey, () => ctx.go('#comms')));
        if (ctx.sub === 'identity' && hub.net) return rest[0] === 'connection' ? connectionView(ctx) : identityView(ctx);
        const hold = K.col(); hold.classList.add('sx-gap');
        if (gate(hold, ctx.refresh)) { put(ctx.host, hold); ctx.cleanup(watch(name => { if (name === 'hub::account') ctx.refresh(); }, ctx.alive)); return; }
        if (ctx.sub === 'people') return peopleView(ctx);
        if (ctx.sub === 'search') return searchView(ctx);
        if (rest[0] === 'new') return newView(ctx);
        if (rest[0] === 'rooms') return browseView(ctx);
        if (rest[0] === 'object' && rest[1]) return windowView(ctx, { objectId: rest[1] });
        if (rest[0] === 'dm' && rest[1]) return windowView(ctx, { playerId: rest[1] });
        if (rest[0] === 'about' && rest[1]) return windowView(ctx, { about: rest[1], playerId: rest[2] });
        if (wantKey && rest[1]) {
          const room = hub.rooms.find(r => r.room_id === rest[1]) || hub.browsed.get(rest[1]);
          if (rest[2] === 'manage' && room && room.joined) return manageView(ctx, room);
          return windowView(ctx, { roomId: rest[1] }, rest.slice(2));
        }
        windowView(ctx, null);
      };
      const fail = e => { if (ctx.alive()) { if (!slot.isConnected) put(ctx.host, slot); slot.style.display = 'block'; fill(slot, K.failed(e, ctx.refresh)); } };
      if (hub.loaded && hub.net && hub.net.logged_in) {
        try { draw(); } catch (e) { fail(e); }
        if (Date.now() - hub.at > STALE_MS) load().then(() => { if (!ctx.alive()) return; if (!hub.net || !hub.net.logged_in) ctx.refresh(); else tell('hub::rooms'); }).catch(() => {});
        return;
      }
      put(ctx.host, slot);
      load().then(draw).catch(fail);
    },
  });
})();
