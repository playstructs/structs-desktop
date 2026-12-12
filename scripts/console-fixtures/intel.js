/* Sample data for the Intel room. Shapes follow src-tauri:
 * mcp_game_stats_snapshot (mcp/game_stats.rs), mcp_contest (contest.rs), terminal_influence* (influence.rs),
 * terminal_chart_* / terminal_charts (charts.rs), terminal_onboarding (onboarding.rs, pirate.rs),
 * mcp_health (watchdog.rs + status.rs), viz_health / viz_timeline (viz.rs), mcp_grass_recent (event_buffer.rs),
 * mcp_notify_routes (notifications.rs), mcp_feed_lines (feed.rs), mcp_tx_snapshot (telemetry.rs),
 * terminal_tx_receipt (terminal.rs), terminal_achievements (achievements.rs), mcp_harm (war_record.rs),
 * mcp_player_search / mcp_player_profile / mcp_object_records (tools/board_pages.rs), mcp_raids (raid_view.rs). */
(function () {
  'use strict';
  const now = Date.now(), H = 3600000, D = 86400000;
  const copy = v => JSON.parse(JSON.stringify(v));

  /* Game stats: one point per block, hourly liveness, 7 days of hourly totals. */
  const series = Array.from({ length: 40 }, (_, i) => ({
    height: 2612401 + i, events: 60 + (i % 9) * 4, frames_planet: 30, frames_grid: 20, frames_inventory: 10, combat: i % 4, transfers: 200 + i * 3, our_tx: 3 + (i % 3),
    chain_tx: i === 39 ? 12 : 6 + (i % 7), proofs: i % 3, mine_starts: 2 + (i % 2), refine_starts: 1, raid_starts: i % 5 === 0 ? 1 : 0, gate_cap: 16, gate_in_flight: 5, gate_queued: 14,
    pool_pending: 31, pool_running: 4, raids: 5 + (i % 3), structs: 41200 + i, draw: 33000000 + i * 1000,
  }));
  const hist = (from, step) => Array.from({ length: 24 }, (_, i) => ({ bucket: '2026-12-' + String(5 + Math.floor(i / 4)).padStart(2, '0') + ' ' + String((i % 4) * 6).padStart(2, '0') + ':00:00+00', sum: String(from + i * step) }));
  const top = (rows) => rows.map(([player_id, username, guild_name, value], i) => ({ rank: i + 1, player_id, username, pfp: null, pfp_attrs: null, guild_name, tag: '', planet_id: '2-' + (100 + i), fleet_id: '9-' + player_id.slice(2), value }));
  const snapshot = {
    auth_ok: true, block_height: 2612440, fast_updated_ms: now - 20000, heavy_updated_ms: now - 240000, slow_updated_ms: now - 120000, sweeping: false, truncated: false,
    totals: { guilds: 41, players: 5078, total_alpha: 4100000000000, planets_total: 6120, planets_complete: 3310, structs_total: 41239, fleets_total: 3790, fleets_away: 212, destroyed_24h: 1912, active_24h: 456, work_queue: 545,
      raids_active: 7, stored_ore: 88000, ground_ore: 1200000, structs_draw: 33000000, alloc_load: 30000000, player_capacity: 41000000,
      players_known: 3828, live_1h: 61, live_24h: 456, live_players: [{ player_id: '1-88', last_action: 2612438, ago_blocks: 2, charge: 2, username: 'Kestrel', pfp_attrs: null, tag: 'CW', guild_name: 'Cinder Works', planet_id: '2-4410', fleet_id: '9-88' }],
      max_player_index: 5102, new_players_24h: 9, new_players_7d: 44, charge_levels: [4, 9, 22, 31, 40, 76], planets_with_ore: 4100, planets_exhausted: 2020, rigs_mining: 812, rigs_refining: 390, fleets_away_now: 212, fleets_on_station: 3578, galaxy_pass_height: 2612400 },
    guilds: [
      { guild_id: '0-3', name: 'Cinder Works', logo: null, members: 212, alpha: 1400000000000, planets_complete: 640 },
      { guild_id: '0-1', name: 'Orbital Hydro', logo: null, members: 188, alpha: 1200000000000, planets_complete: 590 },
      { guild_id: '0-7', name: 'Tidewright', logo: null, members: 60, alpha: 410000000000, planets_complete: 210 },
    ],
    guild_energy: [{ guild_id: '0-3', name: 'Cinder Works', structs_draw: 11000000, alloc_load: 9000000, capacity: 12500000 }, { guild_id: '0-1', name: 'Orbital Hydro', structs_draw: 9000000, alloc_load: 8000000, capacity: 11000000 }],
    players_top: {
      alpha: top([['1-88', 'Kestrel', 'Cinder Works', 912000000000], ['1-1204', 'Sable', 'Tidewright', 641000000000], ['1-194', 'You', 'Orbital Hydro', 412000000000]]),
      ore: top([['1-61', 'Tern', 'Orbital Hydro', 5200], ['1-88', 'Kestrel', 'Cinder Works', 4120]]),
      structs_load: top([['1-1204', 'Sable', 'Tidewright', 2400000], ['1-194', 'You', 'Orbital Hydro', 1800000]]),
    },
    history: { ore: hist(70000, 780), structs_load: hist(28000000, 210000) },
    series,
    liveness: Array.from({ length: 30 }, (_, i) => ({ ts_ms: now - (30 - i) * H, height: 2612440 - (30 - i) * 680, players: 3828, live_1h: 40 + (i % 6) * 5, live_24h: 440 + i, max_index: 5090 + Math.floor(i / 3) })),
  };

  /* Sector Blitz. `mcp_contest` answers {running: null} when none runs. */
  const running = { contest_id: '2', chain_id: 'structstestnet-111', start_height: 2580000, end_height: 2643640, status: 'active', scoring_mode: 'planet_sectors', win_points: 300, claim_points: 200 };
  const meta = { build_id: 'b1', height: 2612440, projected_height: 2612440, source_height: 2612438, data_ready: true, scoring_mode: 'planet_sectors', win_points: 300, claim_points: 200 };
  const contestGuilds = [
    { guild_id: '0-3', rank: 1, points: '4400', overall_points: '4400', unique_planets: '14', held_planets: '212', sectors_controlled: 2, controlled_sectors: [44, 127], profile: { name: 'Cinder Works', tag: 'CW', logo: null } },
    { guild_id: '0-1', rank: 2, points: '3800', overall_points: '3800', unique_planets: '12', held_planets: '188', sectors_controlled: 1, controlled_sectors: [999], profile: { name: 'Orbital Hydro', tag: 'OH', logo: null } },
    { guild_id: '0-7', rank: 3, points: '1800', overall_points: '1800', unique_planets: '5', held_planets: '60', sectors_controlled: 0, controlled_sectors: [], profile: { name: 'Tidewright', tag: 'TW', logo: null } },
    { guild_id: '0-9', rank: 4, points: '0', overall_points: '0', unique_planets: '0', held_planets: '0', sectors_controlled: 0, controlled_sectors: [], profile: { name: 'Dockside', tag: 'DK', logo: null } },
  ];
  function influence(a) {
    const env = (data) => ({ success: true, errors: [], data, meta });
    if (/^contests\/2\/guilds$/.test(a.path)) return env(copy(contestGuilds));
    if (/^contests\/2\/standings$/.test(a.path)) return env([{ guild_id: '0-3', sector: 127, unique_planets: '4', held_planets: '2', points: '1600', overall_points: '4400', sector_rank: 1, tied_for_lead: false, is_winner: false }]);
    if (/^contests\/2\/history$/.test(a.path)) return env({ opening: [{ guild_id: '0-1', unique_planets: '10', held_planets: '180', points: '3200' }], samples: [
      { guild_id: '0-1', start_height: 2598040, height: 2612440, unique_planets: '12', held_planets: '188', points: '3800', unique_delta: '2', claim_delta: '0', points_delta: '600' },
      { guild_id: '0-3', start_height: 2598040, height: 2612440, unique_planets: '14', held_planets: '212', points: '4400', unique_delta: '1', claim_delta: '0', points_delta: '300' },
      { guild_id: '0-7', start_height: 2598040, height: 2612440, unique_planets: '5', held_planets: '60', points: '1800', unique_delta: '0', claim_delta: '-1', points_delta: '-200' }] });
    throw new Error('"' + a.path + '" is not an influence route');
  }

  /* Charts. */
  let saved = [{ name: 'Power', word: 'POWER', saved_ms: now - 2 * D, params: { series: JSON.stringify([{ source: 'stat', metric: 'power', subject: '6-8' }]), window: '86400', mode: 'bars', scale: 'linear', index: '0', name: 'Power' } },
    { name: 'Rates', word: null, saved_ms: now - 5 * D, params: { template: 'RATES' } }];
  const catalog = { sources: [
    { source: 'stat', label: 'an object', subject: 'id', metrics: [{ metric: 'ore', unit: 'ore', object_types: ['planet', 'player', 'struct', 'fleet'] }, { metric: 'power', unit: 'power', object_types: ['allocation', 'provider', 'agreement', 'substation'] }] },
    { source: 'provider', label: 'one provider', subject: 'provider', metrics: [{ metric: 'rate', unit: 'rate', label: 'rate' }], known: ['10-4'] },
    { source: 'activity', label: "a player's activity, per day", subject: 'player', metrics: [{ metric: 'attacks_made', unit: 'count', label: 'attacks made', category: 'struct_attack', role: 'attacker' }, { metric: 'raids_as_raider', unit: 'count', label: 'raids as raider', category: 'raid_status', role: 'raider' }] },
    { source: 'ledger', label: 'the record, by six hours', subject: 'scope', metrics: [{ metric: 'ore_mined', unit: 'ore', label: 'ore mined' }, { metric: 'alpha_refined', unit: 'alpha', label: 'alpha refined' }, { metric: 'raids_by_landed', unit: 'count', label: 'raids by landed' }, { metric: 'hulls_lost', unit: 'count', label: 'hulls lost' }] },
  ], windows: [21600, 86400, 604800, 2592000], market_samples: 12 };
  function chartSeries(a) {
    const windowS = Number(a.windowS) || 86400, points = 160;
    return { start_ms: now - windowS * 1000, end_ms: now, step_ms: windowS * 1000 / points, points, window_s: windowS, series: (a.series || []).map(s => {
      if (s.metric === 'hulls_lost') return { source: s.source, metric: s.metric, subject: s.subject, error: 'unknown ledger metric hulls_lost', values: [] };
      if (s.metric === 'raids_by_landed') return { source: s.source, metric: s.metric, subject: s.subject, unit: 'count', label: 'raids by landed · ' + s.subject, samples: 0, samples_in_window: 0, last_sample_ms: null, first_ms: null, last: null, values: Array(points).fill(null) };
      const values = Array.from({ length: points }, (_, i) => (i < 8 ? null : 3050 + ((i * 37) % 1162)));
      values[points - 1] = 4212;
      return { source: s.source, metric: s.metric, subject: s.subject == null ? null : s.subject, unit: s.source === 'provider' ? 'rate' : s.metric === 'alpha_refined' ? 'alpha' : s.source === 'stat' ? 'power' : 'ore', label: s.metric.replace(/_/g, ' ') + ' · ' + (s.subject || 'armada'), samples: 28, samples_in_window: 28, last_sample_ms: now - H, first_ms: now - 7 * D, last: 4212, values };
    }) };
  }

  /* Telemetry: one segment, real players only. */
  const gaps = (o) => Object.assign({ refined_only: { count: 0, players: [] }, raided_only: { count: 0, players: [] }, neither: { count: 0, players: [] }, unresolved: { count: 0, players: [] } }, o || {});
  const none8 = { retained_w1: null, retained_w2: null, retained_w3: null, retained_w4: null, retained_w5: null, retained_w6: null, retained_w7: null, retained_w8: null };
  const cohort = (o) => Object.assign({ tracked: 0, acted: 0, mined: 0, refined: 0, raided: 0, refined_or_raided: 0, activated: 0, ledger_unread: 0, activity_unread: 0, activation_gaps: gaps(), days_to_mine: null, days_to_refine: null, days_to_raid: null, days_to_activate: null,
    timed: { days_to_mine: 0, days_to_refine: 0, days_to_raid: 0, days_to_activate: 0 }, playing: 0 }, none8, o);
  const step = (key, order, previous, next, reached, dropped, retained, step_drop, by) => ({ key, order, previous, next, reached, skipped: 0, dropped, by_guild: by || { '0-5': reached }, retained, lost: retained == null ? null : 1 - retained, step_drop, skip_rate: 0, cum_skip: 0 });
  const onboarding = {
    version: 'tutorial-4', versions: ['tutorial-4', 'tutorial-3'], idle_hours: 24, active_days: 7, generated_ms: now - 5 * 60000,
    filters: { interface: null, guild: null, activity: null, replicants: false, compare: null, include_excluded: false },
    options: { interfaces: ['structs-desktop', 'structs-webapp', 'none'], guilds: [{ id: '0-1', label: 'OH' }, { id: '0-5', label: 'SN.C' }] },
    segments: [{ key: 'all', label: 'All', shared_server: null,
      tracked: { signups: 1091, read: 1080, ledgers: 1050, activated: 96, active_activated: { 1: 4, 7: 22, 30: 51 } },
      players: 456, active: 192, inactive: 264, active_rate: 0.42, never_acted: 46, never_acted_rate: 0.1, churn_base: 410, churned: 251, churn_rate: 0.613,
      lifecycle: { today: 38, week: 154, month: 92, gone: 126, never: 46, new_7d: 40 },
      signup: { steps: [
        step('signup.recovery_key_faq', 0, null, null, 61, null, 0.0285, null),
        step('signup.connecting', 1, null, 'signup.connected', 2140, 21, 1, 0.0098, { '0-1': 4, '0-5': 2136 }),
        step('signup.recovery_key_create', 9, 'signup.recovery_key_intro', 'signup.recovery_key_confirm', 1450, 232, 0.6776, 0.16),
        step('signup.employee_record', 12, 'signup.submit', null, 1091, null, 0.5098, null, { '0-1': 1, '0-5': 1090 })], started: 2140, signed_up: 1091, dropoff_rate: 0.49 },
      tutorial_players: { players: 1102, new_players: 1000, existing_players: 102, started: 920, completed: 402, declined: 182, left_at_offer: 50, left_during_tutorial: 422, in_progress: 46, revisited: 30 },
      take_up: { players: 1000, started: 830 },
      player_steps: [{ key: 'tutorial.loading', order: 1, reached: 920, furthest: 12, retained: 1 }, { key: 'tutorial.rebuild.deploy_cmd_ship', order: 5, reached: 700, furthest: 88, retained: 0.761 }, { key: 'tutorial.end.ftl_jump', order: 11, reached: 402, furthest: 402, retained: 0.437 }],
      tutorial: { steps: [], offered: 1102, completed: 402, declined: 182, left: 472, playing: 46, deciding: 0, completion_rate: 0.365, decline_rate: 0.165, quit_rate: 0.428 },
      sessions: 1102, runs: { runs: 40, players: 31, repeat: 9, replays: 6, existing: 11, no_player: 2, completed: 24, left: 12, playing: 4 },
      pirate: { windows: [{ days: 1, new: 4, activated: 1, cohort: 0, cohort_rate: 0, refiners: 10, miners: 12, raiders: 6, active: 38, active_activated: 8, retention_rate: 0.0104 }],
        all: { players: 456, acted: 410, activated: 96, activation_rate: 0.21, refiners: 140, miners: 300, raiders: 120 }, untimed: 3, dated: { ledgers: true, raids: true }, time_to_activate: { n: 40, p50: 259200, p90: 1036800, mean: 400000 }, stickiness: { dau: 38, mau: 284 } },
      pirate_series: { days: ['2026-12-10', '2026-12-11'], series: { new: [4, 2], players_total: [454, 456], activations: [1, 0], activated_total: [96, 96], refiners: [0, 1], refiners_7d: [8, 8], miners: [2, 0], miners_7d: [10, 9], raiders: [1, 0], raiders_7d: [5, 5] } },
      pirate_server: { windows: [{ days: 1, started: 4, signed_up: 2 }, { days: 7, started: 21, signed_up: 9 }, { days: 30, started: null, signed_up: null }], all: { started: 2140, signed_up: 1091 }, since: '2026-12-02', prior: { day: '2026-12-10', started: 4, signed_up: 2 }, oldest: { day: '2026-12-02', started: 40, signed_up: 12 }, version: 'tutorial-4' },
      pirate_cohorts: {
        weeks: [
          cohort({ week: '2026-11-16', exact: true, joined: 50, tracked: 40, acted: 44, mined: 40, refined: 30, raided: 12, activated: 11, playing: 14, retained_w1: 31, retained_w2: 17, retained_w3: 12 }),
          cohort({ week: '2026-11-23', exact: true, joined: 2, tracked: 2, acted: 2, mined: 2, refined: 1, raided: 0, activated: 0, playing: 1, retained_w1: 1,
            players: [{ player_id: '1-9700', name: 'Wren', joined: '2026-11-24', first_play: { 1: '2026-11-25' }, week_one_activation: 'no_record', ledger_unread: false, ledger_partial: false, last_activity_read: '2026-12-10', activity_unread: false, raid_history_unread: false },
              { player_id: '1-9701', name: 'Ilex', joined: '2026-11-25', first_play: {}, week_one_activation: 'recorded', ledger_unread: false, ledger_partial: false, last_activity_read: '2026-12-10', activity_unread: false, raid_history_unread: false }] }),
          cohort({ week: '2026-12-07', exact: true, joined: 12, tracked: 11, acted: 10, mined: 9, refined: 5, raided: 3, activated: 2, playing: 9 })],
        windows: [
          cohort({ days: 7, from: '2026-12-04', joined: 40, tracked: 36, acted: 33, mined: 29, refined: 12, raided: 6, activated: 4, playing: 30, signup_outcomes: { recorded: { joined: 36, activated: 4, unresolved: 3 }, unrecorded: { joined: 4, activated: 0, unresolved: 1 } } }),
          cohort({ days: 30, from: '2026-11-11', joined: 160, tracked: 140, acted: 130, mined: 102, refined: 61, raided: 35, activated: 30, playing: 88, days_to_mine: 0.2, days_to_refine: 0.9, days_to_raid: 2.4, days_to_activate: 3.1 }),
          cohort({ days: 'all', from: '2026-09-24', joined: 456, tracked: 300, acted: 410, mined: 300, refined: 140, raided: 120, activated: 96, playing: 192, days_to_mine: 0.2, days_to_refine: 0.9, days_to_raid: 2.4, days_to_activate: 3.1 })],
        played_since: '2026-11-10', activity_window_days: 30, retained_weeks: [1, 2, 3, 4, 5, 6, 7, 8], playing_days: 7 },
      left: { days: 7, players: 456, active: 192, left: 264, furthest: { never_acted: 46, acted_only: 90, mined_only: 60, refined_no_raid: 30, raided_no_refine: 26, activated: 12, not_read: 0 },
        who: { never_acted: [{ player_id: '1-9601', name: 'Marlow', guild_id: '0-5', joined_ms: now - 20 * D, last_ms: null }], activated: [{ player_id: '1-7001', name: 'Corsair', guild_id: '0-5', joined_ms: now - 60 * D, last_ms: now - 9 * D }] } },
      played: { window: 30, players: 31, days: [10, 7, 6, 2, 2, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], activity_unread: 12 },
      active_users: { days: 30, total: 2, within: { 1: 1, 7: 2, 30: 2 }, players: [
        { player_id: '1-61', name: 'Tern', guild_id: '0-1', joined_ms: now - 80 * D, last_ms: now - 2 * H, played_30: 26, raids: 140, refined_g: 9000000 },
        { player_id: '1-195', name: '', guild_id: '0-1', joined_ms: now - 70 * D, last_ms: now - 2 * D, played_30: 5, raids: 12, refined_g: 2000000 }] },
      coverage: { since: '2026-10-24', joined: 46, tracked: 15, rate: 0.326, guilds: [{ guild: '0-1', joined: 4, tracked: 4 }, { guild: '0-5', joined: 20, tracked: 14 }] },
      run_comparison: [], durations: { signup: { n: 813, p50: 212, p90: 640, mean: 260 } }, daily: [], dwell: {}, stats: {}, play_length: { n: 0, hist: [] } }],
    guilds: [{ id: '0-5', name: 'SN Corp', tag: 'SN.C', status: 'ok', error: null, no_telemetry: false, started: 2136, signed_up: 1101, host: '0-5', shared_by: null, outcome: null, runs: 37, runs_error: null, no_player: 2, tutorial_players: null, sampled: 812, untracked: 2410, players: 400, replicants: 900, active: 170 },
      { id: '0-2', name: 'Imperial One', tag: 'ONE', status: 'no_api', error: 'no endpoint declared', no_telemetry: false, started: null, signed_up: null, host: null, shared_by: null, outcome: null, runs: null, runs_error: null, no_player: null, tutorial_players: null, sampled: 0, untracked: 0, players: 41, replicants: 0, active: 3 }],
    servers: [{ host: '0-5', api: 'beta.structs.test', guilds: ['0-5', '0-1', '0-3'], error: null, no_telemetry: false, started: 2136, signed_up: 1101, outcome: null, tutorial_players: null, runs: 37, no_player: 2 },
      { host: '0-7', api: 'tide.structs.test', guilds: ['0-7'], error: 'Guild API 502 ', no_telemetry: false, started: null, signed_up: null, outcome: null, tutorial_players: null, runs: null, no_player: null }],
    recent: [], runs: [], stopped: {}, history_series: { days: [], version: 'tutorial-4', series: {} }, trend_series: { days: [], series: {} }, history: [],
    tutorial_impact: [{ key: 'finished', label: 'Finished', players: 40, acted: 38, mined: 30, refined: 20, raided: 15, activated: 10, active_7d: 12, active_30d: 25, refined_p50: 12000, raids_p50: 3, activate_days_p50: 1.5, play_days_p50: 9 },
      { key: 'none', label: 'No record', players: 300, acted: 120, mined: 60, refined: 30, raided: 20, activated: 8, active_7d: 30, active_30d: 70, refined_p50: 4000, raids_p50: 1, activate_days_p50: 4, play_days_p50: 2 }],
    untracked: 2410,
    crawl: { running: false, finished_ms: now - 6 * 60000, guilds: {}, players: { known: 3828, ledgers: 3000, humans: 456, human_ledgers: 450, refreshed_ms: now - 6 * 60000, round: {} },
      replicants: { known: 3372, likely: 12, primaries: 3, source: 'chain', read_ms: now - 6 * 60000 }, tests: { left_out: true, players: [{ id: '1-9810', name: 'test_pilot1', guild: '0-5' }, { id: '1-9802', name: 'T20261201-1', guild: '0-1' }] } },
  };

  /* Health. */
  const part = (key, name, group, state, word, words, extra) => Object.assign({ key, name, group, state, word, words }, extra || {});
  const health = {
    status: 'degraded',
    verdict: { verdict: 'degraded', word: 'Degraded', words: 'relay 2', line: 'System degraded · relay 2', ok: 5, of: 6, ok_of: '5 of 6 OK', at_ms: now - 4000, parts: [
      part('clock', 'Clock', 'relays', 'ok', 'OK', ['block 2,612,440'], { at_ms: now - 4000 }), part('relay1', 'Relay 1', 'relays', 'ok', 'OK', ['2 blocks behind']),
      part('relay2', 'Relay 2', 'relays', 'degraded', 'Degraded', ['stalled', 'reads on relay 1'], { since_ms: now - 6 * 60000 }), part('sensor', 'Sensor feed', 'relays', 'ok', 'OK', ['last frame 0s ago']),
      part('snapshot', 'Snapshot', 'relays', 'ok', 'OK', ['40s old']), part('comms', 'Comms', 'uplink', 'ok', 'OK', ['connected'])] },
    signing_bridge: { down: false, consecutive_timeouts: 0, silent_ms: 2000, ever_responded: true, client_saturated: false, consecutive_client_failures: 0, sign_mode: 'native', native_signer: { fallbacks_to_webview: 0 } },
    chain: { live_head: 2612440, lcd_head: 2612438, lag: 2, lag_live_head: 2612440, state: 'ok', stalled: false, unanswered: false, read_ms: now - 20000, behind_after: 20, stalled_after: 60 },
    grass: { mode: 'native', connected: true, authoritative: true, url: 'wss://grass.structs.test', last_msg_age_s: 0, msgs_total: 918233, msgs_last_minute: 412, reconnects: 1, slow_consumer_drops: 0, webview_suppressed: 3021, last_error: null },
    guild_auth: { logins_ok: 3, logins_failed: 0, last_login_age_s: 600, last_error: null, key_ready: true },
    sync_age_ms: 4100, sync_interval_ms: 5000, sync_stalled: false, loops_overdue: [], loops_wedged: [], loops_failing: [], uptime_s: 86400, telemetry_dropped: 0,
    guild_api_requests: { total: 42, this_minute: 0, last_minute: 4, top_paths_at_ms: null, top_paths: [] }, lcd_requests: { total: 12, this_minute: 0, last_minute: 1, top_paths_at_ms: null, top_paths: [] }, lcd_player_callers: [],
    verify: { source: 'guild', snapshot_hits: 0, guild_reads: 0, lcd_reads: 0, failovers_to_lcd: 0, snapshot_trusted: true, ore_clocks_trusted: true },
    snapshot: { snapshot_hits: 90, guild_reads: 4, lcd_reads: 1, known_misses: 0, source: 'guild', fed_by: 'grass', hot_age_s: 40 },
    ledger: { ready: true, owners: 2807, base_age_s: 600, deltas_applied: 1234, deltas_skipped: 2, suspect: false, rebasing: false },
    concurrency: { effective: 8, max: 16 }, loops_blocked: [], agent: { last_call_ms: null },
  };
  function vizHealth(a) {
    const window = a.window || '24h', bin_ms = { '1h': 60000, '8h': 300000, '24h': 600000, '7d': H }[window];
    if (!bin_ms) throw new Error("unknown window '" + window + "' (1h, 8h, 24h, 7d, 30d)");
    const bins = Array.from({ length: 12 }, (_, i) => now - (12 - i) * bin_ms);
    return { window, now_ms: now, from_ms: bins[0], bin_ms, bins, verdict: ['ok', 'ok', null, 'ok', 'degraded', 'degraded', 'ok', 'ok', 'stopped', 'ok', 'ok', 'ok'],
      verdict_changes: [{ t_ms: bins[4], verdict: 'degraded' }, { t_ms: bins[6], verdict: 'ok' }, { t_ms: bins[8], verdict: 'stopped' }, { t_ms: bins[9], verdict: 'ok' }],
      signatures: [{ who: 'Defend', outcomes: { signed: Array(12).fill(3), refused: [0, 0, 0, 0, 2, 1, 0, 0, 0, 0, 0, 0] } }], proofs: { MINE: Array(12).fill(1) },
      loops: [{ loop: 'auto_build', order: 'build', runs: Array(12).fill(2), with_errors: Array(12).fill(0) }],
      faults: [{ t_ms: bins[4], severity: 'warn', words: 'relay 2 stalled' }, { t_ms: bins[8], severity: 'error', words: 'signer link silent 3m' }], fixes: [] };
  }

  /* GRASS: the ring is oldest → newest; block ticks are relay-only and never in it. */
  const frame = (ago, category, subject, detail) => ({ category, subject, detail, timestamp: now - ago });
  const frames = [
    frame(26000, 'struct_block_ore_mine_start', 'structs.planet.2-223.1-194', { struct_id: '5-31', block: 2612436, block_height: 2612436, seq: 4, time: 't', planet_id: '2-223', player_id: '1-194' }),
    frame(21000, 'struct_health', 'structs.planet.2-223.1-194', { struct_id: '5-44', health: 4, health_old: 6, block_height: 2612437, seq: 5, time: 't' }),
    frame(15000, 'struct_status', 'structs.planet.2-28299.1-1053', { seq: 34, time: 't', block_height: 2612438, status: 39, status_old: 7, struct_id: '5-240228' }),
    frame(9000, 'fleet_depart', 'structs.planet.2-223.1-61', { fleet_id: '9-61', planet_id: '2-223', destination: '2-8812', block_height: 2612439, seq: 2, time: 't' }),
    frame(5000, 'refined', 'structs.inventory.ualpha.0-1.1-194.structs1x9', { action: 'refined', denom: 'ualpha', owner_type: 'player', owner_id: '1-194', player_id: '1-194', direction: 'credit', amount: 4, amount_p: 4000000, amount_p_exact: '4000000', id: 5, id_exact: '5', block_height: 2612440, block_height_exact: '2612440', is_vault: false }),
    frame(4000, 'sent', 'structs.inventory.ualpha.0-3.1-88.structs1k2', { action: 'sent', denom: 'ualpha', owner_type: 'player', owner_id: '1-88', player_id: '1-88', direction: 'debit', amount: 100, amount_p: 100000000, block_height: 2612440 }),
    frame(2000, 'raid_status', 'structs.planet.2-8812.1-88', { planet_id: '2-8812', player_id: '1-88', status: 'initiated', fleet_id: '9-880', block_height: 2612440, seq: 21, time: 't' }),
  ];
  /* The frames a live account sends most (2026-12-11): a player's grid attributes, an Alpha send with its other side, a settled act. */
  const liveFrames = [
    frame(60000, 'lastAction', 'structs.grid.player.1-3477.1-3477', { attribute_type: 'lastAction', object_id: '1-3477', object_type: 'player', player_id: '1-3477', updated_at: 't', value: 4124901, value_old: 4124818, value_old_p: 4124818, value_p: 4124901 }),
    frame(59000, 'structsLoad', 'structs.grid.player.1-3477.1-3477', { attribute_type: 'structsLoad', object_id: '1-3477', object_type: 'player', player_id: '1-3477', updated_at: 't', value: 4610, value_old: 3860, value_old_p: 3860000, value_p: 4610000 }),
    frame(58000, 'received', 'structs.inventory.ualpha.0-1.1-194.structs1xyf5r4evxttxftjdse68kx0uqd44lmntyerrss', { action: 'received', address: 'structs1xyf5r4evxttxftjdse68kx0uqd44lmntyerrss', amount: 1, amount_p: 1000000, amount_p_exact: '1000000', block_height: 4124901, block_height_exact: '4124901', chain_id: 'structstestnet-111',
      counterparty: 'structs164q7xxmqanludl2mvjjuknq9z266xfcw7a927c', counterparty_guild_id: '0-1', counterparty_owner_id: '1-1063', counterparty_owner_type: 'player', counterparty_player_id: '1-1063', denom: 'ualpha', direction: 'credit', event_index: 41, guild_id: '0-1', id: 2969963, id_exact: '2969963', is_vault: false, msg_index: 0, owner_id: '1-194', owner_type: 'player', player_id: '1-194', tx_index: 3 }),
    frame(57000, 'tx_settled', '/structs.structs.MsgVaultSend structs1zyzvvy9kqqnm2sxch6fedq7tpzjcp6zgdax79v', { action: '/structs.structs.MsgVaultSend', async: true, code: 0, error: null, height: 4124901, native: true, rawLog: '', signer: 'structs1zyzvvy9kqqnm2sxch6fedq7tpzjcp6zgdax79v', status: 'succeeded', transactionHash: '988497D64C2AD7833F95D54454C416543B47E97D4B32D71013A0D0ECFAE834CF' }),
    frame(56000, 'struct_block_build_start', 'structs.planet.2-111246.1-3419', { block: 4124899, block_height: 4124899, planet_id: '2-111246', player_id: '1-3419', seq: 22, struct_id: '5-941348', time: 't' }),
  ];
  const lookups = { players: { '1-3477': 'Hugh-Fenwick', '1-1063': 'Sally-Patel', '1-194': 'Marklifer' }, structs: { '5-941348': 'High Altitude Interceptor' }, guilds: { '0-1': 'Orbital Hydro' },
    addresses: { structs1zyzvvy9kqqnm2sxch6fedq7tpzjcp6zgdax79v: 'Greg-Eastwood (1-1535)' }, denoms: { ualpha: { base_name: 'μg Alpha', chain: 'ualpha', display_name: 'Alpha', exponent: 6 }, 'uguild.0-1': { base_name: 'eep', display_name: 'bleep', exponent: 6, guild_id: '0-1' } }, struct_types: { 1: 'Command Ship' } };

  /* Watches: the fixed routing table. */
  const dests = (alert, os) => ({ os: { on: os, allowed: true, locked: false }, alert: { on: alert, allowed: true, locked: false }, needs: { on: true, allowed: true, locked: false }, feed: { on: true, allowed: true, locked: true }, hud: { on: false, allowed: false, locked: false } });
  const routes = { rows: [
    { row: 'raid_on_us', label: 'Raid on us', group: 'Raids', opens: 'armada/raids', dests: dests(true, true), cue: 'raid-alarm', mute_until_ms: null },
    { row: 'raid_outcome', label: 'Raid outcome', group: 'Raids', opens: 'armada/raids', dests: dests(true, false), cue: null, mute_until_ms: null },
    { row: 'power_used', label: 'Power nearly used', group: 'Power', opens: 'energy', dests: dests(false, false), cue: null, mute_until_ms: null },
    { row: 'system_degraded', label: 'System degraded', group: 'System', opens: 'settings/status', dests: Object.assign(dests(true, false), { alert: { on: true, allowed: true, locked: true } }), cue: null, mute_until_ms: null },
  ], groups: ['Raids', 'Power', 'System'], dests: ['os', 'alert', 'needs', 'feed', 'hud'], cues: [{ id: 'raid-alarm', label: 'Raid alarm' }], permission: true };

  /* History. */
  const lines = [
    { id: 'fl-1', t_ms: now - 4 * 60000, block: 2612400, span: { from_ms: now - 30 * 60000, to_ms: now - 4 * 60000 }, actor: 'THEM', subject: { kind: 'player', id: '1-88', label: 'Kestrel' }, refs: [{ kind: 'planet', id: '2-8812' }], words: 'Kestrel raided 2-8812 · 5-44 · HP 6 → 4 · 0 ore taken', door: { label: 'Map', kind: 'map', id: '2-8812' }, pinned: true, severity: 'important', route: 'raid_on_us', fold_key: 'raid:2-8812',
      lines: [{ id: 'fl-1a', t_ms: now - 4 * 60000, actor: 'REGISTRY', subject: { kind: 'raid', id: '2-8812' }, words: 'Raid 2-8812 · attacker left', severity: 'info' }] },
    { id: 'fl-2', t_ms: now - 12 * 60000, actor: 'ORDER', order: 'Harvest', subject: { kind: 'order', id: 'Harvest', label: 'Harvest' }, words: 'refined 44α on Ashfall', door: { label: 'Order', kind: 'order', id: 'Harvest' }, tally: { signed: 3, refused: 0 } },
    { id: 'fl-3', t_ms: now - 30 * 60000, actor: 'YOU', subject: { kind: 'system', id: 'signing', label: 'Signing' }, words: 'refine refused · insufficient charge', severity: 'notice', more: { code: 5, words: 'insufficient charge' } },
    { id: 'fl-4', t_ms: now - 50 * 60000, actor: 'GUILD', subject: { kind: 'player', id: '1-1075' }, words: '1-1075 asked to join', route: 'join_request' },
    { id: 'fl-5', t_ms: now - 26 * H, actor: 'AGENT', subject: { kind: 'player', id: '1-2207', label: 'Kestrin' }, words: 'set Kestrin · 1-2207 to Rival', severity: 'notice' },
    { id: 'fl-6', t_ms: now - 27 * H, actor: 'ORDER', order: 'Build', words: 'quiet routing line', quiet: true },
  ];
  /* A day on a live account (2026-12-11): a sweep every ten minutes, the web board switched on and off by whatever
     reads it, the same alert printed twice in a second, one Order an agent switched off (with its way back), one raid. */
  const sweep = (i, a, n) => ({ id: 'sw-' + i, t_ms: now - (3 + i * 10) * 60000, actor: 'ORDER', order: 'Sweep', refs: [{ id: '1-194', kind: 'player' }], severity: 'notice', subject: { id: 'Sweep', kind: 'order', label: 'Sweep' }, door: { id: 'Sweep', kind: 'order', label: 'Order' }, words: 'swept ' + a + 'α from 25 player(s) to you · ' + n + ' still over threshold' });
  const board = (i, on) => ({ id: 'wb-' + i, t_ms: now - (5 + i * 9) * 60000, actor: 'AGENT', severity: 'notice', subject: { id: 'access', kind: 'system', label: 'Access' }, door: { id: 'system/access', kind: 'section', label: 'Access' }, words: 'turned the web dashboard ' + (on ? 'on' : 'off') });
  const alert = (id, ago) => ({ id, t_ms: now - ago, actor: 'REGISTRY', severity: 'notice', subject: { id: '1-194', kind: 'player' }, door: { id: 'system/power', kind: 'section', label: 'Power' }, words: 'alert · Power utilization crossed 80% — now at 84% (141.01MW/166.95MW)' });
  const busy = [
    ...Array.from({ length: 45 }, (_, i) => sweep(i, i % 2 ? 26 : 25, 587 - i * 5)),
    ...Array.from({ length: 6 }, (_, i) => board(i, i % 2 === 0)),
    alert('al-1', 61 * 60000), alert('al-2', 61 * 60000 + 400), alert('al-3', 3 * H),
    { id: 'ag-1', t_ms: now - 40 * 60000, actor: 'AGENT', subject: { id: 'harvest', kind: 'order', label: 'Harvest' }, words: 'switched Order Harvest off', inverse: { act: 'orders_revert', args: { rev: 3 }, label: 'Undo' }, more: { rev: 3 } },
    { id: 'gd-1', t_ms: now - 44 * 60000, actor: 'YOU', subject: { kind: 'struct', id: '5-44', label: 'Tank' }, words: 'set guard · Tank 5-44 guards 5-31', inverse: { label: 'Undo (Clear guard)', act: 'defense_clear', args: { player: '1-194', defender_id: '5-44' }, charge: 1, until_block: 2612470 } },
    { id: 'dc-1', t_ms: now - 70 * 60000, actor: 'ORDER', order: 'Damage control', severity: 'important', words: 'clock stalled · no sync for 45 s' },
    { id: 'rd-1', t_ms: now - 9 * H, actor: 'ORDER', order: 'Raid', subject: { kind: 'raid', id: '2-8840' }, refs: [{ kind: 'planet', id: '2-8840' }], words: 'raid on 2-8840 landed · 273 ore taken', route: 'raid_outcome', fold_key: 'raid:2-8840' },
  ].sort((a, b) => b.t_ms - a.t_ms);
  function feedLines(a) {
    if (a.scope && !/^(me|armada|galaxy|guild:0-\d+)$/.test(a.scope)) return { lines: [], error: "unknown scope '" + a.scope + "' (me, armada, guild:<id>, galaxy)" };
    let out = copy(lines);
    if (a.actor) { const m = /^ORDER (.+)$/i.exec(a.actor); out = out.filter(l => (m ? l.actor === 'ORDER' && (l.order || '').toLowerCase() === m[1].toLowerCase() : l.actor === a.actor)); }
    if (a.subject) out = out.filter(l => (l.subject && l.subject.id === a.subject.id) || (l.refs || []).some(r => r.id === a.subject.id));
    if (a.until_ms) out = out.filter(l => l.t_ms <= a.until_ms);
    if (a.since_ms) out = out.filter(l => l.t_ms >= a.since_ms);
    if (a.scope === 'armada') out = out.filter(l => l.actor !== 'GUILD');
    return { lines: out, names: copy(feedNames), left_at_ms: now - 2 * H, scope: a.scope };
  }
  /* What feed.rs names_for knows about the ids the lines show: a player by name and guild, a planet, fleet or
     struct by its owner. An id nothing is known about is absent. */
  const feedNames = { '1-88': { name: 'Kestrel', guild: '0-3', guild_name: 'Cinder Works' }, '2-8812': { owner: '1-194', owner_name: 'Marklifer', guild: '0-1', guild_name: 'Orbital Hydro' },
    '5-44': { owner: '1-194', owner_name: 'Marklifer', guild: '0-1', guild_name: 'Orbital Hydro', type: 'Tank' }, '1-2207': { name: 'Kestrin', guild: '0-3', guild_name: 'Cinder Works' },
    '2-8840': { owner: '1-881', owner_name: 'Trendy', guild: '0-20', guild_name: 'SN Corp' }, '1-194': { name: 'Marklifer', guild: '0-1', guild_name: 'Orbital Hydro' } };
  /* The live-shaped samples, for a suite to hand to a boot. */
  window.__INTEL__ = { busy, liveFrames, lookups, feedNames };
  const HASH = 'A1B2C3D4'.repeat(8);
  const tx = { queue: null, queue_error: null, history_error: null, order_scope: null,
    names: { '1-4127': { name: 'Vanta-017', guild: '0-1', guild_name: 'Orbital Hydro' }, '1-4266': { name: 'Vanta-018' }, '5-932934': { owner: '1-4127', owner_name: 'Vanta-017', guild: '0-1', guild_name: 'Orbital Hydro', type: 'Ore Refinery' } },
    history: [
    /* A Cluster act is filed under the struct it signs for (T14). */
    { ts_ms: now - 30000, context: 'crew:5-932934', action: '/structs.structs.MsgStructOreRefineryComplete', order: null, player_id: '5-932934', attempt: 1, outcome: 'success', tx_hash: null, code: null, raw_error: null, translated: null, duration_ms: 300, accepted_at_ms: null, record_id: '9002' },
    { ts_ms: now - 60000, context: 'auto_harvest:1-4127', action: '/structs.structs.MsgStructOreMinerComplete', order: { id: 'harvest', name: 'Harvest' }, player_id: '1-4127', attempt: 1, outcome: 'success', tx_hash: HASH, code: null, raw_error: null, translated: null, duration_ms: 812, accepted_at_ms: null, record_id: '9001' },
    { ts_ms: now - 120000, context: 'auto_build:1-4266', action: '/structs.structs.MsgStructBuildInitiate', order: { id: 'build', name: 'Build' }, player_id: '1-4266', attempt: 2, outcome: 'chain_error', tx_hash: null, code: 2021, raw_error: 'failed to execute message; message index: 0: insufficient charge', translated: 'Not enough charge (0 of 5).', duration_ms: 430, accepted_at_ms: null, record_id: '8999' },
    { ts_ms: now - 180000, context: 'auto_sweep:1-4390', action: '/structs.structs.MsgPlayerSend', order: null, player_id: '1-4390', attempt: 1, outcome: 'settle_failed', tx_hash: 'C3D4E5F6'.repeat(8), code: 5, raw_error: 'insufficient funds', translated: null, duration_ms: 600, accepted_at_ms: now - 185000, record_id: '8990' }] };
  const t0 = now - 2 * H;
  /* viz_timeline (viz.rs): `window` is the shield-open spans, `window_word` the time window read; `raid` names the
     newest raid and when it ran; `names` what this install knows about the ids. */
  const timeline = { planet: '2-8840', scope: 'armada', window: [{ from_ms: t0 + 9 * 60000, from_block: 2611150, to_ms: t0 + 31 * 60000, to_block: 2611370, state: 'open' }], window_word: '7d', source: 'record', frames: 12, odds: null,
    raid: { fleet: '9-194', raider: '1-194', defender: '1-881', raider_guild: '0-1', defender_guild: '0-3', side: 'us', from_ms: t0, from_block: 2611060, from: 'arrival', to_ms: t0 + 31 * 60000, after_ms: null, live: false, took_ms: 31 * 60000 },
    planet_owner: '1-881', planet_owner_guild: '0-3', names: { players: { '1-194': 'Marklifer', '1-881': 'Kestrel' }, guilds: { '0-1': 'Orbital Hydro', '0-3': 'Cinder Works' } },
    lanes: [{ ambit: 'space', marks: [
      { t_ms: t0 + 4 * 60000, block: 2611100, side: 'us', attacker: '1-194', attacker_struct: '5-21', attacker_type: 'Command Ship', target: '1-881', target_struct: '5-33138', target_type: 'Command Ship', hp_before: 6, hp_after: 3, destroyed: false, countered: false, evaded: false, blocked: false },
      { t_ms: t0 + 6 * 60000, block: 2611120, side: 'us', attacker: '1-194', attacker_struct: '5-21', attacker_type: 'Command Ship', target: '1-881', target_struct: '5-33138', target_type: 'Command Ship', hp_before: 3, hp_after: 0, destroyed: true, countered: false, evaded: false, blocked: false },
      { t_ms: t0 + 5 * 60000, block: 2611110, side: 'us', attacker: '1-194', attacker_struct: '5-12', attacker_type: 'Starfighter', target: '1-881', target_struct: '5-33139', target_type: 'Starfighter', hp_before: 3, hp_after: 1, destroyed: false, countered: true, evaded: false, blocked: false }] },
    { ambit: 'air', marks: [] },
    { ambit: 'land', marks: [{ t_ms: t0 + 8 * 60000, block: 2611140, side: 'them', attacker: '1-881', attacker_struct: '5-33140', attacker_type: 'Tank', target: '1-194', target_struct: '5-17', target_type: 'SAM Launcher', hp_before: 2, hp_after: 0, destroyed: true, countered: false, evaded: false, blocked: false }] },
    { ambit: 'water', marks: [] }],
    fleet: [{ t_ms: t0, block: 2611060, kind: 'arrived', fleet: '9-194', owner: '1-194' }],
    proof: [{ from_ms: t0 + 12 * 60000, from_block: 2611180, to_ms: t0 + 28 * 60000, to_block: 2611340 }],
    ends: [{ t_ms: t0 + 31 * 60000, block: 2611370, status: 'raidSuccessful', outcome: 'landed', fleet: '9-194', raider: '1-194', defender: '1-881', side: 'us', seized_ore_g: 912 }] };
  /* The raid the review read (REVIEW_2 fix-first 1 and 2), shaped like the record of 2-111085: the owner's own fleet
     came home fifteen hours before; an earlier raid by somebody else ended the day before; ours arrived, lost six
     attackers to return fire (five to the Command Ship's counter, one to the planet's cannon), destroyed three
     structs and a fourth that was blocking, and left 52 minutes later. */
  const r0 = now - 26 * H, mk = (min, side, o) => Object.assign({ t_ms: r0 + min * 60000, block: 2590000 + min * 10, side, hp_before: 3, hp_after: 3, destroyed: false, countered: false, evaded: false, blocked: false,
    attacker_destroyed: false, blocker_struct: null, blocker_type: null, blocker_destroyed: false }, side === 'us' ? { attacker: '1-2155', target: '1-303' } : { attacker: '1-303', target: '1-2155' }, o);
  const reviewed = { planet: '2-111085', scope: 'armada', window: [], window_word: '7d', source: 'record', frames: 31, odds: null,
    raid: { fleet: '9-2155', raider: '1-2155', defender: '1-303', raider_guild: '0-1', defender_guild: '0-20', side: 'us', from_ms: r0, from_block: 2590000, from: 'arrival', to_ms: r0 + 52 * 60000, after_ms: r0 - 9 * H, live: false, took_ms: 52 * 60000 },
    planet_owner: '1-303', planet_owner_guild: '0-20', names: { players: { '1-2155': 'Beverly-Mwangi', '1-303': 'Trendy' }, guilds: { '0-1': 'Orbital Hydro', '0-20': 'SN Corp' } },
    lanes: [{ ambit: 'space', marks: [
      /* Before this raid: an earlier raider's kill, and the owner's own shot at them. Not ours, not this raid. */
      mk(-10 * 60, 'them', { attacker: '1-14720', attacker_struct: '5-800', attacker_type: 'Battleship', target: '1-303', target_struct: '5-801', target_type: 'Frigate', destroyed: true }),
      mk(4, 'us', { attacker_struct: '5-939001', attacker_type: 'Starfighter', target_struct: '5-900100', target_type: 'Command Ship', hp_before: 6, hp_after: 5, countered: true, attacker_destroyed: true }),
      mk(9, 'us', { attacker_struct: '5-939002', attacker_type: 'Starfighter', target_struct: '5-900100', target_type: 'Command Ship', hp_before: 5, hp_after: 5, blocked: true, blocker_struct: '5-939896', blocker_type: 'Frigate', blocker_destroyed: true, attacker_destroyed: true }),
      mk(14, 'us', { attacker_struct: '5-939003', attacker_type: 'High Altitude Interceptor', target_struct: '5-900101', target_type: 'Battleship', hp_before: 2, hp_after: 0, destroyed: true, attacker_destroyed: true }),
      mk(21, 'us', { attacker_struct: '5-939004', attacker_type: 'Starfighter', target_struct: '5-900100', target_type: 'Command Ship', hp_before: 5, hp_after: 4, countered: true, attacker_destroyed: true })] },
    { ambit: 'air', marks: [] },
    { ambit: 'land', marks: [
      mk(30, 'us', { attacker_struct: '5-939005', attacker_type: 'Tank', target_struct: '5-900102', target_type: 'Tank', hp_before: 1, hp_after: 0, destroyed: true }),
      mk(31, 'us', { attacker_struct: '5-939005', attacker_type: 'Tank', target_struct: '5-900103', target_type: 'SAM Launcher', hp_before: 2, hp_after: 1, attacker_destroyed: true }),
      mk(40, 'us', { attacker_struct: '5-939006', attacker_type: 'Mobile Artillery', target_struct: '5-900104', target_type: 'Tank', hp_before: 2, hp_after: 0, destroyed: true, countered: true, attacker_destroyed: true })] },
    { ambit: 'water', marks: [] }],
    fleet: [{ t_ms: r0 - 15 * H + 8 * 60000, block: 2580000, kind: 'arrived', fleet: '9-303', owner: '1-303' }, { t_ms: r0, block: 2590000, kind: 'arrived', fleet: '9-2155', owner: '1-2155' }, { t_ms: r0 + 52 * 60000, block: 2590520, kind: 'left', fleet: '9-2155', owner: '1-2155' }],
    proof: [],
    ends: [{ t_ms: r0 - 9 * H, block: 2584000, status: 'attackerDefeated', outcome: 'defeated', fleet: '9-14720', raider: '1-14720', defender: '1-303', side: 'neither', seized_ore_g: null },
      { t_ms: r0 + 52 * 60000, block: 2590520, status: 'attackerRetreated', outcome: 'left', fleet: '9-2155', raider: '1-2155', defender: '1-303', side: 'us', seized_ore_g: 0 }] };

  /* Record. A counter that is absent was not observed; 0 is a real zero. */
  const achievements = { player_id: '1-194', height: 2612440, coverage: { combat: 'full' }, unavailable: { ledger: 'Guild API 401: login required' },
    counters: { ore_mined: 1200000, ore_seized: 4120, ore_forfeited: 212, planets_drained: 2, raids_launched: 19, raids_initiated: 19, raids_won: 12, raids_repelled: 4, alpha_refined: 900000000, shots_fired: 1210, damage_dealt: 238, damage_taken: 64, kills: 41, cmd_kills: 4, structs_lost: 29, damage_blocked: 0, structs_built: 112, feat_breach_kill: 1, feat_double_tap: 0 },
    hulls: [{ type: 'Battleship', built: 6, lost: 1, kills: 12, damage: 44, destroyed: 3 }, /* Real shape (2026-12-12): a hull's BUILT counts the builds whose struct can still be named, so it can be fewer than its LOST. */
      { type: 'Starfighter', built: 8, lost: 12, kills: 9, damage: 31, destroyed: 8 }, { type: 'Tank', built: 22, lost: 9, kills: 5, damage: 18, destroyed: 6 },
      { type: 'Command Ship', built: 2, lost: 1, kills: 4, damage: 19, destroyed: 4 }, { type: 'Ore Extractor', built: 40, lost: 6, kills: null, damage: null, destroyed: 3 }, { type: 'Ore Refinery', built: 28, lost: 9, kills: null, damage: null, destroyed: 1 }],
    ambits: { damage: { land: 18, water: 0, air: 0, space: 94 }, kills: { land: 5, space: 25 } } };
  const profile = id => ({ player_id: id, entity: { Player: { id, index: id.slice(2), guildId: '0-1', substationId: '4-3', creator: 'structs1q8', primaryAddress: 'structs1q8', planetId: '2-223', fleetId: '9-' + id.slice(2), name: id === '1-194' ? 'Marklifer' : 'Tern', pfpClientRenderAttributes: null },
    gridAttributes: { ore: '12', capacity: '8000', load: '500', structsLoad: '7' }, playerInventory: { rocks: { denom: 'ore', amount: '12' } } },
  guild: { id: '0-1', name: 'Orbital Hydro', tag: 'OH' }, ore_stats: { player_id: id, mined: '1200000', seized: '4120', forfeited: '212' }, planets_completed: { count: 2 }, raids_launched: { count: 19 }, activity: null, infusions: null, allocations: null });
  const harm = { window: '30d', from_ms: now - 30 * D, to_ms: now, heard: true, slots: 120, first_ms: now - 40 * D, last_slot_ms: now - H, block_ms: 5900, ours: ['0-1'], stories: [], guilds: [
    { guild_id: '0-3', name: 'Cinder Works', standing: 'rival', raids_by: { landed: 9, defeated: 2, left: 1, voided: 0 }, raids_on: { landed: 4, repelled: 3, left: 0, voided: 0 }, ore_taken_g: 3100, ore_lost_g: 212, structs_by_us: 30, structs_by_them: 22, erased_dealt: 0, erased_by_fire: 0, erased_their_own_act: 0, alpha_paid_out_ualpha: 0, alpha_paid_in_ualpha: 0 },
    { guild_id: '0-9', name: 'Dockside', raids_by: { landed: 1, defeated: 0, left: 0, voided: 0 }, raids_on: { landed: 3, repelled: 0, left: 0, voided: 0 }, ore_taken_g: 1020, ore_lost_g: 0, structs_by_us: 11, structs_by_them: 7, erased_dealt: 0, erased_by_fire: 0, erased_their_own_act: 0, alpha_paid_out_ualpha: 0, alpha_paid_in_ualpha: 0 },
    { guild_id: '0-7', name: 'Tidewright', raids_by: { landed: 0, defeated: 0, left: 0, voided: 0 }, raids_on: { landed: 0, repelled: 0, left: 0, voided: 0 }, ore_taken_g: 0, ore_lost_g: 0, structs_by_us: 0, structs_by_them: 0, erased_dealt: 0, erased_by_fire: 0, erased_their_own_act: 0, alpha_paid_out_ualpha: 0, alpha_paid_in_ualpha: 0 }] };
  const records = {
    '1-61': { Player: { id: '1-61', index: '61', guildId: '0-1', substationId: '4-3', creator: 'structs1abc', primaryAddress: 'structs1abc', planetId: '2-223', fleetId: '9-61', name: 'Tern', pfpClientRenderAttributes: '' }, gridAttributes: { ore: '12', fuel: '0', capacity: '8000', load: '500', structsLoad: '7', power: '0', connectionCapacity: '0', lastAction: '2612400', nonce: '3' }, playerInventory: { rocks: { denom: 'ore', amount: '12' } }, halted: false },
    '2-223': { Planet: { id: '2-223', maxOre: '5', creator: 'structs1q8hx0f6cz7y2m3n4p5r6s7t8u9v0w1x2y3z4a5', owner: '1-61', space: ['5-9', '', ''], air: ['', '', ''], land: ['5-1', '', '', ''], water: ['', '', ''], spaceSlots: '4', airSlots: '4', landSlots: '4', waterSlots: '4', status: 'active', locationListStart: '9-194', locationListLast: '9-194', locationListCount: '1', allocationPointerStart: '0', allocationPointerEnd: '0' }, gridAttributes: { ore: '3' }, planetAttributes: { planetaryShield: '80', blockStartRaid: '2612000', repairNetworkQuantity: '0', defensiveCannonQuantity: '0' } },
  };

  Object.assign(window.__FIX__, {
    mcp_game_stats_snapshot: snapshot,
    mcp_contest: { running },
    terminal_influence: influence,
    terminal_influence_me: { player_id: '1-194', standing: { guild_id: '0-1', rank: 31, points: '900', overall_points: '900', unique_planets: '3', held_planets: '183', sectors: [{ sector: 999, points: '900', unique_planets: '3', held_planets: '183' }] } },
    terminal_influence_hunt: { rows: [{ planet_id: '2-4410', influence_points: 300, username: 'Kestrel', tag: 'CW', guild_name: 'Cinder Works', ore: 2410, sector: 127 }], searcher: '1-194', page: 0 },
    mcp_raids: { raids: [
      { planet_id: '2-8812', fleet_id: '9-880', status: 'initiated', updated_ms: now - 60000, seized_ore: 0, defender: '1-194', attacker: '1-88', our_side: 'defender', live: true, stale: false, shield: { planetary_shield: 62, block_start_raid: 2612400, defenses_secure: null } },
      { planet_id: '2-4410', fleet_id: '9-194', status: 'raidSuccessful', updated_ms: now - 2 * H, seized_ore: 912, defender: '1-88', attacker: '1-194', our_side: 'attacker', live: false, stale: false }],
    live: 1, ours: 2, finished: 1, unidentified: 0, height: 2612440, stale_after_ms: 3600000, fetched_at_ms: now, spectators: 0 },
    mcp_raid_view_open: null,
    terminal_chart_catalog: catalog,
    terminal_chart_series: chartSeries,
    terminal_charts: () => copy(saved),
    terminal_chart_save: a => { saved = saved.filter(r => r.name !== a.name).concat([{ name: a.name, params: a.params, word: a.word || null, saved_ms: now }]).sort((x, y) => x.name.localeCompare(y.name)); return { ok: true, name: a.name, word: a.word || null, charts: copy(saved) }; },
    terminal_chart_delete: a => { if (!saved.some(r => r.name === a.name)) throw new Error('no chart called "' + a.name + '"'); saved = saved.filter(r => r.name !== a.name); return { ok: true, charts: copy(saved) }; },
    terminal_onboarding: onboarding,
    mcp_health: health,
    viz_health: vizHealth,
    export_log_bundle: { path: '/Users/you/Downloads/structs-2026-12-11-log.zip', bytes: 24536000, mb: 23.4 },
    mcp_grass_recent: { events: frames, categories: ['fleet_depart', 'raid_status', 'refined', 'sent', 'struct_health', 'struct_status'], lookups: { players: { '1-88': 'Kestrel' }, guilds: { '0-1': 'Orbital Hydro' } } },
    mcp_notify_routes: () => copy(routes),
    mcp_notify_route_set: a => { const r = routes.rows.find(x => x.row === a.row); if (!r) throw new Error("unknown notification row '" + a.row + "'"); if (r.dests[a.dest].locked) throw new Error(r.label + ' · Alert is always on'); r.dests[a.dest].on = !!a.on; return copy(routes); },
    mcp_feed_lines: feedLines,
    mcp_orders_revert: a => ({ rev: 9, order_id: 'harvest', changes: [], reverted: a.rev }),
    mcp_struct_act: a => 'sent ' + a.action,
    mcp_tx_snapshot: tx,
    terminal_tx_receipt: a => ({ hash: a.tx_hash.toUpperCase(), height: '2612431', gas_used: '84210', fees: [], code: 0, codespace: '', error: null, messages: [{ type: '/structs.structs.MsgStructOreMinerComplete', identity: { label: 'Creator', address: 'structs1abc', player_id: '1-4127', name: 'Vanta-017' } }] }),
    viz_timeline: a => { if (a.planet === '2-111085') return copy(reviewed); if (a.planet && a.planet !== '2-8840') return { planet: a.planet, scope: 'armada', raid: null, window: [], window_word: '7d', source: 'record', frames: 0, lanes: [], fleet: [], proof: [], ends: [], odds: null, planet_owner: null, planet_owner_guild: null, names: { players: {}, guilds: {} } }; return copy(timeline); },
    terminal_achievements: a => { if (!/^1-\d+$/.test(a.player)) throw new Error(a.player + ' is not a player id'); return Object.assign(copy(achievements), { player_id: a.player }, a.player === '1-61' ? { coverage: { combat: 'none' }, counters: { raids_won: 0 }, hulls: [], unavailable: {} } : {}); },
    mcp_player_profile: a => profile(a.player),
    mcp_harm: harm,
    mcp_player_search: a => ({ results: /tern/i.test(a.query) ? [{ player_id: '1-61', username: 'Tern', guild_id: '0-1', guild_name: 'Orbital Hydro', pfp: null, planet_id: '2-223', planet_name: 'Oymop Major', fleet_id: '9-61' }, { player_id: '1-62', username: 'Ternary', guild_id: '0-44', pfp: null, planet_id: '2-8812', fleet_id: '9-62' }] : [] }),
    /* What the app observes at a planet now (raid_view.rs): the summary Lookup leads with. */
    mcp_raid_state: a => (a.planetId === '2-223' ? { generation: 4, catalog: [], snapshot: { planet_id: '2-223', planet_observed: true, local_owners: {}, owner: '1-61', owner_name: 'Tern', owner_pfp: null, owner_overloaded: false, owner_defenses_secure: false,
      planetary_shield: 80, block_start_raid: 2612000, raid_status: 'shieldsVulnerable', raiding_fleet: '9-880', raider_id: '1-88', raider_name: 'Kestrel', fleets: ['9-194', '9-880'], slots: { space: 4, air: 4, land: 4, water: 4 },
      structs: [{ id: '5-9', category: 'planet', destroyed: false }, { id: '5-1', category: 'planet', destroyed: false }], stored_ore: 4096, height: 2612440, fetched_at_ms: now, warning: null } }
      : { generation: 1, snapshot: { planet_id: a.planetId, planet_observed: false, warning: 'planet unavailable: object not found' }, catalog: [] }),
    mcp_object_records: a => ({ source: 'Configured chain LCD', records: a.ids.map(id => (records[id] ? { id, path: '/structs/x/' + id, record: copy(records[id]), height: 2612440, server_time: now }
      : { id, path: '/structs/x/' + id, error: 'API returned 500 Internal Server Error: {"code":2, "message":"codespace structs code 1050: object not found", "details":[]}', absent: true })) }),
  });
})();
