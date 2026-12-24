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
    verdict: { verdict: 'degraded', word: 'Degraded', words: 'relay 2', line: 'System degraded · relay 2', ok: 6, of: 7, ok_of: '6 of 7 OK', at_ms: now - 4000, parts: [
      part('clock', 'Clock', 'relays', 'ok', 'OK', ['block 2,612,440'], { at_ms: now - 4000 }), part('relay1', 'Relay 1', 'relays', 'ok', 'OK', ['2 blocks behind']),
      part('rules', 'Game rules', 'relays', 'ok', 'OK', ['v0.24.0']),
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
    { id: 'fl-2', t_ms: now - 12 * 60000, actor: 'ORDER', order: 'Harvest', subject: { kind: 'order', id: 'Harvest', label: 'Harvest' }, words: 'refined 44g on Ashfall', door: { label: 'Order', kind: 'order', id: 'Harvest' }, tally: { signed: 3, refused: 0 } },
    { id: 'fl-3', t_ms: now - 30 * 60000, actor: 'YOU', subject: { kind: 'system', id: 'signing', label: 'Signing' }, words: 'refine refused · insufficient charge', severity: 'notice', more: { code: 5, words: 'insufficient charge' } },
    { id: 'fl-4', t_ms: now - 50 * 60000, actor: 'GUILD', subject: { kind: 'player', id: '1-1075' }, words: '1-1075 asked to join', route: 'join_request' },
    { id: 'fl-5', t_ms: now - 26 * H, actor: 'AGENT', subject: { kind: 'player', id: '1-2207', label: 'Kestrin' }, words: 'set Kestrin · 1-2207 to Rival', severity: 'notice' },
    { id: 'fl-6', t_ms: now - 27 * H, actor: 'ORDER', order: 'Build', words: 'quiet routing line', quiet: true },
  ];
  /* A day on a live account (2026-12-11): a sweep every ten minutes, the web board switched on and off by whatever
     reads it, the same alert printed twice in a second, one Order an agent switched off (with its way back), one raid. */
  const sweep = (i, a, n) => ({ id: 'sw-' + i, t_ms: now - (3 + i * 10) * 60000, actor: 'ORDER', order: 'Sweep', refs: [{ id: '1-194', kind: 'player' }], severity: 'notice', subject: { id: 'Sweep', kind: 'order', label: 'Sweep' }, door: { id: 'Sweep', kind: 'order', label: 'Order' }, words: 'swept ' + a + 'g from 25 player(s) to you · ' + n + ' still over threshold' });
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

  /* ── The dossier's cast (fictional): MERIDIAN of OUTER HARBOUR is you (1-194); KESTREL of TIDEWRIGHT (1-88) is a
     rival whose planet is open; GANNET-012 (1-4410) is a replicant of yours whose guild serves no combat record.
     A counter that is absent was not observed; 0 is a real zero. Alpha counters are μAlpha. */
  const MINE = { raids_won: 12, raids_launched: 19, ore_seized: 4120, kills: 41, cmd_kills: 4, fleet_kills: 29, ground_kills: 12, counter_kills: 2, defender_kills: 0,
    damage_dealt: 312, shots_fired: 188, smart_damage: 96, ballistic_damage: 216, damage_from_space: 136, damage_from_air: 68, damage_from_land: 55, damage_from_water: 53,
    raids_repelled: 7, damage_blocked: 64, damage_absorbed: 0, evaded_jam: 0, evaded_stealth: 22, evaded_other: 0,
    alpha_refined: 2418000000, ore_mined: 28410, alpha_infused: 1900000000, planets_drained: 1, structs_built: 112,
    feat_breach_kill: 0, feat_dry_well: 0, feat_double_tap: 0, feat_payback: 1, armour_piercer: 0, ore_forfeited: 212, structs_lost: 9, damage_taken: 140 };
  const THEIRS = { raids_won: 264, raids_launched: 402, ore_seized: 96400, kills: 212, cmd_kills: 31, fleet_kills: 148, ground_kills: 64, counter_kills: 9, defender_kills: 4,
    damage_dealt: 1840, shots_fired: 2310, smart_damage: 620, ballistic_damage: 1220, damage_from_space: 910, damage_from_air: 520, damage_from_land: 290, damage_from_water: 120,
    raids_repelled: 7, damage_blocked: 210, damage_absorbed: 0, evaded_jam: 0, evaded_stealth: 140, evaded_other: 18,
    alpha_refined: 38000000, ore_mined: 2400, alpha_infused: 12000000, planets_drained: 0, structs_built: 96,
    feat_breach_kill: 1, feat_dry_well: 6, feat_double_tap: 2, feat_payback: 0, armour_piercer: 1, ore_forfeited: 3310, structs_lost: 58, damage_taken: 2060 };
  /* COMBAT NOT RECORDED: only the ledger's counters are known. */
  /* An industrial player who has fought a little (HALYARD, 1-707): 10 of 33, most counters read at zero, no feats, no losses. */
  const INDUSTRIAL = { raids_won: 0, raids_launched: 0, ore_seized: 0, kills: 4, cmd_kills: 1, fleet_kills: 4, ground_kills: 0, counter_kills: 0, defender_kills: 0,
    damage_dealt: 17, shots_fired: 0, smart_damage: 0, ballistic_damage: 17, damage_from_space: 2, damage_from_air: 0, damage_from_land: 15, damage_from_water: 0,
    raids_repelled: 0, damage_blocked: 0, damage_absorbed: 0, evaded_jam: 0, evaded_stealth: 0, evaded_other: 0,
    alpha_refined: 135000000, ore_mined: 136, alpha_infused: 0, planets_drained: 27, structs_built: 234,
    feat_breach_kill: 0, feat_dry_well: 0, feat_double_tap: 0, feat_payback: 0, armour_piercer: 0, ore_forfeited: 0, structs_lost: 0, damage_taken: 0 };
  const REPL = { raids_won: 14, raids_launched: 22, ore_seized: 5200, alpha_refined: 4000000, ore_mined: 310, alpha_infused: 0, planets_drained: 0, ore_forfeited: 0 };
  /* Busiest first, as the record serves them. A hull's BUILT counts the builds whose struct can still be named, so it can be fewer than its LOST. */
  const HULLS = [['Battleship', 6, 1, 9, 64, 2], ['Starfighter', 14, 2, 7, 52, 8], ['Stealth Bomber', 8, 1, 6, 44, 3], ['Cruiser', 6, 0, 5, 36, 2], ['Command Ship', 2, 1, 4, 20, 4], ['Mobile Artillery', 7, 1, 3, 28, 2],
    ['Tank', 12, 2, 2, 19, 3], ['Pursuit Fighter', 9, 1, 2, 15, 3], ['Destroyer', 8, 0, 1, 17, 1], ['High Altitude Interceptor', 5, 0, 1, 9, 0], ['SAM Launcher', 4, 0, 1, 8, 1], ['Ore Extractor', 3, 12, null, null, 3], ['Ore Refinery', 28, 9, null, null, 1]]
    .map(([type, built, lost, kills, damage, destroyed]) => ({ type, built, lost, kills, damage, destroyed }));
  const RECORDS = {
    '1-194': { coverage: { combat: 'full' }, unavailable: {}, counters: MINE, hulls: HULLS, ambits: { damage: { space: 136, air: 68, land: 55, water: 53 }, kills: { space: 20, air: 9, land: 6, water: 6 } } },
    '1-88': { coverage: { combat: 'full' }, unavailable: {}, counters: THEIRS, hulls: [{ type: 'Cruiser', built: 4, lost: 2, kills: 31, damage: 90, destroyed: 5 }], ambits: { damage: { water: 90 }, kills: { water: 31 } } },
    '1-4410': { coverage: { combat: 'none' }, unavailable: {}, counters: REPL, hulls: [], ambits: { damage: {}, kills: {} } },
    '1-61': { coverage: { combat: 'none' }, unavailable: {}, counters: { raids_won: 0 }, hulls: [], ambits: { damage: {}, kills: {} } },
    '1-707': { coverage: { combat: 'full' }, unavailable: {}, counters: INDUSTRIAL, hulls: [{ type: 'Tank', built: 3, lost: 0, kills: 3, damage: 15, destroyed: 0 }, { type: 'Command Ship', built: 1, lost: 0, kills: 1, damage: 2, destroyed: 0 },
      { type: 'Ore Extractor', built: 118, lost: 0, kills: null, damage: null, destroyed: 0 }, { type: 'Ore Refinery', built: 112, lost: 0, kills: null, damage: null, destroyed: 0 }], ambits: { damage: { space: 2, air: 0, land: 15, water: 0 }, kills: { space: 1, air: 0, land: 3, water: 0 } } },
  };
  const PEOPLE = {
    '1-194': { name: 'Meridian', guildId: '0-1', guildRank: '4', planetId: '2-223', fleetId: '9-194', substationId: '4-12', address: 'structs1q8d7meridian0k4f2a',
      grid: { ore: '412', capacity: '0', load: '21000', structsLoad: '4000', lastAction: '2612350' }, alpha: '2418000000' },
    '1-88': { name: 'Kestrel', guildId: '0-2', guildRank: '3', planetId: '2-8840', fleetId: '9-88', substationId: '', address: 'structs1kestrel0q9x2m7',
      grid: { ore: '124', capacity: '9000000', load: '1200000', structsLoad: '6000000', lastAction: '2611240' }, alpha: '250000000' },
    '1-4410': { name: 'Gannet-012', guildId: '0-1', guildRank: '96', planetId: '2-5512', fleetId: '9-4410', substationId: '4-12', address: 'structs1gannet012',
      grid: { ore: '61', capacity: '0', load: '10000', structsLoad: '0', lastAction: '2610040' }, alpha: '2000000' },
    '1-61': { name: 'Marrow', guildId: '0-2', guildRank: '1', planetId: '2-611', fleetId: '9-61', substationId: '', address: 'structs1marrow', grid: { ore: '71', capacity: '8000', load: '500', structsLoad: '7', lastAction: '2612400' }, alpha: '12000000' },
    '1-707': { name: 'Halyard', guildId: '0-2', guildRank: '6', planetId: '', fleetId: '', substationId: '', address: 'structs1halyard', grid: { ore: '0', capacity: '0', load: '900', structsLoad: '0', lastAction: '2612300' }, alpha: '135000000' },
    '1-62': { name: 'Tidemark', guildId: '0-2', guildRank: '4', planetId: '', fleetId: '', substationId: '', address: 'structs1tidemark', grid: {}, alpha: '0' },
    '1-12': { name: 'Sable', guildId: '0-1', guildRank: '1', planetId: '2-17', fleetId: '9-12', substationId: '4-12', address: 'structs1sable', grid: { ore: '0', capacity: '0', load: '100', structsLoad: '0', lastAction: '2612430' }, alpha: '9120000000' },
  };
  const GUILDS = { '0-1': { name: 'Outer Harbour', tag: 'OHB', owner: '1-12' }, '0-2': { name: 'Tidewright', tag: 'TW', owner: '1-61' }, '0-9': { name: 'Cinder Works', tag: 'CW', owner: '1-900' } };
  const entity = id => { const p = PEOPLE[id]; return { Player: { id, index: id.slice(2), guildId: p.guildId, guildRank: p.guildRank, substationId: p.substationId, creator: p.address, primaryAddress: p.address, planetId: p.planetId, fleetId: p.fleetId, name: p.name, pfpClientRenderAttributes: null },
    gridAttributes: copy(p.grid), playerInventory: { rocks: { denom: 'ualpha', amount: p.alpha } } }; };
  function profile(id) {
    if (!PEOPLE[id]) throw new Error('rpc error: object not found');
    const p = PEOPLE[id], g = GUILDS[p.guildId];
    return { player_id: id, entity: entity(id), guild: g ? { id: p.guildId, guild_id: p.guildId, name: g.name, tag: g.tag } : null, ore_stats: { player_id: id, mined: '28410', seized: '4120', forfeited: '212' }, planets_completed: { count: 2 }, raids_launched: { count: 19 }, activity: null, infusions: null, allocations: null };
  }
  /* What the app observes at a planet now (raid_view.rs). Kestrel's is OPEN: her Command Ship is away with the fleet. */
  const unit = (id, type_name, ambit, health, max_health, o) => Object.assign({ id, type_name, ambit, health, max_health, category: 'planet', destroyed: false, is_command: false }, o);
  const PLANETS = {
    '2-223': { owner: '1-194', owner_name: 'Meridian', owner_defenses_secure: true, planetary_shield: 71, stored_ore: 412, raid_status: '', fleets: [], structs: [unit('5-1', 'Command Ship', 'space', 6, 6, { category: 'fleet', owner: '1-194', is_command: true }), unit('5-2', 'Ore Extractor', 'land', 3, 3, { owner: '1-194' })] },
    '2-8840': { owner: '1-88', owner_name: 'Kestrel', owner_defenses_secure: false, planetary_shield: 80, stored_ore: 124, raid_status: '', fleets: [],
      structs: [unit('5-801', 'Orbital Shield Generator', 'space', 3, 3), unit('5-802', 'Jamming Satellite', 'space', 1, 3), unit('5-803', 'Ore Extractor', 'land', 3, 3), unit('5-804', 'Ore Refinery', 'land', 2, 3), unit('5-805', 'Ore Bunker', 'land', 3, 3), unit('5-806', 'Field Generator', 'water', 3, 3),
        unit('5-807', 'Planetary Defense Cannon', 'land', 0, 3, { destroyed: true })] },
    '2-5512': { owner: '1-4410', owner_name: 'Gannet-012', owner_defenses_secure: true, planetary_shield: 64, stored_ore: 61, raid_status: '', fleets: [], structs: [unit('5-4411', 'Command Ship', 'space', 6, 6, { category: 'fleet', owner: '1-4410', is_command: true })] },
    '2-17': { owner: '1-12', owner_name: 'Sable', owner_defenses_secure: false, planetary_shield: 40, stored_ore: 900, raid_status: 'ongoing', raider_id: '1-88', raider_name: 'Kestrel', raiding_fleet: '9-88', fleets: ['9-88'], structs: [] },
    /* The live account's shape (round 3): a planet with no name of its own whose reading does not name its owner
       (the owner's profile does), the longest struct names the game has, and the owner's power (`sim`). */
    '2-21740': { owner: '1-61', owner_name: '', owner_defenses_secure: true, planetary_shield: 225, stored_ore: 71, raid_status: '', fleets: [], sim: { owner_capacity_mw: 10200000, owner_load_mw: 6000000 },
      structs: [unit('5-2171', 'Orbital Shield Generator', 'space', 3, 3), unit('5-2172', 'High Altitude Interceptor', 'air', 2, 3), unit('5-2173', 'Planetary Defense Cannon', 'land', 3, 3), unit('5-2174', 'Jamming Satellite', 'space', 3, 3)] },
    /* Marrow's is mined out (its chain record says "complete"): no fleet may move there. */
    '2-611': { owner: '1-61', owner_name: 'Marrow', owner_defenses_secure: true, planetary_shield: 0, stored_ore: 0, raid_status: '', fleets: [], structs: [] },
  };
  const raidState = a => (PLANETS[a.planetId] ? { generation: 4, catalog: [], snapshot: Object.assign({ planet_id: a.planetId, planet_observed: true, local_owners: {}, owner_pfp: null, owner_overloaded: false, block_start_raid: 0, raiding_fleet: null, raider_id: null, raider_name: null,
    slots: { space: 4, air: 4, land: 4, water: 4 }, height: 2612440, fetched_at_ms: now, warning: null }, copy(PLANETS[a.planetId])) }
    : { generation: 1, snapshot: { planet_id: a.planetId, planet_observed: false, warning: 'planet unavailable: object not found' }, catalog: [] });
  const raidLog = a => (a.planetId === '2-8840' ? { planet_id: a.planetId, partial: false, players: { '1-194': { name: 'Meridian', pfp: null, tag: 'OHB' }, '1-12': { name: 'Sable', pfp: null, tag: 'OHB' }, '1-4410': { name: 'Gannet-012', pfp: null, tag: 'OHB' } }, rows: [
    { actor: '1-88', category: 'struct_block_build_start', date: '2026-12-12', time: '21:58:43', kind: 'economy', detail: '5-806 build started' },
    { actor: '1-4410', category: 'raid_status', date: '2026-12-12', time: '14:45:02', kind: 'combat', detail: 'raid raidSuccessful by fleet 9-4410 — seized 912 ore' },
    { actor: '1-194', category: 'raid_status', date: '2026-12-10', time: '09:10:00', kind: 'combat', detail: 'raid raidSuccessful by fleet 9-194 — seized 388 ore' },
    { actor: '1-12', category: 'raid_status', date: '2026-12-08', time: '09:10:00', kind: 'combat', detail: 'raid attackerDefeated by fleet 9-12' },
    { actor: '1-194', category: 'raid_status', date: '2026-12-06', time: '09:10:00', kind: 'combat', detail: 'raid attackerDefeated by fleet 9-194' }] }
    : { planet_id: a.planetId, partial: false, players: {}, rows: [] });
  /* Cards (matrix_refs): a planet's, a fleet's, a guild's, a substation's. Anything else is the shared sample's. */
  const CARDS = {
    '2-223': { id: '2-223', kind: 'planet', title: 'Planet 2-223', planet_name: 'Oymop Major', owner: { id: '1-194', name: 'Meridian', tag: 'OHB', pfp_attrs: null }, shield: 71, ore_text: '412g', structs_text: '7 / 16', raided: false, planet_id: '2-223', rows: [], actions: [] },
    '9-194': { id: '9-194', kind: 'fleet', title: 'Fleet 9-194', owner: { id: '1-194', name: 'Meridian', tag: 'OHB', pfp_attrs: null }, away: false, location: '2-223', structs_text: '8 / 16', fleet_id: '9-194', rows: [], actions: [] },
    '2-8840': { id: '2-8840', kind: 'planet', title: 'Planet 2-8840', planet_name: 'Korrin II', owner: { id: '1-88', name: 'Kestrel', tag: 'TW', pfp_attrs: null }, shield: 80, ore_text: '124g', structs_text: '6 / 16', raided: false, planet_id: '2-8840', rows: [], actions: [] },
    '9-88': { id: '9-88', kind: 'fleet', title: 'Fleet 9-88', owner: { id: '1-88', name: 'Kestrel', tag: 'TW', pfp_attrs: null }, away: true, location: '2-8812', structs_text: '8 / 16', fleet_id: '9-88', rows: [], actions: [] },
    '2-5512': { id: '2-5512', kind: 'planet', title: 'Planet 2-5512', planet_name: 'Vossa Prime', owner: { id: '1-4410', name: 'Gannet-012', tag: 'OHB', pfp_attrs: null }, shield: 64, ore_text: '61g', structs_text: '4 / 16', raided: false, planet_id: '2-5512', rows: [], actions: [] },
    '9-4410': { id: '9-4410', kind: 'fleet', title: 'Fleet 9-4410', owner: { id: '1-4410', name: 'Gannet-012', tag: 'OHB', pfp_attrs: null }, away: false, location: '2-5512', structs_text: '5 / 16', fleet_id: '9-4410', rows: [], actions: [] },
    '0-1': { id: '0-1', kind: 'guild', title: 'Outer Harbour', subtitle: 'Guild 0-1', tag: 'OHB', stats: { members_text: '5,078', alpha_text: '64.20kg', capacity_text: '692MW', planets_text: '4,410' }, owner: { id: '1-12', name: 'Sable', tag: 'OHB', pfp_attrs: null }, rows: [], actions: [] },
    '0-2': { id: '0-2', kind: 'guild', title: 'Tidewright', subtitle: 'Guild 0-2', tag: 'TW', stats: { members_text: '1,204', alpha_text: '31.90kg', capacity_text: '250MW', planets_text: '988' }, owner: { id: '1-61', name: 'Marrow', tag: 'TW', pfp_attrs: null }, rows: [], actions: [] },
    '4-12': { id: '4-12', kind: 'substation', title: 'Substation 4-12', subtitle: 'North Ring', owner: { id: '1-194', name: 'Meridian', tag: 'OHB', pfp_attrs: null }, capacity_mw: 2700000, load_mw: 1500000, capacity_text: '2.7KW', load_text: '1.5KW', connections: 108, rows: [], actions: [] },
  };
  const totals = (by, won, on, lost, taken, forfeit, killed, dead) => ({ raids_by: { landed: won, defeated: by - won, left: 0, voided: 0, total: by }, raids_on: { landed: lost, repelled: on - lost, left: 0, voided: 0, total: on }, ore_taken_g: taken, ore_lost_g: forfeit, hulls_killed: killed, hulls_lost: dead });
  const WARS = [{ guild_id: '0-2', name: 'Tidewright', totals: totals(12, 7, 9, 3, 1912, 377, 41, 17), marks: [] }, { guild_id: '0-9', name: 'Cinder Works', totals: totals(4, 2, 11, 6, 640, 2410, 8, 21), marks: [] }];
  /* Your lists (combat_lists.rs). What a ticket writes lives in window.__SHARED__ when the shared samples are loaded. */
  const grudge = { player_id: '1-88', label: 'Kestrel', guild_id: '0-2', source: 'auto', weight: 5, note: null, attacks: 5, damage_taken: 14, structs_lost: 4, ore_lost: 212, first_seen_ms: now - 9e8, last_seen_ms: now - D, expires_ms: null, muted: false, expired: false, heat: 8.5 };
  if (window.__SHARED__) window.__SHARED__.grudges = [grudge];
  const lists = () => { const st = window.__SHARED__ || { protected: [], grudges: [grudge] }; return { grudges: copy(st.grudges), priority_guilds: [], allies: ['0-7'], allied: [{ guild_id: '0-7', kind: 'ally', since_ms: now - 8e8 }], partners: [],
    rival_guilds: [{ guild_id: '0-2', label: 'Tidewright', since_ms: now - 6e8 }, { guild_id: '0-9', label: 'Cinder Works', since_ms: now - 6e8 }], yours: ['0-1'], counts: {}, protected_players: st.protected.slice() }; };
  const roster = (id, name, rank, planet) => ({ player_id: id, name, tag: GUILDS[(PEOPLE[id] || {}).guildId || '0-1'].tag, pfp: null, last_action_block: 2612400, quiet_blocks: 40, rank, planet_id: planet || null });
  const MEMBERS = { '0-1': [roster('1-12', 'Sable', 1, '2-17'), roster('1-194', 'Meridian', 4, '2-223'), roster('1-4410', 'Gannet-012', 96, '2-5512')], '0-2': [roster('1-61', 'Marrow', 1, '2-611'), roster('1-88', 'Kestrel', 3, '2-8840'), roster('1-62', 'Tidemark', 4, null)] };
  const POLICY = { '0-1': { label: 'application', minimum: '0', direct_open: false, request: 'permissioned', invite: 'member', rank_join: false, entry_rank: 101 }, '0-2': { label: 'invite', minimum: '40000000', direct_open: false, request: 'closed', invite: 'permissioned', rank_join: false, entry_rank: 101 } };
  const CHAIN = {
    '4-12': { Substation: { id: '4-12', owner: '1-194', creator: '1-194' }, gridAttributes: { capacity: '3000000', load: '1500000', connectionCount: '108', connectionCapacity: '25000' } },
    '2-8840': { Planet: { id: '2-8840', maxOre: '5', creator: 'structs1kestrel0q9x2m7', owner: '1-88', space: ['5-801', '5-802', '', ''], air: ['', '', '', ''], land: ['5-803', '5-804', '5-805', ''], water: ['5-806', '', '', ''], spaceSlots: '4', airSlots: '4', landSlots: '4', waterSlots: '4', status: 'active' }, gridAttributes: { ore: '3' }, planetAttributes: { planetaryShield: '80', blockStartRaid: '0' } },
    '2-611': { Planet: { id: '2-611', maxOre: '5', creator: 'structs1marrow', owner: '1-61', spaceSlots: '4', airSlots: '4', landSlots: '4', waterSlots: '4', status: 'complete' } },
    '0-2': { Guild: { id: '0-2', index: '2', endpoint: 'https://tidewright.test', owner: '1-61', creator: 'structs1marrow', joinInfusionMinimum: '40000000', primaryReactorId: '3-2', entrySubstationId: '4-20' } },
  };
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
      { planet_id: '2-4410', fleet_id: '9-194', status: 'raidSuccessful', updated_ms: now - 2 * H, seized_ore: 912, defender: '1-88', attacker: '1-194', our_side: 'attacker', live: false, stale: false },
      /* …and the older raids between you and Kestrel, each way. */
      { planet_id: '2-8840', fleet_id: '9-194', status: 'attackerDefeated', updated_ms: now - 6 * D, seized_ore: 0, defender: '1-88', attacker: '1-194', our_side: 'attacker', live: false, stale: false },
      { planet_id: '2-223', fleet_id: '9-88', status: 'raidSuccessful', updated_ms: now - 5 * D, seized_ore: 212, defender: '1-194', attacker: '1-88', our_side: 'defender', live: false, stale: false },
      { planet_id: '2-223', fleet_id: '9-88', status: 'attackerDefeated', updated_ms: now - 3 * D, seized_ore: 0, defender: '1-194', attacker: '1-88', our_side: 'defender', live: false, stale: false }],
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
    terminal_achievements: a => { if (!/^1-\d+$/.test(a.player)) throw new Error(a.player + ' is not a player id'); return Object.assign({ player_id: a.player, height: 2612440 }, copy(RECORDS[a.player] || RECORDS['1-194'])); },
    mcp_player_profile: a => profile(a.player),
    mcp_player_detail: a => ({ player_id: a.player, index: a.player === '1-4410' ? 12 : null, name: (PEOPLE[a.player] || {}).name || 'primary', role: a.player === '1-4410' ? 'productive' : 'primary', struct_ids: [], struct_count: a.player === '1-194' ? 14 : a.player === '1-88' ? 15 : 9, structs_available: true, structs_error: null }),
    mcp_war_bundle: () => ({ lists: lists(), targets: [], expeditions: [], incidents: [], shot_budget: { used: 0, cap: 20 }, postures: ['cautious', 'opportunist', 'aggressive'] }),
    matrix_refs: (prev => a => ({ refs: (a.ids || []).map(id => (CARDS[id] ? copy(CARDS[id]) : prev ? ((prev(Object.assign({}, a, { ids: [id] })) || {}).refs || [])[0] : null)).filter(Boolean) }))(window.__FIX__.matrix_refs),
    mcp_raid_log: raidLog,
    /* Every station with its guilds (substations.rs table): where a guild lives, its entry first. */
    mcp_grid_stations: { ok: true, stations: [
      { id: '4-2', name: 'Elites', owner: '1-12', owner_name: 'Sable', closing: false, entry_of: [], ours: false, capacity_mw: 10000000, load_mw: 0, usable_mw: 9000000, usable_total_mw: 9000000, share_mw: 1500000, connections: 6, connection_max_mw: 0, players_read: 6, dark: 0, dark_need_mw: null, drawn_mw: 6400000, yours: 1, guild_count: 1, guilds: [{ id: '0-1', name: 'Outer Harbour', members: 6, dark: 0 }] },
      { id: '4-3', name: null, owner: '1-12', owner_name: 'Sable', closing: false, entry_of: [{ id: '0-1', name: 'Outer Harbour' }], ours: false, capacity_mw: 27000000, load_mw: 0, usable_mw: 24300000, usable_total_mw: 24300000, share_mw: 5000, connections: 4852, connection_max_mw: 0, players_read: 4852, dark: 1, dark_need_mw: 9000, drawn_mw: 23300000, yours: 2, guild_count: 2, guilds: [{ id: '0-1', name: 'Outer Harbour', members: 4846, dark: 1 }, { id: '0-7', name: 'Dross', members: 4, dark: 0 }, { id: '', name: null, members: 2, dark: 0 }] },
      { id: '4-5', name: null, owner: '1-61', owner_name: 'Marrow', closing: false, entry_of: [{ id: '0-2', name: 'Tidewright' }], ours: false, capacity_mw: 10300000000, load_mw: 0, usable_mw: 9270000000, usable_total_mw: 9270000000, share_mw: 7600000, connections: 1204, connection_max_mw: 0, players_read: 1204, dark: 0, dark_need_mw: null, drawn_mw: 5900000000, yours: 0, guild_count: 1, guilds: [{ id: '0-2', name: 'Tidewright', members: 1188, dark: 0 }] },
      { id: '4-12', name: 'North Ring', owner: '1-194', owner_name: 'Meridian', closing: false, entry_of: [], ours: true, capacity_mw: 3000000, load_mw: 0, usable_mw: 2700000, usable_total_mw: 2700000, share_mw: 25000, connections: 108, connection_max_mw: 50000, players_read: 108, dark: 1, dark_need_mw: 29000, drawn_mw: 1500000, yours: 6, guild_count: 2, guilds: [{ id: '0-2', name: 'Tidewright', members: 61, dark: 0 }, { id: '0-1', name: 'Outer Harbour', members: 40, dark: 1 }, { id: '', name: null, members: 7, dark: 0 }] }] },
    terminal_guild_admin_overview: a => { const id = a.guildId || '0-1', g = GUILDS[id]; if (!g) throw new Error(id + ' is not a guild id'); return { ok: true, guild_id: id, name: '', owner: g.owner, member_count: id === '0-1' ? 5078 : 1204, entry_substation_id: id === '0-1' ? '4-3' : '4-5', primary_reactor_id: id === '0-1' ? '3-12' : '3-40', entry_rank: 101, convert_in_fee: '0.000000000000000000', convert_out_fee: id === '0-1' ? '0.000000000000000000' : '0.020000000000000000',
      officers: (MEMBERS[id] || []).filter(m => m.rank <= 4).map(m => ({ player_id: m.player_id, rank: m.rank })), grants: [], rank_grants: [], pending: [], me: { player_id: '1-194', member: id === '0-1', rank: id === '0-1' ? 4 : null, owner: false, admin: false } }; },
    mcp_diplomacy: a => ({ window: a.window || '14d', now_ms: now, lists: lists(), guilds: a.guild ? WARS.filter(g => g.guild_id === a.guild).map(copy) : copy(WARS) }),
    terminal_guild_members: a => ({ guild_id: a.guildId, height: 2612440, count: (MEMBERS[a.guildId] || []).length, dated: 0, members: copy(MEMBERS[a.guildId] || []) }),
    terminal_guild_door: a => ({ guild_id: a.guildId, policy: copy(POLICY[a.guildId] || POLICY['0-1']), me: { player_id: '1-194', guild_id: '0-1', member: a.guildId === '0-1' },
      doors: a.guildId === '0-2' ? [{ action: 'accept_invite', label: 'Accept the invitation', primary: true, enabled: true, why: null }] : [], infused: null, impact: null, pending_elsewhere: 0 }),
    terminal_guild_banks: { at_ms: now, height: 2612440, banks: [{ guild_id: '0-1', name: 'Outer Harbour', tag: 'OHB', token_name: 'Harb', logo: null, denom: 'uguild.0-1', collateral: 8200000000, collateral_exact: '8200000000', supply: 120000000000, supply_exact: '120000000000', ratio: 0.068 },
      { guild_id: '0-2', name: 'Tidewright', tag: 'TW', token_name: 'Tide', logo: null, denom: 'uguild.0-2', collateral: 1000000000, collateral_exact: '1000000000', supply: 48000000000, supply_exact: '48000000000', ratio: 0.021 }] },
    mcp_inventory: a => ({ player: { player_id: a.player }, assets: [{ denom: 'ualpha', amount: '2418000000', exponent: 6 }, { denom: 'uguild.0-2', amount: '300000000', exponent: 6 }] }),
    mcp_harm: harm,
    mcp_player_search: a => ({ results: /kes/i.test(a.query) ? [{ player_id: '1-88', username: 'Kestrel', guild_id: '0-2', guild_name: 'Tidewright', pfp: null, planet_id: '2-8840', planet_name: 'Korrin II', fleet_id: '9-88' }]
      : /tern/i.test(a.query) ? [{ player_id: '1-61', username: 'Tern', guild_id: '0-1', guild_name: 'Orbital Hydro', pfp: null, planet_id: '2-223', planet_name: 'Oymop Major', fleet_id: '9-61' }, { player_id: '1-62', username: 'Ternary', guild_id: '0-44', pfp: null, planet_id: '2-8812', fleet_id: '9-62' }]
      : /merid/i.test(a.query) ? [{ player_id: '1-702', username: 'Meridian', guild_id: '0-31', guild_name: 'Outer Harbour', pfp: null, planet_id: '2-900', fleet_id: '9-702' }] : [] }),
    mcp_raid_state: raidState,
    /* Where your fleet is (terminal_fleet_where): at home; and the signed move (terminal_fleet_move → a line of prose). */
    terminal_fleet_where: a => ({ player: a.player, is_primary: a.player === '1-194', locally_held: true, fleet_id: '9-' + a.player.slice(2), at: '2-223', height: 2612440, home: '2-223', away: false }),
    terminal_fleet_move: a => 'Fleet 9-' + a.player.slice(2) + ' is moving to ' + a.destination + '\ntx ABCDEF',
    /* The chain's own records: a player's is its entity; the rest are kept here; an id none of these know is the shared sample's, else absent. */
    mcp_object_records: (prev => a => ({ source: 'Configured chain LCD', records: a.ids.map(id => (PEOPLE[id] ? { id, path: '/structs/player/' + id, record: Object.assign(entity(id), { halted: false }), height: 2612440, server_time: now }
      : CHAIN[id] || records[id] ? { id, path: '/structs/x/' + id, record: copy(CHAIN[id] || records[id]), height: 2612440, server_time: now }
        : prev ? prev({ ids: [id] }).records[0] : { id, path: '/structs/x/' + id, error: 'API returned 500 Internal Server Error: {"code":2, "message":"codespace structs code 1050: object not found", "details":[]}', absent: true })) }))(typeof window.__FIX__.mcp_object_records === 'function' ? window.__FIX__.mcp_object_records : null),
  });
})();
