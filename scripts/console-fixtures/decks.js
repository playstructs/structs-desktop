/* Sample answers for the Decks room, in the backend's shapes. */
(function () {
  'use strict';
  const NOW = Date.now();
  const clone = v => JSON.parse(JSON.stringify(v));
  const D = window.__DECKS__ = {
    active: 'night-watch',
    order: ['night-watch', 'economy', 'seat-tern'],
    layouts: {
      'night-watch': { version: 4, title: 'Night watch', cards: [
        { id: 'raid-1', type: 'raids', params: {}, w: 1 },
        { id: 'power-1', type: 'energy', params: {}, w: 1 },
        { id: 'orders-1', type: 'page', params: { page: 'config:loops' }, w: 1 },
        { id: 'proofs-1', type: 'pow', params: {}, w: 1 },
        { id: 'needs-1', type: 'next', params: {}, w: 1 },
        { id: 'banks-1', type: 'banks', params: {}, w: 1 },
      ] },
      economy: { version: 2, title: 'Economy', tabs: [{ key: 'money', label: 'Money' }, { key: 'work', label: 'Work' }], cards: [
        { id: 'wallet-1', type: 'wallet', params: { id: 'primary' }, w: 1, tab: 'money' },
        { id: 'chart-1', type: 'chart', title: 'Ore 7d', params: { series: JSON.stringify([{ source: 'armada', metric: 'ore_mined', subject: null }]), window: '604800', mode: 'bars' }, w: 1, tab: 'money' },
        { id: 'targets-1', type: 'targets', params: {}, w: 1, tab: 'money' },
        { id: 'cluster-1', type: 'crew', params: {}, w: 1, tab: 'work' },
      ] },
      'seat-tern': { version: 1, title: 'Tern watch', cards: [
        { id: 'power-s', type: 'energy', params: {}, w: 1 }, { id: 'orders-s', type: 'page', params: { page: 'config:loops' }, w: 1 }, { id: 'wallet-s', type: 'wallet', params: {}, w: 1 },
      ], seat: { code: '2345-6789-ABCD', owner: '1-61', name: 'Tern', can_hold: true }, from: { code: '2345-6789-ABCD', player: '1-61' } },
    },
    shares: [
      { code: 'ABCD-EFGH-2345', deck: 'night-watch', title: 'Night watch', grantee: '1-61', grantee_name: 'Tern', room_id: '!dm', seat: 'owner', can_hold: true, revoked_ms: null, created_ms: NOW - 86400e3, held: [] },
      { code: 'JKMN-PQRS-6789', deck: 'night-watch', title: 'Night watch', room_label: '#guild 0-1', room_id: '!guild', seat: 'opener', can_hold: false, revoked_ms: null, created_ms: NOW - 3600e3 },
      { code: 'TVWX-YZ23-4567', deck: 'economy', title: 'Economy', room_label: '#guild 0-1', room_id: '!guild', seat: 'opener', can_hold: false, revoked_ms: NOW - 60e3, created_ms: NOW - 7200e3 },
    ],
    seat: { owner: '1-61', can_hold: true, orders: { running: 9, holding: 1, blocked: 2 }, power: { load: 8400000, capacity: 10000000 }, blocked_by: ['power'], held_by_seat: ['patrol'], at_ms: NOW - 4000, all_n: 12, stand_down_n: 5 },
  };
  Object.assign(window.__FIX__, {
    terminal_workspaces: () => ({ active: D.active, names: D.order.filter(n => D.layouts[n]), titles: Object.fromEntries(D.order.filter(n => D.layouts[n] && D.layouts[n].title).map(n => [n, D.layouts[n].title])) }),
    terminal_layout_get: a => { if (!D.layouts[a.workspace]) throw new Error('No deck named ' + a.workspace); return clone(D.layouts[a.workspace]); },
    terminal_layout_set: a => { D.layouts[a.workspace] = clone(a.layout); if (!D.order.includes(a.workspace)) D.order.push(a.workspace); return clone(a.layout); },
    terminal_workspace_delete: a => { delete D.layouts[a.name]; return { active: D.active, names: D.order.filter(n => D.layouts[n]) }; },
    open_console_workspace: { open: true },
    mcp_deck_shares: () => ({ shares: clone(D.shares) }),
    mcp_deck_revoke: a => { const s = D.shares.find(x => x.code === a.code); if (!s) throw new Error('Unknown code'); s.revoked_ms = Date.now(); return { code: a.code, revoked: true, warn: [] }; },
    mcp_deck_share: a => { const code = 'NEWC-ODE2-3456'; D.shares.push({ code, deck: a.deck, title: D.layouts[a.deck].title, grantee: /^1-/.test(a.to) ? a.to : null, room_label: /^1-/.test(a.to) ? null : '#guild 0-1', room_id: '!r', seat: a.seat, can_hold: a.can_hold, revoked_ms: null, created_ms: Date.now() }); return { code, room_id: '!r', room_label: '#guild 0-1' }; },
    mcp_deck_import: a => {
      if (a.code === '2345-6789-ABCD') return { code: a.code, title: 'Tern watch', tabs: [], cards: clone(D.layouts['seat-tern'].cards), from: { player: '1-61', name: 'Tern' }, seat: { kind: 'owner', owner: '1-61', name: 'Tern', can_hold: true } };
      if (a.code === '7777-8888-9999') return { code: a.code, title: 'War room', tabs: [], cards: [{ id: 't-1', type: 'targets', params: {}, w: 1 }], from: { player: '1-322', name: 'Ilex' }, seat: null };
      throw new Error('This code was revoked');
    },
    mcp_seat_status: a => (a.code === '2345-6789-ABCD' ? { ok: true, status: clone(D.seat) } : { ok: false, why: 'The owner is not answering' }),
    mcp_seat_hold: a => { if (a.scope === 'resume') D.seat.held_by_seat = D.seat.held_by_seat.filter(i => !a.ids.includes(i)); else D.seat.held_by_seat = ['patrol', 'raid']; return { ok: true, status: clone(D.seat) }; },
    matrix_ping_rooms: { rooms: [{ kind: 'guild', label: '#guild 0-1', room: '!guild:hydro' }, { kind: 'object', label: 'Planet 2-223', room: '!planet:hydro' }] },
    mcp_roster: { rows: [{ id: '1-194', player_id: '1-194', role: 'primary', name: 'You' }, { id: '1-271', player_id: '1-271', role: 'productive', name: 'Vanta-001' }] },
    mcp_profiles_get: { profiles: [] },

    /* What the cards read. */
    mcp_raids: { live: 1, ours: 1, finished: 1, unidentified: 0, height: 2612440, raids: [
      { planet_id: '2-223', fleet_id: '9-61', status: 'shieldsVulnerable', updated_ms: NOW - 30000, seized_ore: 0, defender: 'You', attacker: 'Kestrel', our_side: 'defender', live: true, stale: false, shield: { planetary_shield: 238, block_start_raid: 2612300, defenses_secure: false } },
      { planet_id: '2-8840', fleet_id: '9-12', status: 'raidSuccessful', updated_ms: NOW - 3600000, seized_ore: 912, defender: 'Marrow', attacker: 'Vanta-001', our_side: 'attacker', live: false, stale: false },
    ] },
    terminal_energy: { state: 'thin', player_id: '1-194', own_mw: 6000000, shared_mw: 1200000, rented_mw: 2000000, supply_mw: 10000000, draw_mw: 9200000, headroom_mw: 800000, rentals: [], offers: [] },
    mcp_orders_status: { orders: [
      { id: 'harvest', name: 'Harvest', room: 'industry', state: 'running', on: true }, { id: 'raid', name: 'Raid', room: 'military', state: 'blocked', on: true, blocked_by: 'no command ship' },
      { id: 'infuse', name: 'Infuse', room: 'industry', state: 'holding', on: false, hold: { at_ms: NOW - 600e3, by: 'YOU' } }, { id: 'build', name: 'Build', room: 'industry', state: 'running', on: true },
    ], counts: { running: 12, holding: 1, blocked: 1 }, held: ['infuse'], signing: { queued: 3, gate_queued: 3, paused: false } },
    mcp_work: { counts: { running: 2, waiting: 5, completed: 40 }, hash_config: { effective_engine: 'gpu', gpu_available: true, difficulty_start: 8, auto_tune: true, max_concurrent: 12 },
      tasks: [{ task_id: '5-12:mine', task_type: 'MINE', status: 'running', percent_complete: 62, current_difficulty: 12, difficulty_target: 4200, eta: '2m' }, { task_id: '5-14:refine', task_type: 'REFINE', status: 'waiting', percent_complete: 0 }],
      pow_stats: [{ engine: 'gpu', solves: 310, median_duration_ms: 1800, est_hashrate_hps: 412e6 }] },
    crew_links: { player_id: '1-194', guild_id: '0-1', helping: true, taking: 1, helped: 92, reported: 3, links: [{ crew_id: 'guild:0-1', kind: 'guild', subject: '0-1', name: 'Orbital Hydro', working: true }],
      bus: { signed_this_hour: 41, ceiling: 60, accepted_total: 92, node_lag: 0, node_stalled: false } },
    mcp_inventory: a => ({ player: { player_id: a.player, name: 'You', address: 'structs1sample' }, assets: [
      { denom: 'ualpha', amount: 2418, amount_p: 2418500000, sendable: true, display_name: 'Alpha', exponent: 6 },
      { denom: 'uguild.0-1', amount: 4200, amount_p: 4200000000, sendable: true, display_name: 'Hydro', exponent: 6, guild_id: '0-1', guild_tag: 'OH' },
      { denom: 'ore', amount: 640, sendable: false, display_name: 'Ore', exponent: 0 },
      { denom: 'ualpha', amount: 12, amount_p: 12000000, sendable: false, retained: true, display_name: 'Alpha', exponent: 6 },
    ] }),
    mcp_war_bundle: { lists: { grudges: [], priority_guilds: [], allies: [], protected_players: [] }, expeditions: [], incidents: [], shot_budget: { used: 0, cap: 20 }, raid: { enabled: true }, response: { enabled: true }, targets: [
      { player_id: '1-3318', name: 'Halcyon', planet_id: '2-8840', guild_id: '0-9', blocked_by: null, vulnerability_reason: 'shield 225', stored_ore: 3900, planetary_shield: 225, raid_minutes: 4.2, defenders_on_cmd: 0, score: 71 },
      { player_id: '1-3127', name: 'Quillon', planet_id: '2-6604', guild_id: '0-12', blocked_by: null, stored_ore: 1450, planetary_shield: 400, raid_minutes: 9, defenders_on_cmd: 2, score: 40 },
      { player_id: '1-248', name: 'Phoniffer', planet_id: '2-223', guild_id: '0-1', blocked_by: 'protected', stored_ore: 30, planetary_shield: 400, raid_minutes: 9, defenders_on_cmd: 5, score: 12 },
    ] },
    terminal_chart_series: a => ({ start_ms: NOW - a.windowS * 1000, step_ms: 86400e3, series: a.series.map(s => ({ ...s, unit: 'ore', values: [3100, 3600, 3000, 3800, 4100, 3700, 4212], samples: 7 })) }),
    /* Game stats as the engine holds them (a guild planets figure never counted is null); the activity feed. */
    mcp_game_stats_snapshot: { auth_ok: true, block_height: 4118465, fast_updated_ms: NOW - 20000, heavy_updated_ms: NOW - 120000, slow_updated_ms: NOW - 600000, sweeping: false, truncated: false,
      totals: { players: 15295, players_known: 15308, guilds: 20, planets_total: 111180, structs_total: 344074, fleets_total: 13600, fleets_away_now: 8, fleets_on_station: 13592, raids_active: 0, destroyed_24h: 1521, live_1h: 2, live_24h: 33, new_players_7d: 9,
        live_players: [{ player_id: '1-3436', username: 'Marrow', ago_blocks: 40, charge: 40, guild_name: 'Orbital Hydro', tag: 'OH' }, { player_id: '1-61', username: null, ago_blocks: 386, charge: 386 }] },
      guilds: [{ guild_id: '0-5', name: 'SN Corp', members: 9919, alpha: 8405000000, planets_complete: null }, { guild_id: '0-1', name: 'Orbital Hydro', members: 3120, alpha: 322787041347, planets_complete: 590 }],
      series: [3, 5, 4, 9, 7, 12].map((n, i) => ({ height: 4118460 + i, chain_tx: n, raids: 0, transfers: 1 })) },
    mcp_feed_lines: { left_at_ms: NOW - 3600e3, lines: [
      { id: 'fl-2', t_ms: NOW - 60e3, actor: 'ORDER', order: 'Sweep', severity: 'notice', subject: { id: 'Sweep', kind: 'order', label: 'Sweep' }, door: { id: 'Sweep', kind: 'order', label: 'Order' }, words: 'swept 50α from 25 player(s) to you · 850 still over threshold' },
      { id: 'fl-1', t_ms: NOW - 600e3, actor: 'AGENT', severity: 'warning', subject: { id: 'access', kind: 'system', label: 'Access' }, door: { id: 'system/access', kind: 'section', label: 'Access' }, words: 'turned the web dashboard on' },
    ] },
    mcp_needs_you: { count: 2, rows: [
      { key: 'unguarded:5-9021', kind: 'unguarded', room: 'military', subject: { kind: 'struct', id: '5-9021' }, title: 'Raid has no Command Ship', reason: '16 raiders', since_ms: NOW - 60e3 },
      { key: 'dark:4-7', kind: 'dark', room: 'industry', subject: { kind: 'substation', id: '4-7' }, title: 'North Ring is over its cap', reason: '0.2 KW over', since_ms: NOW - 600e3 },
    ], status: [], scope: 'armada', in_scope: ['unguarded:5-9021', 'dark:4-7'] },
  });
})();
