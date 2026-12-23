/* Sample data for the Armada room, in the shapes the desktop app answers with
 * (order_book.rs, roster_cache.rs, auto_replicate.rs, war.rs, raid_view.rs,
 * ticket.rs, doctrine_versions.rs, profile.rs). Writes change what the next
 * read answers, so a room that re-reads after a write sees it land. Tests
 * reach the world through window.__ARMADA__. */
(function () {
  'use strict';
  /* A replicant's planet with a name of its own (the chain's planet row), beside the shared ones in _base.js. The rest of the roster's planets have none. */
  Object.assign(window.__PLANET_NAMES__ || (window.__PLANET_NAMES__ = {}), { '2-9017': 'Ilmar Reach' });
  const NOW = Date.now(), min = n => NOW - n * 60000, clone = v => JSON.parse(JSON.stringify(v));
  const SHED_OFF = new Set();
  const YOU = '1-194', DONE = ['attackerDefeated', 'attackerRetreated', 'raidSuccessful', 'demilitarized'];
  function order(id, name, room, x) {
    return Object.assign({ id, name, group: room, room, scope: '', state: 'running', budget: { used: 0, limit: null, unit: 'acts/h' }, set_by: { actor: 'YOU', at_ms: min(900) }, spends_charge: false, on: true }, x || {});
  }
  const caps = (raids, x) => Object.assign({ raids, refines: true, explore_when_drained_only: false, sweeps_alpha: true, auto_defends: true }, x || {});
  function profile(id, label, builtin, weight, capabilities, loadout, temperament) {
    const document = { id, label, schema: 2, capabilities, loadout, temperament, limits: { temperature_max: 5, mistake_rate_max: 1 },
      defence: { protect: [{ type_name: 'Command Ship' }], guards_on_primary: 2, guards_on_blocker: 1 }, avatar: null };
    return { document, id, label, builtin, capabilities, loadout, defence: document.defence, temperament, limits: document.limits, temperament_label: temperament.temperature ? 'Loose' : 'Exact', replication_weight: weight,
      preview: { verdict: 'ok', blind: [], covered_after: 4, steps: [], builds: [], unknown_types: [] } };
  }
  const calm = { temperature: 0, mistake_rate: 0, hesitate_min_ms: 0, hesitate_max_ms: 400 }, loose = { temperature: 1.5, mistake_rate: 0.05, hesitate_min_ms: 200, hesitate_max_ms: 2400 };
  const ship = (ambit, type_name, want) => ({ target: 'fleet', ambit, type_name, want });
  const W = window.__ARMADA__ = {
    now: NOW,
    orders: [
      order('harvest', 'Harvest', 'industry', { scope: '8 replicants', budget: { used: 31, limit: 40, unit: 'acts/h' }, last_act: { t_ms: min(1), words: 'Vanta-018 refined ore on 2-9018' } }),
      order('build', 'Build', 'industry', { budget: { used: 4, limit: 60, unit: 'signed/h' }, spends_charge: true, last_act: { t_ms: min(8), words: 'began Refinery on 2-9022' } }),
      order('infuse', 'Infuse', 'industry', { state: 'holding', on: false, hold: { at_ms: min(118), by: 'YOU', scope: 'ids', was_on: true }, budget: { used: 0, limit: 4, unit: 'infuses/h' } }),
      order('sweep', 'Sweep', 'industry', { scope: 'all 14 → You', budget: { used: 2, limit: 120, unit: 'sends/h' }, last_act: { t_ms: min(64), words: 'sent 30g' } }),
      order('replicate', 'Replicate', 'industry', { scope: '14 of 20 ceiling', waits: 'room for 2', budget: { used: 0, limit: null, unit: 'births/h' } }),
      order('cluster_work', 'Contribute', 'industry', { scope: 'Orbital Hydro', budget: { used: 7, limit: 20, unit: 'proofs/h' } }),
      order('cluster_sign', 'Co-sign', 'industry', { state: 'holding', on: false, budget: { used: 0, limit: 30, unit: 'signs/h' } }),
      order('defend', 'Defend', 'military', { scope: '14 replicants', spends_charge: true, budget: { used: 0, limit: 20, unit: 'guards/h' } }),
      order('response', 'Response', 'military', { scope: '2-223 · auto', autonomy: 'auto', spends_charge: true, budget: { used: 0, limit: 12, unit: 'shots/h' } }),
      order('raid', 'Raid', 'military', { state: 'blocked', blocked_by: 'targets', blocked_detail: '400 targets · 353 too little ore · 47 under score 35', scope: '4 raiders · auto', autonomy: 'auto', spends_charge: true, budget: { used: 0, limit: 20, unit: 'acts/h' }, last_act: { t_ms: min(131), words: 'Vanta-002 left 2-8840' } }),
      order('patrol', 'Patrol', 'military', { spends_charge: true, budget: { used: 0, limit: 10, unit: 'raids/h' } }),
      order('rebuild_losses', 'Rebuild losses', 'military', { scope: 'Command Ships', spends_charge: true, budget: { used: 1, limit: 6, unit: 'builds/h' } }),
      order('delegation', 'Delegation', 'system', { scope: 'You + 14', budget: { used: 0, limit: 12, unit: 'grants/h' } }),
      order('damage_control', 'Damage control', 'system', { budget: { used: 0, limit: 4, unit: 'fixes/h' } }),
    ],
    limits: [{ id: 'harvest', limit: 40, used: 31 }, { id: 'build', limit: 60, used: 4 }, { id: 'raid', limit: 20, used: 0 }, { id: 'sweep', limit: null, used: 2 }],
    loops: {
      harvest: { enabled: true, refine: true, include_primary: false, auto_explore: false, difficulty_threshold: 8, interval_secs: 120 },
      build: { enabled: true, include_primary: false, complete_difficulty: 6, interval_secs: 180 },
      defend: { enabled: true, include_bait: true, include_raiders: false, interval_secs: 120 },
      response: { enabled: true, include_primary_shooters: false, autonomy: 'auto', max_shots_per_hour: 12, interval_secs: 30 },
      sweep: { enabled: true, include_bait: false, dry_run: false, interval_secs: 600, min_charge: 8, max_sends_per_scan: 20, min_send_alpha: 5, keep_reserve_alpha: 2 },
      delegation: { enabled: true, dry_run: false, interval_secs: 900, max_grants_per_scan: 4 },
      raid: { enabled: true, autonomy: 'auto', interval_secs: 120, posture: 'opportunist', min_ore: 100, min_score: 40, give_up_after_mins: 45, max_concurrent_raids: 2, target_cooldown_mins: 60,
        w_ore: 1, w_opening: 1, w_weakness: 0.5, w_grudge: 0.5, rivals_first: true, hunt_only: false, hunt_guilds: [], hunt_bots_only: true, hunt_skips_rest: false },
    },
    postures: [{ posture: 'cautious', min_ore: 300, min_score: 60, give_up_after_mins: 30 }, { posture: 'opportunist', min_ore: 100, min_score: 40, give_up_after_mins: 45 }, { posture: 'aggressive', min_ore: 25, min_score: 20, give_up_after_mins: 90 }],
    protect: true,
    revisions: [
      { rev: 12, at_ms: min(11), actor: 'YOU', order: 'Harvest', order_id: 'harvest', words: 'limit 30 → 40', changes: [{ path: 'mandate.max_tx_per_hour', from: 30, to: 40 }], undo: { rev: 12 } },
      { rev: 11, at_ms: min(33), actor: 'AGENT', order: 'Raid', order_id: 'raid', words: 'rivals first on', changes: [{ path: 'rivals_first', from: false, to: true }], undo: { rev: 11 } },
      { rev: 10, at_ms: min(118), actor: 'ORDER', order: 'Infuse', order_id: 'infuse', words: 'held · low alpha', changes: [] },
      { rev: 9, at_ms: min(1500), actor: 'YOU', order: 'Sweep', order_id: 'sweep', words: 'keep 5 → 2', changes: [{ path: 'keep_reserve_alpha', from: 5, to: 2 }], undoes: 7, redo: { rev: 9 } },
    ],
    profiles: [
      profile('productive', 'Productive — mines and refines', true, 6, caps(false), [{ target: 'planet', ambit: 'land', type_name: 'Ore Extractor', want: 1 }, { target: 'planet', ambit: 'land', type_name: 'Ore Refinery', want: 1 }, ship('space', 'Command Ship', 1)], calm),
      profile('raider', 'Raider — takes ore', true, 3, caps(true), [ship('space', 'Command Ship', 1), ship('space', 'Starfighter', 2), ship('air', 'Interceptor', 1), ship('land', 'Tank', 1)], loose),
      profile('bait', 'Decoy — mines and holds ore as a lure', true, 1, caps(false, { refines: false, sweeps_alpha: false }), [ship('space', 'Command Ship', 1)], calm),
      profile('night-raider', 'Night Raider', false, 0, caps(true), [ship('space', 'Command Ship', 1), ship('water', 'Submersible', 2)], loose),
    ],
    rows: [],
    replication: { queue: 3, replicants: 14, incubating: [{ index: 15, name: 'Vanta-183', snapshot: 'raider', started_ms: min(2) }], room: 2, max_per_round: 5, enabled: true, held: { n: 2, reason: 'energy' }, next_round_ms: 42000, last_round_ms: min(4), births_24h: 6, running: false,
      config: { ceiling: 20, max_per_round: 5, interval_secs: 300, min_share_mw: 4000000, enabled: true, dry_run: false, weights: {} } },
    raids: [
      { planet_id: '2-223', fleet_id: '9-88', status: 'ongoing', updated_ms: min(3), seized_ore: 0, defender: YOU, attacker: '1-88', our_side: 'defender', live: true, stale: false, shield: { planetary_shield: 620, block_start_raid: 2612400, defenses_secure: false } },
      { planet_id: '2-8851', fleet_id: '9-9002', status: 'ongoing', updated_ms: min(9), seized_ore: 0, defender: '1-4410', attacker: '1-9002', our_side: 'attacker', live: true, stale: false, shield: { planetary_shield: 550, block_start_raid: 2612300, defenses_secure: false } },
      { planet_id: '2-8840', fleet_id: '9-9002', status: 'raidSuccessful', updated_ms: min(131), seized_ore: 912, defender: '1-4409', attacker: '1-9002', our_side: 'attacker', live: false, stale: false },
      { planet_id: '2-7102', fleet_id: '9-9001', status: 'attackerDefeated', updated_ms: min(300), seized_ore: 0, defender: '1-5120', attacker: '1-9001', our_side: 'attacker', live: false, stale: false },
      { planet_id: '2-9019', fleet_id: '9-88', status: 'raidSuccessful', updated_ms: min(400), seized_ore: 212, defender: '1-9019', attacker: '1-88', our_side: 'defender', live: false, stale: false },
      { planet_id: '2-3000', fleet_id: '9-3000', status: 'ongoing', updated_ms: min(20), seized_ore: 0, defender: '1-3000', attacker: '1-3001', our_side: 'none', live: true, stale: false },
      // Past the answer's naming cap: finished days ago, sides never read.
      { planet_id: '2-6100', fleet_id: '9-6100', status: 'attackerDefeated', updated_ms: min(5650), seized_ore: 0, defender: null, attacker: null, our_side: 'none', live: false, stale: false },
      { planet_id: '2-6101', fleet_id: '9-6101', status: 'raidSuccessful', updated_ms: min(5700), seized_ore: 40, defender: null, attacker: null, our_side: 'none', live: false, stale: false },
    ],
    targets: [
      { player: '1-4409', name: 'Cinder Yard', planet: '2-8840', guild: '0-12', standing: 'rival', stored_ore: 912, shield: 400, defenders: 0, score: 81, window: { kind: 'destroyed', open: true, words: 'Command Ship destroyed' }, gate: { picked: true, blocked_by: null }, reach: { ambit: 'space', raiders: 4, of: 4 } },
      { player: '1-4410', name: 'Cinder Deep', planet: '2-8851', guild: '0-12', standing: 'rival', stored_ore: 640, shield: 550, defenders: 1, score: 66, window: { kind: 'cmd_offline', open: true, words: 'Command Ship offline' }, gate: { picked: true, blocked_by: null }, reach: { ambit: 'air', raiders: 2, of: 4 } },
      { player: '1-5120', name: 'Dockside', planet: '2-7102', guild: '0-7', standing: null, stored_ore: 377, shield: 330, defenders: 2, score: 31, window: { kind: 'closed', open: false, words: 'Command Ship online' }, gate: { picked: false, blocked_by: 'score 31 under 40' }, reach: { ambit: 'water', raiders: 0, of: 4 }, replicant: true },
    ],
    doctrine: [
      { v: 7, at_ms: min(33), by: 'AGENT', words: 'rivals first on', lines: ['Raid · rivals first: off → on'], current: true },
      { v: 6, at_ms: min(1500), by: 'YOU', words: 'posture cautious → opportunist', lines: ['Raid · posture: cautious → opportunist', 'Raid · ore at least: 300 → 100'], current: false },
    ],
    fleets: { '1-9002': { at: '2-8851', home: '2-9002' } },
    sweepJobs: 0,
  };
  // The roster: you, four raiders, eight productive, two bait. One row unread, one with no planet.
  const P = (i, role, x) => Object.assign({ index: i, player_id: '1-' + (9000 + i), name: 'Vanta-' + String(i).padStart(3, '0'), role, planet_id: '2-' + (9000 + i), fleet_id: '9-' + (9000 + i), alpha_ualpha: 4200000 + i * 100000, ore: 40 - (i % 7),
    load: role === 'raider' ? 3000 : 600, capacity: i === 17 ? 6000 : 0, structs_load: role === 'raider' ? 2000 : 400, charge: i % 9, last_action_block: 2612440 - (i % 9), fetched_at_ms: min(2), pfp_attrs: null, chain_name: 'Vanta-' + String(i).padStart(3, '0'),
    planet_ore: 900, mine_eta_s: null, refine_eta_s: null, err: null }, x || {});
  W.rows = [
    { index: null, player_id: YOU, name: 'You', role: 'primary', planet_id: '2-223', fleet_id: '9-194', alpha_ualpha: 2418000000, ore: 120, load: 140000, capacity: 166000, structs_load: 1000, charge: 12, last_action_block: 2612428, fetched_at_ms: min(1), pfp_attrs: null, chain_name: 'You', planet_ore: 0, mine_eta_s: null, refine_eta_s: null, err: null },
    P(1, 'raider', { charge: 9 }), P(2, 'raider', { charge: 3 }), P(3, 'raider', { charge: 1 }), P(17, 'raider', { charge: 6 }),
    P(18, 'productive', { mine_eta_s: 42 }), P(19, 'productive', { refine_eta_s: 151 }), P(20, 'productive', { mine_eta_s: 70 }), P(21, 'productive', { err: 'player 1-9021: read timed out' }),
    P(22, 'productive', { mine_eta_s: 0, refine_eta_s: 400 }), P(23, 'productive', { mine_eta_s: 182 }), P(44, 'productive', { refine_eta_s: 15, name: 'Gillian-Lindqvistson', chain_name: 'Gillian-Lindqvistson', pfp_attrs: '{"head":3,"neck":6,"body":10,"arms":12,"background":2}' }), P(45, 'productive', { planet_id: null }),
    P(160, 'bait', { load: 0, structs_load: 0 }), P(161, 'bait', { load: 0, structs_load: 0 }),
  ];
  W.assigned = {}; // player id → an explicitly assigned behaviour id
  W.catalog = [['Command Ship', 50000, 'fleet', ['space', 'air', 'land', 'water'], true], ['Starfighter', 60000, 'fleet', ['space']], ['Interceptor', 60000, 'fleet', ['air']], ['Tank', 75000, 'fleet', ['land']], ['Ore Extractor', 500000, 'planet', ['land', 'water'], true], ['Ore Refinery', 500000, 'planet', ['land', 'water'], true], ['Submersible', 125000, 'fleet', ['water']]];
  W.feed = null; // a => answer, or null for the sample lines below
  const behaviourOf = r => W.assigned[r.player_id] || r.role;
  const orderRow = id => W.orders.find(o => o.id === id);
  function status() {
    const counts = { running: 0, holding: 0, blocked: 0, held: 0, off: 0 };
    const word = o => (o.state === 'holding' ? (o.hold ? 'held' : 'off') : o.state);
    for (const o of W.orders) { counts[o.state]++; if (o.state === 'holding') counts[word(o)]++; }
    return { orders: clone(W.orders).map(o => Object.assign(o, { word: word(o) })), counts, rooms: {}, held: W.orders.filter(o => o.hold).map(o => o.id), signing: { queued: 3, gate_queued: 3, paused: false },
      last_hour: { from_ms: min(60), to_ms: NOW, rows: [{ id: 'harvest', name: 'Harvest', signed: 31, refused: 1, won: { words: '4 mines · 2 refines', alpha: 410 }, cost: { tx: 32 } }], total: { signed: 31, refused: 1 } } };
  }
  function hold(ids) {
    const held = [];
    for (const o of W.orders) if (ids.includes(o.id) && !o.hold) { o.hold = { at_ms: Date.now(), by: 'YOU', scope: 'ids', was_on: o.on }; o.state = 'holding'; o.on = false; held.push(o.id); }
    return { held, dropped_writes: held.length ? 2 : 0, dropped: [], resume_n: held.length, newly: held };
  }
  const struct = (id, type, ambit, hp, hp_max, state, owner) => ({ id, type, type_id: '1', slot: 0, owner, owner_name: owner, planet: '2-9017', location: 'fleet', ambit, hp, hp_observed: true, hp_max, state, charge: 3, per_shot: 2 });

  /* The same answers by name, for a sample that stands on this one (orders.js). */
  W.answers = {
    mcp_orders_status: () => status(),
    mcp_orders_hold: a => {
      if (a.scope === 'all') return hold(W.orders.map(o => o.id));
      if (a.scope === 'stand_down') return hold(W.orders.filter(o => o.spends_charge).map(o => o.id));
      const ids = Array.isArray(a.scope) ? a.scope : a.scope && a.scope.ids;
      if (!Array.isArray(ids) || !ids.length) throw new Error("hold: scope is 'stand_down', 'all' or {ids:[…]}");
      return hold(ids);
    },
    mcp_orders_resume: a => {
      const resumed = [];
      for (const o of W.orders) if (o.hold && (!a.ids || a.ids.includes(o.id))) { o.on = o.hold.was_on; o.state = 'running'; delete o.hold; resumed.push(o.id); }
      return { resumed, resume_n: 0 };
    },
    mcp_orders_history: a => ({ revisions: clone(W.revisions.filter(r => !a.order || r.order_id === a.order)).slice(0, a.limit || 50) }),
    mcp_orders_revert: a => {
      const r = W.revisions.find(x => x.rev === a.rev);
      if (!r || !r.undo) throw new Error('revision ' + a.rev + ' cannot be undone');
      const next = { rev: 13, at_ms: Date.now(), actor: 'YOU', order: r.order, order_id: r.order_id, words: 'undid ' + r.words, changes: r.changes.map(c => ({ path: c.path, from: c.to, to: c.from })), undoes: r.rev, redo: { rev: 13 } };
      delete r.undo; r.undone_by = 13; W.revisions.unshift(next);
      return clone(next);
    },
    mcp_orders_redo: a => {
      const r = W.revisions.find(x => x.rev === a.rev);
      if (!r || !r.redo) throw new Error('revision ' + a.rev + ' cannot be redone');
      const next = { rev: 14, at_ms: Date.now(), actor: 'YOU', order: r.order, order_id: r.order_id, words: 'redid', changes: r.changes.map(c => ({ path: c.path, from: c.to, to: c.from })), redoes: r.rev, undo: { rev: 14 } };
      delete r.redo; r.redone_by = 14; W.revisions.unshift(next);
      return clone(next);
    },
    mcp_roster: () => ({ rows: clone(W.rows).map(r => (W.assigned[r.player_id] ? Object.assign(r, { profile: W.assigned[r.player_id] }) : r)), refreshed_at_ms: min(2), refreshing: false, current_block: 2612440, read_at_ms: Date.now(), perception: null, native_stream_current: true, perception_refreshing: false }),
    mcp_profiles_get: () => {
      const assigned = {};
      for (const id of Object.values(W.assigned)) assigned[id] = (assigned[id] || 0) + 1;
      return { profiles: clone(W.profiles), assigned, assignments: W.rows.filter(r => r.index != null).map(r => ({ player_id: r.player_id, profile: W.assigned[r.player_id] || null, role: r.role })),
        targets: ['fleet', 'planet'], ambits: ['space', 'air', 'land', 'water'], slots_per_ambit: 4, schema: 2,
        catalog: W.catalog.map(([name, draw, target, ambits, one]) => ({ name, draw, max_health: 3, ambits, target, one_per_player: !!one })) };
    },
    mcp_config_bundle: () => ({ policies: {}, loops: Object.assign(clone(W.loops), { replicate: clone(W.replication.config) }), raid_postures: clone(W.postures), order_limits: clone(W.limits), doctrine: { posture: W.loops.raid.posture, pinned_target: null, autonomy: W.loops.raid.autonomy } }),
    mcp_config_set: a => {
      const p = a.payload || {};
      if (a.domain === 'order_limit') {
        const row = W.limits.find(r => r.id === p.order);
        if (!row) throw new Error('Order has no transaction limit');
        if (row.limit !== p.expected) throw new Error('Transaction limit changed. Refresh Orders.');
        row.limit = p.limit;
        const o = orderRow(p.order); if (o) o.budget.limit = p.limit;
        return { ok: true, order: p.order, limit: p.limit };
      }
      if (a.domain === 'loop' && p.loop === 'replicate') {
        if (p.config.enabled !== W.replication.config.enabled && orderRow('replicate').hold) throw new Error('Resume the held Replicate Order before changing its enabled setting.');
        W.replication.config = clone(p.config); W.replication.enabled = p.config.enabled;
        const o = orderRow('replicate'); o.on = p.config.enabled; o.state = p.config.enabled ? 'running' : 'holding';
        return { ok: true, summary: 'auto_replicate → ' + (p.config.enabled ? 'ON' : 'off') };
      }
      if (a.domain === 'loop') { W.loops[p.loop] = clone(p.config); return { ok: true }; }
      if (a.domain === 'replication_limits') {
        const c = W.replication.config;
        if (['ceiling', 'max_per_round', 'interval_secs', 'min_share_mw'].some(k => c[k] !== p.expected[k])) throw new Error('Replication limits changed. Refresh capacity and review again.');
        Object.assign(c, p.limits);
        return { ok: true, limits: clone(p.limits) };
      }
      if (a.domain === 'profile') {
        if (p.action === 'assign') {
          const row = W.rows.find(r => r.player_id === p.player);
          if (!row) throw new Error('no such player ' + p.player);
          W.assigned[p.player] = p.id;
          return { ok: true, activity: null };
        }
        if (p.action === 'save') {
          const d = p.profile, old = W.profiles.find(x => x.id === d.id);
          if (old && old.builtin) throw new Error('built-in profiles are read-only');
          const next = Object.assign(old || { builtin: false, replication_weight: 0, preview: { verdict: 'ok' }, temperament_label: 'Loose' }, { document: clone(d), id: d.id, label: d.label, capabilities: d.capabilities, loadout: d.loadout, defence: d.defence, temperament: d.temperament, limits: d.limits });
          if (!old) W.profiles.push(next);
          return { ok: true };
        }
        if (p.action === 'weight') { W.profiles.find(x => x.id === p.id).replication_weight = p.weight; return { ok: true }; }
        if (p.action === 'delete') {
          const old = W.profiles.find(x => x.id === p.id);
          if (!old) throw new Error("no profile '" + p.id + "'");
          if (old.builtin) throw new Error("'" + p.id + "' is a built-in profile and cannot be deleted");
          W.profiles = W.profiles.filter(x => x !== old);
          return { ok: true, summary: "profile '" + p.id + "' deleted" };
        }
      }
      throw new Error('No sample write for ' + a.domain);
    },
    mcp_feed_lines: a => {
      if (W.feed) { const r = W.feed(a); if (r) return r; }
      if (a.actor === 'ORDER Harvest') return { lines: [{ id: 'h1', t_ms: min(1), actor: 'ORDER', order: 'Harvest', severity: 'info', words: '· Vanta-018 refined ore on 2-9018', lines: [{ id: 'h1a', t_ms: min(2), actor: 'ORDER', order: 'Harvest', severity: 'info', words: '· Vanta-020 began mine on 2-9020' }] }] };
      if (a.subject && a.subject.id === '1-9017') return { lines: [{ id: 'a1', t_ms: min(5), actor: 'ORDER', order: 'Raid', severity: 'notice', words: "raider 1-9017 dispatched to 2-8840 (1-4409) — 273 ore, stopped at 'ore' → bait" }, { id: 'a2', t_ms: min(12), actor: 'THEM', severity: 'important', words: 'Command Ship destroyed by Kestrel.' }] };
      return { lines: [] };
    },
    mcp_war_targets: a => {
      const f = typeof a.filter === 'string' ? a.filter : 'all';
      const rows = W.targets.filter(r => (f === 'picked' ? r.gate.picked : f === 'open' ? r.window.open : true));
      const size = a.page_size || 50, page = Math.min(a.page || 0, Math.max(0, Math.ceil(rows.length / size) - 1));
      return { rows: clone(rows.slice(page * size, page * size + size)), total: rows.length, page, page_size: size, pages: Math.max(1, Math.ceil(rows.length / size)), sort: a.sort || 'net',
        counts: { raidable: W.targets.length, picked: W.targets.filter(r => r.gate.picked).length, window_open: W.targets.filter(r => r.window.open).length, rivals: 2 },
        protected_not_listed: 0, rivals_first: W.loops.raid.rivals_first, min_score: 40, min_ore: 100, at_block: 2612440, scanned_at_ms: min(2), gaps: [{ key: 'odds', why: 'lands first n of 20, Expected ore, Loss and Net come from SimRaid runs (pass them back as sims)' }] };
    },
    /* R4 (r4_reads.rs): what each target's online weapons reach of our lead's fleet; a planet not read is null. */
    mcp_hits_us: a => {
      const HITS = { '2-8840': { hits: 0, by_ambit: {}, by_type: [], cannons: 0 }, '2-8851': { hits: 1, by_ambit: { air: 1 }, by_type: [{ type: 'Starfighter', n: 1 }], cannons: 0 },
        '2-7102': { hits: 2, by_ambit: { water: 2, land: 1 }, by_type: [{ type: 'Submersible', n: 1 }, { type: 'Battleship', n: 1 }], cannons: 1 } };
      return { lead: a.lead, lead_fleet: '9-' + String(a.lead).slice(2), lead_ambits: ['space', 'land', 'water'], height: 2612440, age_ms: 900,
        rows: (a.planets || []).map(p => HITS[p] ? Object.assign({ planet: p, owner: '1-4409', read: true, fleet_home: true }, HITS[p]) : { planet: p, owner: null, read: false, fleet_home: false, hits: null, by_ambit: {}, by_type: [], cannons: null }) };
    },
    /* R4: the raid race (r4_reads.rs race_reading), the planned lead's from arrival. */
    mcp_raid_race: a => ({ planet_id: a.planetId, status: a.raiderId ? 'arriving' : 'armed', raider: a.raiderId ? { player_id: a.raiderId, fleet_id: '9-' + String(a.raiderId).slice(2), ours: true } : { player_id: '1-88', fleet_id: '9-88', ours: false },
      owner: '1-4409', shield: 400, block_start_raid: a.raiderId ? 0 : 2612400, height: 2612440, age_blocks: a.raiderId ? null : 40, difficulty_now: a.raiderId ? null : 9, proof_bits: a.raiderId ? null : 36,
      our_rate_hps: 1.2e9, their_rate_hps: a.raiderId ? 1.2e9 : null, est_seconds_at_their_rate: a.raiderId ? 64 : null, est_range_at_their_rate: a.raiderId ? [40, 90] : null,
      est_seconds_at_our_rate: 64, est_range_at_our_rate: [40, 90], answer_window_seconds: a.raiderId ? 240 : 40, answer_basis: a.raiderId ? 'their_rate' : 'our_rate', blocks_left: a.raiderId ? 46 : 8, secs_per_block: 5.28, read_at_ms: Date.now() }),
    /* R4: who guards whom across the roster (r4_reads.rs guard_web). */
    mcp_guard_web: () => ({ players: 4, team: 4, edges_total: 31, height: 2612440, age_ms: 1200,
      edges: [{ guard: '5-2', guard_owner: '1-194', guard_type: 'Starfighter', guard_ambit: 'space', guard_online: true, ward: '5-1', ward_owner: '1-194', ward_type: 'Command Ship', ward_ambit: 'space', role: 'block' }],
      unguarded: [{ struct: '5-4', owner: '1-194', type: 'Ore Extractor', ambit: 'land', location_type: 'planet' }],
      totals: { guards: 31, block: 12, counter: 19, unguarded: 6, unguarded_by_ambit: { space: 0, air: 2, land: 1, water: 3 } } }),
    mcp_war_bundle: () => ({ lists: { grudges: [], priority_guilds: [], allies: [], allied: [], partners: [], rival_guilds: [], yours: ['0-1'], protected_players: [] }, targets: [],
      expeditions: [{ raider_player: '1-9002', raider_index: 2, fleet_id: '9-9002', home_planet: '2-9002', target_planet: '2-8851', target_player: '1-4410', started_ms: min(9), hashing: true, siege_shots: 0, idle_rounds: 0, cmd_moves: 0, hunt: false, kills: 0, last_alive: [], returning: null, left_home: true, note: '' }],
      incidents: [], shot_budget: { used: 0, cap: 12 }, response: clone(W.loops.response), raid: clone(W.loops.raid), postures: ['cautious', 'opportunist', 'aggressive'] }),
    mcp_raids: () => ({ raids: clone(W.raids), live: 3, ours: 5, finished: 3, spectators: {}, unidentified: W.raids.filter(r => !r.attacker && !r.defender).length, height: 2612440, stale_after_ms: 3600000, fetched_at_ms: Date.now() }),
    mcp_raid_state: a => {
      const planet = a.planetId || (a.fleetId === '9-9002' ? '2-8851' : null);
      if (planet !== '2-223' && planet !== '2-8851') return { snapshot: null, reason: 'no state for ' + (a.planetId || a.fleetId) };
      const mine = planet === '2-223';
      /* (F) the reading the defender's acts are drawn from (spectator.rs): types with draw (watts) and charges, the Command Ship offline, the owner over. */
      const T_ = (type_name, category, x) => Object.assign({ type_name, class_name: type_name, class_abbreviation: type_name, category, build_draw: 0, build_charge: 1, activate_charge: 2, defend_change_charge: 1, counter_attack: 0 }, x || {});
      const types = { 1: T_('Command Ship', 'fleet', { build_draw: 50, counter_attack: 2 }), 5: T_('Starfighter', 'fleet', { counter_attack: 1 }), 11: T_('Tank', 'fleet'), 3: T_('Battleship', 'fleet'), 14: T_('Ore Extractor', 'planet', { build_draw: 2600000 }), 15: T_('Ore Refinery', 'planet', { build_draw: 2400000 }) };
      const st = (id, type_id, type_name, side, x) => Object.assign({ id, type_id, type_name, category: 'fleet', ambit: 'space', slot: 0, health: 3, max_health: 3, destroyed: false, built: true, online: true, side, is_command: false, protects: null, defending: false, owner: side === 'defender' ? (mine ? YOU : '1-4410') : (mine ? '1-88' : '1-9002') }, x || {});
      return { generation: 1, snapshot: { planet_id: planet, owner: mine ? YOU : '1-4410', owner_name: mine ? 'You' : 'Cinder Deep', planetary_shield: mine ? 620 : 550, raid_status: 'ongoing', fleets: [], slots: {}, stored_ore: mine ? 120 : 640, struct_types: types,
        owner_energy: mine ? '170.2M/166M' : '41M/80M', owner_overloaded: mine, owner_charge: 3, height: 2612440, block_start_raid: 2612400,
        structs: [st('5-1', 1, 'Command Ship', 'defender', { is_command: true, online: !mine }), st('5-2', 5, 'Starfighter', 'defender'), st('5-3', 11, 'Tank', 'defender', { destroyed: true, health: 0, online: false }),
          st('5-4', 14, 'Ore Extractor', 'defender', { category: 'planet', ambit: 'land', online: !(mine && SHED_OFF.has('5-4')) }), st('5-5', 15, 'Ore Refinery', 'defender', { category: 'planet', ambit: 'land', online: !(mine && SHED_OFF.has('5-5')) }), st('5-9', 3, 'Battleship', 'attacker')] }, catalog: [] };
    },
    mcp_raid_view_open: a => ({ ok: true, label: 'raidview-' + (a.planetId || a.fleetId) }),
    mcp_ticket_preview: a => {
      if (a.act === 'raid') {
        /* The plan's own rows (war.rs plan_raid): Lead, Window, Proof, Home, Prize. */
        const lead = W.rows.find(r => r.player_id === a.args.raider) || {};
        const out = { act: 'raid', planet: a.args.planet, raider: a.args.raider, fleet: '9-' + String(a.args.raider).slice(2), plan: { label: 'Raid ' + a.args.planet },
          effect: [{ label: 'Lead', value: (lead.name || a.args.raider) + ' · online · charge 5 of 5' }, { label: 'Window', value: 'destroyed · until rebuilt' },
            { label: 'Proof', value: '~1.2 G/s · done ~4–11 blocks after the send · 20–60 s · shield 400' }, { label: 'Home', value: (lead.planet_id || '—') + ' open while ' + (lead.fleet_id || '—') + ' is away · ' + (lead.ore || 0) + ' ore at risk' },
            { label: 'Prize', value: '912 ore if it lands' }], signs: [['move', 1], ['raid proof', 1]], signs_words: 'move 1 · raid proof 1 · 2 signatures', signatures: 2, signs_as: { id: a.args.raider }, gaps: [], built_at_block: 2612440 };
        if (a.args.planet === '2-7102') out.refusal = { words: 'Raid 2-7102 not sent · no raider reaches water', code: 'no_reach' };
        /* F11: a lead whose fleet is away moves from where it is; leaving a raid it heads ends that raid (war.rs plan_raid). */
        out.from = lead.planet_id || null; out.home = lead.planet_id || ''; out.at_home = true; out.leaves_raid_at = null;
        if (a.args.raider === '1-9002') {
          Object.assign(out, { from: '2-7001', at_home: false, leaves_raid_at: '2-7001' });
          out.effect.splice(1, 0, { label: 'Leaves', value: out.fleet + ' moves from 2-7001, not from home' }, { label: 'Ends', value: 'its raid on 2-7001 · leaving ends it as retreated', warn: true });
        }
        return out;
      }
      if (a.act === 'raid_call_off') {
        if (a.args.fleet !== '9-9002') return { act: 'raid_call_off', refusal: { words: 'No raid to call off for ' + a.args.fleet, code: 'no_raid' } };
        return { act: 'raid_call_off', fleet: '9-9002', planet: '2-8851', effect: [{ label: 'Returns to', value: '2-9002' }, { label: 'Proof', value: 'abandoned', warn: true }], signs: [{ msg: 'fleet_move', count: 1 }], signs_words: '1 fleet move', signatures: 1, signs_as: { id: '1-9002' }, built_at_block: 2612440 };
      }
      throw new Error('No sample preview for ' + a.act);
    },
    mcp_ticket_sign: a => {
      if (a.act === 'raid') { W.raids.unshift({ planet_id: a.args.planet, fleet_id: '9-' + String(a.args.raider).slice(2), status: 'initiated', updated_ms: Date.now(), seized_ore: 0, defender: null, attacker: a.args.raider, our_side: 'attacker', live: true, stale: false }); return { ok: true, key: 'raid:' + a.args.planet, result: { words: 'Raid on ' + a.args.planet + ' sent' }, steps: [{ msg: 'fleet_move', done: true }] }; }
      if (a.act === 'raid_call_off') { W.raids = W.raids.filter(r => !(r.fleet_id === a.args.fleet && r.live)); return { ok: true, key: 'call_off:' + a.args.fleet, result: { words: 'Fleet ' + a.args.fleet + ' returning home' } }; }
      throw new Error('No sample sign for ' + a.act);
    },
    /* R: signers — one preview, one sign (chain_acts.rs). */
    mcp_chain_act_preview: a => ({ ok: true, act: a.act, title: 'Power off several', verb: 'POWER OFF ' + ((a.args.struct_ids || []).length), tone: 'destructive', rows: [['SIGNS AS', 'You · 1-194']], problems: [], warnings: [], signs_as: null, messages: [], review_key: 'a'.repeat(64) }),
    /* A power-off that lands: the planet's next reading has those structs offline (the RESPOND card moves on a step). */
    mcp_chain_act_sign: a => { if (a.act === 'struct_power_off') for (const id of (a.args && a.args.struct_ids) || []) SHED_OFF.add(id); return { ok: true, act: a.act, tx: 'ABC', signed_as: '1-194' }; },
    mcp_struct_act: a => '[primary] ' + a.action + ' submitted — tx ABCDEF',
    mcp_protect: () => ({ protect_own: W.protect, words: W.protect ? 'Protect on' : 'Protect off' }),
    mcp_protect_set: a => { W.protect = a.protect_own; return { protect_own: W.protect, words: '' }; },
    mcp_doctrine: () => ({ private: true, guild_names: {}, version: clone(W.doctrine[0]), window: '14d', from_ms: min(20160), counts: {}, settings: { raid: clone(W.loops.raid), defend: clone(W.loops.defend), response: clone(W.loops.response) },
      patrol_held: false, patrol_stash: null, protect: { protect_own: W.protect }, picks: { next: [], stopped: [] }, captains: {}, lists: {} }),
    mcp_doctrine_versions: () => ({ versions: clone(W.doctrine), protect: { protect_own: W.protect }, private: true, block_secs: 6 }),
    mcp_doctrine_restore: a => {
      const from = W.doctrine.find(v => v.v === a.v);
      if (!from) throw new Error('no version ' + a.v);
      W.doctrine.forEach(v => { v.current = false; });
      const next = { v: W.doctrine[0].v + 1, at_ms: Date.now(), by: 'YOU', words: 'restored version ' + a.v, lines: [], restores: a.v, current: true };
      W.doctrine.unshift(next);
      return clone(next);
    },
    mcp_armada_structs: a => {
      const g = a.filter && a.filter.hull_group, owners = (g && g.owners) || [];
      const all = [struct('5-21', 'Command Ship', 'space', 0, 6, 'destroyed', '1-9017'), struct('5-12', 'Starfighter', 'space', 2, 3, 'online', '1-9017'), struct('5-8', 'Interceptor', 'air', 3, 3, 'online', '1-9017'),
        struct('5-15', 'Tank', 'land', 3, 4, 'offline', '1-9017'), struct('5-30', 'Command Ship', 'space', 0, 6, 'destroyed', '1-9003'),
        struct('5-40', 'Ore Extractor', 'land', 3, 3, 'online', '1-9018'), struct('5-41', 'Planetary Defense Cannon', 'water', 2, 3, 'online', '1-9019')]
        /* A replicant with more structs than one page of the answer holds (the reviewer's 1-271 had 25). */
        .concat((W.manyStructs || []).map((t, i) => struct('5-' + (500 + i), t, i % 2 ? 'air' : 'space', i === 27 ? 1 : 3, 3, 'online', '1-9001')));
      /* view "owners": the roster's per-replicant totals (armada.rs owner_totals). */
      if (g.view === 'owners') {
        if (W.noOwnerTotals) return { rows: [], total: 0, page: 0, page_size: 1, pages: 1, sort: 'hp_share', at_block: 2612440 };
        const by = new Map();
        for (const s of all.filter(x => owners.includes(x.owner))) {
          const t = by.get(s.owner) || { owner: s.owner, structs: 0, damaged: 0, destroyed: 0, hp: 0, hp_max: 0 };
          t.structs++;
          if (s.state === 'destroyed') t.destroyed++; else { if (s.hp < s.hp_max) t.damaged++; t.hp += s.hp; t.hp_max += s.hp_max; }
          by.set(s.owner, t);
        }
        return { owners: [...by.values()], at_block: 2612440 };
      }
      let rows = all.filter(s => owners.includes(s.owner) && (g.view !== 'command_ships' || s.type === 'Command Ship'));
      const conditions = { damaged: 0, full: 0, destroyed: 0, building: 0, unknown: 0 };
      const bucket = s => (s.state === 'destroyed' ? 'destroyed' : s.hp < s.hp_max ? 'damaged' : 'full');
      for (const s of rows) conditions[bucket(s)]++;
      if (g.condition !== 'all') rows = rows.filter(s => bucket(s) === g.condition);
      const size = Math.max(1, Math.min(500, a.page_size || 100)), pages = Math.max(1, Math.ceil(rows.length / size)), page = Math.min(a.page || 0, pages - 1);
      return { rows: rows.slice(page * size, page * size + size), total: rows.length, page, page_size: size, pages, sort: a.sort || 'hp_share', at_block: 2612440, conditions };
    },
    mcp_mass_action: a => {
      const r = a.request;
      if (r.action !== 'sweep_alpha') throw new Error("unknown mass action '" + r.action + "'");
      const entries = W.rows.filter(x => x.index != null && x.role !== 'bait' && !x.err && x.charge >= 8).map(x => ({ player_id: x.player_id, index: x.index, name: x.name, amount_ualpha: String(x.alpha_ualpha - 2000000), alpha_before: x.alpha_ualpha / 1e6 }));
      if (r.mode === 'dry_run') return { mode: 'dry_run', entries, respect_behaviour: false, total_alpha: entries.reduce((n, e) => n + Number(e.amount_ualpha) / 1e6, 0), skipped: [{ player_id: '1-9021', name: 'Vanta-021', reason: 'stale row (last read failed)' }], to_owner_id: YOU, roster_age_ms: 120000, note: "sending resets each sender's charge" };
      if (!Array.isArray(r.plan) || !r.plan.length) throw new Error('execute requires the dry-run plan');
      W.sweepJobs++;
      return { job_id: 'sweep-' + W.sweepJobs, accepted: r.plan.length, skipped_stale: 0, skipped_players: [] };
    },
    terminal_replication: () => {
      const c = W.replication, n = id => W.rows.filter(r => r.index != null && behaviourOf(r) === id).length;
      return Object.assign(clone(c), { queue_instance: 'q', queue_reading: 1, last_request: c.last_request || null, order_held: !!orderRow('replicate').hold, room_now: 2, room_reason: 'energy',
        energy: Object.assign({ connection_capacity_mw: 5000000, substation_id: '4-7', connection_max_mw: 6000000, connection_count: 15, queue: c.queue, after_queue_mw: 4200000, min_share_mw: c.config.min_share_mw, floor_mw: c.config.min_share_mw, floor_basis: 'floor', over_floor: 0, supportable_more: 2 }, W.energy || {}),
        hashing: { cpu_1m: 0.4, pending: 3, workers: 4, running: 2, max_concurrent: 4, saturated: false }, rates: {},
        snapshots: W.profiles.map(p => ({ id: p.id, weight: p.replication_weight, n: n(p.id) })) });
    },
    mcp_queue_replication: a => {
      const r = a.request;
      if (!(r.count >= 1 && r.count <= 50)) throw new Error('Choose 1 to 50 births and review the request again.');
      if (r.operator !== YOU) throw new Error('The acting player changed. Reopen replication.');
      if (orderRow('replicate').hold) throw new Error('The Replicate Order is held. Resume it before adding births.');
      W.replication.queue += r.count;
      return { accepted: clone(r) };
    },
    mcp_behaviour_preview: a => {
      if (!W.profiles.some(p => p.id === a.behaviour)) throw new Error("no behaviour '" + a.behaviour + "'");
      return { effect: [{ label: 'Raiders', value: '4 → ' + (4 + (a.ids || []).length) }, { label: 'Ore a day', value: '−' + 70 * (a.ids || []).length }, { label: 'Needs', value: (a.ids || []).length + ' Command Ships' }], players: (a.ids || []).length, to: { id: a.behaviour, name: a.behaviour }, window_h: 24, gaps: [] };
    },
    mcp_player_detail: a => {
      const row = W.rows.find(r => r.player_id === a.player);
      if (!row) throw new Error('no such player ' + a.player);
      return { player_id: a.player, name: row.name, role: row.role, index: row.index, struct_count: 4, struct_ids: [], structs_available: true, structs_error: null,
        entity: { Player: { id: a.player, name: row.name, fleetId: row.fleet_id, planetId: row.planet_id, guildId: '0-1', substationId: a.player === '1-9003' ? '4-9' : '4-7' }, gridAttributes: { capacity: '0', load: '0', structsLoad: String(row.structs_load) } } };
    },
    terminal_fleet_where: a => {
      const row = W.rows.find(r => r.player_id === a.player);
      if (!row) throw new Error(a.player + ': not in the snapshot');
      const f = W.fleets[a.player] || { at: row.planet_id, home: row.planet_id };
      return { player: a.player, is_primary: row.role === 'primary', locally_held: true, fleet_id: row.fleet_id, at: f.at, height: 2612440, home: f.home, away: false };
    },
    /* matrix_refs: at most eight ids a call; a player's card is titled by its name with its guild's tag in the
       subtitle, a guild's by its name; an id the directory does not know has no card. */
    matrix_refs: a => {
      if ((a.ids || []).length > 8) throw new Error('matrix_refs takes at most 8 ids');
      const P = { '1-4409': ['Cinder Yard', 'CW'], '1-4410': ['Cinder Deep', 'CW'], '1-88': ['Kestrel', 'KST'], '1-5120': ['Dockside', ''] }, G = { '0-12': ['Cinder Works', 'CW'], '0-7': ['Tidewater', 'TW'], '0-1': ['Orbital Hydro', 'OH'] };
      return { refs: (a.ids || []).map(id => (P[id] ? { id, kind: 'player', icon: 'icon-member', title: P[id][0], subtitle: (P[id][1] ? '[' + P[id][1] + '] ' : '') + 'PID #' + id, rows: [], actions: [] }
        : G[id] ? { id, kind: 'guild', icon: 'icon-guild', title: G[id][0], subtitle: '[' + G[id][1] + '] ' + id, rows: [], actions: [] } : null)).filter(Boolean) };
    },
    terminal_player_explore: a => 'Explore submitted for ' + a.player + ' · tx ABCDEF',
    terminal_fleet_move: a => { W.fleets[a.player] = { at: a.destination, home: a.destination }; return { ok: true, words: 'Fleet moved to ' + a.destination }; },
  };
  Object.assign(window.__FIX__, W.answers);

  /* The shapes of the live account (review 3, 2026-12-14), laid over the sample world: the longest real values a
     layout has to hold. Twenty-two struct types with their real names; callsigns like LORRAINE-HAMILTON; planets
     with no name of their own (they are "<OWNER>'S PLANET"); a behaviour of your own whose readiness is the longest
     the app writes; founders, who hold no behaviour; raids and targets against players the cards do not know; order
     logs as the loops write them (bare ids, lower case). Tests call it after boot and open the screen again; the
     browser harness applies it with ?live in the address. */
  window.__ARMADA_LIVE__ = function () {
    W.catalog = [['Command Ship', 50000, 'fleet', ['space', 'air', 'land', 'water'], true], ['Battleship', 135000, 'fleet', ['space']], ['Starfighter', 60000, 'fleet', ['space']], ['Frigate', 75000, 'fleet', ['space']],
      ['Pursuit Fighter', 60000, 'fleet', ['air']], ['Stealth Bomber', 125000, 'fleet', ['air']], ['High Altitude Interceptor', 125000, 'fleet', ['air']], ['Mobile Artillery', 75000, 'fleet', ['land']], ['Tank', 75000, 'fleet', ['land']],
      ['SAM Launcher', 75000, 'fleet', ['land']], ['Cruiser', 110000, 'fleet', ['water']], ['Destroyer', 100000, 'fleet', ['water']], ['Submersible', 125000, 'fleet', ['water']],
      ['Ore Extractor', 500000, 'planet', ['land', 'water'], true], ['Ore Refinery', 500000, 'planet', ['land', 'water'], true], ['Orbital Shield Generator', 200000, 'planet', ['space']], ['Jamming Satellite', 600000, 'planet', ['space']],
      ['Ore Bunker', 200000, 'planet', ['land']], ['Planetary Defense Cannon', 600000, 'planet', ['land', 'water']], ['Field Generator', 100000, 'planet', ['land']], ['Continental Power Plant', 100000, 'planet', ['land']], ['World Engine', 100000, 'planet', ['land']]];
    const lean = profile('droidsh-lean-v1', 'Lean Factory', false, 1, caps(false), [{ target: 'planet', ambit: 'land', type_name: 'Ore Extractor', want: 1 }, { target: 'planet', ambit: 'land', type_name: 'Ore Refinery', want: 1 },
      { target: 'planet', ambit: 'water', type_name: 'Planetary Defense Cannon', want: 1 }, { target: 'planet', ambit: 'space', type_name: 'Orbital Shield Generator', want: 1 }, ship('space', 'Command Ship', 1), ship('air', 'High Altitude Interceptor', 1), ship('air', 'Stealth Bomber', 2)], loose);
    lean.preview = { verdict: 'blind', blind: ['water', 'land', 'air', 'space'], covered_after: 0, steps: [], builds: [], unknown_types: [] };
    const vulture = profile('carrion', 'Vulture — picks over what raids leave', true, 1, caps(true), [ship('space', 'Command Ship', 1), ship('air', 'High Altitude Interceptor', 2)], loose);
    W.profiles = W.profiles.filter(p => p.id !== 'night-raider' && p.id !== lean.id && p.id !== vulture.id).concat([vulture, lean]);
    const NAMES = { 1: 'Graham-Edwards', 2: 'Nadine-Fairbairn', 3: 'Trevor-Allen', 17: 'Cheryl-Ashworth', 18: 'Beverly-Mwangi', 19: 'Lorraine-Hamilton', 20: 'Kathy-Virtanen', 22: 'Beverly-Virtanen', 23: 'Marilyn-Fenwick' };
    const owners = window.__PLANET_OWNERS__ || (window.__PLANET_OWNERS__ = {});
    W.rows = W.rows.filter(r => r.role !== 'founder');
    for (const r of W.rows) {
      if (r.index != null && NAMES[r.index]) { r.name = NAMES[r.index]; r.chain_name = NAMES[r.index]; }
      if (r.planet_id && r.role !== 'primary') owners[r.planet_id] = { id: r.player_id, name: r.name };
    }
    /* You, on a planet with no name of its own. */
    const me = W.rows.find(r => r.role === 'primary'); me.name = 'Marklifer'; me.planet_id = '2-22300'; owners['2-22300'] = { id: YOU, name: 'Marklifer' };
    /* Fourteen founders: no planet, no behaviour of the list. One replicant on your own behaviour. */
    for (let i = 0; i < 14; i++) W.rows.push(P(200 + i, 'founder', { name: 'Founder-' + (i + 1), chain_name: 'Founder-' + (i + 1), planet_id: null, fleet_id: null, load: 25000, structs_load: 0, ore: 0, alpha_ualpha: 0 }));
    W.assigned['1-9023'] = 'droidsh-lean-v1';
    /* Every replicant draws more than the 4.0 KW floor, as on the live station. */
    for (const r of W.rows) if (r.index != null && r.role !== 'founder') { r.load = 25000; r.structs_load = r.role === 'raider' ? 6085000 : 4610000; }
    W.replication.replicants = W.rows.filter(r => r.index != null).length;
    W.replication.last_request = { request_id: 'r1', count: 5, operator: YOU, dry_run: false };
    W.energy = { connection_capacity_mw: 7361119, substation_id: '4-1', connection_max_mw: 0, connection_count: 5088, floor_mw: 6110000, floor_basis: 'heaviest', over_floor: 2999, supportable_more: 1041 };
    /* Two caps on one Order: the loop's own and the signing limit (which is not set). */
    Object.assign(orderRow('cluster_sign'), { state: 'running', on: true, budget: { used: 0, limit: 240, unit: 'signs/h' } });
    Object.assign(orderRow('response'), { budget: { used: 0, limit: 524, unit: 'shots/h' } });
    Object.assign(orderRow('defend'), { scope: '3034 replicants', budget: { used: 669, limit: null, unit: 'guards/h' }, last_act: { t_ms: min(3), words: '1-9017: set 5-50753 → 5-50834 (additional counter mass)' } });
    Object.assign(orderRow('harvest'), { state: 'holding', on: false, scope: '3048 replicants' });
    W.limits = [{ id: 'harvest', limit: 40, used: 31 }, { id: 'build', limit: 60, used: 4 }, { id: 'raid', limit: 20, used: 0 }, { id: 'sweep', limit: null, used: 2 }, { id: 'cluster_sign', limit: null, used: 0 }, { id: 'response', limit: null, used: 0 }, { id: 'defend', limit: null, used: 669 }];
    W.protect = false;
    /* Raids against players the cards do not know: the raided planet's own record names its owner. */
    owners['2-111085'] = { id: '1-303', name: 'Trendy' }; owners['2-95396'] = { id: '1-15129', name: 'Kilgore-Crabla' }; owners['2-120'] = { id: '1-159', name: 'Sergeant-Longname-Of-The-Guild' };
    const day = n => min(1440 * n);
    W.raids = W.raids.filter(r => !DONE.includes(r.status)).slice(0, 0).concat([
      { planet_id: '2-111085', fleet_id: '9-9001', status: 'attackerRetreated', updated_ms: day(2), seized_ore: 0, defender: '1-303', attacker: '1-9001', our_side: 'attacker', live: false, stale: false },
      { planet_id: '2-9019', fleet_id: '9-88', status: 'raidSuccessful', updated_ms: day(2.2), seized_ore: 273, defender: '1-9019', attacker: '1-14720', our_side: 'defender', live: false, stale: false },
      { planet_id: '2-95905', fleet_id: '9-9002', status: 'raidSuccessful', updated_ms: day(2.5), seized_ore: 273, defender: '1-303', attacker: '1-9002', our_side: 'attacker', live: false, stale: false },
    ], Array.from({ length: 33 }, (_, i) => ({ planet_id: '2-' + (70000 + i), fleet_id: '9-9003', status: i % 3 ? 'attackerDefeated' : 'demilitarized', updated_ms: day(3 + i / 4), seized_ore: 0, defender: '1-' + (15000 + i), attacker: '1-9003', our_side: 'attacker', live: false, stale: false })));
    const gated = (i, x) => Object.assign({ player: '1-' + (16000 + i), name: '', planet: '2-' + (59445 + i), guild: '0-12', standing: null, stored_ore: i % 2, shield: 225, defenders: 0, score: 30, window: { kind: 'destroyed', open: true, words: 'Command Ship destroyed' }, gate: { picked: false, blocked_by: 'ore ' + (i % 2) + ' · min 2' }, reach: { ambit: 'space', raiders: 4, of: 4 } }, x || {});
    W.targets = [gated(1, { player: '1-15129', planet: '2-95396' }), gated(2, { player: '1-159', planet: '2-120', guild: '0-1' })].concat(Array.from({ length: 66 }, (_, i) => gated(10 + i)));
    /* Order logs as the loops write them. */
    const names = { '1-9017': { name: 'Cheryl-Ashworth' }, '5-50753': { type: 'Tank', owner: '1-9017', owner_name: 'Cheryl-Ashworth' }, '5-50834': { type: 'Tank', owner: '1-9017', owner_name: 'Cheryl-Ashworth' }, '1-9001': { name: 'Graham-Edwards' }, '2-111085': { owner: '1-303', owner_name: 'Trendy' } };
    W.feed = a => {
      const mk = (order, n, words) => Array.from({ length: n }, (_, i) => ({ id: order + i + (a.until_ms ? 'o' : ''), t_ms: (a.until_ms || NOW) - (i + 1) * 61000, actor: 'ORDER', order, severity: 'info', words: typeof words === 'function' ? words(i) : words }));
      if (a.actor === 'ORDER Defend') return { lines: mk('Defend', 100, i => '1-9017: set 5-50753 → 5-' + (50834 + i) + ' (additional counter mass)'), names };
      if (a.actor === 'ORDER Raid') return { lines: mk('Raid', 3, i => ['1-9001 recalled from 2-111085', 'raider 1-9001 dispatched to 2-111085 (1-303) — 273 ore', 'scan: 400 targets, 0 picked'][i]), names };
      if (a.actor === 'ORDER Harvest') return { lines: [{ id: 'h9', t_ms: min(4300), actor: 'ORDER', order: 'Harvest', severity: 'info', words: 'started 353 mine/refine tasks' }], names: {} };
      if (a.subject && a.subject.id === '1-9018') return { lines: [3, 3.2, 3.4].map((m, i) => ({ id: 'p' + i, t_ms: min(4300) - i * 1000, actor: 'YOU', severity: 'info', words: '1-9018 to profile bait' })), names: { '1-9018': { name: 'Beverly-Mwangi' } } };
      return null;
    };
  };
  if (/[?&]live\b/.test(location.search)) window.__ARMADA_LIVE__();
})();
