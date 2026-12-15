/* Sample data for the Work room: the proof queue, the Cluster, the hash engine.
 * Shapes follow src-tauri: mcp_work (board_pages.rs), crew_links / crew_list (mcp/crew.rs),
 * crew_work_config (crew_work.rs), crew_submit_config (crew_submit.rs), crew_ledger (crew_pay.rs),
 * list_hash_tasks (hasher/mod.rs), mcp_config_bundle.hash (tools/hasher.rs). */
(function () {
  'use strict';
  const now = Date.now(), ROOM = '!guild:structs.test', ROOM2 = '!tern:structs.test';
  const task = (id, type, status, o) => Object.assign({
    task_id: id, task_type: type, status, percent_complete: '42.0%', eta: '12m', current_difficulty: 7, difficulty_target: 14000,
    target_source: null, retunes: null, hashrate: '820K h/s', hashrate_per_ms: 820, iterations: 41000000, block_start: 2611000, block_age: 1440,
    blocks_remaining: 144, result_exists: false, result_hash: null, result_nonce: null, result_difficulty: null,
    run_id: 'run-' + id, target_id: null, state_since_ms: now - 90000,
  }, o || {});
  const hash = { enabled: true, engine_pref: 'auto', effective_engine: 'gpu', gpu_available: true, difficulty_start: 8, max_concurrent: 4, auto_tune: true };
  const tasks = [
    task('5-31', 'MINE', 'running'),
    task('2-8812', 'RAID', 'running', { target_id: '2-8812', difficulty_target: 28000, current_difficulty: 9, target_source: 'live planetary shield', retunes: 2, eta: '3h 10m', percent_complete: '8.5%' }),
    task('5-44', 'MINE', 'running', { eta: '1m' }),
    task('5-32', 'REFINE', 'waiting', { hashrate: 'measuring...', hashrate_per_ms: 0, iterations: 0, percent_complete: '0.0%', eta: '40m' }),
    task('5-60', 'BUILD', 'starting', { hashrate: 'measuring...', hashrate_per_ms: 0, iterations: 0, eta: '2h' }),
    task('5-29', 'MINE', 'completed', { eta: 'Done!', percent_complete: '100.0%', result_exists: true, result_difficulty: 7, result_nonce: '91822', result_hash: '0000000a' }),
  ];
  const crew = (room, name, scope, o) => Object.assign({
    room_id: room, guild_id: '0-1', name, role: 'work', scope, chosen: [],
    pay: { enabled: false, denom: 'ualpha', rate_per_difficulty: 250, epoch_secs: 3600, epoch_cap: 0, per_helper_cap: 5000000, min_payout: 100000 },
    granted: [], guild_rank_open: null,
  }, o || {});
  const crews = [crew(ROOM, 'Orbital Hydro', 'guild', { guild_rank_open: 3, pay: { enabled: true, denom: 'ualpha', rate_per_difficulty: 250, epoch_secs: 3600, epoch_cap: 0, per_helper_cap: 5000000, min_payout: 100000 } }),
    crew(ROOM2, 'Tern', 'chosen', { chosen: ['1-61'], granted: ['1-61', '1-322'] })];
  const credit = (id, helper, object, amount, paid, settled) => ({ id, ts_ms: now - 600000, room_id: ROOM, helper_player: helper, object_id: object, category: 'mine', difficulty: 7, tx_hash: 'AB' + id, amount_base: amount, denom: 'ualpha', settled_at: settled || null, settle_tx: null, paid_base: paid });
  const credits = [credit('c1', '1-61', '5-31', 1750000, 0), credit('c2', '1-322', '5-32', 500000, 250000), credit('c3', '1-61', '5-12', 900000, 900000, now - 300000)];
  const links = {
    player_id: '1-194', guild_id: '0-1', helping: true, taking: 2, helped: 92, reported: 31,
    links: [
      { crew_id: ROOM, kind: 'guild', subject: '0-1', pay_enabled: true, rate: 250, denom: 'ualpha', name: 'Orbital Hydro', working: true, open_to_guild: 3, they_can_help_me: null, i_can_help_them: null },
      { crew_id: ROOM2, kind: 'player', subject: '1-61', pay_enabled: false, rate: 0, denom: 'ualpha', name: 'Tern', working: true, open_to_guild: null, they_can_help_me: 'granted', i_can_help_them: 'granted' },
      /* The live shape (round 3): a contribution to one of your own replicants is stored under the replicant's id,
         and the id is all the row carries ("1-271 TO 1-271"); the name comes in `names`. */
      { crew_id: '!beverly:structs.test', kind: 'player', subject: '1-271', pay_enabled: false, rate: 0, denom: 'ualpha', name: '1-271', working: true, open_to_guild: null, they_can_help_me: 'granted', i_can_help_them: 'granted' },
    ],
    /* crew.rs crew_links `names`: every player a contribution or a grant names, where this install knows a name. */
    names: { '1-61': 'Tern', '1-271': 'Beverly-Mwangi', '1-2155': 'Lorraine-Hamilton' },
    /* The record as the backend writes it (crew_work.rs note_event): a sentence per event, no fields beside it. */
    feed: [{ kind: 'accepted', text: "spent 1-61's contribution for 5-914580: 8A909CFDA55E595227A55D1EA1D904B7B5CA53F94056DD2D8F396DE2E313F664", at_ms: now - 30000 },
      { kind: 'finished', text: 'finished mine 5-51 for 1-61', at_ms: now - 60000 }, { kind: 'posted', text: 'sent 5-31 to the cluster (cycle 2611000)', at_ms: now - 240000 },
      { kind: 'refused', text: "chain refused 1-322's proof for 5-12: struct is offline", at_ms: now - 900000 }, { kind: 'finished', text: '1-61 spent our contribution for 5-77', at_ms: now - 1200000 },
      { kind: 'credit', text: '1-322 owed 2000000 ualpha for 5-12', at_ms: now - 1500000 }],
    bus: { signed_this_hour: 12, ceiling: 120, accepted_total: 31, refused_ceiling: 0, refused_other: 2, last_frame_ms: now - 45000, node_lag: 0, node_stalled: false },
    rates: [{ payer: '1-907', name: 'Marrow', denom: 'ualpha', rate: 400, per_helper_cap: 2000000, min_payout: 0 }],
    pherals: [{ player: '1-61', name: 'Tern', sent: 88, spent: 80, last_ms: now - 45000 }, { player: '1-322', name: 'Ilex', sent: 212, spent: 190, last_ms: now - 4000000 }],
    crew_threshold: 8, own_threshold: 9,
    last_pass: { epoch: 4352, submitting: 1, reporting: 1, started: 2, declined: 3, paid: 1, ripe: 6, free: 2, members: 38, at_ms: now - 70000 },
    cluster: {
      cluster: { id: '0-1', name: 'Orbital Hydro' }, machine_mhs: 2.5, own_mhs: 1.6, cluster_mhs: 0.9,
      proofs: [{ object: '5-44', kind: 'mine', for: { player: '1-61', name: 'Tern' }, state: 'running', planet: '2-61', started_ms: now - 70000, mhs: 0.9 },
        { object: '5-29', kind: 'mine', for: { player: '1-907', name: 'Marrow' }, state: 'finished', finished_ms: now - 30000 }],
      pherals_for_you: [{ player: '1-61', name: 'Tern', sent: 88, spent: 80, last_ms: now - 45000, hashing: true }, { player: '1-322', name: 'Ilex', sent: 212, spent: 190, last_ms: now - 4000000, hashing: false }],
      lines: [], read_at_ms: now, block: 2612440,
      work: { id: 'cluster_work', name: 'Cluster work', state: 'running', blocked_by: null, blocked_detail: null },
      sign: { id: 'cluster_sign', name: 'Cluster sign', state: 'holding', blocked_by: null, blocked_detail: null },
    },
  };
  const work = { enabled: true, interval_secs: 120, difficulty_threshold: 8, max_slots: 4, dry_run: false, bus: '', prefer_paying: true, cap_pct: 50 };
  const submit = { enabled: true, max_per_hour: 120 };
  Object.assign(window.__FIX__, {
    mcp_work: a => (a.proofTasksOnly ? { tasks, counts: { running: 3, waiting: 2, completed: 1 } } : {
      tasks, counts: { running: 3, waiting: 2, completed: 1 }, loop_health: [], loop_health_error: null, tx_summary: {},
      pow_stats: [{ engine: 'gpu', solves: 38, median_duration_ms: 72000, p90_duration_ms: 410000, median_grind_hps: 2400000, p90_min_samples: 10, median_difficulty: 7, est_hashrate_hps: 2100000 },
        { engine: 'cpu', solves: 3, median_duration_ms: 640, p90_duration_ms: null, median_grind_hps: null, p90_min_samples: 10, median_difficulty: 6, est_hashrate_hps: null }],
      /* telemetry.rs pow_recent: the solve record itself, newest first. Real shapes: mine and refine are anchored on the
         planet (v0.21), a build on the struct; the longest struct type name; an owner known only by id. */
      pow_recent: [
        { id: 9041, ts_ms: now - 90000, object_id: '2-80042', task_type: 'mine', engine: 'gpu', difficulty: 7, difficulty_target: 28000, duration_ms: 72000, iterations: 172800000, hashrate: 2400, struct_type: null, planet_id: '2-80042', owner_id: '1-271' },
        { id: 9040, ts_ms: now - 400000, object_id: '5-50834', task_type: 'build', engine: 'gpu', difficulty: 1, difficulty_target: 3600, duration_ms: 8.6, iterations: 479232, hashrate: 20000, struct_type: 'Planetary Defense Cannon', planet_id: '2-223', owner_id: '1-2155' },
        { id: 9039, ts_ms: now - 7200000, object_id: '2-223', task_type: 'refine', engine: 'cpu', difficulty: 6, difficulty_target: 28000, duration_ms: 640, iterations: null, hashrate: null, struct_type: null, planet_id: '2-223', owner_id: '1-4384' }],
      hash_config: hash, loops: {},
    }),
    stop_hash_task: null,
    list_hash_tasks: {
      engine: 'gpu', gpu_available: true, active_tasks: tasks.length, gpu_info: { name: 'Apple M2 Max', backend: 'Metal', device_type: 'IntegratedGpu' },
      tasks: tasks.map(t => ({ task_id: t.task_id, task_type: t.task_type, object_type: 'struct', target_id: t.target_id, status: t.status, hashrate: t.hashrate_per_ms, difficulty_target: t.difficulty_target, difficulty_start: 8, result_exists: t.result_exists, iterations: t.iterations, block_start: t.block_start })),
    },
    mcp_config_bundle: { hash },
    mcp_config_set: a => ({ ok: true, hash: Object.assign({}, hash, a.payload, a.payload.engine ? { engine_pref: a.payload.engine } : {}) }),
    crew_links: links,
    crew_list: { crews, player_id: '1-194', guild_id: '0-1', perm_hash_all: 240 },
    crew_work_config: { config: work, epoch_blocks: 600, tally: { helped: [{ player_id: '1-61', proofs: 57 }, { player_id: '1-907', proofs: 35 }] } },
    crew_work_set: a => ({ ok: true, config: a.config }),
    crew_submit_config: { config: submit, spent_this_hour: 12 },
    crew_submit_set: a => ({ ok: true, config: a.config }),
    crew_ledger: a => {
      if (a.paymentId) return { room_id: a.roomId, payment_id: a.paymentId, payment: null, credits: [] };
      const rows = a.roomId ? credits.filter(c => c.room_id === a.roomId) : credits;
      return { credits: rows, owed_base: 2000000, spent_this_epoch: 900000, unconfirmed: [],
        plan: a.roomId === ROOM ? [{ helper_player: '1-61', amount_base: 1750000, denom: 'ualpha', parts: [['c1', 1750000]], capped: false }, { helper_player: '1-322', amount_base: 250000, denom: 'ualpha', parts: [['c2', 250000]], capped: false }] : [] };
    },
    crew_settle: () => ({ paid: [{ helper: '1-61', amount: 1750000, denom: 'ualpha', tx: 'F00D' }, { helper: '1-322', amount: 250000, denom: 'ualpha', tx: 'BEEF' }], spent_this_epoch: 2900000 }),
    crew_reward_edit: a => ({ room: a.edit.room, pay: a.edit.after }),
    crew_work_preview: () => ({ epoch: 4352, block: 2612440, members: ['1-61', '1-194', '1-322'], slot: 1, ripe: 6,
      mine: [{ owner_player: '1-61', object_id: '5-51', task: 'mine', block_start: 2611900, difficulty_target: 14000 }, { owner_player: '1-322', object_id: '5-52', task: 'build', block_start: 2610000, difficulty_target: 28000 }] }),
    crew_stop: { ok: true },
    crew_grant: a => ({ ok: true, granted: a.helperPlayerId }),
    crew_revoke: a => ({ ok: true, revoked: a.helperPlayerId }),
    crew_open_guild: a => ({ ok: true, guild_id: a.guildId, rank: a.rank == null ? null : a.rank }),
    crew_close_guild: a => ({ ok: true, guild_id: a.guildId }),
    crew_help_guild: a => ({ ok: true, guild_id: a.guildId }),
    crew_help_player: a => ({ ok: true, player_id: a.playerId }),
    mcp_roster: { rows: [{ player_id: '1-194', name: 'You', role: 'primary' }], refreshed_at_ms: now },
    mcp_profiles_get: { profiles: [], assignments: [] },
  });
})();
