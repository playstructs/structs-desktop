/* Sample data for the object pages' acts (frontend/console/objects.js): a struct's page, a fleet's page, a planet's
 * tabs, a player's POWER / GUILD / ORDERS / IDENTITY. Load after shared.js and intel.js (it keeps their answers for
 * every id it does not name). Shapes: spectator.rs Snapshot/SpectatorStruct/SpectatorStructType, ticket.rs
 * mcp_ticket_preview, war.rs raid preview, chain_acts.rs mcp_chain_act_preview/sign, power_grid.rs mcp_grid_preview.
 *
 * The cast (canon): MERIDIAN 1-194 at DOCKSIDE 2-223 (renamed here from the intel sample), Command Ship 5-1 with a
 * Battleship 5-41 guarding it, a Cruiser 5-212 still being built, an Ore Extractor 5-2 and Ore Refinery 5-3.
 * VANTA-017 1-2917 (a replicant of MERIDIAN) raids TALLOW 2-5127 (BRINE 1-5127): Command Ship 5-2918, Stealth Bomber
 * 5-2931 hidden and guarding it; BRINE's Ore Extractor 5-77, Ore Bunker 5-78, Tank 5-79 (guards the extractor),
 * Defense Cannon 5-80. */
(function () {
  'use strict';
  const F = window.__FIX__, copy = v => JSON.parse(JSON.stringify(v)), now = Date.now();
  Object.assign(window.__PLANET_NAMES__ || {}, { '2-223': 'Dockside', '2-5127': 'Tallow', '2-9001': 'Weir' });
  const T = {
    1: { type_name: 'Command Ship', class_name: 'Command Ship', category: 'fleet', max_health: 6, movable: true, possible_ambit: 30, stealth_systems: false, build_charge: 1, build_draw: 50, counter_attack: 2, counter_attack_same_ambit: 2,
      primary_weapon: 'guidedWeaponry', primary_weapon_label: 'Local Missile', primary_weapon_ambits: 32, primary_weapon_damage: 2, primary_weapon_shots: 1, primary_weapon_charge: 3, move_charge: 3, defend_change_charge: 1, stealth_activate_charge: 0, activate_charge: 2 },
    2: { type_name: 'Battleship', class_name: 'Battleship', category: 'fleet', max_health: 8, movable: false, possible_ambit: 16, stealth_systems: false, build_charge: 1, build_draw: 135, counter_attack: 1,
      primary_weapon: 'unguidedWeaponry', primary_weapon_label: 'Bombardment', primary_weapon_ambits: 6, primary_weapon_armour_piercing: true, secondary_weapon: 'guidedWeaponry', secondary_weapon_label: 'Missile Battery', secondary_weapon_ambits: 16, secondary_weapon_damage: 2, secondary_weapon_shots: 1, secondary_weapon_charge: 5, primary_weapon_damage: 2, primary_weapon_shots: 1, primary_weapon_charge: 5, move_charge: 0, defend_change_charge: 1, stealth_activate_charge: 0 },
    3: { type_name: 'Stealth Bomber', class_name: 'Stealth Bomber', category: 'fleet', max_health: 3, movable: false, possible_ambit: 8, stealth_systems: true, build_charge: 1, build_draw: 125, counter_attack: 0,
      primary_weapon: 'guidedWeaponry', primary_weapon_label: 'Guided Bombs', primary_weapon_ambits: 6, primary_weapon_damage: 2, primary_weapon_shots: 1, primary_weapon_charge: 5, move_charge: 0, defend_change_charge: 1, stealth_activate_charge: 1 },
    4: { type_name: 'Ore Extractor', class_name: 'Ore Extractor', category: 'planet', max_health: 6, movable: false, possible_ambit: 4, stealth_systems: false, build_charge: 1, build_draw: 500, primary_weapon: 'noActiveWeaponry', primary_weapon_ambits: 0 },
    5: { type_name: 'Ore Refinery', class_name: 'Ore Refinery', category: 'planet', max_health: 6, movable: false, possible_ambit: 4, stealth_systems: false, build_charge: 1, build_draw: 400, primary_weapon: 'noActiveWeaponry', primary_weapon_ambits: 0 },
    6: { type_name: 'Cruiser', class_name: 'Cruiser', category: 'fleet', max_health: 6, movable: false, possible_ambit: 2, stealth_systems: false, build_charge: 1, build_draw: 110, primary_weapon: 'guidedWeaponry', primary_weapon_label: 'Torpedo', primary_weapon_ambits: 2, primary_weapon_damage: 2, primary_weapon_shots: 1, primary_weapon_charge: 3, defend_change_charge: 1 },
    7: { type_name: 'Tank', class_name: 'Tank', category: 'fleet', max_health: 3, movable: false, possible_ambit: 4, stealth_systems: false, build_charge: 1, build_draw: 75, counter_attack: 1, counter_attack_same_ambit: 1, attack_reduction: 1, primary_weapon: 'ballisticWeaponry', primary_weapon_ambits: 4, primary_weapon_damage: 1, primary_weapon_shots: 1, primary_weapon_charge: 3, defend_change_charge: 1 },
    8: { type_name: 'Ore Bunker', class_name: 'Ore Bunker', category: 'planet', max_health: 6, possible_ambit: 4, build_charge: 1, build_draw: 750, primary_weapon: 'noActiveWeaponry', primary_weapon_ambits: 0 },
    10: { type_name: 'Orbital Shield Generator', class_name: 'Orbital Shield Generator', category: 'planet', max_health: 6, possible_ambit: 16, build_charge: 1, build_draw: 200, planetary_shield_contribution: 25, primary_weapon: 'noActiveWeaponry', primary_weapon_ambits: 0 },
    9: { type_name: 'Planetary Defense Cannon', class_name: 'Defense Cannon', category: 'planet', max_health: 6, possible_ambit: 2, build_charge: 1, build_draw: 600, counter_attack: 0, primary_weapon: 'noActiveWeaponry', primary_weapon_ambits: 0 },
  };
  const u = (id, type_id, ambit, o) => Object.assign({ id, type_id, type_name: T[type_id].type_name, type_slug: '', category: T[type_id].category, owner: '1-194', ambit, slot: 0, health: T[type_id].max_health, max_health: T[type_id].max_health,
    destroyed: false, online: true, built: true, hidden: false, defending: false, defended: false, protects: null, is_command: false, side: 'defender' }, o);
  const DOCKSIDE = {
    planet_id: '2-223', planet_observed: true, local_owners: { '1-194': 'Meridian' }, owner: '1-194', owner_name: 'Meridian', owner_pfp: null, planetary_shield: 71, block_start_raid: 0, raid_status: '', raiding_fleet: null, fleets: ['9-194'],
    slots: { space: 4, air: 4, land: 4, water: 4 }, open_planet_slots: {}, stored_ore: 412, owner_charge: 4, viewer_charge: 4, owner_overloaded: false, owner_defenses_secure: true, height: 2612440, raider_id: null, raider_name: null, fetched_at_ms: now, warning: null,
    structs: [u('5-1', 1, 'space', { is_command: true, defended: true }), u('5-41', 2, 'space', { slot: 1, defending: true, protects: '5-1' }), u('5-212', 6, 'water', { slot: 1, built: false, online: false, health: 0 }),
      u('5-2', 4, 'land', { slot: 0 }), u('5-3', 5, 'land', { slot: 1 })],
    struct_types: { 1: T[1], 2: T[2], 4: T[4], 5: T[5], 6: T[6] },
  };
  const TALLOW = {
    planet_id: '2-5127', planet_observed: true, local_owners: { '1-2917': 'Vanta-017' }, owner: '1-5127', owner_name: 'Brine', owner_pfp: null, planetary_shield: 80, block_start_raid: 2612300, raid_status: 'ongoing', raiding_fleet: '9-2917', fleets: ['9-2917'],
    slots: { space: 4, air: 4, land: 4, water: 4 }, open_planet_slots: {}, stored_ore: 312, owner_charge: 2, raider_charge: 3, owner_overloaded: false, owner_defenses_secure: false, height: 2612440, raider_id: '1-2917', raider_name: 'Vanta-017', fetched_at_ms: now, warning: null,
    structs: [u('5-2918', 1, 'space', { owner: '1-2917', is_command: true, side: 'attacker', defended: true }), u('5-2931', 3, 'air', { owner: '1-2917', side: 'attacker', hidden: true, defending: true, protects: '5-2918' }),
      u('5-77', 4, 'land', { owner: '1-5127', defended: true }), u('5-78', 8, 'land', { owner: '1-5127', slot: 1 }), u('5-79', 7, 'land', { owner: '1-5127', protects: '5-77', defending: true }), u('5-80', 9, 'water', { owner: '1-5127' }),
      u('5-2940', 2, 'space', { owner: '1-2917', side: 'attacker', slot: 1, health: 3, max_health: 3 }), u('5-82', 10, 'space', { owner: '1-5127' })],
    struct_types: { 1: T[1], 2: T[2], 3: T[3], 4: T[4], 7: T[7], 8: T[8], 9: T[9], 10: T[10] },
  };
  /* AS: THRESH 2-8851, GRIMSBY 1-8851's (Tidewright, a rival): shut — the Command Ship 5-2207 home and online in land,
     Tanks 5-2219 and 5-2231 guarding it, a Pursuit Fighter 5-2240 in air. The siege plan is _base.js's (mcp_siege_plan). */
  const THRESH = {
    planet_id: '2-8851', planet_observed: true, local_owners: {}, owner: '1-8851', owner_name: 'Grimsby', owner_pfp: null, planetary_shield: 88, block_start_raid: 0, raid_status: '', raiding_fleet: null, fleets: ['9-8851'],
    slots: { space: 4, air: 4, land: 4, water: 4 }, open_planet_slots: {}, stored_ore: 610, owner_charge: 4, owner_overloaded: false, owner_defenses_secure: true, height: 2612440, raider_id: null, raider_name: null, fetched_at_ms: now, warning: null,
    structs: [u('5-2207', 1, 'land', { owner: '1-8851', is_command: true, defended: true }), u('5-2219', 7, 'land', { owner: '1-8851', health: 1, protects: '5-2207', defending: true }),
      u('5-2231', 7, 'land', { owner: '1-8851', slot: 1, protects: '5-2207', defending: true })],
    struct_types: { 1: T[1], 7: T[7] },
  };
  Object.assign(window.__PLANET_NAMES__ || {}, { '2-8851': 'Thresh' });
  const CATALOG = [{ id: 20, name: 'Ore Bunker', category: 'planet', build_charge: 1, possible_ambit: 4, is_command: false }, { id: 21, name: 'Orbital Shield Generator', category: 'planet', build_charge: 1, possible_ambit: 16, is_command: false },
    { id: 22, name: 'Jamming Satellite', category: 'planet', build_charge: 1, possible_ambit: 16, is_command: false }, { id: 23, name: 'Command Ship', category: 'fleet', build_charge: 1, possible_ambit: 30, is_command: true },
    { id: 3, name: 'Starfighter', category: 'fleet', build_charge: 1, possible_ambit: 16, is_command: false }, { id: 9, name: 'Tank', category: 'fleet', build_charge: 1, possible_ambit: 4, is_command: false },
    { id: 5, name: 'Pursuit Fighter', category: 'fleet', build_charge: 1, possible_ambit: 8, is_command: false }];
  const prevState = F.mcp_raid_state;
  F.mcp_raid_state = a => {
    if (a.planetId === '2-223' || a.fleetId === '9-194') return { generation: 7, catalog: copy(CATALOG), snapshot: copy(DOCKSIDE) };
    if (a.planetId === '2-5127' || a.fleetId === '9-2917') return { generation: 7, catalog: copy(CATALOG), snapshot: copy(TALLOW) };
    if (a.planetId === '2-8851') return { generation: 7, catalog: copy(CATALOG), snapshot: copy(THRESH) };
    return typeof prevState === 'function' ? prevState(a) : { snapshot: null, reason: 'not read' };
  };
  const card = (id, kind, planet, owner, o) => Object.assign({ id, kind, title: kind + ' ' + id, planet_id: planet, owner_ref: owner, rows: [], actions: [] }, o);
  const ME = { id: '1-194', name: 'Meridian', tag: 'OH', pfp_attrs: null }, VANTA = { id: '1-2917', name: 'Vanta-017', tag: 'OH', pfp_attrs: null }, BRINE = { id: '1-5127', name: 'Brine', tag: 'TW', pfp_attrs: null };
  const CARDS = {
    '5-1': card('5-1', 'struct', '9-194', ME, { type_name: 'Command Ship', ambit: 'space', health: 6, online: true, built: true }),
    '5-41': card('5-41', 'struct', '9-194', ME, { type_name: 'Battleship', ambit: 'space', health: 8, online: true, built: true }),
    '5-212': card('5-212', 'struct', '9-194', ME, { type_name: 'Cruiser', ambit: 'water', health: 0, online: false, built: false }),
    '5-2': card('5-2', 'struct', '2-223', ME, { type_name: 'Ore Extractor', ambit: 'land', health: 6, online: true, built: true }),
    '5-2918': card('5-2918', 'struct', '9-2917', VANTA, { type_name: 'Command Ship', ambit: 'space', health: 6, online: true, built: true }),
    '5-2931': card('5-2931', 'struct', '9-2917', VANTA, { type_name: 'Stealth Bomber', ambit: 'air', health: 3, online: true, built: true }),
    '5-79': card('5-79', 'struct', '2-5127', BRINE, { type_name: 'Tank', ambit: 'land', health: 3, online: true, built: true }),
    '5-2940': card('5-2940', 'struct', '9-2917', VANTA, { type_name: 'Battleship', ambit: 'space', health: 3, online: true, built: true }),
    '9-194': card('9-194', 'fleet', null, ME, { away: false, location: '2-223', structs_text: '3 / 16', fleet_id: '9-194' }),
    '9-2917': card('9-2917', 'fleet', null, VANTA, { away: true, location: '2-5127', structs_text: '2 / 16', fleet_id: '9-2917' }),
  };
  const prevRefs = F.matrix_refs;
  F.matrix_refs = a => ({ refs: (a.ids || []).map(id => (CARDS[id] ? copy(CARDS[id]) : typeof prevRefs === 'function' ? ((prevRefs(Object.assign({}, a, { ids: [id] })) || {}).refs || [])[0] : null)).filter(Boolean) });
  const prevRecords = F.mcp_object_records;
  F.mcp_object_records = a => ({ source: 'Configured chain LCD', records: (a.ids || []).map(id => (id === '2-223'
    ? { id, path: '/structs/planet/2-223', record: { Planet: { id: '2-223', owner: '1-194', status: 'active', spaceSlots: '4', airSlots: '4', landSlots: '4', waterSlots: '4' }, gridAttributes: { ore: '1240' } }, height: 2612440 }
    : /^5-/.test(id) && CARDS[id] ? { id, path: '/structs/struct/' + id, record: { Struct: { id, owner: CARDS[id].owner_ref.id, locationId: CARDS[id].planet_id, operatingAmbit: CARDS[id].ambit } }, height: 2612440 }
    : typeof prevRecords === 'function' ? prevRecords({ ids: [id] }).records[0] : { id, error: 'object not found', absent: true })) });
  /* Who this install holds: you and one replicant. */
  F.mcp_roster = () => ({ rows: [{ player_id: '1-194', role: 'primary', name: 'Meridian', planet_id: '2-223', fleet_id: '9-194', ore: 412 }, { player_id: '1-2917', role: 'raider', name: 'Vanta-017', index: 17, behaviour: 'raider', planet_id: '2-9001', fleet_id: '9-2917', ore: 0 }], refreshed_at_ms: now });
  const prevProfile = F.mcp_player_profile, prevDetail = F.mcp_player_detail;
  F.mcp_player_profile = a => (a.player === '1-8851' ? { player_id: '1-8851', guild: { id: '0-2', guild_id: '0-2', name: 'Tidewright', tag: 'TW' },
    entity: { Player: { id: '1-8851', index: '8851', guildId: '0-2', planetId: '2-8851', fleetId: '9-8851', name: 'Grimsby' }, gridAttributes: { ore: '610', lastAction: '2612436' } } }
    : a.player === '1-2917' ? { player_id: '1-2917', guild: { id: '0-1', guild_id: '0-1', name: 'Outer Harbour', tag: 'OH' },
    entity: { Player: { id: '1-2917', index: '2917', guildId: '0-1', guildRank: '101', substationId: '4-12', planetId: '2-9001', fleetId: '9-2917', name: 'Vanta-017', pfpClientRenderAttributes: '{"head":4,"neck":3,"body":20,"arms":7,"background":2}' }, gridAttributes: { ore: '0', capacity: '693800000', load: '0', structsLoad: '61000000', lastAction: '2612300' }, playerInventory: { rocks: { denom: 'ualpha', amount: '0' } } } }
    : typeof prevProfile === 'function' ? prevProfile(a) : (() => { throw new Error('rpc error: object not found'); })());
  F.mcp_player_detail = a => (a.player === '1-2917' ? { player_id: '1-2917', index: 17, name: 'Vanta-017', role: 'raider', struct_ids: [], struct_count: 2, structs_available: true } : typeof prevDetail === 'function' ? prevDetail(a) : { player_id: a.player, index: null, struct_count: null });
  /* The chain-rules mirror (ticket.rs): the charge each act needs against what the owner has, and a refusal when short. */
  window.__CHARGE__ = 5;
  const NEED = { activate: 2, deactivate: 0, defend: 1, defense_clear: 1, deploy: 3, stealth_activate: 1, stealth_deactivate: 1, attack: 5, build_cancel: 1 };
  F.mcp_ticket_preview = a => {
    if (a.act === 'raid') return { act: 'raid', planet: a.args.planet, raider: a.args.raider, fleet: '9-' + a.args.raider.slice(2), plan: { label: 'Raid' }, effect: [{ label: 'Proof on arrival', value: '≈ 40–90 s' }, { label: 'They can answer for', value: '≈ 4 min' }], signs: [{ msg: 'move', count: 1 }], signatures: 1, steps: [], gaps: [], window: { kind: 'open', open: true, words: 'open' } };
    if (a.act === 'raid_call_off') return { act: 'raid_call_off', fleet: a.args.fleet, planet: '2-5127', effect: [{ label: 'Raid', value: 'ends' }], signs: [{ msg: 'move', count: 1 }], signatures: 1 };
    if (a.act === 'guild_kick') return { act: 'guild_kick', plan: { label: 'Remove from guild · Tern' }, effect: [], steps: [] };
    const need = NEED[a.act] == null ? 0 : NEED[a.act], has = window.__CHARGE__;
    const out = { effect: [], signs: [{ msg: a.act, count: 1 }], built_at_block: 2612440, exec_block: 2612441 };
    if (need) out.charge = { owner: 'Meridian', owner_id: a.args.player, from: Math.min(5, has), to: 0, need, has, full_at_block: 2612446 };
    if (need && has < need) out.refusal = { words: 'Attack ' + (a.args.target_id || a.args.struct_id || '') + ' not sent · charge ' + has + ' of 5 · back at block 2,612,444', code: 'insufficient_charge' };
    return out;
  };
  F.mcp_struct_act = a => '[primary] ' + a.action + ' submitted — tx ABC123';
  F.mcp_ticket_sign = a => ({ ok: true, key: a.act + '-1', result: { words: a.act === 'raid' ? 'Raid sent' : a.act === 'raid_call_off' ? 'Called off' : 'Removed', block: 2612441 }, steps: [] });
  /* R's signers (chain_acts.rs). The review key is 64 hex, as the backend writes it. */
  const rk = act => ('0'.repeat(64) + [...act].map(c => c.charCodeAt(0).toString(16)).join('')).slice(-64);
  window.__RK__ = rk;
  F.mcp_chain_act_preview = a => {
    const bad = (a.act === 'planet_rename' && !/^[A-Za-z0-9 _'-]{3,25}$/.test(String(a.args.name || ''))) ? 'a planet name is 3-25 letters, digits, spaces, hyphens, underscores or apostrophes'
      : (a.act === 'player_rename' && !/^[A-Za-z0-9_-]{3,20}$/.test(String(a.args.name || ''))) ? 'a player name is 3-20 letters, digits, hyphens or underscores' : null;
    return { ok: !bad, act: a.act, title: a.act, verb: 'Sign', tone: '', rows: [['Signs', a.act.replace(/_/g, ' ')]], problems: bad ? [bad] : [], warnings: [], signs_as: { words: 'Meridian · 1-194' }, messages: [], review_key: rk(a.act) };
  };
  F.mcp_chain_act_sign = a => ({ ok: true, act: a.act, tx: 'TX' + a.act.length, signed_as: '1-194' });
  /* Power (power_grid.rs). */
  const prevGrid = F.mcp_grid_preview;
  F.mcp_grid_preview = a => (a.act === 'allocate'
    ? { ok: true, title: 'New allocation', effect: { source: { id: a.args.source, spare_mw: 25000000, spare_after_mw: 25000000 - (a.args.power_mw || 0) }, station: { id: a.args.to, share_mw: 25000, share_after_mw: 25000 + Math.round((a.args.power_mw || 0) / 108) } }, problems: [], warnings: [], steps: [{ words: 'make it' }, { words: 'connect it' }], review_key: rk('allocate') }
    : a.act === 'move_players' ? { ok: true, title: 'Connect players', effect: { station: { id: a.args.station, share_mw: 25000, share_after_mw: 688000 } }, problems: [], warnings: [], steps: [{ words: 'move' }], review_key: rk('move_players') }
      : typeof prevGrid === 'function' ? prevGrid(a) : { ok: false, problems: ['not here'] });
  F.mcp_grid_act = a => ({ ok: true, act: a.act });
  /* A replicant's fleet away on a raid; the primary's at home (terminal_fleet_where). */
  const prevWhere = F.terminal_fleet_where;
  F.terminal_fleet_where = a => (a.player === '1-2917' ? { player: a.player, is_primary: false, locally_held: true, fleet_id: '9-2917', at: '2-5127', height: 2612440, home: '2-9001', away: true } : typeof prevWhere === 'function' ? prevWhere(a) : { player: a.player, is_primary: true, locally_held: true, fleet_id: '9-' + a.player.slice(2), at: '2-223', height: 2612440, home: '2-223', away: false });
  F.terminal_fleet_move = a => 'Fleet 9-' + a.player.slice(2) + ' is moving to ' + a.destination + '\ntx ABCDEF';
  F.terminal_player_explore = a => 'Explored · ' + a.player;
  /* (A member's rank and rights, mcp_member_preview / mcp_member_set: the A3 block below, in guild_invite.rs's shape.) */

  /* ── A2: the gaps an app review found (recorded series, power by name, the guild tab, the portrait, the raid race) ── */
  /* Recorded series (charts.rs terminal_chart_series): stat ore of DOCKSIDE's ground falls 1,400 → 1,240 over the week
     (≈ 23 a day: about 54 days left); MERIDIAN's stored ore and draw; VANTA-017's ore climbs 312 in the week. Leading
     slots are null (nothing recorded yet), never 0. */
  const line = (n, from, to, lead) => Array.from({ length: n }, (_, i) => (i < (lead || 0) ? null : Math.round(from + (to - from) * (i - (lead || 0)) / Math.max(1, n - 1 - (lead || 0)))));
  const SERIES = { 'ore|2-223': line(160, 1400, 1240), 'ore|1-194': line(160, 200, 412, 20), 'load|1-194': line(160, 15000, 21000, 10), 'structs_load|1-194': line(160, 4000, 4000, 10), 'ore|1-2917': line(160, 0, 312), 'ore|1-5127': line(160, 500, 312) };
  window.__SERIES__ = SERIES;
  const prevSeries = F.terminal_chart_series;
  F.terminal_chart_series = a => ({ start_ms: Date.now() - a.windowS * 1000, end_ms: Date.now(), step_ms: (a.windowS * 1000) / (a.points || 160), series: (a.series || []).map(q => {
    const v = q.source === 'stat' ? SERIES[q.metric + '|' + q.subject] : null;
    if (v) return { source: q.source, metric: q.metric, subject: q.subject, unit: q.metric === 'ore' ? 'ore' : 'power', values: v.slice(0, a.points || 160) };
    if (typeof prevSeries === 'function') return ((prevSeries(Object.assign({}, a, { series: [q] })) || {}).series || [])[0] || { values: [] };
    return { source: q.source, metric: q.metric, subject: q.subject, error: 'nothing recorded for ' + q.subject, values: [] };
  }) });
  /* Where your power comes from, by name (power_outlook.rs losses: the primary only), where it goes (power_grid.rs). */
  if (!F.mcp_power_losses) F.mcp_power_losses = a => ({ ok: true, player_id: '1-194', subject: { id: '1-194', kind: 'player', name: 'Meridian', headroom_mw: 4000, supply_mw: 25000 },
    losses: [{ id: '4-12', kind: 'share', name: null, from: '4-12', power_mw: 25000 }], chosen: '4-12', remedies: [] });
  if (!F.mcp_power_outlook) F.mcp_power_outlook = () => ({ ok: true, player_id: '1-194', subject: { id: '1-194', kind: 'player', name: 'Meridian', headroom_mw: 4000, short_in_secs: null, events: [] }, subjects: [] });
  if (!F.mcp_grid) F.mcp_grid = { ok: true, player_id: '1-194', sources: [{ id: '1-194', kind: 'player', name: 'Meridian', primary: true }], stations: [],
    allocations: [{ id: '6-3', kind: 'static', source: '1-194', source_name: 'Meridian', destination: '4-2', power_mw: 15000, yours: true }, { id: '6-9', kind: 'dynamic', source: '1-61', source_name: 'Marrow', destination: '4-12', power_mw: 9000, yours: false }] };
  /* The raid race on TALLOW (r4_reads.rs): VANTA-017's own proof, 62% of the median wait run. */
  if (!F.mcp_raid_race) F.mcp_raid_race = a => (a.planetId === '2-5127' ? { planet_id: '2-5127', status: 'armed', raider: { player_id: '1-2917', fleet_id: '9-2917', ours: true }, owner: '1-5127', shield: 80, block_start_raid: 2612300, height: 2612440,
    age_blocks: 14, difficulty_now: 9, proof_bits: 36, our_rate_hps: 1.2e9, their_rate_hps: 1.2e9, est_seconds_at_their_rate: 40, est_range_at_their_rate: [22, 71], est_seconds_at_our_rate: 40, est_range_at_our_rate: [22, 71],
    answer_window_seconds: 22, answer_basis: 'their_rate', blocks_left: 4, secs_per_block: 4.7, read_at_ms: now, source: 'chain' } : (() => { throw new Error('Planet ' + a.planetId + ' unreadable: no raid'); })());
  /* TALLOW's log of the raid on it: the arrival, a kill each way, their Command Ship's fall. */
  const prevLog = F.mcp_raid_log;
  F.mcp_raid_log = a => (a.planetId === '2-5127' ? { planet_id: '2-5127', partial: false, players: { '1-2917': { name: 'Vanta-017', pfp: null, tag: 'OH' }, '1-5127': { name: 'Brine', pfp: null, tag: 'TW' } }, rows: [
    { actor: '1-5127', category: 'struct_status', date: '2026-12-17', time: '07:24:10', kind: 'combat', detail: '5-81 built|online → built|destroyed', block: 2612420 },
    { actor: '1-2917', category: 'struct_status', date: '2026-12-17', time: '07:22:40', kind: 'combat', detail: '5-2932 built|online → built|destroyed', block: 2612400 },
    { actor: '1-2917', category: 'fleet_arrive', date: '2026-12-17', time: '07:20:00', kind: 'movement', detail: 'fleet 9-2917 arrived (away)', block: 2612300 },
    { actor: '1-5127', category: 'shield_change', date: '2026-12-16', time: '18:00:00', kind: 'economy', detail: 'shield 70 → 80 (+10)', block: 2610000 }] }
    : typeof prevLog === 'function' ? prevLog(a) : { planet_id: a.planetId, partial: false, players: {}, rows: [] });
  /* The guild tab: GANNET-012 1-4410 (rank 96) holds MINT by name and 1,240 of the guild's token. */
  const prevAccess = F.mcp_access, prevHolders = F.mcp_token_holders;
  F.mcp_access = a => { const v = typeof prevAccess === 'function' ? prevAccess(a) : null; if (v && (a.guild || '0-1') === '0-1' && Array.isArray(v.names) && !v.names.some(n => n.player === '1-4410')) v.names.push({ player: '1-4410', name: 'Gannet-012', owner: false, admin: false, rights: ['mint'], rank: 96, rank_unread: false }); return v; };
  F.mcp_token_holders = a => { const v = typeof prevHolders === 'function' ? prevHolders(a) : { ok: true, guild_id: a.guildId, holders: [] }; if (v && a.guildId === '0-1' && Array.isArray(v.holders)) v.holders.push({ kind: 'player', id: '1-4410', name: 'Gannet-012', treasury: false, amount: '1240000000', share: 0.01, via: ['vault'], guild_id: '0-1', guild_name: 'Outer Harbour', stance: 'yours', member: true }); return v; };
  /* The guild roster says how long a block is (terminal.rs `block_secs`). */
  const prevMembers = F.terminal_guild_members;
  if (typeof prevMembers === 'function') F.terminal_guild_members = a => { const v = prevMembers(a); if (v && v.block_secs == null) v.block_secs = 6; return v; };
  /* The Behaviours catalogue (profile.rs CatalogType): draw is the PassiveDraw in milliwatts. */
  const CAT_TYPES = [['Command Ship', 'fleet', ['water', 'land', 'air', 'space'], true, 50000, 6], ['Battleship', 'fleet', ['space'], false, 135000, 3], ['Stealth Bomber', 'fleet', ['air'], false, 125000, 3],
    ['Tank', 'fleet', ['land'], false, 75000, 3], ['Starfighter', 'fleet', ['space'], false, 100000, 3], ['Ore Extractor', 'planet', ['water', 'land'], true, 500000, 6], ['Ore Refinery', 'planet', ['water', 'land'], true, 400000, 6]]
    .map(([name, target, ambits, one_per_player, draw, max_health]) => ({ name, target, ambits, one_per_player, draw, max_health }));
  /* Behaviours (mcp_profiles_get) and what one changes (mcp_behaviour_preview); an assignment confirmed (mcp_config_set profile). */
  if (!F.mcp_profiles_get) F.mcp_profiles_get = () => ({ profiles: [{ id: 'raider', label: 'Raider' }, { id: 'productive', label: 'Productive' }, { id: 'bait', label: 'Bait' }], assigned: { raider: 1 }, assignments: [{ player_id: '1-2917', profile: 'raider', role: 'raider' }], catalog: CAT_TYPES, slots_per_ambit: 4 });
  if (!F.mcp_behaviour_preview) F.mcp_behaviour_preview = a => ({ ok: true, effect: [{ label: 'Builds', value: a.behaviour === 'productive' ? 'Ore Extractor · Ore Refinery' : 'Starfighter' }] });
  const prevSet = F.mcp_config_set;
  F.mcp_config_set = a => (a.domain === 'profile' ? { ok: true, activity: null, assigned: (a.payload || {}).id } : typeof prevSet === 'function' ? prevSet(a) : { ok: true });

  /* X3: each raid's end carries the block it was recorded at (raid_view.rs log_row `block`), so REPLAY plays THAT raid.
     KORRIN II's four (intel's sample) get theirs; DOCKSIDE (yours) was raided three times: SABLE took 173 ore, KESTREL was
     held off, a third was voided. The last row of KORRIN II has no block: no REPLAY for it. */
  const KORRIN_BLOCKS = [2611900, 2611200, 2610400, null];
  const prevLog3 = F.mcp_raid_log;
  F.mcp_raid_log = a => {
    if (a.planetId === '2-223') return { planet_id: '2-223', partial: false, players: { '1-194': { name: 'Meridian', pfp: null, tag: 'OHB' }, '1-1204': { name: 'Sable', pfp: null, tag: 'TW' }, '1-88': { name: 'Kestrel', pfp: null, tag: 'TW' } }, rows: [
      { actor: '1-1204', target: null, block: 2612100, category: 'raid_status', date: '2026-12-14', time: '14:45:02', kind: 'combat', detail: 'raid raidSuccessful by fleet 9-1204 — seized 173 ore' },
      { actor: '1-88', target: null, block: 2611000, category: 'raid_status', date: '2026-12-11', time: '09:10:00', kind: 'combat', detail: 'raid attackerDefeated by fleet 9-88' },
      { actor: '1-88', target: null, block: 2610000, category: 'raid_status', date: '2026-12-09', time: '09:10:00', kind: 'combat', detail: 'raid demilitarized by fleet 9-88' }] };
    const v = typeof prevLog3 === 'function' ? prevLog3(a) : { planet_id: a.planetId, partial: false, players: {}, rows: [] };
    if (a.planetId === '2-8840' && v && Array.isArray(v.rows)) { let i = 0; v.rows = v.rows.map(r => (r.category === 'raid_status' ? Object.assign({}, r, { block: KORRIN_BLOCKS[i++] }) : r)); }
    return v;
  };
  /* The map window on one raid (raid_view.rs mcp_raid_view_open_raid). */
  if (!F.mcp_raid_view_open_raid) F.mcp_raid_view_open_raid = a => ({ ok: true, label: 'raid-' + a.planetId, target: { planet_id: a.planetId }, raid_block: a.raidBlock });

  /* ── A3: the GUILD tab holds what the Guild room's member pages held ─────────
     A member's rank and rights in ONE act (guild_invite.rs member_plan: `rights` is a list, never null; the set signs
     exactly the preview's `messages`). GANNET-012 1-4410 (rank 96, MINT by name, no invitation word whole) is raided by
     KESTREL; North Ring 0-16 is owned by your founder account ASHFALL OPS 1-5124, and QUILL 1-5130 (rank 101, MEMBERS
     by name) serves in it, short of power. Every answer here names its own ids and keeps the one before for the rest. */
  const NR = '0-16', ASH = '1-5124', QUILL = '1-5130', WORDS_ALL = ['members', 'token', 'treasury', 'stations', 'join_rules', 'details', 'admin'];
  const FOUNDER = { label: 'Ashfall Ops', id: ASH, index: 3015, kind: 'founder', right: 'Admit', via: 'guild_owner', words: 'Ashfall Ops · 1-5124 · your founder account · Admit' };
  if (!F.mcp_held_guilds) F.mcp_held_guilds = { guilds: [{ guild_id: NR, name: 'North Ring', signs_as: FOUNDER, members: 2 }], serves: [] };
  const MEMBER = { '1-4410': { rank: 96, rights: [] } }, held3 = window.__A3_HELD__ = {};
  const prevPreview = F.mcp_member_preview, prevMemberSet = F.mcp_member_set;
  const standing3 = a => {
    if (!Array.isArray(a.rights)) throw new Error('invalid args `rights` for command `mcp_member_preview`: invalid type: null, expected a sequence');
    const m = MEMBER[a.player], now = held3[a.player] || m.rights, want = WORDS_ALL.filter(r => a.rights.includes(r)), msgs = [];
    if (a.rank !== m.rank) msgs.push({ message: 'MsgPlayerUpdateGuildRank', payload: { playerId: a.player, guildRank: String(a.rank), guildId: a.guild } });
    if (want.some(r => !now.includes(r))) msgs.push({ message: 'MsgPermissionGrantOnObject', payload: { objectId: a.guild, playerId: a.player, permissions: 'give' } });
    if (now.some(r => !want.includes(r))) msgs.push({ message: 'MsgPermissionRevokeOnObject', payload: { objectId: a.guild, playerId: a.player, permissions: 'take' } });
    return { ok: true, problems: [], guild: a.guild, guild_name: 'Outer Harbour', player: a.player, name: 'Gannet-012', signer: '1-194', signer_label: 'Meridian', rank_now: m.rank, rank: a.rank, rights_now: now.slice(), rights: want, entry_rank: 101, messages: msgs, stations: [] };
  };
  F.mcp_member_preview = a => (MEMBER[a.player] && a.guild === '0-1' ? standing3(a) : typeof prevPreview === 'function' ? prevPreview(a) : (() => { throw new Error(a.player + ' is not a member of ' + a.guild); })());
  F.mcp_member_set = a => {
    if (!(MEMBER[a.player] && a.guild === '0-1')) return typeof prevMemberSet === 'function' ? prevMemberSet(a) : { ok: true, tx: 'A1B2' };
    if (JSON.stringify(a.reviewed) !== JSON.stringify(standing3(a).messages)) throw new Error('something changed since you read it; open it again');
    held3[a.player] = a.rights.slice(); return { ok: true, tx: 'A3A3A3' };
  };
  /* QUILL and ASHFALL OPS on their pages (the Guild room's cast, by the same ids). */
  const nrEntity = (id, name, rank, o) => ({ Player: Object.assign({ id, index: id.slice(2), guildId: NR, guildRank: String(rank), substationId: '4-160', creator: 'structs1' + id, primaryAddress: 'structs1' + id, planetId: '', fleetId: '', name, pfpClientRenderAttributes: '' }, o),
    gridAttributes: { ore: '0', capacity: '0', load: '6000', structsLoad: '0' }, playerInventory: { rocks: { denom: 'ualpha', amount: '0' } } });
  const NR_PEOPLE = { [QUILL]: nrEntity(QUILL, 'Quill', 101, { planetId: '2-5130', fleetId: '9-5130' }), [ASH]: nrEntity(ASH, 'Ashfall Ops', 1) };
  const prevProfile3 = F.mcp_player_profile, prevDetail3 = F.mcp_player_detail;
  F.mcp_player_profile = a => (NR_PEOPLE[a.player] ? { player_id: a.player, entity: copy(NR_PEOPLE[a.player]), guild: { id: NR, guild_id: NR, name: 'North Ring', tag: 'NR' } } : typeof prevProfile3 === 'function' ? prevProfile3(a) : (() => { throw new Error('rpc error: object not found'); })());
  F.mcp_player_detail = a => (NR_PEOPLE[a.player] ? { player_id: a.player, index: null, name: NR_PEOPLE[a.player].Player.name, struct_ids: [], struct_count: 0, structs_available: true } : typeof prevDetail3 === 'function' ? prevDetail3(a) : { player_id: a.player, index: null, struct_count: null });
  /* The rosters (terminal.rs terminal_guild_members): GANNET's power, home and the raid on Weir by KESTREL; North Ring's. */
  const prevMembers3 = F.terminal_guild_members;
  F.terminal_guild_members = a => {
    if (a.guildId === NR) {
      const v = typeof prevMembers3 === 'function' ? (() => { try { return prevMembers3(a); } catch (e) { return null; } })() : null;
      if (v && Array.isArray(v.members) && v.members.some(x => x && x.player_id === QUILL)) return v;
      return { guild_id: NR, height: 2612440, count: 2, dated: 2, block_secs: 6, members: [
        { player_id: ASH, name: 'Ashfall Ops', tag: 'NR', pfp: null, last_action_block: 2612437, quiet_blocks: 3, rank: 1, online: true, headroom_mw: 90000, substation_id: '4-160' },
        { player_id: QUILL, name: 'Quill', tag: 'NR', pfp: null, last_action_block: 2612385, quiet_blocks: 55, rank: 101, online: false, headroom_mw: -2000, substation_id: '4-160', planet_id: '2-5130', fleet_id: '9-5130', under_attack: null }] };
    }
    const v = typeof prevMembers3 === 'function' ? prevMembers3(a) : null;
    if (v && a.guildId === '0-1' && Array.isArray(v.members)) v.members = v.members.map(x => (x && x.player_id === '1-4410' ? Object.assign({}, x, { online: true, headroom_mw: 4000, substation_id: '4-12', fleet_id: '9-4410',
      under_attack: { by: '1-88', by_name: 'Kestrel', fleet: '9-88', home: '2-8840', observed_ms: now - 120000 } }) : x));
    return v;
  };
  /* Access (access.rs): GANNET holds CONNECT by name on Oh Entry 4-3; North Ring's own rights, QUILL's MEMBERS by name, its
     station NR Entry 4-160 where QUILL may CONNECT by name. Your founder account sets them. */
  const prevAccess3 = F.mcp_access;
  const r3 = (set, reach) => ({ set, reach: reach === undefined ? set : reach });
  const ashHeld = { held: true, label: 'Ashfall Ops', id: ASH, index: 3015, kind: 'founder', right: 'Admin', via: 'owner', words: 'Ashfall Ops · 1-5124 · Admin' };
  F.mcp_access = a => {
    if (a.guild === NR) return { ok: true, guild_id: NR, name: 'North Ring', owner: ASH, owner_name: 'Ashfall Ops', entry_rank: 101, ranks: [{ rank: 1, count: 1 }, { rank: 101, count: 1 }], sold_to: 0, invites: 'permissioned', requests: 'permissioned', setter: ashHeld, also: [],
      rights: { members: r3(1), names: r3(1), spend: r3(1), stake: r3(1), unstake: r3(1), mint: r3(1), seize: r3(0), power: r3(1), build: r3(1), join_rules: r3(1), entry: r3(1), profile: r3(1), file: r3(1) },
      names: [{ player: ASH, name: 'Ashfall Ops', owner: true, admin: true, rights: ['members', 'spend'], rank: 1, rank_unread: false }, { player: QUILL, name: 'Quill', owner: false, admin: false, rights: ['members'], rank: 101, rank_unread: false }],
      stations: [{ id: '4-160', name: 'NR Entry', owner: NR, owner_name: 'North Ring', entry: true, guild_owned: true, also: [], setter: ashHeld, rights: { connect: r3(101), give: r3(1), cap: r3(1), close: r3(0), cut: r3(0) },
        names: [{ player: QUILL, name: 'Quill', owner: false, admin: false, rights: ['connect', 'give'], rank: 101, rank_unread: false }] }],
      me: { player: '1-194', member: false, rank: null, owner: false } };
    const v = typeof prevAccess3 === 'function' ? prevAccess3(a) : null;
    if (v && (a.guild || '0-1') === '0-1' && Array.isArray(v.stations)) for (const s of v.stations) if (s && s.id === '4-3' && Array.isArray(s.names) && !s.names.some(n => n.player === '1-4410')) s.names.push({ player: '1-4410', name: 'Gannet-012', owner: false, admin: false, rights: ['connect'], rank: 96, rank_unread: false });
    return v;
  };
  /* Guild ▸ Command (guild_command.rs), the guild you serve in: who may post a rally (rank 100 and better), direct the
     Cluster and publish a plan (rank 3); a rally posted (matrix_rally_post). */
  if (!F.mcp_guild_command) F.mcp_guild_command = a => { if (a.guild && a.guild !== '0-1') throw new Error('Guild command reads the guild you serve in');
    return { guild: '0-1', tip: 2612440, me: { player: '1-194', rank: 4, rights: { rally: true, direct: true, publish: true, set_ladder: false } }, ladder: { set_ladder: 1, rally: 100, direct: 3, publish: 3, by: '1-12', at_ms: now - 86400000 },
      audience: { needs_you: 212, room_only: 4866, members: 5078 }, owner: '1-12', rallies: [], rally_room_id: '!oh:matrix.oh.test', rally_user_id: '@you:matrix.oh.test' }; };
  if (!F.matrix_rally_post) F.matrix_rally_post = a => ({ ok: true, posted: ['$rally-' + a.member], unconfirmed_direct: false });
  /* A guild's own acts as your founder account (guild_admin.rs terminal_guild_admin_preview / terminal_guild_admin). */
  if (!F.terminal_guild_admin_preview) F.terminal_guild_admin_preview = a => {
    const as = a.signer === ASH ? { as: 'ashfall-ops', player_id: ASH, address: 'structs1ashfall', founder: true } : { as: 'primary', player_id: '1-194', address: 'structs1you', founder: false };
    return { ok: true, problems: [], warnings: [], signed_as: as, guild_id: a.guildId, action: a.action, summary: 'Remove ' + (a.args || {}).player + ' from ' + a.guildId, target: (a.args || {}).player || null, message: 'MsgGuildMembershipKick', payload: { guildId: a.guildId, playerId: (a.args || {}).player }, impact: null };
  };
  if (!F.terminal_guild_admin) F.terminal_guild_admin = a => ({ ok: true, signed_as: F.terminal_guild_admin_preview(a).signed_as, tx: 'A3KICK0011223344' });
  /* Buying a rank (terminal_rank_quote): rank 50 and worse are sold for 25 of the guild's token. */
  if (!F.terminal_rank_quote) F.terminal_rank_quote = a => (a.targetRank < 50
    ? { ok: false, refusal: 'rank ' + a.targetRank + ' is not for sale: the best rank sold is 50', guild_id: a.guildId, member: true, current_guild_id: a.guildId, current_rank: 4, entry_rank: 101, minimum_rank: 50, target_rank: a.targetRank, price: '0', denom: 'uguild.' + a.guildId, denom_info: null, balance: '4200000000', kind: 'rank_purchase' }
    : { ok: true, refusal: null, guild_id: a.guildId, member: true, current_guild_id: a.guildId, current_rank: 4, entry_rank: 101, minimum_rank: 50, target_rank: a.targetRank, price: '25000000', denom: 'uguild.' + a.guildId, denom_info: null, balance: '4200000000', kind: 'rank_purchase' });
  if (!F.terminal_rank_purchase) F.terminal_rank_purchase = a => ({ ok: true, quote: {}, max_price: a.maxPrice, tx: '(pending)' });
})();

/* ── Z (app round 5): REMOVE with their rights taken back in the same signature (chain_acts.rs member_remove), Guild
   command read for a founder account's guild (guild_command.rs: signs_as, session_key), devices drawn in place. ── */
(function () {
  'use strict';
  const F = window.__FIX__, now = Date.now(), NR = '0-16', ASH = '1-5124';
  const rk = window.__RK__;
  /* What each member holds by name that the remover may take (and what stays theirs). */
  const REMOVE = {
    '0-1|1-4410': { rows: [['WHO', 'Gannet-012 · 1-4410 · rank 96', ''], ['FROM', 'Outer Harbour · 0-1', ''], ['YOUR RANK', 'rank 4 · above theirs', ''], ['BY YOUR RIGHT', 'Meridian · 1-194 · Admit and remove', ''],
      ['TAKES BACK', 'Outer Harbour · 0-1: token mint', 'warning'], ['TAKES BACK', 'OH Entry · 4-3: substation connection', 'warning'], ['CHARGE', 'none', '']],
      taken: [{ object: '0-1', name: 'Outer Harbour · 0-1', bits: '8192', words: 'token mint' }, { object: '4-3', name: 'OH Entry · 4-3', bits: '1024', words: 'substation connection' }], kept: [], n: 2 },
    '0-16|1-5130': { rows: [['WHO', 'Quill · 1-5130 · rank 101', ''], ['FROM', 'North Ring · 0-16', ''], ['BY YOUR RIGHT', 'Ashfall Ops · 1-5124 · your founder account · Admit and remove', ''],
      ['TAKES BACK', 'North Ring · 0-16: membership', 'warning'], ['KEEPS', 'NR Entry · 4-160: play', 'warning'], ['CHARGE', 'none', '']],
      taken: [{ object: NR, name: 'North Ring · 0-16', bits: '512', words: 'membership' }], kept: [{ object: '4-160', name: 'NR Entry · 4-160', bits: '1', words: 'play' }], n: 1 },
  };
  const prevPreview = F.mcp_chain_act_preview, prevSign = F.mcp_chain_act_sign;
  F.mcp_chain_act_preview = a => {
    if (a.act !== 'member_remove') return prevPreview(a);
    const args = a.args || {}, r = REMOVE[args.guild + '|' + args.player];
    if (!r) return { ok: true, act: a.act, title: 'Remove from the guild', verb: 'REMOVE', tone: 'destructive', rows: [['WHO', args.player, '']], problems: [], warnings: [], signs_as: { words: 'Meridian · 1-194' }, messages: [], review_key: rk(a.act), guild: args.guild, player: args.player, taken: [], kept: [], rights_taken: 0 };
    return { ok: true, act: a.act, title: 'Remove from the guild', verb: 'REMOVE', tone: 'destructive', rows: r.rows, problems: [], warnings: [], signs_as: { words: 'Meridian · 1-194' },
      messages: [{ type_url: '/structs.structs.MsgGuildMembershipKick', payload: { guildId: args.guild, playerId: args.player } }].concat(r.taken.map(t => ({ type_url: '/structs.structs.MsgPermissionRevokeOnObject', payload: { objectId: t.object, playerId: args.player, permissions: t.bits } }))),
      review_key: rk(a.act), guild: args.guild, player: args.player, taken: r.taken, kept: r.kept, rights_taken: r.n };
  };
  F.mcp_chain_act_sign = a => (a.act === 'member_remove' && a.reviewed !== rk(a.act) ? (() => { throw new Error('What this would sign has changed. Review it again.'); })() : prevSign(a));
  /* Guild command for North Ring, read as your founder ASHFALL OPS (rank 1): the ladder its owner published; a rally room
     on that account's own session. */
  const prevCmd = F.mcp_guild_command;
  F.mcp_guild_command = a => (a.guild !== NR ? prevCmd(a) : {
    guild: NR, tip: 2612440, me: { player: ASH, rank: 1, rights: { rally: true, direct: false, publish: false, set_ladder: false } }, ladder: { set_ladder: 1, rally: 50, direct: 1, publish: 1, by: ASH, at_ms: now - 3600000 },
    audience: { needs_you: 1, room_only: 0, members: 2 }, owner: ASH, rallies: [], rally_room_id: '!nr:matrix.nr.test', rally_user_id: '@1-5124:matrix.nr.test',
    signs_as: { label: 'Ashfall Ops', id: ASH, index: 3015, kind: 'founder' }, session_key: NR + '#' + ASH, draft: [], standings: [], plans: [], answered: {}, log: [] });

  /* ── F9 (app round 9): mcp_in_reach as r4_reads.rs resolves a shot (attack_context.go, v0.23.0) and mcp_build_preview. ──
     TALLOW 2-5127: VANTA-017's Stealth Bomber 5-2931 (air, guided bombs 2, reaches land|water) and Battleship 5-2940 (space:
     primary bombardment unguided 2, armour-piercing, land|water; secondary missiles guided 2, space). BRINE's Tank 5-79 (armour 1)
     guards the Ore Extractor 5-77 in land, so it takes the WHOLE volley; one Defense Cannon fires 1 on whoever strikes a
     planetary struct. Nothing of BRINE's counters into air or space. */
  const clone = v => JSON.parse(JSON.stringify(v));
  const tgt = (id, type_name, ambit, health, max_health, o) => Object.assign({ struct_id: id, owner: '1-5127', type_name, ambit, health, max_health, hidden: false, evade: 0, hit_chance: 1, evade_unit: 0, evade_jammed: 0,
    blocker: null, lands_on: { struct_id: id, type_name, ambit, health, max_health }, armour: 0, pierced: false, damage: { min: 2, likely: 2, max: 2 }, likely_chance: 1, health_after: Math.max(0, health - 2), kill_chance: health <= 2 ? 1 : 0,
    expected_damage: Math.min(2, health), min_damage: 2, max_damage: 2, shots_to_kill: Math.ceil(health / 2), kills_now: health <= 2, blocked_by: [], guards: [], counters: [], fires_back: 0, recoil: 0, cannon: null,
    post_destruction: null, attacker_after: 3, attacker_dies: false, dies_before_firing: false, effect: null, shield_drop: null }, o || {});
  const tank = { struct_id: '5-79', type_name: 'Tank', ambit: 'land', health: 3, max_health: 3 };
  const REACH = {
    '5-2931|primary': { weapon_name: 'guidedWeaponry', weapon_label: 'Guided Bombs', control: 'guided', armour_piercing: false, charge: 5, reaches: ['land', 'water'], targets: [
      tgt('5-78', 'Ore Bunker', 'land', 6, 6, { cannon: 1, attacker_after: 2 }),
      tgt('5-79', 'Tank', 'land', 3, 3, { armour: 1, damage: { min: 1, likely: 1, max: 1 }, health_after: 2, kill_chance: 0, expected_damage: 1, min_damage: 1, max_damage: 1, shots_to_kill: 3, kills_now: false }),
      tgt('5-80', 'Planetary Defense Cannon', 'water', 6, 6, { cannon: 1, attacker_after: 2, effect: 'cannon' }),
      tgt('5-77', 'Ore Extractor', 'land', 6, 6, { blocker: tank, lands_on: tank, armour: 1, damage: { min: 1, likely: 1, max: 1 }, health_after: 2, kill_chance: 0, expected_damage: 0, shots_to_kill: 6, kills_now: false,
        blocked_by: [{ struct_id: '5-79', type_name: 'Tank' }], guards: [{ struct_id: '5-79', type_name: 'Tank', ambit: 'land' }], cannon: 1, attacker_after: 2 })] },
    '5-2940|primary': { weapon_name: 'unguidedWeaponry', weapon_label: 'Bombardment', control: 'unguided', armour_piercing: true, charge: 5, reaches: ['land', 'water'], targets: [
      tgt('5-79', 'Tank', 'land', 3, 3, { pierced: true, health_after: 1 }),
      tgt('5-78', 'Ore Bunker', 'land', 6, 6, { cannon: 1, attacker_after: 2 }),
      tgt('5-80', 'Planetary Defense Cannon', 'water', 6, 6, { cannon: 1, attacker_after: 2, effect: 'cannon' }),
      tgt('5-77', 'Ore Extractor', 'land', 6, 6, { blocker: tank, lands_on: tank, pierced: true, health_after: 1, kill_chance: 0, expected_damage: 0, shots_to_kill: 5, kills_now: false,
        blocked_by: [{ struct_id: '5-79', type_name: 'Tank' }], guards: [{ struct_id: '5-79', type_name: 'Tank', ambit: 'land' }], cannon: 1, attacker_after: 2 })] },
    '5-2940|secondary': { weapon_name: 'guidedWeaponry', weapon_label: 'Missile Battery', control: 'guided', armour_piercing: false, charge: 5, reaches: ['space'], targets: [
      tgt('5-82', 'Orbital Shield Generator', 'space', 6, 6, { cannon: 1, attacker_after: 2, effect: 'shield', shield_drop: 25 })] },
  };
  F.mcp_in_reach = a => {
    const r = REACH[a.structId + '|' + (a.weapon || 'primary')];
    if (!r || a.planetId !== '2-5127') throw new Error('Struct ' + a.structId + ' is not in the reading.');
    const att = a.structId === '5-2931' ? { health: 3, max_health: 3, ambit: 'air' } : { health: 3, max_health: 3, ambit: 'space' };
    return Object.assign({ planet_id: '2-5127', owner: '1-5127', struct_id: a.structId, struct_type: a.structId === '5-2931' ? 'Stealth Bomber' : 'Battleship', struct_ambit: att.ambit, attacker: att,
      weapon: a.weapon || 'primary', damage: 2, shots: 1, guaranteed: 1, success: [1, 1], blockable: true, counterable: true, recoil: 0, cannons: 1, cannon_fires_back: 1, out_of_reach: 1, height: 2612440, age_ms: 900 }, clone(r));
  };
  /* mcp_build_preview (r4_reads.rs): MERIDIAN 1-194 at DOCKSIDE, fleet 9-194 home with its Command Ship 5-1 online; 25 kW spare.
     VANTA-017's fleet is away on the raid. A Jamming Satellite is one a player. The charge is window.__CHARGE__. */
  const BUILD = { 'Ore Bunker': [750000, 3600, 50, null], 'Orbital Shield Generator': [200000, 720, 25, null], 'Jamming Satellite': [600000, 2880, 12, 1], 'Starfighter': [100000, 250, null, null], 'Tank': [75000, 220, null, null], 'Pursuit Fighter': [60000, 215, null, null] };
  F.mcp_build_preview = a => {
    const b = BUILD[a.structType];
    if (!b) throw new Error("Struct type '" + a.structType + "' is not known yet.");
    const fleet = ['Starfighter', 'Tank', 'Pursuit Fighter'].includes(a.structType), has = window.__CHARGE__, refusals = [];
    if (has < 1) refusals.push({ code: 'insufficient_charge', words: 'struct type (17) required charge of 1 for build, but player (' + a.player + ') only had ' + has });
    if (a.player === '1-2917') refusals.push({ code: 'away', words: 'fleet (9-2917) cannot build while away' });
    return { player: a.player, type_id: 17, type_name: a.structType, category: fleet ? 'fleet' : 'planet', place: fleet ? '9-194' : '2-223', ambit: a.ambit, slot: a.slot == null ? 0 : a.slot, free_slots: [a.slot == null ? 0 : a.slot], slots: 4,
      draw_mw: b[0], passive_draw_mw: b[0], spare_mw: 25000000, online: true, build_limit: b[3], built: 0, charge: { need: 1, has, ready_at_block: 2612441 }, fleet_home: a.player !== '1-2917', command_online: true,
      build_range: b[1], proof: { range: b[1], seconds_range: [120, 540], seconds_p50: 300, basis: 'our_rate' }, shield: b[2], max_health: 6, refusals, ok: !refusals.length, height: 2612440 };
  };
})();
