/* Structs Desktop — messages: the icon's count, and the Messages window.
 *
 * One hub holds the chat account, the conversation list and the live events;
 * one conversation component draws a room wherever it is shown (the window's
 * conversation column, a thread beside it). Bodies are plain text, media only
 * arrives as data from the desktop app, and a room is joined or made by
 * SENDING, never by opening.
 *
 * The conversations are drawn in the Messages window (console/messages.html,
 * laid out by messages-window.js). In the Console every door opens that window
 * at the conversation it names:
 *   Shell.messagesDock()                       the window
 *   Shell.messagesDock({objectId: '2-8812'})   that planet's conversation
 *   Shell.messagesDock({playerId: '1-61'})     a direct conversation
 *   Shell.messagesDock({roomId, guildId})      a room
 *   Shell.messagesDock({about: '4-1', playerId?})   where that object is talked about, with it attached
 *   #comms/…                                   the same route, in the window
 *   Shell.hideNames()                          whether names are hidden (Messages ▸ Identity ▸ HIDE NAMES)
 */
(function () {
  'use strict';
  const K = window.Kit, S = window.ConsoleServices, Shell = window.Shell;
  /* This page is the Messages window (console/messages.html), not the Console. */
  const WINDOW = !!(document.body && document.body.dataset && document.body.dataset.window === 'messages');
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
  /* The ping kinds in the order their tiles stand (matrix/ping.rs KINDS), and the word /ping takes for each. */
  const PING_KINDS = ['raid_warning', 'need_power', 'cluster_call', 'target', 'status'];
  const PING_WORD = { raid: 'raid_warning', warning: 'raid_warning', power: 'need_power', cluster: 'cluster_call', target: 'target', status: 'status' };
  /* (ping.rs kind_code: an allocation may be named too.) */
  const KIND_OF = { 0: 'guild', 1: 'player', 2: 'planet', 3: 'reactor', 4: 'substation', 5: 'struct', 6: 'allocation', 9: 'fleet', 10: 'provider', 11: 'agreement' };
  /* The command line, in the groups the palette and /help draw: the command, what it takes, what it does in six words
     at most, the names it also answers to, and where it is offered (`when`, read in conversation(): a command that
     cannot work here is not listed). Every chain act opens its own ticket: nothing signs from a command alone. */
  /* (In the Messages window the game's commands lead: /power, /rally, /raid are what a war room reaches for.) */
  const GROUPS = WINDOW ? ['GAME', 'TALK', 'GO', 'ROOM', 'MODERATE'] : ['TALK', 'GO', 'GAME', 'ROOM', 'MODERATE'];
  const COMMANDS = [
    { c: '/me', arg: 'ACTION', say: 'Say what you do', g: 'TALK' },
    { c: '/help', arg: '', say: 'Every command, here', g: 'TALK' },
    { c: '/dm', arg: 'PLAYER', say: 'Message a player', g: 'GO', alias: ['/msg'] },
    { c: '/join', arg: 'ROOM', say: 'Open a room by name', g: 'GO', alias: ['/j'] },
    { c: '/leave', arg: '', say: 'Leave this room', g: 'GO', when: 'leave' },
    { c: '/profile', arg: 'PLAYER OR ID', say: 'Open its profile', g: 'GO', alias: ['/whois'] },
    { c: '/map', arg: '[ID OR PLAYER]', optional: true, say: 'Show it on the map', g: 'GO' },
    { c: '/search', arg: 'WORDS', say: 'Search every message', g: 'GO' },
    { c: '/as', arg: '[IDENTITY]', optional: true, say: 'Switch who you speak as', g: 'GO' },
    { c: '/send', arg: 'PLAYER AMOUNT', say: 'Send them Alpha', g: 'GAME' },
    { c: '/ping', arg: '[KIND] [ID] [NOTE]', optional: true, say: 'Call something out', g: 'GAME', when: 'ping' },
    { c: '/power', arg: '[WATTS]', optional: true, say: 'Ask the guild for power', g: 'GAME', when: 'guild' },
    { c: '/rally', arg: '[PLANET]', optional: true, say: 'Rally the guild to it', g: 'GAME', when: 'rally' },
    { c: '/challenge', arg: 'PLAYER', say: 'Battle them in the simulator', g: 'GAME' },
    { c: '/raid', arg: '[PLANET]', optional: true, say: 'Plan a raid on it', g: 'GAME' },
    { c: '/report', arg: '[PLANET OR PLAYER]', optional: true, say: 'Post your latest result', g: 'GAME', alias: ['/share'], when: 'joined' },
    { c: '/attach', arg: '[NAME OR ID]', optional: true, say: 'Attach an object', g: 'GAME', alias: ['/ref'] },
    { c: '/mute', arg: '', say: 'Mute or unmute this room', g: 'ROOM', when: 'joined' },
    { c: '/pin', arg: '', say: 'Pin the last message', g: 'ROOM', when: 'pin' },
    { c: '/unpin', arg: '', say: 'Unpin the newest pin', g: 'ROOM', when: 'pin' },
    { c: '/kick', arg: 'PLAYER [REASON]', say: 'Remove them from this room', g: 'MODERATE', when: 'kick' },
    { c: '/ban', arg: 'PLAYER [REASON]', say: 'Ban them from this room', g: 'MODERATE', when: 'ban' },
    { c: '/invite', arg: 'PLAYER', say: 'Invite them to your guild', g: 'MODERATE', when: 'ginvite' },
    { c: '/gkick', arg: 'PLAYER', say: 'Remove them from your guild', g: 'MODERATE', when: 'gkick' },
  ];
  /* A command as typed (an alias is its command). */
  const commandOf = word => { const w = String(word || '').toLowerCase(); return COMMANDS.find(x => x.c === w || (x.alias || []).includes(w)) || null; };
  const ANY_ID = /^(?:10|11|[0-59])-\d{1,9}$/, PLAYER_ID = /^1-\d{1,9}$/;
  const RECENT_KEY = 'structs.console.recent-refs', HIDE_KEY = 'structs.console.hide-names', QUIET_KEY = 'structs.console.quiet-open';

  const css = (n, s) => { Object.assign(n.style, s); return n; };
  /* replaceChildren that skips what is absent, as the kit's builders do. */
  const fill = (n, ...kids) => { n.replaceChildren(); return K.add(n, kids); };
  const put = (n, ...kids) => K.add(n, kids);
  /* SUI gives a text field a 256px floor at a specificity the kit's reset cannot reach. */
  /* A field that takes the width its row gives it. SUI pads a focused input by 24px on the left; sized by its
     content box that padding ran the input out from under its own label, beneath SEND and the EVERYWHERE chip (L7). */
  /* Alpha's unit after a field: grams, in the game's small unit type, its case kept. */
  const gUnit = t => { const u = K.L('', t); u.append(K.el('small', 'sui-unit sx-g', 'g')); u.setAttribute('aria-label', 'grams'); return u; };
  const inp = (...a) => { const f = K.input(...a); f.style.minWidth = '0'; f.style.overflow = 'hidden'; f.field.style.minWidth = '0'; f.field.style.width = '100%'; f.field.style.boxSizing = 'border-box'; return f; };
  /* E2: an image's file name that says nothing (a UUID, a hash, "image.png"): never printed. → bool */
  const rawFile = body => { const b = String(body == null ? '' : body).trim(), stem = b.replace(/\.[A-Za-z0-9]{2,5}$/, ''); return !b || /^[0-9a-f]{8}(-?[0-9a-f]{4}){3}-?[0-9a-f]{12}$/i.test(stem) || /^[0-9a-f]{12,}$/i.test(stem) || (/^[A-Za-z0-9_-]{20,}$/.test(stem) && /\d/.test(stem)) || /^(image|img|photo|picture|clipboard|screenshot|pasted[ _-]?image)([ _-]?\d*)$/i.test(stem); };
  const imageKind = body => { const x = (/\.([A-Za-z0-9]{2,5})$/.exec(String(body || '').trim()) || [])[1]; const k = x ? x.toUpperCase() : ''; return { JPG: 'JPEG', JPEG: 'JPEG', PNG: 'PNG', GIF: 'GIF', WEBP: 'WEBP', HEIC: 'HEIC', BMP: 'BMP', SVG: 'SVG' }[k] || ''; };
  const isLine = m => !!m && (m.local === 'note' || m.kind === 'event' || m.kind === 'guild_plan' || m.gone || (m.kind === 'notice' && m.body === 'message removed') || !!(m.work && m.work.kind !== 'offer') || !!(m.invite && m.invite.kind !== 'offer') || !!(m.power_ask && m.power_ask.kind === 'done'));
  const say = e => String((e && e.message) || e || 'Unavailable');
  /* The game's own cues (sound.js; silent until a mount has a file). The Messages window loads the engine. */
  const cue = id => { try { if (window.StructsSound && typeof window.StructsSound.cue === 'function') window.StructsSound.cue(id); } catch (e) { /* no sound here */ } };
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
  /* (Alpha a person typed is written in grams, EXACTLY: "1,234α" is 1,234g, never a rounded reading.) */
  const clean = body => K.gramsIn(String(body == null ? '' : body).replace(/\s*[—–-]?\s*https?:\/\/structs\.app\/\S+/g, '').trim(), { exact: true });
  /* Alpha is written one way, in grams (K.alpha's node). A reading that arrives as words ("240.43kg", or an older
     "240.43Kα") is drawn as that node; anything else is no Alpha figure. */
  const alphaOf = value => { const n = K.alphaText(value); return n.classList.contains('sx-alpha') ? n : null; };
  /* One fact on a card. The label is never the part that gives way (L5: "ENERGY" was cut to "E…" so its value
     could fit): where the two do not fit on a line the value drops under it. A row the backend marks with a
     state (a draw over what the player can power) is drawn in that tone, with the state word beside it. */
  /* (A state is our trouble, yellow, unless the card is a rival's: red is for rivals only.) The energy reading is
     the player's draw over what they can power (refs.rs energy_row: load / own capacity + the station's share), so
     it says which is which. */
  const reading = (r, opts) => {
    const a = /^alpha$/i.test(r.label || '') ? alphaOf(r.value) : null, tone = r.state ? (opts && opts.rival ? 'destructive' : 'warning') : null;
    const ratio = /^energy$/i.test(r.label || '') ? /^\s*([^/]+?)\s*\/\s*([^/]+?)\s*$/.exec(String(r.value || '')) : null;
    /* ENERGY is two readings, each whole on its own line: LOAD 9.2KW, CAP 2.88KW (one line split "CAP / 2.88KW"). */
    const value = ratio ? ratio[1] : r.value;
    const row = K.tight(K.L(ratio ? 'LOAD' : K.up(r.label), 'hint'), K.sp(), a == null ? K.L(K.up(value), tone) : a);
    row.firstChild.style.flex = 'none'; row.lastChild.style.marginLeft = 'auto'; row.style.flexWrap = 'wrap'; row.style.columnGap = 'var(--spacing-sm)'; row.dataset.fact = String(r.label || '').toLowerCase();
    /* A long value (LOAD 9.2KW · CAP 2.88KW) wraps between its words in a narrow column; it was cut at the edge. */
    if (a == null) { row.lastChild.classList.add('ms-wrap'); row.lastChild.style.textAlign = 'end'; }
    const cap = ratio && ratio[2] !== '—' ? css(K.tight(K.L('CAP', 'hint'), K.sp(), K.L(K.up(ratio[2]), tone)), { flexWrap: 'wrap', columnGap: 'var(--spacing-sm)' }) : null;
    if (cap) { cap.firstChild.style.flex = 'none'; cap.lastChild.style.marginLeft = 'auto'; cap.dataset.fact = 'cap'; }
    if (!r.state) return cap ? [row, cap] : row;
    row.dataset.state = String(r.state);
    /* The state is words in its tone, under the reading, and wraps in a narrow column (a badge cannot, and ran past it). */
    const said = K.L(K.up(r.state), tone); said.classList.add('ms-wrap'); said.style.textAlign = 'end';
    const stateRow = css(K.tight(K.sp(), said), { alignItems: 'flex-start' }); stateRow.classList.add('ms-state');
    return [row, cap, stateRow].filter(Boolean);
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
  /* Whose guild a player serves in, as a directory row or a card has said it (for the rival rule). */
  const guildIds = new Map(), playerNames = new Map(), playerTags = new Map();
  const learnAll = list => { for (const x of list || []) { if (!x) continue; const pid = x.player_id || pidOf(x.user_id || x.sender), n = x.sender_name || x.username || x.name; learn(pid, x.pfp_attrs); if (pid && n && !x.room_id) { hide.byName.set(String(n).toLowerCase(), pid); if (PLAYER_ID.test(pid) && n !== pid) playerNames.set(pid, String(n)); } if (PLAYER_ID.test(pid || '') && /^0-\d{1,9}$/.test(x.guild_id || '')) guildIds.set(pid, x.guild_id); const tg = x.tag || x.sender_tag; if (PLAYER_ID.test(pid || '') && tg && typeof tg === 'string') playerTags.set(pid, tg); } };
  /* Rivals: a player you hold a grudge against (not expired), or one serving in a guild you have named a rival
     (the war lists, mcp_war_bundle). Drawn red: their names, their conversation. Read by the window, once a while. */
  const rivals = { players: new Set(), guilds: new Set(), at: 0, busy: null };
  function rival(pid) {
    if (!PLAYER_ID.test(pid || '') || pid === mineId()) return false;
    if (rivals.players.has(pid)) return true;
    const card = (hub.refs.get(pid) || {}).card, g = (card && card.guild_id) || guildIds.get(pid);
    return !!g && rivals.guilds.has(g);
  }
  function readRivals() {
    if (rivals.busy || (rivals.at && Date.now() - rivals.at < 300000) || !S.combatRelationships) return rivals.busy || Promise.resolve(rivals);
    rivals.busy = Promise.resolve().then(() => S.combatRelationships()).then(r => {
      const l = (r && r.lists) || {};
      const live = (Array.isArray(l.grudges) ? l.grudges : []).filter(g => g && PLAYER_ID.test(g.player_id || '') && !g.expired);
      rivals.players = new Set(live.map(g => g.player_id));
      /* How often they attacked one of yours (auto_response's incidents: attacks, not only raids). */
      rivals.attacks = new Map(live.filter(g => Number(g.attacks) > 0).map(g => [g.player_id, Number(g.attacks)]));
      rivals.guilds = new Set((Array.isArray(l.rival_guilds) ? l.rival_guilds : []).map(g => g && g.guild_id).filter(g => /^0-\d{1,9}$/.test(g || '')));
      rivals.at = Date.now(); rivals.busy = null; tell('hub::rivals'); return rivals;
    }, () => { rivals.at = Date.now(); rivals.busy = null; return rivals; });
    return rivals.busy;
  }
  const mineId = () => { const s = speaker(); return s.id || (hub.me && hub.me.player_id) || ''; };
  /* ONE side rule for a person, wherever a name is drawn in their colour: 'you' (accent), 'rival' (red), 'mate' (a
     guild-mate: teal), or '' (anyone else: plain). A guild-mate by the guild a card or a member row names, else by
     the tag their card carries ([OH]) beside your guild's own. */
  function sideOf(pid, tagHint) {
    if (!PLAYER_ID.test(pid || '')) return '';
    if (pid === mineId() || (hub.me && pid === hub.me.player_id)) return 'you';
    if (rival(pid)) return 'rival';
    const card = (hub.refs.get(pid) || {}).card || {}, g = card.guild_id || guildIds.get(pid), mine = (hub.me && hub.me.guild_id) || '';
    if (g && mine) return g === mine ? 'mate' : '';
    const tag = (/^\[([^\]]+)\]/.exec(card.subtitle || '') || [])[1] || playerTags.get(pid) || tagHint, myTag = (hub.net && hub.net.tag) || '';
    return tag && myTag && K.up(tag) === K.up(myTag) ? 'mate' : '';
  }
  /* The colour roles (design language, 2026-12-21): you and yours teal, a rival red; a guild-mate reads in the body
     colour like everyone else (membership is the guild tag beside the name); lavender is only what you can press. */
  const sideTone = (pid, tagHint) => ({ you: 'primary', rival: 'destructive' }[sideOf(pid, tagHint)] || null);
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
    const a = K.el('a', 'el'); a.href = '#'; a.title = text; a.dataset.dossier = pid; a.setAttribute('aria-label', text + ', options');
    put(a, whole(K.L(text, t)));
    personDoor(a, pid, text);
    return a;
  }
  function face(pid, own, size, name) {
    const p = pp(pid, own, size);
    if (!PLAYER_ID.test(pid || '')) return p;
    const a = K.el('a'); a.href = '#'; a.dataset.dossier = pid; a.style.flex = 'none'; a.setAttribute('aria-label', K.up(nameOf(name, pid)) + ', options');
    put(a, p);
    personDoor(a, pid, K.up(nameOf(name, pid)));
    return a;
  }
  /* ── M10 (real-app r1, the owner's ask): a player's name or face opens a small menu at the name ─────────────────
     Groups, each only where it applies, in this order:
       DM · PROFILE · PLANET · FLEET · SEND     (your own name: PROFILE · PLANET · FLEET)
       ROOM   KICK · BAN                        (your power here kicks / bans, and theirs is under yours)
       GUILD  INVITE · KICK                     (not in your guild and your rank may invite; in it, under you, and you may remove)
     The rows are the chat cards' menu rows (.cc-menu); moderation in the danger tone, INVITE plain, never teal. Every
     moderation row is a ticket (a confirm step). The reads it needs (their card, the room's levels and members, your
     guild's levers and roster, their profile) land after it opens: the groups join it as they do. Escape or a press
     outside closes it; the arrow keys walk it; the keys go back to the name. */
  const MENU = { node: null, anchor: null, off: null };
  const menuMemo = new Map();
  const memo = (key, ms, read) => { const m = menuMemo.get(key); if (m && Date.now() - m.at < ms) return m.p; const p = Promise.resolve().then(read).catch(() => null); menuMemo.set(key, { at: Date.now(), p }); return p; };
  function personDoor(a, pid, text) {
    a.setAttribute('aria-haspopup', 'menu'); a.setAttribute('aria-expanded', 'false');
    a.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); if (MENU.anchor === a) return closeMenu(true); personMenu(a, pid, text); });
  }
  function closeMenu(focus) {
    const a = MENU.anchor, n = MENU.node;
    if (MENU.off) MENU.off();
    MENU.node = MENU.anchor = MENU.off = null;
    if (n) n.remove();
    if (a) { a.setAttribute('aria-expanded', 'false'); if (focus && a.isConnected && a.focus) { try { a.focus({ preventScroll: true }); } catch (e) { a.focus(); } } }
  }
  /* The room the name was pressed in: the conversation that holds it. */
  function roomAt(a) {
    for (const [box, id] of hub.viewing) if (box && box.contains && box.contains(a)) return hub.rooms.find(r => r.room_id === id) || null;
    return null;
  }
  function personMenu(a, pid, text) {
    closeMenu(false);
    const self = pid === mineId(), room = roomAt(a), net = hub.net || {}, guild = hub.key;
    const box = K.el('div', 'ms-pmenu'); box.setAttribute('role', 'menu'); box.setAttribute('aria-label', text); box.dataset.personMenu = pid;
    const root = document.getElementById('sx-root') || document.body;
    root.append(box);
    MENU.node = box; MENU.anchor = a; a.setAttribute('aria-expanded', 'true');
    const alive = () => MENU.node === box && box.isConnected;
    const card = () => (hub.refs.get(pid) || {}).card || null;
    const groups = { usual: null, room: null, guild: null };
    const go = f => () => { closeMenu(false); f(); };
    const row = (key, label, act, tone, said) => [key, label, act, tone, said];
    function paint() {
      if (!alive()) return;
      const c = card(), planet = c && /^2-\d{1,9}$/.test(c.planet_id || '') ? c.planet_id : '', fleet = c && /^9-\d{1,9}$/.test(c.fleet_id || '') ? c.fleet_id : '';
      const name = K.up(nameOf((c && c.title !== pid && c.title) || text, pid));
      groups.usual = [
        self ? null : row('dm', 'DM', go(() => Shell.go('#comms/dm/' + enc(pid))), null, 'Message ' + name),
        row('profile', 'PROFILE', go(() => Shell.dossier(pid)), null, 'Open the profile of ' + name),
        planet ? row('planet', 'PLANET', go(() => Shell.map(planet)), null, 'Their planet, ' + K.placeText(planet)) : null,
        fleet ? row('fleet', 'FLEET', go(() => Shell.map(fleet)), null, 'Their fleet ' + fleet) : null,
        self ? null : row('send', 'SEND', go(() => ES.send(pid, name)), null, 'Send to ' + name),
      ].filter(Boolean);
      const out = [];
      for (const [key, rows, head] of [['usual', groups.usual, ''], ['room', groups.room, 'ROOM'], ['guild', groups.guild, 'GUILD']]) {
        if (!rows || !rows.length) continue;
        const g = K.el('div', 'cc-menu ms-pmenu-group'); g.setAttribute('role', 'group'); g.dataset.group = key;
        if (head) { g.setAttribute('aria-label', head); const h = K.L(head, 'hint'); h.classList.add('ms-pmenu-head'); h.setAttribute('aria-hidden', 'true'); g.append(h); }
        for (const [k, label, act, tone, said] of rows) {
          const r = K.el('a', 'ln cc-menu-row ms-pmenu-row'); r.href = '#'; r.setAttribute('role', 'menuitem'); r.tabIndex = -1; r.dataset.act = key === 'usual' ? k : key + '-' + k;
          if (said) r.setAttribute('aria-label', said);
          put(r, K.L(label, tone || null), K.sp(), K.ic('chevron-right', 'sm', tone === 'destructive' ? 'accent-destructive' : 'accent-secondary'));
          r.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); act(); });
          g.append(r);
        }
        out.push(g);
      }
      const had = box.contains(document.activeElement) ? document.activeElement.dataset.act : null;
      box.replaceChildren(...out);
      place();
      const again = had && box.querySelector('[data-act="' + had + '"]');
      if (again) again.focus();
    }
    /* Under the name, inside the window (the Console's root is scaled: its own pixels, not the screen's). */
    function place() {
      const r = a.getBoundingClientRect(), rr = root.getBoundingClientRect(), k = (root.offsetWidth && rr.width / root.offsetWidth) || 1;
      const w = box.offsetWidth, h = box.offsetHeight, vw = rr.width / k, vh = rr.height / k;
      let x = (r.left - rr.left) / k, y = (r.bottom - rr.top) / k + 2;
      if (x + w > vw - 4) x = Math.max(4, vw - 4 - w);
      if (y + h > vh - 4) y = Math.max(4, (r.top - rr.top) / k - 2 - h);
      box.style.left = x + 'px'; box.style.top = y + 'px';
    }
    paint();
    const first = box.querySelector('[role="menuitem"]'); if (first) first.focus();
    const items = () => [...box.querySelectorAll('[role="menuitem"]')];
    const onKey = e => {
      if (!alive()) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return closeMenu(true); }
      if (e.key === 'Tab') return closeMenu(false);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
        e.preventDefault(); const l = items(); if (!l.length) return;
        const i = l.indexOf(document.activeElement), n = e.key === 'Home' ? 0 : e.key === 'End' ? l.length - 1 : e.key === 'ArrowDown' ? (i + 1) % l.length : (i - 1 + l.length) % l.length;
        l[n].focus();
      }
    };
    const onDown = e => { if (alive() && !box.contains(e.target) && !a.contains(e.target)) closeMenu(false); };
    box.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown, true);
    window.addEventListener('resize', place);
    MENU.off = () => { document.removeEventListener('mousedown', onDown, true); window.removeEventListener('resize', place); };
    /* Their card (planet, fleet, name). */
    if (!card()) refsFor([pid]).then(() => paint()).catch(() => {});
    if (self) return;
    /* ROOM: the room's levels, your power and theirs (their Matrix id from the room's own members). */
    if (room && room.joined && net.user_id && (room.my_power == null || Number(room.my_power) > 0)) {
      Promise.all([memo('roles:' + guild + room.room_id, 30000, () => S.commsRoles(guild, room.room_id)), memo('members:' + guild + room.room_id, 30000, () => S.commsMembers(guild, room.room_id))]).then(([roles, mem]) => {
        if (!alive() || !roles) return;
        const lv = roles.levels || {}, users = lv.users || {}, base = Number(lv.users_default) || 0, power = u => (users[u] != null ? Number(users[u]) : base);
        const them = ((mem && mem.members) || []).find(m => m.player_id === pid && !m.is_self);
        if (!them || !them.user_id) return;
        const mine = power(net.user_id), theirs = power(them.user_id), kick = lv.kick != null ? Number(lv.kick) : 50, ban = lv.ban != null ? Number(lv.ban) : 50;
        const name = K.up(nameOf(them.name || text, pid)), where = roomName(room);
        const ticket = action => go(() => memberTicket(action, guild, room, net.user_id, them, name));
        groups.room = [theirs < mine && mine >= kick ? row('kick', 'KICK', ticket('kick'), 'destructive', 'Kick ' + name + ' from ' + where) : null,
          theirs < mine && mine >= ban ? row('ban', 'BAN', ticket('ban'), 'destructive', 'Ban ' + name + ' from ' + where) : null].filter(Boolean);
        paint();
      });
    }
    /* GUILD: your guild's levers (what your rank may do) and its roster (ranks); their guild from their profile. */
    memo('account', 60000, () => S.accountContext()).then(acct => {
      const gid = acct && /^0-\d{1,9}$/.test(acct.guild_id || '') ? acct.guild_id : null;
      if (!alive() || !gid || !PLAYER_ID.test(acct.player_id || '')) return null;
      return Promise.all([memo('profile:' + pid, 120000, () => S.playerProfile(pid)), memo('levers:' + gid, 60000, () => S.guildOverview(gid)), memo('roster:' + gid, 60000, () => S.guildMembers(gid))]).then(([prof, ov, roster]) => {
        if (!alive()) return;
        const p = (prof && ((prof.entity && prof.entity.Player) || prof.player)) || null, lev = (ov && ov.levers) || {};
        if (!p) return;
        const ours = p.guildId === gid, rows = (roster && roster.members) || [], rank = id => { const m = rows.find(x => x && x.player_id === id); return m && m.rank != null && Number.isFinite(Number(m.rank)) ? Number(m.rank) : null; };
        const mineR = rank(acct.player_id), theirR = rank(pid) != null ? rank(pid) : (Number.isFinite(Number(p.guildRank)) ? Number(p.guildRank) : null);
        const owner = !!ov && ov.owner === acct.player_id;
        const below = ours && (owner || (mineR != null && theirR != null && theirR > mineR));
        const name = K.up(nameOf((card() && card().title !== pid && card().title) || text, pid));
        groups.guild = [!ours && lev.invite && lev.invite.ok === true ? row('invite', 'INVITE', go(() => ES.invite(pid, name)), 'hint', 'Invite ' + name + ' to your guild') : null,
          ours && below && lev.kick && lev.kick.ok === true && ov.owner !== pid ? row('kick', 'KICK', go(() => ES.guildKick(pid, name, gid)), 'destructive', 'Remove ' + name + ' from your guild') : null].filter(Boolean);
        paint();
      });
    }).catch(() => {});
  }
  /* KICK / BAN from a room: the confirm ticket the name menu and /kick, /ban open (matrix_membership). */
  function memberTicket(action, guild, room, actor, them, name, reason) {
    const pid = them.player_id, why = K.input('Reason', 'SHOWN TO THEM', reason || '');
    return Shell.ticket({ title: (action === 'kick' ? 'KICK ' : 'BAN ') + name, verb: action === 'kick' ? 'KICK' : 'BAN', tone: 'destructive', rows: [['WHO', name + (idText(pid) && name !== pid ? ' · ' + pid : '')], ['FROM', roomName(room)], ['REASON', why], action === 'ban' ? ['COMES BACK', 'ONLY WHEN UNBANNED', 'warning'] : ['COMES BACK', 'BY JOINING AGAIN']],
      sign: async () => { await S.commsMembership({ guildId: guild, roomId: room.room_id, userId: them.user_id, action, actor, reason: why.field.value.trim() || null }); menuMemo.delete('members:' + guild + room.room_id); return { message: action === 'kick' ? 'KICKED' : 'BANNED' }; } });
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
  /* (r3 B2) A word with a hyphen inside it (LORRAINE-HAMILTON, 2-8812) is one unbreakable piece: a line may break
     between words, never at a name's or an id's hyphen. The words themselves are unchanged. */
  const whole = l => { const t = l.textContent; if (!/\S-\S/.test(t) || l.children.length) return l; l.replaceChildren(...t.split(/(\s+)/).filter(x => x !== '').map(w => (/\S-\S/.test(w) ? K.el('span', 'ms-w', w) : document.createTextNode(w)))); return l; };
  const wrap1 = (text, t) => { const l = whole(K.L(text, t)); l.classList.add('ms-wrap'); l.title = String(text == null ? '' : text); return l; };
  function divider(text, t) { const d = K.el('div', 'dv'); put(d, K.L(text, t || 'hint')); if (t === 'warning') d.style.color = 'var(--text-warning)'; return d; }
  /* People coming and going: one quiet line for a run of the same thing, each person named. */
  const whoOf = m => (m.self ? 'YOU' : nameOf(m.sender_name || pidOf(m.sender) || m.sender || '—', m.player_id || pidOf(m.sender)));
  /* Machine lines: a proof found or sent. A run of them is one quiet line. */
  const machine = m => !!(m && m.work && m.work.kind !== 'offer');
  /* When a run of quiet lines happened: its last time on one day; "SEP 29 TO OCT 15" when it crosses days (M4). */
  const runWhen = run => { const a = dayOf(run[0].ts), b = dayOf(run[run.length - 1].ts); return a === b ? hhmm(run[run.length - 1].ts) : a + ' TO ' + b; };
  /* A quiet line that is only what happened: joined, left, the room named, the topic changed, a message removed. */
  const quietLine = m => !!m && !m.local && (m.kind === 'event' || m.gone || (m.kind === 'notice' && m.body === 'message removed'));
  const removed = m => !!m.gone || (m.kind === 'notice' && m.body === 'message removed');
  function membershipLine(run) {
    if (run.every(removed)) { const l = eventLine('close', run.length + ' MESSAGES REMOVED · ' + runWhen(run)); l.dataset.event = run[0].event_id; l.dataset.count = String(run.length); return l; }
    const names = [...new Set(run.map(whoOf))], body = run[0].body || '';
    /* (C · Focus) One person joining or leaving is a play line: NAME · JOINED · the time. */
    if (WINDOW && names.length === 1 && /^(joined|left)$/.test(body)) { const pid0 = run[0].player_id || pidOf(run[0].sender); const l = playLine('join', [[names[0], 'n', run[0].self ? 'primary' : sideTone(pid0)], [body, 'v'], [runWhen(run), 't']]); l.dataset.event = run[0].event_id; l.dataset.count = '1'; l.dataset.kind = 'event'; return l; }
    const text = names.length === 1 ? names[0] + ' ' + body + ' · ' + runWhen(run)
      : names.length + ' ' + body + ': ' + names.slice(0, 4).join(', ') + (names.length > 4 ? ' +' + (names.length - 4) : '') + ' · ' + runWhen(run);
    const l = eventLine('info', text);
    l.dataset.event = run[0].event_id; l.dataset.count = String(names.length);
    return l;
  }
  /* A person or an object in an action line, by name (an id only when no name is known). */
  const personSaid = pid => (pid === mineId() ? 'YOU' : nameOf(playerNames.get(pid) || ((hub.refs.get(pid) || {}).card || {}).title || pid, pid));
  const objectSaid = id => (/^(2|9)-\d{1,9}$/.test(id || '') ? objectName(id) : PLAYER_ID.test(id || '') ? personSaid(id) : String(id || ''));
  /* An action line, as IRC writes "* Tern has joined": what happened, in the room's own words, no author. It wraps;
     a name in it is never cut. */
  /* A PLAY LINE (C · Focus): what someone did in the game, said in the room as one sentence — the act's icon in the
     face gutter, NAMES in the label face (their relation colour), the verb phrase in META hint, the time in tertiary,
     at most one quiet verb. parts: [text, 'n' | 'o' | 'v' | 't', tone]. A run of them sits together with no faces. */
  const PLAY_ICON = { join: ['guild', 'text-hint'], raid: ['raid', 'text-warning'], claim: ['raid', 'accent-primary'], defend: ['defend', 'text-hint'], hash: ['refine', 'text-hint'], power: ['transfers', 'text-warning'], covered: ['transfers', 'accent-primary'], send: ['send-alpha', 'accent-primary'], act: ['info', 'text-hint'] };
  function playLine(kind, parts, verb) {
    const n = K.el('div', 'ms-play'), g = K.el('span', 'ms-play-g'), s0 = K.el('span', 'ms-play-s'), ic = PLAY_ICON[kind] || PLAY_ICON.act;
    put(g, K.ic(ic[0], 'sm', ic[1]));
    for (const [text, role, tone] of parts) {
      if (!text) continue;
      if (role === 'n' || role === 'o') { const l = whole(K.L(K.up(text), tone || null)); l.classList.add('ms-play-' + role); put(s0, l, ' '); }
      else { const l = K.el('span', 'sui-text-tiny' + (role === 't' ? ' ms-play-t' : ''), K.up(text)); if (tone) l.classList.add('sui-text-' + tone); put(s0, l, ' '); }
    }
    if (verb) put(s0, verb);
    put(n, g, s0);
    n.dataset.kind = 'play'; n.dataset.play = kind;
    n.setAttribute('role', 'note'); n.setAttribute('aria-label', parts.map(p => p[0]).filter(Boolean).join(' '));
    return n;
  }
  /* An emote (/me, and TELL #ROOM) is a play line: its icon read from its first word. */
  const EMOTE_KIND = [[/^(claimed|launched|raided|raiding)\b/i, 'claim'], [/^(is defending|defended|responded|is responding)\b/i, 'defend'], [/^(is hashing|hashed)\b/i, 'hash'], [/^(covered|added power)\b/i, 'covered'], [/^sent\b/i, 'send']];
  const emoteKind = body => { for (const [re, k] of EMOTE_KIND) if (re.test(String(body || '').trim())) return k; return 'act'; };
  function eventLine(icon, text, t) {
    const l = line(K.ic(icon, 'sm', t === 'primary' ? 'accent-primary' : t === 'destructive' ? 'accent-destructive' : 'text-hint'), dotted(('* ' + K.up(text)).split(' \u00b7 '), t || 'hint'));
    l.dataset.kind = 'event'; l.classList.add('ms-act'); return l;
  }
  /* Pieces joined by "·", each dot glued to the piece after it; one a break leaves at a line's start is not drawn
     (measured, again on every resize: ChatCards.fitDown with a pass that never steps). A line never starts or ends on "·". */
  function dotted(pieces, t) {
    const label = K.L('', t); label.classList.add('ms-wrap'); label.title = pieces.join(' \u00b7 ');
    pieces.forEach((x, i) => { if (!i) return void label.append(x); const g = K.el('span', 'ms-glue'); g.append(K.el('span', 'ms-dot', '\u00b7\u00a0'), x); label.append(' ', g); });
    if (pieces.length > 1 && window.ChatCards && window.ChatCards.fitDown) window.ChatCards.fitDown(label, ['ms-fit-dots'], lineDots);
    return label;
  }
  /* (A fit pass that never steps: the shared ChatCards.dots hides a dot that would start a line and holds its word at
     the line's start, without reflow or indent; a dot in mid-line is never touched.) */
  function lineDots(n) {
    if (window.ChatCards && window.ChatCards.dots) window.ChatCards.dots(n, '.ms-dot', 'ms-dot-off', 'cc-break');
    return false;
  }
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
    handlers: new Set(), viewing: new Map(), browsed: new Map(), refs: new Map(), sent: [], me: null, stops: null, selfName: '', draft: null,
    /* A window opened for one identity (`?as=1-271`) speaks only as that player: set by messages-window.js. */
    as: null };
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
    return room.section === 'direct' || (room.invited && PLAYER_ID.test(room.player_id || '')) || aboutOf(room) || n.startsWith('#') ? n : '#' + n;
  }
  /* A room's own name. The chat layer answers "Untitled room" for one with no name, no address and nobody else
     in it to be named after (matrix/client.rs): that is no name at all, and several of them read alike (W4). */
  function named(room) {
    const n = String((room && room.name) || '').trim(), m = OBJ_NAME.exec(n), live = liveOf(room);
    /* A planet's or a fleet's room is named after its id ("Planet 2-8812", "Fleet 9-194"): it is said by the planet's
       name, else by whose it is; the id stays on the row's second line and its title. */
    if (m) return objectName(m[1]);
    if (live) return (live.fresh ? 'Live · ' : 'Battle · ') + live.name;
    /* (A raw room id is no name either: an older app, or a room nobody named, put "!0l-71TrNv…" in the list.) */
    return n && !/^untitled room$/i.test(n) && !(n === room.room_id || /^![!-~]+$/.test(n)) ? n : '';
  }
  /* What an unnamed room is called instead: the object it is about, who asked you in, or how many are in it. */
  function unnamed(room) {
    const obj = objectOf(room);
    if (obj) return K.up(objectName(obj));
    /* An invitation to a direct conversation is the person who asked; to a room, who asked; else it is unnamed. */
    if (room.invited_by) return (room.invited && PLAYER_ID.test(room.player_id || '') ? '' : 'ROOM FROM ') + nameOf(room.invited_by, room.player_id);
    if (room.invited && !room.joined) return 'UNNAMED ROOM';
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
    /* A window pinned to one identity asks for that identity's status (services read the player from the key). */
    const pinned = hub.as && PLAYER_ID.test(hub.as) ? hub.as : null;
    const want = pinned ? (hub.key && hub.key.endsWith('#' + pinned) ? hub.key : '0-0#' + pinned) : key || hub.key || undefined;
    const early = want && !pinned ? S.commsRooms(want).catch(() => null) : null, mine = hub.me ? null : S.accountContext().catch(() => null);
    const status = await S.commsStatus(want);
    const nets = (status && status.networks) || [];
    const net = nets.find(n => n.guild_id === want) || nets.find(n => n.guild_id === status.selected) || nets[0] || null;
    if (!net || net.guild_id !== hub.key || !net.logged_in) { hub.rooms = []; hub.activity = {}; hub.rally = null; hub.loaded = false; }
    hub.status = status; hub.net = net; hub.key = net ? net.guild_id : null;
    /* Remembered, so the next cold read can ask for the account and its conversations at once (never a pinned window's). */
    if (hub.key && !pinned) { try { localStorage.setItem('structs.console.speak-as', hub.key); } catch (e) { /* private mode */ } }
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
  function speakAs(key) { hub.key = key; if (hub.as) return; try { localStorage.setItem('structs.console.speak-as', key); } catch (e) { /* private mode */ } }
  /* An object the app answered nothing for is asked again, later each time: the app answers an object it does not know
     and one whose read failed alike (absent: matrix_refs), so neither is taken as final. 30 s, 2 min, 10 min, then every
     half hour; meanwhile it stays absent ({card: null}) and is drawn as such. A read that failed outright counts as a miss. */
  const REF_RETRY = [30000, 120000, 600000, 1800000];
  const refDue = id => { const r = hub.refs.get(id); if (!r) return true; if (r.card) return false; return Date.now() - (Number(r.at) || 0) >= REF_RETRY[Math.min(Math.max(1, Number(r.misses) || 1), REF_RETRY.length) - 1]; };
  const refMiss = id => { const prev = hub.refs.get(id); if (prev && prev.card) return; hub.refs.set(id, { card: null, at: Date.now(), misses: ((prev && Number(prev.misses)) || 0) + 1 }); };
  async function refsFor(ids) {
    const want = [...new Set(ids)].filter(refDue);
    for (let i = 0; i < want.length; i += 8) {
      const chunk = want.slice(i, i + 8);
      try {
        const r = await S.objectSummaries(chunk), got = (r && r.refs) || [];
        for (const id of chunk) { const card = got.find(c => c.id === id) || null; if (card) hub.refs.set(id, { card, at: Date.now() }); else refMiss(id); if (card && card.kind === 'player') learn(id, card.pfp_attrs);
          /* Whose a planet is, for "<OWNER>'S PLANET" where it has no name of its own. */
          if (card && card.kind === 'planet' && card.owner && !card.planet_name && /^planet 2-\d{1,9}$/i.test(card.title || '') && K.places.setOwner) K.places.setOwner(id, card.owner.id, card.owner.name); }
      } catch (e) { for (const id of chunk) refMiss(id); /* a row that cannot be read is not drawn (and is asked again later) */ }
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
  /* The commands as rows, under their group's name: the palette above the line and the /help card draw the same list.
     A row is the command, what it takes and its phrase; pressing one puts the command on the line. → nodes. */
  const PAL = { seq: 0 };
  function commandRows(list, opts) {
    const out = [];
    for (const g of GROUPS) {
      const rows = list.filter(x => x.g === g);
      if (!rows.length) continue;
      const head = K.L(g, 'hint'); head.classList.add('ms-cmd-group'); head.setAttribute('aria-hidden', 'true');
      out.push(head);
      for (const x of rows) {
        const a = K.el('a', 'ms-cmd'); a.href = '#'; a.dataset.cmd = x.c;
        if (opts && opts.role) { a.setAttribute('role', opts.role); a.id = 'ms-cmd-' + (opts.idp || '') + x.c.slice(1); }
        a.setAttribute('aria-label', x.c + (x.arg ? ' ' + x.arg.toLowerCase() : '') + ', ' + x.say + (x.alias ? ', also ' + x.alias.join(' ') : ''));
        const name = K.L(K.up(x.c)); name.classList.add('ms-cmd-name');
        const arg = K.L(x.arg || '', 'hint'); arg.classList.add('ms-cmd-arg');
        const said = K.el('span', 'sui-text-tiny ms-cmd-say', x.say);
        /* The command and what it takes read as one phrase ("/SEND PLAYER AMOUNT"), its words in the second column. */
        const key = K.el('span', 'ms-cmd-key'); put(key, name, x.arg ? arg : null);
        put(a, key, said);
        a.addEventListener('mousedown', e => e.preventDefault());
        a.addEventListener('click', e => { e.preventDefault(); if (opts && opts.pick) opts.pick(x); });
        out.push(a);
      }
    }
    return out;
  }
  /* The approved unfurl (one chip per object, one verb, the more menu, opened in place into its card) is drawn by
     ChatCards (chat-cards.js): see `cards` in conversation(). */
  /* The line: a face, one field, SEND. The face is who you speak as (press it to switch). "#" in the field,
     or /ref, opens the picker that attaches an object without its id being typed; what is attached rides
     above the line and travels in the message, where it unfurls as a row like any object named in one.
     c: {ph, small, off, commands(repaint) → rows, complete(), onSend(text), onEscape(), onSpeakAs(key), nav(hash), named()} */
  function composer(c) {
    const field = inp('Message', c.ph || 'MESSAGE · # ATTACH · /HELP', '');
    css(field, { flex: '1 1 0', width: '0' });
    const i = field.field, hint = K.col(), chip = K.col(), tray = K.col(), pick = K.col(), refs = [];
    /* The palette: what "/" offers here, above the line (a list the field owns: ↑/↓ walk it, Tab and Enter take it). */
    hint.hidden = true; hint.classList.add('ms-pal'); hint.id = 'ms-pal-' + (++PAL.seq); hint.setAttribute('role', 'listbox'); hint.setAttribute('aria-label', 'Commands');
    pick.hidden = true; css(pick, { alignSelf: 'stretch', maxHeight: '190px', overflowY: 'auto' });
    let recall = -1, pseq = 0, first = null, byToken = false, take = null, palAt = 0, palRows = [], palOff = '';
    /* E: an amount of Alpha riding the line until SEND signs it ({amount, from}); only where the line goes to one person. */
    let pay = null;
    /* (A picker opened for someone else says when it closes, picked from or not: take.closed().) */
    const closePick = () => { const t = take; pseq++; pick.hidden = true; pick.replaceChildren(); delete pick.dataset.open; first = null; byToken = false; take = null; if (t && t.closed) t.closed(); };
    function paintTray() {
      tray.replaceChildren();
      if (pay) {
        const amt = inp('Amount of Alpha, in grams', '', pay.amount, v => { pay.amount = v; });
        css(amt, { width: '84px', flex: 'none' });
        const from = c.treasury && c.treasury() ? K.chips(K.chip('YOU', pay.from === 'you', () => { pay.from = 'you'; paintTray(); }), K.chip('TREASURY', pay.from === 'treasury', () => { pay.from = 'treasury'; paintTray(); })) : null;
        const row = css(K.tight(K.L('ATTACH · ALPHA', 'hint'), amt, gUnit('hint'), from, K.sp(), iconBtn('close', 'Remove the amount', () => { pay = null; paintTray(); })), { gap: 'var(--spacing-sm)', padding: '0 var(--spacing-sm)', flexWrap: 'wrap' });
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
    /* (A picker opened for another purpose, the ping's CHANGE, hands the pick to it instead of attaching it.) */
    function choose(id) {
      if (byToken) i.value = i.value.replace(/(^|\s)#[^\s#]*$/, '$1');
      const to = take;
      closePick();
      if (to) return void to(id);
      attach(id); i.focus();
    }
    /* The picker: yours and recent before anything is typed; then people by name (with their planet and
       fleet), guilds by name, your structs by type, or the object an id names. */
    async function picker(q, token, takeTo) {
      const mine = ++pseq, me = mineId(), guild = hub.key, out = css(K.col(), { alignSelf: 'stretch' }), live = () => mine === pseq && pick.isConnected;
      q = String(q || '').trim(); byToken = !!token; first = null; take = takeTo || null;
      pick.hidden = false; pick.dataset.open = 'attach';
      const sec = K.sec(take ? take.title || 'PICK' : 'ATTACH', out); css(sec, { flex: 'none' });
      fill(pick, sec);
      const row = (id, group) => {
        const card = (hub.refs.get(id) || {}).card;
        if (!card || (!take && refs.includes(id)) || (take && take.only && !take.only(id, card))) return null;
        /* (Its name says the kind once: "Ping about FLEET 9-194", never "FLEET FLEET 9-194".) */
        const said = K.up(refTitle(card, id)), kindWord = K.up(card.kind);
        const a = K.el('a', 'ln'); a.href = '#'; a.dataset.pick = id; a.setAttribute('aria-label', (take ? take.verb || 'Pick' : 'Attach') + ' ' + (said.startsWith(kindWord) ? said : kindWord + ' ' + said));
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
          /* A pick for a purpose may lead with its own list (TARGET: raids and rivals before anything of yours). */
          const lead = take && take.first ? [...new Set((await soft(() => take.first())) || [])].filter(id => ANY_ID.test(id || '')) : [];
          if (lead.length) { await refsFor(lead); if (!live()) return; }
          let n = (lead.length ? group(take.firstLabel || 'FIRST', lead) : 0) + (take ? group('ATTACHED', refs.filter(id => !mineIds.includes(id) && !lead.includes(id))) : 0) + group('MINE', mineIds.filter(id => !lead.includes(id))) + group('RECENT', seen.filter(id => (!take || !refs.includes(id)) && !lead.includes(id)));
          /* (A pick for a purpose takes the keys: its first row is focused; Escape or a pick gives them back.) */
          if (take) { if (!n) put(out, K.empty('NOTHING TO PICK')); else { const f = out.querySelector('[data-pick]'); if (f) { try { f.focus({ preventScroll: true }); } catch (e) { f.focus(); } } } return; }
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
        const rows = await speakRows(c.onSpeakAs, c.nav, closePick);
        if (mine !== pseq) return;
        fill(out, ...rows);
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
          const u = window.StructsUnits ? window.StructsUnits.parseGrams(amount) : null, sentWord = u != null ? K.gramsWord(u, { exact: true }) : String(amount).trim() + 'g';
          /* (C · Focus, in the window: what was sent is OFFERED as TELL #ROOM, never posted by itself; words typed with it still go.) */
          if (WINDOW && c.onPaid) { c.onPaid(to, sentWord); if (i.value.trim() || refs.length) submit(); return; }
          if (!i.value.trim() && !refs.length) i.value = 'SENT ' + sentWord;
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
      const tok = v[0] === '/' || c.off || c.attach === false ? null : /(?:^|\s)#([^\s#]*)$/.exec(v);
      if (tok) picker(tok[1], true); else if (byToken) closePick();
      palette();
    }
    /* The palette: "/" lists what works here, grouped; what is typed filters it (a command or a name it also answers
       to). Once the command is chosen and its argument is being typed, its one row stays as the reminder of what it
       takes. Escape puts it away until the line changes. */
    const palWord = () => (/^\/\S*$/.test(i.value) ? i.value.toLowerCase() : '');
    function palette() {
      const v = i.value, word = palWord();
      const list = c.commands && !c.off && v[0] === '/' && palOff !== v ? c.commands(() => { if (i.value === v) palette(); }) : null;
      let rows = [];
      if (list && word) rows = list.filter(x => x.c.startsWith(word) || (x.alias || []).some(a => a.startsWith(word)));
      else if (list) { const x = commandOf(v.split(/\s+/)[0]); if (x && list.includes(x)) rows = [x]; }
      /* (The rows walked in the order they are drawn: by group, then as listed.) */
      rows = rows.map((x, n) => [x, n]).sort((a, b) => (GROUPS.indexOf(a[0].g) - GROUPS.indexOf(b[0].g)) || (a[1] - b[1])).map(x => x[0]);
      palRows = word ? rows : [];
      if (palAt >= palRows.length) palAt = 0;
      hint.replaceChildren(...commandRows(rows, { role: 'option', idp: PAL.seq + '-', pick: takeCmd }));
      hint.hidden = !rows.length;
      hint.classList.toggle('ms-pal-one', !word && rows.length === 1);
      i.setAttribute('aria-expanded', String(!hint.hidden && !!palRows.length));
      markPal();
    }
    function markPal() {
      const opts = [...hint.querySelectorAll('.ms-cmd')];
      opts.forEach((o, n) => { const on = !!palRows.length && n === palAt; o.classList.toggle('sx-on', on); o.setAttribute('aria-selected', String(on)); });
      const on = palRows.length ? opts[palAt] : null;
      if (on) { i.setAttribute('aria-activedescendant', on.id); if (on.scrollIntoView) { try { on.scrollIntoView({ block: 'nearest' }); } catch (e) { /* no scrolling here */ } } }
      else i.removeAttribute('aria-activedescendant');
    }
    /* A command taken from the palette: one that takes nothing runs (so does one typed whole whose argument may be left
       out: /ping, /as); one that takes something waits on the line for it. */
    function takeCmd(x, complete) {
      palAt = 0;
      const whole = [x.c].concat(x.alias || []).includes(i.value.trim().toLowerCase());
      if (!complete && (!x.arg || (x.optional && whole))) { i.value = whole ? i.value.trim() : x.c; return void submit(); }
      i.value = x.c + ' '; palette(); i.focus();
    }
    /* Escape on a picker row closes the picker alone, and the keys go back where it was opened from. */
    pick.addEventListener('keydown', e => { if (e.key === 'Escape' && !pick.hidden) { e.preventDefault(); e.stopPropagation(); const back = take && take.back; closePick(); if (back) back(); else i.focus(); } });
    i.setAttribute('aria-controls', hint.id); i.setAttribute('aria-autocomplete', 'list'); i.setAttribute('aria-expanded', 'false');
    i.addEventListener('input', () => { if (palOff && palOff !== i.value) palOff = ''; hints(); });
    i.addEventListener('keydown', e => {
      const pal = !hint.hidden && palRows.length > 0;
      if (e.key === 'Enter') { e.preventDefault(); if (pick.dataset.open === 'attach' && byToken) { if (first) choose(first); } else if (pal) takeCmd(palRows[palAt]); else submit(); }
      else if (e.key === 'Tab' && pal) { e.preventDefault(); takeCmd(palRows[palAt], true); }
      else if (e.key === 'Tab' && i.value) {
        const v = i.value, cut = v.lastIndexOf(' ') + 1, token = v.slice(cut).toLowerCase();
        if (!token) return;
        const pool = cut === 0 && v[0] === '/' ? (c.commands ? c.commands() : []).map(x => x.c) : (c.complete ? c.complete(v.slice(0, cut)) : []);
        const hit = pool.find(w => w.toLowerCase().startsWith(token) && w.toLowerCase() !== token);
        e.preventDefault();
        if (hit) { i.value = v.slice(0, cut) + hit + ' '; hints(); }
      } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && pal && recall < 0) { e.preventDefault(); palAt = (palAt + (e.key === 'ArrowDown' ? 1 : palRows.length - 1)) % palRows.length; markPal(); }
      else if (e.key === 'ArrowUp' && hub.sent.length && (recall >= 0 || !i.value)) { e.preventDefault(); recall = Math.min(hub.sent.length - 1, recall + 1); i.value = hub.sent[hub.sent.length - 1 - recall]; }
      else if (e.key === 'ArrowDown' && recall >= 0) { e.preventDefault(); recall--; i.value = recall < 0 ? '' : hub.sent[hub.sent.length - 1 - recall]; }
      else if (e.key === 'Escape') {
        if (!pick.hidden) { if (byToken) i.value = i.value.replace(/(^|\s)#[^\s#]*$/, '$1'); closePick(); e.stopPropagation(); e.preventDefault(); }
        else if (!hint.hidden) { palOff = i.value; palette(); e.stopPropagation(); e.preventDefault(); }
        else if (c.onEscape && c.onEscape()) { e.stopPropagation(); e.preventDefault(); }
      }
    });
    const send = K.btn('SEND', 'primary', submit);
    /* (.ms-bar: the composer's face, field and SEND, drawn as the owner approved them; the window's language leaves it be.) */
    const bar = K.el('div', 'bx sx-row ms-bar'); css(bar, { gap: 'var(--spacing-sm)', padding: c.small ? 'var(--spacing-xs)' : 'var(--spacing-sm)' });
    const who = speaker(), said = K.up(who.name || who.id || 'YOU');
    const me = K.el('a'); me.href = '#'; me.style.flex = 'none'; me.dataset.speaker = who.id || ''; me.title = 'SPEAKING AS ' + said;
    me.setAttribute('role', 'button'); me.setAttribute('aria-haspopup', 'true'); me.setAttribute('aria-label', 'Speaking as ' + said + '. Switch who you speak as');
    put(me, pp(who.id, null, c.small ? 20 : 28));
    me.addEventListener('click', e => { e.preventDefault(); if (c.onSpeakAs) speakMenu(); else (c.nav || Shell.go)('#comms/identity'); });
    put(bar, me, field, send);
    /* (The Messages window says who you are at its top left: there the line has no SPEAKING AS of its own.) */
    const as = c.small || c.noAs || !who.id ? null : line(K.L('SPEAKING AS', 'hint'), el1(K.up(who.name || who.id), 'primary'), who.name ? K.L(who.id, 'hint') : null);
    if (as) as.dataset.speaking = who.id;
    const dest = K.col(); dest.dataset.to = '1';
    /* (In the window the rows over the bar sit 4 apart, on the language's scale; the bar itself is the owner's.) */
    const node = css(K.col(pick, hint, chip, tray, dest, as, bar), { gap: WINDOW ? 'var(--mw-s1)' : '2px', alignSelf: 'stretch', flex: 'none' });
    if (c.off) { i.disabled = true; K.disable(send, true); }
    return { node, field: i, attach, dest, attached: () => refs.slice(), pick: (q, takeTo) => picker(q, false, takeTo), closePick, picking: () => !pick.hidden && !!take, pickNode: pick, speak: speakMenu, setChip(kind, who, text, clear) {
      chip.replaceChildren();
      if (!kind) return;
      const t = K.el('span', 'sui-text-tiny el', text); css(t, { color: 'var(--text-hint)', flex: '1' });
      put(chip, css(K.tight(K.L(kind, 'hint'), K.L(K.up(who), 'primary'), t, iconBtn('close', 'Cancel ' + kind.toLowerCase(), clear)), { gap: 'var(--spacing-sm)', padding: '0 var(--spacing-sm)', background: 'var(--surface-default)' }));
    } };
  }

  /* The SPEAK AS list: every identity that can send (and the one on screen). The line's face and the window's
     portrait both open it. → rows, the last the way to Identity. */
  async function speakRows(onSpeakAs, nav, close) {
    const d = await identities();
    const me = (hub.me && hub.me.player_id) || '', rows = d.rows.filter(r => r.send || r.key === hub.key);
    return rows.map(r => {
      const on = r.key === hub.key, b = css(K.tight(pp(r.pid || me, null, 16), el1(r.pid ? K.up(r.name) : 'YOU', on ? 'primary' : null), r.pid ? K.L('REPLICANT', 'hint') : null, K.sp(),
        on ? K.B('SPEAKING', 'solid') : K.link('SPEAK AS', () => { if (close) close(); if (onSpeakAs) onSpeakAs(r.key); })), { minHeight: '18px', gap: 'var(--spacing-sm)', alignSelf: 'stretch' });
      b.dataset.speak = r.key;
      return b;
    }).concat(K.tight(K.sp(), K.link('IDENTITY', () => (nav || Shell.go)('#comms/identity'))));
  }

  /* ── E: what a message lets you sign, in place ─────────────────────────────────────────────────────────────────
     A rental after RENT (renew, set power, end), the seller's LET <NAME> RENT on a guild-only offer, a person's
     ADD POWER / SEND / INVITE, a rank bought from a guild card. Every act signs through Shell.ticket over the
     conversation; nothing here navigates away. */
  const ES = {};
  const blockSecs = 5.28;
  /* One length of time for a rental, the cards' (hours and minutes), so a card and its ticket add up. */
  ES.lasts = blocks => (window.ChatCards && window.ChatCards.lasts ? window.ChatCards.lasts(blocks, blockSecs) : Number(blocks) > 0 ? K.span(Number(blocks) * blockSecs) : '—');
  /* An agreement's cost: capacity (mW) × blocks × rate (base units per mW per block), exact. */
  ES.cost = (terms, blocks) => { try { return window.EnergyMath ? BigInt(window.EnergyMath.cost(terms.capacity, blocks, terms.rate)) : BigInt(String(terms.capacity)) * BigInt(blocks) * BigInt(String(terms.rate)); } catch (e) { return null; } };
  ES.coin = (base, denom) => (base == null ? '—' : /^ualpha$/.test(String(denom || 'ualpha')) ? K.gramsWord(base) : String(base) + ' ' + K.up(String(denom || '')));
  ES.watts = text => { const m = /^\s*([\d.,]+)\s*(gw|mw|kw|w)?\s*$/i.exec(String(text || '')), n = m ? Number(m[1].replace(/,/g, '')) : NaN; return n > 0 ? Math.round(n * ({ gw: 1e12, mw: 1e9, kw: 1e6, w: 1e3 }[(m[2] || 'w').toLowerCase()])) : 0; };
  const unconfirmed = (r, done) => ({ message: r && r.state === 'unconfirmed' ? 'UNCONFIRMED · ' + (r.reason || '') : done });
  async function termsOr(title, id) { try { return await S.agreementTerms(id); } catch (e) { Shell.ticket({ title, rows: [], refused: say(e) }); return null; } }
  /* EXTEND: blocks added at the offer's rate, the new end — AgreementDurationIncrease. */
  ES.renew = async (id, a, max) => {
    const terms = await termsOr('EXTEND RENTAL ' + id, id); if (!terms) return false;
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
    return Shell.ticket({ title: 'EXTEND RENTAL ' + id, verb: 'EXTEND', w: 320,
      rows: [['RENTAL', id + ' · ' + K.watts(Number(terms.capacity)).textContent], ['ENDS NOW', 'IN ' + ES.lasts(a && a.blocks_remaining), 'warning'], ['ADD BLOCKS', field], ['ENDS AFTER', ends, 'primary'], ['COSTS', cost], max ? ['TERM LIMIT', limit] : null],
      sign: async () => {
        if (!(add > 0)) throw Error('Name the blocks to add.');
        return unconfirmed(await S.extendAgreement(terms, (BigInt(String(terms.end_block)) + BigInt(add)).toString(), () => true), 'EXTENDED');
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
  /* ── SEND: the one ticket for a send to one player, here and in the Console (window.ConsoleSendTicket) ──────
     From you (PlayerSend) or a treasury you may spend (VaultSend), each with what it holds (mcp_inventory,
     mcp_alpha_stores); the coin (Alpha, or another the source holds); the amount with its unit and quick amounts;
     what it leaves; who signs (the backend's preview); the plan on the commit, shut with its reason until the chain
     would take it. A send cannot be taken back: it keeps its ticket. */
  const SEND = { seq: 0 };
  const coinExp = c => (c.denom === 'ualpha' ? 6 : Number.isInteger(c.exponent) ? c.exponent : /^u/.test(c.denom || '') ? 6 : 0);
  /* Alpha is typed and said in grams: its unit after the field is "g"; its name in a title is ALPHA. */
  const coinUnit = c => (c.denom === 'ualpha' ? 'g' : K.up(c.display_name || c.guild_tag || c.denom || '—'));
  const coinName = c => (c.denom === 'ualpha' ? 'ALPHA' : coinUnit(c));
  const bigOf = v => { try { return v == null || v === '' ? null : BigInt(String(v).replace(/\.\d*$/, '')); } catch (e) { return null; } };
  /* "25" → 25000000n in a coin of exponent 6; null for anything that is not a plain positive amount of it. Alpha is
     typed in grams and may carry its unit ("1.5kg", "250mg"): read exactly by StructsUnits.parseGrams. */
  /* The unit a player typed, read without regard to case where that is unambiguous (G, KG, UG are g, kg, µg); only
     mg (milligram) and Mg (megagram) differ by case alone, so "MG" is asked about, never guessed. */
  const TYPED_UNIT = { g: 'g', kg: 'kg', ug: '\u00b5g', '\u00b5g': '\u00b5g', '\u03bcg': '\u00b5g', gg: 'Gg', tg: 'Tg', pg: 'Pg' };
  function typedGrams(text) {
    const m = /^([\d,]*\.?\d*)\s*([A-Za-z\u00b5\u03bc]+)$/.exec(String(text || '').trim());
    if (!m) return null;
    const u = m[2], unit = u === 'mg' || u === 'Mg' ? u : u.toLowerCase() === 'mg' ? '' : TYPED_UNIT[u.toLowerCase()];
    if (unit === '') return { why: 'MG IS mg (MILLIGRAMS) OR Mg (MEGAGRAMS): TYPE WHICH' }; /* (= MG_WHY, drawn by whyNode) */
    return unit ? { text: m[1] + unit } : { why: 'NOT AN AMOUNT' };
  }
  function baseOf(text, exp, c) {
    if (c && c.denom === 'ualpha' && window.StructsUnits && /[a-z\u00b5\u03bc]\s*$/i.test(String(text || '').trim())) { const t = typedGrams(text); if (!t || t.why) return null; const u = window.StructsUnits.parseGrams(t.text); return u != null && u > 0 ? BigInt(u) : null; }
    const m = /^(\d+)(?:\.(\d*))?$/.exec(String(text == null ? '' : text).trim().replace(/,/g, ''));
    if (!m || (m[2] || '').length > exp) return null;
    const n = BigInt(m[1]) * 10n ** BigInt(exp) + BigInt((m[2] || '').padEnd(exp, '0') || '0');
    return n > 0n && n <= BigInt(Number.MAX_SAFE_INTEGER) ? n : null;
  }
  /* Base units in whole coins, every digit kept: 25000000n → "25" (grouped: "2,418.5"). */
  function wholeOf(n, c, grouped) {
    const exp = coinExp(c), d = 10n ** BigInt(exp), frac = exp ? (n % d).toString().padStart(exp, '0').replace(/0+$/, '') : '';
    return (grouped ? (n / d).toLocaleString('en-US') : (n / d).toString()) + (frac ? '.' + frac : '');
  }
  /* A balance as a reading, not every digit: "1.25K TIDE" (Alpha's reading is K.grams'). */
  function coinRead(n, c) {
    const v = Number(n) / 10 ** coinExp(c), big = Math.abs(v) >= 1e6 ? [1e6, 'M'] : Math.abs(v) >= 1e3 ? [1e3, 'K'] : [1, ''];
    const t = Math.trunc((v / big[0]) * 100) / 100;
    return t.toLocaleString('en-US', { maximumFractionDigits: 2 }) + big[1] + ' ' + coinUnit(c);
  }
  /* "2,418.5g", "250mg", "2 TIDE": Alpha exactly, in grams. */
  const coinSaid = (n, c) => (c.denom === 'ualpha' ? K.gramsWord(n, { exact: true }) : wholeOf(n, c, true) + ' ' + coinUnit(c));
  /* What can be sent from: you, and every treasury one of your identities signs for. A read that failed leaves the
     balance unknown (—), never 0; the preview's own balance stands in for it once there is an amount. */
  async function sendSources(me, guild) {
    const [inv, stores] = await Promise.all([Promise.resolve().then(() => S.transferInventory(me)).catch(() => null), Promise.resolve().then(() => (S.transferStores ? S.transferStores() : null)).catch(() => null)]);
    const coin = a => ({ denom: a.denom, exponent: a.exponent, display_name: a.display_name, guild_tag: a.guild_tag, held: bigOf(a.amount_exact != null ? a.amount_exact : a.amount) });
    const alphaFirst = (list, alpha) => { const a = list.filter(c => c.denom === 'ualpha'), rest = list.filter(c => c.denom !== 'ualpha' && (c.held || 0n) > 0n); return (a.length ? a.slice(0, 1) : [{ denom: 'ualpha', held: alpha }]).concat(rest); };
    const assets = inv && Array.isArray(inv.assets) ? inv.assets.filter(a => a && a.denom && a.sendable && !a.retained) : null;
    const you = { key: 'you', act: 'send', label: 'YOU', coins: assets ? alphaFirst(assets.map(coin), 0n) : [{ denom: 'ualpha', held: null }] };
    const rows = stores && Array.isArray(stores.guilds) ? stores.guilds : null;
    const treasuries = rows
      ? rows.filter(g => g && /^0-\d{1,9}$/.test(g.guild_id || '') && g.signs_as).map(g => ({ key: g.guild_id, guild: g.guild_id, act: 'guild_send', own: g.guild_id === guild,
        label: K.up(g.name && g.name !== g.guild_id ? g.name : g.guild_id) + ' TREASURY', coins: alphaFirst(Array.isArray(g.assets) ? g.assets.filter(a => a && a.denom).map(coin) : [], bigOf(g.vault_ualpha)) }))
      : guild ? [{ key: guild, guild, act: 'guild_send', own: true, label: 'TREASURY', coins: [{ denom: 'ualpha', held: null }] }] : [];
    return [you].concat(treasuries.sort((a, b) => (b.own ? 1 : 0) - (a.own ? 1 : 0)));
  }
  ES.send = async (pid, name, given, from0, ctx) => {
    const alive = () => !ctx || typeof ctx.alive !== 'function' || ctx.alive();
    /* What opened it gets the keys back however the ticket closes (CANCEL, Escape, DONE), even when that control was
       drawn again meanwhile: found again by its place. */
    const opener = document.activeElement, openerAct = opener && opener.closest && opener.closest('[data-do]') && opener.dataset ? opener.dataset.act : '';
    const shown = K.up(nameOf([name, ((hub.refs.get(pid) || {}).card || {}).title].find(n => n && n !== pid) || pid, pid));
    /* TO in the window's colour for who they are: a rival red, a guild-mate teal, anyone else plain. */
    const stance = () => sideTone(pid);
    const toNode = () => { const t = css(K.tight(el1(shown, stance()), idText(pid) && shown !== pid ? K.L(pid, 'hint') : null), { gap: 'var(--spacing-sm)', justifyContent: 'flex-end' }); t.classList.add('ms-send-to'); t.dataset.stance = stance() || 'none'; return t; };
    let me, sources;
    try {
      const acct = await S.accountContext(); me = acct && acct.player_id;
      if (!PLAYER_ID.test(me || '')) throw Error('Account unavailable.');
      sources = await sendSources(me, /^0-\d{1,9}$/.test(acct.guild_id || '') ? acct.guild_id : null);
    } catch (e) { return alive() ? Shell.ticket({ title: 'SEND TO ' + shown, rows: [['TO', toNode()]], refused: say(e) }) : false; }
    if (!alive()) return false;
    let src = (from0 === 'treasury' && (sources.find(s => s.own) || sources[1])) || sources[0], coin = src.coins[0];
    let text = given == null ? '' : String(given).trim(), pv = null, pvKey = '', pvBalance = null, refusal = '', checking = false, turn = 0, timer = null;
    const n0 = ++SEND.seq;
    /* AMOUNT: the field, its unit after it (a chip each when the source holds more than one coin), the quick amounts. */
    /* (No placeholder: the pixel face draws a lone "0" like an icon box.) */
    const field = inp('Amount to send', '', text, v => { text = v; changed(); });
    field.classList.add('ms-send-field');
    /* What is typed is drawn as typed, in the reading face (1mg and 1Mg must not look alike). */
    field.field.classList.remove('sui-text-label'); field.field.classList.add('sui-text-tiny', 'ms-send-typed');
    /* The unit sits inside the field, at its end on the field's own rule: one framed field reads "25 … g". */
    const unit = K.el('span', 'ms-send-unit'), quick = K.chips(), line0 = K.tight(field);
    field.append(unit);
    line0.classList.add('ms-send-line'); quick.classList.add('ms-send-quick');
    const coins = K.el('span', 'ms-send-coins'), amountHead = K.tight(K.L('AMOUNT', 'hint'), K.sp(), coins); amountHead.classList.add('ms-send-amounthead');
    const amount = K.col(amountHead, line0, quick); amount.classList.add('ms-send-amount'); amount.dataset.lines = '4';
    const from = K.col(); from.classList.add('ms-send-from');
    /* M8 (real-app r1): FROM lists what can send — you, and each treasury holding something. The rest (founder contexts
       holding 0g: fourteen of them ran off the ticket) wait behind one "N EMPTY" line; a balance nobody could read
       (—) is not called empty. */
    const holds = s => s.key === 'you' || s.coins.some(c => c.held == null || c.held > 0n);
    let showEmpty = false;
    const shownSources = () => sources.filter(s => showEmpty || holds(s) || s === src);
    const fromBox = K.col(K.L('FROM', 'hint'), from); fromBox.classList.add('ms-send-frombox'); fromBox.dataset.lines = String(1 + 2 * shownSources().length + (shownSources().length < sources.length ? 1 : 0));
    /* CANNOT BE TAKEN BACK is one piece: it moves to the next line whole, never leaving BACK alone. */
    const arrives = K.L('AT ONCE, ', 'warning'); arrives.append(K.el('span', 'ms-nowrap', 'CANNOT BE TAKEN BACK'));
    const leaves = K.L('—'), signs = K.L('—', 'hint'), check = K.col(); check.classList.add('ms-send-check'); check.dataset.lines = '2';
    const heldOf = (s, c) => { const x = s.coins.find(k => k.denom === c.denom); return x ? { c: x, held: x.held } : { c, held: null, none: true }; };
    const mk = n => { const to = [{ player: pid, amount: Number(n) }]; return src.act === 'guild_send' ? { act: 'guild_send', args: { guild: src.guild, denom: coin.denom, to } } : { act: 'send', args: { from: me, denom: coin.denom, to } }; };
    const keyOf = m => m.act + ':' + (m.args.guild || m.args.from) + ':' + m.args.denom + ':' + m.args.to[0].amount;
    const heldNow = () => (coin.held != null ? coin.held : pvBalance);
    function state() {
      if (!text.trim()) return { n: null, why: 'NAME AN AMOUNT', quiet: true };
      const n = baseOf(text, coinExp(coin), coin), t = coin.denom === 'ualpha' && /[a-z\u00b5\u03bc]\s*$/i.test(text.trim()) ? typedGrams(text) : null;
      if (n == null) return { n: null, why: (t && t.why) || 'NOT AN AMOUNT' };
      const held = heldNow();
      if (held != null && n > held) return { n, why: src.key === 'you' ? 'MORE THAN YOU HOLD' : 'MORE THAN THE TREASURY HOLDS' };
      return { n, why: '' };
    }
    /* Why the commit is shut, in words; mg and Mg in the unit's own type, their case kept (the label face capitalises). */
    const MG_WHY = 'MG IS mg (MILLIGRAMS) OR Mg (MEGAGRAMS): TYPE WHICH';
    function whyNode(s) {
      if (s.why !== MG_WHY) return K.L(s.why, s.quiet ? 'hint' : 'warning');
      const u = t => K.el('small', 'sui-unit sx-g', t), l = K.L('', 'warning');
      l.append('MG IS ', u('mg'), ' (MILLIGRAMS) OR ', u('Mg'), ' (MEGAGRAMS): TYPE WHICH'); l.dataset.mg = '1';
      return l;
    }
    const plan = () => { const s = state(); if (s.why || s.n == null) return 'SEND'; const p = 'SEND ' + coinSaid(s.n, coin) + ' TO ' + shown; return p.length <= 28 ? p : 'SEND ' + coinSaid(s.n, coin); };
    const commit = () => { const t = field.closest ? field.closest('.sx-ticket') : null; return t ? [...t.querySelectorAll('a.sui-screen-btn.sui-mod-primary')].pop() || null : null; };
    function setText(v) { text = v; field.field.value = v; field.field.dispatchEvent(new Event('input', { bubbles: true })); try { field.field.focus({ preventScroll: true }); } catch (e) { field.field.focus(); } }
    function paintFrom() {
      const name = 'ms-send-from-' + n0;
      const list = shownSources(), hidden = sources.length - list.length;
      from.replaceChildren(...list.map(s => {
        /* What each source holds of the coin picked, as a reading ("211.76kg"; the exact figure is the amount field's and
           LEAVES'); one that holds none of it is shut and says NONE. */
        const h = heldOf(s, coin), w = K.radios(name, [[s.key, s.label, h.none ? { disabled: true } : null]], src.key, () => { src = s; coin = heldOf(s, coin).c; changed(true); })[0], lab = w.querySelector('label');
        const bal = h.none ? K.L('NONE', 'hint') : h.held == null ? K.L('—', 'hint') : h.c.denom === 'ualpha' ? K.grams(h.held, null) : K.L(coinRead(h.held, h.c));
        bal.classList.add('ms-send-bal');
        lab.replaceChildren(K.el('span', 'ms-send-src', s.label), bal);
        lab.setAttribute('aria-label', s.label + ', holds ' + (h.none ? 'none of it' : h.held == null ? 'unknown' : coinSaid(h.held, h.c)));
        if (!h.none && h.held != null) lab.title = s.label + ' · ' + coinSaid(h.held, h.c);
        w.dataset.from = s.key;
        return w;
      }), ...(hidden > 0 ? [(l => { l.dataset.empty = String(hidden); l.classList.add('ms-send-empty'); return l; })(K.link(hidden + ' EMPTY', () => { showEmpty = true; paintFrom(); fitTicket(); }))] : []));
    }
    function paint() {
      const s = state(), held = heldNow();
      /* The unit: the coin's mark, or a chip for each coin the source holds. */
      /* The unit after the field (g, or the coin's own name); the coins the source holds as named chips over it
         (ALPHA · TIDE): a pick keeps the figure typed and checks it again in that coin. */
      unit.replaceChildren(coin.denom === 'ualpha' ? gUnit('primary') : (l => { l.classList.add('ms-send-coinunit'); return l; })(K.L(coinUnit(coin), 'primary')));
      /* A typed amount that carries its own unit ("1.5kg") is not followed by a second one. */
      unit.hidden = coin.denom === 'ualpha' && /[a-z\u00b5\u03bc]\s*$/i.test(text.trim());
      coins.replaceChildren(...(src.coins.length > 1 ? [K.chips(...src.coins.map(c => { const k = K.chip(coinName(c), c.denom === coin.denom, () => { if (c.denom === coin.denom) return; coin = c; /* the figure typed stays: checked again in the new coin */ changed(true); /* the keys stay on the chip picked */ const again = coins.querySelector('[data-coin="' + c.denom + '"]'); if (again) again.focus(); }); k.dataset.coin = c.denom; return k; }))] : []));
      const one = 10n ** BigInt(coinExp(coin)), qs = (coin.denom === 'ualpha' ? [[10n * one, '10g'], [100n * one, '100g'], [1000n * one, '1kg']] : [[10n * one, '10'], [100n * one, '100'], [1000n * one, '1K']]).filter(([q]) => held == null || q <= held);
      if (held != null && held > 0n) qs.push([held, 'MAX']);
      quick.replaceChildren(...qs.map(([q, l]) => { const c = K.chip(l, s.n != null && s.n === q, () => setText(wholeOf(q, coin, true))); c.dataset.quick = l; c.setAttribute('aria-label', l === 'MAX' ? 'All of it, ' + coinSaid(q, coin) : coinSaid(q, coin)); return c; }));
      quick.hidden = !qs.length;
      const rows = field.closest ? field.closest('.sx-ticket-rows') : null, tag = rows && rows.querySelector('.sui-section-tag');
      if (tag) { tag.replaceChildren(pp(pid, null, 16), K.el('span', null, 'SEND ' + coinName(coin) + ' TO ' + shown)); tag.classList.add('ms-send-tag'); }
      /* LEAVES: what the source holds once this is sent. */
      const after = held != null && s.n != null && !s.why ? held - s.n : null;
      /* Emptying the source is our own trouble (yellow), as is a figure over what it holds. */
      const empty = after != null && after === 0n;
      leaves.classList.toggle('sui-text-warning', !!(s.why && s.n != null) || empty); leaves.classList.toggle('sui-text-primary', !(s.why && s.n != null) && after != null && !empty);
      leaves.replaceChildren(s.why && s.n != null ? s.why : held == null ? '—' : coinSaid(after != null ? after : held, coin));
      const go = commit();
      if (go) { go.classList.add('ms-send-go'); K.disable(go, !!s.why || !pv || !!refusal); const p = plan(); if (go.textContent !== p) go.replaceChildren(K.el('span', 'ms-send-plan', p)); }
      /* (A figure over what the source holds is said once, on LEAVES.) */
      check.replaceChildren(...(refusal ? [K.alert(K.up(refusal), 'destructive')] : s.why ? (s.n != null ? [] : [whyNode(s)]) : []));
      /* SIGNS AS keeps its own row from the start (the ticket is sized once): who signs once checked, — until then. */
      signs.textContent = pv ? K.up((pv.signs_as && pv.signs_as.words) || 'YOU') : checking ? 'CHECKING' : '—';
      signs.classList.toggle('sui-text-hint', !pv);
      /* (Its row always stands, so nothing under it moves when the signer answers: — until there is an amount.) */
      if (signs.parentElement) signs.parentElement.style.display = '';
      if (!pv && !s.why) signs.textContent = 'CHECKING';
      fitTicket();
    }
    /* The ticket holds every row without a scroll of its own: when a row grows (who signs, a refusal), the ticket
       grows with it, up to the window (Shell.ticket sizes it once, from its rows as first drawn). */
    function fitTicket() {
      setTimeout(() => {
        const rows = field.closest ? field.closest('.sx-ticket-rows') : null, body = rows && rows.querySelector(':scope > .sui-data-card-body'), wrap = rows && rows.closest('.sx-float'), root = document.getElementById('sx-root');
        if (!body || !wrap || !root) return;
        const short = body.scrollHeight - body.clientHeight;
        if (!(short > 0)) return;
        const rootH = root.clientHeight || 525, h = Math.min(rootH - 8, (parseFloat(wrap.style.height) || wrap.offsetHeight) + short + 2);
        wrap.style.height = h + 'px'; wrap.style.top = Math.max(4, (rootH - h) / 2) + 'px';
      }, 0);
    }
    async function preview() {
      clearTimeout(timer);
      const s = state();
      if (s.why || s.n == null) { checking = false; return void paint(); }
      const m = mk(s.n), mine = ++turn;
      checking = true; paint();
      let p = null, err = null;
      try { p = await S.previewTransfer(m.act, m.args); } catch (e) { err = e; }
      if (mine !== turn) return;
      checking = false;
      if (p && Number.isFinite(Number(p.balance)) && p.balance !== null) pvBalance = bigOf(Math.round(Number(p.balance)));
      if (err || !p) refusal = say(err || 'Not checked.');
      else if (p.refusal || p.none_held) refusal = (p.refusal && p.refusal.words) || (p.none_held && p.none_held.words) || 'NO HELD KEY CAN SIGN THIS';
      else { pv = p; pvKey = keyOf(m); }
      paint();
    }
    /* While the new figure is checked, the last answer stands (who signs, the commit open): no flicker per keystroke.
       A new source or coin starts over; sign() checks the figure again whenever it is not the one checked. */
    function changed(now) {
      clearTimeout(timer); if (now) pv = null; refusal = ''; turn++; checking = false;
      if (now) paintFrom();
      paint();
      if (!state().why) timer = setTimeout(preview, now ? 0 : 200);
    }
    paintFrom(); paint();
    if (text) setTimeout(preview, 0);
    setTimeout(paint, 0);
    const signed = await Shell.ticket({
      title: 'SEND ' + coinName(coin) + ' TO ' + shown, verb: 'SEND', w: 360, label: 'Send to ' + shown,
      rows: [amount, fromBox, ['LEAVES', leaves], ['TO', toNode()], ['SIGNS\u00a0AS', signs], ['ARRIVES', arrives, 'warning'], check],
      sign: async () => {
        clearTimeout(timer);
        const s = state();
        if (s.why || s.n == null) throw Error(s.why || 'Name the amount to send.');
        const m = mk(s.n);
        if (!pv || pvKey !== keyOf(m)) await preview();
        if (!pv || pvKey !== keyOf(m)) throw Error(refusal || 'The send was not checked.');
        const r = await S.sendTransfer({ act: m.act, args: m.args, preview: pv, operator: me }, alive);
        if (!r || r.ok !== true) throw Error((r && r.refusal && r.refusal.words) || 'Not confirmed.');
        return { message: (r.result && r.result.words) || 'SENT ' + coinSaid(s.n, coin) };
      },
    });
    clearTimeout(timer); turn = -1;
    if (openerAct) setTimeout(() => { const b = document.querySelector('[data-do="' + pid + '"] [data-act="' + openerAct + '"]'); if (b && b.focus) { try { b.focus({ preventScroll: true }); } catch (e) { b.focus(); } } }, 0);
    if (signed && ctx && typeof ctx.refresh === 'function' && alive()) ctx.refresh();
    return signed;
  };
  /* Any page opens the same ticket over itself (a player's page, a member's row, ⌘K Send): ConsoleSendTicket('1-61', 'Tern'). */
  window.ConsoleSendTicket = (to, name, ctx) => (PLAYER_ID.test(String(to || '')) ? ES.send(String(to), name || null, null, null, ctx || null) : Promise.resolve(false));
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
  /* ASK THE GUILD FOR POWER (/power): the Energy room's ask ticket (room-energy.js askGuild), on the same reads —
     mcp_power_ask_preview, then mcp_power_ask_send. A message to the guild's room, not a chain act. mw: what was typed. */
  ES.askPower = async mw0 => {
    let pv;
    try { pv = await S.powerAskPreview(); } catch (e) { return Shell.ticket({ title: 'ASK THE GUILD FOR POWER', rows: [], refused: say(e) }); }
    const guild = K.up(pv.guild_name || pv.guild_id || 'THE GUILD'), name = K.up(pv.name || pv.player_id || '—'), known = v => v != null && Number.isFinite(Number(v));
    const ws = v => K.watts(Number(v)).textContent;
    const start = mw0 > 0 ? mw0 : known(pv.short_mw) && pv.short_mw > 0 ? pv.short_mw : 10e6;
    let mw = Math.max(1000, Math.ceil(start / 1000) * 1000);
    const asks = K.L(''), lands = K.L('', 'primary');
    const show = () => { asks.textContent = ws(mw); lands.textContent = 'ADD POWER · ' + name + ' ' + ws(mw); };
    const f = inp('Power asked for, in watts', '', String(Math.round(mw / 1000)), v => { mw = Math.max(0, Math.round(Number(String(v).replace(/,/g, '')) || 0)) * 1000; show(); });
    css(f, { width: '84px', flex: 'none' });
    show();
    const open = pv.open || null;
    return Shell.ticket({
      title: 'ASK ' + guild + ' FOR POWER', verb: open ? 'ASK AGAIN' : 'SEND', w: 400,
      rows: [['FROM', name + (known(pv.rank) ? ' · RANK ' + pv.rank : '')], ['ASKS · WATTS', K.tight(f, asks)],
        ['YOU ARE ON', pv.substation_id ? 'STATION ' + pv.substation_id + (known(pv.share_mw) ? ' · ' + ws(pv.share_mw) + ' EACH' : '') : '—', Number(pv.short_mw) > 0 ? 'warning' : null],
        Number(pv.short_mw) > 0 ? ['SHORT BY', ws(pv.short_mw), 'warning'] : null, ['LANDS AS', lands, 'primary'],
        ['POSTS IN', K.up(pv.room_name || pv.room_id || '—')], open ? ['ASKED', K.ago(open.at_ms) + ' AGO · ' + ws(open.need_mw), 'warning'] : null, ['COSTS YOU', 'NOTHING · NOT A CHAIN ACT']].filter(Boolean),
      sign: async () => {
        if (!(mw >= 1000)) throw Error('Name the power to ask for.');
        const r = await S.powerAsk(mw);
        if (!r || r.ok !== true) throw Error((r && r.error) || 'Not sent.');
        return { message: 'ASKED ' + guild + ' · ' + ws(mw) };
      },
    });
  };
  /* KICK a member from your guild (M10): the guild's own remove act, previewed then signed — GuildMembershipKick, the
     same terminal_guild_admin act the Guild room's roster signs. */
  ES.guildKick = async (pid, name, gid) => {
    let ctx, pv;
    const title = 'REMOVE ' + K.up(name || pid) + ' FROM THE GUILD';
    try { ctx = await S.accountContext(); if (!ctx || ctx.guild_id !== gid) throw Error('You are no longer in that guild.'); pv = await S.guildPreview(gid, 'kick', { player: pid }); } catch (e) { return Shell.ticket({ title, rows: [], refused: say(e) }); }
    const as = (pv && pv.signed_as) || {};
    const rows = [['WHO', K.up(name || pid) + (name && name !== pid ? ' · ' + pid : '')], ['FROM', K.up((hub.me && hub.me.guild_name) || ctx.guild_name || gid)], ['PLANETS', 'STAY THEIRS'], ['AS', as.player_id || ctx.player_id], ['COST', 'NONE']];
    if (!pv || pv.ok !== true) return Shell.ticket({ title, rows, refused: ((pv && pv.problems) || []).join('; ') || 'Refused.' });
    return Shell.ticket({ title, rows, verb: 'REMOVE', tone: 'destructive', note: (pv.warnings || []).join(' · ') || null,
      sign: async () => { const r = await S.guildApply({ guildId: gid, operator: ctx.player_id, action: 'kick', args: { player: pid }, preview: pv }); menuMemo.delete('roster:' + gid); return { message: r && r.tx && r.tx !== '(pending)' ? 'REMOVED · ' + String(r.tx).slice(0, 12) : 'REMOVED' }; } });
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
  /* A person's acts: ONE stack of full-width screen buttons, each its icon and its plan. ADD POWER leads (primary)
     when the reading above says they are short of it; then SEND ALPHA; INVITE when they serve outside your guild (never
     a rival); CHALLENGE (a battle in the simulator); GAME PROFILE (their one page). */
  function personDo(pid, name, card) {
    if (!PLAYER_ID.test(pid || '') || pid === mineId()) return null;
    const short = ((card && card.rows) || []).some(r => r && /short of power/i.test(String(r.state || '')));
    const acts = K.col(), status = K.col(), said = K.up(nameOf(name || pid, pid));
    acts.classList.add('ms-acts');
    const run = f => () => Promise.resolve().then(f).catch(e => fill(status, K.failed(e)));
    const act = (key, icon, words, mod, f, label) => {
      const b = K.btn('', mod, run(f));
      b.classList.add('ms-act'); b.dataset.act = key; b.setAttribute('aria-label', label); b.title = label;
      put(b, icon, K.el('span', 'ms-act-words', words));
      return b;
    };
    /* By stance: toward a rival the lead is CHALLENGE (a gift of Alpha is never a rival's first act); SEND ALPHA follows. */
    const them = rival(pid);
    const challenge = act('challenge', K.ic('smart-weapon', 'sm'), 'CHALLENGE', them ? 'primary' : 'secondary', () => S.challengePlayer(pid), 'Challenge ' + said + ' in the simulator');
    const send = act('send', K.ic('send-alpha', 'sm'), 'SEND ALPHA', short || them ? 'secondary' : 'primary', () => ES.send(pid, name), 'Send Alpha to ' + said);
    const profile = act('profile', K.ic('link-out', 'sm'), 'GAME PROFILE', 'secondary', () => Shell.dossier(pid), 'Open ' + said + '\'s game profile');
    /* One fixed order (SEND ALPHA, INVITE, CHALLENGE, GAME PROFILE) under a contextual first act (ADD POWER while they
       are short of power); the relationship decides only which act is primary. */
    put(acts, short && !them ? act('add-power', K.sic('energy'), 'ADD POWER', 'primary', () => ES.addPower(pid, name), 'Add power for ' + said) : null, send, challenge, profile);
    /* INVITE when they are in no guild of yours (read once), before CHALLENGE. */
    if (!them) Promise.all([S.accountContext(), S.playerProfile(pid)]).then(([ctx, prof]) => {
      const p = (prof && ((prof.entity && prof.entity.Player) || prof.player)) || {};
      if (!challenge.parentNode) return;
      if (ctx && /^0-\d{1,9}$/.test(ctx.guild_id || '') && p.guildId !== ctx.guild_id) acts.insertBefore(act('invite', K.ic('guild', 'sm'), 'INVITE', 'secondary', () => ES.invite(pid, name), 'Invite ' + said + ' to your guild'), challenge);
    }).catch(() => { /* no invite offered */ });
    const sec = K.sec('ACTIONS', acts, status);
    sec.dataset.do = pid; sec.classList.add('ms-do');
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
    const box = css(K.col(), { flex: '1', minHeight: '0', gap: WINDOW ? '0' : 'var(--spacing-sm)', alignSelf: 'stretch' });
    const top = K.col(), list = css(K.col(), { flex: '1', minHeight: '0', overflowY: 'auto', overflowX: 'hidden' }), under = K.col(); list.classList.add('sx-scroll-y', 'ms-log'); under.classList.add('ms-typing'); under.setAttribute('aria-live', 'polite');
    list.setAttribute('role', 'log'); list.setAttribute('aria-label', 'Messages');
    /* M7 (real-app r1): opening a room lands on its newest message and STAYS there while the rows below the first
       scroll grow (a card fitted, art loaded, a face read): the log is held at its foot as anything in it resizes,
       until the reader scrolls up; scrolling back down holds it again. Never while reading around one message. */
    /* E1 (chat r3): #ORBITAL HYDRO opened at its top. The log's own scroll events cleared `pinned` even when the app had
       moved it (a card fitting in the same frame as the jump to the foot left it short of the foot when the event fired),
       and every redraw after that emptied the log, which puts a scroller back at its top, and never put it back. Now only
       the reader's own hand (wheel, touch, a press on the log or its scrollbar) unpins it, and a redraw keeps the line
       that was in view. A room with unread opens on its NEW line when that line is above the last screen (`landing`). */
    let pinned = true, landing = null, handAt = 0;
    const atFoot = () => list.scrollHeight - list.scrollTop - list.clientHeight < 24;
    const hand = () => { handAt = Date.now(); };
    for (const ev of ['wheel', 'touchmove', 'pointerdown', 'keydown']) list.addEventListener(ev, hand, { passive: true });
    list.addEventListener('scroll', () => {
      if (atFoot()) { pinned = true; landing = null; return; }
      /* Moved by the reader: unpinned (and no longer held on the NEW line). Moved by the app: held where it was put. */
      if (Date.now() - handAt < 1500) { pinned = false; landing = null; }
    }, { passive: true });
    /* The NEW line near the top of the log; a NEW line already on the last screen lands on the foot instead. */
    const placeNew = () => {
      const dv = list.querySelector('[data-new]');
      if (!dv) { landing = null; return false; }
      const top = Math.max(0, list.scrollTop + dv.getBoundingClientRect().top - list.getBoundingClientRect().top - 8), max = list.scrollHeight - list.clientHeight;
      if (top >= max - 1) { landing = null; list.scrollTop = list.scrollHeight; return true; }
      list.scrollTop = top;
      return true;
    };
    const hold = () => { if (at || !alive()) return; if (landing) { placeNew(); return; } if (pinned && !atFoot()) list.scrollTop = list.scrollHeight; };
    const grow = typeof ResizeObserver === 'function' ? new ResizeObserver(hold) : null;
    /* (And on timers: a window the system has hidden or paused delivers no resize notice, while its cards still fit
       themselves on timers of their own.) */
    let holdTimers = [];
    const watchRows = () => { for (const t of holdTimers) clearTimeout(t); holdTimers = [80, 300, 900, 2000].map(ms => setTimeout(hold, ms)); if (!grow) return; grow.disconnect(); grow.observe(list); for (const c of list.children) grow.observe(c); };
    const comp = composer({
      onPaid: (to, said) => offer({ key: 'send:' + to.id + ':' + said, kind: 'send', parts: [[hub.selfName || speaker().name || 'YOU', 'n', 'primary'], ['SENT', 'v'], [to.name, 'o', sideTone(to.id)], [said, 'o']], text: 'sent ' + to.name + ' ' + said }),
      small: compact, noAs: !!o.noAs, ph: o.thread ? 'REPLY' : compact ? 'MESSAGE' : 'MESSAGE · # ATTACH · /HELP', off: !!t.unavailable,
      commands: o.thread ? null : commandList, onSend: submit, onSpeakAs: o.onSpeakAs, nav,
      /* E: the one person a direct conversation goes to (an amount of Alpha is sent to them), and whether a treasury may be spent from. */
      payTo: () => { const pid = room && room.section === 'direct' && PLAYER_ID.test(room.player_id || '') ? room.player_id : PLAYER_ID.test(t.playerId || '') ? t.playerId : null; return pid && pid !== mineId() ? { id: pid, name: nameOf(((hub.refs.get(pid) || {}).card || {}).title || (room && room.name) || pid, pid) } : null; },
      treasury: () => !!(hub.me && /^0-\d{1,9}$/.test(hub.me.guild_id || '')),
      /* Names from the room, and after a command that takes a player every player name known here. */
      complete: before => { const x = commandOf(String(before || '').split(/\s+/)[0]), who = x && /PLAYER/.test(x.arg) && String(before).trim().split(/\s+/).length === 1;
        return [...new Set((who ? [...playerNames.values()] : []).concat(msgs.map(m => m.sender_name).filter(Boolean), who ? [] : msgs.flatMap(m => idsIn(m.body))))]; },
      named: () => [...new Set(msgs.slice(-40).flatMap(m => idsIn(m.body)).reverse())],
      onEscape: () => { if (reply || editing) { reply = editing = null; comp.setChip(); return true; } return false; },
      onRefs: (ids, why) => { if (o.thread || !ready) return; const c = carried(), own = ownObject(); if (why === 'sent') hub.carry = null; else carry(ids.concat(c && own && c.ids.includes(own) ? [own] : [])); routes(); },
    });
    /* B1: SHARE — a result of yours the room has not seen (your raid that finished in the last hour), one quiet strip
       above the line (never inside it): ChatCards draws it and says which result; SHARE posts its card, the close door
       dismisses that result on this device. */
    const shareSlot = K.col(); shareSlot.classList.add('ms-share');
    /* TELL #ROOM (owner, 2026-12-21): after a game act, the play line it would post — drawn as it will land — waits in
       the share slot above the line. Nothing posts unless TELL is pressed (it posts an emote under your name, which
       every client reads as "* NAME claimed Saltmarsh · counter-raid"); ✕ lets it go. */
    let tellOffer = null;
    /* Play lines the window hands in from what the app knows (a raid's start, a rally's answers): drawn among the
       messages by their time, never posted. */
    let plays = [];
    put(box, top, list, shareSlot, under, comp.node);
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

    /* (The same note again replaces the last one rather than stacking a twin under it.) */
    /* (A refusal said to you plays the game's denied cue.) */
    function note(text) { if (WINDOW) cue('ui.denied'); const last = notes[notes.length - 1]; if (last && !last.help && last.body === text) last.ts = Date.now(); else notes.push({ local: 'note', event_id: '~n' + (++lseq), body: text, ts: Date.now() }); draw(); }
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
      /* A raid on a planet of YOURS: the defender's acts (power off several, power on, guard) are the Raids page's
         RESPOND. A guild-mate's raided planet has none here: you power and guard only your own structs, and a planet
         holds one visiting fleet (the raider's). */
      if (bad && owner && owner === mineId()) { const r = K.btn('RESPOND', 'primary', () => nav('#armada/raids/planet/' + enc(id))); r.dataset.respond = id; r.style.alignSelf = 'stretch'; put(b, r); }
      if (card.kind === 'fleet') put(b, line(K.L(card.away ? 'AWAY' : 'ON STATION', 'hint'), K.L(K.up(K.placeText(card.location || '')), 'hint'), K.sp(), K.link('VIEW', () => Shell.map(card.id))));
      put(top, b);
    }

    /* What a message carries and the objects it names are drawn by ChatCards (chat-cards.js): the CHIP, opened in
       place into the CARD. It reads the conversation through this. */
    const cards = window.ChatCards.context({
      alive, nav, guild, room: () => room, joined, thread: !!o.thread, own: () => ownObject(), msgs: () => msgs,
      me: mineId, account: () => hub.me, ref: id => hub.refs.get(id) || null, refsFor, store: (id, card) => { hub.refs.set(id, { card, at: Date.now() }); if (card && card.kind === 'player') learn(id, card.pfp_attrs); },
      nameOf, idText, masked, hidden: () => hide.on, pp, whoOf, personName: pid => { const n = playerNames.get(pid) || (((hub.refs.get(pid) || {}).card || {}).title) || ''; return n && n !== pid ? n : ''; }, presence: presenceOf, refTitle, fleetSaid, guildOf, reading,
      faceOf: name => { const pid = hide.byName.get(String(name || '').toLowerCase()); return pid ? { pid, attrs: faces.get(pid) || null } : null; },
      es: ES, ping: (kind, id) => openPing(kind, id), tell: o => offer(o), seeRally: m => (window.MessagesWindow && window.MessagesWindow.seeRally ? window.MessagesWindow.seeRally(m.event_id, m.room_id) : null), roomName: () => (room ? roomName(room) : ''), playLine, hhmm,
      directTo: () => (room && room.section === 'direct' && PLAYER_ID.test(room.player_id || '') ? room.player_id : PLAYER_ID.test(t.playerId || '') ? t.playerId : null),
    });

    function reactions(m) {
      if (m.local || !String(m.event_id).startsWith('$')) return null;
      const rs = m.reactions || [];
      if (!rs.length && picking !== m.event_id) return null;
      const row = css(K.el('div'), { display: 'flex', flexWrap: 'wrap', gap: 'var(--spacing-xs)', marginTop: '2px' });
      const chip = (key, n, on) => {
        const c = K.el('a', 'rx' + (on ? ' sx-on' : '')); c.href = '#'; c.setAttribute('role', 'button');
        c.setAttribute('aria-label', 'React ' + key + (n ? ', ' + n : '')); c.setAttribute('aria-pressed', String(!!on));
        put(c, reactionLabel(key)); if (n) put(c, K.L(String(n))); c.title = K.up(String(key || '').replace(/^:|:$/g, '')) + (n ? ' · ' + n : '');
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
      const slot = K.col(), show = K.link('SHOW', async () => {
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
      /* E2: what it is, never the file's raw name: IMAGE · GIF (the kind from the file's extension), then SHOW. */
      const said = 'IMAGE' + (imageKind(m.body) ? ' \u00b7 ' + imageKind(m.body) : '');
      show.setAttribute('aria-label', 'Show the image from ' + (whoOf(m) || 'a player'));
      const l = line(K.ic('detected', 'sm', 'text-hint'), K.L(said, 'hint'), show); l.classList.add('ms-image'); l.dataset.image = imageKind(m.body) || 'image';
      put(slot, l);
      return slot;
    }

    /* What rides with a message, in the order a chat reads it: what it answers (above its words), then under them its
       image, its chips and cards, its reactions, its replies, its state, the open menu. → { quote, out } (wide = cards). */
    function extras(m, wide) {
      const out = [];
      let quote = null;
      if (m.reply_to && (m.reply_sender || m.reply_excerpt)) {
        const q = K.el('div', 'el ms-quote'); css(q, { borderLeft: '2px solid var(--border)', paddingLeft: 'var(--spacing-sm)' });
        const tx = K.el('span', 'sui-text-tiny', ' ' + K.gramsIn(m.reply_excerpt || '', { exact: true })); tx.style.color = 'var(--text-hint)';
        put(q, K.L(K.up(m.reply_sender ? nameOf(m.reply_sender) : ''), 'hint'), tx); q.title = (m.reply_sender ? K.up(nameOf(m.reply_sender)) + ' ' : '') + (m.reply_excerpt || ''); quote = q;
      }
      if (m.mxc) out.push(media(m));
      if (m.ping) wide.push(cards.ping(m));
      if (m.work && m.work.kind === 'offer' && room) wide.push(cards.work(m));
      if (m.sim && room) wide.push(cards.sim(m));
      if (m.power_ask && m.power_ask.kind === 'ask' && room) wide.push(cards.ask(m)); // G1
      if (m.invite && m.invite.kind === 'offer' && room) wide.push(window.GuildInvites.offer(m.event_id, { alive, guild: m.invite.guild, answers: msgs.filter(x => x.invite && x.invite.offer === m.event_id).length }));
      /* The objects it names, one row each (ChatCards.chips): a message that is only ids draws every id, as its chip or
         as what is known of it (NOT FOUND · READING · NO DETAIL), never as a bare id in prose; words with ids in them
         unfurl each NEW object, three at most, none already on screen. Machine lines never unfurl. */
      if (cards.chips) wide.push(...cards.chips(m));
      else for (const id of cards.unfurl(m)) { const ref = hub.refs.get(id); if (ref && ref.card) wide.push(cards.unit(ref.card, ref.at, m.event_id)); }
      const rx = reactions(m); if (rx) out.push(rx);
      if (m.replies) out.push(line(K.link(m.replies.n + (m.replies.n === 1 ? ' REPLY' : ' REPLIES'), () => o.onThread && o.onThread(m)), K.L('LAST ' + hhmm(m.replies.last), 'hint')));
      if (m.local === 'echo' && m.state === 'sending') out.push(line(K.ic('in-progress', 'sm', 'text-warning'), K.L('WAITING TO SEND', 'warning')));
      if (m.local === 'echo' && m.state === 'failed') out.push(line(K.ic('alert', 'sm', 'accent-destructive'), el1('NOT SENT · ' + K.up(m.error).slice(0, 60), 'destructive'), K.sp(), K.link('RETRY', () => deliver(m)), K.link('DELETE', () => { msgs = msgs.filter(x => x !== m); draw(); }, 'destructive')));
      if (m.refusal) out.push(line(K.ic('alert', 'sm', 'accent-destructive'), el1(K.up(m.refusal).slice(0, 80), 'destructive')));
      if (opened === m.event_id) out.push(actions(m));
      return { quote, out };
    }
    /* The message's acts as a small bar at its top right, shown while the pointer or the keyboard is on the message
       (Discord's hover bar): react, reply, and the menu that holds the rest (thread, pin, edit, delete). It sits in a
       margin every message keeps free at its right, so showing it never moves or covers a word. */
    function tools(m) {
      if (m.local || !String(m.event_id).startsWith('$') || !room) return null;
      const bar = K.el('div', 'ms-tools'), on = opened === m.event_id || picking === m.event_id;
      if (on) bar.classList.add('ms-on');
      const btn = (icon, label, act, cls) => { const b = iconBtn(icon, label, act); b.classList.add('ms-tool'); if (cls) b.classList.add(cls); b.title = label; return b; };
      if (joined() && !(m.reactions || []).length) put(bar, btn('add', 'Add a reaction', () => { picking = picking === m.event_id ? null : m.event_id; opened = null; draw(); }));
      if (joined()) put(bar, btn('arrow', 'Reply to ' + whoOf(m), () => { reply = m; editing = null; opened = null; comp.setChip('REPLY TO', whoOf(m), clean(m.body), () => { reply = null; comp.setChip(); }); draw(); comp.field.focus(); }, 'ms-tool-reply'));
      const menu = btn('menu', 'Actions for the message from ' + whoOf(m), () => { opened = opened === m.event_id ? null : m.event_id; draw(); });
      menu.setAttribute('aria-expanded', String(opened === m.event_id));
      put(bar, menu);
      return bar;
    }
    /* An author in the one side rule (sideOf): a rival red, a guild-mate teal, anyone else plain (you are YOU, in the
       accent). Before their card is read, the guild tag the message carries says whether they are ours. */
    function authorTone(m, pid) {
      return sideTone(pid);
    }
    /* Feedback (design language): a line that lands after the room was first drawn fades in (200 ms); one that names you
       plays the game's chime. The first drawing of a room never animates. */
    const drew = new Set(), openedAt = Date.now();
    let primed = false;
    function drawOne(m, prev) {
      const n = drawMsg(m, prev); n.dataset.event = m.event_id;
      const id = m.event_id;
      if (id && !drew.has(id)) {
        drew.add(id);
        if (primed && WINDOW) { n.classList.add('ms-new'); if (n.dataset.named === '1') cue('alert.chime'); }
      }
      return n;
    }
    function drawMsg(m, prev) {
      if (m.local === 'play') return playLine(m.play, m.parts, m.verb ? m.verb() : null);
      /* (C · Focus) An emote — /me, and what TELL #ROOM posts — is a play line under its author's name. */
      if (WINDOW && m.kind === 'emote' && !m.gone && m.local !== 'echo') {
        const pid0 = m.player_id || pidOf(m.sender), said0 = String(m.body || '').trim();
        const l = playLine(emoteKind(said0), [[m.self ? (hub.selfName || speaker().name || 'YOU') : whoOf(m), 'n', m.self ? 'primary' : sideTone(pid0)], [said0, 'v'], [hhmm(m.ts), 't']]);
        l.dataset.event = m.event_id; l.title = when(m.ts) === hhmm(m.ts) ? hhmm(m.ts) : when(m.ts) + ' · ' + hhmm(m.ts);
        return l;
      }
      /* (C · Focus) One power path: an ask for power is a play line with ADD; an answered one says who covered whom. */
      if (WINDOW && room && m.power_ask && m.power_ask.kind === 'ask' && !m.gone && cards.askLine) return cards.askLine(m);
      if (WINDOW && m.power_ask && m.power_ask.kind === 'done' && !m.gone) {
        const asked = msgs.find(x => x.event_id === m.power_ask.ask), mw = asked && asked.power_ask ? Number(asked.power_ask.short_mw) > 0 ? asked.power_ask.short_mw : asked.power_ask.need_mw : 0;
        return playLine('covered', [[whoOf(m), 'n', m.self ? 'primary' : sideTone(m.player_id || pidOf(m.sender))], ['COVERED', 'v'], [asked ? whoOf(asked) : personSaid(m.power_ask.player), 'o'], [mw ? '\u00b7 ' + K.watts(Number(mw)).textContent : '', 't'], [hhmm(m.ts), 't']]);
      }
      if (m.local === 'note') {
        const b = K.el('div', 'bx sx-quiet'); css(b, { borderStyle: 'dashed', padding: 'var(--spacing-xs) var(--spacing-sm)', alignSelf: 'stretch' });
        if (m.help) {
          /* /help: every command that works here, grouped as the palette groups them; pressing one puts it on the line. */
          b.classList.add('ms-help'); b.dataset.help = '1';
          const close = iconBtn('close', 'Close the command list', () => { notes.splice(notes.indexOf(m), 1); draw(); }); close.classList.add('ms-help-close');
          const list = K.el('div', 'ms-help-list'); list.setAttribute('role', 'list');
          if (WINDOW) { const keysHead = K.L('KEYS', 'hint'); keysHead.classList.add('ms-cmd-group'); const keyRow = (k, say0) => { const r0 = K.el('div', 'ms-cmd ms-key'); const kk = K.el('span', 'ms-cmd-key'); put(kk, K.L(k)); put(r0, kk, K.el('span', 'sui-text-tiny sx-body-text ms-cmd-say', say0)); return r0; };
            list.ms_keys = [keysHead, keyRow('\u2318K', 'Find a room or a person'), keyRow('ESC', 'Close what is open'), keyRow('ALT \u2191 / \u2193', 'The room above / below'), keyRow('ALT SHIFT \u2193', 'The next room with unread')]; }
          put(list, ...commandRows(commandList(), { role: 'button', idp: 'h' + m.event_id.slice(2) + '-', pick: x => { comp.field.value = x.c + (x.arg ? ' ' : ''); comp.field.dispatchEvent(new Event('input', { bubbles: true })); comp.field.focus(); } }));
          if (list.ms_keys) put(list, ...list.ms_keys);
          put(b, css(K.tight(K.L('ONLY YOU SEE THIS', 'hint'), K.sp(), close), { minHeight: '12px' }), list);
          return b;
        }
        put(b, css(K.tight(K.L('ONLY YOU SEE THIS', 'hint')), { minHeight: '12px' }), K.T(m.body));
        return b;
      }
      if (m.invite && m.invite.kind !== 'offer' && !m.gone) { const a = window.GuildInvites.answered(m.invite); return eventLine(a[0], a[1] + ' · ' + hhmm(m.ts), a[2]); }
      if (m.power_ask && m.power_ask.kind === 'done' && !m.gone) { // G1: an ask answered
        const asked = msgs.find(x => x.event_id === m.power_ask.ask);
        return eventLine('success', 'POWER ADDED FOR ' + (asked ? whoOf(asked) : personSaid(m.power_ask.player)) + ' BY ' + whoOf(m) + ' · ' + hhmm(m.ts), 'primary');
      }
      if (m.kind === 'guild_plan') return eventLine('guild', m.body + ' · ' + (m.sender_name || ''));
      if (machine(m)) return eventLine(m.work.kind === 'done' ? 'success' : 'computer', (m.work.kind === 'done' ? 'PROOF SENT BY ' + (PLAYER_ID.test(m.work.helper || '') ? personSaid(m.work.helper) : whoOf(m)) : 'PROOF FOUND BY ' + whoOf(m)) + ' · ' + m.work.task + ' ' + objectSaid(m.work.object) + ' · ' + hhmm(m.ts), m.work.kind === 'done' ? 'primary' : 'hint');
      if (m.kind === 'event' || m.gone || (m.kind === 'notice' && m.body === 'message removed')) return eventLine(m.kind === 'event' ? 'info' : 'close', m.kind === 'event' ? m.body + ' · ' + hhmm(m.ts) : 'MESSAGE REMOVED · ' + hhmm(m.ts));
      /* A battle message is its card: the words around its link say what the card says. */
      /* (A link to structs.app is only dropped where its battle card is drawn: a message that is only such a link with no
         card drew an author line over nothing — the bottom "YOU 17:25" of the owner's DM.) */
      const wide = [], said = m.sim || (m.mxc && rawFile(m.body)) ? '' : K.gramsIn(String(m.body == null ? '' : m.body).trim(), { exact: true }), body = m.kind === 'emote' ? '* ' + whoOf(m) + ' ' + said : said;
      /* (What it carries is drawn first: the rows decide whether its words are drawn at all.) */
      const { quote, out } = extras(m, wide), shown = m.mxc ? out.shift() : null;
      /* A message that is only ids is said by its rows alone (a bare id's body is not drawn). */
      /* (C · Focus) A rally says its caller's words over its sign-up sheet. */
      const rallyWords = WINDOW && m.ping && m.ping.kind === 'rally' && room && String(m.ping.note || '').trim();
      let text = rallyWords ? K.T(K.gramsIn(String(m.ping.note).trim(), { exact: true })) : m.ping || (m.mxc && !said) || ((m.sim || m.invite || (m.power_ask && m.power_ask.kind === 'ask')) && room) || (m.kind !== 'emote' && cards.bare(m)) ? null : K.T(body || '');
      /* The words in the reading face, as typed, at a size meant for reading, in a block no wider than a line reads. */
      if (text) text.classList.add('ms-prose');
      if (text && m.kind === 'notice') text.style.color = 'var(--text-hint)';
      /* A message never draws as its author alone: one whose words are empty and that carries nothing to draw (a
         whitespace body, a card that could not be drawn) says so in the hint tone. */
      if (!shown && !wide.length && !(text && text.textContent.trim())) { text = K.L(m.kind === 'image' ? 'IMAGE' : 'NO TEXT', 'hint'); text.classList.add('ms-empty'); }
      /* One author's messages run together under one name and face (Discord's "cozy"): within seven minutes of the
         last, and never across a divider (draw() starts afresh at a day, the unread line and any event line). */
      /* An emote is one line that names its author ("* YOU checks the shield"): it draws no author line over itself, and
         the next message starts a run of its own. */
      const emote = m.kind === 'emote';
      const run = emote || (prev && !isLine(prev) && prev.kind !== 'emote' && prev.sender === m.sender && Math.abs(m.ts - prev.ts) < 420000 && dayOf(prev.ts) === dayOf(m.ts));
      const node = K.el('div', 'ms-msg ' + (run ? 'ms-cont' : 'ms-first') + (emote ? ' ms-emote' : '') + (compact ? ' ms-small' : ''));
      node.dataset.event = m.event_id;
      if (m.event_id === at) node.classList.add('ms-at');
      /* A message that names you stands out the whole of its width. */
      else if (m.mentions_me && !m.self) { node.classList.add('ms-named'); node.dataset.named = '1'; }
      const pid = m.player_id || pidOf(m.sender), bar = tools(m);
      /* The gutter: the author's face on the first line; on the lines after it, the time, shown while the line is
         pointed at or focused (drawn from the attribute, so the line's words stay only its words). */
      const gut = K.el('div', 'ms-gut');
      const words = K.el('div', 'ms-text');
      /* (An emote keeps its author's face in the gutter: it is its own line, never read as the message above's.) */
      if (emote) { put(gut, face(pid, m.pfp_attrs, compact ? 16 : 20, m.self ? 'YOU' : m.sender_name)); gut.title = when(m.ts) === hhmm(m.ts) ? hhmm(m.ts) : when(m.ts) + ' · ' + hhmm(m.ts); }
      else if (run) { gut.classList.add('sui-text-tiny'); gut.dataset.time = hhmm(m.ts); gut.title = when(m.ts) === hhmm(m.ts) ? hhmm(m.ts) : when(m.ts) + ' · ' + hhmm(m.ts); }
      else {
        const size = compact ? 16 : 20;
        put(gut, face(pid, m.pfp_attrs, size, m.self ? 'YOU' : m.sender_name));
        /* Your own messages say YOU, once; anyone else's name and portrait open their dossier. */
        /* The author by side: you in the accent, a rival red, everyone else ours. */
        /* A name is never cut: it wraps between its words; its tag and the time sit beside it, where the eye already is. */
        /* (Your own name opens the menu too: PROFILE · PLANET · FLEET.) */
        const author = m.self ? (PLAYER_ID.test(pid || '') ? (a => { a.classList.add('ms-author'); put(a, K.L(K.up(nameOf(m.sender_name || hub.selfName || speaker().name || 'YOU', pid, true)), 'primary')); a.title = 'YOU'; a.setAttribute('aria-label', 'YOU, options'); personDoor(a, pid, 'YOU'); return a; })(Object.assign(K.el('a'), { href: '#' })) : el1(K.up(m.sender_name || hub.selfName || 'YOU'), 'primary')) : (n => { n.classList.remove('el'); n.classList.add('ms-wrap', 'ms-author'); if (n.firstChild && n.firstChild.classList) { n.firstChild.classList.remove('el'); n.firstChild.classList.add('ms-wrap'); } return n; })(who(m.sender_name || m.sender, pid, authorTone(m, pid)));
        const time = K.el('span', 'sui-text-tiny ms-time', hhmm(m.ts)); time.title = when(m.ts) === hhmm(m.ts) ? hhmm(m.ts) : when(m.ts) + ' · ' + hhmm(m.ts);
        const head = K.el('div', 'ms-head');
        /* NAME · tag · time in tertiary · EDITED · NAMED YOU (yellow): the name in LABEL, the rest in META. It wraps whole
           between its pieces; nothing in it steps down a size (design language, 2026-12-21). */
        const meta = (text, cls, t) => { const l = K.L(text, t || null); l.classList.add('mw-meta-l', cls); return l; };
        put(head, author, !m.self && m.sender_tag && !hide.on ? meta(K.up(m.sender_tag), 'ms-tag', 'disabled') : null, m.admin ? meta('ADMIN', 'ms-tag', 'disabled') : null,
          time, m.edited ? meta('EDITED', 'ms-edit-word', 'disabled') : null, m.mentions_me ? meta('NAMED YOU', 'ms-named-word', 'warning') : null);
        put(words, head);
        if (m.sender_tag && !m.self && !hide.on) author.title = (author.title || K.up(whoOf(m))) + ' [' + K.up(m.sender_tag) + ']';
      }
      /* A later line that was edited says so after its words (the first line says it in its head). */
      if (run && m.edited) put(text || words, K.el('span', 'sui-text-tiny ms-edited', 'EDITED'));
      put(words, quote, text, shown, ...wide, ...out);
      put(node, gut, words, bar);
      return node;
    }
    /* A run of different things happening (joins, a leave, the room named, the topic changed) is one quiet line:
       each kind once, a person named where one did it, a count where several did ("* 3 JOINED · SABLE LEFT").
       Pressing it shows each line. */
    function eventFold(run) {
      const key = run[0].event_id, open = unfolded.has(key), kinds = [], gone = run.filter(removed).length;
      for (const m of run) { if (removed(m)) continue; let g = kinds.find(x => x.body === m.body); if (!g) kinds.push(g = { body: m.body, names: [] }); const n = whoOf(m); if (!g.names.includes(n)) g.names.push(n); }
      /* One person doing several things in a row is said once ("BOT JOINED, NAMED THE ROOM …"). */
      const parts = [];
      for (const g of kinds) {
        const p = parts[parts.length - 1];
        if (g.names.length === 1 && p && p.names.length === 1 && p.names[0] === g.names[0]) p.bodies.push(g.body);
        else parts.push({ names: g.names, bodies: [g.body] });
      }
      const time = runWhen(run), longParts = parts.map(p => (p.names.length > 3 ? p.names.length : p.names.join(', ')) + ' ' + p.bodies.join(', ')).concat(gone ? [gone + (gone === 1 ? ' MESSAGE REMOVED' : ' MESSAGES REMOVED')] : []);
      const full = longParts.concat([time]).join(' \u00b7 ');
      /* Too long for one short line: said in short ("2 JOINED · ROOM NAMED · TOPIC SET"); each line is a press away. */
      const count = body => run.filter(m => m.body === body).length;
      const named = run.some(m => /^named the room/.test(m.body)), topic = run.some(m => m.body === 'changed the topic');
      const others = run.filter(m => !removed(m) && !['joined', 'left', 'changed the topic'].includes(m.body) && !/^named the room/.test(m.body)).length;
      const shortParts = [count('joined') ? count('joined') + ' JOINED' : '', count('left') ? count('left') + ' LEFT' : '', named ? 'ROOM NAMED' : '', topic ? 'TOPIC SET' : '', gone ? gone + ' REMOVED' : '', others ? others + (others === 1 ? ' CHANGE' : ' CHANGES') : ''].filter(Boolean);
      const pieces = (full.length <= 48 ? longParts : shortParts).concat([time]), said = pieces.join(' \u00b7 ');
      const a = K.el('a', 'ln ms-act ms-fold'); a.href = '#'; a.dataset.kind = 'event'; a.dataset.event = key; a.dataset.events = String(run.length);
      a.setAttribute('role', 'button'); a.setAttribute('aria-expanded', String(open));
      /* Each "·" rides with the piece after it; one a break leaves at a line's start is not drawn. The caret follows
         the last word, inside the line. */
      const label = K.L('', 'hint'); label.classList.add('ms-wrap');
      pieces.forEach((t, i) => { if (!i) return void label.append('* ' + K.up(t)); const g = K.el('span', 'ms-glue'); g.append(K.el('span', 'ms-dot', '\u00b7\u00a0'), K.up(t)); label.append(' ', g); });
      /* The caret rides with the last piece (it never drops alone onto a line of its own). */
      const tail = label.lastElementChild && label.lastElementChild.classList.contains('ms-glue') ? label.lastElementChild : (() => { const g = K.el('span', 'ms-glue'); g.append(label.lastChild); label.append(g); return g; })();
      tail.append('\u00a0', K.ic(open ? 'caret-up' : 'caret-down', 'sm', 'text-hint'));
      const crosses = dayOf(run[0].ts) !== dayOf(run[run.length - 1].ts), at = m => (crosses ? dayOf(m.ts) + ' ' : '') + hhmm(m.ts);
      label.title = K.up(full) + '\n' + run.map(m => K.up(removed(m) ? 'message removed' : whoOf(m) + ' ' + m.body) + ' · ' + at(m)).join('\n');
      a.setAttribute('aria-label', K.up(said) + ', ' + (open ? 'hide each' : 'show each'));
      put(a, K.ic('info', 'sm', 'text-hint'), label);
      if (window.ChatCards && window.ChatCards.fitDown) window.ChatCards.fitDown(label, ['ms-fit-dots'], lineDots);
      a.addEventListener('click', e => { e.preventDefault(); if (open) unfolded.delete(key); else unfolded.add(key); draw(); });
      if (!open) return [a];
      return [a].concat(run.map(m => { const n = eventLine(removed(m) ? 'close' : 'info', (removed(m) ? 'message removed' : whoOf(m) + ' ' + m.body) + ' · ' + at(m)); n.dataset.event = m.event_id; n.classList.add('ms-each'); return n; }));
    }
    /* A run of machine lines is one quiet line with its count; pressing it shows each. */
    function machineFold(run) {
      const key = run[0].event_id, open = unfolded.has(key), names = [...new Set(run.map(whoOf))], tasks = [...new Set(run.map(m => m.work.task))];
      const a = K.el('a', 'ln ms-act ms-fold'); a.href = '#'; a.dataset.fold = String(run.length); a.dataset.event = key; a.dataset.kind = 'event';
      a.setAttribute('role', 'button'); a.setAttribute('aria-expanded', String(open)); a.setAttribute('aria-label', run.length + ' proofs, ' + (open ? 'hide' : 'show'));
      css(a, { minHeight: '14px', gap: 'var(--spacing-sm)' });
      put(a, K.ic('computer', 'sm', 'text-hint'), wrap1(K.up(run.length + ' PROOFS · ' + names.slice(0, 2).join(', ') + (names.length > 2 ? ' +' + (names.length - 2) : '') + ' · ' + tasks.slice(0, 2).join(', ') + ' · ' + hhmm(run[0].ts) + ' TO ' + hhmm(run[run.length - 1].ts)), 'hint'), K.sp(), K.ic(open ? 'caret-up' : 'caret-down', 'sm', 'text-hint'));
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
      return out.concat(notes, o.thread ? [] : plays).sort((a, b) => a.ts - b.ts);
    }
    /* C3: who is writing, in its own slot between the log and the line: the slot keeps its height whether anyone is
       writing or not, so the log never moves when someone starts or stops. */
    function paintTyping() {
      const typing = room && hub.typing[room.room_id], said = typing && typing.length ? K.up(typing.slice(0, 2).map(n => nameOf(n)).join(', ')) + (typing.length > 2 ? ' +' + (typing.length - 2) : '') + (typing.length > 1 ? ' ARE WRITING' : ' IS WRITING') : '';
      if (under.dataset.said === said && under.firstChild) return;
      under.dataset.said = said;
      fill(under, said ? K.L(said, 'hint') : K.el('span', 'sui-text-label ms-typing-none', '\u00a0'));
      under.dataset.typing = said ? '1' : '0';
    }
    const shared = new Set();
    let shareAsk = 0;
    /* A result posted from here (SHARE, /report) lands in the log at once as its card (r3 M7), as a sent line echoes;
       the room's own copy replaces it by its event id when sync brings it. */
    function echoPost(r, frame) {
      if (!r || !r.event_id || msgs.some(m => m.event_id === r.event_id)) return;
      const me = speaker();
      msgs.push({ event_id: r.event_id, ping: r.ping || Object.assign({ v: 1 }, frame), body: r.body || '', kind: 'text', self: true, sender: actor, sender_name: hub.selfName || me.name || 'YOU', player_id: me.id || undefined, ts: Date.now() });
      pinned = true; landing = null; draw(); list.scrollTop = list.scrollHeight;
    }
    /* Where a result belongs (r3 M6): a guild channel, and the direct conversation with the other side of that raid. */
    const shareHere = res => !!room && (room.section === 'local' || (room.section === 'direct' && !!res && [res.attacker, res.defender].includes(room.player_id)));
    /* TELL #ROOM: o = { key, kind, parts (the play line's parts, as playLine takes them), text (the emote's words) }. */
    function offer(o) {
      if (!o || !o.text || o.thread || !joined()) return;
      tellOffer = o; paintShare();
      /* (An act was just taken: the window reads what is live again — the pinned raid, the rally's answers.) */
      try { if (window.MessagesWindow && window.MessagesWindow.acted) window.MessagesWindow.acted(); } catch (e) { /* the window reads again on its own minute */ }
    }
    function tellStrip(o) {
      const s0 = K.el('div', 'cc-share ms-tell'), words = K.el('div', 'cc-share-words'), acts = K.el('div', 'cc-share-acts'), status = K.el('div', 'cc-share-status');
      s0.setAttribute('role', 'group'); s0.setAttribute('aria-label', 'Tell ' + roomName(room) + ': ' + o.parts.map(p => p[0]).filter(Boolean).join(' '));
      s0.dataset.tell = o.key || o.kind || 'act';
      const line0 = playLine(o.kind, o.parts); const art = line0.firstChild, sentence = line0.lastChild;
      art.classList.add('cc-tile'); put(words, sentence, status);
      /* (On a narrow window the verb is TELL alone — the room on its name — so the play line keeps the row.) */
      const go = K.link(window.innerWidth < 1500 ? 'TELL' : 'TELL ' + roomName(room), () => {
        if (go.hasAttribute('aria-disabled')) return;
        K.disable(go, true); s0.dataset.state = 'sending';
        Promise.resolve(submit(o.text, 'emote')).then(() => { tellOffer = null; shareSlot.replaceChildren(); delete shareSlot.dataset.key; paintShare(); },
          e => { K.disable(go, false); delete s0.dataset.state; fill(status, K.L(K.up(say(e)).slice(0, 120), 'destructive')); });
      });
      go.dataset.act = 'tell'; go.setAttribute('aria-label', 'Tell ' + roomName(room));
      const x = iconBtn('close', 'Let it go', () => { tellOffer = null; shareSlot.replaceChildren(); delete shareSlot.dataset.key; paintShare(); }); x.dataset.act = 'dismiss';
      put(acts, go, x); put(s0, art, words, acts);
      return s0;
    }
    function paintShare() {
      if (tellOffer && !o.thread && joined()) { const k = 'tell:' + (tellOffer.key || tellOffer.text); if (shareSlot.dataset.key !== k) { shareSlot.dataset.key = k; fill(shareSlot, tellStrip(tellOffer)); } return; }
      const ask = ++shareAsk;
      /* (While a raid is on you, an old result waits: the live raid has the room's height. An act's TELL still shows.) */
      const busy = WINDOW && window.MessagesWindow && typeof window.MessagesWindow.raidOnYou === 'function' && window.MessagesWindow.raidOnYou();
      if (busy || o.thread || !joined() || !cards || typeof cards.report !== 'function' || !window.ChatCards || typeof window.ChatCards.shareStrip !== 'function') { if (shareSlot.dataset.state !== 'sending') { shareSlot.replaceChildren(); delete shareSlot.dataset.key; } return; }
      Promise.resolve().then(() => cards.report()).then(res => {
        if (!alive() || ask !== shareAsk) return;
        if (!res || shared.has(res.key) || !shareHere(res)) { if (shareSlot.dataset.state !== 'sending') { shareSlot.replaceChildren(); delete shareSlot.dataset.key; } return; }
        if (shareSlot.dataset.key === res.key && shareSlot.firstChild) return;
        shareSlot.dataset.key = res.key; delete shareSlot.dataset.state;
        fill(shareSlot, window.ChatCards.shareStrip(res, { roomName: roomName(room),
          /* Shared once is shared: it is not offered again in any room (as a dismissed one is not). */
          onShare: frame => { shareSlot.dataset.state = 'sending'; return S.postObjectMessage({ network: net, room, current: alive, ping: frame }).then(r => {
            shared.add(res.key); if (cards.dismiss) cards.dismiss(res); delete shareSlot.dataset.state;
            if (alive()) { echoPost(r, frame); shareSlot.replaceChildren(); delete shareSlot.dataset.key; }
          }, e => { delete shareSlot.dataset.state; throw e; }); },
          onDismiss: () => { shareSlot.replaceChildren(); delete shareSlot.dataset.key; paintShare(); },
        }));
      }).catch(() => {});
    }
    function draw() {
      if (!alive()) return;
      const stick = atFoot() || (pinned && !at && !landing);
      /* What the reader was looking at (the first line in view), so the redraw puts it back where it was. */
      let anchor = null;
      if (!stick && !landing && list.firstChild) {
        const lt = list.getBoundingClientRect().top;
        for (const c of list.children) { const r = c.getBoundingClientRect(); if (c.dataset && c.dataset.event && r.bottom > lt) { anchor = { id: c.dataset.event, dy: r.top - lt }; break; } }
        if (!anchor) anchor = { foot: list.scrollHeight - list.scrollTop };
      }
      list.replaceChildren();
      if (state === 'reading') put(list, skeleton(compact ? 4 : 6, true));
      else if (state === 'failed') put(list, K.failed(failure, loadTimeline));
      else {
        const all = shown();
        if (at) put(list, line(K.L('AROUND ' + when((msgs.find(m => m.event_id === at) || {}).ts), 'hint'), K.sp(), K.link('LATEST', () => { at = null; loadTimeline(); })));
        /* EARLIER rides in the first day's divider ("EARLIER · TODAY"): one header at the top of a room, not two. */
        let earlier = !at && joined() && hasOlder && msgs.length && !o.thread ? (olderBusy ? K.loading('READING') : K.link('EARLIER', older)) : null;
        if (o.thread && o.root) put(list, drawOne(Object.assign({}, o.root, { replies: null }), null), divider(msgs.length + (msgs.length === 1 ? ' REPLY' : ' REPLIES')));
        if (!all.length && !(o.thread && o.root)) put(list, K.empty(t.unavailable ? 'NO ROOM FOR THIS' : joined() || !room ? 'NO MESSAGES YET' : 'NOT JOINED'));
        let prev = null, day = '';
        const skip = new Set();
        for (const m of all) {
          if (skip.has(m)) continue;
          const d = dayOf(m.ts);
          if (d !== day && !o.thread) { const dv = divider(d); if (earlier) { dv.prepend(earlier, K.L('·', 'hint')); dv.dataset.earlier = '1'; earlier = null; } put(list, dv); day = d; prev = null; }
          if (newAt && m.event_id === newAt) { const nd = divider('NEW · ' + all.slice(all.indexOf(m)).filter(x => !x.self && !x.local).length, 'warning'); nd.dataset.new = '1'; put(list, nd); prev = null; }
          if (quietLine(m) && !(removed(m) && !quietLine(all[all.indexOf(m) + 1]))) {
            /* M4: a run of quiet lines (joins, leaves, the topic, removed messages) with no talk between them is ONE line,
               even across days: one divider before it, the days it spans in the line ("SEP 29 TO OCT 15"). The run ends
               at a message, a machine line or the unread line. One kind of thing names each person; several kinds say
               each in turn. (A lone removed message keeps its own line.) */
            const i = all.indexOf(m), run = [m];
            for (let j = i + 1; j < all.length; j++) { const x = all[j]; if (!quietLine(x) || x.event_id === newAt) break; run.push(x); }
            for (const x of run.slice(1)) skip.add(x);
            if (run.every(x => x.body === m.body && removed(x) === removed(m))) put(list, membershipLine(run)); else put(list, ...eventFold(run));
            /* A run that crossed days: what follows is under its own day's divider. */
            if (dayOf(run[run.length - 1].ts) !== d) { day = ''; prev = null; continue; }
          } else if (machine(m)) {
            const i = all.indexOf(m), run = [m];
            for (let j = i + 1; j < all.length; j++) { const x = all[j]; if (!machine(x) || dayOf(x.ts) !== d || x.event_id === newAt) break; run.push(x); }
            for (const x of run.slice(1)) skip.add(x);
            put(list, run.length > 1 ? machineFold(run) : drawOne(m, prev));
          } else put(list, drawOne(m, prev));
          prev = m;
        }
        if (earlier) put(list, line(K.sp(), earlier, K.sp()));
        const last = msgs.filter(m => m.self && !m.local).pop();
        /* Who has read your last line is said in a direct conversation only: in a channel it is noise (owner, 2026-12-18). */
        if (room && room.section === 'direct' && seen && last && seen.event_id === last.event_id && seen.names && seen.names.length) put(list, el1('SEEN BY ' + K.up(seen.names.slice(0, 3).map(n => nameOf(n)).join(', ')) + (seen.names.length > 3 ? ' +' + (seen.names.length - 3) : ''), 'hint'));
      }
      if (state !== 'reading' && state !== 'failed') primed = true;
      paintTyping();
      if (landing && placeNew()) { /* held on the NEW line */ }
      else if (stick) list.scrollTop = list.scrollHeight;
      else if (anchor) {
        const back = anchor.id ? list.querySelector('[data-event="' + String(anchor.id).replace(/["\\]/g, '') + '"]') : null;
        if (back) list.scrollTop += back.getBoundingClientRect().top - list.getBoundingClientRect().top - anchor.dy;
        else list.scrollTop = Math.max(0, list.scrollHeight - (anchor.foot || list.clientHeight));
      }
      watchRows();
    }

    /* ── Ping: a call-out picked by its name, about a subject already filled in, previewed as the card that lands ──
       Five labelled tiles above the line (the pressed one is the call-out); the subject each one defaults to, from
       what the app already knows; the real ping card, closed, as it will post; TO and who hears it; one optional line
       of note; one button that says the whole plan. Arrows or 1–5 pick, Enter sends, Escape closes. A ping is a
       message, not a chain act: nothing is signed. */
    const own = () => { const id = ownObject(); return ANY_ID.test(id || '') ? id : ''; };
    /* Your planet under raid now (the raids the app knows of; else your planet's own card says RAIDED). */
    function ownRaid() {
      const me = mineId(), raids = (pingReads.raids && pingReads.raids.v) || [];
      const r = raids.find(x => x && x.live && (x.our_side === 'defender' || (me && x.defender === me)) && /^2-\d{1,9}$/.test(x.planet_id || ''));
      if (r) return r.planet_id;
      const my = (hub.refs.get(me) || {}).card, pid = my && my.planet_id, pc = pid && (hub.refs.get(pid) || {}).card;
      return pc && pc.raided ? pid : '';
    }
    /* The proofs this desktop is working on now (the hash engine's own list), raids first. */
    function openProofs() {
      const tasks = ((pingReads.proofs && pingReads.proofs.v && pingReads.proofs.v.tasks) || []).filter(x => x && !x.result_exists && ['starting', 'running', 'waiting'].includes(String(x.status || '')) && ANY_ID.test(x.task_id || ''));
      return tasks.filter(x => /raid/i.test(x.task_type || '')).concat(tasks.filter(x => !/raid/i.test(x.task_type || ''))).map(x => x.task_id);
    }
    /* The live raids that are ours to talk about: the ones we make (their planet) and the ones a rival makes on us or a
       guild-mate (their raiding fleet, and the planet when it is not yours) — then the rivals themselves. TARGET's
       picker leads with these. */
    function raidsAndRivals() {
      const me = mineId(), out = [], raids = ((pingReads.raids && pingReads.raids.v) || []).filter(x => x && x.live);
      for (const r of raids) {
        if (r.our_side === 'attacker' && /^2-\d{1,9}$/.test(r.planet_id || '')) out.push(r.planet_id);
        /* A raid on us or a guild-mate: the raider (their fleet, where it reads, and the player), never the planet raided. */
        else if (r.our_side === 'defender' || rival(r.attacker)) {
          if (/^9-\d{1,9}$/.test(r.fleet_id || '')) out.push(r.fleet_id);
          if (PLAYER_ID.test(r.attacker || '') && r.attacker !== me) out.push(r.attacker);
        }
      }
      return [...new Set(out.concat([...rivals.players]).filter(id => ANY_ID.test(id || '')))];
    }
    const pingReads = { raids: null, proofs: null };
    function readPingFacts() {
      const want = (k, read) => { const e = pingReads[k]; if (e && (e.busy || Date.now() - e.at < 20000)) return; const n = { at: 0, v: e ? e.v : null, busy: true }; pingReads[k] = n; Promise.resolve().then(read).then(v => { n.v = v; }, () => {}).then(() => { n.at = Date.now(); n.busy = false; if (pinging && alive()) drawPing(); }); };
      want('raids', () => S.raids().then(r => (r && Array.isArray(r.raids) ? r.raids : [])));
      if (S.hashEngine) want('proofs', () => S.hashEngine());
      readRivals();
      const me = mineId();
      if (me && !(hub.refs.get(me) || {}).card) refsFor([me]).then(n => { if (n && pinging && alive()) drawPing(); });
    }
    /* What each call-out may be about: RAID WARNING a planet; NEED POWER you or your planet; CLUSTER CALL a proof of
       yours that is open; TARGET and STATUS anything. */
    function pingAccepts(kind, id) {
      if (!ANY_ID.test(id || '')) return false;
      if (kind === 'raid_warning') return /^2-\d{1,9}$/.test(id);
      if (kind === 'need_power') { const me = mineId(), my = (hub.refs.get(me) || {}).card; return id === me || (!!my && id === my.planet_id); }
      if (kind === 'cluster_call') return openProofs().includes(id);
      return true;
    }
    /* The call-outs whose subject is picked from the object picker (the others have only the one the app knows). */
    const PICKS = ['raid_warning', 'target', 'status'];
    /* What each call-out is about when nothing was picked for it: [subject ids, the reason it has none]. */
    function pingDefault(kind) {
      const att = comp.attached(), o = own();
      if (kind === 'raid_warning') { const r = ownRaid() || [o].concat(att).find(id => /^2-\d{1,9}$/.test(id || '')); return r ? [[r]] : [[], 'pick the planet']; }
      if (kind === 'need_power') { const me = mineId(); return PLAYER_ID.test(me || '') ? [[me]] : [[], 'no account to ask for']; }
      if (kind === 'cluster_call') { const pr = openProofs()[0]; return pr ? [[pr]] : [[], 'no proof of yours open']; }
      if (kind === 'status') { const ids = [...new Set(att.concat(o ? [o] : []))].slice(0, 4); return ids.length ? [ids] : [[], 'pick what it is about']; }
      const t = att[0] || o; return t ? [[t]] : [[], 'pick what it is about'];
    }
    /* A subject picked (or named) belongs to the call-out it was picked for, and only if that call-out may be about it. */
    function pingSubject(kind) {
      const pk = pinging && pinging.picks && pinging.picks[kind];
      return pk && pingAccepts(kind, pk) ? [[pk]] : pingDefault(kind);
    }
    /* The object picker, in the Ping panel in place of the preview, its pick becoming what this call-out is about. */
    function pickSubject(kind) {
      const p = pinging;
      if (!p || !PICKS.includes(kind)) return;
      p.picking = kind;
      const take = Object.assign(id => { if (pinging !== p) return; if (!pingAccepts(kind, id)) return; p.picks[kind] = id; drawPing(); }, {
        title: 'PING ABOUT', verb: 'Ping about', only: id => pingAccepts(kind, id),
        first: kind === 'raid_warning' ? () => [ownRaid()].concat(raidsAndRivals()).filter(id => /^2-\d{1,9}$/.test(id || '')) : () => raidsAndRivals(),
        firstLabel: 'RAIDS AND RIVALS',
        closed: () => { if (pinging !== p || p.picking !== kind) return; p.picking = null; p.focusTile = true; drawPing(); },
        back: () => { const t = box.querySelector('[data-ping-form] .ms-ping-tile[aria-checked="true"]'); if (t) t.focus(); },
      });
      comp.pick('', take);
      drawPing();
    }
    function pingFrame(kind, ids) {
      const refOf = id => { const m = /^(\d{1,2})-\d{1,9}$/.exec(id || ''), k = m && KIND_OF[m[1]]; return k ? { kind: kind === 'raid_warning' && k === 'planet' ? 'raid' : k, id } : null; };
      const refs = ids.map(refOf).filter(Boolean);
      if (!refs.length) return null;
      return kind === 'status' ? { kind, subject: null, refs: refs.slice(0, 4), note: '' } : { kind, subject: refs[0], refs: [], note: '' };
    }
    const toWho = () => roomName(room);
    /* The preview: the real ping card, closed and read-only, in a box with the timeline's own measure and scale. */
    function previewOf(frame) {
      const draft = { event_id: '~ping-draft', local: 'draft', ping: Object.assign({}, frame), sender: actor, player_id: mineId() || undefined, self: true, sender_name: hub.selfName || speaker().name || 'YOU', ts: Date.now(), kind: 'text', body: '' };
      try { const u = cards.ping(draft); u.setAttribute('inert', ''); u.setAttribute('aria-hidden', 'true'); return u; } catch (e) { return null; }
    }
    function drawPing() {
      const old = box.querySelector('[data-ping-form]'), pk = comp.pickNode;
      const act = document.activeElement, focusAt = old && old.contains(act) ? (act.dataset.pingKind ? 'tile' : act.tagName === 'INPUT' ? 'note' : '') : !old ? 'tile' : '';
      /* The picker lives in the panel only while it picks for it; otherwise back above the line. */
      const homePick = () => { if (pk && pk.parentNode !== comp.node) comp.node.prepend(pk); };
      if (!pinging) { box.classList.remove('ms-pinging'); if (old) { if (comp.picking()) comp.closePick(); homePick(); old.remove(); } return; }
      readPingFacts();
      const p = pinging;
      if (p.picking && !comp.picking()) p.picking = null;
      /* Nothing picked yet: a raid on yours, once it is known, is the call-out already pressed. */
      if (!p.kind && !p.picked && ownRaid()) p.kind = 'raid_warning';
      const panel = K.el('div', 'ms-ping'); panel.dataset.pingForm = '1'; panel.setAttribute('role', 'group'); panel.setAttribute('aria-label', 'Ping ' + toWho());
      /* The call-outs, by name. */
      const tiles = K.el('div', 'ms-ping-tiles'); tiles.setAttribute('role', 'radiogroup'); tiles.setAttribute('aria-label', 'What you call out');
      const choose = k => { p.kind = k; p.picked = true; if (!pingSubject(k)[0].length && PICKS.includes(k)) return pickSubject(k); if (comp.picking()) comp.closePick(); else drawPing(); };
      for (const [n, k] of PING_KINDS.entries()) {
        /* A call-out with nothing it can be about is shut, its reason its name; one picked from the picker never is. */
        const [ids, why] = pingSubject(k), on = p.kind === k, off = !ids.length && !PICKS.includes(k);
        const a = K.el('a', 'ms-ping-tile' + (on ? ' sx-on' : '') + (off ? ' sui-mod-disabled' : '')); a.href = '#'; a.dataset.pingKind = k;
        a.setAttribute('role', 'radio'); a.setAttribute('aria-checked', String(on)); a.tabIndex = on || (!p.kind && n === 0) ? 0 : -1;
        a.setAttribute('aria-label', PINGS[k][1] + (off ? ': ' + why : '')); a.title = a.getAttribute('aria-label');
        if (off) a.setAttribute('aria-disabled', 'true');
        a.dataset.tone = PINGS[k][2];
        put(a, K.ic(PINGS[k][0], 'md', off ? 'text-hint' : on ? PINGS[k][3] : 'accent-secondary'), K.L(PINGS[k][1], on ? (PINGS[k][2] === 'destructive' ? 'destructive' : PINGS[k][2] === 'warning' ? 'warning' : 'primary') : off ? 'hint' : null));
        a.addEventListener('click', e => { e.preventDefault(); if (!off) choose(k); });
        put(tiles, a);
      }
      const closeAll = () => { pinging = null; drawPing(); comp.field.focus(); };
      const close = iconBtn('close', 'Close the ping', closeAll); close.classList.add('ms-ping-close');
      const head = K.el('div', 'ms-ping-head'); put(head, K.L('PING', 'hint'), K.sp(), close);
      const [ids] = p.kind ? pingSubject(p.kind) : [[]], frame = p.kind ? pingFrame(p.kind, ids) : null;
      if (frame) frame.note = (p.note || '').trim();
      /* What lands (the preview), or while a subject is being picked, the picker in its place. */
      const preview = K.el('div', 'ms-ping-preview ms-text');
      if (frame && !p.picking) {
        const u = previewOf(frame); if (u) put(preview, u);
        const need = (frame.subject ? [frame.subject.id] : []).concat(frame.refs.map(r => r.id)).filter(id => !(hub.refs.get(id) || {}).card);
        if (need.length) refsFor(need).then(n => { if (n && pinging === p && alive()) drawPing(); });
      }
      const audience = room && room.section !== 'direct' && Number(room.members) > 0 ? K.num(room.members) + (Number(room.members) === 1 ? ' MEMBER' : ' MEMBERS') : '';
      const change = K.link(frame ? 'CHANGE' : 'PICK WHAT', () => pickSubject(p.kind));
      change.dataset.pingChange = '1'; change.setAttribute('aria-label', frame ? 'Change what the ping is about' : 'Pick what the ping is about');
      const facts = css(line(K.L('TO ' + toWho() + (audience ? ' \u00b7 ' + audience : ''), 'hint'), K.sp(), p.kind && PICKS.includes(p.kind) ? change : null), { flexWrap: 'wrap' }); facts.classList.add('ms-ping-facts');
      /* The note in the reading face, as typed (it lands in the sender's own words). */
      const noteF = inp('Note', 'NOTE', p.note || '', v => { p.note = v; paintPreviewSoon(); }); noteF.field.maxLength = 280; noteF.classList.add('ms-ping-note');
      noteF.field.classList.remove('sui-text-label'); noteF.field.classList.add('sui-text-tiny', 'ms-ping-typed');
      const status = K.col();
      const subjectSaid = frame ? (id => { const c = (hub.refs.get(id) || {}).card; return K.up(c ? refTitle(c, id) : objectSaid(id) || id); })(frame.subject ? frame.subject.id : frame.refs[0].id) + (frame.refs.length > 1 ? ' +' + (frame.refs.length - 1) : '') : '';
      const plan = p.kind ? 'PING ' + toWho() + ' \u00b7 ' + PINGS[p.kind][1] + (subjectSaid ? ' \u00b7 ' + subjectSaid : '') : 'PING ' + toWho();
      const go = K.btn(plan, 'primary', send, !frame);
      go.classList.add('ms-ping-go'); go.dataset.pingSend = '1';
      /* Each piece of the plan stays whole (a name never splits across lines): the line breaks only between pieces. */
      go.replaceChildren(dotted(plan.split(' \u00b7 '), null)); go.setAttribute('aria-label', plan);
      async function send() {
        if (!frame || p.busy) return;
        /* (C · Focus) One power path: NEED POWER is the same answerable ask as /power (guild-mates ADD to it). */
        if (WINDOW && frame.kind === 'need_power') { pinging = null; drawPing(); return void ES.askPower(0); }
        p.busy = true; K.disable(go, true); fill(status, K.loading('SENDING'));
        try {
          await S.postObjectMessage({ network: net, room, current: alive, ping: { kind: frame.kind, subject: frame.subject, refs: frame.refs, note: (p.note || '').trim() } });
          if (!alive()) return;
          if (pinging === p) { pinging = null; drawPing(); comp.field.focus(); }
        } catch (e) { if (!alive()) return; p.busy = false; fill(status, K.failed(e)); K.disable(go, false); }
      }
      if (p.picking) put(panel, head, tiles, pk);
      else put(panel, head, tiles, frame ? preview : null, facts, noteF, go, status);
      /* Keys: arrows and 1–5 pick (not while writing the note), Enter sends, Escape closes the picker first, then the Ping. */
      panel.addEventListener('keydown', e => {
        if (pk && pk.contains(e.target)) return;
        const inNote = e.target === noteF.field;
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (comp.picking()) { comp.closePick(); return; } closeAll(); return; }
        if (e.key === 'Enter' && !e.target.closest('[data-ping-change]') && e.target !== close) { e.preventDefault(); if (e.target.dataset.pingKind && !frame) choose(e.target.dataset.pingKind); else send(); return; }
        if (inNote) return;
        const live = PING_KINDS.filter(k => pingSubject(k)[0].length || PICKS.includes(k));
        let k = null;
        if (/^[1-5]$/.test(e.key)) k = PING_KINDS[Number(e.key) - 1];
        else if (['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(e.key) && live.length) { const fwd = e.key === 'ArrowRight' || e.key === 'ArrowDown', at = live.indexOf(p.kind); k = live[at < 0 ? (fwd ? 0 : live.length - 1) : (at + (fwd ? 1 : live.length - 1)) % live.length]; }
        if (k && live.includes(k)) { e.preventDefault(); choose(k); }
      });
      let soon = 0;
      function paintPreviewSoon() { clearTimeout(soon); soon = setTimeout(() => { if (pinging !== p || !alive() || !frame || p.picking) return; frame.note = (p.note || '').trim(); const u = previewOf(frame); if (!u) return; if (preview.firstChild) preview.firstChild.replaceWith(u); else put(preview, u); }, 120); }
      if (!p.picking) homePick();
      box.classList.add('ms-pinging');
      if (old) old.replaceWith(panel); else box.insertBefore(panel, comp.node);
      const tileOn = () => tiles.querySelector('[aria-checked="true"]') || tiles.querySelector('.ms-ping-tile:not([aria-disabled])');
      if (p.focusTile) { p.focusTile = false; const t = tileOn(); if (t) t.focus(); }
      else if (focusAt === 'note') { noteF.field.focus(); const n = noteF.field.value.length; try { noteF.field.setSelectionRange(n, n); } catch (e) { /* not a text field */ } }
      else if (focusAt === 'tile' && !p.picking) { const t = tileOn(); if (t) t.focus(); }
    }
    /* Open the call-outs (again: a second press closes them). kind may be null (none pressed yet); id the object named,
       which becomes the subject of every call-out that may be about it. A ping is a room's: none in a direct conversation. */
    function openPing(kind, id, note) {
      if (!joined() || o.thread || (room && room.section === 'direct')) return false;
      pinging = { kind: kind || null, picks: {}, note: note || '' };
      if (ANY_ID.test(id || '')) for (const k of PING_KINDS) if (pingAccepts(k, id)) pinging.picks[k] = id;
      if (kind) pinging.picked = true;
      drawPing();
      return true;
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
        /* Opened on its newest line, or on its NEW line when there is unread above the last screen (E1). */
        pinned = true; landing = newAt && !at && !o.thread ? 'new' : null;
        state = 'ok'; draw(); if (!landing || !placeNew()) list.scrollTop = list.scrollHeight;
        /* What the lines name is beside the room as soon as they are drawn (cards already read are not read again). */
        if (o.onRoom && room && !o.thread) o.onRoom(room, 'lines');
        markRead(); unfurl(); paintShare();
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
        const plan = { guildId: guild, roomId: room.room_id, userId: actor, body: echo.body, kind: echo.kind === 'emote' ? 'emote' : 'text' };
        if (o.thread) { plan.threadRoot = o.thread; const lastIn = msgs.filter(m => !m.local).pop() || o.root; plan.reply = echo.reply || (lastIn && { event_id: lastIn.event_id, sender: lastIn.sender, body: lastIn.body }) || null; }
        else if (echo.reply) plan.reply = echo.reply;
        const r = await S.commsSend(plan);
        if (!alive()) return;
        if (msgs.some(m => m.event_id === r.event_id)) msgs = msgs.filter(m => m !== echo);
        else Object.assign(echo, { event_id: r.event_id, local: false, state: 'sent', sender: actor, kind: echo.kind === 'emote' ? 'emote' : 'text', thread_root: o.thread || undefined });
      } catch (e) { if (!alive()) return; echo.state = 'failed'; echo.error = say(e); }
      pinned = true; landing = null; draw(); list.scrollTop = list.scrollHeight;
    }
    function submit(text, kind) {
      if (!kind) { hub.sent.push(text); if (hub.sent.length > 50) hub.sent.shift(); }
      if (text[0] === '/' && !o.thread && !kind) return void command(text);
      if (editing) {
        const m = editing; editing = null; comp.setChip();
        return void S.commsModerate({ action: 'edit', guildId: guild, roomId: room.room_id, userId: actor, eventId: m.event_id, sender: m.sender, kind: m.kind, body: text, current: alive })
          .then(() => { m.body = text; m.edited = true; m.refusal = ''; }, e => { m.refusal = say(e); }).then(() => alive() && draw());
      }
      const echo = { local: 'echo', event_id: '~' + (++lseq), body: text, ts: Date.now(), self: true, sender: actor, sender_name: hub.selfName || speaker().name || 'YOU', player_id: speaker().id || undefined, kind: kind === 'emote' ? 'emote' : 'text', state: 'sending',
        reply: reply ? { event_id: reply.event_id, sender: reply.sender, body: reply.body } : null };
      if (reply) { echo.reply_to = reply.event_id; echo.reply_sender = reply.sender_name; echo.reply_excerpt = clean(reply.body).slice(0, 80); }
      reply = null; comp.setChip(); newAt = null; pinned = true; landing = null;
      msgs.push(echo);
      deliver(echo);
    }
    /* ── The line is also the command line ──────────────────────────────────────────────────────────────────────────
       What the palette offers here (COMMANDS `when`): the room's levels, your guild's levers and your rally right are
       read once a minute, the palette painted again when they land. */
    const perm = { at: 0, busy: null, kick: null, ban: null, gid: null, ginvite: false, gkick: false, rally: false, cmd: null };
    function readPerms() {
      if (perm.busy || Date.now() - perm.at < 60000) return perm.busy;
      const r = room;
      perm.busy = Promise.all([
        r && r.joined && r.section !== 'direct' ? memo('roles:' + guild + r.room_id, 30000, () => S.commsRoles(guild, r.room_id)) : null,
        memo('account', 60000, () => S.accountContext()),
      ]).then(([roles, acct]) => {
        if (roles && r) {
          const lv = roles.levels || {}, users = lv.users || {}, base = Number(lv.users_default) || 0;
          const mine = actor && users[actor] != null ? Number(users[actor]) : r.my_power != null ? Number(r.my_power) : base;
          perm.kick = mine >= (lv.kick != null ? Number(lv.kick) : 50); perm.ban = mine >= (lv.ban != null ? Number(lv.ban) : 50);
        }
        const gid = acct && /^0-\d{1,9}$/.test(acct.guild_id || '') ? acct.guild_id : null;
        perm.gid = gid;
        if (!gid) return null;
        return Promise.all([memo('levers:' + gid, 60000, () => S.guildOverview(gid)), memo('cmd:' + gid, 15000, () => S.guildCommand(gid))]).then(([ov, cmd]) => {
          const lev = (ov && ov.levers) || {};
          perm.ginvite = !!(lev.invite && lev.invite.ok === true); perm.gkick = !!(lev.kick && lev.kick.ok === true);
          perm.cmd = cmd || null; perm.rally = !!(cmd && cmd.me && cmd.me.rights && cmd.me.rights.rally === true && cmd.rally_room_id);
        });
      }).catch(() => {}).then(() => { perm.at = Date.now(); perm.busy = null; });
      return perm.busy;
    }
    function commandList(repaint) {
      if (t.unavailable) return [];
      if (repaint) { const p = readPerms(); if (p) p.then(() => { if (alive()) repaint(); }); }
      const here = joined(), direct = !!(room && room.section === 'direct'), my = Number(room && room.my_power) || 0;
      /* (A ping is a room's: the head has no PING in a direct conversation, and neither has the palette.) */
      const ok = { leave: here, joined: here, ping: here && !direct, pin: here && room.can_pin_messages === true,
        kick: here && !direct && (perm.kick != null ? perm.kick : my >= 50), ban: here && !direct && (perm.ban != null ? perm.ban : my >= 50),
        guild: !!perm.gid || !!(hub.me && /^0-\d{1,9}$/.test(hub.me.guild_id || '')), rally: perm.rally, ginvite: perm.ginvite, gkick: perm.gkick };
      return COMMANDS.filter(x => !x.when || ok[x.when]);
    }
    /* /help: the same grouped list as the palette, in the timeline, for you alone. */
    function helpNote() { notes.push({ local: 'note', help: true, event_id: '~n' + (++lseq), body: '', ts: Date.now() }); draw(); }
    /* A player a command names: an id, a name this window has seen, else the directory's exact match. → {id, name} */
    const directPid = () => (room && room.section === 'direct' && PLAYER_ID.test(room.player_id || '') ? room.player_id : PLAYER_ID.test(t.playerId || '') ? t.playerId : null);
    async function playerArg(word, orHere) {
      const w = String(word || '').replace(/^@/, '').trim();
      if (!w) { const d = orHere && directPid(); if (d) return { id: d, name: personSaid(d) }; throw Error('Name a player.'); }
      if (PLAYER_ID.test(w)) return { id: w, name: playerNames.get(w) || ((hub.refs.get(w) || {}).card || {}).title || w };
      const low = w.toLowerCase();
      for (const [pid, n] of playerNames) if (String(n).toLowerCase() === low) return { id: pid, name: n };
      const seen = hide.byName.get(low);
      if (PLAYER_ID.test(seen || '')) return { id: seen, name: w };
      /* Then the people this window already shows: the direct conversations on the rail, the cards read here (a
         chip's title), this room's members — before the directory, which searches your guild's server only. */
      const dm = hub.rooms.find(r2 => r2 && r2.section === 'direct' && PLAYER_ID.test(r2.player_id || '') && String(r2.name || '').toLowerCase() === low);
      if (dm) return { id: dm.player_id, name: dm.name };
      for (const [id, ref] of hub.refs) if (PLAYER_ID.test(id) && ref && ref.card && String(ref.card.title || '').toLowerCase() === low) return { id, name: ref.card.title };
      if (room && room.joined) {
        const mem = await memo('members:' + guild + room.room_id, 30000, () => S.commsMembers(guild, room.room_id));
        const hit0 = ((mem && mem.members) || []).find(m2 => PLAYER_ID.test(m2.player_id || '') && String(m2.name || '').toLowerCase() === low);
        if (hit0) return { id: hit0.player_id, name: hit0.name };
      }
      const r = await S.people(guild, w), hit = ((r && r.people) || []).find(p => String(p.username || p.name || '').toLowerCase() === low);
      if (!hit) throw Error('No player named ' + w + '.');
      learnAll([hit]);
      return { id: hit.player_id, name: hit.username || hit.name || w };
    }
    /* A planet a command names: an id, a planet named here, a player (their planet); none named: this room's planet or
       the one attached. */
    async function planetArg(word) {
      const w = String(word || '').trim();
      if (!w) { const id = [ownObject()].concat(comp.attached()).find(x => /^2-\d{1,9}$/.test(x || '')); if (id) return id; throw Error('Name a planet.'); }
      if (/^2-\d{1,9}$/.test(w)) return w;
      const low = w.toLowerCase();
      for (const [id, ref] of hub.refs) if (/^2-\d{1,9}$/.test(id) && ref && ref.card && String(planetSaid(id, ref.card.planet_name) || '').toLowerCase() === low) return id;
      const p = await playerArg(w).catch(() => null);
      if (!p) throw Error('No planet named ' + w + '.');
      await refsFor([p.id]);
      const c = (hub.refs.get(p.id) || {}).card;
      if (c && /^2-\d{1,9}$/.test(c.planet_id || '')) return c.planet_id;
      throw Error(K.up(nameOf(p.name, p.id)) + ' has no planet.');
    }
    /* The one in this room a player is (their Matrix id from the room's members), for /kick and /ban. */
    async function memberOf(p) {
      const mem = await memo('members:' + guild + room.room_id, 30000, () => S.commsMembers(guild, room.room_id));
      const them = ((mem && mem.members) || []).find(m => m.player_id === p.id && !m.is_self);
      if (!them || !them.user_id) throw Error(K.up(nameOf(p.name, p.id)) + ' is not in this room.');
      return them;
    }
    async function command(text) {
      const [word, ...rest] = text.split(/\s+/), arg = rest.join(' ').trim(), x = commandOf(word), c = x ? x.c : word.toLowerCase();
      try {
        if (x && x.when) await readPerms();
        if (x && !commandList().includes(x)) throw Error(K.up(x.c) + ' does not work here.');
        if (c === '/help') helpNote();
        else if (c === '/me') {
          if (!arg) throw Error('Say what you do.');
          return void submit(arg, 'emote');
        } else if (c === '/dm') { const p = await playerArg(rest[0]); nav('#comms/dm/' + enc(p.id)); }
        else if (c === '/join') {
          if (!arg) throw Error('Name a room.');
          const r = await S.commsBrowse(guild, arg.replace(/^#/, ''), null), q = arg.replace(/^#/, '').toLowerCase();
          const hit = ((r && r.rooms) || []).find(x2 => String(x2.name).toLowerCase() === q || String(x2.canonical_alias || '').toLowerCase().startsWith('#' + q + ':')) || ((r && r.rooms) || [])[0];
          if (!hit) throw Error('No room by that name.');
          hub.browsed.set(hit.room_id, hit); nav(roomHash(hit));
        } else if (c === '/leave') {
          const ok = await Shell.ticket({ title: 'Leave room', verb: 'LEAVE', tone: 'destructive', rows: [['room', roomName(room)]], sign: () => S.leaveRoom(guild, room.room_id, actor) });
          if (ok) nav('#comms');
        } else if (c === '/profile') { Shell.dossier(ANY_ID.test(rest[0] || '') ? rest[0] : (await playerArg(rest[0], true)).id); }
        else if (c === '/map') {
          let id = rest[0] || ownObject() || '', struct = null;
          if (!ANY_ID.test(id)) id = await planetArg(rest[0]);
          if (/^5-\d{1,9}$/.test(id)) { await refsFor([id]); const sc = (hub.refs.get(id) || {}).card; struct = id; id = (sc && sc.planet_id) || ''; }
          else if (PLAYER_ID.test(id)) { await refsFor([id]); id = ((hub.refs.get(id) || {}).card || {}).planet_id || ''; }
          if (!/^(2|9)-\d{1,9}$/.test(id)) throw Error('That has no place on the map.');
          Shell.map(id, struct || undefined);
        } else if (c === '/search') { if (!arg) throw Error('Say what to search for.'); nav('#comms/search/' + enc(arg)); }
        else if (c === '/as') {
          if (!arg) return void comp.speak();
          const d = await identities(), low = arg.toLowerCase(), r = d.rows.filter(r2 => r2.send || r2.key === hub.key).find(r2 => (r2.pid && (r2.pid === arg || String(r2.name || '').toLowerCase() === low)) || (!r2.pid && ['you', 'me', String(hub.selfName || '').toLowerCase()].includes(low)));
          if (!r) throw Error('No identity named ' + arg + '.');
          if (o.onSpeakAs) o.onSpeakAs(r.key); else nav('#comms/identity');
        } else if (c === '/send') {
          /* /send PLAYER AMOUNT; in a direct conversation the amount alone sends to them. The Send ticket opens filled. */
          const grams = s0 => !!window.StructsUnits && window.StructsUnits.parseGrams(s0) != null;
          const first = rest[0] || '', solo = !!directPid() && (!first || (grams(first) && !PLAYER_ID.test(first)));
          const p = solo ? await playerArg('', true) : await playerArg(rest[0], true), amount = (solo ? rest : rest.slice(1)).join(' ').trim();
          if (p.id === mineId()) throw Error('That is you.');
          await ES.send(p.id, p.name, amount || null, null, { alive });
        } else if (c === '/ping') {
          /* /ping raid 2-8812 a note · /ping raid a note (about what is attached, else this room's object) · /ping (pick). */
          const k = PING_WORD[(rest[0] || '').toLowerCase()] || null, from = k ? 1 : 0, typed = ANY_ID.test(rest[from] || '');
          openPing(k, typed ? rest[from] : '', rest.slice(from + (typed ? 1 : 0)).join(' '));
        } else if (c === '/power') { const mw = ES.watts(arg || ''); await ES.askPower(mw > 0 ? mw : 0); }
        else if (c === '/rally') {
          const id = await planetArg(arg), gid = perm.gid, cmd = perm.cmd;
          if (!gid || !cmd || !window.ObjPages || typeof window.ObjPages.rallyTicket !== 'function') throw Error('You cannot rally from here.');
          await refsFor([id]);
          const card = (hub.refs.get(id) || {}).card, ownerId = card && card.owner && card.owner.id, shown = K.up(planetSaid(id, card && card.planet_name) || id);
          if ((cmd.rallies || []).some(r => r && !r.closed && r.rally && r.rally.raid && r.rally.raid.planet === id)) throw Error('A rally already covers ' + shown + '.');
          const roster = await memo('roster:' + gid, 30000, () => S.guildMembers(gid)), row = ((roster && roster.members) || []).find(m => m && m.player_id === ownerId);
          if (!row || !row.under_attack) throw Error('No raid on ' + shown + ' to rally to.');
          await window.ObjPages.rallyTicket(null, gid, cmd, Object.assign({}, row, { planet_id: id }), K.up(nameOf(card.owner.name || ownerId, ownerId)));
          perm.at = 0;
        } else if (c === '/challenge') { const p = await playerArg(rest[0], true); if (p.id === mineId()) throw Error('That is you.'); await S.challengePlayer(p.id); }
        else if (c === '/raid') {
          const id = await planetArg(arg);
          if (window.ObjPages && typeof window.ObjPages.raidTicket === 'function') await window.ObjPages.raidTicket(null, id); else Shell.map(id);
        } else if (c === '/report') {
          /* B2: your latest result (or the one naming that planet or player) posted as its card, as SHARE posts it: the
             result and its frame are ChatCards' (report / reportFor), posted as the ping ticket posts (a STATUS ping that
             lands as the raid's chip). Nothing is signed: it is a message. */
          if (!cards || typeof cards.report !== 'function') throw Error('Nothing to report yet.');
          const res = arg && typeof cards.reportFor === 'function' ? await cards.reportFor(arg) : await cards.report({ latest: true });
          if (!res || !res.frame) throw Error(arg ? 'No result naming ' + arg + '.' : 'Nothing to report yet.');
          const posted = await S.postObjectMessage({ network: net, room, current: alive, ping: res.frame });
          shared.add(res.key); if (cards.dismiss) cards.dismiss(res); echoPost(posted, res.frame); paintShare();
        } else if (c === '/mute') {
          const r = await S.commsMute({ network: net, roomId: room.room_id, before: !!room.muted, muted: !room.muted });
          room.muted = r.muted; note(r.muted ? 'Muted.' : 'Unmuted.'); if (o.onRoom) o.onRoom(room, 'mute');
        } else if (c === '/pin') {
          const last = msgs.filter(m => !m.local && !m.gone && String(m.event_id).startsWith('$')).pop();
          if (!last) throw Error('Nothing to pin.');
          await S.commsModerate({ action: 'pin', guildId: guild, roomId: room.room_id, userId: actor, eventId: last.event_id, sender: last.sender, current: alive }).then(r => { if (Array.isArray(r.pinned)) room.pinned = r.pinned; if (o.onRoom) o.onRoom(room, 'pins'); });
          note('Pinned: ' + String(last.body).slice(0, 60));
        } else if (c === '/unpin') {
          const id = (room.pinned || [])[(room.pinned || []).length - 1], m = id && msgs.find(x2 => x2.event_id === id);
          if (!id) throw Error('Nothing is pinned.');
          await S.commsModerate({ action: 'unpin', guildId: guild, roomId: room.room_id, userId: actor, eventId: id, sender: m ? m.sender : null, current: alive }).then(r => { if (Array.isArray(r.pinned)) room.pinned = r.pinned; if (o.onRoom) o.onRoom(room, 'pins'); });
          note('Unpinned' + (m ? ': ' + String(m.body).slice(0, 60) : '.'));
        } else if (c === '/kick' || c === '/ban') {
          const p = await playerArg(rest[0]), them = await memberOf(p);
          await memberTicket(c.slice(1), guild, room, actor, them, K.up(nameOf(them.name || p.name, p.id)), rest.slice(1).join(' '));
        } else if (c === '/invite') { const p = await playerArg(rest[0], true); await ES.invite(p.id, K.up(nameOf(p.name, p.id))); }
        else if (c === '/gkick') { const p = await playerArg(rest[0]); await ES.guildKick(p.id, K.up(nameOf(p.name, p.id)), perm.gid); }
        else throw Error('Unknown command ' + word + '. Try /help.');
      } catch (e) { if (alive()) note(say(e)); }
    }

    const stop = watch((name, p) => {
      if (name === 'matrix::rooms') { const live = room && hub.rooms.find(r => r.room_id === room.room_id); if (live) { room = live; if (o.onRoom) o.onRoom(room, 'rooms'); } return; }
      if (name === 'hub::hide' || name === 'hub::rivals') return void draw();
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
        draw(); unfurl(); paintShare(); if (fresh && !o.thread) markRead();
      } else if (name === 'matrix::edited') { const m = msgs.find(x => x.event_id === p.event_id); if (m) { m.body = p.body; m.edited = true; draw(); } }
      else if (name === 'matrix::redacted') { const m = msgs.find(x => x.event_id === p.event_id); if (m) { m.gone = true; m.body = 'message removed'; m.kind = 'notice'; draw(); } }
      else if (name === 'matrix::reactions') { const m = msgs.find(x => x.event_id === p.event_id); if (m) { m.reactions = p.reactions || []; draw(); } }
      else if (name === 'matrix::typing') paintTyping();
      else if (name === 'matrix::seen') { seen = p.seen || null; draw(); }
    }, alive);

    /* D2: Escape in the conversation, with nothing open to close (a reply, a picker, the palette, a ping take theirs
       first), marks the room read: the NEW line goes and the log is at its newest. */
    box.addEventListener('keydown', e => {
      if (e.key !== 'Escape' || e.defaultPrevented || o.thread || at || !joined() || pinging || state !== 'ok') return;
      e.preventDefault();
      newAt = null; landing = null; pinned = true; marked = '';
      markRead(); draw(); list.scrollTop = list.scrollHeight;
    });
    subject();
    if (room && (joined() || at || o.thread)) loadTimeline(); else { state = 'ok'; draw(); unfurl(); }
    /* Saying you are writing: refreshed while you type, stopped when the field goes quiet or empties (matrix_typing). */
    let typingAt = 0, typingQuiet = 0, typingTo = null;
    const typingSay = on => { const core = window.__TAURI__ && window.__TAURI__.core; if (!core || !core.invoke || !typingTo) return; core.invoke('matrix_typing', { guildId: typingTo.guild, roomId: typingTo.room, typing: on, expectedActor: typingTo.actor }).catch(() => {}); };
    const typingStop = () => { clearTimeout(typingQuiet); if (!typingTo) return; typingSay(false); typingTo = null; typingAt = 0; };
    if (!o.thread) comp.field.addEventListener('input', () => {
      const v = comp.field.value, writing = !!v.trim() && v[0] !== '/';
      clearTimeout(typingQuiet);
      if (!writing || !joined() || !actor) return typingStop();
      if (Date.now() - typingAt > 8000) { typingTo = { guild, room: room.room_id, actor }; typingAt = Date.now(); typingSay(true); }
      typingQuiet = setTimeout(typingStop, 5000);
    });
    return { node: box, focus: () => comp.field.focus(), cards: () => cards, msgs: () => msgs, ping: () => { if (pinging) { pinging = null; drawPing(); comp.field.focus(); } else openPing(null, ''); }, room: () => room,
      /* A draft handed over from elsewhere in the app: it lands in the field, after what is already written, and is never sent. */
      draft: text => { const v = comp.field.value; comp.field.value = (v ? v.replace(/\s*$/, '') + ' ' : '') + String(text || '') + ' '; comp.field.focus(); },
      attach: id => comp.attach(id), offer, share: () => paintShare(),
      /* (Play lines handed in while the room is first opening land with it, unanimated; later ones fade in as new.) */
      plays: list => { plays = Array.isArray(list) ? list : []; if (Date.now() - openedAt < 4000) for (const p of plays) drew.add(p.event_id); if (state !== 'reading') draw(); },
      /* The log brought to one message (the pinned raid card's SEE RALLY): in view, held there. */
      goEvent: id => { const n = list.querySelector('[data-event="' + String(id).replace(/["\\]/g, '') + '"]'); if (!n) return false; pinned = false; landing = null; try { n.scrollIntoView({ block: 'center' }); } catch (e) { /* no scrolling here */ } n.classList.remove('ms-new'); void n.offsetWidth; n.classList.add('ms-new'); return true; },
      destroy() { typingStop(); dead = true; stop(); hub.viewing.delete(box); if (grow) grow.disconnect(); } };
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
      /* (A DM opened from a name says that name: the card's, else the name the room or the people list taught us, never
         the bare id while a name is known.) */
      const card = (hub.refs.get(pid) || {}).card, name = (room && room.name) || (card && card.title) || playerNames.get(pid) || pid;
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
  /* ── Every Messages door, to the window ─────────────────────────────────
     In the Console, a door opens the Messages window at the conversation it names (matrix_open with the route; a room
     whose account is not known yet goes by its id). In the window itself a door is a route. */
  function routeOf(opts) {
    opts = opts || {};
    if (ANY_ID.test(opts.about || '')) return 'comms/about/' + enc(opts.about) + (PLAYER_ID.test(opts.playerId || '') ? '/' + enc(opts.playerId) : '');
    if (/^(2|9)-\d{1,9}$/.test(opts.objectId || '')) return 'comms/object/' + enc(opts.objectId);
    if (PLAYER_ID.test(opts.playerId || '')) return 'comms/dm/' + enc(opts.playerId);
    const key = /^0-\d{1,9}(#1-\d{1,9})?$/.test(opts.guildId || '') ? opts.guildId : hub.key;
    if (opts.roomId && key) return 'comms/' + enc(key) + '/' + enc(opts.roomId);
    return 'comms';
  }
  function openWindow(route, roomId) {
    const core = window.__TAURI__ && window.__TAURI__.core;
    if (!core || !core.invoke) return Promise.resolve(false);
    const args = route === 'comms' && roomId ? { subject: roomId } : { route };
    return Promise.resolve().then(() => core.invoke('matrix_open', args)).then(() => true, e => { if (Shell.say) Shell.say('Messages: ' + say(e)); return false; });
  }
  Shell.messagesDock = function (opts) {
    const route = routeOf(opts);
    if (WINDOW) return Shell.go('#' + route);
    return openWindow(route, opts && opts.roomId);
  };
  /* (Shell.talk(id, owner) — "Messages about <object>" from any area — and the message icon both land here.) */
  /* The Console's own #comms routes (a link, a notification, a saved layout) open the window there; the Console goes
     back to the screen it was on. A cold start that only REMEMBERED Messages opens no window. */
  let prevHash = '';
  if (!WINDOW) window.addEventListener('hashchange', e => { try { prevHash = new URL(e.oldURL).hash; } catch (err) { prevHash = ''; } });
  function bounce(ctx) {
    const asked = /^#(?:comms|messages)(?:\/|$)/.test(location.hash || ''), route = asked ? 'comms' + location.hash.replace(/^#(?:comms|messages)/, '').split('?')[0] : '';
    if (asked) openWindow(route);
    /* (A Console with no other area to go back to stays where it is.) */
    const areas = Shell.areas ? Shell.areas() : [];
    if (!areas.length) return;
    const root = (prevHash.replace(/^#\/?/, '').split(/[/?]/)[0]) || '';
    const back = prevHash && !/^#(?:comms|messages)(?:\/|$)/.test(prevHash) && (!Shell.has || Shell.has(root) || areas.includes(root)) ? prevHash : '#' + areas[0];
    if (location.hash === back) return;
    setTimeout(() => { if (!ctx.alive()) return; try { history.replaceState(history.state, '', back); } catch (e) { /* the route still draws */ } Shell.go(back); }, 0);
  }

  /* A message arrives while you are elsewhere: a preview you can answer from. */
  let preview = null;
  function maybePreview(p) {
    /* (The window's own list says what arrived; the preview is for the Console.) */
    if (WINDOW) return;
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

  /* ── The window's pieces (laid out by messages-window.js) ───────────────── */
  /* A person, drawn once: portrait, name, guild; the id a single quiet line (and not at all where the id is the
     only name known). The same content as the player card (frontend/playercard.js), built from the kit: that
     file and its sheet are not loaded in the Console page. */
  /* The id, then the tag, as the header says them ("1-61 · [OH]"); the dot rides with the tag and is hidden where the tag
     starts a line. */
  function idTag(id, tag) {
    if (!id && !tag) return null;
    if (!id || !tag) return id ? K.L(id, 'hint') : wrap1(tag, 'hint');
    const l = K.L(id, 'hint'), g = K.el('span', 'cc-glue'); g.append(K.el('span', 'cc-dot', '\u00b7\u00a0'), tag); l.append(' ', g);
    if (window.ChatCards && window.ChatCards.fitDown) window.ChatCards.fitDown(l, [], () => false);
    return l;
  }
  function person(pid, card, given, attrs, size, tag) {
    const known = [card && card.title, given].find(n => n && n !== pid) || '', name = nameOf(known || pid, pid), guild = masked(pid) ? '' : guildOf(card) || (tag ? '[' + tag + ']' : '');
    /* (In their side's colour: the one rule, sideOf.) */
    const n = who(name, pid, masked(pid) ? null : sideTone(pid)); n.classList.remove('el'); n.classList.add('ms-wrap'); if (n.firstChild && n.firstChild.classList) n.firstChild.classList.add('ms-wrap');
    const b = css(K.tight(face(pid, (card && card.pfp_attrs) || attrs, size || 32, name), css(flush(n, idTag(known && idText(pid) ? idText(pid) : '', guild ? K.up(guild) : '')), { flex: '1 1 0' })), { minHeight: '36px', alignItems: 'flex-start', gap: 'var(--spacing-md)' });
    b.classList.add('ms-person'); b.dataset.person = pid;
    return b;
  }
  function sideColumn(ctx, side, room, target, view, top, tail) {
    side.replaceChildren();
    const guild = hub.key;
    if (target.playerId || (room && room.section === 'direct' && room.player_id)) {
      const pid = target.playerId || room.player_id, ref = hub.refs.get(pid), card = ref && ref.card;
      /* (The window's own sections for this person stand first: what they are raiding now.) */
      if (top) put(side, top());
      /* The person card: their portrait large, name, guild tag, id and presence; their readings under it. */
      const who0 = person(pid, card, room && room.name, (room && room.pfp_attrs) || null, 56);
      who0.classList.add('ms-who');
      /* The name steps down a size before the name block would drop under the portrait (measured, never counted). */
      if (window.ChatCards && window.ChatCards.fitDown) window.ChatCards.fitDown(who0, ['ms-who-small'], n => { const a = n.firstChild, b = n.lastChild; return !!a && !!b && a !== b && b.offsetTop > a.offsetTop + 4; });
      if (hub.known && presenceOf(pid)) { const st0 = presenceOf(pid), l = css(K.tight(K.dot(st0), K.L(st0 === 'here' ? 'HERE NOW' : seenText(pid), st0 === 'here' && !WINDOW ? 'primary' : 'hint')), { gap: 'var(--spacing-xs)' }); l.dataset.seen = st0; put(who0.lastChild, l); }
      const s = K.sec('DIRECT', who0);
      /* A rival is said in their colour, with the word. */
      if (rival(pid)) {
        s.classList.add('sx-bad'); s.dataset.rival = '1'; put(s.lastChild, K.kv('STANCE', 'RIVAL', 'destructive'));
        /* (Where the window draws BETWEEN YOU, the count is said there, once.) */
        const hit = !tail && rivals.attacks && rivals.attacks.get(pid);
        if (hit) { const h = css(K.tight(K.L('HIT YOU', 'hint'), K.sp(), K.L(hit + (hit === 1 ? ' TIME' : ' TIMES'), 'destructive')), { flexWrap: 'wrap', columnGap: 'var(--spacing-sm)' }); h.firstChild.style.flex = 'none'; h.dataset.hit = String(hit); put(s.lastChild, h); }
      }
      for (const r of (card && card.rows) || []) put(s.lastChild, reading(r, { rival: rival(pid) }));
      /* Then ONE stack of their acts (SEND ALPHA, ADD POWER, INVITE, CHALLENGE, GAME PROFILE). */
      const named = nameOf([card && card.title, room && room.name].find(n => n && n !== pid) || pid, pid);
      /* (Then the window's own sections that follow the acts: what the two of you have done to each other.) */
      /* (C · Focus: in the window the card, then what is between you, then their acts.) */
      if (WINDOW) { s.dataset.direct = '1'; put(side, s, tail ? tail() : null, personDo(pid, named, card)); }
      else put(side, s, personDo(pid, named, card), tail ? tail() : null);
      if (!card) refsFor([pid]).then(n => { if (n && ctx.alive()) sideColumn(ctx, side, room, target, view, top, tail); });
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
      fill(here.lastChild, ...(hub.known ? on : all).slice(0, 6).map(m => { const pid = m.player_id || pidOf(m.user_id); return css(K.tight(m.is_self ? pp(pid, m.pfp_attrs, 16) : face(pid, m.pfp_attrs, 16, m.name), hub.known ? K.dot(m.presence.state === 'online' ? 'here' : 'away') : null, m.is_self ? (l => { l.classList.add('ms-name'); return l; })(wrap1(K.up(m.name), 'primary')) : (a => { a.classList.remove('el'); a.classList.add('ms-wrap', 'ms-name'); if (a.firstChild && a.firstChild.classList) a.firstChild.classList.add('ms-wrap'); return a; })(who(m.name, pid)), K.L(m.is_self ? 'YOU' : hide.on ? '' : K.up(m.tag || ''), 'hint')), { minHeight: '18px', alignItems: 'flex-start' }); }),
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
        ...((c && c.rows) || []).map(r => reading(r, { rival: rival(sel) })), hub.known && presenceOf(sel) ? K.kv('SEEN', seenText(sel)) : null, K.btn('MESSAGE', 'primary', () => ctx.go('#comms/dm/' + enc(sel))), status),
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

  /* What the Messages window (messages-window.js) lays out: the hub and the pieces it draws with. */
  const API = {
    WINDOW, hub, load, speakAs, gate, stalled, skeleton, watch, tell, listen, refsFor, nameRooms, readRivals, rival,
    conversation, entering, resolve, opening, invitation, sideColumn, person, manageView, newView, browseView, peopleView, searchView, identityView, connectionView,
    speakRows, identities, roomName, roomHash, named, aboutOf, objectOf, objectName, quietOf, listed, liveOf, heardAt, talkAt, presenceOf, seenText,
    speaker, mineId, sideOf, sideTone, nameOf, idText, pp, face, who, el1, wrap1, iconBtn, line, divider, reading, refTitle, planetSaid, guildOf, homeRoom, twins, unreadTotal, routeOf,
    hidden: () => hide.on, say, enc, STALE_MS, QUIET_KEY, cue, hhmm, playLine, learnAll,
    /* A face for a display name (a rally's answers are names): the player the window has seen under it. */
    faceOfName: name => { const pid = hide.byName.get(String(name || '').toLowerCase()); return pid ? { pid, attrs: faces.get(pid) || null } : null; },
    nameFor: pid => playerNames.get(pid) || (((hub.refs.get(pid) || {}).card || {}).title) || '',
    /* How often a rival attacked one of yours (the war lists' grudges), for BETWEEN YOU. */
    whole,
    hitsBy: pid => (rivals.attacks && rivals.attacks.get(pid)) || 0,
  };
  window.ConsoleMessages = API;

  Shell.register('comms', {
    title: 'Messages', about: 'Inbox, people, search, identity',
    subs: [['inbox', 'INBOX'], ['people', 'PEOPLE'], ['search', 'SEARCH'], ['identity', 'IDENTITY']],
    render(ctx) {
      /* The Console draws no conversation: it opens the Messages window there. */
      if (!WINDOW || !window.MessagesWindow) return bounce(ctx);
      window.MessagesWindow.render(ctx);
    },
  });
})();
