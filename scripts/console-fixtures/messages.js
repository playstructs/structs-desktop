/* Sample data for Messages: the chat account, its conversations and what the
 * commands answer, in the shapes the desktop app returns (src-tauri/src/matrix). */
(function () {
  'use strict';
  const HS = 'matrix.oh.test', ME = '@1-194:' + HS, now = Date.now(), min = 60000;
  const face = head => JSON.stringify({ background: 1, arms: 1, body: 1, neck: 1, head }), PFP = face(1);
  const net = (key, asPlayer, on) => ({ guild_id: key, as_player: asPlayer, guild_name: 'Orbital Hydro', tag: 'OH', homeserver: 'https://' + HS, active: true, logged_in: on,
    user_id: on ? '@' + (asPlayer || '1-194') + ':' + HS : null, state: on ? 'live' : 'idle', since_ms: now - 58 * min, reason: null, step: null, next_try_ms: null });
  const room = (id, name, section, more) => Object.assign({ room_id: '!' + id + ':' + HS, name, members: 2, joined: true, invited: false, encrypted: false, muted: false, superseded: false, my_power: 0,
    can_redact_others: false, can_pin_messages: false, default_pin: false, system: false, sim_match: false, pinned: [], unread: 0, mention: false, created_ts: now - 40 * 24 * 60 * min, section, icon: section === 'direct' ? 'icon-member' : 'icon-info' }, more || {});
  const R = {
    guild: room('guild', 'Orbital Hydro', 'local', { canonical_alias: '#orbital-hydro:' + HS, topic: 'Guild channel', members: 5078, unread: 2, home_rank: 0, default_pin: true, icon: 'icon-guild', pinned: ['$g1'], can_pin_messages: true }),
    cluster: room('cluster', 'Cluster', 'local', { canonical_alias: '#cluster:' + HS, members: 38, unread: 6 }),
    ash: room('ash', 'Ashfall 2-8812', 'local', { canonical_alias: '#planet-2-8812:' + HS, members: 31, icon: 'icon-planet' }),
    wing: room('wing', 'Water Wing', 'local', { members: 4, my_power: 100, can_redact_others: true, can_pin_messages: true }),
    tern: room('tern', 'Tern', 'direct', { unread: 1, mention: true, player_id: '1-61', pfp_attrs: PFP }),
    sable: room('sable', 'Sable', 'direct', { player_id: '1-1204' }),
    trade: room('trade', 'Trade', 'galaxy', { canonical_alias: '#trade:matrix.sn.test', members: 3208, muted: true }),
    war: room('war', 'War Room', 'invite', { joined: false, invited: true, invited_by: 'Tern', members: 31 }),
    bus: room('bus', 'Work bus', 'local', { system: true, unread: 400 }),
  };
  const msg = (id, who, body, ago, more) => Object.assign({ event_id: '$' + id, sender: '@' + who.id + ':' + HS, sender_name: who.name, sender_tag: who.tag, body, kind: 'text', self: who.id === '1-194', admin: false, ts: now - ago * min, player_id: who.id }, who.pfp ? { pfp_attrs: who.pfp } : {}, more || {});
  /* A player with no portrait of their own carries none anywhere (Sable). */
  const TERN = { id: '1-61', name: 'Tern', tag: 'OH', pfp: PFP }, ILEX = { id: '1-322', name: 'Ilex', tag: 'OH', pfp: face(3) }, YOU = { id: '1-194', name: 'Marrow', tag: 'OH', pfp: face(4) }, SABLE = { id: '1-1204', name: 'Sable', tag: 'TW', pfp: null };
  const WREN = { id: '1-405', name: 'Wren', tag: 'OH', pfp: null };
  const T = {
    [R.guild.room_id]: [
      msg('g0', TERN, 'Old news from yesterday.', 26 * 60),
      msg('g1', TERN, 'North Ring is full. Sending the arrivals to Dockside. Watch 2-8812.', 30, { reactions: [{ key: ':raid:', count: 3, mine: true, who: ['Tern', 'Ilex', 'Marrow'] }, { key: ':defend:', count: 1, mine: false, who: ['Wren'] }] }),
      msg('g1b', TERN, 'Water fleets only.', 29),
      msg('g2', ILEX, 'Two starfighters on station. Who has the proof?', 20, { reply_to: '$g1', reply_sender: 'Tern', reply_excerpt: 'North Ring is full.' }),
      msg('t1', YOU, 'Mine. 64% and climbing.', 19, { thread_root: '$g2' }),
      msg('t2', TERN, 'Cluster, give it everything.', 18, { thread_root: '$g2' }),
      msg('t3', ILEX, 'Slots sent. Two of mine.', 15, { thread_root: '$g2' }),
      msg('g3', YOU, 'Dockside is clear, send them over.', 14),
      msg('g4', ILEX, 'Need power · 4-4 · use Dockside', 12, { ping: { v: 1, kind: 'need_power', subject: { kind: 'substation', id: '4-4' }, refs: [], note: 'use Dockside' } }),
      msg('g5', TERN, '<img src=x onerror=alert(1)> <b>bold</b>', 8, { edited: true }),
      msg('g6', ILEX, 'message removed', 6, { kind: 'notice' }),
      msg('g7', ILEX, 'Eyes on the shield.', 2, { mentions_me: true, mxc: 'mxc://' + HS + '/shield', width: 320, height: 200 }),
    ],
    [R.cluster.room_id]: [
      msg('c1', YOU, 'Raid proof is too hard alone.', 9, { work: { kind: 'offer', task: 'RAID', object: '9-194', block_start: 2612000, target: '2-8812', difficulty: 28000 } }),
      msg('c2', ILEX, 'RAID 9-194 proof', 3, { work: { kind: 'done', task: 'RAID', object: '9-194', block_start: 2611000, target: '2-8812', difficulty: 28000, tx: 'AB'.repeat(32), helper: '1-322' } }),
    ],
    [R.ash.room_id]: [msg('a1', TERN, 'Two of their starfighters just left.', 5)],
    [R.wing.room_id]: [
      msg('wj1', ILEX, 'joined', 50, { kind: 'event' }), msg('wj2', SABLE, 'joined', 49, { kind: 'event' }), msg('wj3', WREN, 'joined', 48, { kind: 'event' }),
      msg('wl1', SABLE, 'left', 30, { kind: 'event' }),
      msg('w1', ILEX, 'Selling ore, message me.', 4),
      msg('wj4', TERN, 'joined', 3, { kind: 'event' })],
    [R.tern.room_id]: [
      msg('d1', TERN, 'Mirror match while we wait?', 7, { sim: { v: 1, kind: 'challenge', battle: 'mirror-1', name: 'Mirror match', difficulty: 'hard', block_ms: 6000, units: [9, 9], link: 'https://structs.app/sim/mirror-1' } }),
      msg('d2', TERN, 'Can you cover Dockside?', 1, { mentions_me: true }),
    ],
    [R.sable.room_id]: [msg('s1', SABLE, 'I can cover North Ring until tonight. Take 10-88.', 11)],
    [R.trade.room_id]: [],
  };
  const REFS = {
    '2-8812': { id: '2-8812', kind: 'planet', icon: 'icon-planet', title: 'Ashfall 2-8812', subtitle: 'Owned by [CW] Kestrel', rows: [{ label: 'Shield', value: '62' }, { label: 'Ore', value: '418g' }, { label: 'Structs', value: '9/16' }, { label: 'Status', value: 'underRaid' }],
      owner: { id: '1-88', name: 'Kestrel', tag: 'CW', pfp_attrs: null }, shield: 62, ore_text: '418g', structs_text: '9 / 16', raided: true, planet_id: '2-8812', actions: [{ key: 'watch_planet', label: 'Watch', icon: 'icon-planet' }] },
    '1-61': { id: '1-61', kind: 'player', icon: 'icon-member', title: 'Tern', subtitle: '[OH] Orbital Hydro', pfp_attrs: PFP, rows: [{ label: 'Alpha', value: '1,204' }, { label: 'Energy', value: '9.2 kW' }], charge: 40, planet_id: '2-61', fleet_id: '9-61', actions: [{ key: 'message', label: 'Message', icon: 'icon-member' }] },
    '1-322': { id: '1-322', kind: 'player', icon: 'icon-member', title: 'Ilex', subtitle: '[OH] Orbital Hydro', pfp_attrs: PFP, rows: [{ label: 'Alpha', value: '88' }, { label: 'Energy', value: '1.1 kW' }], charge: 3, planet_id: '2-322', fleet_id: '', actions: [] },
    '4-4': { id: '4-4', kind: 'substation', icon: 'icon-beacon', title: 'North Ring', subtitle: 'Power distribution', rows: [{ label: 'Capacity', value: '9.6 kW' }, { label: 'Load', value: '9.2 kW' }, { label: 'Connections', value: '41' }], capacity_mw: 9600000, load_mw: 9200000, capacity_text: '9.6 kW', load_text: '9.2 kW', connections: 41 },
    '10-88': { id: '10-88', kind: 'provider', icon: 'icon-transfers', title: 'Provider 10-88', subtitle: 'Energy provider', rows: [{ label: 'Rate', value: '1 ualpha per mW per block' }, { label: 'Capacity', value: '100 W – 500 W' }, { label: 'Duration', value: '100 – 1,000 blocks' }, { label: 'Market', value: 'Open' }],
      owner: { id: '1-1204', name: 'Sable', tag: 'TW', pfp_attrs: null }, policy: 'open', provider: { rate_amount: 1, rate_denom: 'ualpha', denom_label: 'ualpha', capacity_min: 100000, capacity_max: 500000, capacity_min_text: '100 W', capacity_max_text: '500 W', duration_min: 100, duration_max: 1000, duration_min_text: '100', duration_max_text: '1,000', open: true }, actions: [{ key: 'agreement', label: 'Rent', icon: 'icon-transfers' }] },
  };
  const member = (who, self, state) => ({ user_id: '@' + who.id + ':' + HS, name: who.name, player_id: who.id, tag: who.tag, pfp_attrs: who.pfp || null, is_self: !!self, presence: state ? { state, last_active_ago: 12 * min } : null });
  let sent = 0;
  const clone = v => JSON.parse(JSON.stringify(v));
  window.__MSG__ = { HS, ME, R, T, REFS };
  Object.assign(window.__FIX__, {
    matrix_unread: () => ({ count: Object.values(R).filter(r => r.joined && !r.system).reduce((n, r) => n + r.unread, 0), mention: true }),
    matrix_status: a => ({ networks: [a.asPlayer ? net('0-1#' + a.asPlayer, a.asPlayer, a.asPlayer === '1-271') : net('0-1', null, true)], selected: a.asPlayer ? '0-1#' + a.asPlayer : '0-1', as_player: a.asPlayer || null, profile: a.asPlayer ? { user_id: '@' + a.asPlayer + ':' + HS, display_name: 'Vanta-017', pfp_attrs: null, tag: 'OH', avatar_published: false } : { user_id: ME, display_name: 'Marrow', pfp_attrs: YOU.pfp, tag: 'OH', avatar_published: true }, resources: null, error: null }),
    desktop_account_context: { player_id: '1-194', name: 'Marrow', guild_id: '0-1', guild_name: 'Orbital Hydro', planet_id: '2-223' },
    matrix_state: { identities: { '0-1': { key: '0-1', phase: 'live', since_ms: now - 58 * min, as_player: null, user_id: ME, capabilities: { read: true, send: true, rooms_on: HS, speaking_as: '1-194' } },
      '0-1#1-271': { key: '0-1#1-271', phase: 'live', since_ms: now - 41 * min, as_player: '1-271', user_id: '@1-271:' + HS, capabilities: { read: true, send: true, rooms_on: HS, speaking_as: '1-271' } },
      '0-1#1-272': { key: '0-1#1-272', phase: 'signed_out', since_ms: now - 5 * min, as_player: '1-272', capabilities: { read: false, send: false } } }, unread: { count: 9, mention: true }, seq: 7 },
    mcp_roster: { rows: [{ player_id: '1-194', role: 'primary', name: 'Marrow' }, { player_id: '1-271', role: 'raider', name: 'Vanta-017' }, { player_id: '1-272', role: 'productive', name: 'Vanta-044' }], read_at_ms: now },
    matrix_rooms: a => clone({ guild_id: a.guildId, rooms: a.guildId === '0-1' ? Object.values(R) : [R.cluster], rally_room_id: R.guild.room_id }),
    matrix_presence: { sharing: true, status: 'On station', known: true, presence: { '1-61': { state: 'online', currently_active: true }, '1-322': { state: 'unavailable', last_active_ago: 12 * min }, '1-1204': { state: 'offline' } } },
    matrix_timeline: a => clone({ room: Object.values(R).find(r => r.room_id === a.roomId) || null, messages: T[a.roomId] || [], seen: a.roomId === R.guild.room_id ? { event_id: '$g3', names: ['Ilex', 'Tern'] } : null }),
    matrix_backfill: a => ({ room_id: a.roomId, actor: a.expectedActor, messages: [msg('old1', TERN, 'From before.', 3 * 24 * 60)], more: false, next: null }),
    matrix_message_context: a => ({ room_id: a.roomId, event_id: a.eventId, actor: a.expectedActor, messages: (T[a.roomId] || []).filter(m => !m.thread_root).slice(0, 4), earlier: null, later: 'tok' }),
    matrix_thread_page: a => ({ actor: a.expectedActor, room_id: a.roomId, event_id: a.eventId, messages: (T[a.roomId] || []).filter(m => m.event_id === a.eventId || m.thread_root === a.eventId), next_batch: null }),
    matrix_refs: a => ({ refs: a.ids.map(id => REFS[id]).filter(Boolean) }),
    matrix_mark_read: { ok: true },
    matrix_send: a => ({ event_id: '$sent' + (++sent), msgtype: 'm.text', mentioned: 0 }),
    matrix_thread_reply: a => ({ event_id: '$sent' + (++sent) }),
    matrix_react: a => ({ ok: true, reactions: a.on ? [{ key: a.key, count: 1, mine: true, who: ['Marrow'] }] : [{ key: ':defend:', count: 1, mine: false, who: ['Wren'] }] }),
    matrix_edit: a => ({ ok: true, event_id: '$edit1' }),
    matrix_redact: { ok: true },
    matrix_pin: a => ({ ok: true, pinned: a.pin ? ['$g1', a.eventId] : [] }),
    matrix_mute: a => ({ ok: true, muted: a.muted }),
    matrix_room_pin: a => ({ ok: true, room_id: a.roomId, pinned: a.pinned }),
    matrix_join: { ok: true },
    matrix_leave: { ok: true },
    matrix_dm: a => ({ room_id: '!dm-' + a.playerId + ':' + HS, user_id: '@' + a.playerId + ':' + HS, player_id: a.playerId }),
    matrix_group: a => ({ room_id: '!group:' + HS, invited: a.playerIds.length }),
    matrix_members: a => ({ members: [member(YOU, true, 'online'), member(TERN, false, 'online'), member(ILEX, false, 'unavailable'), member(SABLE, false, 'offline')] }),
    matrix_room_roles: a => ({ levels: { users: { [ME]: 100, ['@1-322:' + HS]: 50 }, users_default: 0, kick: 50, ban: 50, invite: 0, redact: 50 }, create: { sender: ME }, actor: ME, actor_membership: 'join', room_id: a.roomId }),
    matrix_membership: a => ({ ok: true, room_id: a.roomId, user_id: a.userId, action: a.action }),
    matrix_room_role_set: a => ({ ok: true, event_id: '$role', user_id: a.userId, room_id: a.roomId }),
    matrix_pinned: a => ({ room_id: a.roomId, messages: [T[R.guild.room_id][1]] }),
    matrix_search: a => ({ actor: a.expectedActor, query: a.query, next_batch: a.nextBatch ? null : 'page2', hits: [{ room_id: R.guild.room_id, room_name: 'Orbital Hydro', message: T[R.guild.room_id][1] }, { room_id: R.tern.room_id, room_name: 'Tern', message: T[R.tern.room_id][1] }] }),
    matrix_people: a => ({ people: [{ player_id: '1-61', username: 'Tern', tag: 'OH', guild_id: '0-1', pfp_attrs: PFP }, { player_id: '1-322', username: 'Ilex', tag: 'OH', guild_id: '0-1', pfp_attrs: ILEX.pfp }, { player_id: '1-1204', username: 'Sable', tag: 'TW', guild_id: '0-7', pfp_attrs: null }, { player_id: '1-9914', username: 'Tern', tag: 'CW', guild_id: '0-9', pfp_attrs: null }]
      .filter(p => !a.query || p.username.toLowerCase().includes(a.query.toLowerCase()) || p.player_id.includes(a.query)) }),
    matrix_status_sharing: a => ({ enabled: a.enabled, status: a.enabled ? 'On station' : null }),
    matrix_servers: { servers: [{ guild_id: '0-1', name: 'Orbital Hydro', tag: 'OH', server: HS, mine: true }, { guild_id: '0-7', name: 'SN Corp', tag: 'SN.C', server: 'matrix.sn.test', mine: false }] },
    matrix_browse: a => clone({ guild_id: a.guildId, server: a.server, next_batch: null, directory_available: true, rooms: [R.guild, R.cluster, room('recruits', 'Recruits', 'local', { joined: false, canonical_alias: '#recruits:' + HS, members: 940 })].filter(r => !a.query || r.name.toLowerCase().includes(a.query.toLowerCase())) }),
    matrix_object_room: a => (a.objectId === '2-8812' ? { connected: true, alias: '#planet-2-8812:' + HS, can_create: false, room_id: R.ash.room_id, joined: true, guild_id: a.guildId, server_name: HS }
      : { connected: true, alias: '#planet-' + a.objectId + ':' + HS, can_create: true, room_id: null, joined: false, guild_id: a.guildId, server_name: HS }),
    matrix_object_room_create: a => ({ room_id: '!obj-' + a.objectId + ':' + HS, created: true, joined: true, server_name: HS }),
    matrix_ping_post: a => ({ event_id: '$ping1', room_id: a.room, posted: [{ event_id: '$ping1', room_id: a.room }], guild_id: a.guild_id, ping: { v: 1, kind: a.kind, subject: a.subject, refs: a.refs, note: a.words }, body: 'Ping' }),
    matrix_work_status: a => ({ known: true, live: true, current: 2612000 }),
    matrix_work_accept: a => ({ ok: true, object: a.objectId, task: a.task }),
    matrix_sim_thread: a => ({ guild_id: a.guildId, room_id: a.roomId, room_name: 'Tern', event_id: a.eventId, me: ME, author: { sender: '@1-61:' + HS, name: 'Tern', tag: 'OH', player_id: '1-61', pfp_attrs: PFP, self: false }, ts: now - 7 * min,
      frame: T[R.tern.room_id][0].sim, ladder: [{ rank: 1, sender: '@1-61:' + HS, name: 'Tern', player_id: '1-61', pfp_attrs: PFP, ts: now, event_id: '$r1', result: 'x', outcome: { verdict: 'Victory', time: '02:10', lost: 1, current: true } }], reply_count: 0, replies: [], live: null }),
    sim_challenge_open: null,
    sim_address_open: null,
    matrix_agreement_open: a => ({ tx: 'ABC123', message: 'Agreement opened' }),
    matrix_media: a => ({ data_url: 'data:image/png;base64,iVBORw0KGgo=', mime: 'image/png' }),
    matrix_connect: { ok: true, steps: [] },
    matrix_disconnect: { ok: true },
    matrix_open_as: a => ({ player_id: a.playerId, window: 'chat-' + a.playerId }),
  });
})();
