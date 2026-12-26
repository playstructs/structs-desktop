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
    guild: room('guild', 'Orbital Hydro', 'local', { canonical_alias: '#orbital-hydro:' + HS, topic: 'Guild channel', members: 5078, unread: 2, home_rank: 1, default_pin: true, icon: 'icon-guild', pinned: ['$g1'], can_pin_messages: true }),
    /* The Structs-wide channel: pinned first, and nothing in it but proofs for weeks (the room summary counts nobody). */
    proofs: room('proofs', 'SN Corp', 'galaxy', { canonical_alias: '#sn-corp:matrix.sn.test', members: 0, home_rank: 0, default_pin: true }),
    cluster: room('cluster', 'Cluster', 'local', { canonical_alias: '#cluster:' + HS, members: 38, unread: 6 }),
    ash: room('ash', 'Ashfall 2-8812', 'local', { canonical_alias: '#planet-2-8812:' + HS, members: 31, icon: 'icon-planet' }),
    wing: room('wing', 'Water Wing', 'local', { members: 0, my_power: 100, can_redact_others: true, can_pin_messages: true }),
    tern: room('tern', 'Tern', 'direct', { unread: 1, mention: true, player_id: '1-61', pfp_attrs: PFP }),
    sable: room('sable', 'Sable', 'direct', { player_id: '1-1204' }),
    /* A rival's direct conversation (a grudge in mcp_war_bundle; raiding Oymop Major in mcp_raids). */
    kestrel: room('kestrel', 'Kestrel', 'direct', { player_id: '1-88' }),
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
    [R.proofs.room_id]: [
      msg('p0', TERN, 'Anyone running the late shift?', 70 * 24 * 60),
      msg('p1', ILEX, 'MINE 5-12 proof', 9, { work: { kind: 'found', task: 'MINE', object: '5-12', block_start: 2611000, difficulty: 28000 } }),
      msg('p2', ILEX, 'MINE 5-12 proof', 8, { work: { kind: 'found', task: 'MINE', object: '5-12', block_start: 2611100, difficulty: 28000 } }),
      msg('p3', TERN, 'REFINE 5-13 proof', 7, { work: { kind: 'done', task: 'REFINE', object: '5-13', block_start: 2611200, difficulty: 28000, tx: 'CD'.repeat(32), helper: '1-61' } }),
      msg('p4', ILEX, 'MINE 5-12 proof', 6, { work: { kind: 'found', task: 'MINE', object: '5-12', block_start: 2611300, difficulty: 28000 } }),
    ],
    [R.wing.room_id]: [
      msg('wj1', ILEX, 'joined', 50, { kind: 'event' }), msg('wj2', SABLE, 'joined', 49, { kind: 'event' }), msg('wj3', WREN, 'joined', 48, { kind: 'event' }),
      msg('wl1', SABLE, 'left', 30, { kind: 'event' }),
      msg('w1', ILEX, 'Selling ore, message me.', 4),
      msg('wj4', TERN, 'joined', 3, { kind: 'event' })],
    [R.tern.room_id]: [
      msg('d1', TERN, 'Mirror match · Hard · 9 v 9 — https://structs.app/sim/mirror-1', 7, { sim: { v: 1, kind: 'challenge', battle: 'mirror-1', name: 'Mirror match', difficulty: 'hard', block_ms: 6000, units: [9, 9], link: 'https://structs.app/sim/mirror-1' } }),
      msg('d2', TERN, 'Can you cover Dockside?', 3, { mentions_me: true }),
    ],
    [R.kestrel.room_id]: [msg('ke1', { id: '1-88', name: 'Kestrel', tag: 'CW', pfp: null }, 'Nice planet. Shame about the fleet.', 4)],
    [R.sable.room_id]: [msg('s1', SABLE, 'I can cover North Ring until tonight. Take 10-88.', 11), msg('s2', SABLE, 'Or the big one, 10-90. Guild only: 10-91.', 10)],
    [R.trade.room_id]: [msg('tr1', SABLE, 'Buying ore, any amount.', 3 * 24 * 60)],
  };
  const REFS = {
    '2-8812': { id: '2-8812', kind: 'planet', icon: 'icon-planet', title: 'Ashfall 2-8812', subtitle: 'Owned by [CW] Kestrel', rows: [{ label: 'Shield', value: '62' }, { label: 'Ore', value: '418g' }, { label: 'Structs', value: '9/16' }, { label: 'Status', value: 'underRaid' }],
      owner: { id: '1-88', name: 'Kestrel', tag: 'CW', pfp_attrs: null }, shield: 62, ore_text: '418g', structs_text: '9 / 16', raided: true, planet_id: '2-8812', actions: [{ key: 'watch_planet', label: 'Watch', icon: 'icon-planet' }] },
    '1-61': { id: '1-61', kind: 'player', icon: 'icon-member', title: 'Tern', subtitle: '[OH] PID #1-61', pfp_attrs: PFP, rows: [{ label: 'Alpha', value: '1.20kg' }, /* matrix/refs.rs energy_row: draw over own capacity + the station's share carries the state. */ { label: 'Energy', value: '9.2KW/2.88KW', state: 'short of power' }], charge: 40, planet_id: '2-61', fleet_id: '9-61', actions: [{ key: 'message', label: 'Message', icon: 'icon-member' }] },
    '1-322': { id: '1-322', kind: 'player', icon: 'icon-member', title: 'Ilex', subtitle: '[OH] Orbital Hydro', pfp_attrs: PFP, rows: [{ label: 'Alpha', value: '88' }, { label: 'Energy', value: '1.1 kW' }], charge: 3, planet_id: '2-322', fleet_id: '', actions: [] },
    '4-4': { id: '4-4', kind: 'substation', icon: 'icon-beacon', title: 'North Ring', subtitle: 'Power distribution', rows: [{ label: 'Capacity', value: '9.6 kW' }, { label: 'Load', value: '9.2 kW' }, { label: 'Each gets', value: '234W' }, { label: 'Connections', value: '41' }], capacity_mw: 9600000, load_mw: 9200000, capacity_text: '9.6 kW', load_text: '9.2 kW', load_pct: '96', connections: 41 },
    /* Offers as the app names them: capacity in milliwatts, the rate in base units per milliwatt per block. */
    '10-88': { id: '10-88', kind: 'provider', icon: 'icon-transfers', title: 'Provider 10-88', subtitle: 'From 1-1204', rows: [{ label: 'Rate', value: '1 ualpha / mW / block' }, { label: 'Capacity', value: '100W – 500W' }, { label: 'Duration', value: '100 – 1,000 blocks' }, { label: 'Market', value: 'openMarket' }],
      owner: { id: '1-1204', name: 'Sable', tag: 'TW', pfp_attrs: null }, policy: 'openMarket', provider: { rate_amount: 1, rate_denom: 'ualpha', denom_label: 'ualpha', capacity_min: 100000, capacity_max: 500000, capacity_min_text: '100W', capacity_max_text: '500W', duration_min: 100, duration_max: 1000, duration_min_text: '9m', duration_max_text: '1h', open: true }, actions: [{ key: 'agreement', label: 'Rent capacity', icon: 'icon-transfers' }] },
    /* A large offer in a guild token: rate × milliwatts × blocks passes 2^53. */
    '10-90': { id: '10-90', kind: 'provider', icon: 'icon-transfers', title: 'Provider 10-90', subtitle: 'From 1-61', rows: [{ label: 'Rate', value: '7 eep / mW / block' }],
      owner: { id: '1-61', name: 'Tern', tag: 'OH', pfp_attrs: PFP }, policy: 'openMarket', provider: { rate_amount: 7, rate_denom: 'uguild.0-1', denom_label: 'eep', capacity_min: 1000, capacity_max: 9000000000000, duration_min: 100, duration_max: 1000000, open: true }, actions: [] },
    '10-91': { id: '10-91', kind: 'provider', icon: 'icon-transfers', title: 'Provider 10-91', subtitle: 'From 1-322', rows: [{ label: 'Rate', value: '2 ualpha / mW / block' }, { label: 'Market', value: 'guildMarket' }],
      owner: { id: '1-322', name: 'Ilex', tag: 'OH', pfp_attrs: null }, policy: 'guildMarket', provider: { rate_amount: 2, rate_denom: 'ualpha', denom_label: 'ualpha', capacity_min: 1000, capacity_max: 5000, duration_min: 100, duration_max: 1000, open: false }, actions: [] },
    '1-194': { id: '1-194', kind: 'player', icon: 'icon-member', title: 'Marrow', subtitle: '[OH] PID #1-194', pfp_attrs: face(4), rows: [{ label: 'Alpha', value: '240.43kg' }], planet_id: '2-223', fleet_id: '9-194', actions: [] },
    '2-223': { id: '2-223', kind: 'planet', icon: 'icon-planet', title: 'Oymop Major', planet_name: 'Oymop Major', subtitle: 'Owned by [OH] Marrow', rows: [], owner: { id: '1-194', name: 'Marrow', tag: 'OH', pfp_attrs: null }, shield: 100, ore_text: '0g', raided: false, planet_id: '2-223', actions: [] },
    '9-194': { id: '9-194', kind: 'fleet', icon: 'icon-fleet-tile', title: 'Fleet 9-194', subtitle: 'Of [OH] Marrow', rows: [], owner: { id: '1-194', name: 'Marrow', tag: 'OH', pfp_attrs: null }, away: false, location: '2-223', fleet_id: '9-194', actions: [] },
    '2-61': { id: '2-61', kind: 'planet', icon: 'icon-planet', title: 'Nega Halvor', planet_name: 'Nega Halvor', subtitle: 'Owned by [OH] Tern', rows: [], owner: { id: '1-61', name: 'Tern', tag: 'OH', pfp_attrs: PFP }, shield: 80, ore_text: '12g', raided: false, planet_id: '2-61', actions: [] },
    '9-61': { id: '9-61', kind: 'fleet', icon: 'icon-fleet-tile', title: 'Fleet 9-61', subtitle: 'Of [OH] Tern', rows: [], owner: { id: '1-61', name: 'Tern', tag: 'OH', pfp_attrs: PFP }, away: true, location: '2-8812', fleet_id: '9-61', actions: [] },
    '4-1': { id: '4-1', kind: 'substation', icon: 'icon-beacon', title: 'Substation 4-1', subtitle: 'Power distribution', rows: [{ label: 'Capacity', value: '167.9MW' }], capacity_mw: 167900000000, load_mw: 141000000000, connections: 5078 },
    '4-15': { id: '4-15', kind: 'substation', icon: 'icon-beacon', title: 'Substation 4-15', subtitle: 'Power distribution', rows: [{ label: 'Capacity', value: '0.9W' }], capacity_mw: 900, load_mw: 0, connections: 0 },
    '0-1': { id: '0-1', kind: 'guild', icon: 'icon-guild', title: 'Orbital Hydro', subtitle: '[OH] 0-1', tag: 'OH', comms: true, owner: { id: '1-1', name: null, tag: 'OH', pfp_attrs: null }, rows: [{ label: 'Owner', value: '1-1' }], actions: [] },
    '0-7': { id: '0-7', kind: 'guild', icon: 'icon-guild', title: 'SN Corp', subtitle: '[SN.C] 0-7', tag: 'SN.C', comms: true, owner: { id: '1-11', name: 'Abstrct', tag: 'SN.C', pfp_attrs: null }, rows: [], actions: [] },
    '5-2358': { id: '5-2358', kind: 'struct', icon: 'icon-fleet-tile', title: 'Frigate', subtitle: 'Of [OH] Marrow', rows: [], owner: { id: '1-194', name: 'Marrow', tag: 'OH', pfp_attrs: null }, planet_id: '2-223', destroyed: false, actions: [] },
    '5-2071': { id: '5-2071', kind: 'struct', icon: 'icon-fleet-tile', title: 'Pursuit Fighter', subtitle: 'Of [OH] Marrow', rows: [], owner: { id: '1-194', name: 'Marrow', tag: 'OH', pfp_attrs: null }, planet_id: '2-223', destroyed: false, actions: [] },
  };
  /* matrix/client.rs activity_of: per room with a timeline, the newest line of any kind and the newest a person wrote. */
  const activityOf = lines => Object.fromEntries(Object.keys(lines).filter(id => lines[id].length).map(id => [id, { last_ts: Math.max(...lines[id].map(m => m.ts)), last_talk_ts: Math.max(0, ...lines[id].filter(m => !m.work && ['text', 'emote'].includes(m.kind)).map(m => m.ts)) }]));
  const member = (who, self, state) => ({ user_id: '@' + who.id + ':' + HS, name: who.name, player_id: who.id, tag: who.tag, pfp_attrs: who.pfp || null, is_self: !!self, presence: state ? { state, last_active_ago: 12 * min } : null });
  let sent = 0;
  const clone = v => JSON.parse(JSON.stringify(v));
  /* The list as a long-lived account has it (the round-3 review's): four rooms with no name and nobody else in
     them, two battle rooms from sixty-seven days ago, two conversations with one player, a pinned room and one of
     the same name on another guild's chat service, rooms named by a planet's or a fleet's id, long names, and a
     guild whose name is not in the pixel face. */
  const day = 24 * 60 * min, GALAXY = 'matrix.sn.test';
  const TRENDY = { id: '1-303', name: 'Trendy', tag: 'REKT', pfp: face(2) }, REACTIN = { id: '1-195', name: 'Reactin', tag: 'OH', pfp: face(5) }, KILGORE = { id: '1-4410', name: 'Kilgore Crabla – Guild of the Long Name', tag: 'GLN', pfp: null };
  const blank = (id, days) => room(id, 'Untitled room', 'galaxy', { members: 1, created_ts: now - days * day });
  const A = {
    guild: R.guild, proofs: R.proofs, cluster: R.cluster,
    trendy: room('trendy', 'Trendy', 'direct', { player_id: '1-303', pfp_attrs: TRENDY.pfp, created_ts: now - 30 * day }),
    trendy2: room('trendy2', 'Trendy', 'direct', { player_id: '1-303', pfp_attrs: TRENDY.pfp, created_ts: now - 72 * day }),
    reactin: room('reactin', 'Reactin', 'direct', { player_id: '1-195', pfp_attrs: REACTIN.pfp }),
    kilgore: room('kilgore', KILGORE.name, 'direct', { player_id: '1-4410' }),
    nameless: room('nameless', '1-777', 'direct', { player_id: '1-777' }),
    fleet: room('fleet', 'Fleet 9-194', 'local', { canonical_alias: '#fleet-9-194:' + HS, members: 3, icon: 'icon-fleet-tile' }),
    fleet1: room('fleet1', 'Fleet 9-1', 'local', { canonical_alias: '#fleet-9-1:' + HS, members: 4 }),
    fleet172: room('fleet172', 'Fleet 9-172', 'local', { canonical_alias: '#fleet-9-172:' + HS, members: 2 }),
    planet: room('planet', 'Planet 2-22432', 'local', { canonical_alias: '#planet-2-22432:' + HS, members: 6, icon: 'icon-planet' }),
    planet2: room('planet2', 'Planet 2-39322', 'local', { canonical_alias: '#planet-2-39322:' + HS, members: 2, icon: 'icon-planet' }),
    hangul: room('hangul', '우주상사', 'galaxy', { canonical_alias: '#woojoo:' + GALAXY, members: 212 }),
    sn2: room('sn2', 'SN Corp', 'galaxy', { room_id: '!sn2:matrix.rekt.test', canonical_alias: '#sn-corp:matrix.rekt.test', members: 4410 }),
    e1: blank('e1', 12), e2: blank('e2', 31), e3: blank('e3', 48), e4: blank('e4', 80),
    live1: room('live1', 'Live · Spearpoint', 'galaxy', { members: 1, created_ts: now - 67 * day }),
    live2: room('live2', 'Live · Spearpoint', 'galaxy', { members: 1, created_ts: now - 67 * day - 40 * min }),
    liveNow: room('liveNow', 'Live · Mirror match', 'galaxy', { members: 2, created_ts: now - 4 * min }),
  };
  const AT = {
    [A.guild.room_id]: T[R.guild.room_id].concat([msg('gk', KILGORE, 'Kilgore here. 4-1 is thin, and so is 1-777.', 1)]), [A.proofs.room_id]: T[R.proofs.room_id], [A.cluster.room_id]: T[R.cluster.room_id],
    [A.trendy.room_id]: [msg('tr-a', TRENDY, 'Your shield is down.', 3 * 24 * 60)],
    [A.reactin.room_id]: [msg('re-a', REACTIN, 'Spearpoint · Hard · 9 v 9 — https://structs.app/sim/spear-1', 66 * 24 * 60, { sim: { v: 1, kind: 'challenge', battle: 'spear-1', name: 'Spearpoint', difficulty: 'hard', block_ms: 6000, units: [9, 9], link: 'https://structs.app/sim/spear-1' } })],
    [A.kilgore.room_id]: [msg('ki-a', KILGORE, 'Terms as agreed.', 9 * 24 * 60)],
    [A.nameless.room_id]: [msg('nn-a', { id: '1-777', name: '1-777', tag: '' }, 'hello', 5 * 24 * 60)],
    [A.fleet.room_id]: [msg('fl-a', YOU, 'Holding station.', 40)], [A.fleet1.room_id]: [msg('f1-a', TERN, 'Fleet is home.', 2 * 24 * 60)], [A.fleet172.room_id]: [msg('f172-a', TERN, 'Away again.', 6 * 24 * 60)],
    [A.planet.room_id]: [msg('pl-a', TERN, 'Raid window in four minutes.', 90)], [A.planet2.room_id]: [msg('pl2-a', ILEX, 'Shield is back.', 11 * 24 * 60)],
    [A.hangul.room_id]: [msg('ha-a', SABLE, 'Buying ore.', 8 * 60)], [A.sn2.room_id]: [msg('sn2-a', SABLE, 'Late shift.', 20 * 24 * 60)],
  };
  Object.assign(T, AT);
  Object.assign(REFS, {
    '1-88': { id: '1-88', kind: 'player', icon: 'icon-member', title: 'Kestrel', subtitle: '[CW] PID #1-88', pfp_attrs: null, rows: [], planet_id: '2-8812', fleet_id: '9-88', actions: [] },
    '1-303': { id: '1-303', kind: 'player', icon: 'icon-member', title: 'Trendy', subtitle: '[REKT] PID #1-303', pfp_attrs: TRENDY.pfp, rows: [{ label: 'Alpha', value: '12g' }], planet_id: '2-111085', fleet_id: '9-303', actions: [] },
    '1-195': { id: '1-195', kind: 'player', icon: 'icon-member', title: 'Reactin', subtitle: '[OH] PID #1-195', pfp_attrs: REACTIN.pfp, rows: [{ label: 'Alpha', value: '4.10kg' }], planet_id: '2-195', fleet_id: '9-195', actions: [] },
    '1-4410': { id: '1-4410', kind: 'player', icon: 'icon-member', title: KILGORE.name, subtitle: '[GLN] PID #1-4410', pfp_attrs: null, rows: [], planet_id: '', fleet_id: '', actions: [] },
    /* matrix/refs.rs player_card: a player with no name is titled by the id; with no guild the sub-line is "PID #<id>". */
    '1-777': { id: '1-777', kind: 'player', icon: 'icon-member', title: '1-777', subtitle: 'PID #1-777', pfp_attrs: null, rows: [], planet_id: '', fleet_id: '', actions: [] },
    /* An unnamed planet is titled "Planet <id>"; a fleet always "Fleet <id>" (refs.rs). */
    '2-22432': { id: '2-22432', kind: 'planet', icon: 'icon-planet', title: 'Planet 2-22432', subtitle: 'Owned by [OH] Graham-Edwards', rows: [], owner: { id: '1-2155', name: 'Graham-Edwards', tag: 'OH', pfp_attrs: null }, shield: 100, ore_text: '0g', raided: false, planet_id: '2-22432', actions: [] },
    '9-1': { id: '9-1', kind: 'fleet', icon: 'icon-fleet-tile', title: 'Fleet 9-1', subtitle: 'Of [OH] 1-1', rows: [], owner: { id: '1-1', name: null, tag: 'OH', pfp_attrs: null }, away: false, location: '2-1', fleet_id: '9-1', actions: [] },
    '9-172': { id: '9-172', kind: 'fleet', icon: 'icon-fleet-tile', title: 'Fleet 9-172', subtitle: 'Of [OH] Lorraine-Hamilton', rows: [], owner: { id: '1-172', name: 'Lorraine-Hamilton', tag: 'OH', pfp_attrs: null }, away: true, location: '2-22432', fleet_id: '9-172', actions: [] },
  });
  /* Whose an unnamed planet is, as mcp_planet_names answers it (`owners`). */
  window.__PLANET_OWNERS__ = Object.assign(window.__PLANET_OWNERS__ || {}, { '2-39322': { id: '1-3922', name: 'Marilyn-Fenwick' } });
  const ACCOUNT = { rooms: Object.values(A), A, lines: AT, activity: () => activityOf(Object.fromEntries(Object.values(A).map(r => [r.room_id, T[r.room_id] || []]))) };
  window.__MSG__ = { HS, ME, R, T, REFS, room, msg, activityOf, ACCOUNT };
  Object.assign(window.__FIX__, {
    matrix_unread: () => ({ count: Object.values(R).filter(r => r.joined && !r.system).reduce((n, r) => n + r.unread, 0), mention: true }),
    matrix_status: a => ({ networks: [a.asPlayer ? net('0-1#' + a.asPlayer, a.asPlayer, a.asPlayer === '1-271') : net('0-1', null, true)], selected: a.asPlayer ? '0-1#' + a.asPlayer : '0-1', as_player: a.asPlayer || null, profile: a.asPlayer ? { user_id: '@' + a.asPlayer + ':' + HS, display_name: 'Vanta-017', pfp_attrs: null, tag: 'OH', avatar_published: false } : { user_id: ME, display_name: 'Marrow', pfp_attrs: YOU.pfp, tag: 'OH', avatar_published: true }, resources: null, error: null }),
    desktop_account_context: { player_id: '1-194', name: 'Marrow', guild_id: '0-1', guild_name: 'Orbital Hydro', planet_id: '2-223' },
    matrix_state: { identities: { '0-1': { key: '0-1', phase: 'live', since_ms: now - 58 * min, as_player: null, user_id: ME, capabilities: { read: true, send: true, rooms_on: HS, speaking_as: '1-194' } },
      '0-1#1-271': { key: '0-1#1-271', phase: 'live', since_ms: now - 41 * min, as_player: '1-271', user_id: '@1-271:' + HS, capabilities: { read: true, send: true, rooms_on: HS, speaking_as: '1-271' } },
      '0-1#1-272': { key: '0-1#1-272', phase: 'signed_out', since_ms: now - 5 * min, as_player: '1-272', capabilities: { read: false, send: false } } }, unread: { count: 9, mention: true }, seq: 7 },
    mcp_roster: { rows: [{ player_id: '1-194', role: 'primary', name: 'Marrow' }, { player_id: '1-271', role: 'raider', name: 'Vanta-017' }, { player_id: '1-272', role: 'productive', name: 'Vanta-044' }], read_at_ms: now },
    /* activity: when each room last heard anything, and when a person last spoke in it. */
    matrix_rooms: a => clone({ guild_id: a.guildId, rooms: a.guildId === '0-1' ? Object.values(R) : [R.cluster], rally_room_id: R.guild.room_id,
      activity: activityOf(T) }),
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
    /* Each room's own people: the galaxy's Trade room is not the guild's (the window reads the open room's members). */
    matrix_members: a => (a.roomId === R.trade.room_id ? { members: [member(YOU, true, 'online'), member(SABLE, false, 'online'), member({ id: '1-9914', name: 'Tern', tag: 'CW', pfp: null }, false, 'unavailable')] } : { members: [member(YOU, true, 'online'), member(TERN, false, 'online'), member(ILEX, false, 'unavailable'), member(SABLE, false, 'offline'),
      member({ id: '1-172', name: 'Lorraine-Hamilton', tag: 'OH', pfp: face(6) }, false, 'online'), member({ id: '1-88', name: 'Kestrel', tag: 'CW', pfp: null }, false, 'online')] }),
    matrix_room_roles: a => ({ levels: { users: { [ME]: 100, ['@1-322:' + HS]: 50 }, users_default: 0, kick: 50, ban: 50, invite: 0, redact: 50 }, create: { sender: ME }, actor: ME, actor_membership: 'join', room_id: a.roomId }),
    matrix_membership: a => ({ ok: true, room_id: a.roomId, user_id: a.userId, action: a.action }),
    matrix_room_role_set: a => ({ ok: true, event_id: '$role', user_id: a.userId, room_id: a.roomId }),
    matrix_pinned: a => ({ room_id: a.roomId, messages: [T[R.guild.room_id][1]] }),
    matrix_search: a => ({ actor: a.expectedActor, query: a.query, next_batch: a.nextBatch ? null : 'page2', hits: [{ room_id: R.guild.room_id, room_name: 'Orbital Hydro', message: T[R.guild.room_id][1] }, { room_id: R.tern.room_id, room_name: 'Tern', message: T[R.tern.room_id][1] }] }),
    /* The directory as the app orders it: here now, guild-mates, everyone else, replicants last; 200 of `total`. */
    matrix_people: a => { const all = [{ player_id: '1-61', username: 'Tern', tag: 'OH', guild_id: '0-1', pfp_attrs: PFP, replicant: false }, { player_id: '1-322', username: 'Ilex', tag: 'OH', guild_id: '0-1', pfp_attrs: ILEX.pfp, replicant: false }, { player_id: '1-1204', username: 'Sable', tag: 'TW', guild_id: '0-7', pfp_attrs: null, replicant: false }, { player_id: '1-9914', username: 'Tern', tag: 'CW', guild_id: '0-9', pfp_attrs: null, replicant: false },
      { player_id: '1-13524', username: 'ABYSSAL-0257', tag: 'OH', guild_id: '0-1', pfp_attrs: null, replicant: true }]
      .filter(p => !a.query || p.username.toLowerCase().includes(a.query.toLowerCase()) || p.player_id.includes(a.query));
      return { people: all, total: a.query ? all.length : 15300, replicants: all.filter(p => p.replicant).length }; },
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
    /* What a rent from a message reads and signs (the Energy area's own commands). */
    terminal_energy: { player_id: '1-194', substation: { id: '4-1', connections: 5078 }, wallet_g: 5, block_secs: 5.3, headroom_mw: 25940811565, rentals: [], rented_mw: 0 },
    terminal_substations: { ok: true, owner: '1-194', guild_id: '0-1', substations: [{ id: '4-15', owner: '1-194', closing: false, guild_owned: false, capacity_mw: 1000, connection_count: 0 }, { id: '4-16', owner: '1-194', closing: true, guild_owned: false, capacity_mw: 1000, connection_count: 0 }, { id: '4-9', owner: '0-1', closing: false, guild_owned: true, capacity_mw: 9000000, connection_count: 18 }] },
    terminal_market: { at_ms: now, height: 2612000, providers: [REFS['10-88'], REFS['10-90'], REFS['10-91']] },
    mcp_energy_rent: a => ({ ok: true, agreement_id: '11-7', allocation_id: '6-9', substation_id: a.substationId || '4-1', connected: true }),
    mcp_armada_structs: a => ({ page: 0, page_size: 25, pages: 1, total: 2, rows: [{ id: '5-2071', owner: '1-194', owner_name: 'Marrow', type: 'Pursuit Fighter', ambit: 'air', state: 'online', planet: '2-223' }, { id: '5-2358', owner: '1-194', owner_name: 'Marrow', type: 'Frigate', ambit: 'space', state: 'online', planet: '2-223' }] }),
    matrix_media: a => ({ data_url: 'data:image/png;base64,iVBORw0KGgo=', mime: 'image/png' }),
    matrix_connect: { ok: true, steps: [] },
    matrix_disconnect: { ok: true },
    matrix_open_as: a => ({ player_id: a.playerId, window: 'chat-' + a.playerId }),
    /* The Messages window (messages.html): a player's profile (mcp_player_profile), the raids live now
       (raid_view.rs mcp_raids), the war lists (mcp_war_bundle: Kestrel is a grudge), and the window's doors. */
    mcp_player_profile: a => ({ entity: { Player: { id: a.player || a.playerId || '1-194', guildId: '0-1', planetId: '2-223', substationId: '4-1' } } }),
    mcp_raids: () => ({ raids: [
      { planet_id: '2-8812', fleet_id: '9-194', status: 'ongoing', updated_ms: now - 3 * min, seized_ore: 0, defender: '1-88', attacker: '1-194', our_side: 'attacker', live: true, stale: false },
      { planet_id: '2-223', fleet_id: '9-88', status: 'ongoing', updated_ms: now - 2 * min, seized_ore: 0, defender: '1-194', attacker: '1-88', our_side: 'defender', live: true, stale: false },
      { planet_id: '2-61', fleet_id: '9-303', status: 'shieldsVulnerable', updated_ms: now - 9 * min, seized_ore: 0, defender: '1-61', attacker: '1-303', our_side: 'none', live: true, stale: false },
      { planet_id: '2-3000', fleet_id: '9-3000', status: 'ongoing', updated_ms: now - 20 * min, seized_ore: 0, defender: '1-3000', attacker: '1-3001', our_side: 'none', live: true, stale: false },
      { planet_id: '2-7102', fleet_id: '9-194', status: 'attackerDefeated', updated_ms: now - 300 * min, seized_ore: 0, defender: '1-5120', attacker: '1-194', our_side: 'attacker', live: false, stale: false },
    ], live: 4, ours: 2, finished: 1, height: 2612440, fetched_at_ms: now }),
    mcp_war_bundle: { lists: { grudges: [{ player_id: '1-88', label: 'Kestrel', source: 'raid', weight: 1, attacks: 3, muted: false, expired: false }, { player_id: '1-303', label: 'Trendy', source: 'raid', weight: 1, attacks: 1, muted: false, expired: true }],
      priority_guilds: [], allies: [], allied: [], partners: [], rival_guilds: [], yours: ['0-1'], protected_players: [] }, targets: [], expeditions: [], incidents: [] },
    matrix_take_pending_room: null,
    matrix_take_pending_draft: null,
    matrix_viewed_room: null,
    matrix_typing: { ok: true },
    matrix_open: a => ({ ok: true, room_id: a.subject && a.subject[0] === '!' ? a.subject : null, draft: a.draft || null, route: a.route || null }),
    open_console_window: null,
    open_chat_window: null,
    mcp_raid_view_open: null,
  });
  /* G1: an ask for power in the guild's room and the follow-up that answered another one (matrix/power_ask.rs frames
     ride on the message as `power_ask`). Put before Ashfall's own line, so no room's counts or order move. */
  const LARCH = { id: '1-5102', name: 'Larch', tag: 'OH', pfp: null };
  T[R.ash.room_id].unshift(
    msg('ask0', ILEX, 'Ilex asks the guild for power · needs 2.0KW · station 4-9', 9, { power_ask: { v: 1, kind: 'ask', player: '1-322', need_mw: 2000000, short_mw: 0, station: '4-9' } }),
    msg('done0', TERN, 'Power added for Ilex', 8, { power_ask: { v: 1, kind: 'done', ask: '$ask0', player: '1-322' } }),
    msg('ask1', LARCH, 'Larch asks the guild for power · needs 10KW · station 4-3', 7, { power_ask: { v: 1, kind: 'ask', player: '1-5102', need_mw: 10000000, short_mw: 20000, station: '4-3' } }));
  Object.assign(window.__FIX__, {
    mcp_power_ask_state: { mine: null, answerable: [{ event_id: '$ask1', player_id: '1-5102', name: 'Larch', need_mw: 10000000, short_mw: 20000, substation_id: '4-3', at_ms: now - min, add_mw: 53911111112 }] },
    mcp_power_ask_done: a => ({ ok: true, event_id: '$done1' }),
  });
})();
/* cards — the readouts (tel-cards.js): one room where every kind of chip and card is drawn, in the shapes the app
   returns (matrix/refs.rs, mcp/spectator.rs Snapshot, mcp/guild_command.rs rallies + rally_rows, mcp_war_bundle).
   Switched on by `cards_scene: true` in a test's `fix`, so nothing here moves another suite's rooms, counts or reads.
   The longest names a live account shows: LORRAINE-HAMILTON, an unnamed "<OWNER>'S PLANET", a 24-letter struct
   type, a guild named in Hangul. */
(function () {
  'use strict';
  /* Not on the merged page (_merge.js): there every file's answers are routed by room, and this scene is the suite's. */
  if (typeof window.__FIXTURE__ === 'function') return;
  const F = window.__FIX__, M = window.__MSG__, HS = M.HS, now = Date.now(), min = 60000, on = () => !!F.cards_scene;
  const face = head => JSON.stringify({ background: 2, arms: 1, body: 2, neck: 1, head });
  const LH = { id: '1-172', name: 'Lorraine-Hamilton', tag: 'OH', pfp: face(6) }, TERN = { id: '1-61', name: 'Tern', tag: 'OH', pfp: face(1) }, ILEX = { id: '1-322', name: 'Ilex', tag: 'OH', pfp: face(3) };
  const SABLE = { id: '1-1204', name: 'Sable', tag: 'TW', pfp: null }, YOU = { id: '1-194', name: 'Marrow', tag: 'OH', pfp: face(4) };
  const room = M.room('cards', 'Outer Harbour Ops', 'local', { canonical_alias: '#ops:' + HS, members: 212, unread: 0 });
  const RALLY = { v: 1, kind: 'rally', raid: { planet: '2-6100', member: '1-172', attacker: '1-88', fleet: '9-88' }, home: '2-8840', asks: ['raid', 'contribute', 'watch'], direct: false, note: 'Hit his home while he is out.' };
  const lines = [
    M.msg('k1', LH, 'Kestrel is on 2-6100. My fleet is away.', 12),
    M.msg('k2', TERN, 'Rally · 2-6100, 2-8840 · Hit his home while he is out.', 11, { ping: RALLY, mentions_me: true }),
    M.msg('k3', ILEX, 'Still on 2-6100, shield holding.', 10),
    M.msg('k4', YOU, '5-3311', 9),
    M.msg('k5', ILEX, 'Watch 9-172, 1-88, 0-44 and 2-22432.', 8),
    M.msg('k6', SABLE, 'Spare after the response: 10-31', 7),
    M.msg('k7', ILEX, 'Hash it with me.', 6, { work: { kind: 'offer', task: 'RAID', object: '9-172', block_start: 2612000, target: '2-8840', difficulty: 28000 } }),
    M.msg('k9', YOU, 'On 2-5127 now.', 5.5),
    M.msg('k8', YOU, 'Mine needs a hand too.', 5, { work: { kind: 'offer', task: 'MINE', object: '5-301', block_start: 2612000, difficulty: 28000 } }),
    /* Round 2 (chips): messages that are only ids, some the app cannot draw — a struct nobody has (5-33333), a reactor
       (no card kind), and a run of allocation / infusion / address ids — each still a row, never a bare id line. */
    M.msg('k10', YOU, '1-172 2-5127 9-172 0-44 5-33333 3-43', 4.5),
    M.msg('k11', SABLE, '8-21 8-1 7-2 6-2', 4),
    M.msg('k12', ILEX, '5-34', 3.5),
  ];
  const REFS = {
    '2-6100': { id: '2-6100', kind: 'planet', icon: 'icon-planet', title: 'Planet 2-6100', planet_name: null, subtitle: 'Owned by [OH] Lorraine-Hamilton', rows: [{ label: 'Shield', value: '62' }, { label: 'Ore', value: '418g' }, { label: 'Structs', value: '7/16' }, { label: 'Status', value: 'underRaid' }],
      owner: { id: '1-172', name: 'Lorraine-Hamilton', tag: 'OH', pfp_attrs: LH.pfp }, shield: 62, ore_text: '418g', structs_text: '7 / 16', raided: true, planet_id: '2-6100', actions: [] },
    '1-172': { id: '1-172', kind: 'player', icon: 'icon-member', title: 'Lorraine-Hamilton', subtitle: '[OH] PID #1-172', pfp_attrs: LH.pfp, rows: [{ label: 'Alpha', value: '88g' }, { label: 'Energy', value: '1.1KW/2.88KW' }], planet_id: '2-6100', fleet_id: '9-172', guild_id: '0-1', actions: [] },
    '1-88c': null,
    '5-3311': { id: '5-3311', kind: 'struct', icon: 'icon-cmd-post', title: 'Planetary Defense Cannon', subtitle: '5-3311 · [CW] Kestrel', rows: [{ label: 'Work', value: 'Idle' }, { label: 'Health', value: '1' }, { label: 'Ambit', value: 'land' }, { label: 'Location', value: '2-8840' }],
      owner: '1-88', owner_ref: { id: '1-88', name: 'Kestrel', tag: 'CW', pfp_attrs: null }, planet_id: '2-8840', type_name: 'Planetary Defense Cannon', ambit: 'land', health: 1, max_health: 3, category: 'planet', built: true, online: true, destroyed: false, work_text: 'Idle', actions: [] },
    /* Our raid on a rival's planet: its Command Ship is down (our opening). */
    '2-5127': { id: '2-5127', kind: 'planet', icon: 'icon-planet', title: 'Tallow', planet_name: 'Tallow', subtitle: 'Owned by [CW] Kestrel', rows: [{ label: 'Shield', value: '80' }, { label: 'Ore', value: '312g' }],
      owner: { id: '1-88', name: 'Kestrel', tag: 'CW', pfp_attrs: null }, shield: 80, ore_text: '312g', structs_text: '6 / 16', raided: true, planet_id: '2-5127', actions: [] },
    '0-44': { id: '0-44', kind: 'guild', icon: 'icon-guild', title: '우주상사 Interstellar Trading', subtitle: '[WJ] 0-44', tag: 'WJ', comms: true, site: null, stats: { members_text: '1,204', alpha_text: '3.20Mg', capacity_text: '41.2MW', planets_text: '988' }, owner: { id: '1-5', name: 'Ondal', tag: 'WJ', pfp_attrs: null }, rows: [{ label: 'Owner', value: '[WJ] Ondal' }], actions: [] },
    '10-31': { id: '10-31', kind: 'provider', icon: 'icon-transfers', title: 'Provider 10-31', subtitle: 'From [TW] Sable', rows: [{ label: 'Rate', value: '1 ualpha / mW / block' }, { label: 'Capacity', value: '250W – 3.2KW' }, { label: 'Duration', value: '1,000 – 10K blocks' }, { label: 'Market', value: 'openMarket' }],
      owner: { id: '1-1204', name: 'Sable', tag: 'TW', pfp_attrs: null }, policy: 'openMarket', provider: { rate_amount: 1, rate_denom: 'ualpha', denom_label: 'ualpha', capacity_min: 250000, capacity_max: 3200000, capacity_min_text: '250W', capacity_max_text: '3.2KW', duration_min: 1000, duration_max: 10000, duration_min_text: '1h', duration_max_text: '15h', open: true }, actions: [] },
  };
  delete REFS['1-88c'];
  const hull = (id, type, ambit, owner, health, max, more) => Object.assign({ id, type_id: 0, type_name: type, type_slug: '', category: 'fleet', owner, ambit, slot: 0, health, max_health: max, destroyed: false, online: true, built: true, hidden: false, defending: false, defended: false, protects: null }, more || {});
  const SNAP = {
    '2-6100': { generation: 2, catalog: [], snapshot: { planet_id: '2-6100', planet_observed: true, local_owners: {}, owner: '1-172', planetary_shield: 62, block_start_raid: 2611990, raid_status: 'ongoing', raiding_fleet: '9-88', fleets: ['9-88'], slots: { space: 4, air: 4, land: 4, water: 4 },
      structs: [hull('5-881', 'Starfighter', 'space', '1-88', 3, 3), hull('5-882', 'Starfighter', 'space', '1-88', 2, 3), hull('5-301', 'Ore Extractor', 'land', '1-172', 4, 4, { category: 'planet' })], stored_ore: 418,
      owner_name: 'Lorraine-Hamilton', owner_pfp: LH.pfp, raider_id: '1-88', raider_name: 'Kestrel', raider_pfp: null, owner_defenses_secure: false, height: 2612012, fetched_at_ms: now, warning: null, simraid: { defender_fleet_away: true, block_secs: 5.3 } } },
    '2-5127': { generation: 1, catalog: [], snapshot: { planet_id: '2-5127', planet_observed: true, owner: '1-88', planetary_shield: 80, block_start_raid: 2611995, raid_status: 'ongoing', raiding_fleet: '9-194', fleets: ['9-194'], slots: { space: 4, air: 4, land: 4, water: 4 },
      structs: [hull('5-1940', 'Command Ship', 'space', '1-194', 6, 6), hull('5-1941', 'Starfighter', 'space', '1-194', 3, 3)], stored_ore: 312, owner_name: 'Kestrel', raider_id: '1-194', raider_name: 'Marrow', owner_defenses_secure: false, height: 2612012, fetched_at_ms: now, warning: null, simraid: { defender_fleet_away: false } } },
    /* Kestrel's home while his fleet is out raiding: open (the rival's opening, read where the snapshot has it). */
    '2-8812': { generation: 1, catalog: [], snapshot: { planet_id: '2-8812', planet_observed: true, owner: '1-88', planetary_shield: 62, block_start_raid: 0, raid_status: null, raiding_fleet: null, fleets: [], slots: { space: 4, air: 4, land: 4, water: 4 }, structs: [], stored_ore: 418, owner_name: 'Kestrel', owner_defenses_secure: false, height: 2612012, fetched_at_ms: now, warning: null, simraid: { defender_fleet_away: true } } },
    '9-172': { generation: 1, catalog: [], snapshot: { planet_id: '2-22432', planet_observed: true, owner: '1-2155', planetary_shield: 100, block_start_raid: 0, raid_status: null, raiding_fleet: null, fleets: ['9-172'], slots: { space: 4, air: 4, land: 4, water: 4 },
      structs: [hull('5-1720', 'Command Ship', 'space', '1-172', 6, 6), hull('5-1721', 'Starfighter', 'space', '1-172', 3, 3), hull('5-1722', 'High Altitude Interceptor', 'air', '1-172', 2, 3), hull('5-1723', 'Submersible', 'water', '1-172', 0, 3, { built: false, online: false }),
        hull('5-2210', 'Tank', 'land', '1-2155', 3, 3, { category: 'planet' })], stored_ore: 0, owner_defenses_secure: true, height: 2612012, fetched_at_ms: now, warning: null } },
  };
  const RALLY_ROW = (plan) => ({ key: 'rally:$k2', kind: 'rally', room: 'guild', subject: { kind: 'planet', id: '2-6100', label: 'Lorraine-Hamilton\'s 2-6100' }, title: 'Rally · Lorraine-Hamilton\'s 2-6100', reason: 'Kestrel raiding · from Tern · rank 1 · 11:02', plan, since_ms: now - 11 * min });
  const C = window.__CARDS__ = {
    room, lines, REFS, SNAP, RALLY,
    claim: null, contributing: false, rented: false, plan: null,
    planClaim: { label: 'Raid Kestrel \u00b7 2-8840 \u00b7 claims the slot \u00b7 your home opens', act: 'rally_claim', key: 'open', charge: null,
      args: { guild: '0-1', room: room.room_id, event_id: '$k2', planet: '2-6100', home: '2-8840', attacker: '1-88', doors: [{ label: 'Contribute', act: 'rally_answer', answer: ':contributing:', dim: 'once a raid is claimed' }, { label: 'Watch', act: 'map', planet: '2-6100' }, { label: 'Can\'t', act: 'rally_answer', answer: ':cant:', pressed: false }] } },
    planContribute: { label: 'Contribute \u00b7 hashes Pike\'s raid proof on 2-8840', act: 'rally_answer', key: 'open', charge: null,
      args: { guild: '0-1', room: room.room_id, event_id: '$k2', planet: '2-6100', home: '2-8840', attacker: '1-88', answer: ':contributing:', doors: [{ label: 'Watch', act: 'map', planet: '2-6100' }, { label: 'Can\'t', act: 'rally_answer', answer: ':cant:', pressed: false }] } },
  };
  /* The scene answers at the door (invoke), never by changing window.__FIX__: another fixture file that reads or
     wraps a command after this one sees exactly what it saw before. A command a test (or a later file) set again
     after this one loaded answers as it was set. */
  const SCENE = {}, seen = {};
  const wrap = (name, scene) => { SCENE[name] = scene; seen[name] = F[name]; };
  const core = window.__TAURI__ && window.__TAURI__.core, door = core && core.invoke;
  if (door) core.invoke = (command, args) => {
    if (!on() || !SCENE[command] || F[command] !== seen[command]) return door.call(core, command, args);
    window.__CALLS__.push({ command, args: args || {} });
    try { return Promise.resolve(SCENE[command](args || {}, F[command])); } catch (e) { return Promise.reject(e); }
  };
  const clone = v => JSON.parse(JSON.stringify(v));
  const call = (prev, a) => { if (prev === undefined) throw new Error('No sample data'); return typeof prev === 'function' ? prev(a) : clone(prev); };
  wrap('matrix_rooms', (a, prev) => { const r = call(prev, a); if (a.guildId === '0-1') { r.rooms = r.rooms.concat([clone(room)]); r.activity = Object.assign({}, r.activity, M.activityOf({ [room.room_id]: lines })); } return r; });
  wrap('matrix_timeline', (a, prev) => (a.roomId === room.room_id ? clone({ room, messages: lines, seen: null }) : call(prev, a)));
  wrap('matrix_refs', (a, prev) => { const base = call(prev, a), got = (base && base.refs) || []; return { refs: got.concat((a.ids || []).filter(id => REFS[id] && !got.some(c => c.id === id)).map(id => clone(REFS[id]))) }; });
  wrap('mcp_raid_state', a => { const s = SNAP[a.planetId || a.fleetId]; if (!s) return a.fleetId ? { snapshot: null, reason: 'fleet is not at a planet right now' } : (() => { throw new Error('Planet ' + a.planetId + ' unreadable'); })(); return clone(s); });
  wrap('mcp_raid_race', a => { if (a.planetId === '2-5127') return { planet_id: '2-5127', status: 'armed', raider: { player_id: '1-194', fleet_id: '9-194', ours: true }, est_seconds_at_our_rate: 40, est_seconds_at_their_rate: null, read_at_ms: now, source: 'chain' };
    if (a.planetId !== '2-6100') throw new Error('Planet ' + a.planetId + ' unreadable: no raid');
    return { planet_id: '2-6100', status: 'armed', raider: { player_id: '1-88', fleet_id: '9-88', ours: false }, owner: '1-172', shield: 62, block_start_raid: 2611990, height: 2612012, age_blocks: 22, est_seconds_at_their_rate: 80, est_seconds_at_our_rate: null, blocks_left: 15, secs_per_block: 5.3, read_at_ms: now, source: 'chain' }; });
  wrap('mcp_war_bundle', () => ({ lists: { grudges: [{ player_id: '1-88', label: 'Kestrel', guild_id: '0-2', source: 'raid', weight: 1, attacks: 3, first_seen_ms: now - 30 * 86400000, last_seen_ms: now - 12 * min, muted: false, expired: false, heat: 3 }],
    priority_guilds: [], allies: [], allied: [], partners: [], rival_guilds: [{ guild_id: '0-2', label: 'Tidewright', since_ms: now - 6e8 }], yours: ['0-1'], protected_players: [] }, targets: [], expeditions: [], incidents: [] }));
  wrap('mcp_needs_you', (a, prev) => { const base = call(prev, a), plan = C.plan || C.planClaim; return Object.assign({}, base, { rows: (base.rows || []).concat([RALLY_ROW(clone(plan))]) }); });
  const rallyView = () => ({ event_id: '$k2', room_id: room.room_id, poster: '1-61', poster_name: 'Tern', poster_rank: 1, at_ms: now - 11 * min, rally: clone(RALLY), claim: C.claim ? clone(C.claim) : null, closed: false,
    mine: C.contributing ? ':contributing:' : null, my_answers: C.contributing ? [':contributing:'] : [], tally: { total: 14, keys: [{ key: ':contributing:', count: 2, names: ['Ilex', 'Tern'] }, { key: ':raiding:', count: C.claim ? 1 : 0, names: C.claim ? [C.claim.name] : [] }, { key: ':cant:', count: 1, names: [] }] } });
  wrap('mcp_guild_command', () => ({ guild: '0-1', session_key: '0-1', me: { player: '1-194', rank: 4, rights: { rally: true, direct: false, publish: false, set_ladder: false } }, rallies: C.rallyOpen === false ? [] : [rallyView()], rally_room_id: room.room_id, signs_as: null, audience: { members: 212 } }));
  /* The guild's roster as Guild ▸ Members reads it: Lorraine-Hamilton's planet under Kestrel's raid (the RALLY ticket's row). */
  wrap('terminal_guild_members', a => ({ guild_id: a.guildId || '0-1', members: [{ player_id: '1-172', name: 'Lorraine-Hamilton', planet_id: '2-6100', under_attack: { by: '1-88', by_name: 'Kestrel', fleet: '9-88', home: '2-8840', observed_ms: now - 2 * min } }, { player_id: '1-194', name: 'Marrow', planet_id: '2-223', under_attack: null }] }));
  wrap('matrix_rally_post', a => ({ posted: [{ event_id: '$rally9', room_id: room.room_id }], guild_id: a.guild_id }));
  /* The raid ticket's preview (objects.js raidTicket → mcp_ticket_preview act raid), for the claimed rally's RAID. */
  wrap('mcp_ticket_preview', (a, prev) => (a.act === 'raid' ? { act: 'raid', planet: a.args.planet, raider: a.args.raider, from: '2-223', at_home: true, fleet: '9-194', effect: [{ label: 'Proof', value: 'about 2 min' }] } : call(prev, a)));
  /* Work ▸ Cluster's own read (crew_links): contributing (helping) and whether the node keeps up. */
  wrap('crew_links', () => ({ player_id: '1-194', guild_id: '0-1', helping: !!C.inSync, bus: { node_stalled: !!C.stalled }, cluster: { work: { state: 'running' } }, links: [] }));
  wrap('mcp_rally_claim', a => { C.claim = a.release ? null : { player: '1-194', name: 'Marrow' }; return { ok: true, event_id: '$k2', claimed: !a.release }; });
  wrap('mcp_rally_answer', a => { if (a.answer === ':contributing:') C.contributing = !!a.on; return { ok: true, event_id: '$k2', answer: a.answer, on: a.on }; });
  wrap('terminal_market', (a, prev) => { const m = call(prev, a); m.providers = (m.providers || []).concat([clone(REFS['10-31'])]); return m; });
  wrap('crew_work_config', () => ({ config: { enabled: !!C.inSync, cap_pct: 50 }, epoch_blocks: 100, tally: {} }));
  wrap('terminal_agreements', () => ({ bought: C.rented ? [{ id: '11-412', provider_id: '10-31', owner: '1-194', counterparty: '1-1204', capacity: 500000, start_block: 2611112, end_block: 2612000, blocks_remaining: 888, active: true, allocation_id: '6-412' }] : [], sold: [] }));
  wrap('terminal_agreement_terms', a => ({ id: a.agreementId, owner: '1-194', capacity: '500000', rate: '1', denom: 'ualpha', start_block: '2611112', end_block: '2612000' }));
  wrap('mcp_player_profile', (a, prev) => (a.player === '1-1204' || a.player === '1-88' ? { entity: { Player: { id: '1-1204', guildId: '0-2', substationId: '4-9' } } } : prev === undefined ? { entity: { Player: { id: a.player, guildId: '0-1', substationId: '4-1' } } } : call(prev, a)));
})();
/* 10x list — builder L (the conversation list): one long, realistic room for grouping and reading length. Runs of
   one author inside and past seven minutes, a 300-character message, a run of four joins, a mixed run of joins, a
   rename and a topic change, a reply, an edit. Switched on by `list_scene: true` in a test's `fix`, or `?list=1` on
   the harness page; nothing here moves another suite's rooms, counts or reads. */
(function () {
  'use strict';
  if (typeof window.__FIXTURE__ === 'function') return;
  const F = window.__FIX__, M = window.__MSG__, HS = M.HS, now = Date.now(), min = 60000;
  const on = () => !!F.list_scene || /[?&]list=1(?:&|$)/.test((window.location && window.location.search) || '');
  const face = head => JSON.stringify({ background: 3, arms: 1, body: 3, neck: 1, head });
  const LH = { id: '1-172', name: 'Lorraine-Hamilton', tag: 'OH', pfp: face(6) }, TERN = { id: '1-61', name: 'Tern', tag: 'OH', pfp: face(1) }, ILEX = { id: '1-322', name: 'Ilex', tag: 'OH', pfp: face(3) };
  const CHAT = { id: '1-2210', name: 'Chatrbocks', tag: 'OH', pfp: face(2) }, WREN = { id: '1-405', name: 'Wren', tag: 'OH', pfp: null }, SABLE = { id: '1-1204', name: 'Sable', tag: 'TW', pfp: null };
  const BOT = { id: '1-9', name: 'OrbitalHydro Bot', tag: 'OH', pfp: null }, YOU = { id: '1-194', name: 'Marrow', tag: 'OH', pfp: face(4) };
  const room = M.room('long', 'Dockside Watch', 'local', { canonical_alias: '#dockside:' + HS, topic: 'Who holds Dockside tonight', members: 46, unread: 0 });
  const LONG = 'Count on me for North Ring until the refinery cycle ends, then I hand over to Wren. If Kestrel brings the starfighters back before that, call it here and I will pull my fleet home first; I would rather lose the slot than the planet. Ore is at 418g and climbing, so the next raid will be worth stopping.';
  const lines = [
    M.msg('l1', BOT, 'joined', 95, { kind: 'event' }), M.msg('l2', BOT, 'named the room \u201cDockside Watch\u201d', 95, { kind: 'event' }), M.msg('l3', BOT, 'changed the topic', 95, { kind: 'event' }), M.msg('l4', CHAT, 'joined', 94, { kind: 'event' }),
    M.msg('l5', TERN, 'Dockside is ours for the night.', 60),
    M.msg('l6', TERN, 'Two water fleets on station, one more coming.', 59),
    M.msg('l7', TERN, 'Shield at 62. Proof is ours if anyone starts it.', 57, { edited: true }),
    M.msg('l8', LH, LONG, 55),
    M.msg('l9', YOU, 'I can start the proof.', 54, { reply_to: '$l7', reply_sender: 'Tern', reply_excerpt: 'Shield at 62. Proof is ours if anyone starts it.' }),
    M.msg('l10', YOU, 'Running now.', 53),
    M.msg('l11', TERN, 'Good. Ping me when it lands.', 44),
    M.msg('l12', ILEX, 'joined', 40, { kind: 'event' }), M.msg('l13', SABLE, 'joined', 40, { kind: 'event' }), M.msg('l14', WREN, 'joined', 39, { kind: 'event' }), M.msg('l15', CHAT, 'joined', 39, { kind: 'event' }),
    M.msg('l16', ILEX, 'Evening. Who has the slot?', 30),
    M.msg('l17', ILEX, 'Never mind, I see it.', 29, { reactions: [{ key: ':okay:', count: 2, mine: false, who: ['Tern', 'Wren'] }] }),
    M.msg('l18', ILEX, 'Eight minutes later: still quiet.', 21),
    M.msg('l19', WREN, 'Quiet here too.', 4),
  ];
  const SCENE = {}, seen = {};
  const wrap = (name, scene) => { SCENE[name] = scene; seen[name] = F[name]; };
  const core = window.__TAURI__ && window.__TAURI__.core, door = core && core.invoke;
  if (door) core.invoke = (command, args) => {
    if (!on() || !SCENE[command] || F[command] !== seen[command]) return door.call(core, command, args);
    window.__CALLS__.push({ command, args: args || {} });
    try { return Promise.resolve(SCENE[command](args || {}, F[command])); } catch (e) { return Promise.reject(e); }
  };
  const clone = v => JSON.parse(JSON.stringify(v));
  const call = (prev, a) => { if (prev === undefined) throw new Error('No sample data'); return typeof prev === 'function' ? prev(a) : clone(prev); };
  wrap('matrix_rooms', (a, prev) => { const r = call(prev, a); if (a.guildId === '0-1') { r.rooms = r.rooms.concat([clone(room)]); r.activity = Object.assign({}, r.activity, M.activityOf({ [room.room_id]: lines })); } return r; });
  wrap('matrix_timeline', (a, prev) => (a.roomId === room.room_id ? clone({ room, messages: lines, seen: null }) : call(prev, a)));
  window.__LIST__ = { room, lines, LONG };
})();
/* 10x panels — builder P (the conversations, the context column, the SEND ticket): what you can send from and what a
   send would do, in the backend's shapes. mcp_inventory (tools/board_pages.rs: your vault's coins, exact amounts as
   strings), mcp_alpha_stores (industry.rs: each treasury one of your identities can spend, its vault Alpha and who signs),
   mcp_ticket_preview / mcp_ticket_sign for send and guild_send (ticket_acts.rs: plan, effect, balance, refusal,
   signs_as). Each answers only where nothing earlier (another fixture, a test's `fix`) already does. */
(function () {
  'use strict';
  const F = window.__FIX__, has = k => { try { return !!F[k]; } catch (e) { return false; } };
  const ME = '1-194', names = { '1-61': 'Tern', '1-88': 'Kestrel', '1-1204': 'Sable', '1-172': 'Lorraine-Hamilton', '1-322': 'Ilex' };
  const held = { you: { ualpha: 2418500000, 'uguild.0-7': 900000000 }, '0-1': { ualpha: 12400000000 } };
  const coin = (denom, amount, info) => Object.assign({ denom, amount, amount_exact: String(amount), sendable: true, base_name: null, display_name: null, exponent: 6, guild_id: null, guild_tag: null }, info || {});
  if (!has('mcp_inventory')) F.mcp_inventory = a => ({ player: { player_id: a.player || ME, index: null, name: 'Marrow', address: 'structs1marrow', vault_address: 'structs1vault194', pfp_attrs: null },
    assets: [coin('ualpha', held.you.ualpha, { display_name: 'Alpha' }), coin('uguild.0-7', held.you['uguild.0-7'], { display_name: 'Tide', guild_id: '0-7', guild_tag: 'TW' }), { denom: 'ore', amount: 418, sendable: false, display_name: 'Ore', base_name: 'g', exponent: 0 }], bank_error: null });
  if (!has('mcp_alpha_stores')) F.mcp_alpha_stores = () => ({ guilds: [
    { guild_id: '0-1', name: 'Orbital Hydro', owner: ME, owner_name: 'Marrow', role: 'owner', vault_ualpha: held['0-1'].ualpha, signs_as: { id: ME, words: 'Marrow · 1-194 · owner' }, vault_tokens: '0', token_denom: 'uguild.0-1', assets: [{ denom: 'ualpha', amount: String(held['0-1'].ualpha), sendable: true, display_name: 'Alpha', exponent: 6 }] },
    { guild_id: '0-15', name: 'Kilgore Crabla', owner: '1-900', owner_name: 'Kilgore', role: 'member', rank: 4, vault_ualpha: 800000000, none_held: { object: '0-15', who_can: '1-900', right: 'spend the treasury' } }] });
  const words = (denom, base) => (denom === 'ualpha' ? (base / 1e6).toLocaleString('en-US') + 'g' : (base / 1e6).toLocaleString('en-US') + ' TIDE');
  /* Answered at the door, as the cards scene above answers its raid preview: a send or guild_send preview is ours
     while nothing set the command again after this file loaded; every other act goes on to the answers before it. */
  const sendPreview = a => {
    const args = a.args || {}, to = (args.to || [])[0] || {}, denom = args.denom || 'ualpha', amount = Number(to.amount) || 0, who = names[to.player] || to.player;
    const purse = a.act === 'guild_send' ? held[args.guild] || {} : held.you, bal = purse[denom] || 0, from = a.act === 'guild_send' ? 'Orbital Hydro treasury' : 'You';
    const pv = { act: a.act, plan: { label: 'Send ' + words(denom, amount) + ' · ' + who + (a.act === 'guild_send' ? ' · from ' + from : ''), key: 'cmd-enter' }, effect: [{ label: from, value: words(denom, bal) + ' → ' + words(denom, bal - amount) }, { label: who, value: '+' + words(denom, amount) }],
      balance: bal, signs_as: { id: ME, words: a.act === 'guild_send' ? 'Marrow · 1-194 · for the treasury' : 'Marrow · 1-194 · your vault' }, signs_words: 'send 1 · 1 signature', steps: [{ msg: a.act, done: false }] };
    if (!amount) pv.refusal = { words: 'Send to ' + who + ' not sent · 0', code: 'zero' };
    else if (amount > bal) pv.refusal = { words: 'Send not sent · ' + words(denom, amount) + ' of ' + words(denom, bal) + ' held', code: 'balance' };
    return pv;
  };
  const seenPreview = F.mcp_ticket_preview, core = window.__TAURI__ && window.__TAURI__.core, door = core && core.invoke;
  /* The Ore Extractor a MINE call hashes for (the cards scene's 5-301), its card as matrix_refs answers one. */
  const EXTRACTOR = { id: '5-301', kind: 'struct', icon: 'icon-ore-extractor', title: 'Ore Extractor', subtitle: '5-301 · [OH] Lorraine-Hamilton', rows: [], owner: '1-172', owner_ref: { id: '1-172', name: 'Lorraine-Hamilton', tag: 'OH', pfp_attrs: null }, planet_id: '2-6100', type_name: 'Ore Extractor', ambit: 'land', category: 'planet', built: true, online: true, destroyed: false, actions: [] };
  if (door) core.invoke = (command, args) => {
    if (command === 'matrix_refs' && args && (args.ids || []).includes('5-301')) return Promise.resolve(door.call(core, command, args)).then(r => { const refs = (r && r.refs) || []; return Object.assign({}, r, { refs: refs.some(c => c && c.id === '5-301') ? refs : refs.concat([JSON.parse(JSON.stringify(EXTRACTOR))]) }); });
    if (command !== 'mcp_ticket_preview' || !args || (args.act !== 'send' && args.act !== 'guild_send') || F.mcp_ticket_preview !== seenPreview || window.__FIXTURE__) return door.call(core, command, args);
    window.__CALLS__.push({ command, args });
    try { return Promise.resolve(sendPreview(args)); } catch (e) { return Promise.reject(e); }
  };
  if (!has('mcp_ticket_sign')) F.mcp_ticket_sign = a => ({ ok: true, key: a.act + '-1', result: { words: 'Sent ' + words(a.args.denom || 'ualpha', Number(a.args.to[0].amount)) + ' to ' + (names[a.args.to[0].player] || a.args.to[0].player) }, steps: [{ msg: a.act, done: true }], line: {} });
})();
/* Real-app review, round 1 (.claude/canvas-desktop-sui/REAL_APP_R1.md): what the owner's real account had that the
   sample data never did. Switched on by `real_scene: true` in a test's `fix`, or `?real=1` on the harness page.
     M4  a quiet room whose tail is joins, one a day apart for weeks (#QUIET WATCH)
     M5  an invitation with no name (an older app named it by its raw id), and a DM invitation (who asked)
     M6  a power offer whose owner the card names by id only (1-170): the name comes from their own card
     M8  fourteen treasuries you sign for, most of them empty, one long name, one holding 211.76kg
     M10 who may do what to whom: `real_role` member | mod | officer (unset: mod and officer at once). In #QUIET WATCH
         your power is 50 as a mod (Tern 0 under you, Ilex 50 beside you); your guild's levers let an officer invite
         and remove; you are rank 2, Tern rank 5 (under you), Ilex rank 1 (over you); Sable serves another guild. */
(function () {
  'use strict';
  if (typeof window.__FIXTURE__ === 'function') return;
  const F = window.__FIX__, M = window.__MSG__, HS = M.HS, now = Date.now(), min = 60000, day = 1440;
  const on = () => !!F.real_scene || /[?&]real=1(?:&|$)/.test((window.location && window.location.search) || '');
  const role = () => F.real_role || 'both', isMod = () => role() === 'mod' || role() === 'both', isOfficer = () => role() === 'officer' || role() === 'both';
  const face = head => JSON.stringify({ background: 2, arms: 1, body: 2, neck: 1, head });
  const TERN = { id: '1-61', name: 'Tern', tag: 'OH', pfp: face(1) }, ILEX = { id: '1-322', name: 'Ilex', tag: 'OH', pfp: face(3) }, YOU = { id: '1-194', name: 'Marrow', tag: 'OH', pfp: face(4) };
  const TRENDY = { id: '1-303', name: 'Trendy', tag: 'OH', pfp: null }, JAFLIN = { id: '1-4511', name: 'Jaflin', tag: 'OH', pfp: null }, THAV = { id: '1-4600', name: 'Thav', tag: 'OH', pfp: null }, T26 = { id: '1-5821', name: 'T2610152226', tag: 'OH', pfp: null };
  const quiet = M.room('quiet', 'Quiet Watch', 'local', { canonical_alias: '#quiet-watch:' + HS, topic: 'North side, nights', members: 9, unread: 0, my_power: 50 });
  const lines = [
    M.msg('q1', TERN, 'Anyone on the north side tonight?', 60 * day),
    M.msg('q2', ILEX, 'Spare power going cheap: 10-170', 50 * day),
    M.msg('q3', TRENDY, 'joined', 40 * day, { kind: 'event' }), M.msg('q4', JAFLIN, 'joined', 30 * day, { kind: 'event' }),
    M.msg('q5', THAV, 'joined', 20 * day, { kind: 'event' }), M.msg('q6', T26, 'joined', 3 * day, { kind: 'event' }),
  ];
  /* M5: an older app named an invitation by its raw id; the app now calls it "Untitled room". */
  const RAW = '!0l-71TrNvmMF4KwVD9Bwyy7dvuUd7NJ6Tu8n15cShAg';
  const invites = [M.room('raw', RAW, 'invite', { room_id: RAW, joined: false, invited: true, members: 0 }),
    M.room('dminv', 'Reactin', 'invite', { joined: false, invited: true, invited_by: 'Reactin', player_id: '1-195', members: 0 })];
  invites[0].room_id = RAW; invites[0].name = RAW;
  const REFS = {
    '10-170': { id: '10-170', kind: 'provider', icon: 'icon-transfers', title: 'Provider 10-170', subtitle: 'Power offer', rows: [{ label: 'Rate', value: '1 ualpha / mW / block' }],
      owner: { id: '1-170' }, policy: 'openMarket', provider: { rate_amount: 1, rate_denom: 'ualpha', denom_label: 'ualpha', capacity_min: 250000, capacity_max: 3200000, duration_min: 1000, duration_max: 10000, open: true }, actions: [] },
    '1-170': { id: '1-170', kind: 'player', icon: 'icon-member', title: 'Zarnoff', subtitle: '[OH] PID #1-170', pfp_attrs: null, rows: [], planet_id: '2-170', fleet_id: '9-170', actions: [] },
  };
  /* M8: fourteen treasuries. */
  const T = (id, name, ualpha) => ({ guild_id: id, name, owner: '1-194', owner_name: 'Marrow', role: 'owner', vault_ualpha: ualpha, signs_as: { id: '1-194', words: 'Marrow · 1-194 · founder' }, vault_tokens: '0', token_denom: 'uguild.' + id, assets: [{ denom: 'ualpha', amount: String(ualpha), sendable: true, exponent: 6, display_name: 'Alpha' }] });
  const STORES = { guilds: [T('0-1', 'Orbital Hydro', 12400000000), T('0-31', 'Kilgore Crabla Guild of the Very Long Name', 211766039988), T('0-32', 'Huabing', 891980000),
    ...['Anon', 'Bad', 'Gns', 'Mad', 'Rc', 'Rekt', 'Seiken', 'Sloth', 'Sneaky', 'Techno', 'Uju'].map((n, i) => T('0-4' + i, n, 0))] };
  /* M10 */
  const members = [{ user_id: M.ME, player_id: '1-194', name: 'Marrow', is_self: true, presence: { state: 'online' } }, { user_id: '@1-61:' + HS, player_id: '1-61', name: 'Tern', is_self: false, presence: { state: 'online' } }, { user_id: '@1-322:' + HS, player_id: '1-322', name: 'Ilex', is_self: false, presence: { state: 'online' } }, { user_id: '@1-1204:matrix.tw.test', player_id: '1-1204', name: 'Sable', is_self: false, presence: { state: 'offline' } }];
  const levels = () => ({ users: { ['@1-322:' + HS]: 50, [M.ME]: isMod() ? 50 : 0 }, users_default: 0, kick: 50, ban: 50, invite: 0, redact: 50 });
  const SCENE = {}, seen = {};
  const wrap = (name, scene) => { SCENE[name] = scene; seen[name] = F[name]; };
  const core = window.__TAURI__ && window.__TAURI__.core, door = core && core.invoke;
  if (door) core.invoke = (command, args) => {
    if (!on() || !SCENE[command] || F[command] !== seen[command]) return door.call(core, command, args);
    window.__CALLS__.push({ command, args: args || {} });
    try { return Promise.resolve(SCENE[command](args || {}, F[command])); } catch (e) { return Promise.reject(e); }
  };
  const clone = v => JSON.parse(JSON.stringify(v));
  const call = (prev, a) => { if (prev === undefined) throw new Error('No sample data'); return typeof prev === 'function' ? prev(a) : clone(prev); };
  const q = () => Object.assign(clone(quiet), { my_power: isMod() ? 50 : 0 });
  wrap('matrix_rooms', (a, prev) => { const r = call(prev, a); if (a.guildId === '0-1') { r.rooms = r.rooms.concat([q()], clone(invites)); r.activity = Object.assign({}, r.activity, M.activityOf({ [quiet.room_id]: lines })); } return r; });
  wrap('matrix_timeline', (a, prev) => (a.roomId === quiet.room_id ? clone({ room: q(), messages: lines, seen: null }) : call(prev, a)));
  wrap('matrix_refs', (a, prev) => { const base = call(prev, a), got = (base && base.refs) || []; return { refs: got.concat((a.ids || []).filter(id => REFS[id] && !got.some(c => c.id === id)).map(id => clone(REFS[id]))) }; });
  wrap('matrix_room_roles', (a, prev) => (a.roomId === quiet.room_id ? { levels: levels(), create: { sender: '@1-9:' + HS }, actor: M.ME, actor_membership: 'join', room_id: a.roomId } : call(prev, a)));
  wrap('matrix_members', (a, prev) => (a.roomId === quiet.room_id ? { members: clone(members) } : call(prev, a)));
  wrap('mcp_alpha_stores', () => clone(STORES));
  wrap('terminal_guild_admin_overview', a => ({ ok: true, guild_id: a.guildId || '0-1', name: 'Orbital Hydro', owner: '1-1', levers: { invite: { ok: isOfficer(), why: isOfficer() ? null : 'needs membership' }, kick: { ok: isOfficer(), why: isOfficer() ? null : 'needs membership' } }, entry_rank: 101 }));
  wrap('terminal_guild_members', a => ({ guild_id: a.guildId || '0-1', members: [{ player_id: '1-194', name: 'Marrow', rank: 2 }, { player_id: '1-61', name: 'Tern', rank: 5 }, { player_id: '1-322', name: 'Ilex', rank: 1 }] }));
  wrap('mcp_player_profile', a => ({ entity: { Player: { id: a.player, guildId: a.player === '1-1204' ? '0-7' : '0-1', planetId: '2-' + String(a.player).slice(2), substationId: '4-1' } } }));
  wrap('terminal_guild_admin_preview', a => ({ ok: true, guild_id: a.guildId, action: a.action, target: a.args && a.args.player, signed_as: { player_id: '1-194' }, payload: {}, warnings: [], impact: {} }));
  wrap('terminal_guild_admin', a => ({ ok: true, tx: 'ABCDEF0123456789', guild_id: a.guildId, action: a.action }));
  wrap('matrix_membership', a => ({ ok: true, room_id: a.roomId, user_id: a.userId, action: a.action }));
  window.__REAL__ = { quiet, lines, invites, RAW, STORES, REFS };
})();

/* Chat round 3 (builder C) — reporting and nameless objects in the cards scene (`cards_scene: true`), appended to it:
   · finished raids in mcp_raids (raid_view.rs RaidRow, `planet_name` from planet_names::annotate): yours on Saltmarsh
     14 min ago (WON, 1.2kg of ore — not shared in the room: the SHARE strip's result), yours on Brackwater 22 min ago
     (LOST — shared, k15), and a rival's win over nobody of ours on Cinderfall (k17: RAIDER WON, red);
   · a substation with no name of its own (4-1, the refs card titled "Substation 4-1", k13);
   · an offer whose seller never set a name (10-1 by 1-170: the chain's name is "", the player card's title its id, k14);
   · a battle result a guild-mate posted (k16: WON · 02:31 · 1 OF 9 LOST). */
(function () {
  'use strict';
  if (typeof window.__FIXTURE__ === 'function') return;
  const F = window.__FIX__, M = window.__MSG__, C = window.__CARDS__, now = Date.now(), min = 60000, on = () => !!F.cards_scene;
  if (!M || !C) return;
  const TERN = { id: '1-61', name: 'Tern', tag: 'OH', pfp: JSON.stringify({ background: 2, arms: 1, body: 2, neck: 1, head: 1 }) }, ILEX = { id: '1-322', name: 'Ilex', tag: 'OH', pfp: null };
  const YOU = { id: '1-194', name: 'Marrow', tag: 'OH', pfp: JSON.stringify({ background: 2, arms: 1, body: 2, neck: 1, head: 4 }) };
  const status = (refs) => ({ ping: { v: 1, kind: 'status', subject: null, refs, note: '' } });
  C.lines.push(
    M.msg('k13', ILEX, '4-1', 3),
    M.msg('k14', ILEX, '10-1', 2.6),
    M.msg('k15', YOU, 'Status · 2-9177 · 9-194', 2.2, status([{ kind: 'raid', id: '2-9177' }, { kind: 'fleet', id: '9-194' }])),
    M.msg('k16', TERN, 'Victory vs Hard in 02:31 · lost 1 of 9 — https://structs.app/sim/spear-1/AbCdEfGhIjKlMnOpQrStUvWxYz', 1.8, { sim: { v: 1, kind: 'result', battle: 'spear-1', result: 'AbCdEfGhIjKlMnOpQrStUvWxYz', name: 'Spearpoint', difficulty: 'hard', block_ms: 6000, units: [9, 9], link: 'https://structs.app/sim/spear-1/AbCdEfGhIjKlMnOpQrStUvWxYz',
      outcome: { winner: 'player', verdict: 'Victory', forfeit: false, stalemate: false, revision: 1, current: true, blocks: 30, seconds: 151, time: '02:31', lost: 1, fielded: 9, lost_them: 9, line: 'Victory vs Hard in 02:31 · lost 1 of 9' } } }),
    M.msg('k17', TERN, 'Status · 2-7311 · 9-88', 1.4, status([{ kind: 'raid', id: '2-7311' }, { kind: 'fleet', id: '9-88' }])));
  Object.assign(C.REFS, {
    '10-1': { id: '10-1', kind: 'provider', icon: 'icon-transfers', title: 'Provider 10-1', subtitle: 'From 1-170', rows: [{ label: 'Rate', value: '1 EEP / 1KW / block' }, { label: 'Market', value: 'openMarket' }],
      owner: { id: '1-170', name: null, tag: null, pfp_attrs: JSON.stringify({ head: 74, neck: 1, body: 52, arms: 32, background: 5 }) }, policy: 'openMarket',
      provider: { rate_amount: 1, rate_capacity: 1000000, rate_denom: 'uguild.0-1', denom_label: 'EEP', denom_display: 'Bleep', capacity_min: 1000000, capacity_max: 3000000000, duration_min: 100, duration_max: 1000000, substation_id: '4-4', open: true }, actions: [] },
    '1-170': { id: '1-170', kind: 'player', icon: 'icon-member', title: '1-170', subtitle: 'PID #1-170', pfp_attrs: null, rows: [], planet_id: null, guild_id: '0-1', actions: [] },
  });
  const RAIDS = [
    { planet_id: '2-9040', planet_name: 'Saltmarsh', fleet_id: '9-194', status: 'raidSuccessful', updated_ms: now - 14 * min, seized_ore: 1200, defender: '1-88', attacker: '1-194', our_side: 'attacker', live: false, stale: false },
    { planet_id: '2-9177', planet_name: 'Brackwater', fleet_id: '9-194', status: 'attackerDefeated', updated_ms: now - 22 * min, seized_ore: 0, defender: '1-88', attacker: '1-194', our_side: 'attacker', live: false, stale: false },
    { planet_id: '2-7311', planet_name: 'Cinderfall', fleet_id: '9-88', status: 'raidSuccessful', updated_ms: now - 50 * min, seized_ore: 640, defender: '1-3000', attacker: '1-88', our_side: 'none', live: false, stale: false },
  ];
  const core = window.__TAURI__ && window.__TAURI__.core, door = core && core.invoke;
  if (door) core.invoke = (command, args) => {
    if (!on() || command !== 'mcp_raids') return door.call(core, command, args);
    return Promise.resolve(door.call(core, command, args)).then(r => Object.assign({}, r, { raids: JSON.parse(JSON.stringify(RAIDS)).concat((r && r.raids) || []) }));
  };
})();
/* chat r3 — builder W, rewritten for C · Focus (2026-12-21): the busy raid scene tells the canvas's story
   (.claude/canvas-desktop-sui/b_chatdir.py, Chat-DirC-Raid): Kestrel (the rival) is raiding Dockside, your planet
   (2-223, named Dockside here), shield down, his proof about 3:12 away at his rate (mcp_raid_race), three starfighters
   in the air (mcp_raid_state's snapshot); Tern rallies the guild in #ORBITAL HYDRO — Tern and Halyard defending, Pike,
   Sable and Wren hashing, 9 answered, the counter-raid on Saltmarsh (Kestrel's home, 2-9040) open (Guild command's rally
   rows); Larch is short 20W (an answerable power ask); Ilex names you. Also, as before: #CREW OPS (a topic carrying its
   server's address, an image under a raw UUID, 3 unread), your raid on Saltmarsh's old result (the SHARE strip), Sector
   Blitz with your guild second. Switched on by `w_scene: true` in a test's `fix`, or `?w=1` on the harness page. */
(function () {
  'use strict';
  if (typeof window.__FIXTURE__ === 'function') return;
  const F = window.__FIX__, M = window.__MSG__, now = Date.now(), min = 60000;
  if (!M) return;
  const on = () => !!F.w_scene || /[?&]w=1(?:&|$)/.test(location.search || '');
  const face = head => JSON.stringify({ background: 1, arms: 1, body: 1, neck: 1, head });
  const TERN = { id: '1-61', name: 'Tern', tag: 'OH', pfp: face(1) }, ILEX = { id: '1-322', name: 'Ilex', tag: 'OH', pfp: face(3) }, LARCH = { id: '1-5102', name: 'Larch', tag: 'OH', pfp: face(2) };
  const PEOPLE = [['1-61', 'Tern', 1], ['1-322', 'Ilex', 3], ['1-406', 'Halyard', 5], ['1-407', 'Pike', 2], ['1-1204', 'Sable', null], ['1-405', 'Wren', 6], ['1-5102', 'Larch', 2], ['1-88', 'Kestrel', null]];
  const CREW = M.room('crew', 'Crew Ops', 'local', { canonical_alias: '#crew-ops:' + M.HS, topic: 'Public chat for OrbitalHydro / crew.oh.energy', members: 9, unread: 3 });
  M.R_W = { crew: CREW };
  M.T[CREW.room_id] = [
    M.msg('cw1', TERN, 'Shift change at the top of the hour.', 40),
    M.msg('cw2', ILEX, 'On it.', 30),
    M.msg('cw3', TERN, '0E9A36F1-6DA1-406A-BE1C-72ADD3BD62B8.GIF', 6, { kind: 'image', mxc: 'mxc://' + M.HS + '/uuidgif', width: 200, height: 120 }),
    M.msg('cw4', ILEX, 'harbour-at-dusk.png', 4, { kind: 'image', mxc: 'mxc://' + M.HS + '/dusk', width: 320, height: 200 }),
    M.msg('cw5', TERN, 'Who is on tonight?', 2),
  ];
  const RALLY = { v: 1, kind: 'rally', raid: { planet: '2-223', member: '1-194', attacker: '1-88', fleet: '9-88' }, home: '2-9040', asks: ['raid', 'contribute', 'watch'], direct: false, note: 'On it. Everyone in, Kestrel\'s fleet is all air.' };
  /* The guild room's story, in order. */
  const STORY = () => [
    M.msg('ws0', TERN, 'Morning. Saltmarsh looks thin tonight.', 20),
    M.msg('wr1', TERN, RALLY.note, 6, { ping: JSON.parse(JSON.stringify(RALLY)) }),
    M.msg('ask2', LARCH, 'Larch asks the guild for power · needs 400W · station 4-3', 5, { power_ask: { v: 1, kind: 'ask', player: '1-5102', need_mw: 400000, short_mw: 20000, station: '4-3' } }),
    M.msg('wi1', ILEX, 'Marrow, your call. Claim Saltmarsh or I will.', 4, { mentions_me: true }),
  ];
  /* (The finished raid the TELL strip offers is on Gullrock: Saltmarsh is tonight's counter-raid target, still open.) */
  const RAIDS = [{ planet_id: '2-9041', planet_name: 'Gullrock', fleet_id: '9-194', status: 'raidSuccessful', updated_ms: now - 14 * min, seized_ore: 1200, defender: '1-88', attacker: '1-194', our_side: 'attacker', live: false, stale: false }];
  const SNAP = { ok: true, snapshot: { planet_id: '2-223', raider_id: '1-88', raider_name: 'Kestrel', owner_defenses_secure: false,
    structs: ['5-881', '5-882', '5-883'].map(id => ({ id, owner: '1-88', category: 'fleet', type_name: 'Starfighter', ambit: 'air', destroyed: false })) } };
  const clone = v => JSON.parse(JSON.stringify(v));
  const core = window.__TAURI__ && window.__TAURI__.core, door = core && core.invoke;
  if (!door) return;
  core.invoke = (command, args) => {
    if (!on()) return door.call(core, command, args);
    const a = args || {};
    if (command === 'matrix_rooms') return Promise.resolve(door.call(core, command, args)).then(r => {
      if (!r || !Array.isArray(r.rooms) || a.guildId !== '0-1') return r;
      const rooms = r.rooms.map(x => (x.room_id === M.R.guild.room_id ? Object.assign({}, x, { topic: 'Tonight: hit Saltmarsh', unread: 1, mention: true }) : x));
      return Object.assign({}, r, { rooms: rooms.concat([clone(CREW)]), activity: Object.assign({}, r.activity, M.activityOf({ [CREW.room_id]: M.T[CREW.room_id], [M.R.guild.room_id]: STORY() })) });
    });
    if (command === 'matrix_timeline' && a.roomId === M.R.guild.room_id) { window.__CALLS__.push({ command, args: a }); return Promise.resolve({ room: Object.assign(clone(M.R.guild), { topic: 'Tonight: hit Saltmarsh', unread: 1, mention: true }), messages: STORY(), seen: null }); }
    if (command === 'matrix_members' && a.roomId === M.R.guild.room_id) { window.__CALLS__.push({ command, args: a }); return Promise.resolve({ members: [{ user_id: M.ME, player_id: '1-194', name: 'Marrow', is_self: true, presence: { state: 'online' }, pfp_attrs: face(4) }].concat(PEOPLE.map(([id, name, f]) => ({ user_id: '@' + id + ':' + M.HS, player_id: id, name, is_self: false, presence: { state: id === '1-1204' ? 'unavailable' : 'online' }, pfp_attrs: f ? face(f) : null }))) }); }
    if (command === 'mcp_planet_names') return Promise.resolve(door.call(core, command, args)).then(r => { if (r && r.names && (a.ids || []).includes('2-223')) r.names['2-223'] = 'Dockside'; if (r && r.names && (a.ids || []).includes('2-9040')) r.names['2-9040'] = 'Saltmarsh'; return r; });
    /* Kestrel's home is Saltmarsh (2-9040), its shield down: his card names it, and it reads as a planet card. */
    if (command === 'matrix_refs') return Promise.resolve(door.call(core, command, args)).then(r => {
      r = r || { refs: [] };
      /* (Your fleet is away on your raid on Ashfall — the base raids say so — so Dockside has no fleet of yours at home.) */
      for (const c of r.refs || []) { if (c && c.id === '2-223') { c.title = 'Dockside'; c.planet_name = 'Dockside'; c.raided = true; c.shield = 0; } if (c && c.id === '1-88') c.planet_id = '2-9040'; if (c && c.id === '9-194') { c.away = true; c.location = '2-8812'; } }
      if ((a.ids || []).includes('2-9040') && !(r.refs || []).some(c => c && c.id === '2-9040')) (r.refs = r.refs || []).push({ id: '2-9040', kind: 'planet', icon: 'icon-planet', title: 'Saltmarsh', planet_name: 'Saltmarsh', subtitle: 'Owned by [CW] Kestrel', rows: [], owner: { id: '1-88', name: 'Kestrel', tag: 'CW', pfp_attrs: null }, shield: 0, raided: false, planet_id: '2-9040', actions: [] });
      return r;
    });
    if (command === 'mcp_raids') return Promise.resolve(door.call(core, command, args)).then(r => Object.assign({}, r, { raids: clone(RAIDS).concat(((r && r.raids) || []).map(x => (x.planet_id === '2-223' ? Object.assign({}, x, { status: 'shieldsVulnerable', updated_ms: now - 6 * min }) : x))) }));
    if (command === 'mcp_raid_race' && a.planetId === '2-223') { window.__CALLS__.push({ command, args: a }); return Promise.resolve({ planet_id: '2-223', status: 'armed', raider: { player_id: '1-88', fleet_id: '9-88', ours: false }, est_seconds_at_their_rate: 192, est_seconds_at_our_rate: null }); }
    if (command === 'mcp_raid_state' && a.planetId === '2-223') { window.__CALLS__.push({ command, args: a }); return Promise.resolve(clone(SNAP)); }
    if (command === 'mcp_power_ask_state') { window.__CALLS__.push({ command, args: a }); return Promise.resolve({ mine: null, answerable: [{ event_id: '$ask2', player_id: '1-5102', name: 'Larch', need_mw: 400000, short_mw: 20000, substation_id: '4-3', at_ms: now - 5 * min, add_mw: 20000 }] }); }
    if (command === 'mcp_guild_command') { window.__CALLS__.push({ command, args: a }); return Promise.resolve({ guild: '0-1', session_key: '0-1', me: { player: '1-194', rank: 4, rights: { rally: true, direct: false, publish: false, set_ladder: false } },
      rallies: [{ event_id: '$wr1', room_id: M.R.guild.room_id, poster: '1-61', poster_name: 'Tern', poster_rank: 1, at_ms: now - 6 * min, rally: clone(RALLY), claim: F.w_claimed ? { player: '1-194', name: 'Marrow' } : null, closed: false,
        tally: { total: 9, keys: [{ key: ':contributing:', names: ['Pike', 'Sable', 'Wren'] }] }, my_answers: [] }], rally_room_id: M.R.guild.room_id }); }
    /* The raid ticket's preview for the counter-raid: your fleet leads it from where it is. */
    if (command === 'mcp_ticket_preview' && a.act === 'raid') { window.__CALLS__.push({ command, args: a }); return Promise.resolve({ act: 'raid', planet: a.args.planet, raider: a.args.raider, from: '2-8812', at_home: false, fleet: '9-194', effect: [{ label: 'Proof', value: 'about 3 min' }] }); }
    if (command === 'mcp_rally_claim') { window.__CALLS__.push({ command, args: a }); F.w_claimed = !a.release; return Promise.resolve({ ok: true, claim: { player: '1-194', name: 'Marrow' } }); }
    if (command === 'mcp_contest') { window.__CALLS__.push({ command, args: a }); return Promise.resolve({ running: { contest_id: '2', status: 'active', start_height: 2580000, end_height: 2643640, scoring_mode: 'planet_sectors', win_points: 300, claim_points: 200 } }); }
    if (command === 'terminal_influence' && /^contests\/2\/guilds$/.test(a.path || '')) { window.__CALLS__.push({ command, args: a }); return Promise.resolve({ success: true, errors: [], data: [{ guild_id: '0-3', rank: 1, points: '4400' }, { guild_id: '0-1', rank: 2, points: '3800' }, { guild_id: '0-7', rank: 3, points: '1800' }], meta: {} }); }
    return door.call(core, command, args);
  };
})();
/* C · Focus (2026-12-21) — the quiet scene (Chat-DirC-Quiet): nothing live — no raid, no rally, no ask — and the guild
   room's ordinary morning: Sable's refinery is back, Pike has 40W spare, Larch joins, Wren welcomes him, Tern's drill at
   20:00 (pinned), you'll be there. The inventory gate counts its coloured runs. Switched on by `quiet_scene: true` in a
   test's `fix`, or `?quiet=1` on the harness page. */
(function () {
  'use strict';
  if (typeof window.__FIXTURE__ === 'function') return;
  const F = window.__FIX__, M = window.__MSG__, min = 60000;
  if (!M) return;
  const on = () => !!F.quiet_scene || /[?&]quiet=1(?:&|$)/.test(location.search || '');
  const face = head => JSON.stringify({ background: 1, arms: 1, body: 1, neck: 1, head });
  const P = (id, name, f) => ({ id, name, tag: 'OH', pfp: f ? face(f) : null });
  const SABLE = P('1-1204', 'Sable', 2), PIKE = P('1-407', 'Pike', 3), LARCH = P('1-5102', 'Larch', 5), WREN = P('1-405', 'Wren', 6), TERN = P('1-61', 'Tern', 1), YOU = P('1-194', 'Marrow', 4);
  const STORY = () => [
    M.msg('qs1', SABLE, 'Morning. Calder\'s refinery is back up.', 31), M.msg('qs2', SABLE, 'Ore\'s flowing again.', 30),
    M.msg('qs3', PIKE, 'Nice. Anyone short tonight? I have 40W spare.', 23),
    M.msg('qs4', LARCH, 'joined', 12, { kind: 'event' }),
    M.msg('qs5', WREN, 'Welcome, Larch.', 9),
    M.msg('qs6', TERN, 'Drill at 20:00 on the water wing. Bring subs.', 2),
    M.msg('qs7', YOU, 'I\'ll be there.', 0.5),
  ];
  const ROOM = () => Object.assign(JSON.parse(JSON.stringify(M.R.guild)), { topic: 'Drill at 20:00', unread: 0, mention: false, members: 9, pinned: ['$qs6'] });
  const core = window.__TAURI__ && window.__TAURI__.core, door = core && core.invoke;
  if (!door) return;
  core.invoke = (command, args) => {
    if (!on()) return door.call(core, command, args);
    const a = args || {}, said = v => { window.__CALLS__.push({ command, args: a }); return Promise.resolve(v); };
    if (command === 'matrix_rooms') return Promise.resolve(door.call(core, command, args)).then(r => (r && Array.isArray(r.rooms) && a.guildId === '0-1' ? Object.assign({}, r, { rooms: r.rooms.map(x => (x.room_id === M.R.guild.room_id ? ROOM() : x)), activity: Object.assign({}, r.activity, M.activityOf({ [M.R.guild.room_id]: STORY() })) }) : r));
    if (command === 'matrix_timeline' && a.roomId === M.R.guild.room_id) return said({ room: ROOM(), messages: STORY(), seen: null });
    if (command === 'matrix_pinned' && a.roomId === M.R.guild.room_id) return said({ room_id: a.roomId, messages: [STORY()[5]] });
    if (command === 'matrix_members' && a.roomId === M.R.guild.room_id) return said({ members: [YOU, TERN, SABLE, PIKE, LARCH, WREN, P('1-322', 'Ilex', 3), P('1-406', 'Halyard', 5), P('1-408', 'Dunlin-of-the-long-reach', 6)].map(p => ({ user_id: '@' + p.id + ':' + M.HS, player_id: p.id, name: p.name, is_self: p.id === '1-194', presence: { state: 'online' }, pfp_attrs: p.pfp })) });
    if (command === 'mcp_raids') return said({ raids: [], live: 0, ours: 0, finished: 0, height: 2612440, fetched_at_ms: Date.now() });
    if (command === 'mcp_guild_command') return said({ guild: '0-1', session_key: '0-1', me: { player: '1-194', rank: 4, rights: { rally: true } }, rallies: [], rally_room_id: M.R.guild.room_id });
    if (command === 'mcp_power_ask_state') return said({ mine: null, answerable: [] });
    if (command === 'mcp_contest') return said({ running: null });
    return door.call(core, command, args);
  };
})();
