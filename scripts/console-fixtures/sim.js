/* Sample data for Sim: what a search of the chat account answers. Loaded after
 * shared.js, which holds the conversations and the battle threads; the hits
 * are the battle messages of those same conversations, in the shape
 * `matrix_search` returns (src-tauri/src/matrix: {actor, query, hits, next_batch}). */
(function () {
  'use strict';
  const F = window.__FIX__, ask = (cmd, args) => (typeof F[cmd] === 'function' ? F[cmd](args) : F[cmd]);
  Object.assign(F, {
    /* The guild directory the picker names guilds from (mcp/terminal.rs terminal_guild_banks). 0-9 is not listed: it stays an id. */
    terminal_guild_banks: { at_ms: Date.now(), height: 2612440, banks: [{ guild_id: '0-1', name: 'Orbital Hydro', tag: 'OH', token_name: 'Hydro', logo: null, denom: 'uguild.0-1', collateral: 8200000000, collateral_exact: '8200000000', supply: 120000000000, supply_exact: '120000000000', ratio: 0.068 },
      { guild_id: '0-7', name: 'Tidewright', tag: 'TW', token_name: null, logo: null, denom: 'uguild.0-7', collateral: null, collateral_exact: null, supply: null, supply_exact: null, ratio: null }], history: {} },
    /* R4: Behaviours, as Armada reads them (tools/board_pages.rs mcp_profiles_get), and a sim fleet made one (r4_reads.rs). */
    mcp_profiles_get: () => {
      const raider = { id: 'raider', label: 'Raider', schema: 1, capabilities: { raids: true, refines: true, explore_when_drained_only: false, sweeps_alpha: true, auto_defends: true },
        loadout: [{ target: 'fleet', ambit: 'land', type_name: 'Command Ship', want: 1 }, { target: 'fleet', ambit: 'land', type_name: 'Mobile Artillery', want: 2 }, { target: 'planet', ambit: 'land', type_name: 'Ore Refinery', want: 1 }],
        temperament: {}, limits: {}, defence: { protect: ['Command Ship'] }, avatar: null, replication_weight: 1 };
      return { profiles: [{ document: raider, id: 'raider', label: 'Raider', builtin: true, capabilities: raider.capabilities, loadout: raider.loadout }], assigned: {}, assignments: [], targets: ['planet', 'fleet'], ambits: ['land', 'water', 'air', 'space'], catalog: [], slots_per_ambit: 4 };
    },
    mcp_behaviour_from_layout: a => {
      if (!a.battle || !/^B/.test(a.battle)) throw new Error('That battle code cannot be read.');
      if (a.id === 'raider') throw new Error("A Behaviour 'raider' already exists. Choose another name.");
      const loadout = [{ target: 'fleet', ambit: 'land', type_name: 'Command Ship', want: 1 }, { target: 'fleet', ambit: 'space', type_name: 'Starfighter', want: 3 }, { target: 'fleet', ambit: 'water', type_name: 'Submersible', want: 2 }, { target: 'planet', ambit: 'land', type_name: 'Ore Refinery', want: 1 }];
      return { base: a.base, profile: { id: a.id, label: a.label, schema: 1, capabilities: { raids: true }, loadout, temperament: {}, limits: {}, defence: { protect: ['Command Ship'] }, avatar: null, replication_weight: 1 },
        preview: { verdict: 'blind_in_air', blind: ['air'], builds: ['Command Ship', 'Starfighter'], unknown_types: [] } };
    },
    matrix_search: a => {
      const dir = ask('matrix_rooms', { guildId: a.guildId }), hits = [];
      for (const room of (dir && dir.rooms) || []) {
        if (!room.joined || (a.roomId && a.roomId !== room.room_id)) continue;
        let t = null;
        try { t = ask('matrix_timeline', { guildId: a.guildId, roomId: room.room_id, limit: 60 }); } catch (e) { continue; }
        for (const m of (t && t.messages) || []) if (String(m.body || '').includes(a.query)) hits.push({ room_id: room.room_id, room_name: room.name, message: JSON.parse(JSON.stringify(m)) });
      }
      hits.sort((x, y) => y.message.ts - x.message.ts);
      return { actor: a.expectedActor, query: a.query, hits, next_batch: null };
    },
  });
})();
