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
  const COMMANDS = [['/dm', 'PLAYER'], ['/join', 'ROOM'], ['/ping', 'KIND ID'], ['/pin', 'LAST MESSAGE'], ['/mute', ''], ['/as', 'IDENTITY'], ['/whois', 'ID'], ['/leave', ''], ['/help', '']];

  const css = (n, s) => { Object.assign(n.style, s); return n; };
  /* replaceChildren that skips what is absent, as the kit's builders do. */
  const fill = (n, ...kids) => { n.replaceChildren(); return K.add(n, kids); };
  const put = (n, ...kids) => K.add(n, kids);
  /* SUI gives a text field a 256px floor at a specificity the kit's reset cannot reach. */
  const inp = (...a) => { const f = K.input(...a); f.style.minWidth = '0'; f.field.style.minWidth = '0'; f.field.style.width = '100%'; return f; };
  const isLine = m => !!m && (m.local === 'note' || m.kind === 'event' || m.kind === 'guild_plan' || m.gone || (m.kind === 'notice' && m.body === 'message removed') || !!(m.work && m.work.kind !== 'offer'));
  const say = e => String((e && e.message) || e || 'Unavailable');
  const enc = encodeURIComponent;
  const pad = n => String(n).padStart(2, '0');
  const MONTHS = 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ');
  function hhmm(ts) { if (!ts) return '—'; const d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function dayOf(ts) {
    const d = new Date(ts), n = new Date(), day = x => Math.floor(new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime() / 86400000);
    const gap = day(n) - day(d);
    return gap <= 0 ? 'TODAY' : gap === 1 ? 'YESTERDAY' : MONTHS[d.getMonth()] + ' ' + d.getDate();
  }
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
  function learn(pid, attrs) { if (/^1-\d{1,9}$/.test(pid || '') && attrs && (typeof attrs === 'string' || typeof attrs === 'object')) faces.set(pid, attrs); }
  const learnAll = list => { for (const x of list || []) if (x) learn(x.player_id || pidOf(x.user_id || x.sender), x.pfp_attrs); };
  const pp = (pid, own, size) => K.pp(own || (pid && faces.get(pid)) || null, size);
  const flush = (...kids) => { const c = K.col(...kids); c.classList.add('sx-flush'); return c; };
  const line = (...kids) => css(K.tight(...kids), { minHeight: '14px', gap: 'var(--spacing-sm)' });
  const el1 = (text, t) => { const l = K.L(text, t); l.classList.add('el'); return l; };
  function divider(text, t) { const d = K.el('div', 'dv'); put(d, K.L(text, t || 'hint')); if (t === 'warning') d.style.color = 'var(--text-warning)'; return d; }
  /* People coming and going: one quiet line for a run of the same thing, each person named. */
  const whoOf = m => (m.self ? 'YOU' : m.sender_name || pidOf(m.sender) || m.sender || '—');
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
  const hub = { status: null, net: null, key: null, rooms: [], presence: {}, known: false, sharing: null, health: { ok: true }, steps: null, typing: {},
    handlers: new Set(), viewing: new Map(), browsed: new Map(), refs: new Map(), sent: [], me: null, stops: null, selfName: '' };
  try { hub.key = localStorage.getItem('structs.console.speak-as') || null; } catch (e) { /* private mode */ }
  const listed = r => r && !r.system && !r.sim_match && !r.superseded;
  const unreadTotal = () => hub.rooms.filter(r => listed(r) && r.joined).reduce((n, r) => n + (Number(r.unread) || 0), 0);
  const objectOf = room => { const m = /^#(?:planet|fleet)-(\d{1,2}-\d{1,9}):/.exec((room && room.canonical_alias) || ''); return m ? m[1] : null; };
  function roomName(room) {
    if (!room) return '—';
    const n = K.up(room.name || room.canonical_alias || room.room_id);
    return room.section === 'direct' || objectOf(room) || n.startsWith('#') ? n : '#' + n;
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

  let recount = 0;
  function countSoon() { clearTimeout(recount); recount = setTimeout(() => { Shell.state.counts.unread = hub.net && hub.net.logged_in ? unreadTotal() : Shell.state.counts.unread; Shell.refreshCounts(); }, 400); }
  function dispatch(name, p) {
    p = p || {};
    const mine = !p.guild_id || p.guild_id === hub.key;
    if (name === 'matrix::rooms' && mine && Array.isArray(p.rooms)) { hub.rooms = p.rooms; learnAll(p.rooms); countSoon(); }
    if (name === 'matrix::sync_health' && mine) hub.health = { ok: p.ok !== false, reason: p.reason || '', at: Date.now() };
    if (name === 'matrix::typing' && mine) hub.typing[p.room_id] = Array.isArray(p.names) ? p.names : [];
    if (name === 'matrix::status' && Array.isArray(p.steps)) hub.steps = { steps: p.steps, connecting: !!p.connecting, error: p.error || null, as_player: p.as_player || null };
    if (name === 'matrix::state' && hub.net && p.identities && p.identities[hub.key]) {
      const id = p.identities[hub.key];
      if (id.phase && id.phase !== hub.net.state) { hub.net.state = id.phase; hub.net.reason = id.reason || null; hub.net.logged_in = ['idle', 'live', 'stalled'].includes(id.phase) && !!hub.net.user_id; name = 'hub::account'; }
    }
    if (name === 'matrix::timeline' && mine) { learnAll(p.messages); maybePreview(p); }
    for (const h of [...hub.handlers]) { try { h(name, p); } catch (e) { /* one view must not stop the others */ } }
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
  async function load(key) {
    listen();
    const status = await S.commsStatus(key || hub.key || undefined);
    const nets = (status && status.networks) || [];
    const net = nets.find(n => n.guild_id === (key || hub.key)) || nets.find(n => n.guild_id === status.selected) || nets[0] || null;
    hub.status = status; hub.net = net; hub.key = net ? net.guild_id : null; hub.rooms = []; hub.loaded = false;
    if (!hub.me) { try { hub.me = await S.accountContext(); } catch (e) { hub.me = null; } }
    if (net && net.logged_in) {
      const r = await S.commsRooms(hub.key);
      hub.rooms = (r && r.rooms) || []; hub.loaded = true; learnAll(hub.rooms);
      speaker();
      try { const p = await S.commsPresence(hub.key); hub.presence = (p && p.presence) || {}; hub.known = !!(p && p.known); hub.sharing = p ? !!p.sharing : null; } catch (e) { hub.presence = {}; hub.known = false; }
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
        for (const id of chunk) { const card = got.find(c => c.id === id) || null; hub.refs.set(id, { card, at: Date.now() }); if (card && card.kind === 'player') learn(id, card.pfp_attrs); }
      } catch (e) { /* a row that cannot be read is not drawn */ }
    }
    return want.length;
  }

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
    const sub = card.kind === 'planet' ? (bad ? 'RAIDED · SHIELD ' + K.num(card.shield) : card.subtitle)
      : card.kind === 'fleet' ? (card.away ? 'AWAY' : 'ON STATION') + (card.location ? ' · ' + card.location : '')
      : card.kind === 'struct' ? (card.destroyed ? 'DESTROYED' : card.subtitle) : card.subtitle;
    const names = css(flush(el1(K.up(card.title || card.id)), el1(K.up(sub || card.id), bad || card.destroyed ? 'destructive' : 'hint')), { flex: '1' });
    const icon = card.kind === 'player' ? pp(card.id, card.pfp_attrs, 22) : K.ibox(String(card.icon || 'icon-unknown').replace(/^icon-/, ''), bad ? 'accent-destructive' : null);
    const more = K.col(); more.hidden = true;
    const caret = iconBtn('menu', 'More for ' + card.id, () => {
      more.hidden = !more.hidden;
      if (more.hidden || more.childNodes.length) return;
      for (const r of card.rows || []) put(more, K.kv(K.up(r.label), K.up(r.value)));
      put(more, line(K.L('READ ' + K.ago(readAt) + ' AGO', 'hint'), K.sp(), K.link('COPY ID', () => { try { navigator.clipboard.writeText(card.id); } catch (e) { /* no clipboard */ } })), menuRows(acts.more));
      css(more, { border: '1px solid var(--border-subtle)', borderTop: '0', padding: 'var(--spacing-xs) var(--spacing-sm)' });
    });
    put(box, icon, names, acts.verb ? K.link(acts.verb[0], acts.verb[1]) : null, caret);
    put(wrap, box, more);
    return wrap;
  }
  function composer(c) {
    const field = inp('Message', c.ph || 'MESSAGE, OR /HELP', '');
    css(field, { flex: '1 1 0', width: '0' });
    const i = field.field, hint = K.col(), chip = K.col();
    hint.hidden = true; css(hint, { gap: '0', border: '1px solid var(--border)', alignSelf: 'stretch' });
    let recall = -1;
    const submit = () => { const v = i.value.trim(); if (!v || c.off) return; i.value = ''; recall = -1; hints(); c.onSend(v); };
    function hints() {
      const v = i.value;
      hint.replaceChildren();
      hint.hidden = !(c.commands && /^\/\S*$/.test(v));
      if (hint.hidden) return;
      for (const [cmd, arg] of c.commands.filter(x => x[0].startsWith(v.toLowerCase()))) {
        const r = css(K.tight(K.L(K.up(cmd)), K.sp(), K.L(arg, 'hint')), { minHeight: '18px', padding: '0 var(--spacing-sm)' });
        put(hint, r);
      }
      if (hint.firstChild) hint.firstChild.classList.add('sx-on'); else hint.hidden = true;
    }
    i.addEventListener('input', hints);
    i.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); submit(); }
      else if (e.key === 'Tab' && i.value) {
        const v = i.value, cut = v.lastIndexOf(' ') + 1, token = v.slice(cut).toLowerCase();
        if (!token) return;
        const pool = cut === 0 && v[0] === '/' ? (c.commands || []).map(x => x[0]) : (c.complete ? c.complete() : []);
        const hit = pool.find(w => w.toLowerCase().startsWith(token) && w.toLowerCase() !== token);
        e.preventDefault();
        if (hit) { i.value = v.slice(0, cut) + hit + ' '; hints(); }
      } else if (e.key === 'ArrowUp' && hub.sent.length && (recall >= 0 || !i.value)) { e.preventDefault(); recall = Math.min(hub.sent.length - 1, recall + 1); i.value = hub.sent[hub.sent.length - 1 - recall]; }
      else if (e.key === 'ArrowDown' && recall >= 0) { e.preventDefault(); recall--; i.value = recall < 0 ? '' : hub.sent[hub.sent.length - 1 - recall]; }
      else if (e.key === 'Escape' && c.onEscape && c.onEscape()) e.stopPropagation();
    });
    const send = K.btn('SEND', 'primary', submit);
    const bar = K.el('div', 'bx sx-row'); css(bar, { gap: 'var(--spacing-sm)', padding: c.small ? 'var(--spacing-xs)' : 'var(--spacing-sm)' });
    const who = speaker();
    put(bar, pp(who.id, null, c.small ? 20 : 28), field, send);
    const as = c.small || !who.id ? null : line(K.L('SPEAKING AS', 'hint'), el1(K.up(who.name || who.id), 'accent'), who.name ? K.L(who.id, 'hint') : null);
    if (as) as.dataset.speaking = who.id;
    const node = css(K.col(hint, chip, as, bar), { gap: '2px', alignSelf: 'stretch', flex: 'none' });
    if (c.off) { i.disabled = true; K.disable(send, true); }
    return { node, field: i, setChip(kind, who, text, clear) {
      chip.replaceChildren();
      if (!kind) return;
      const t = K.el('span', 'sui-text-tiny el', text); css(t, { color: 'var(--text-hint)', flex: '1' });
      put(chip, css(K.tight(K.L(kind, 'hint'), K.L(K.up(who), 'primary'), t, iconBtn('close', 'Cancel ' + kind.toLowerCase(), clear)), { gap: 'var(--spacing-sm)', padding: '0 var(--spacing-sm)', background: 'var(--surface-default)' }));
    } };
  }

  /* ── The conversation: one component for the window, the dock and a thread ──
     o: {target, compact, alive(), at, thread, root, onThread(message), onRoom(room), nav(hash)} */
  function conversation(o) {
    const t = o.target, compact = !!o.compact, net = hub.net, guild = hub.key, actor = net.user_id;
    let room = t.room || null, msgs = [], state = 'reading', failure = '', reply = null, editing = null, seen = null, newAt = null, dead = false,
      hasOlder = true, cursor = null, olderBusy = false, opened = null, picking = null, pinging = null, lseq = 0, marked = '', at = o.at || null;
    const notes = [];
    const alive = () => !dead && o.alive();
    const joined = () => !!(room && room.joined);
    const nav = o.nav || (h => Shell.go(h));
    const box = css(K.col(), { flex: '1', minHeight: '0', gap: 'var(--spacing-sm)', alignSelf: 'stretch' });
    const top = K.col(), list = css(K.col(), { flex: '1', minHeight: '0', overflowY: 'auto', overflowX: 'hidden', gap: 'var(--spacing-sm)' }), under = K.col();
    list.setAttribute('role', 'log'); list.setAttribute('aria-label', 'Messages');
    const comp = composer({
      small: compact, ph: o.thread ? 'REPLY' : compact ? 'MESSAGE' : 'MESSAGE, OR /HELP', off: !!t.unavailable,
      commands: o.thread ? null : COMMANDS, onSend: submit,
      complete: () => [...new Set(msgs.map(m => m.sender_name).filter(Boolean).concat(msgs.flatMap(m => idsIn(m.body))))],
      onEscape: () => { if (reply || editing) { reply = editing = null; comp.setChip(); return true; } return false; },
    });
    put(box, top, list, under, comp.node);
    if (room) hub.viewing.set(box, room.room_id);

    function note(text) { notes.push({ local: 'note', event_id: '~n' + (++lseq), body: text, ts: Date.now() }); draw(); }
    function subject() {
      top.replaceChildren();
      const id = t.objectId || objectOf(room), ref = id && hub.refs.get(id), card = ref && ref.card;
      if (!card) return;
      const bad = card.kind === 'planet' && card.raided;
      const b = K.el('div', 'bx' + (bad ? ' sx-bad' : '')); css(b, { padding: 'var(--spacing-sm)' });
      b.dataset.subject = id;
      const owner = card.owner && (card.owner.name || card.owner.id);
      put(b, css(K.tight(K.ibox(String(card.icon || 'icon-planet').replace(/^icon-/, ''), bad ? 'accent-destructive' : null),
        css(flush(el1(K.up(card.title)), line(el1(K.up(owner || card.subtitle || ''), 'hint'), K.sp(), bad ? K.B('RAIDED', 'destructive') : null)), { flex: '1' })), { minHeight: '22px' }));
      if (card.kind === 'planet' && Number.isFinite(Number(card.shield))) put(b, K.bar(Math.min(100, Number(card.shield)), 'struct-health-bar-health'), line(K.L('SHIELD ' + K.num(card.shield), 'hint'), K.L('ORE ' + K.up(card.ore_text || '—'), 'hint'), K.sp(), K.link('WATCH', () => Shell.map(card.id))));
      if (card.kind === 'fleet') put(b, line(K.L(card.away ? 'AWAY' : 'ON STATION', 'hint'), K.L(K.up(card.location || ''), 'hint'), K.sp(), K.link('VIEW', () => Shell.map(card.id))));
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
      for (const r of p.comparison || []) put(b, K.kv(K.up(r.player_id + (r.order_name ? ' · ' + r.order_name : '')), K.up(r.outcome || '—')));
      if (p.note) put(b, K.T(p.note));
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
          fill(acts, view.live && view.live.state ? K.kv('MATCH', K.up(view.live.state)) : null, best ? K.kv('BEST', K.up((best.name || best.sender) + ' · ' + ((best.outcome && best.outcome.time) || '—'))) : null,
            roles.length ? K.tight(K.sp(), ...roles.map(role => { const a = K.btn(labels[role], 'primary', async () => {
              K.disable(a, true);
              try { await S.openSimulation(view, role, alive); if (alive()) put(acts, line(K.ic('success', 'sm', 'accent-primary'), K.L('SIMULATOR OPENED', 'primary'))); }
              catch (e) { if (alive()) { put(acts, K.failed(e)); K.disable(a, false); } }
            }); return a; })) : K.empty('NOT OPEN TO YOU'));
          open.remove();
        } catch (e) { if (!alive()) return; fill(acts, K.failed(e)); K.disable(open, false); }
      });
      put(b, css(K.tight(K.ic('smart-weapon', 'sm', 'accent-secondary'), el1(K.up(f.name || 'BATTLE')), K.sp(), K.B(f.kind === 'invite' ? 'LIVE' : 'SIMULATION', 'warning')), { minHeight: '18px' }),
        K.kv(f.kind === 'result' ? 'RESULT' : f.kind === 'invite' ? 'INVITE' : 'CHALLENGE', K.up(f.difficulty || '—')),
        Array.isArray(f.units) ? K.kv('UNITS', f.units.join(' V ')) : null,
        out ? K.kv(K.up(out.verdict || 'RESULT'), K.up((out.time || '—') + ' · LOST ' + K.num(out.lost)), out.winner === 'player' ? 'primary' : 'destructive') : null,
        K.tight(K.sp(), open), acts);
      return b;
    }
    function dealCard(card) {
      const p = card.provider || {}, b = K.el('div', 'bx'); css(b, { marginTop: '2px', alignSelf: 'stretch' });
      b.dataset.card = 'deal';
      const cap = inp('Capacity in milliwatts', '', p.capacity_min || ''), dur = inp('Blocks', '', p.duration_min || '');
      css(cap, { width: '84px' }); css(dur, { width: '84px' });
      const reading = K.col(), cost = () => (Number(p.rate_amount) || 0) * (Math.round(Number(cap.field.value)) || 0) * (Math.round(Number(dur.field.value)) || 0);
      const paint = () => fill(reading, K.kv('YOU PAY', cost() > 0 && p.rate_amount != null ? K.num(cost()) + ' ' + K.up(p.denom_label || '') : '—', 'primary'));
      cap.field.addEventListener('input', paint); dur.field.addEventListener('input', paint); paint();
      const owner = card.owner && (card.owner.name || card.owner.id);
      put(b, css(K.tight(K.ic('unpowered', 'sm', 'accent-secondary'), K.L('POWER OFFER'), owner ? el1(K.up(owner), 'hint') : null, K.sp(), K.B(p.open ? 'OPEN' : 'CLOSED', p.open ? 'default' : 'warning')), { minHeight: '18px' }));
      for (const r of card.rows || []) put(b, K.kv(K.up(r.label), K.up(r.value)));
      if (p.open && p.rate_amount != null) {
        const watts = K.L(''), showW = () => fill(watts, K.watts(Number(cap.field.value) || 0));
        cap.field.addEventListener('input', showW); showW();
        put(b, K.tight(K.L('CAPACITY', 'hint'), K.sp(), watts, cap), K.tight(K.L('BLOCKS', 'hint'), K.sp(), dur), reading,
          K.tight(K.link('MARKET', () => nav('#energy')), K.sp(), K.btn('RENT', 'primary', () => {
            const capacity = Math.round(Number(cap.field.value)) || 0, duration = Math.round(Number(dur.field.value)) || 0;
            Shell.ticket({ title: 'Rent power', verb: 'RENT', rows: [['provider', card.id], ['from', owner || '—'], ['capacity', K.watts(capacity)], ['blocks', K.num(duration)], ['signs', K.num(cost()) + ' ' + (p.denom_label || ''), 'primary']],
              sign: () => S.openAgreement(card.id, capacity, duration) });
          })));
      }
      return b;
    }
    function refActs(card) {
      const id = card.id, more = [['DOSSIER', () => Shell.dossier(id)]];
      let verb = ['OPEN', () => Shell.dossier(id)];
      if (card.kind === 'planet' || card.kind === 'fleet') {
        verb = [card.kind === 'planet' ? 'WATCH' : 'VIEW', () => Shell.map(id)];
        more.unshift(['WATCH LIVE', () => Shell.map(id)], ['OPEN ITS ROOM', () => nav('#comms/object/' + enc(id))]);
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
      if (joined()) items.push(K.link('REPLY', () => { reply = m; editing = null; opened = null; comp.setChip('REPLY TO', m.sender_name, m.body, () => { reply = null; comp.setChip(); }); draw(); comp.field.focus(); }));
      if (joined() && !o.thread && o.onThread) items.push(K.link('THREAD', () => { opened = null; o.onThread(m); }));
      if (joined() && !(m.reactions || []).length) items.push(K.link('REACT', () => { picking = m.event_id; opened = null; draw(); }));
      if (room && room.can_pin_messages === true) { const on = (room.pinned || []).includes(m.event_id); items.push(K.link(on ? 'UNPIN' : 'PIN', () => moderate(m, on ? 'unpin' : 'pin'))); }
      if (own && ['text', 'emote'].includes(m.kind)) items.push(K.link('EDIT', () => { editing = m; reply = null; opened = null; comp.field.value = m.body; comp.setChip('EDITING', m.sender_name, m.body, () => { editing = null; comp.field.value = ''; comp.setChip(); }); draw(); comp.field.focus(); }));
      if (own || (room && room.can_redact_others === true)) items.push(K.link('DELETE', () => {
        Shell.ticket({ title: 'Delete message', verb: 'DELETE', tone: 'destructive', rows: [['from', m.sender_name], ['sent', when(m.ts)], ['in', roomName(room)]], note: String(m.body).slice(0, 120),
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
          const img = K.el('img'); img.alt = 'Image from ' + (m.sender_name || 'a player'); img.src = r.data_url;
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
        put(q, K.L(K.up(m.reply_sender || ''), 'hint'), tx); out.push(q);
      }
      if (m.mxc) out.push(media(m));
      if (m.ping) wide.push(pingCard(m));
      if (m.work && m.work.kind === 'offer' && room) wide.push(workCard(m));
      if (m.sim && room) wide.push(simCard(m));
      let rows = 0;
      for (const id of m.ping ? [] : idsIn(m.body)) {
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
      if (m.kind === 'guild_plan') return eventLine('guild', m.body + ' · ' + (m.sender_name || ''));
      if (m.work && m.work.kind !== 'offer') return eventLine(m.work.kind === 'done' ? 'success' : 'computer', (m.work.kind === 'done' ? 'PROOF SENT BY ' + (m.work.helper || m.sender_name) : 'PROOF FOUND BY ' + m.sender_name) + ' · ' + m.work.task + ' ' + m.work.object + ' · ' + hhmm(m.ts), m.work.kind === 'done' ? 'primary' : 'hint');
      if (m.kind === 'event' || m.gone || (m.kind === 'notice' && m.body === 'message removed')) return eventLine(m.kind === 'event' ? 'info' : 'close', m.kind === 'event' ? m.body + ' · ' + hhmm(m.ts) : 'MESSAGE REMOVED · ' + hhmm(m.ts));
      const wide = [], body = m.kind === 'emote' ? '* ' + m.sender_name + ' ' + m.body : m.body;
      const text = m.ping ? null : K.T(body || '');
      if (text && m.kind === 'notice') text.style.color = 'var(--text-hint)';
      const ex = extras(m, wide);
      const run = prev && !isLine(prev) && prev.sender === m.sender && Math.abs(m.ts - prev.ts) < 300000 && dayOf(prev.ts) === dayOf(m.ts);
      const node = css(K.col(), { gap: '2px', alignSelf: 'stretch' });
      node.dataset.event = m.event_id;
      if (m.event_id === at) css(node, { background: 'var(--surface-player-highlight)', padding: 'var(--spacing-xs) 0' });
      const menu = !m.local && String(m.event_id).startsWith('$') && room ? iconBtn('menu', 'Actions for the message from ' + m.sender_name, () => { opened = opened === m.event_id ? null : m.event_id; draw(); }) : null;
      const face = compact ? 20 : 24;
      if (run) {
        const c = css(K.col(css(K.el('div'), { display: 'flex', gap: 'var(--spacing-sm)', alignItems: 'flex-start' }), ...ex), { paddingLeft: (face + 8) + 'px', gap: '2px', alignSelf: 'stretch' });
        put(c.firstChild, css(K.col(text), { flex: '1' }), menu || '');
        put(node, c, ...wide);
      } else {
        const head = line(el1(K.up(m.self && !m.sender_name ? 'YOU' : m.sender_name || m.sender), m.self ? 'accent' : 'primary'), m.self ? (m.sender_name && m.sender_name !== 'YOU' ? K.L('YOU', 'hint') : null) : m.sender_tag ? K.L(K.up(m.sender_tag), 'hint') : null, m.admin ? K.L('ADMIN', 'hint') : null,
          K.sp(), m.mentions_me ? K.L('NAMED YOU', 'warning') : null, m.edited ? K.L('EDITED', 'hint') : null, K.L(hhmm(m.ts), 'hint'), menu);
        const r = css(K.el('div'), { display: 'flex', gap: 'var(--spacing-md)', alignItems: 'flex-start', alignSelf: 'stretch' });
        put(r, pp(m.player_id || pidOf(m.sender), m.pfp_attrs, face), css(K.col(head, text, ...ex), { flex: '1', gap: '2px' }));
        put(node, r, ...wide);
      }
      return node;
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
      if (state === 'reading') put(list, K.loading('READING'));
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
          } else put(list, drawOne(m, prev));
          prev = m;
        }
        const last = msgs.filter(m => m.self && !m.local).pop();
        if (seen && last && seen.event_id === last.event_id && seen.names && seen.names.length) put(list, el1('SEEN BY ' + K.up(seen.names.slice(0, 3).join(', ')) + (seen.names.length > 3 ? ' +' + (seen.names.length - 3) : ''), 'hint'));
      }
      const typing = room && hub.typing[room.room_id];
      under.replaceChildren();
      if (typing && typing.length) put(under, el1(K.up(typing.slice(0, 2).join(', ')) + (typing.length > 1 ? ' ARE WRITING' : ' IS WRITING'), 'hint'));
      if (stick) list.scrollTop = list.scrollHeight;
    }

    /* Ping: the form above the line, and the card it lands as. */
    function drawPing() {
      const old = box.querySelector('[data-ping-form]'); if (old) old.remove();
      if (!pinging) return;
      const kinds = ['raid_warning', 'need_power', 'cluster_call', 'target', 'status'];
      const about = inp('About', 'ID', pinging.id || objectOf(room) || '', v => { pinging.id = v.trim(); }), noteF = inp('Note', 'NOTE', pinging.note || '', v => { pinging.note = v; });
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
      if (reply) { echo.reply_to = reply.event_id; echo.reply_sender = reply.sender_name; echo.reply_excerpt = String(reply.body).slice(0, 80); }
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
          pinging = { kind, id: rest[1] || '', note: rest.slice(2).join(' ') }; drawPing();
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
      destroy() { dead = true; stop(); hub.viewing.delete(box); } };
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
    let room = review.room_id ? (hub.rooms.find(r => r.room_id === review.room_id) || { room_id: review.room_id, name: (id[0] === '2' ? 'Planet ' : 'Fleet ') + id, canonical_alias: review.alias, joined: !!review.joined, section: 'local', unread: 0, pinned: [] }) : null;
    if (room && review.joined) room.joined = true;
    return { room, objectId: id, name: (id[0] === '2' ? 'PLANET ' : 'FLEET ') + id, unavailable: !review.alias && !review.room_id, ensure: async () => {
      if (room && room.joined) return room;
      const r = await S.openObjectConversation({ network: net, id, room: review }, () => true);
      room = hub.rooms.find(x => x.room_id === r.room_id) || Object.assign(room || { name: (id[0] === '2' ? 'Planet ' : 'Fleet ') + id, canonical_alias: review.alias, section: 'local', unread: 0, pinned: [] }, { room_id: r.room_id, joined: true });
      return room;
    } };
  }

  /* Conversations that read the same get a short hint each: who it is with, else when it was made,
     else the end of its id. The first that tells every one of them apart is used. */
  function twins(rooms) {
    const groups = new Map(), out = new Map();
    for (const r of rooms) { const n = roomName(r); groups.set(n, (groups.get(n) || []).concat(r)); }
    const made = r => { const d = new Date(Number(r.created_ts)); return Number(r.created_ts) > 0 ? MONTHS[d.getMonth()] + ' ' + d.getDate() : ''; };
    const tail = r => K.up(String(r.room_id || '').split(':')[0].replace(/[^A-Za-z0-9]/g, '').slice(-4));
    const ways = [r => (r.section === 'direct' && r.player_id) || '', made, r => (made(r) ? made(r) + ' ' + hhmm(Number(r.created_ts)) : ''), tail];
    for (const g of groups.values()) {
      if (g.length < 2) continue;
      const way = ways.find(w => { const v = g.map(w); return v.every(Boolean) && new Set(v).size === v.length; }) || tail;
      for (const r of g) out.set(r.room_id, way(r));
    }
    return out;
  }

  /* ── The inbox: one list for the window and the dock ────────────────────── */
  function inbox(o) {
    const node = css(K.col(), { gap: '1px', alignSelf: 'stretch', minHeight: '0', overflowY: 'auto', overflowX: 'hidden' });
    let filter = '';
    const find = inp('Find a conversation', 'FIND', '', v => { filter = v.trim().toLowerCase(); paint(); });
    css(find, { flex: '1' });
    const rows = css(K.col(), { gap: '1px' });
    let apart = new Map();
    function conv(room) {
      const on = o.active && o.active() === room.room_id;
      const a = K.el('a', 'col'); a.href = '#'; a.dataset.room = room.room_id;
      css(a, { padding: '1px var(--spacing-sm)', gap: '0', background: on ? 'var(--surface-player-highlight)' : '' });
      if (on) a.setAttribute('aria-current', 'true');
      const name = el1(roomName(room), on ? 'primary' : room.muted ? 'hint' : null); css(name, { flex: '1' });
      const twin = apart.get(room.room_id);
      const n = Number(room.unread) || 0;
      const badge = room.invited && !room.joined ? K.L(K.up(room.invited_by || ''), 'hint') : room.mention ? K.B('@' + (n || 1), 'warning') : n ? K.B(n > 99 ? '99+' : String(n)) : room.muted ? K.L('MUTED', 'hint') : null;
      const st = room.section === 'direct' && hub.known ? presenceOf(room.player_id) : null;
      if (twin) a.dataset.apart = twin;
      put(a, css(K.tight(st ? K.dot(st) : null, name, twin ? K.L(twin, 'hint') : null, badge), { gap: 'var(--spacing-sm)' }));
      a.addEventListener('click', e => { e.preventDefault(); o.onPick(room); });
      return a;
    }
    function paint() {
      rows.replaceChildren();
      apart = twins(hub.rooms.filter(r => listed(r) && (r.joined || r.invited)));
      const all = hub.rooms.filter(r => listed(r) && (r.joined || r.invited) && (!filter || roomName(r).toLowerCase().includes(filter)));
      const group = (label, list, t) => { if (!list.length) return; put(rows, css(K.L(label, t || 'hint'), { marginTop: rows.childNodes.length ? '3px' : '0' }), ...list.map(conv)); };
      const invited = all.filter(r => r.invited && !r.joined), rest = all.filter(r => r.joined);
      const pinned = rest.filter(r => r.home_rank != null).sort((a, b) => a.home_rank - b.home_rank), free = rest.filter(r => r.home_rank == null);
      group('INVITED · ' + invited.length, invited, 'warning');
      group('PINNED', pinned);
      group('DIRECT', free.filter(r => r.section === 'direct'));
      group('LOCAL NET', free.filter(r => r.section === 'local'));
      group('GALAXY NET', free.filter(r => r.section !== 'direct' && r.section !== 'local'));
      if (!rows.childNodes.length) put(rows, K.empty(filter ? 'NOTHING MATCHES' : 'NO CONVERSATIONS YET'));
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
    const st = { expand: '#comms' }, tabs = [], targeted = !!(opts.objectId || opts.playerId || opts.roomId);
    let dock = null;
    const redock = o => Shell.messagesDock(o);
    function shell(fit, body) {
      const wrap = css(K.col(), { alignSelf: 'stretch', gap: 'var(--spacing-sm)' });
      put(fit, wrap);
      const stopFit = fitHeight(wrap, fit.parentElement, 12), alive = () => wrap.isConnected;
      put(wrap, K.loading('READING'));
      (async () => {
        try {
          if (opts.guildId && opts.guildId !== hub.key && /^0-\d{1,9}(#1-\d{1,9})?$/.test(opts.guildId)) speakAs(opts.guildId);
          await load();
          if (!alive()) return void stopFit();
          wrap.replaceChildren();
          if (gate(wrap, () => redock(opts))) return;
          await body(wrap, alive);
        } catch (e) { if (alive()) fill(wrap, K.failed(e, () => redock(opts))); }
      })();
    }
    if (targeted) tabs.push({ label: K.up(opts.label || opts.objectId || opts.playerId || 'ROOM').slice(0, 14), render: fit => shell(fit, async (wrap, alive) => {
      const target = await resolve(opts);
      if (!alive()) return;
      const name = target.room ? roomName(target.room) : K.up(target.name);
      tabs[0].label = name.slice(0, 14);
      if (dock && dock.items.firstChild) dock.items.firstChild.textContent = tabs[0].label;
      st.expand = target.room ? roomHash(target.room) : target.playerId ? '#comms/dm/' + enc(target.playerId) : '#comms/object/' + enc(target.objectId);
      const nav = h => { Shell.undock(); Shell.go(h); };
      let view = null;
      const main = () => { if (view) view.destroy(); view = conversation({ target, compact: true, alive, nav, onThread: thread }); fill(wrap, stalled() || '', view.node); };
      const thread = root => {
        if (view) view.destroy();
        const r = view.room();
        view = conversation({ target: { room: r, ensure: async () => r }, compact: true, alive, nav, thread: root.event_id, root });
        fill(wrap, css(K.tight(K.back('BACK', main), K.L('THREAD')), { flex: 'none' }), view.node);
      };
      main();
    }) });
    tabs.push({ label: 'INBOX', render: fit => shell(fit, async (wrap, alive) => {
      const box = inbox({ compact: true, onPick: room => redock({ roomId: room.room_id }), onNew: () => { Shell.undock(); Shell.go('#comms/inbox/new'); }, onBrowse: () => { Shell.undock(); Shell.go('#comms/inbox/rooms'); } });
      css(box.node, { flex: '1' });
      put(wrap, stalled() || '', box.node);
      watch(name => { if (name === 'matrix::rooms' || name === 'hub::read') box.paint(); }, alive);
    }) });
    dock = Shell.dock(tabs, 0, () => { const h = st.expand; Shell.undock(); Shell.go(h); });
    return dock;
  };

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
      const head = line(el1(K.up(m.sender_name), 'primary'), m.sender_tag ? K.L(K.up(m.sender_tag), 'hint') : null, K.sp(), el1(roomName(room), 'hint'));
      const r = css(K.el('div'), { display: 'flex', gap: 'var(--spacing-md)', alignItems: 'flex-start', alignSelf: 'stretch' });
      put(r, pp(m.player_id || pidOf(m.sender), m.pfp_attrs, 20), css(K.col(head, K.T(String(m.body).slice(0, 200))), { flex: '1', gap: '2px' }));
      put(fit, r, K.sp(), status, comp.node, line(K.link('OPEN', () => { close(); Shell.messagesDock({ roomId: room.room_id }); }), K.link('LATER', close), K.sp(),
        K.link('MUTE', async () => { try { await S.commsMute({ network: net, roomId: room.room_id, before: false, muted: true }); close(); } catch (e) { fill(status, K.failed(e)); } })));
    } });
  }

  /* ── The window ─────────────────────────────────────────────────────────── */
  function header(ctx, room, target, acts) {
    const sub = !room ? '' : room.section === 'direct' ? (room.player_id || '') : objectOf(room) ? (objectOf(room)[0] === '2' ? 'PLANET' : 'FLEET') : room.members ? K.num(room.members) : '';
    return css(K.tight(el1(room ? roomName(room) : K.up(target.name)), sub ? K.L(sub, 'hint') : null, room && room.muted ? K.L('MUTED', 'hint') : null, room && room.encrypted ? K.L('SEALED', 'warning') : null, K.sp(), ...acts), { flex: 'none' });
  }
  function sideColumn(ctx, side, room, target, view) {
    side.replaceChildren();
    const guild = hub.key;
    if (target.playerId || (room && room.section === 'direct' && room.player_id)) {
      const pid = target.playerId || room.player_id, ref = hub.refs.get(pid), card = ref && ref.card;
      const name = (card && card.title) || (room && room.name) || pid;
      const s = K.sec(K.up(name), css(K.tight(pp(pid, (card && card.pfp_attrs) || (room && room.pfp_attrs), 24), flush(el1(K.up(name)), el1(K.up((card && card.subtitle) || pid), 'hint'))), { minHeight: '30px' }));
      for (const r of (card && card.rows) || []) put(s.lastChild, K.kv(K.up(r.label), K.up(r.value)));
      if (hub.known) put(s.lastChild, K.kv('SEEN', { here: 'NOW', away: 'AWAY', off: 'OFF' }[presenceOf(pid)] || '—'));
      put(side, s, K.sec('MORE', K.tight(K.link('CHALLENGE', () => S.challengePlayer(pid).catch(e => put(side, K.failed(e))))), K.tight(K.link('DOSSIER', () => Shell.dossier(pid)))));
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
      fill(here.lastChild, ...(hub.known ? on : all).slice(0, 6).map(m => css(K.tight(pp(m.player_id || pidOf(m.user_id), m.pfp_attrs, 16), hub.known ? K.dot(m.presence.state === 'online' ? 'here' : 'away') : null, el1(K.up(m.name), m.is_self ? 'accent' : null), K.sp(), K.L(m.is_self ? 'YOU' : K.up(m.tag || ''), 'hint')), { minHeight: '18px' })),
        (hub.known ? on : all).length ? null : K.empty('NOBODY HERE NOW'), K.tight(K.link('ALL ' + K.num(all.length), () => Shell.go(roomHash(room, 'manage')))));
    }).catch(e => { if (ctx.alive() && here.isConnected) fill(here.lastChild, K.failed(e)); });
    if ((room.pinned || []).length) memo.pins.then(r => {
      if (!ctx.alive() || !pins.isConnected) return;
      const list = (r && r.messages) || [];
      let i = list.length - 1;
      const paint = () => { const m = list[i]; fill(pins.lastChild, ...(m ? [K.T(String(m.body).slice(0, 160)), line(el1(K.up(m.sender_name), 'hint'), K.sp(), list.length > 1 ? K.link((i + 1) + ' / ' + list.length, () => { i = (i + list.length - 1) % list.length; paint(); }) : null, K.link('GO', () => Shell.go(roomHash(room, 'event/' + enc(m.event_id)))))] : [K.empty('NOTHING PINNED')])); };
      paint();
    }).catch(e => { if (ctx.alive() && pins.isConnected) fill(pins.lastChild, K.failed(e)); });
    const named = new Map();
    for (const n of view.node.querySelectorAll('[data-ref]')) named.set(n.dataset.ref, (named.get(n.dataset.ref) || 0) + 1);
    if (named.size) put(side, K.sec('NAMED HERE', ...[...named].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, n]) => K.kv(K.up(((hub.refs.get(id) || {}).card || {}).title || id), String(n)))));
  }

  function windowView(ctx, opts, tail) {
    const frame = K.grid('150px minmax(0, 1fr)'); css(frame, { alignItems: 'stretch', gap: 'var(--spacing-md)' });
    ctx.cleanup(fitHeight(frame, ctx.host.parentElement));
    let current = null, view = null, threadView = null;
    const box = inbox({ active: () => current && current.room_id, onPick: room => ctx.go(roomHash(room)), onNew: () => ctx.go('#comms/inbox/new'), onBrowse: () => ctx.go('#comms/inbox/rooms') });
    css(box.node, { borderRight: '1px solid var(--border-subtle)', paddingRight: 'var(--spacing-md)' });
    const mid = css(K.col(), { minHeight: '0', gap: 'var(--spacing-sm)' }), side = css(K.col(), { minHeight: '0', overflowY: 'auto', gap: 'var(--spacing-md)' });
    put(frame, box.node, mid);
    put(ctx.host, frame);
    ctx.cleanup(watch((name, p) => {
      if (name === 'matrix::rooms' || name === 'hub::read') box.paint();
      if (name === 'hub::account') ctx.refresh();
      if (name === 'matrix::sync_health') { const old = mid.querySelector('[data-stalled]'), now = stalled(); if (old) old.remove(); if (now) mid.prepend(K.row(now, K.sp(), K.btn('RECONNECT', 'secondary', () => ctx.go('#comms/identity/connection')))); }
    }, ctx.alive));
    ctx.cleanup(() => { if (view) view.destroy(); if (threadView) threadView.destroy(); });
    if (!opts) {
      const pick = hub.rooms.filter(r => listed(r) && r.joined).sort((a, b) => (b.mention - a.mention) || ((b.unread > 0) - (a.unread > 0)) || ((a.home_rank == null ? 99 : a.home_rank) - (b.home_rank == null ? 99 : b.home_rank)))[0];
      if (!pick) { put(mid, K.empty('NO CONVERSATIONS YET'), K.tight(K.link('BROWSE', () => ctx.go('#comms/inbox/rooms')), K.link('NEW MESSAGE', () => ctx.go('#comms/inbox/new')))); return; }
      opts = { roomId: pick.room_id };
    }
    put(mid, K.loading('READING'));
    resolve(opts).then(target => {
      if (!ctx.alive()) return;
      current = target.room; box.paint();
      const room = target.room, head = K.col(); css(head, { flex: 'none' });
      /* Beside the dock the window is narrow: the conversation keeps its width, the columns give way. */
      let wide = null;
      const layout = () => {
        const w = frame.clientWidth || 9999, showSide = !!wide && (w >= 520 || (threadView && w >= 380)), showInbox = w >= (showSide ? 560 : 380) && !(threadView && w < 620);
        box.node.hidden = !showInbox; side.hidden = !showSide;
        frame.style.gridTemplateColumns = (showInbox ? '150px ' : '') + 'minmax(0, 1fr)' + (showSide ? ' ' + wide : '');
      };
      const setSide = v => { wide = v; if (v && !side.isConnected) put(frame, side); layout(); };
      if (window.ResizeObserver) { const ro = new ResizeObserver(layout); ro.observe(frame); ctx.cleanup(() => ro.disconnect()); }
      const paintHead = r => fill(head, header(ctx, r, target, r && r.joined ? [K.link('PING', () => view.ping()), r.invited ? null : K.link(r.muted ? 'UNMUTE' : 'MUTE', async () => {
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
      view = conversation({ target, alive: ctx.alive, at: tail && tail[0] === 'event' ? tail[1] : null, onThread: openThread,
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
    const s = K.sec('INVITED', el1(roomName(room)), el1('FROM ' + K.up(room.invited_by || '—') + (room.members ? ' · ' + K.num(room.members) + ' HERE' : ''), 'hint'), K.tight(no, K.sp(), join), status);
    css(s, { flex: 'none' });
    return s;
  }

  /* Running a room: who is here, what they may do, and your own settings for it. */
  function manageView(ctx, room) {
    const guild = hub.key, net = hub.net, status = K.col();
    put(ctx.host, K.row(K.back(roomName(room), roomHash(room)), K.L(room.my_power >= 100 ? 'YOUR ROOM' : 'ROOM'), K.sp(), K.B(K.num(room.members) + ' PEOPLE')));
    let sel = null;
    ctx.load(async () => { const [m, roles] = await Promise.all([S.commsMembers(guild, room.room_id), S.commsRoles(guild, room.room_id)]); learnAll(m && m.members); return { members: (m && m.members) || [], roles }; }, d => {
      const levels = (d.roles && d.roles.levels) || {}, users = levels.users || {}, base = Number(levels.users_default) || 0;
      const power = m => (users[m.user_id] != null ? Number(users[m.user_id]) : base), role = m => (power(m) >= 100 ? 'OWNER' : power(m) >= 50 ? 'MODERATOR' : 'MEMBER');
      const mine = Number(room.my_power) || 0, canKick = mine >= (levels.kick != null ? Number(levels.kick) : 50), canInvite = mine >= (levels.invite != null ? Number(levels.invite) : 0), canRole = mine >= 100;
      const left = K.col(), acts = K.col(); left.classList.add('sx-gap');
      const act = (label, fn, t) => K.link(label, fn, t);
      function paint() {
        const m = sel != null ? d.members[sel] : null;
        const tbl = K.table([['WHO', 40], ['ROLE', 28], ['STATE', 32]], d.members.map(x => [K.up(x.name) + (x.player_id ? ' ' + x.player_id : ''), x.is_self ? 'YOU · ' + role(x) : role(x), !x.presence ? '—' : x.presence.state === 'online' ? K.B('HERE') : x.presence.state === 'unavailable' ? K.B('AWAY', 'warning') : K.L(x.presence.last_active_ago != null ? K.ago(Date.now() - x.presence.last_active_ago) : 'OFF', 'hint')]), { on: sel, onRow: i => { sel = i; paint(); } });
        fill(acts, m && !m.is_self ? K.tight(el1(K.up(m.name), 'primary'), K.sp(),
          m.player_id ? act('MESSAGE', () => ctx.go('#comms/dm/' + enc(m.player_id))) : null,
          canRole && power(m) < 50 ? act('PROMOTE', () => setRole(m, 50)) : null, canRole && power(m) >= 50 && power(m) < 100 ? act('DEMOTE', () => setRole(m, 0)) : null,
          canKick && power(m) < mine ? act('REMOVE', () => member(m, 'kick'), 'destructive') : null, canKick && power(m) < mine ? act('BAN', () => member(m, 'ban'), 'destructive') : null) : K.empty(d.members.length ? 'PICK A MEMBER' : 'NOBODY HERE'));
        fill(left, tbl, acts, status);
      }
      const setRole = (m, level) => Shell.ticket({ title: level ? 'Promote' : 'Demote', verb: level ? 'PROMOTE' : 'DEMOTE', rows: [['who', m.name], ['room', roomName(room)], ['becomes', level ? 'MODERATOR' : 'MEMBER', 'primary']],
        sign: () => S.commsRoleSet({ guildId: guild, roomId: room.room_id, userId: m.user_id, level, snapshot: { levels: d.roles.levels, actor: d.roles.actor } }) }).then(ok => ok && ctx.alive() && ctx.refresh());
      const member = (m, action) => Shell.ticket({ title: action === 'kick' ? 'Remove from room' : 'Ban from room', verb: action === 'kick' ? 'REMOVE' : 'BAN', tone: 'destructive', rows: [['who', m.name], ['room', roomName(room)]],
        sign: () => S.commsMembership({ guildId: guild, roomId: room.room_id, userId: m.user_id, action, actor: net.user_id }) }).then(ok => ok && ctx.alive() && ctx.refresh());
      paint();
      const who = inp('Invite a player', 'PLAYER ID', ''), invStatus = K.col();
      const invite = K.btn('INVITE', 'secondary', async () => {
        const pid = who.field.value.trim();
        if (!/^1-\d{1,9}$/.test(pid)) return void fill(invStatus, K.failed('Use an id like 1-61'));
        const server = String(net.user_id || '').split(':').slice(1).join(':');
        K.disable(invite, true); fill(invStatus, K.loading('INVITING'));
        try { await S.commsMembership({ guildId: guild, roomId: room.room_id, userId: '@' + pid + ':' + server, action: 'invite', actor: net.user_id }); if (ctx.alive()) { fill(invStatus, line(K.ic('success', 'sm', 'accent-primary'), K.L('INVITED ' + pid, 'primary'))); who.field.value = ''; } }
        catch (e) { if (ctx.alive()) fill(invStatus, K.failed(e)); }
        K.disable(invite, false);
      });
      const yours = K.col();
      const paintYours = () => fill(yours, 
        K.chk('MUTED', !!room.muted, async on => { try { const r = await S.commsMute({ network: net, roomId: room.room_id, before: !on, muted: on }); room.muted = r.muted; } catch (e) { put(yours, K.failed(e)); } paintYours(); }),
        K.chk('PINNED TO THE TOP', room.home_rank != null, async on => { try { const r = await S.commsRoomPin({ network: net, roomId: room.room_id, action: 'pin', pinned: on }); hub.rooms = r.rooms; room = hub.rooms.find(x => x.room_id === room.room_id) || room; } catch (e) { put(yours, K.failed(e)); } paintYours(); }));
      paintYours();
      const right = K.stack(canInvite ? K.sec('INVITE', who, K.tight(K.sp(), invite), invStatus) : null, K.sec('FOR YOU', yours),
        K.tight(K.link('LEAVE THE ROOM', () => Shell.ticket({ title: 'Leave room', verb: 'LEAVE', tone: 'destructive', rows: [['room', roomName(room)]], sign: () => S.leaveRoom(guild, room.room_id, net.user_id) }).then(ok => ok && ctx.alive() && ctx.go('#comms')), 'destructive')));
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
        const b = K.bxrow(pp(p.player_id, p.pfp_attrs, 16), st ? K.dot(st) : null, el1(K.up(p.username || p.player_id) + ' ' + p.player_id, null), K.L(K.up(p.tag || ''), 'hint'), K.sp(), added ? K.B('ADDED', 'solid') : K.link('ADD', () => { to.push(p); paintResults(); paintRight(); }));
        if (added) b.classList.add('sx-on');
        put(results, b);
      }
    }
    function search(q) {
      const mine = ++seq;
      paintResults(K.loading('READING'));
      setTimeout(async () => {
        if (mine !== seq || !ctx.alive()) return;
        try { const r = await S.people(guild, q); if (mine !== seq || !ctx.alive()) return; people = (r && r.people) || []; learnAll(people); paintResults(); }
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
      fill(right, K.sec('TO · ' + to.length, ...(to.length ? to.map(p => css(K.tight(pp(p.player_id, p.pfp_attrs, 16), el1(K.up(p.username || p.player_id)), K.sp(), iconBtn('close', 'Remove ' + (p.username || p.player_id), () => { to.splice(to.indexOf(p), 1); paintResults(); paintRight(); })), { minHeight: '20px' })) : [K.empty('NOBODY YET')])),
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
    const chips = css(K.tight(), { gap: 'var(--spacing-xs)', flexWrap: 'wrap', whiteSpace: 'normal' }), out = K.col(); out.classList.add('sx-gap');
    const find = inp('Find a room', 'FIND A ROOM', '', v => { query = v.trim(); since = null; read(140); });
    css(find, { flex: '1' });
    function paintChips() {
      fill(chips, ...servers.map(s => { const on = (s.mine && !server) || server === s.server, b = K.B(s.mine ? 'LOCAL' : K.up(s.tag || s.name).slice(0, 10), on ? 'solid' : 'default'); b.setAttribute('role', 'button'); b.tabIndex = 0; b.style.cursor = 'pointer'; b.addEventListener('click', () => { server = s.mine ? null : s.server; since = null; paintChips(); read(0); }); return b; }));
    }
    function read(wait) {
      const mine = ++seq;
      fill(out, K.loading('READING'));
      setTimeout(async () => {
        if (mine !== seq || !ctx.alive()) return;
        try {
          page = await S.commsBrowse(guild, query, server, since);
          if (mine !== seq || !ctx.alive()) return;
          const rooms = (page && page.rooms) || [];
          if (page && page.directory_available === false) return void fill(out, K.empty('THIS SERVER LISTS NO ROOMS'));
          if (!rooms.length) return void fill(out, K.empty(query ? 'NO ROOM BY THAT NAME' : 'NO ROOMS LISTED'));
          for (const r of rooms) hub.browsed.set(r.room_id, r);
          fill(out, K.table([['ROOM', 44], ['NET', 16], ['PEOPLE', 16], ['YOU', 24]], rooms.map(r => { const live = hub.rooms.find(x => x.room_id === r.room_id) || r; return [roomName(r), server ? 'GALAXY' : 'LOCAL', K.num(r.members), live.joined ? K.B(live.muted ? 'MUTED' : 'JOINED') : live.invited ? K.B('INVITED', 'warning') : K.L('OPEN', 'accent')]; }),
            { onRow: i => ctx.go(roomHash(rooms[i])) }), K.tight(K.L(K.num(rooms.length) + ' LISTED', 'hint'), K.sp(), page.next_batch ? K.link('MORE', () => { since = page.next_batch; read(0); }) : null));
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
  function peopleView(ctx) {
    const guild = hub.key, PAGE = 12;
    let query = '', only = 'all', people = [], sel = ctx.rest[0] || null, from = 0, seq = 0;
    const out = K.col(), right = K.col(), chips = css(K.tight(), { gap: 'var(--spacing-xs)' }); out.classList.add('sx-gap'); right.classList.add('sx-gap');
    const find = inp('Find a player', 'NAME OR ID', '', v => { query = v.trim(); from = 0; read(140); });
    css(find, { flex: '1' });
    const shown = () => people.filter(p => only === 'all' || (only === 'guild' ? p.guild_id === (hub.me && hub.me.guild_id) : presenceOf(p.player_id) === 'here'));
    function paintChips() {
      fill(chips, ...[['guild', 'GUILD'], ['all', 'ALL']].concat(hub.known ? [['here', 'HERE NOW']] : []).map(([id, label]) => { const b = K.B(label, only === id ? 'solid' : 'default'); b.setAttribute('role', 'button'); b.tabIndex = 0; b.style.cursor = 'pointer'; b.addEventListener('click', () => { only = id; from = 0; paintChips(); paint(); }); return b; }));
    }
    function paint() {
      const list = shown(), rows = list.slice(from, from + PAGE);
      if (!list.length) return void fill(out, K.empty(query ? 'NOBODY BY THAT NAME' : 'NOBODY HERE'));
      const seenOf = p => { const s = hub.known ? presenceOf(p.player_id) : null; return s === 'here' ? K.B('NOW') : s === 'away' ? K.B('AWAY', 'warning') : K.L('—', 'hint'); };
      fill(out, K.table([['PLAYER', 46], ['GUILD', 32], ['SEEN', 22]], rows.map(p => [css(K.tight(pp(p.player_id, p.pfp_attrs, 16), el1(K.up(p.username || p.player_id)), K.L(p.player_id, 'hint')), { gap: 'var(--spacing-sm)', minHeight: '18px' }), K.up(p.tag || p.guild_id || '—'), seenOf(p)]),
        { on: rows.findIndex(p => p.player_id === sel), onRow: i => { sel = rows[i].player_id; paint(); card(); } }),
        K.tight(K.L((from + 1) + '–' + (from + rows.length) + ' OF ' + K.num(list.length), 'hint'), K.sp(), from > 0 ? K.link('BACK', () => { from -= PAGE; paint(); }) : null, from + PAGE < list.length ? K.link('NEXT', () => { from += PAGE; paint(); }) : null));
    }
    function read(wait) {
      const mine = ++seq;
      fill(out, K.loading('READING'));
      setTimeout(async () => {
        if (mine !== seq || !ctx.alive()) return;
        try { const r = await S.people(guild, query); if (mine !== seq || !ctx.alive()) return; people = (r && r.people) || []; learnAll(people); paint(); }
        catch (e) { if (mine === seq && ctx.alive()) fill(out, K.failed(e, () => read(0))); }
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
      if (!sel) return void fill(right, K.sec('PLAYER', K.empty('PICK A PLAYER')), you());
      const p = people.find(x => x.player_id === sel) || { player_id: sel }, mine = sel;
      fill(right, K.sec(K.up(p.username || sel) + ' ' + sel, K.loading('READING')), you());
      await refsFor([sel]);
      if (!ctx.alive() || sel !== mine) return;
      const c = (hub.refs.get(sel) || {}).card, status = K.col();
      fill(right, K.sec(K.up((c && c.title) || p.username || sel), css(K.tight(pp(sel, (c && c.pfp_attrs) || p.pfp_attrs, 32), flush(el1(K.up(p.username || (c && c.title) || sel)), el1(K.up((c && c.subtitle) || p.tag || sel), 'hint'))), { minHeight: '36px' }),
        ...((c && c.rows) || []).map(r => K.kv(K.up(r.label), K.up(r.value))), K.btn('MESSAGE', 'primary', () => ctx.go('#comms/dm/' + enc(sel))), status),
        K.sec('MORE', K.tight(K.link('CHALLENGE', async () => { try { await S.challengePlayer(sel); } catch (e) { fill(status, K.failed(e)); } })), K.tight(K.link('DOSSIER', () => Shell.dossier(sel))), c && c.planet_id ? K.tight(K.link('WATCH PLANET', () => Shell.map(c.planet_id))) : null), you());
    }
    put(ctx.host, K.grid('minmax(0, 1fr) 210px', K.stack(K.tight(find, chips), out), right));
    paintChips(); card(); read(0);
  }

  /* ── Search ─────────────────────────────────────────────────────────────── */
  function searchView(ctx) {
    const guild = hub.key, actor = hub.net.user_id;
    let hits = [], next = null, busy = false, query = ctx.rest[0] || '';
    const out = K.col(), right = K.col(); out.classList.add('sx-gap'); right.classList.add('sx-gap');
    const find = inp('Search messages', 'SEARCH', query);
    css(find, { flex: '1' });
    find.field.addEventListener('keydown', e => { if (e.key === 'Enter') { query = find.field.value.trim(); hits = []; next = null; run(); } });
    function paint(fail) {
      out.replaceChildren();
      if (!query) return void put(out, K.empty('TYPE A WORD AND PRESS ENTER'));
      for (const h of hits) {
        const m = h.message, a = K.el('a', 'col'); a.href = '#comms/' + enc(guild) + '/' + enc(h.room_id) + '/event/' + enc(m.event_id);
        css(a, { paddingBottom: 'var(--spacing-sm)', borderBottom: '1px solid var(--border-subtle)' });
        put(a, K.tight(el1(K.up(m.self ? 'YOU' : m.sender_name), 'primary'), el1(K.up(h.room_name), 'hint'), K.sp(), K.L(when(m.ts), 'hint')), K.T(String(m.body).slice(0, 240)));
        put(out, a);
      }
      if (busy) put(out, K.loading('SEARCHING'));
      else if (fail) put(out, K.failed(fail, run));
      else if (!hits.length) put(out, K.empty('NOTHING FOUND'));
      else put(out, K.tight(K.L(K.num(hits.length) + ' FOUND', 'hint'), K.sp(), next ? K.link('MORE', run) : null));
      const where = new Map(); for (const h of hits) where.set(h.room_name, (where.get(h.room_name) || 0) + 1);
      const ids = idsIn(query).filter(id => (hub.refs.get(id) || {}).card);
      fill(right, ...ids.slice(0, 1).map(id => { const c = hub.refs.get(id).card; return K.sec('OBJECTS', css(K.tight(K.ibox(String(c.icon || '').replace(/^icon-/, '') || 'unknown'), flush(el1(K.up(c.title)), el1(K.up(c.subtitle || ''), 'hint'))), { minHeight: '26px' }), /^(2|9)-/.test(id) ? K.tight(K.link('OPEN ITS ROOM', () => ctx.go('#comms/object/' + enc(id)))) : null, K.tight(K.link('DOSSIER', () => Shell.dossier(id)))); }),
        where.size ? K.sec('WHERE', ...[...where].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([n, c]) => K.kv(K.up(n), String(c)))) : null);
    }
    async function run() {
      if (!query || busy) return;
      busy = true; paint();
      let fail = null;
      try {
        const [p] = await Promise.all([S.commsSearch(guild, null, query, next, actor), refsFor(idsIn(query))]);
        if (!ctx.alive()) return;
        hits = hits.concat((p && p.hits) || []); next = (p && p.next_batch) || null;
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
        put(b, pp(r.pid || me, null, 28), css(flush(el1(r.pid ? K.up(r.name) : K.up(myName || me) + ' · YOU', on ? 'primary' : null), el1(r.pid ? r.pid + ' · REPLICANT' : (myName ? me + ' · ' : '') + K.up(net.guild_name || ''), 'hint')), { flex: '1' }), K.B(ph[0], ph[1]),
          on ? K.L('SPEAKING', 'hint') : r.send ? K.link('SPEAK AS', () => { speakAs(r.key); ctx.refresh(); }) : r.pid ? K.link('OPEN', () => openOwn(r.pid)) : K.link('CONNECTION', () => ctx.go('#comms/identity/connection')));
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
      if (wantKey && wantKey !== hub.key) speakAs(wantKey);
      const slot = K.col(K.loading('READING MESSAGES')); slot.classList.add('sx-gap');
      put(ctx.host, slot);
      load().then(() => {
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
        if (wantKey && rest[1]) {
          const room = hub.rooms.find(r => r.room_id === rest[1]) || hub.browsed.get(rest[1]);
          if (rest[2] === 'manage' && room && room.joined) return manageView(ctx, room);
          return windowView(ctx, { roomId: rest[1] }, rest.slice(2));
        }
        windowView(ctx, null);
      }).catch(e => { if (ctx.alive()) fill(slot, K.failed(e, ctx.refresh)); });
    },
  });
})();
