/* Sample data for the Map room: what `mcp_raid_state` answers for a planet of
 * yours, a planet being raided by someone else, a planet your replicant is
 * raiding, a fleet between planets and a planet that could not be read. */
(function () {
  'use strict';
  const unit = (id, type_id, type_name, category, owner, ambit, slot, health, max_health, more) => Object.assign({
    id, type_id, type_name, type_slug: type_name.toLowerCase().replaceAll(' ', '_'), category, owner, ambit, slot, health, max_health,
    destroyed: false, online: true, built: true, hidden: false, defending: false, defended: false, protects: null, is_command: false,
    side: 'defender',
  }, more || {});
  const type = (type_name, more) => Object.assign({
    type_name, max_health: 3, category: 'fleet', build_draw: 0, counter_attack: 0, primary_weapon_ambits: 0, secondary_weapon_ambits: 0,
  }, more || {});
  const TYPES = {
    1: type('Command Ship', { class_abbreviation: 'CMD Ship', max_health: 6, primary_weapon_ambits: 32, counter_attack: 2 }),
    3: type('Battleship', { primary_weapon_ambits: 4 | 2, counter_attack: 1 }),
    5: type('Starfighter', { primary_weapon_ambits: 16, secondary_weapon_ambits: 8 }),
    11: type('Tank', { primary_weapon_ambits: 4, counter_attack: 1 }),
    14: type('Ore Extractor', { category: 'planet', build_draw: 500 }),
    15: type('Ore Refinery', { category: 'planet', build_draw: 500 }),
    16: type('Orbital Shield Generator', { class_abbreviation: 'Orb Shield', category: 'planet', build_draw: 200 }),
    19: type('Planetary Defense Cannon', { class_abbreviation: 'PDC', category: 'planet', build_draw: 600, primary_weapon_ambits: 4 | 8, counter_attack: 1 }),
    22: type('Ore Bunker', { category: 'planet', build_draw: 200 }),
  };
  const base = more => Object.assign({
    planet_observed: true, local_owners: {}, planetary_shield: 28000, block_start_raid: 0, raid_status: null, raiding_fleet: null, fleets: [],
    slots: { space: 4, air: 4, land: 4, water: 4 }, open_planet_slots: {}, structs: [], struct_types: TYPES,
    stored_ore: null, owner_charge: null, owner_energy: null, owner_name: null, owner_pfp: null,
    raider_id: null, raider_name: null, raider_charge: null, raider_pfp: null, owner_overloaded: false, raider_overloaded: null,
    height: 2612440, owner_last_action: null, raider_last_action: null, viewer_last_action: null, viewer_charge: 4,
    owner_defenses_secure: true, fetched_at_ms: Date.now(), warning: null,
  }, more);

  /* Your own planet: every struct and its state. */
  const own = base({
    planet_id: '2-223', owner: '1-194', owner_name: 'You', local_owners: { '1-194': 'You' }, stored_ore: 412, owner_charge: 9, owner_energy: '8M/8M',
    fleets: ['9-194'], open_planet_slots: { space: [1, 2, 3], air: [0, 1, 2, 3], land: [3], water: [1, 2, 3] },
    structs: [
      unit('5-27', 16, 'Orbital Shield Generator', 'planet', '1-194', 'space', 0, 3, 3),
      unit('5-28', 19, 'Planetary Defense Cannon', 'planet', '1-194', 'land', 0, 3, 3, { defending: true, protects: '5-29' }),
      unit('5-29', 14, 'Ore Extractor', 'planet', '1-194', 'land', 1, 3, 3, { defended: true }),
      unit('5-30', 15, 'Ore Refinery', 'planet', '1-194', 'land', 2, 1, 3, { online: false }),
      unit('5-31', 22, 'Ore Bunker', 'planet', '1-194', 'water', 0, 3, 3, { built: false }),
      unit('5-40', 1, 'Command Ship', 'fleet', '1-194', 'space', 0, 6, 6, { is_command: true }),
    ],
  });
  /* Someone else's planet with a raid running on it. */
  const watched = base({
    planet_id: '2-8812', owner: '1-61', owner_name: 'Tern', stored_ore: 418, owner_charge: 3, owner_defenses_secure: false,
    raid_status: 'ongoing', raiding_fleet: '9-88', raider_id: '1-88', raider_name: 'Kestrel', raider_charge: 6,
    block_start_raid: 2612400, fleets: ['9-88'],
    structs: [
      unit('5-700', 19, 'Planetary Defense Cannon', 'planet', '1-61', 'land', 0, 1, 3),
      unit('5-701', 22, 'Ore Bunker', 'planet', '1-61', 'water', 0, 3, 3),
      unit('5-702', 14, 'Ore Extractor', 'planet', '1-61', 'land', 1, 0, 3, { destroyed: true }),
      unit('5-800', 1, 'Command Ship', 'fleet', '1-88', 'space', 0, 6, 6, { is_command: true, side: 'attacker' }),
      unit('5-801', 5, 'Starfighter', 'fleet', '1-88', 'space', 1, 3, 3, { side: 'attacker' }),
    ],
  });
  /* A planet one of your replicants is raiding. */
  const raided = base({
    planet_id: '2-4410', owner: '1-300', owner_name: 'Cinder', stored_ore: 640, owner_charge: 2, owner_defenses_secure: false,
    raid_status: 'ongoing', raiding_fleet: '9-271', raider_id: '1-271', raider_name: 'Dusk Heron', raider_charge: 8,
    local_owners: { '1-271': 'Dusk Heron' }, block_start_raid: 2612300, fleets: ['9-300', '9-271'],
    structs: [
      unit('5-900', 19, 'Planetary Defense Cannon', 'planet', '1-300', 'land', 0, 1, 3),
      unit('5-901', 11, 'Tank', 'fleet', '1-300', 'land', 0, 3, 3, { defending: true, protects: '5-900' }),
      unit('5-910', 1, 'Command Ship', 'fleet', '1-271', 'space', 0, 6, 6, { is_command: true, side: 'attacker' }),
      unit('5-911', 3, 'Battleship', 'fleet', '1-271', 'space', 1, 3, 3, { side: 'attacker' }),
      unit('5-912', 11, 'Tank', 'fleet', '1-271', 'land', 0, 1, 3, { side: 'attacker' }),
    ],
  });
  const quiet = base({ planet_id: '2-500', owner: '1-61', owner_name: 'Tern', stored_ore: 12, owner_charge: 1,
    structs: [unit('5-510', 14, 'Ore Extractor', 'planet', '1-61', 'land', 0, 3, 3)] });
  /* A planet that has been mined out: the observation still reads "vulnerable" (its owner's fleet is not there);
     only its own record says it is complete (as the live 2-95905 did). */
  const spent = base({ planet_id: '2-95905', owner: '1-61', owner_name: 'Tern', stored_ore: 0, owner_charge: 1, owner_defenses_secure: false, owner_energy: '7k/10k', structs: [] });
  const PLANETS = { '2-223': own, '2-8812': watched, '2-4410': raided, '2-500': quiet, '2-95905': spent };
  const RAIDERS = { '1-271': true };
  const FLEETS = { '9-271': '2-4410', '9-194': '2-223' };
  const copy = v => JSON.parse(JSON.stringify(v));
  const earlier = window.__FIX__.mcp_ticket_preview, earlierSign = window.__FIX__.mcp_ticket_sign;
  const pass = (f, args, what) => { if (typeof f === 'function') return f(args); if (f != null) return copy(f); throw new Error('No sample data for ' + what); };

  Object.assign(window.__FIX__, {
    mcp_raid_state(args) {
      if (args.fleetId && !FLEETS[args.fleetId]) return { snapshot: null, reason: 'fleet is not at a planet right now' };
      const planet = args.planetId || FLEETS[args.fleetId];
      if (planet === '2-404') return { generation: 1, snapshot: base({ planet_id: '2-404', planet_observed: false, warning: 'planet unavailable: not found' }) };
      if (!PLANETS[planet]) throw new Error("'" + planet + "' is not a planet this sample knows");
      return { generation: 1, snapshot: copy(PLANETS[planet]), catalog: [] };
    },
    mcp_raid_log: args => ({
      planet_id: args.planetId, partial: false,
      players: { '1-88': { name: 'Kestrel', pfp: null, tag: 'KST' }, '1-61': { name: 'Tern', pfp: null, tag: 'OH' } },
      rows: args.planetId === '2-500' ? [] : [
        /* As raid_view.rs words each category (describe_activity / describe_attack). */
        { time: '11:06:10', date: '2026-12-11', category: 'struct_attack', kind: 'combat', detail: 'Starfighter 5-801 → Planetary Defense Cannon 5-700 (smart), 2 dmg', actor: '1-88', target: '1-61', block: 2612431 },
        { time: '11:04:40', date: '2026-12-11', category: 'struct_defense_add', kind: 'defense', detail: '5-28 now defends 5-29', actor: '1-194', target: null, block: 2612410 },
        { time: '11:03:02', date: '2026-12-11', category: 'raid_status', kind: 'combat', detail: 'raid ongoing by fleet 9-88', actor: '1-88', target: null, block: 2612405 },
        { time: '11:02:51', date: '2026-12-11', category: 'fleet_arrive', kind: 'movement', detail: 'fleet 9-88 arrived (onStation)', actor: '1-88', target: null, block: 2612400 },
        { time: '09:10:00', date: '2026-12-10', category: 'raid_status', kind: 'combat', detail: 'raid raidSuccessful by fleet 9-88 — seized 173 ore', actor: '1-88', target: null, block: 2600000 },
      ],
    }),
    /* The raids the app knows of (mcp_raids): one ended on your planet, one on the quiet planet. */
    mcp_raids: { fetched_at_ms: Date.now(), height: 2612440, live: 0, finished: 2, ours: 1, raids: [
      { attacker: '1-88', defender: '1-194', fleet_id: '9-88', live: false, our_side: 'defender', planet_id: '2-223', seized_ore: 173, stale: false, status: 'raidSuccessful', updated_ms: Date.now() - 3 * 86400000 },
      { attacker: '1-88', defender: '1-61', fleet_id: '9-88', live: false, our_side: null, planet_id: '2-500', seized_ore: 0, stale: false, status: 'attackerDefeated', updated_ms: Date.now() - 7200000 },
    ] },
    matrix_refs: a => ({ refs: (a.ids || []).filter(id => id === '1-88' || id === '1-61').map(id => ({ id, kind: 'player', icon: 'icon-member', title: id === '1-88' ? 'Kestrel' : 'Tern', subtitle: '[KST] PID #' + id, rows: [], actions: [] })) }),
    /* Where a fleet is (terminal_fleet_where) and the signed move (terminal_fleet_move → a line of prose). */
    terminal_fleet_where: a => ({ player: a.player, is_primary: a.player === '1-194', locally_held: true, fleet_id: '9-' + a.player.slice(2), at: a.player === '1-194' ? '2-223' : '2-271', height: 2612440, home: a.player === '1-194' ? '2-223' : '2-271', away: false }),
    terminal_fleet_move: a => 'Fleet 9-' + a.player.slice(2) + ' is moving to ' + a.destination + '\ntx ABCDEF',
    mcp_raid_view_watch: args => ({ ok: true, label: args.label, target: args.fleetId ? { kind: 'fleet', fleet_id: args.fleetId } : { kind: 'planet', planet_id: args.planetId } }),
    mcp_raid_view_unwatch: { ok: true },
    mcp_raid_view_open: args => ({ ok: true, label: 'raid-' + (args.planetId || args.fleetId) }),
    simulator_open: null,
    /* The planet's own record (mcp_object_records): its status is "active" until it is mined out ("complete"). */
    mcp_object_records: a => ({ source: 'Configured chain LCD', records: (a.ids || []).map(id => (PLANETS[id]
      ? { id, path: '/structs/planet/' + id, record: { Planet: { id, owner: PLANETS[id].owner, status: id === '2-95905' ? 'complete' : 'active' } }, height: 2612440, server_time: null }
      : { id, path: '/structs/planet/' + id, error: 'API returned 500: object not found', absent: true })) }),
    mcp_ticket_preview(args) {
      /* A raid, as war.rs plans it: a replicant that may raid gets the plan; anyone else is refused in words. */
      if (args.act === 'raid') {
        const { planet, raider } = args.args, fleet = '9-' + String(raider).slice(2);
        if (!RAIDERS[raider]) return { act: 'raid', planet, raider, fleet, plan: { label: 'Raid ' + planet, key: 'cmd-enter' }, effect: [], signs: [], signs_words: 'none', signatures: 0, steps: [], gaps: [], refusal: { words: 'Raid ' + planet + ' not sent · ' + raider + ' is not a raider', code: 'not_raider' } };
        return { act: 'raid', planet, raider, fleet, plan: { label: 'Raid ' + planet + ' · Dusk Heron', key: 'cmd-enter' }, gaps: [], window: { kind: 'away', open: true, words: 'open · fleet away' },
          effect: [{ label: 'Lead', value: 'Dusk Heron · online · charge 5 of 5' }, { label: 'Window', value: 'open · fleet away' }, { label: 'Proof', value: '1.2 MH/s · shield 28000' },
            { label: 'Home', value: '2-271 open while ' + fleet + ' is away · 40 ore at risk' }, { label: 'Prize', value: '12 ore if it lands' }],
          signs: [['move', 1], ['raid proof', 1]], signs_words: '1 move · 1 raid proof', signatures: 2, steps: [{ msg: 'move', done: false }, { msg: 'raid proof', done: false }] };
      }
      if (args.act !== 'raid_call_off') return pass(earlier, args, 'mcp_ticket_preview');
      if (args.args.fleet !== '9-271') return { act: 'raid_call_off', refusal: { words: 'This fleet is not on a raid.' } };
      return { act: 'raid_call_off', fleet: '9-271', planet: '2-4410', effect: [{ label: 'Returns to', value: '2-271', warn: false }, { label: 'Raid', value: 'Abandoned', warn: true }],
        signs: ['fleet-move'], signs_words: '1 signature', signatures: 1, built_at_block: 2612440 };
    },
    mcp_ticket_sign(args) {
      if (args.act === 'raid') return { ok: true, key: 'op-raid-1', result: { words: 'Sent Raid ' + args.args.planet + ' · Dusk Heron', block: 2612441 }, fleets: ['9-271'], steps: [{ msg: 'move', done: true }, { msg: 'raid proof', done: false }] };
      if (args.act !== 'raid_call_off') return pass(earlierSign, args, 'mcp_ticket_sign');
      return { ok: true, key: 'op-recall-1', result: { words: 'Fleet 9-271 is returning home.' } };
    },
  });
})();
