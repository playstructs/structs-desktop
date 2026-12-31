/* Structs Desktop — comms: the chat account, the conversations and the doors to them. No conversation is drawn here.
 *
 * One hub holds the chat account, the conversation list and the live events. A room is joined or made by SENDING,
 * never by opening. The Messages window (messages.html) draws it all in Structs.Tel (tel.css, tel*.js); the Console
 * loads this file for its unread count, its doors and the preview of an arriving message:
 *   Shell.messagesDock()                       the window
 *   Shell.messagesDock({objectId: '2-8812'})   that planet's conversation
 *   Shell.messagesDock({playerId: '1-61'})     a direct conversation
 *   Shell.messagesDock({roomId, guildId})      a room
 *   Shell.messagesDock({about: '4-1', playerId?})   where that object is talked about, with it attached
 *   #comms/…                                   the same route, in the window
 *   Shell.hideNames()                          whether names are hidden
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
  const GROUPS = WINDOW ? ['GAME', 'TALK', 'GO', 'CHANNEL', 'MODERATE'] : ['TALK', 'GO', 'GAME', 'CHANNEL', 'MODERATE'];
  const COMMANDS = [
    { c: '/me', arg: 'ACTION', say: 'Say what you do', g: 'TALK' },
    { c: '/help', arg: '', say: 'Every command, here', g: 'TALK' },
    { c: '/dm', arg: 'PLAYER', say: 'Message a player', g: 'GO', alias: ['/msg'] },
    { c: '/join', arg: 'CHANNEL', say: 'Open a channel by name', g: 'GO', alias: ['/j'] },
    { c: '/leave', arg: '', say: 'Leave this channel', g: 'GO', when: 'leave' },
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
    { c: '/compact', arg: '', say: 'One line a message', g: 'CHANNEL' },
    { c: '/mute', arg: '', say: 'Mute or unmute it', g: 'CHANNEL', when: 'joined' },
    { c: '/pin', arg: '', say: 'Pin the last message', g: 'CHANNEL', when: 'pin' },
    { c: '/unpin', arg: '', say: 'Unpin the newest pin', g: 'CHANNEL', when: 'pin' },
    { c: '/kick', arg: 'PLAYER [REASON]', say: 'Remove them from here', g: 'MODERATE', when: 'kick' },
    { c: '/ban', arg: 'PLAYER [REASON]', say: 'Ban them from here', g: 'MODERATE', when: 'ban' },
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
  /* (The marks a player typed, **so**, are taken off: here a message is a line of something else.) */
  /* (Alpha a person typed is written in grams, EXACTLY: "1,234α" is 1,234g, never a rounded reading.) */
  const clean = body => K.gramsIn(window.StructsChatText.flat(body).replace(/\s*[—–-]?\s*https?:\/\/structs\.app\/\S+/g, '').trim(), { exact: true });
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
  const menuMemo = new Map();
  const memo = (key, ms, read) => { const m = menuMemo.get(key); if (m && Date.now() - m.at < ms) return m.p; const p = Promise.resolve().then(read).catch(() => null); menuMemo.set(key, { at: Date.now(), p }); return p; };
  /* ── What may be done about a person, where their name was pressed ───────────────────────────────────────────────
     Groups, each only where it applies:
       usual  DM · PROFILE · PLANET · FLEET · SEND     (your own name: PROFILE · PLANET · FLEET)
       room   KICK · BAN                               (your power here kicks / bans, and theirs is under yours)
       guild  INVITE · KICK                            (not in your guild and your rank may invite; in it, under you)
     Data only: [key, label, act, tone, said]; the window draws the menu. draw(groups) is called at once, and again as
     the reads land (their card, the room's levels and members, your guild's levers and roster). alive() stops it. */
  function personActs(pid, text, room, draw, alive) {
    const self = pid === mineId(), net = hub.net || {}, guild = hub.key;
    const card = () => (hub.refs.get(pid) || {}).card || null, groups = { usual: [], room: [], guild: [] };
    const row = (key, label, act, tone, said) => [key, label, act, tone || null, said];
    const said = given => K.up(nameOf((card() && card().title !== pid && card().title) || given || text, pid));
    const paint = () => {
      if (!alive()) return;
      const c = card(), planet = c && /^2-\d{1,9}$/.test(c.planet_id || '') ? c.planet_id : '', fleet = c && /^9-\d{1,9}$/.test(c.fleet_id || '') ? c.fleet_id : '', name = said();
      groups.usual = [
        self ? null : row('dm', 'DM', () => Shell.go('#comms/dm/' + enc(pid)), null, 'Message ' + name),
        row('profile', 'PROFILE', () => Shell.dossier(pid), null, 'Open the profile of ' + name),
        planet ? row('planet', 'PLANET', () => Shell.map(planet), null, 'Their planet, ' + K.placeText(planet)) : null,
        fleet ? row('fleet', 'FLEET', () => Shell.map(fleet), null, 'Their fleet ' + fleet) : null,
        self ? null : row('send', 'SEND', () => window.CommsActs.send(pid, name), null, 'Send to ' + name),
      ].filter(Boolean);
      draw(groups);
    };
    paint();
    if (!card()) refsFor([pid]).then(paint).catch(() => {});
    if (self) return;
    /* The room's levels: your power and theirs (their Matrix id from the room's own members). */
    if (room && room.joined && net.user_id && (room.my_power == null || Number(room.my_power) > 0)) {
      Promise.all([memo('roles:' + guild + room.room_id, 30000, () => S.commsRoles(guild, room.room_id)), memo('members:' + guild + room.room_id, 30000, () => S.commsMembers(guild, room.room_id))]).then(([roles, mem]) => {
        if (!alive() || !roles) return;
        const lv = roles.levels || {}, users = lv.users || {}, base = Number(lv.users_default) || 0, power = u => (users[u] != null ? Number(users[u]) : base);
        const them = ((mem && mem.members) || []).find(m => m.player_id === pid && !m.is_self);
        if (!them || !them.user_id) return;
        const mine = power(net.user_id), theirs = power(them.user_id), kick = lv.kick != null ? Number(lv.kick) : 50, ban = lv.ban != null ? Number(lv.ban) : 50;
        const name = K.up(nameOf(them.name || text, pid)), where = roomName(room);
        const ticket = action => () => memberTicket(action, guild, room, net.user_id, them, name);
        groups.room = [theirs < mine && mine >= kick ? row('kick', 'KICK', ticket('kick'), 'destructive', 'Kick ' + name + ' from ' + where) : null,
          theirs < mine && mine >= ban ? row('ban', 'BAN', ticket('ban'), 'destructive', 'Ban ' + name + ' from ' + where) : null].filter(Boolean);
        paint();
      });
    }
    /* Your guild's levers (what your rank may do) and its roster (ranks); their guild from their profile. */
    memo('account', 60000, () => S.accountContext()).then(acct => {
      const gid = acct && /^0-\d{1,9}$/.test(acct.guild_id || '') ? acct.guild_id : null;
      if (!alive() || !gid || !PLAYER_ID.test(acct.player_id || '')) return null;
      return Promise.all([memo('profile:' + pid, 120000, () => S.playerProfile(pid)), memo('levers:' + gid, 60000, () => S.guildOverview(gid)), memo('roster:' + gid, 60000, () => S.guildMembers(gid))]).then(([prof, ov, roster]) => {
        const p = (prof && ((prof.entity && prof.entity.Player) || prof.player)) || null, lev = (ov && ov.levers) || {};
        if (!alive() || !p) return;
        const ours = p.guildId === gid, rows = (roster && roster.members) || [], rank = id => { const m = rows.find(x => x && x.player_id === id); return m && m.rank != null && Number.isFinite(Number(m.rank)) ? Number(m.rank) : null; };
        const mineR = rank(acct.player_id), theirR = rank(pid) != null ? rank(pid) : (Number.isFinite(Number(p.guildRank)) ? Number(p.guildRank) : null);
        const owner = !!ov && ov.owner === acct.player_id, below = ours && (owner || (mineR != null && theirR != null && theirR > mineR)), name = said();
        groups.guild = [!ours && lev.invite && lev.invite.ok === true ? row('invite', 'INVITE', () => window.CommsActs.invite(pid, name), null, 'Invite ' + name + ' to your guild') : null,
          ours && below && lev.kick && lev.kick.ok === true && ov.owner !== pid ? row('kick', 'KICK', () => window.CommsActs.guildKick(pid, name, gid), 'destructive', 'Remove ' + name + ' from your guild') : null].filter(Boolean);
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
  const line = (...kids) => css(K.tight(...kids), { minHeight: '14px', gap: 'var(--spacing-sm)' });
  /* A label that may be cut by its box says its whole text (title and spoken name). */
  const el1 = (text, t) => { const l = K.L(text, t), full = String(text == null ? '' : text); l.classList.add('el'); l.title = full; if (full) l.setAttribute('aria-label', full); return l; };
  /* People coming and going: one quiet line for a run of the same thing, each person named. */
  const whoOf = m => (m.self ? 'YOU' : nameOf(m.sender_name || pidOf(m.sender) || m.sender || '—', m.player_id || pidOf(m.sender)));
  /* Machine lines: a proof found or sent. A run of them is one quiet line. */
  const machine = m => !!(m && m.work && m.work.kind !== 'offer');
  /* When a run of quiet lines happened: its last time on one day; "SEP 29 TO OCT 15" when it crosses days (M4). */
  const runWhen = run => { const a = dayOf(run[0].ts), b = dayOf(run[run.length - 1].ts); return a === b ? hhmm(run[run.length - 1].ts) : a + ' TO ' + b; };
  /* A quiet line that is only what happened: joined, left, the room named, the topic changed, a message removed. */
  const quietLine = m => !!m && !m.local && (m.kind === 'event' || m.gone || (m.kind === 'notice' && m.body === 'message removed'));
  const removed = m => !!m.gone || (m.kind === 'notice' && m.body === 'message removed');
  /* A person or an object in an action line, by name (an id only when no name is known). */
  const personSaid = pid => (pid === mineId() ? 'YOU' : nameOf(playerNames.get(pid) || ((hub.refs.get(pid) || {}).card || {}).title || pid, pid));
  const objectSaid = id => (/^(2|9)-\d{1,9}$/.test(id || '') ? objectName(id) : PLAYER_ID.test(id || '') ? personSaid(id) : String(id || ''));
  /* An emote (/me, and TELL #ROOM) is a play line: its icon read from its first word. */
  const EMOTE_KIND = [[/^(claimed|launched|raided|raiding)\b/i, 'claim'], [/^(is defending|defended|responded|is responding)\b/i, 'defend'], [/^(is hashing|hashed)\b/i, 'hash'], [/^(covered|added power)\b/i, 'covered'], [/^sent\b/i, 'send']];
  const emoteKind = body => { for (const [re, k] of EMOTE_KIND) if (re.test(String(body || '').trim())) return k; return 'act'; };
  function iconBtn(icon, label, act, size) {
    const a = K.el('a'); a.href = '#'; a.setAttribute('role', 'button'); a.setAttribute('aria-label', label);
    put(a, K.ic(icon, size || 'sm', 'accent-secondary'));
    a.addEventListener('click', e => { e.preventDefault(); act(e); });
    return a;
  }

  /* ── The hub: who we speak as, the conversations, the live events ───────── */
  const hub = { status: null, net: null, key: null, rooms: [], rally: null, activity: {}, at: 0, presence: {}, known: false, sharing: null, health: { ok: true }, steps: null, typing: {},
    handlers: new Set(), viewing: new Map(), browsed: new Map(), refs: new Map(), sent: [], drafts: new Map(), me: null, stops: null, selfName: '', draft: null,
    /* A window opened for one identity (`?as=1-271`) speaks only as that player: set by tel-window.js. */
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
      if (!hide.rooms.has(room.room_id)) hide.rooms.set(room.room_id, 'CHANNEL ' + (hide.rooms.size + 1));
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
    if (room.invited_by) return (room.invited && PLAYER_ID.test(room.player_id || '') ? '' : 'CHANNEL FROM ') + nameOf(room.invited_by, room.player_id);
    if (room.invited && !room.joined) return 'UNNAMED CHANNEL';
    const n = Number(room.members) || 0;
    return n > 1 ? 'CHANNEL OF ' + K.num(n) : 'EMPTY CHANNEL';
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
    /* A second conversation with one player, where only the first was ever spoken in. */
    if (room.section === 'direct' && room.player_id && !talkAt(room) && hub.rooms.some(q => q !== room && q.joined && q.section === 'direct' && q.player_id === room.player_id && talkAt(q))) return 'empty';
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
  const planetName = id => (id[0] === '2' ? planetSaid(id) : '');
  function nameRooms() {
    if (!hub.net || !hub.net.logged_in || !hub.loaded) return;
    const key0 = hub.key, me = mineId(), home = (hub.me && hub.me.planet_id) || '';
    const ids = [...new Set(hub.rooms.filter(r => listed(r) && (r.joined || r.invited)).map(aboutOf).filter(Boolean))];
    const key = [key0, me, home].concat(ids).join(' ');
    if (key === namedFor) return;
    namedFor = key;
    Promise.resolve(K.places.need(ids.concat(home ? [home] : []).filter(id => K.places.is(id)))).catch(() => {}).then(async () => {
      const alike = new Set(ids.map(planetName).filter((n, i, all) => n && all.indexOf(n) !== i));
      await refsFor(ids.filter(id => id[0] === '9' || !planetSaid(id) || alike.has(planetName(id))).concat(me ? [me] : []));
      /* (Two planets of one owner read alike: where they live now says which is the old one.) */
      const own = new Map(); for (const id of ids) { const o = ((hub.refs.get(id) || {}).card || {}).owner; if (id[0] === '2' && o && PLAYER_ID.test(o.id || '')) own.set(o.id, (own.get(o.id) || 0) + 1); }
      await refsFor([...own].filter(([, n]) => n > 1).map(([p]) => p));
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
  function maybePreview(p) {
    /* (The window's own list says what arrived; the preview is for the Console.) */
    if (WINDOW) return;
    const room = hub.rooms.find(r => r.room_id === p.room_id);
    if (!room || room.muted || !listed(room) || !hub.net || !hub.net.logged_in || [...hub.viewing].some(([box, id]) => (box.isConnected ? id === room.room_id : (hub.viewing.delete(box), false)))) return;
    const m = (p.messages || []).filter(x => !x.self && Date.now() - x.ts < 60000 && (room.section === 'direct' || x.mentions_me)).pop();
    if (!m || Shell.state.floats.size) return;
    const net = hub.net, guild = hub.key;
    Shell.float({ x: -4, y: 44, w: 268, h: 150, render(fit, close) {
      fit.dataset.preview = room.room_id;
      const status = K.col();
      const comp = window.CommsComposer({ small: true, ph: 'Reply', onSend: async text => {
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

  const PHASE = { live: ['CONNECTED', 'default'], idle: ['CONNECTED', 'default'], stalled: ['STALLED', 'warning'], connecting: ['SIGNING IN', 'warning'], expired: ['EXPIRED', 'destructive'], signed_out: ['SIGNED OUT', 'destructive'] };
  /* How close the lines stand (the player's own setting, kept on this machine): cozy, or compact. */
  const DENSITY_KEY = 'structs.console.mw-density';
  const density = () => { try { return localStorage.getItem(DENSITY_KEY) === 'compact' ? 'compact' : 'cozy'; } catch (e) { return 'cozy'; } };
  const setDensity = d => { try { localStorage.setItem(DENSITY_KEY, d); } catch (e) { /* private mode */ } tell('hub::density'); };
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

  /* What the window's files (composer.js, comms-acts.js, tel*.js) read from here. */
  window.Comms = { ANY_ID, COMMANDS, EVENTS, GROUPS, ICONS, KIND_OF, LIVE, MONTHS, PHASE, PINGS, PING_KINDS, PING_WORD, PLAYER_ID, QUICK, QUIET_KEY, RECENT_KEY, SIM_FRESH_MS, SIM_STALE_MS, STALE_MS, WINDOW, about, aboutOf, carried, carry, clean, commandOf, countSoon, css, cue, dayOf, density, destinations, dispatch, el1, emoteKind, enc, entering, faces, fill, fleetSaid, gUnit, guildOf, hhmm, hide, homeRoom, hub, iconBtn, idText, identities, idsIn, imageKind, inp, isLine, learn, learnAll, line, listed, listen, liveOf, load, machine, masked, memberTicket, memo, menuMemo, mineId, nameOf, nameRooms, named, objectOf, objectSaid, openWindow, opening, pad, personActs, personSaid, phaseOf, pidOf, planetSaid, playerNames, pp, presenceOf, put, quietLine, quietOf, rawFile, readRivals, recent, refTitle, refsFor, removed, resolve, rival, rivals, roomHash, roomName, runWhen, say, setDensity, setHide, sideOf, sideTone, speakAs, speaker, talkAt, tell, twins, unnamed, watch, when, whoOf,
    hidden: () => hide.on,
    /* A face for a display name (a rally's answers are names): the player the window has seen under it. */
    faceOfName: name => { const pid = hide.byName.get(String(name || '').toLowerCase()); return pid ? { pid, attrs: faces.get(pid) || null } : null; },
    /* Whether another player the window has seen goes by the same name. */
    namesake: pid => { const n = K.up(playerNames.get(pid) || ''); return !!n && [...playerNames].some(([id, m]) => id !== pid && K.up(m || '') === n); },
    nameFor: pid => playerNames.get(pid) || (((hub.refs.get(pid) || {}).card || {}).title) || '',
    /* How often a rival attacked one of yours (the war lists' grudges). */
    hitsBy: pid => (rivals.attacks && rivals.attacks.get(pid)) || 0,
  };

  Shell.register('comms', {
    title: 'Messages', about: 'Inbox, people, search, identity',
    subs: [['inbox', 'INBOX'], ['people', 'PEOPLE'], ['search', 'SEARCH'], ['identity', 'IDENTITY']],
    render(ctx) {
      /* The Console draws no conversation: it opens the Messages window there. */
      if (!WINDOW || !window.TelWindow) return bounce(ctx);
      window.TelWindow.render(ctx);
    },
  });
})();
