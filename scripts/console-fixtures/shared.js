/* Sample answers for the three shared pieces: the dossier, Needs you, and Sim.
 * Shapes follow the Rust commands (not the older front-end fixtures). State
 * that a write changes lives in window.__SHARED__, so a re-read after a write
 * sees it. */
(function () {
  'use strict';
  const NOW = Date.now();
  const ME = '@you:oh.test', TERN = '@tern:oh.test', SABLE = '@sable:oh.test', KESTREL = '@kestrel:oh.test';
  const grudge = (id, over) => Object.assign({ player_id: id, label: null, guild_id: null, source: 'auto', weight: 5, note: null, attacks: 0, damage_taken: 0, structs_lost: 0, ore_lost: 0, first_seen_ms: NOW - 9e8, last_seen_ms: NOW - 7.2e6, expires_ms: null, muted: false, expired: false, heat: 1 }, over);
  const state = window.__SHARED__ = {
    protected: ['1-248'],
    grudges: [grudge('1-88', { label: 'Kestrel', guild_id: '0-9', attacks: 3, damage_taken: 14, structs_lost: 2, ore_lost: 212, heat: 8.5 })],
    held: {},
  };
  const lists = () => ({
    grudges: state.grudges.map(g => Object.assign({}, g)),
    priority_guilds: [{ guild_id: '0-9', label: 'Cinder Works', weight: 8 }],
    allies: ['0-7'], allied: [{ guild_id: '0-7', kind: 'partner', since_ms: NOW - 8e8 }], partners: ['0-7'],
    rival_guilds: [{ guild_id: '0-9', label: 'Cinder Works', since_ms: NOW - 6e8 }],
    yours: ['0-1'],
    counts: { yours: 1, allies: 1, partners: 1, rivals: 2, rival_guilds: 1, rival_players: state.grudges.length },
    protected_players: state.protected.slice(),
  });
  const PFP = '{"background":2,"arms":1,"body":4,"neck":1,"head":12}';
  const players = {
    '1-88': { Player: { id: '1-88', name: 'Kestrel', guildId: '0-9', guildRank: '2', planetId: '2-4410', fleetId: '9-88', primaryAddress: 'structs1kestrel', pfpClientRenderAttributes: PFP },
      gridAttributes: { ore: '4096', load: '1200', structsLoad: '800', capacity: '6000', connectionCapacity: '2000', lastAction: '2612400' }, playerInventory: { rocks: { denom: 'ualpha', amount: '250000000' } } },
    '1-194': { Player: { id: '1-194', name: 'You', guildId: '0-1', guildRank: '3', planetId: '2-223', fleetId: '9-194', pfpClientRenderAttributes: PFP },
      gridAttributes: { ore: '120', load: '100', structsLoad: '41000', capacity: '166000', connectionCapacity: '0' }, playerInventory: { rocks: { denom: 'ualpha', amount: '2418000000' } } },
    '1-300': { Player: { id: '1-300', name: '<img src=x onerror=alert(1)>', guildId: '', guildRank: '0', planetId: '', fleetId: '', pfpClientRenderAttributes: '' },
      gridAttributes: {}, playerInventory: {} },
  };
  const cards = {
    '2-4410': { id: '2-4410', kind: 'planet', icon: 'icon-planet', title: 'Planet 2-4410', subtitle: 'Kestrel', owner: { id: '1-88', name: 'Kestrel', tag: 'CW', pfp_attrs: PFP }, shield: 80, ore_text: '4.1Kg', structs_text: '9 / 16', raided: false, planet_id: '2-4410', rows: [{ label: 'Shield', value: '80' }], actions: [] },
    '9-88': { id: '9-88', kind: 'fleet', icon: 'icon-fleet', title: 'Fleet 9-88', subtitle: 'Kestrel', owner: { id: '1-88', name: 'Kestrel', tag: 'CW', pfp_attrs: PFP }, away: true, location: '2-8812', structs_text: '6 / 16', fleet_id: '9-88', rows: [], actions: [] },
    '0-9': { id: '0-9', kind: 'guild', icon: 'icon-guild', title: 'Cinder Works', subtitle: 'Guild 0-9', tag: 'CW', logo: null, stats: { members_text: '1,204', alpha_text: '88.10kg', capacity_text: '14.7MW', planets_text: '611' }, owner: { id: '1-61', name: 'JPEG', tag: 'CW', pfp_attrs: null }, comms: true, site: null, rows: [], actions: [] },
    '0-1': { id: '0-1', kind: 'guild', icon: 'icon-guild', title: 'Orbital Hydro', subtitle: 'Guild 0-1', tag: 'OH', logo: null, stats: { members_text: '5,078', alpha_text: '1.20Mg', capacity_text: '40MW', planets_text: '2,300' }, owner: { id: '1-5', name: 'Vesk', tag: 'OH', pfp_attrs: null }, comms: true, site: null, rows: [], actions: [] },
    '4-7': { id: '4-7', kind: 'substation', icon: 'icon-energy', title: 'Substation 4-7', subtitle: 'North Ring', owner: { id: '1-194', name: 'You', tag: 'OH', pfp_attrs: null }, capacity_mw: 9200000, load_mw: 8464000, capacity_text: '9.2KW', load_text: '8.5KW', connections: 41, rows: [], actions: [] },
    '5-3185': { id: '5-3185', kind: 'struct', icon: 'icon-deploy', title: 'Command Ship', subtitle: 'Struct 5-3185', owner: '1-88', owner_ref: { id: '1-88', name: 'Kestrel', tag: 'CW', pfp_attrs: PFP }, planet_id: '2-4410', type_name: 'Command Ship', ambit: 'space', health: 4, built: true, online: true, destroyed: false, work_text: '', work_task: null, rows: [], actions: [] },
    '10-3': { id: '10-3', kind: 'provider', icon: 'icon-energy', title: 'Provider 10-3', subtitle: 'Sable', owner: { id: '1-1204', name: 'Sable', tag: 'TW', pfp_attrs: null }, policy: 'open', provider: { rate_amount: 12, rate_denom: 'ualpha', denom_label: 'µg', capacity_min: 100000, capacity_max: 5000000, capacity_min_text: '100W', capacity_max_text: '5KW', duration_min: 600, duration_max: 144000, duration_min_text: '1h', duration_max_text: '10d', open: true }, rows: [], actions: [] },
  };
  const raidOnUs = { key: 'raid-on-us:2-223', kind: 'raid_on_us', room: 'military', subject: { kind: 'raid', id: '2-223', label: 'Raid on us · 2-223' }, title: 'Raid on us · 2-223', reason: 'Kestrel at 2-223 · shield 40', plan: { label: 'Map 2-223', act: 'map', args: { planet_id: '2-223' }, key: 'open' }, since_ms: NOW - 120000, scope: { me: true, armada: true } };
  const dark = { key: 'dark:4-7', kind: 'dark', room: 'industry', subject: { kind: 'substation', id: '4-7', label: 'Substation · 4-7' }, title: 'Substation · 4-7', reason: 'share 1.5KW · Mira + 2 replicants dark', plan: { label: 'Feed 4-7', act: 'feed', args: { substation_id: '4-7', need_share_mw: 1500000, add_mw: 400000 }, key: 'open' }, scope: { me: false, armada: true } };
  const join = { key: 'join:0-1', kind: 'join', room: 'galaxy', subject: { kind: 'guild', id: '0-1', label: 'Orbital Hydro' }, title: 'Mira · 1-55', reason: 'asks to join Orbital Hydro', plan: { label: 'Approve', act: 'approve', args: { guild: '0-1', guild_id: '0-1', player_ids: ['1-55'], substation_id: '4-1' }, key: 'open' }, scope: { me: true, armada: true, guilds: ['0-1'] } };
  const order = (id, name, room, st, more) => Object.assign({ id, name, group: 'economy', room, scope: '', state: st, budget: { used: 3, limit: 40, unit: 'acts/h' }, set_by: { actor: 'YOU', at_ms: 0 }, spends_charge: false, on: true }, more);
  const orders = () => {
    const base = [order('harvest', 'Harvest', 'industry', 'running'), order('build', 'Build', 'industry', 'blocked', { blocked_by: 'power', spends_charge: true }), order('raid', 'Raid', 'military', 'running', { autonomy: 'auto', spends_charge: true }),
      order('sweep', 'Sweep', 'industry', 'holding', { hold: { at_ms: NOW - 3.6e6, by: 'YOU', scope: 'ids', was_on: true } }), order('patrol', 'Patrol', 'military', 'holding', { on: false })];
    for (const o of base) if (state.held[o.id]) { o.state = 'holding'; o.hold = state.held[o.id]; delete o.blocked_by; }
    const n = s => base.filter(o => o.state === s).length;
    return { orders: base, counts: { running: n('running'), holding: n('holding'), blocked: n('blocked') }, rooms: {}, signing: { queued: 0, paused: false, gate_queued: 0 }, held: base.filter(o => o.hold).map(o => o.id) };
  };
  const frame = (kind, name, units, more) => Object.assign({ v: 1, kind, battle: 'B' + name, name, difficulty: 'difficult', block_ms: 6000, units, link: 'https://structs.app/sim/B' + name }, more);
  const outcome = (verdict, time, lost, fielded) => ({ winner: verdict === 'Victory' ? 'player' : 'computer', verdict, forfeit: false, stalemate: false, revision: 3, current: true, blocks: 31, seconds: 186, time, lost, fielded, lost_them: 6, line: verdict + ' in ' + time });
  const msg = (id, sender, name, self, ts, sim) => ({ event_id: id, sender, sender_name: name, body: 'Battle — ' + sim.link, kind: 'text', self, admin: false, ts, sim });
  const person = (sender, name, self, pid) => ({ sender, name, tag: 'OH', player_id: pid, pfp_attrs: null, self });
  const battles = {
    '$mirror': { room: '!dm-tern:oh.test', m: msg('$mirror', TERN, 'Tern', false, NOW - 3.6e6, frame('challenge', 'Mirror', [6, 6])), ladder: [{ rank: 1, sender: TERN, name: 'Tern', player_id: '1-77', pfp_attrs: null, ts: NOW - 3.5e6, event_id: '$r1', result: 'R1', outcome: outcome('Victory', '3:06', 2, 6) }], replies: [{ sender: TERN, name: 'Tern', self: false, event_id: '$t1', body: 'No Command Ship rush this time. <b>bold</b>', ts: NOW - 3.4e6 }] },
    '$wren': { room: '!ops:oh.test', m: msg('$wren', SABLE, 'Sable', false, NOW - 8.6e7, frame('challenge', 'Wren', [4, 4])), ladder: [{ rank: 1, sender: ME, name: 'You', player_id: '1-194', pfp_attrs: null, ts: NOW - 8e7, event_id: '$r2', result: 'R2', outcome: outcome('Victory', '2:41', 1, 4) }, { rank: 2, sender: SABLE, name: 'Sable', player_id: '1-1204', pfp_attrs: null, ts: NOW - 8.5e7, event_id: '$r3', result: 'R3', outcome: outcome('Defeat', '4:10', 4, 4) }], replies: [] },
    '$marrow': { room: '!ops:oh.test', m: msg('$marrow', ME, 'You', true, NOW - 7.2e6, frame('challenge', 'Marrow', [6, 6])), ladder: [], replies: [] },
    '$live': { room: '!ops:oh.test', m: msg('$live', KESTREL, 'Kestrel', false, NOW - 60000, frame('invite', 'Ashfall', [8, 8], { match: '!m1:oh.test' })), ladder: [], replies: [], live: null },
    '$ended': { room: '!ops:oh.test', m: msg('$ended', KESTREL, 'Kestrel', false, NOW - 9e7, frame('invite', 'Dross', [8, 8], { match: '!m2:oh.test' })), ladder: [], replies: [], live: { v: 1, kind: 'status', state: 'ended', guest: ME, winner: KESTREL, guest_name: 'You', winner_name: 'Kestrel', guest_id: '1-194', winner_id: '1-88', ts: NOW - 8.9e7 } },
  };
  const roomName = { '!dm-tern:oh.test': 'Tern', '!ops:oh.test': 'Ops' };

  Object.assign(window.__FIX__, {
    /* ── Dossier ── */
    mcp_player_profile: a => {
      const e = players[a.player];
      if (!e) throw new Error('rpc error: object not found');
      return JSON.parse(JSON.stringify({ player_id: a.player, entity: e, guild: e.Player.guildId === '0-9' ? { guild_id: '0-9', name: 'Cinder Works', tag: 'CW' } : e.Player.guildId === '0-1' ? { guild_id: '0-1', name: 'Orbital Hydro', tag: 'OH' } : null,
        ore_stats: { mined: 91000, seized: 12000, forfeited: 3000 }, planets_completed: { count: 14 }, raids_launched: { count: 37 },
        activity: { attacks_made: 214, attacks_taken: 95, raids_as_raider: 41, raids_as_target: 22, series: [] }, infusions: [], allocations: [] }));
    },
    mcp_player_detail: a => ({ player_id: a.player, index: null, name: (players[a.player] || { Player: {} }).Player.name || 'primary', role: 'primary', entity: players[a.player] || {}, struct_ids: ['5-3185', '5-3186'], struct_count: 9, structs_available: true, structs_error: null }),
    terminal_achievements: a => ({ player_id: a.player, height: 2612440, counters: { raids_launched: 19, raids_won: 12, ore_seized: 4120, ore_mined: 91000, kills: 41, structs_lost: 7 }, hulls: [], ambits: { damage: {}, kills: {} }, coverage: { combat: 'full' }, unavailable: {} }),
    mcp_war_bundle: () => ({ lists: lists(), targets: [], expeditions: [], incidents: [], shot_budget: { used: 0, cap: 20 }, postures: ['cautious', 'opportunist', 'aggressive'] }),
    mcp_config_set: a => {
      const p = a.payload || {};
      if (a.domain !== 'combat_lists') throw new Error('unknown domain');
      if (p.kind === 'protected') {
        const has = state.protected.includes(p.id);
        if (typeof p.expected === 'boolean' && p.expected !== has) throw new Error('Player protection changed. Refresh target lists.');
        state.protected = p.action === 'remove' ? state.protected.filter(x => x !== p.id) : has ? state.protected : state.protected.concat(p.id);
      } else if (p.kind === 'grudge') {
        const row = state.grudges.find(g => g.player_id === p.id);
        if (p.action === 'remove') state.grudges = state.grudges.filter(g => g.player_id !== p.id);
        else if (p.action === 'mute' || p.action === 'unmute') { if (row) row.muted = p.action === 'mute'; }
        else if (!row) state.grudges.push(grudge(p.id, { source: 'manual', label: p.label || null, guild_id: p.guild_id || null }));
      } else throw new Error("combat_lists: unknown kind '" + p.kind + "'");
      return { ok: true, lists: lists() };
    },
    matrix_refs: a => ({ refs: (a.ids || []).map(id => cards[id]).filter(Boolean).map(c => JSON.parse(JSON.stringify(c))) }),
    matrix_presence: () => ({ sharing: true, status: null, known: true, presence: { '1-88': { state: 'online', currently_active: true }, '1-77': { state: 'offline' } } }),
    mcp_raid_state: a => {
      if (a.fleetId) return { snapshot: null, reason: 'fleet is not at a planet right now' };
      if (a.planetId === '2-9999') return { generation: 1, snapshot: { planet_id: '2-9999', planet_observed: false, warning: 'planet unavailable: object not found' }, catalog: [] };
      return { generation: 4, catalog: [], snapshot: { planet_id: a.planetId, planet_observed: true, local_owners: {}, owner: '1-88', planetary_shield: 80, block_start_raid: 2612000, raid_status: 'ongoing', raiding_fleet: '9-194',
        fleets: ['9-194'], slots: { space: 4, air: 4, land: 4, water: 4 }, structs: [{ id: '5-3185', category: 'planet', destroyed: false }, { id: '5-3186', category: 'planet', destroyed: false }, { id: '5-3187', category: 'planet', destroyed: true },
          { id: '5-9001', category: 'fleet', owner: '1-194', destroyed: false }, { id: '5-9002', category: 'fleet', owner: '1-194', destroyed: false }, { id: '5-9003', category: 'fleet', owner: '1-194', destroyed: false }], stored_ore: 4096,
        owner_name: 'Kestrel', owner_pfp: PFP, owner_overloaded: false, owner_defenses_secure: false, raider_id: '1-194', raider_name: 'You', height: 2612440, fetched_at_ms: NOW, warning: null } };
    },
    /* A planet's activity, as raid_view.rs words it: two raids ended here, between routine rows. */
    mcp_raid_log: a => (a.planetId === '2-9999' ? (() => { throw new Error('log unavailable'); })() : { planet_id: a.planetId, partial: false, players: { '1-194': { name: 'You', pfp: PFP, tag: 'OH' }, '1-1204': { name: 'Sable', pfp: null, tag: 'TW' } }, rows: [
      { actor: '1-88', target: null, block: null, category: 'struct_block_build_start', date: '2026-12-09', time: '21:58:43', kind: 'economy', detail: '5-3186 build started' },
      { actor: '1-1204', target: null, block: null, category: 'raid_status', date: '2026-12-08', time: '14:45:02', kind: 'combat', detail: 'raid raidSuccessful by fleet 9-1204 — seized 173 ore' },
      { actor: '1-194', target: null, block: null, category: 'raid_status', date: '2026-12-02', time: '09:10:00', kind: 'combat', detail: 'raid attackerDefeated by fleet 9-194' },
    ] }),
    terminal_guild_admin_overview: a => {
      const id = a.guildId || '0-1';
      if (!cards[id]) throw new Error(id + ' is not a guild id');
      return { ok: true, guild_id: id, name: '', owner: id === '0-9' ? '1-61' : '1-5', member_count: id === '0-9' ? 1204 : 5078, officers: [{ player_id: '1-61', rank: 1 }, { player_id: '1-88', rank: 2 }], grants: [], rank_grants: [], pending: [], me: { player_id: '1-194', member: id === '0-1', rank: id === '0-1' ? 3 : null, owner: false, admin: false } };
    },
    mcp_diplomacy: a => ({ window: a.window || '14d', now_ms: NOW, lists: lists(), guilds: [{ guild_id: a.guild, totals: { raids_by: { landed: 4, defeated: 1, left: 0, voided: 0, total: 5 }, raids_on: { landed: 3, repelled: 6, left: 0, voided: 0, total: 9 }, ore_taken_g: 1912, ore_lost_g: 212, hulls_killed: 9, hulls_lost: 4 }, marks: [] }] }),
    mcp_object_records: a => ({ source: 'Configured chain LCD', records: (a.ids || []).map(id => id === '11-3'
      ? { id, path: '/structs/agreement/11-3', record: { Agreement: { id: '11-3', providerId: '10-3', owner: '1-194', capacity: '500000', endBlock: '2613040' } }, height: 2612440, server_time: null }
      : id === '4-9' ? { id, path: '/structs/substation/4-9', record: { Substation: { id: '4-9', owner: '1-88' }, gridAttributes: { connectionCapacity: '2740615', capacity: '9000000' } }, height: 2612440, server_time: null }
      : id === '3-12' ? { id, path: '/structs/reactor/3-12', record: { Reactor: { id: '3-12', owner: '1-5', guildId: '0-1' }, gridAttributes: { power: '40000000000' } }, height: 2612440, server_time: null }
        : { id, path: '/structs/x/' + id, error: 'API returned 500: object not found', absent: true }) }),
    sim_address_open: () => null,
    simulator_open: () => null,
    mcp_raid_view_open: a => ({ ok: true, label: 'raid-' + (a.planetId || a.fleetId), target: a.planetId ? { planet_id: a.planetId } : { fleet_id: a.fleetId } }),

    /* ── Needs you ── */
    mcp_needs_you: () => ({ count: 3, rows: [raidOnUs, dark, join].map(r => JSON.parse(JSON.stringify(r))),
      status: [{ key: 'power:1-194', room: 'industry', subject: { kind: 'player', id: '1-194' }, title: 'Power', words: '92% used · 1.5KW free', door: { label: 'Power', kind: 'section', id: 'power' } }],
      scope: 'armada', in_scope: ['raid-on-us:2-223', 'dark:4-7', 'join:0-1'], scopes: { me: 2, armada: 3, galaxy: 3, guilds: { '0-1': 1 } } }),
    mcp_orders_status: orders,
    /* The guilds this app knows by name (get_guild_configs). */
    get_guild_configs: [{ guild_id: '0-1', name: 'Orbital Hydro', guild_tag: 'OH', guild_api: 'https://guild.test/api', is_active: true }, { guild_id: '0-9', name: 'Cinder Works', guild_tag: 'CW', guild_api: 'https://cinder.test/api', is_active: false }],
    mcp_roster: () => ({ rows: [{ player_id: '1-194', role: 'primary' }, { player_id: '1-271', role: 'productive' }], refreshed_at_ms: NOW }),
    mcp_orders_hold: a => {
      const ids = (a.scope && a.scope.ids) || [];
      for (const id of ids) state.held[id] = { at_ms: NOW, by: 'YOU', scope: 'ids', was_on: true };
      return { held: ids, newly: ids, dropped_writes: 0, dropped: [], resume_n: Object.keys(state.held).length };
    },
    mcp_work: () => ({ tasks: [{ task_id: '2-223', task_type: 'MINE', status: 'running', percent_complete: '41.0%', eta: '3m', target_id: '5-88', state_since_ms: NOW - 60000 }], counts: { running: 6, waiting: 545, completed: 2 } }),
    mcp_raids: () => ({ raids: [
      { planet_id: '2-4410', fleet_id: '9-194', status: 'ongoing', updated_ms: NOW, seized_ore: 0, defender: '1-88', attacker: '1-194', our_side: 'attacker', live: true, stale: false },
      { planet_id: '2-223', fleet_id: '9-88', status: 'shieldsVulnerable', updated_ms: NOW, seized_ore: 0, defender: '1-194', attacker: '1-88', our_side: 'defender', live: true, stale: false },
      { planet_id: '2-500', fleet_id: '9-271', status: 'raidSuccessful', updated_ms: NOW - 9e6, seized_ore: 23, defender: '1-9', attacker: '1-271', our_side: 'attacker', live: false, stale: false }],
      live: 2, ours: 2, finished: 1, unidentified: 0, height: 2612440, stale_after_ms: 3600000, fetched_at_ms: NOW }),
    mcp_feed_lines: () => ({ lines: [
      { id: 'f-3', t_ms: NOW - 60000, actor: 'GUILD', subject: { kind: 'planet', id: '2-8812' }, words: 'rally answered for Ashfall · 14 in', severity: 'notice' },
      { id: 'f-2', t_ms: NOW - 120000, actor: 'ORDER', order: 'Raid', subject: { kind: 'planet', id: '2-4410' }, words: 'raid proof at 64%' },
      { id: 'f-1', t_ms: NOW - 300000, actor: 'YOU', words: 'raised the Harvest limit to 40 acts an hour' },
      { id: 'f-0', t_ms: NOW - 900000, actor: 'ORDER', order: 'Harvest', words: 'mined 2-223' }] }),

    /* ── Sim ── */
    matrix_status: () => ({ networks: [{ guild_id: '0-1', name: 'Orbital Hydro', tag: 'OH', homeserver: 'oh.test', active: true, logged_in: true, user_id: ME, state: 'ready' }] }),
    matrix_rooms: a => ({ guild_id: a.guildId, rally_room_id: null, rooms: [
      { room_id: '!dm-tern:oh.test', name: 'Tern', joined: true, invited: false, encrypted: false, muted: false, superseded: false, system: false, sim_match: false, unread: 1, player_id: '1-77', section: 'people', members: 2 },
      { room_id: '!ops:oh.test', name: 'Ops', joined: true, invited: false, encrypted: false, muted: false, superseded: false, system: false, sim_match: false, unread: 0, player_id: null, section: 'channels', members: 40 },
      { room_id: '!work:oh.test', name: 'Work bus', joined: true, encrypted: false, superseded: false, system: true, sim_match: false, unread: 0, player_id: null, section: 'system', members: 900 },
      { room_id: '!m1:oh.test', name: 'Match', joined: true, encrypted: false, superseded: false, system: false, sim_match: true, unread: 0, player_id: null, section: 'channels', members: 2 }] }),
    matrix_timeline: a => ({ room: { room_id: a.roomId, name: roomName[a.roomId] || '' }, seen: null, messages: [
      { event_id: '$plain-' + a.roomId, sender: TERN, sender_name: 'Tern', body: 'Ready when you are.', kind: 'text', self: false, admin: false, ts: NOW - 4e6 },
      ...Object.values(battles).filter(b => b.room === a.roomId).map(b => JSON.parse(JSON.stringify(b.m))),
      ...(a.roomId === '!ops:oh.test' ? [msg('$res', ME, 'You', true, NOW - 5e7, Object.assign(frame('result', 'Ossuary', [6, 6]), { result: 'R9', outcome: outcome('Defeat', '5:02', 6, 6) }))] : [])] }),
    matrix_sim_thread: a => {
      const b = battles[a.eventId];
      if (!b || b.room !== a.roomId) throw new Error('that challenge is gone');
      return JSON.parse(JSON.stringify({ guild_id: a.guildId, room_id: a.roomId, room_name: roomName[a.roomId], event_id: a.eventId, me: ME, author: person(b.m.sender, b.m.sender_name, b.m.self, null), ts: b.m.ts, frame: b.m.sim, ladder: b.ladder, reply_count: b.replies.length, replies: b.replies, live: b.live || null }));
    },
    sim_challenge_open: () => null,
    sim_live_join_open: () => null,
    mcp_player_search: a => ({ results: /tern|1-77/i.test(a.query) ? [{ player_id: '1-77', username: 'Tern', guild_id: '0-1', pfp: null, planet_id: '2-77', fleet_id: '9-77' }] : /zzz/.test(a.query) ? [] : [{ player_id: '1-88', username: 'Kestrel', guild_id: '0-9', pfp: PFP, planet_id: '2-4410', fleet_id: '9-88' }, { player_id: '1-1204', username: 'Sable', guild_id: '0-7', pfp: null, planet_id: null, fleet_id: null }] }),
  });
})();
