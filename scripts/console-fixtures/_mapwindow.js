/* Sample data for the map window (frontend/console/map-window.html), loaded after _base.js.
 *
 * A `raid-*` window is one the desktop app lets read and no more (`require_trusted`,
 * src-tauri/src/mcp/tools/board_pages.rs): the commands gated there REFUSE here in the app's
 * own words, so a window that leaned on one would fail in its tests. The web dashboard's tab
 * is not such a window (`__BOARD_WEB__`, or `?web=1` on the harness page): there they answer.
 *
 * What the window reads, in the shapes the app returns: mcp_raid_state / mcp_raid_log / mcp_raids
 * (raid_view.rs, spectator.rs), mcp_object_records and mcp_inventory (tools/board_pages.rs),
 * mcp_roster, mcp_planet_names, matrix_state (matrix/session.rs), matrix_object_room /
 * matrix_object_chatter / matrix_timeline / matrix_object_room_create / matrix_send
 * (matrix/mod.rs), matrix_refs (matrix/refs.rs).
 *
 * The cast: MERIDIAN of OUTER HARBOUR [OH] is you (1-194), TERN [OH] a guild-mate, VANTA-001 your
 * replicant; KESTREL and SABLE are of TIDEWRIGHT [TW].
 *   2-223 Dockside     yours, quiet            2-224 Breakwater  yours, Kestrel raiding, Command Ship offline
 *   2-225 Lowtide      yours, vulnerable       2-226 Harbour Mouth  yours, a raid just lost
 *   2-8812 Ashfall     Tern's, Kestrel raiding 2-8840 Saltmarsh  Kestrel's, vulnerable, fleet away
 *   2-8841 Gullrock    Kestrel's, Vanta-001 raiding   2-8842 Cinder Reach  Kestrel's, a raid just won
 *   2-8851 Thresh      Sable's, mined out      2-404 cannot be read      9-271 Vanta-001's fleet (at Gullrock)
 *   2-8843 Shingle     Kestrel's, Vanta-001 raiding; Kestrel's fleet home, its Command Ship offline, a Tank guarding the extractor
 * Planets with no name of their own (most have none), called by their owner:
 *   2-111076 Tern's, quiet (a guild-mate's)    2-111090 Sable's, quiet (a stranger's)    2-111099 owner unknown: its id
 *   2-105183 LORRAINE-HAMILTON's (a stranger with a long callsign), quiet: its log holds one row of every kind the
 *            app writes (raid_view.rs describe_activity / describe_attack), long struct names and exact repeats
 */
(function () {
  'use strict';
  if (new URLSearchParams(location.search).get('web') === '1') window.__BOARD_WEB__ = true;
  const HS = 'matrix.oh.test', now = Date.now(), min = 60000, HEAD = 2612440;
  const ME = '1-194', TERN = '1-61', KESTREL = '1-88', SABLE = '1-90', VANTA = '1-271', LORRAINE = '1-3301';
  Object.assign(window.__PLANET_NAMES__, { '2-223': 'Dockside', '2-224': 'Breakwater', '2-225': 'Lowtide', '2-226': 'Harbour Mouth', '2-8812': 'Ashfall',
    '2-8840': 'Saltmarsh', '2-8841': 'Gullrock', '2-8842': 'Cinder Reach', '2-8843': 'Shingle', '2-8851': 'Thresh', '2-9001': 'Weir' });
  window.__PLANET_OWNERS__ = Object.assign(window.__PLANET_OWNERS__ || {}, { '2-111076': { id: TERN, name: 'Tern' }, '2-111090': { id: SABLE, name: 'Sable' },
    '2-105183': { id: LORRAINE, name: 'Lorraine-Hamilton' } });

  const POWER_RECORDS = {
    [ME]: { Player: { id: ME, substationId: '4-12' }, gridAttributes: { capacity: '4000000', load: '5000000', structsLoad: '166000' } },
    '4-12': { Substation: { id: '4-12' }, gridAttributes: { connectionCapacity: '2000000' } },
  };
  window.__POWER_RECORDS__ = POWER_RECORDS;
  const unit = (id, type_id, type_name, category, owner, ambit, slot, health, max_health, more) => Object.assign({
    id, type_id, type_name, type_slug: type_name.toLowerCase().replaceAll(' ', '_'), category, owner, ambit, slot, health, max_health,
    destroyed: false, online: true, built: true, hidden: false, defending: false, defended: false, protects: null, is_command: false,
    side: 'defender',
  }, more || {});
  const NONE = { primary_weapon: 'noActiveWeaponry', primary_weapon_control: 'noWeaponControl', secondary_weapon: 'noActiveWeaponry', secondary_weapon_control: 'noWeaponControl',
    passive_weaponry: 'noPassiveWeaponry', unit_defenses: 'noUnitDefenses', ore_reserve_defenses: 'noOreReserveDefenses', planetary_defenses: 'noPlanetaryDefense',
    planetary_mining: 'noPlanetaryMining', planetary_refinery: 'noPlanetaryRefinery', power_generation: 'noPowerGeneration', stealth_systems: false, movable: false,
    build_charge: 1, activate_charge: 2, build_draw: 0, counter_attack: 0, counter_attack_same_ambit: 0, primary_weapon_ambits: 0, secondary_weapon_ambits: 0,
    primary_weapon_charge: 0, secondary_weapon_charge: 0, move_charge: 0, defend_change_charge: 1, stealth_activate_charge: 0 };
  const type = (type_name, class_abbreviation, more) => Object.assign({ type_name, class_name: type_name, class_abbreviation, max_health: 3, category: 'fleet' }, NONE, more || {});
  const TYPES = {
    1: type('Command Ship', 'CMD Ship', { max_health: 6, build_draw: 50, primary_weapon: 'guidedWeaponry', primary_weapon_control: 'guided', primary_weapon_ambits: 32, primary_weapon_charge: 3, primary_weapon_damage: 2, primary_weapon_shots: 1,
      passive_weaponry: 'strongCounterAttack', counter_attack: 2, movable: true, move_charge: 3 }),
    3: type('Battleship', 'Battleship', { primary_weapon: 'unguidedWeaponry', primary_weapon_control: 'unguided', primary_weapon_ambits: 4 | 2, primary_weapon_charge: 5,
      secondary_weapon: 'guidedWeaponry', secondary_weapon_control: 'guided', secondary_weapon_ambits: 16, secondary_weapon_charge: 5, unit_defenses: 'signalJamming', counter_attack: 1 }),
    5: type('Starfighter', 'Starfighter', { primary_weapon: 'guidedWeaponry', primary_weapon_control: 'guided', primary_weapon_ambits: 16, primary_weapon_charge: 3,
      secondary_weapon: 'unguidedWeaponry', secondary_weapon_control: 'unguided', secondary_weapon_ambits: 8, secondary_weapon_charge: 5, passive_weaponry: 'counterAttack', counter_attack: 1 }),
    11: type('Tank', 'Tank', { primary_weapon: 'unguidedWeaponry', primary_weapon_control: 'unguided', primary_weapon_ambits: 4, primary_weapon_charge: 3, passive_weaponry: 'counterAttack', counter_attack: 1 }),
    14: type('Ore Extractor', 'Extractor', { category: 'planet', build_draw: 500, planetary_mining: 'oreMiningRig' }),
    15: type('Ore Refinery', 'Refinery', { category: 'planet', build_draw: 500, planetary_refinery: 'oreRefinery' }),
    16: type('Orbital Shield Generator', 'Orb. Shield', { category: 'planet', build_draw: 200, planetary_defenses: 'defensiveCannon' }),
    19: type('Planetary Defense Cannon', 'PDC', { category: 'planet', build_draw: 600, primary_weapon_ambits: 4 | 8, counter_attack: 1 }),
    22: type('Ore Bunker', 'Ore Bunker', { category: 'planet', build_draw: 200, ore_reserve_defenses: 'coordinatedReserveResponseTracker' }),
  };
  const base = more => Object.assign({
    planet_observed: true, local_owners: {}, planetary_shield: 28000, block_start_raid: 0, raid_status: null, raiding_fleet: null, fleets: [],
    slots: { space: 4, air: 4, land: 4, water: 4 }, open_planet_slots: {}, structs: [], struct_types: TYPES,
    stored_ore: null, owner_charge: null, owner_energy: null, owner_name: null, owner_pfp: null,
    raider_id: null, raider_name: null, raider_charge: null, raider_pfp: null, owner_overloaded: false, raider_overloaded: null,
    height: HEAD, owner_last_action: null, raider_last_action: null, viewer_last_action: null, viewer_charge: 4,
    owner_defenses_secure: true, fetched_at_ms: now, warning: null,
  }, more);
  const mine = { [ME]: 'Meridian' };
  const homeStructs = (p, more) => [
    unit('5-' + p + '0', 16, 'Orbital Shield Generator', 'planet', ME, 'space', 0, 3, 3),
    unit('5-' + p + '1', 19, 'Planetary Defense Cannon', 'planet', ME, 'land', 0, 3, 3),
    unit('5-' + p + '2', 14, 'Ore Extractor', 'planet', ME, 'land', 1, 3, 3, { defended: true }),
    unit('5-' + p + '3', 15, 'Ore Refinery', 'planet', ME, 'land', 2, 1, 3),
    unit('5-' + p + '4', 22, 'Ore Bunker', 'planet', ME, 'water', 0, 3, 3),
    unit('5-' + p + '5', 1, 'Command Ship', 'fleet', ME, 'land', 0, 6, 6, Object.assign({ is_command: true }, more || {})),
    unit('5-' + p + '6', 5, 'Starfighter', 'fleet', ME, 'space', 0, 3, 3),
    unit('5-' + p + '7', 11, 'Tank', 'fleet', ME, 'land', 0, 2, 3, { defending: true, protects: '5-' + p + '2' }),
  ];
  const kestrelFleet = p => [
    unit('5-' + p + '80', 1, 'Command Ship', 'fleet', KESTREL, 'space', 0, 6, 6, { is_command: true, side: 'attacker' }),
    unit('5-' + p + '81', 3, 'Battleship', 'fleet', KESTREL, 'space', 0, 3, 3, { side: 'attacker' }),
    unit('5-' + p + '82', 5, 'Starfighter', 'fleet', KESTREL, 'air', 0, 2, 3, { side: 'attacker' }),
  ];
  const vantaFleet = p => [
    unit('5-' + p + '90', 1, 'Command Ship', 'fleet', VANTA, 'space', 0, 6, 6, { is_command: true, side: 'attacker' }),
    unit('5-' + p + '91', 5, 'Starfighter', 'fleet', VANTA, 'space', 0, 3, 3, { side: 'attacker' }),
    unit('5-' + p + '92', 3, 'Battleship', 'fleet', VANTA, 'space', 1, 3, 3, { side: 'attacker' }),
  ];
  const kestrelPlanet = p => [
    unit('5-' + p + '0', 19, 'Planetary Defense Cannon', 'planet', KESTREL, 'land', 0, 3, 3),
    unit('5-' + p + '1', 14, 'Ore Extractor', 'planet', KESTREL, 'land', 1, 3, 3),
    unit('5-' + p + '2', 22, 'Ore Bunker', 'planet', KESTREL, 'water', 0, 2, 3),
  ];
  const PLANETS = {
    '2-223': base({ planet_id: '2-223', owner: ME, owner_name: 'Meridian', local_owners: mine, stored_ore: 412, owner_charge: 8, owner_energy: '141M/166M',
      fleets: ['9-194'], open_planet_slots: { space: [1, 2, 3], air: [0, 1, 2, 3], land: [3], water: [1, 2, 3] }, structs: homeStructs('2') }),
    '2-224': base({ planet_id: '2-224', owner: ME, owner_name: 'Meridian', local_owners: mine, stored_ore: 412, owner_charge: 3, owner_energy: '170.2M/166M', owner_overloaded: true,
      owner_defenses_secure: false, raid_status: 'shieldsVulnerable', raiding_fleet: '9-88', raider_id: KESTREL, raider_name: 'Kestrel', raider_charge: 2, block_start_raid: HEAD - 14,
      fleets: ['9-194', '9-88'], structs: homeStructs('3', { online: false }).concat(kestrelFleet('3')) }),
    '2-225': base({ planet_id: '2-225', owner: ME, owner_name: 'Meridian', local_owners: mine, stored_ore: 412, owner_charge: 1, owner_energy: '170.2M/166M', owner_overloaded: true,
      owner_defenses_secure: false, fleets: ['9-194'], structs: homeStructs('4', { online: false }) }),
    '2-226': base({ planet_id: '2-226', owner: ME, owner_name: 'Meridian', local_owners: mine, stored_ore: 0, owner_charge: 3, owner_energy: '141M/166M',
      owner_defenses_secure: false, raid_status: 'raidSuccessful', raiding_fleet: null, raider_id: KESTREL, raider_name: 'Kestrel', raider_charge: 1, block_start_raid: HEAD - 60,
      fleets: ['9-194'], structs: homeStructs('5', { online: false }) }),
    '2-8812': base({ planet_id: '2-8812', owner: TERN, owner_name: 'Tern', stored_ore: 418, owner_charge: 2, owner_defenses_secure: false,
      raid_status: 'shieldsVulnerable', raiding_fleet: '9-88', raider_id: KESTREL, raider_name: 'Kestrel', raider_charge: 5, block_start_raid: HEAD - 38, fleets: ['9-88'],
      structs: [
        unit('5-700', 19, 'Planetary Defense Cannon', 'planet', TERN, 'land', 0, 1, 3),
        unit('5-701', 22, 'Ore Bunker', 'planet', TERN, 'water', 0, 3, 3),
        unit('5-702', 14, 'Ore Extractor', 'planet', TERN, 'land', 1, 0, 3, { destroyed: true }),
        unit('5-703', 16, 'Orbital Shield Generator', 'planet', TERN, 'space', 0, 2, 3),
        unit('5-704', 5, 'Starfighter', 'fleet', TERN, 'space', 0, 2, 3),
      ].concat(kestrelFleet('7')) }),
    '2-8840': base({ planet_id: '2-8840', owner: KESTREL, owner_name: 'Kestrel', stored_ore: 124, owner_charge: 0, owner_defenses_secure: false, structs: kestrelPlanet('60') }),
    '2-8841': base({ planet_id: '2-8841', owner: KESTREL, owner_name: 'Kestrel', stored_ore: 912, owner_charge: 0, owner_defenses_secure: false,
      raid_status: 'shieldsVulnerable', raiding_fleet: '9-271', raider_id: VANTA, raider_name: 'Vanta-001', raider_charge: 5, local_owners: { [VANTA]: 'Vanta-001' },
      block_start_raid: HEAD - 21, fleets: ['9-271'], structs: kestrelPlanet('61').concat(vantaFleet('61')) }),
    '2-8842': base({ planet_id: '2-8842', owner: KESTREL, owner_name: 'Kestrel', stored_ore: 0, owner_charge: 0, owner_defenses_secure: false,
      raid_status: 'raidSuccessful', raider_id: VANTA, raider_name: 'Vanta-001', raider_charge: 1, local_owners: { [VANTA]: 'Vanta-001' },
      block_start_raid: HEAD - 80, fleets: ['9-271'], structs: kestrelPlanet('62').concat(vantaFleet('62')) }),
    /* M9: Vanta-001 raids KESTREL's SHINGLE. Kestrel's fleet is home but its Command Ship is offline (not shut, no siege);
       its Tank 5-6387 guards the Ore Extractor 5-631 in land, its Battleship 5-6381 (signal jamming) stands in space. */
    '2-8843': base({ planet_id: '2-8843', owner: KESTREL, owner_name: 'Kestrel', stored_ore: 300, owner_charge: 0, owner_defenses_secure: false,
      raid_status: 'shieldsVulnerable', raiding_fleet: '9-271', raider_id: VANTA, raider_name: 'Vanta-001', raider_charge: 5, local_owners: { [VANTA]: 'Vanta-001' },
      block_start_raid: HEAD - 10, fleets: ['9-88', '9-271'], structs: kestrelPlanet('63').map(u => (u.id === '5-631' ? Object.assign(u, { defended: true }) : u)).concat([
        unit('5-6380', 1, 'Command Ship', 'fleet', KESTREL, 'space', 0, 6, 6, { is_command: true, online: false }),
        unit('5-6381', 3, 'Battleship', 'fleet', KESTREL, 'space', 1, 3, 3),
        unit('5-6387', 11, 'Tank', 'fleet', KESTREL, 'land', 0, 3, 3, { defending: true, protects: '5-631' }),
      ], vantaFleet('63')) }),
    '2-111076': base({ planet_id: '2-111076', owner: TERN, owner_name: 'Tern', stored_ore: 1, owner_charge: 9, structs: [
      unit('5-900', 14, 'Ore Extractor', 'planet', TERN, 'land', 0, 3, 3),
      unit('5-901', 15, 'Ore Refinery', 'planet', TERN, 'land', 1, 3, 3),
      unit('5-902', 1, 'Command Ship', 'fleet', TERN, 'space', 0, 6, 6, { is_command: true }),
      unit('5-903', 5, 'Starfighter', 'fleet', TERN, 'space', 0, 2, 3),
      unit('5-904', 99, 'Survey Drone', 'fleet', TERN, 'air', 0, 1, 1),
    ] }),
    '2-111090': base({ planet_id: '2-111090', owner: SABLE, owner_name: 'Sable', stored_ore: 37, owner_charge: 4, structs: kestrelPlanet('91').map(u => Object.assign(u, { owner: SABLE }))
      .concat([unit('5-9190', 1, 'Command Ship', 'fleet', SABLE, 'land', 0, 6, 6, { is_command: true })]) }),
    '2-105183': base({ planet_id: '2-105183', owner: LORRAINE, owner_name: 'Lorraine-Hamilton', stored_ore: 55, owner_charge: 6, planetary_shield: 275, structs: [
      unit('5-7862', 22, 'Ore Bunker', 'planet', LORRAINE, 'water', 0, 3, 3),
      unit('5-7863', 19, 'Planetary Defense Cannon', 'planet', LORRAINE, 'land', 0, 1, 3),
      unit('5-7864', 14, 'Ore Extractor', 'planet', LORRAINE, 'land', 1, 3, 3, { online: false }),
      unit('5-7865', 1, 'Command Ship', 'fleet', LORRAINE, 'space', 0, 6, 6, { is_command: true }),
    ] }),
    '2-111099': base({ planet_id: '2-111099', owner: '1-999', owner_name: null, stored_ore: 0, owner_charge: null, structs: [] }),
    '2-8851': base({ planet_id: '2-8851', owner: SABLE, owner_name: 'Sable', stored_ore: 0, owner_charge: 1, owner_defenses_secure: false, structs: [] }),
  };
  const FLEETS = { '9-271': '2-8841', '9-194': '2-223' };
  const copy = v => JSON.parse(JSON.stringify(v));

  const refused = label => () => { throw "'" + label + "' shows other players' content and may not sign or change settings"; };
  const GATED = ['desktop_account_context', 'terminal_fleet_where', 'terminal_fleet_move', 'mcp_ticket_preview', 'mcp_ticket_sign'];
  const msg = (id, pid, name, tag, body, ago, more) => Object.assign({ event_id: '$' + id, sender: '@' + pid + ':' + HS, sender_name: name, sender_tag: tag, body, kind: 'text',
    self: pid === ME, admin: false, ts: now - ago * min, player_id: pid }, more || {});
  const ASH = '!ash:' + HS;
  const T = { [ASH]: [
    msg('a0', TERN, 'Tern', 'OH', 'joined', 60, { kind: 'event' }),
    msg('a1', TERN, 'Tern', 'OH', 'Kestrel is on my cannon. Anyone close?', 9),
    msg('a2', ME, 'Meridian', 'OH', 'Two starfighters, four minutes out.', 7),
    msg('a3', TERN, 'Tern', 'OH', '<img src=x onerror=alert(1)> hold the water slots', 2),
  ] };
  let sent = 0;
  const who = (id, name, tag) => ({ id, kind: 'player', icon: 'icon-member', title: name, subtitle: '[' + tag + '] PID #' + id, rows: [], actions: [] });
  const CARDS = { [ME]: who(ME, 'Meridian', 'OH'), [TERN]: who(TERN, 'Tern', 'OH'), [KESTREL]: who(KESTREL, 'Kestrel', 'TW'), [SABLE]: who(SABLE, 'Sable', 'TW'), [VANTA]: who(VANTA, 'Vanta-001', 'OH'), [LORRAINE]: who(LORRAINE, 'Lorraine-Hamilton', 'TW') };
  const row = (time, category, kind, detail, actor, target) => ({ time, date: '2026-12-14', category, kind, detail, actor: actor || null, target: target || null, block: HEAD });
  const LOG = {
    '2-8812': [
      /* As raid_view.rs words each category (describe_activity / describe_attack). */
      { time: '11:24:10', date: '2026-12-11', category: 'struct_attack', kind: 'combat', detail: 'Battleship 5-781 → Ore Extractor 5-702 (ballistic), 3 dmg — DESTROYED Ore Extractor 5-702', actor: KESTREL, target: TERN, block: HEAD - 2 },
      { time: '11:23:40', date: '2026-12-11', category: 'struct_attack', kind: 'combat', detail: 'Starfighter 5-704 → Battleship 5-781 (smart), 1 dmg, countered for 1', actor: TERN, target: KESTREL, block: HEAD - 8 },
      { time: '11:23:02', date: '2026-12-11', category: 'struct_attack', kind: 'combat', detail: 'Battleship 5-781 → Orbital Shield Generator 5-703 (ballistic), 2 dmg', actor: KESTREL, target: TERN, block: HEAD - 14 },
      { time: '11:22:30', date: '2026-12-11', category: 'raid_status', kind: 'combat', detail: 'raid shieldsVulnerable by fleet 9-88', actor: KESTREL, target: null, block: HEAD - 30 },
      { time: '11:21:51', date: '2026-12-11', category: 'fleet_arrive', kind: 'movement', detail: 'fleet 9-88 arrived (onStation)', actor: KESTREL, target: null, block: HEAD - 38 },
    ],
    /* Lines as the real build showed them (v0.3.12 review): "2-105183 mining started", "5-7862 materialized →
       materialized, built, online", "shield 225 → 275 (+50)"; and the rest of what raid_view.rs writes. Newest first. */
    '2-105183': [
      row('12:10:40', 'struct_attack', 'combat', 'Battleship 5-781 → Planetary Defense Cannon 5-7863 (ballistic), 4 dmg over 2 shots, Tank 5-7866 blocked for Planetary Defense Cannon 5-7863, 1 evaded, countered for 2 — DESTROYED Tank 5-7866', KESTREL, LORRAINE),
      row('12:09:00', 'struct_status', 'state', '5-7864 materialized, built, online → materialized, built', LORRAINE),
      row('12:08:30', 'shield_change', 'defense', 'shield 275 → 200 (-75)', LORRAINE),
      row('12:08:00', 'block_raid_start', 'defense', 'planet became raidable (block 2612400)', LORRAINE),
      row('12:07:10', 'struct_block_ore_mine_start', 'economy', '2-105183 mining started', LORRAINE),
      row('12:06:20', 'struct_block_ore_mine_start', 'economy', '2-105183 mining started', LORRAINE),
      row('12:05:55', 'struct_block_ore_mine_start', 'economy', '2-105183 mining started', LORRAINE),
      row('12:02:00', 'struct_block_ore_mine_start', 'economy', '2-105183 mining started', LORRAINE),
      row('12:01:00', 'struct_block_ore_refine_start', 'economy', '2-105183 refining started', LORRAINE),
      row('12:00:30', 'struct_status', 'state', '5-7862 materialized → materialized, built, online', LORRAINE),
      row('12:00:00', 'shield_change', 'defense', 'shield 225 → 275 (+50)', LORRAINE),
      row('11:59:00', 'struct_block_build_start', 'economy', '5-7862 build started', LORRAINE),
      row('11:58:00', 'struct_move', 'movement', '5-7865 moved to air slot 2 on 2-105183', LORRAINE),
      row('11:57:00', 'struct_defense_add', 'defense', '5-7865 now defends 5-7863', LORRAINE),
      row('11:56:00', 'struct_health', 'state', '5-7863 health 3 → 1', LORRAINE),
      row('11:55:00', 'alpha_refine', 'state', '{"amount":"5000000","planet_id":"2-105183"}', LORRAINE),
      row('11:54:00', 'struct_status', 'state', '5-99999 materialized', LORRAINE),
    ],
    '2-223': [
      { time: '09:10:00', date: '2026-12-10', category: 'raid_status', kind: 'combat', detail: 'raid raidSuccessful by fleet 9-88 — seized 173 ore', actor: KESTREL, target: null, block: 2600000 },
      { time: '09:02:00', date: '2026-12-10', category: 'fleet_arrive', kind: 'movement', detail: 'fleet 9-88 arrived (onStation)', actor: KESTREL, target: null, block: 2599900 },
    ],
  };
  Object.assign(window.__FIX__, {
    mcp_raid_state(args) {
      if (args.fleetId && !FLEETS[args.fleetId]) return { snapshot: null, reason: 'fleet is not at a planet right now' };
      const planet = args.planetId || FLEETS[args.fleetId];
      if (planet === '2-404') return { generation: 1, snapshot: base({ planet_id: '2-404', planet_observed: false, warning: 'planet unavailable: not found' }) };
      if (!PLANETS[planet]) throw new Error("'" + planet + "' is not a planet this sample knows");
      return { generation: 1, snapshot: copy(PLANETS[planet]), catalog: [] };
    },
    mcp_raid_log: args => ({ planet_id: args.planetId, partial: false,
      players: { [KESTREL]: { name: 'Kestrel', pfp: null, tag: 'TW' }, [TERN]: { name: 'Tern', pfp: null, tag: 'OH' }, [LORRAINE]: { name: 'Lorraine-Hamilton', pfp: null, tag: 'TW' } }, rows: copy(LOG[args.planetId] || []) }),
    /* The raids the app knows of (mcp_raids): one that ended on your own planet. */
    mcp_raids: { fetched_at_ms: now, height: HEAD, live: 0, finished: 1, ours: 1, raids: [
      { attacker: KESTREL, defender: ME, fleet_id: '9-88', live: false, our_side: 'defender', planet_id: '2-223', seized_ore: 173, stale: false, status: 'raidSuccessful', updated_ms: now - 9 * min },
    ] },
    /* Who this install signs for (mcp_roster): you and your replicant. */
    /* (F) with each one's fleet, home, stored ore (`ore`) and the ore still in its ground (`planet_ore`, roster_cache.rs). */
    mcp_roster: { rows: [{ player_id: ME, role: 'primary', name: 'Meridian', charge: 8, load: 141000000, structs_load: 0, capacity: 166000000, connection_capacity: 0, planet_id: '2-223', fleet_id: '9-194', ore: 412, planet_ore: 900 },
      { player_id: VANTA, role: 'raider', name: 'Vanta-001', charge: 5, load: 0, structs_load: 0, capacity: 1000, connection_capacity: 0, planet_id: '2-9001', fleet_id: '9-271', ore: 912, planet_ore: 300 }] },
    mcp_struct_act: a => '[primary] ' + a.action + ' submitted',
    mcp_raid_view_watch: args => ({ ok: true, label: args.label, target: args.fleetId ? { kind: 'fleet', fleet_id: args.fleetId } : { kind: 'planet', planet_id: args.planetId } }),
    mcp_raid_view_unwatch: { ok: true },
    mcp_raid_view_open: args => ({ ok: true, label: 'raid-' + (args.planetId || args.fleetId) }),
    /* The planet's own record (mcp_object_records): its status is "active" until it is mined out ("complete"). */
    mcp_object_records: a => ({ source: 'Configured chain LCD', records: (a.ids || []).map(id => (PLANETS[id]
      ? { id, path: '/structs/planet/' + id, record: { Planet: { id, owner: PLANETS[id].owner, status: id === '2-8851' ? 'complete' : 'active' } }, height: HEAD, server_time: null }
      /* R10G: your player's and its station's records (milliwatts): 5.166 kW drawn of 4 kW own + 2 kW share — online. */
      : POWER_RECORDS[id] ? { id, path: '/structs/x/' + id, record: POWER_RECORDS[id], height: HEAD, server_time: null }
      : { id, path: '/structs/planet/' + id, error: 'API returned 500: object not found', absent: true })) }),
    mcp_inventory: () => ({ player: { player_id: ME, index: null, name: 'Meridian', address: 'structs1meridian', vault_address: 'structs1vault', pfp_attrs: null }, assets: [], bank_error: null }),
    matrix_state: { identities: { '0-1': { key: '0-1', phase: 'live', since_ms: now - 58 * min, as_player: null, user_id: '@' + ME + ':' + HS, capabilities: { read: true, send: true, rooms_on: HS, speaking_as: ME } } },
      unread: { count: 0, mention: false }, seq: 3 },
    matrix_refs: a => ({ refs: (a.ids || []).map(id => CARDS[id] || (PLANETS[id] ? { id, kind: 'planet', icon: 'icon-planet', title: 'Planet ' + id, subtitle: '', rows: [], actions: [] } : null)).filter(Boolean) }),
    matrix_object_room: a => (a.objectId === '2-8812'
      ? { connected: true, alias: '#planet-2-8812:' + HS, can_create: false, room_id: ASH, joined: true, guild_id: a.guildId, server_name: HS }
      : { connected: true, alias: '#planet-' + a.objectId + ':' + HS, can_create: true, room_id: null, joined: false, guild_id: a.guildId, server_name: HS }),
    matrix_timeline: a => ({ room: { room_id: a.roomId, name: a.roomId === ASH ? 'Ashfall 2-8812' : '', topic: '' }, messages: copy(T[a.roomId] || []), seen: null }),
    matrix_object_chatter: a => ({ connected: true, guild_id: a.guildId || '0-1', hits: [] }),
    matrix_object_room_create: a => ({ room_id: '!obj-' + a.objectId + ':' + HS, created: true, joined: true, server_name: HS }),
    matrix_send: a => { (T[a.roomId] = T[a.roomId] || []).push(msg('sent' + (++sent), ME, 'Meridian', 'OH', a.body, 0, a.msgtype === 'm.emote' ? { kind: 'emote' } : {})); return { event_id: '$sent' + sent, room_id: a.roomId }; },
    open_console_window: null,
    events_listening: null,
    sound_config_get: { enabled: false },
    /* Where a fleet is (terminal_fleet_where) and the signed move (terminal_fleet_move → a line of prose): the web dashboard's tab only. */
    terminal_fleet_where: a => ({ player: a.player, is_primary: a.player === ME, locally_held: true, fleet_id: '9-' + a.player.slice(2), at: '2-223', height: HEAD, home: '2-223', away: false }),
    terminal_fleet_move: a => 'Fleet 9-' + a.player.slice(2) + ' is moving to ' + a.destination + '\ntx ABCDEF',
  });
  /* M9: mcp_in_reach as r4_reads.rs resolves each shot (shot_at, the chain's order: dodge, guards counter, the first
     same-ambit guard blocks and takes the WHOLE volley, armour off the volley with a landed minimum of 1, the target's
     counter, recoil, the planet's cannons). SHINGLE: Vanta-001's Battleship 5-6392 (unguided, land|water) and Starfighter
     5-6391 (guided, space). Anywhere else the window knows the struct: nothing of another player's in reach. */
  const piece = (id, type_name, ambit, health, max_health) => ({ struct_id: id, type_name, ambit, health, max_health });
  const shot = (p, o) => Object.assign({ struct_id: p.struct_id, owner: KESTREL, type_name: p.type_name, ambit: p.ambit, health: p.health, max_health: p.max_health, hidden: false,
    evade: 0, hit_chance: 1, evade_unit: 0, evade_jammed: 0, blocker: null, lands_on: p, armour: 0, pierced: false, damage: { min: 2, likely: 2, max: 2 }, likely_chance: 1,
    health_after: Math.max(0, p.health - 2), kill_chance: p.health <= 2 ? 1 : 0, expected_damage: Math.min(2, p.health), min_damage: 2, max_damage: 2, shots_to_kill: Math.ceil(p.health / 2),
    kills_now: p.health <= 2, blocked_by: [], guards: [], counters: [], fires_back: 0, recoil: 0, cannon: null, post_destruction: null, attacker_after: 3, attacker_dies: false,
    dies_before_firing: false, effect: null, shield_drop: null }, o || {});
  const TANK = piece('5-6387', 'Tank', 'land', 3, 3), EXTRACTOR = piece('5-631', 'Ore Extractor', 'land', 3, 3), KBS = piece('5-6381', 'Battleship', 'space', 3, 3);
  const REACH = {
    '5-6392|primary': { weapon_name: 'unguidedWeaponry', weapon_label: null, control: 'unguided', damage: 2, shots: 1, guaranteed: 1, success: null, charge: 5, reaches: ['land', 'water'], out_of_reach: 3, targets: [
      shot(piece('5-632', 'Ore Bunker', 'water', 2, 3), { cannon: 1, attacker_after: 2 }),
      shot(piece('5-630', 'Planetary Defense Cannon', 'land', 3, 3), { cannon: 1, attacker_after: 2, effect: 'cannon' }),
      shot(TANK, { armour: 1, damage: { min: 1, likely: 1, max: 1 }, health_after: 2, kill_chance: 0, expected_damage: 1, min_damage: 1, max_damage: 1, shots_to_kill: 3, kills_now: false }),
      shot(EXTRACTOR, { blocker: TANK, lands_on: TANK, armour: 1, damage: { min: 1, likely: 1, max: 1 }, health_after: 2, kill_chance: 0, expected_damage: 0, min_damage: 1, max_damage: 1, shots_to_kill: 6,
        kills_now: false, blocked_by: [{ struct_id: '5-6387', type_name: 'Tank' }], guards: [{ struct_id: '5-6387', type_name: 'Tank', ambit: 'land' }], cannon: 1, attacker_after: 2 })] },
    '5-6391|primary': { weapon_name: 'guidedWeaponry', weapon_label: null, control: 'guided', damage: 2, shots: 1, guaranteed: 1, success: null, charge: 3, reaches: ['space'], out_of_reach: 5, targets: [
      shot(piece('5-6380', 'Command Ship', 'space', 6, 6), { shots_to_kill: 3, effect: 'cmd' }),
      shot(KBS, { evade: 0.67, hit_chance: 0.33, evade_unit: 0.67, expected_damage: 0.66, kill_chance: 0, shots_to_kill: 7, counters: [{ struct_id: '5-6381', type_name: 'Battleship', damage: 1, when: 'after' }], fires_back: 1, attacker_after: 2 })] },
  };
  /* The siege plan's shooter (_base.js mcp_siege_plan, any shut planet): Battleship 5-2920 from space, unguided and
     armour-piercing, into THRESH's ladder. The first Tank 5-2219 (1/3) stands in their Command Ship's ambit and takes the
     whole volley; nothing of theirs reaches space, so nothing fires back. These structs are not on the window's map. */
  const T1 = piece('5-2219', 'Tank', 'land', 1, 3), T2 = piece('5-2231', 'Tank', 'land', 3, 3);
  const guard = (o) => Object.assign({ guards: [{ struct_id: '5-2219', type_name: 'Tank', ambit: 'land' }, { struct_id: '5-2231', type_name: 'Tank', ambit: 'land' }] }, o);
  REACH['5-2920|primary'] = { struct_type: 'Battleship', struct_ambit: 'space', attacker: { health: 3, max_health: 3, ambit: 'space' }, weapon_name: 'unguidedWeaponry', weapon_label: null, control: 'unguided',
    armour_piercing: true, damage: 2, shots: 1, guaranteed: 1, success: null, charge: 5, reaches: ['land', 'water'], cannons: 0, cannon_fires_back: null, out_of_reach: 1, targets: [
      shot(T1, guard({ owner: '1-8851', pierced: true, health_after: 0, kill_chance: 1, shots_to_kill: 1, kills_now: true })),
      shot(T2, guard({ owner: '1-8851', pierced: true, health_after: 1, shots_to_kill: 2 })),
      shot(piece('5-2207', 'Command Ship', 'land', 6, 6), guard({ owner: '1-8851', blocker: T1, lands_on: T1, pierced: true, health_after: 0, kill_chance: 1, expected_damage: 0, shots_to_kill: 6, kills_now: false,
        blocked_by: [{ struct_id: '5-2219', type_name: 'Tank' }, { struct_id: '5-2231', type_name: 'Tank' }], effect: 'cmd' }))] };
  window.__FIX__.mcp_in_reach = a => {
    const wk = a.weapon || 'primary', r = a.planetId === '2-8843' || a.structId === '5-2920' ? REACH[a.structId + '|' + wk] : null, p = PLANETS[a.planetId], u = p && p.structs.find(x => x.id === a.structId);
    if (!r && !u) throw new Error('Struct ' + a.structId + ' is not in the reading.');
    return Object.assign({ planet_id: a.planetId, owner: p ? p.owner : null, struct_id: a.structId, struct_type: u ? u.type_name : null, struct_ambit: u ? u.ambit : null,
      attacker: { health: u ? u.health : null, max_health: u ? u.max_health : null, ambit: u ? u.ambit : null }, weapon: wk, weapon_name: null, weapon_label: null,
      damage: 2, shots: 1, guaranteed: 1, success: null, charge: 3, control: 'guided', armour_piercing: false, blockable: true, counterable: true, recoil: 0, reaches: [],
      cannons: p && p.owner === KESTREL ? 1 : 0, cannon_fires_back: p && p.owner === KESTREL ? 1 : null, targets: [], out_of_reach: p ? p.structs.length - 1 : 0, height: HEAD, age_ms: 900 }, copy(r || {}));
  };
  /* X3: one raid played back (raid_view/replay.rs mcp_raid_replay): KESTREL's raid on DOCKSIDE that ended at block
     2600000 — the arrival, one shot, the end. Any other block: no raid ended there. */
  window.__FIX__.mcp_raid_replay = a => {
    if (a.planetId !== '2-223' || a.endBlock !== 2600000) throw new Error('No raid ended at block ' + a.endBlock + ' on this planet.');
    return { planet_id: '2-223', from_block: 2599900, to_block: 2600000, fleet_id: '9-88', status: 'raidSuccessful', seized_ore: '173', partial: false,
      players: { [KESTREL]: { name: 'Kestrel', pfp: null, tag: 'TW' }, [ME]: { name: 'Meridian', pfp: null, tag: 'OH' } },
      rows: [
        { time: '09:10:00', date: '2026-12-10', category: 'raid_status', kind: 'combat', detail: 'raid raidSuccessful by fleet 9-88 — seized 173 ore', actor: KESTREL, target: null, block: 2600000 },
        { time: '09:05:00', date: '2026-12-10', category: 'struct_attack', kind: 'combat', detail: 'Battleship 5-781 → Command Ship 5-1 (ballistic), 2 dmg', actor: KESTREL, target: ME, block: 2599950 },
        { time: '09:02:00', date: '2026-12-10', category: 'fleet_arrive', kind: 'movement', detail: 'fleet 9-88 arrived (onStation)', actor: KESTREL, target: null, block: 2599900 }],
      attacks: [{ at_ms: now - 6 * 864e5, attacker_id: '5-781', attacker_type: 'Battleship', attacker_ambit: 'space', weapon: 'primaryWeapon', recoil: 0, shots: [{ targetStructId: '5-1', damageDealt: '2' }] }] };
  };
  if (window.__BOARD_WEB__ !== true) for (const command of GATED) window.__FIX__[command] = refused('raid-2-223');
  window.__MAPWINDOW__ = { HS, ASH, T, GATED, msg, PLANETS, HEAD, ME, TERN, KESTREL, SABLE, VANTA, LORRAINE, LOG, unit };
})();
