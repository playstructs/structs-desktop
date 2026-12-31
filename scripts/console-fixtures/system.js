/* Sample answers for the System room, in the backend's shapes. */
(function () {
  'use strict';
  const NOW = Date.now();
  const clone = v => JSON.parse(JSON.stringify(v));
  const Y = window.__SYS__ = {
    mcp: { enabled: true, port: 9321, auto_update_enabled: true },
    web: { enabled: false, bind: '127.0.0.1', port: 9321, url: null },
    protect: true,
    hash: { enabled: true, engine_pref: 'auto', effective_engine: 'gpu', gpu_available: true, difficulty_start: 8, max_concurrent: 12, auto_tune: true },
    notify: { enabled: true, permission: true, channels: [
      { key: 'raid_on_us', label: 'Raid on us', group: 'Raids', enabled: true }, { key: 'rally', label: 'Guild rally', group: 'Raids', enabled: true },
      { key: 'comms_dm', label: 'Direct messages', group: 'Comms', enabled: true }, { key: 'comms_mention', label: 'Mentions', group: 'Comms', enabled: false },
      { key: 'load', label: 'Power overload', group: 'Power', enabled: false } ] },
    /* mcp_config_bundle.policies as a live account has them (2026-12-11): two are an Order's own switch. */
    policies: { agent_ui: { config: {}, enabled: true }, auto_counterattack: { config: {}, enabled: false }, auto_rebuild_losses: { enabled: true, config: {} }, auto_refine: { config: {}, enabled: false },
      auto_retreat_if_cmd_below: { config: { hp: 4 }, enabled: true }, power_alert: { config: { threshold_pct: 80 }, enabled: true }, watchdog_remediate: { enabled: false, config: { max: 3 } } },
    /* Every row notifications.rs has, at its defaults: [row, label, group, opens, allowed, on, locked, cue]; o a n f h are the places. */
    routes: { rows: [
      ["raid_on_us", "Raid on us", "Raids", "Map · Planet", "oanf", "oanf", "", "alert.alarm"],
      ["raid_outcome", "Raid on us · outcome", "Raids", "Map · Planet", "oaf", "oaf", "", "alert.chime"],
      ["raid_at_risk", "Our raid at risk", "Raids", "Map · Planet", "oanf", "anf", "", "alert.alarm"],
      ["struct_unguarded", "Struct unguarded", "Raids", "Dossier · struct", "oanf", "onf", "", "alert.hit"],
      ["raid_end_ours", "Raid end · ours", "Raids", "Map · Planet", "oaf", "f", "", null],
      ["fleet_moves", "Fleet arrived or left", "Raids", "Map · Planet", "o", "o", "", null],
      ["power_used", "Power used ≥ 90%", "Power and guild", "Energy · Power", "oanfh", "oanfh", "", "alert.low"],
      ["member_offline", "Member offline", "Power and guild", "Dossier · substation", "oanf", "nf", "", null],
      ["join_request", "Join request", "Power and guild", "Guild · Members", "oanf", "oanf", "", "alert.chime"],
      ["capacity", "Capacity changed", "Power and guild", "Energy · Capacity", "o", "o", "", null],
      ["sent", "Alpha sent", "Alpha and structs", "You · History", "o", "o", "", null],
      ["received", "Alpha received", "Alpha and structs", "You · History", "o", "o", "", null],
      ["struct_work", "Build, mine or refine started", "Alpha and structs", "Map · Planet", "o", "o", "", null],
      ["struct_status", "Struct changed state", "Alpha and structs", "Map · Planet", "o", "o", "", null],
      ["order_blocked", "Order blocked", "Orders and signing", "Armada · the Order", "oafh", "fh", "", null],
      ["agent_acted", "Agent acted", "Orders and signing", "Intel · History", "oaf", "f", "", null],
      ["order_acted", "Order acted", "Orders and signing", "Armada · the Order", "oaf", "f", "", null],
      ["seat_hold", "Orders held by guild", "Orders and signing", "Armada · Orders", "oaf", "af", "", null],
      ["cluster_bounty", "Cluster bounty owed", "Orders and signing", "Work · Cluster", "oafh", "fh", "", null],
      ["signing_failed", "Signing failed", "Orders and signing", "System · Signing", "oaf", "f", "", null],
      ["run_at_risk", "Run about to break", "Orders and signing", "Work · Proofs", "oa", "oa", "", "alert.low"],
      ["day_short", "Day too short for its steps", "Orders and signing", "Work · Proofs", "oa", "oa", "", "alert.low"],
      ["depot_power", "Fleet Depot short of power", "Power and guild", "Guild · Depot", "oa", "oa", "", "alert.low"],
      ["reactor_jailed", "Reactor jailed", "Power and guild", "Energy · Capacity", "oan", "oan", "", "alert.low"],
      ["mention_direct", "Mention or Direct", "Comms and system", "Comms · the room", "oa", "o", "", "alert.chime"],
      ["system_degraded", "System degraded", "Comms and system", "System · Status", "oaf", "oaf", "", null],
      ["update", "App update", "Comms and system", "System · Health", "o", "o", "", null],
    ].map(([row, label, group, opens, may, on, locked, cue]) => ({ row, label, group, opens, cue, mute_until_ms: null, dests: Object.fromEntries([['os', 'o'], ['alert', 'a'], ['needs', 'n'], ['feed', 'f'], ['hud', 'h']].map(([d, c]) => [d, { on: on.includes(c), allowed: may.includes(c), locked: locked.includes(c) }])) })), cues: [{ id: 'alert.alarm', label: 'Alarm' }, { id: 'alert.chime', label: 'Chime' }, { id: 'alert.hit', label: 'Hit' }, { id: 'alert.low', label: 'Low' }], permission: true },
    /* mcp_board_prices as it answers: the chain prices ore; every struct and charge carries the same `gap` sentence until a price is set. */
    prices: [{ alpha: 1.0, at_ms: 1, item: 'ore', name: 'Ore', source: 'chain · one refine turns 1 ore into 1g of Alpha' },
      { alpha: null, at_ms: null, gap: 'no chain price: a build costs charge, power and a proof, no Alpha', item: 'struct:3', name: 'Starfighter', source: null, type_id: 3 },
      { alpha: 12.5, at_ms: 5, item: 'struct:4', name: 'Tank', source: 'Set by you', type_id: 4 },
      { alpha: null, at_ms: null, gap: 'no chain price: a build costs charge, power and a proof, no Alpha', item: 'struct:14', name: 'Ore Extractor', source: null, type_id: 14 },
      { alpha: null, at_ms: null, gap: 'no Alpha price: charge refills one a block', item: 'charge', name: 'Charge', source: null }],
    layouts: { revision: 7, startup_layout: 'War', current_label: 'console-1', layouts: [
      { name: 'War', windows: [{ label: 'console-1', route: 'armada/raids', x: 0, y: 0, width: 1400, height: 900, maximized: false }, { label: 'console-2', route: 'comms', x: 1400, y: 0, width: 600, height: 900, maximized: false }] },
      { name: 'Quiet', windows: [{ label: 'console-1', route: 'energy', x: 0, y: 0, width: 1400, height: 900, maximized: false }] } ],
      windows: [{ label: 'console-1', route: 'settings/layouts', x: 10, y: 20, width: 1400, height: 900, maximized: false }, { label: 'console-2', route: 'lab', x: 1420, y: 20, width: 800, height: 900, maximized: false }],
      displays: [{ key: 'd1', name: 'Built-in', x: 0, y: 0, width: 3024, height: 1964, scale: 2 }], startup_report: null },
    sound: { version: 1, master_volume: 1, music_volume: 0.4, sfx_volume: 0.8, muted: false, trace: false, mounts: {
      'alert.alarm': { files: [{ name: 'klaxon.wav', size: 1200, mtime_ms: 1, ok: true }], volume: 1, enabled: true },
      'ui.press': { files: [{ name: 'click.wav', size: 300, mtime_ms: 1, ok: true }], volume: 0.3, enabled: false },
      'alert.low': { files: [{ name: 'lost.mp3', size: 0, mtime_ms: 0, ok: false, reason: 'missing' }] } } },
    queue: { in_flight: { id: 't1', type_short: 'StructMine', charge_cost: 1, attempts: 0 },
      action_queue: [{ id: 't2', type_short: 'StructBuildInitiate', charge_cost: 5, attempts: 1, retry_limit: 3 }, { id: 't3', type_short: 'PlayerSend', charge_cost: 0, attempts: 0 }],
      immediate_queue: [], etas: { t2: { blocksRemaining: 3, etaMs: 16000 } }, percents: { t2: 40 } },
  };
  /* The menu-bar menu: `mcp_tray_catalogue` (mcp/tray.rs), written through `mcp_config_set {domain: 'tray'}`. */
  const tr = (id, label, shows, route, room, menu) => ({ id, label, shows, route, room, menu: menu !== false });
  Y.tray = { title: 'alpha_today', items: ['power_used', 'replicants', 'cluster'], rooms: true, maps: true };
  Y.trayCatalogue = [
    tr('alpha_today', 'Alpha today', 'Alpha earned less Alpha spent, last 24 hours', 'lab/history/armada', 'Intel'),
    tr('alpha', 'Alpha held', 'Alpha you hold', 'energy/vault', 'Energy'),
    tr('alpha_hour', 'Alpha an hour', 'Alpha refined an hour, averaged over the day', 'energy', 'Energy'),
    tr('needs_you', 'Needs you', 'How many things wait for you', null, 'Menu', false),
    tr('power_used', 'Power used', 'Draw as a share of supply', 'energy/power', 'Energy'),
    tr('headroom', 'Headroom', 'Supply less draw', 'energy/power', 'Energy'),
    tr('replicants', 'Replicants', 'How many Replicants you run', 'armada/replicate', 'Armada'),
    tr('cluster', 'Cluster', 'In sync or on your own, and with whom', 'cluster/cluster', 'Work'),
    tr('messages', 'Messages', 'Unread messages', 'comms', 'Messages', false),
    tr('orders_blocked', 'Orders stuck', 'Orders that cannot act', 'armada/orders', 'Armada'),
    tr('proofs', 'Proofs waiting', 'Proofs waiting for the hash engine', 'cluster/running', 'Work'),
    tr('hash_rate', 'Hash rate', 'What the hash engine is doing', 'cluster/gpu', 'Work'),
    tr('raids_on_us', 'Raids on us', 'Live raids on your planets', 'armada/raids', 'Armada'),
    tr('ore', 'Ore held', 'Ore waiting to be refined', 'energy', 'Energy'),
    tr('block', 'Block', 'The chain\u2019s height', 'settings/status', 'System'),
  ];
  const saveTray = p => {
    const next = Object.assign({}, Y.tray, p), row = id => Y.trayCatalogue.find(r => r.id === id);
    const bad = [next.title === 'none' ? null : next.title, ...next.items].find(id => id && !row(id));
    if (bad) throw new Error("'" + bad + "' is not a reading the menu bar can show");
    if (next.items.length > 8) throw new Error('The menu holds 8 readings at most');
    Y.tray = next;
    return { ok: true, tray: clone(Y.tray) };
  };
  const bundle = () => ({ policies: clone(Y.policies), hash: clone(Y.hash), notifications: clone(Y.notify), web_board: clone(Y.web), tray: clone(Y.tray), loops: {}, raid_postures: [], order_limits: [] });
  /* The day's signatures: 24 hours, a lane for each thing that signs. The rows are made from the lanes, so they agree. */
  const HR = 3600e3, shape = (n, k) => Array.from({ length: 24 }, (_, i) => Math.max(0, Math.round(n * (.55 + ((i * k + 5) % 9) / 9))));
  const LANES = [['you', 'By hand', false, Array.from({ length: 24 }, (_, i) => (i === 9 ? 2 : i === 21 || i === 23 ? 1 : 0)), Array.from({ length: 24 }, (_, i) => (i === 21 ? 1 : 0))], ['agent', 'Agent', false, Array.from({ length: 24 }, (_, i) => (i === 14 ? 3 : i === 23 ? 1 : 0)), Array(24).fill(0)],
    ['harvest', 'Harvest', true, shape(118, 7), shape(3, 5)], ['build', 'Build', true, shape(41, 4), shape(1, 2)], ['response', 'Response', true, shape(9, 5), shape(4, 7)], ['sweep', 'Sweep', true, shape(22, 2), Array(24).fill(0)], ['raid', 'Raid', true, shape(6, 3), Array(24).fill(0)]];
  const WHAT = { harvest: ['Mine a step', 'MsgStructOreMinerComplete'], build: ['Start a build', 'MsgStructBuildInitiate'], response: ['Switch on', 'MsgStructActivate'], sweep: ['Move Alpha to the vault', 'MsgVaultSend'], raid: ['Finish a raid', 'MsgPlanetRaidComplete'], you: ['Send Alpha', 'MsgPlayerSend'], agent: ['Rent power', 'MsgAgreementOpen'] };
  const WHYS = { response: 'The struct is no longer there', build: 'Not enough charge', harvest: 'It never reached a block', you: 'Not enough Alpha' }, WHO = ['1-287', '1-271', '1-4410', '1-194'];
  const rowOf = (l, h, i, ok) => { const n = LANES.indexOf(l), ts = NOW - 24 * HR + h * HR + (i + 1) * HR / (Math.max(l[3][h] + l[4][h], 1) + 1), id = String(n * 1e6 + h * 1e4 + (ok ? 0 : 5000) + i + 1); return { record_id: id, ts_ms: ts, player_id: l[0] === 'you' || l[0] === 'agent' ? '1-194' : WHO[i % 3], action: '/structs.structs.' + WHAT[l[0]][1], context: (l[2] ? 'auto_' + l[0] : l[0]) + ':' + WHO[i % 3], attempt: 1, outcome: ok ? 'success' : 'chain_error', tx_hash: (id + 'ABCDEF0123456789').repeat(6).replace(/[^0-9A-F]/g, '').slice(0, 64), code: ok ? 0 : 4, raw_error: ok ? null : 'failed to execute message; message index: 0: object not found', translated: ok ? null : WHYS[l[0]] || 'Refused', duration_ms: 2100 + i * 37, lane: l[0], lane_name: l[1], what: WHAT[l[0]][0], why: ok ? null : WHYS[l[0]] || 'Refused' }; };
  const every = l => l[3].flatMap((n, h) => [...Array.from({ length: n }, (_, i) => rowOf(l, h, i, true)), ...Array.from({ length: l[4][h] }, (_, i) => rowOf(l, h, l[3][h] + i, false))]);
  const DAY = () => ({ from_ms: NOW - 24 * HR, to_ms: NOW, hours: 24, lanes: LANES.map(l => { const n = l[3].concat(l[4]).reduce((a, b) => a + b, 0); return { id: l[0], name: l[1], order: l[2], ok: l[3], failed: l[4], marks: n <= 60 ? every(l).map(r => [r.record_id, r.ts_ms, r.outcome === 'success']) : null }; }),
    faults: LANES.filter(l => l[4].some(Boolean)).map(l => { const bad = every(l).filter(r => r.outcome !== 'success'), z = bad[bad.length - 1]; return { lane: l[0], name: l[1], action: z.action, what: z.what, why: z.why, n: bad.length, last_ms: z.ts_ms, record_id: z.record_id }; }).sort((a, b) => b.n - a.n),
    limits: { harvest: { limit: 400, used: LANES[2][3][23] }, build: { limit: 60, used: LANES[3][3][23] }, sweep: { limit: 40, used: 40 }, raid: { limit: 40, used: 3 } } });
  const signedRows = a => {
    const pool = (a.lane === 'failed' ? LANES : LANES.filter(l => l[0] === a.lane)).flatMap(every).filter(r => (a.lane !== 'failed' || r.outcome !== 'success') && (a.from_ms == null || r.ts_ms >= a.from_ms) && (a.to_ms == null || r.ts_ms < a.to_ms)).sort((x, y) => y.ts_ms - x.ts_ms).filter((r, i, all) => { const q = a.like_id && all.find(z => z.record_id === a.like_id); return !q || (r.lane === q.lane && r.action === q.action && r.why === q.why); });
    if (!LANES.some(l => l[0] === a.lane) && a.lane !== 'failed') throw new Error("unknown lane '" + a.lane + "'");
    const i = a.at_id ? pool.findIndex(r => r.record_id === a.at_id) : a.before_id ? pool.findIndex(r => r.record_id === a.before_id) + 1 : 0, rows = pool.slice(Math.max(0, i), Math.max(0, i) + 50);
    return { lane: a.lane, rows, next: Math.max(0, i) + 50 < pool.length && rows.length ? rows[rows.length - 1].record_id : null, names: { '1-287': { name: 'Vanta-031' }, '1-271': { name: 'Vanta-015' }, '1-4410': { name: 'Vanta-112' }, '1-194': { name: 'You' } } };
  };
  Object.assign(window.__FIX__, {
    desktop_account_context: { player_id: '1-194', name: 'You', guild_id: '0-1', guild_name: 'Orbital Hydro', planet_id: '2-223', wallet_address: 'structs1q8sample0000000000000000000wallet' },
    mcp_health: { status: 'degraded', app_version: '0.1.524', block_height: 2612440, sync_age_ms: 4000, agent: { last_call_ms: NOW - 120e3 }, loops_blocked: [],
      verdict: { verdict: 'degraded', word: 'Degraded', words: 'relay 2', line: 'System degraded · relay 2', ok: 10, of: 11, ok_of: '10 of 11 OK', at_ms: NOW, parts: [
        { key: 'clock', name: 'Clock', group: 'relays', state: 'ok', word: 'OK', words: ['block 2,612,440'], at_ms: NOW },
        { key: 'relay1', name: 'Relay 1', group: 'relays', state: 'ok', word: 'OK', words: ['0 blocks behind'] },
        { key: 'rules', name: 'Game rules', group: 'relays', state: 'ok', word: 'OK', words: ['v0.24.0'] },
        { key: 'relay2', name: 'Relay 2', group: 'relays', state: 'degraded', word: 'Degraded', words: ['stalled', 'reads on relay 1'], since_ms: NOW - 600e3 },
        { key: 'sensor', name: 'Sensor feed', group: 'relays', state: 'ok', word: 'OK', words: ['last frame 2 s ago'] },
        { key: 'snapshot', name: 'Snapshot', group: 'relays', state: 'ok', word: 'OK', words: ['6 min old'] },
        { key: 'signer', name: 'Signer', group: 'work', state: 'ok', word: 'OK', words: ['3 queued'] },
        { key: 'link', name: 'Signer link', group: 'work', state: 'ok', word: 'OK', words: ['answered 2 s ago'] },
        { key: 'work', name: 'Work', group: 'work', state: 'ok', word: 'OK', words: ['gpu', '412 MH/s'] },
        { key: 'agent', name: 'Agent', group: 'uplink', state: 'ok', word: 'OK', words: ['last call'], at_ms: NOW - 120e3 },
        { key: 'build', name: 'Build', group: 'uplink', state: 'ok', word: 'OK', words: ['update 0.1.525'] } ] } },
    /* `names` (feed.rs names_for): who is behind each row's id. A Cluster act is filed under the struct it signs for. */
    mcp_tx_snapshot: () => ({ queue: clone(Y.queue), queue_error: null, names: { '1-287': { name: 'Vanta-031', guild: '0-1', guild_name: 'Orbital Hydro' }, '5-932934': { owner: '1-287', owner_name: 'Vanta-031', type: 'Ore Refinery' } }, history: [
      { outcome: 'success', action: '/structs.structs.MsgStructOreRefineryComplete', player_id: '5-932934', context: 'crew:5-932934', ts_ms: NOW - 30000 },
      { outcome: 'success', action: '/structs.structs.MsgStructMine', player_id: '1-287', tx_hash: 'ABCDEF0123456789', ts_ms: NOW - 60000 },
      { outcome: 'failed', action: '/structs.structs.MsgStructBuildInitiate', player_id: '1-271', translated: 'insufficient charge', ts_ms: NOW - 120000 },
      { outcome: 'skipped', action: '/structs.structs.MsgPlayerSend', context: 'sweep', translated: 'below threshold', ts_ms: NOW - 180000 } ], history_error: null, order_scope: null }),
    mcp_tx_mutate: a => { if (a.id === 't1') return { ok: false, error: 'already sending' }; if (a.op === 'cancel') Y.queue.action_queue = Y.queue.action_queue.filter(t => t.id !== a.id); else if (a.op === 'move_up') { const q = Y.queue.action_queue, i = q.findIndex(t => t.id === a.id); if (i > 0) q.splice(i - 1, 0, q.splice(i, 1)[0]); } return { ok: true }; },
    /* signed.rs and told.rs: each transaction of the day once, under whoever made it; and what the player was told. */
    system_signed_day: () => clone(DAY()), system_signed_rows: a => signedRows(a),
    system_told: () => ({ from_ms: NOW - 864e5, kept_since_ms: NOW - 5 * 864e5, rows: [
      { t_ms: NOW - 1200e3, row: 'raid_on_us', label: 'Raid on us', words: 'Kestrel raids Oymop Major', target: '2-223', reached: ['os', 'alert', 'sound'] },
      { t_ms: NOW - 5400e3, row: 'power_used', label: 'Power used ≥ 90%', words: 'Your station is at 93%', target: '4-12', reached: ['alert'] },
      { t_ms: NOW - 9000e3, row: 'run_at_risk', label: 'Run about to break', words: 'Vanta-031 needs one step before the day ends', target: '1-287', reached: [] } ] }),
    mcp_agent_tasks: { total: 2, tasks: [
      { id: 'task-1', summary: 'Raid 2-8840', tool: 'structs_strike', status: 'working', tool_error: false, reason: null, progress: 'hashing', created_at: new Date(NOW - 600e3).toISOString(), updated_at: new Date(NOW - 30e3).toISOString(), objects: ['2-8840'], has_sequence_report: false },
      { id: 'task-2', summary: 'Rent 0.5 kW', tool: 'structs_action', status: 'failed', tool_error: false, reason: 'insufficient alpha', created_at: new Date(NOW - 3600e3).toISOString(), updated_at: new Date(NOW - 3500e3).toISOString(), objects: [], has_sequence_report: false } ] },
    /* As on a live account (2026-12-12): the web board switched on by whatever reads it, again and again, across midnight. */
    mcp_feed_lines: { lines: [{ id: 'a1', t_ms: NOW - 300e3, actor: 'AGENT', words: 'rented 0.5 kW from Tidewright', severity: 'notice' }, { id: 'a2', t_ms: NOW - 900e3, actor: 'AGENT', words: 'set Harvest to 40 acts an hour' },
      { id: 'a3', t_ms: NOW - 1000e3, actor: 'AGENT', words: 'turned the web dashboard on' }, { id: 'a4', t_ms: NOW - 1100e3, actor: 'AGENT', words: 'turned the web dashboard on' }, { id: 'a5', t_ms: NOW - 1200e3, actor: 'AGENT', words: 'turned the web dashboard on' },
      { id: 'a6', t_ms: NOW - 30 * 3600e3, actor: 'AGENT', words: 'launched 1 of 1 player(s)' }] },
    get_mcp_config: () => clone(Y.mcp),
    set_mcp_enabled: a => { Y.mcp.enabled = a.enabled; return clone(Y.mcp); },
    mcp_config_bundle: bundle,
    mcp_tray_catalogue: () => ({ catalogue: clone(Y.trayCatalogue), settings: clone(Y.tray), max_items: 8 }),
    mcp_config_set: a => {
      const p = a.payload;
      if (a.domain === 'web_board') { Y.web.enabled = p.enabled; Y.web.url = p.enabled ? 'http://127.0.0.1:9321/board?token=sample' : null; return { ok: true, web_board: { enabled: Y.web.enabled, url: Y.web.url } }; }
      if (a.domain === 'notify') { if ('enabled' in p) Y.notify.enabled = p.enabled; else for (const c of Y.notify.channels) if (p.group ? c.group === p.group : c.key === p.channel) c.enabled = p.on; return { ok: true, notifications: clone(Y.notify) }; }
      if (a.domain === 'hash') { for (const [k, v] of Object.entries(p)) Y.hash[k === 'engine' ? 'engine_pref' : k] = v; return { ok: true, hash: clone(Y.hash) }; }
      if (a.domain === 'tray') return saveTray(p);
      if (a.domain === 'policy') { Y.policies[p.name].enabled = p.enabled; return { ok: true }; }
      throw new Error('unknown domain ' + a.domain);
    },
    mcp_orders_status: { orders: [{ id: 'rebuild_losses', name: 'Rebuild losses', state: 'running', on: true }, { id: 'damage_control', name: 'Damage control', state: 'running', on: true }], counts: { running: 2, holding: 0, blocked: 0 } },
    terminal_attempt_followups: { history: [], more: false, next: null },
    mcp_protect: () => ({ protect_own: Y.protect, words: 'Protect ' + (Y.protect ? 'on' : 'off') }),
    mcp_protect_set: a => { Y.protect = a.protect_own; return { protect_own: Y.protect }; },
    mcp_notify_routes: () => clone(Y.routes),
    mcp_notify_route_edit: a => { const r = Y.routes.rows.find(x => x.row === a.row); for (const [k, e] of Object.entries(a.edits)) r.dests[k].on = e.after; return clone(Y.routes); },
    mcp_board_prices: () => ({ rows: clone(Y.prices) }),
    mcp_board_prices_set: a => { const r = Y.prices.find(x => x.item === a.item); r.alpha = a.alpha; r.at_ms = (r.at_ms || 0) + 1; r.source = a.alpha == null ? undefined : 'Set by you'; return { rows: clone(Y.prices) }; },
    console_layouts_read: () => clone(Y.layouts),
    console_layout_save: a => { Y.layouts.layouts = Y.layouts.layouts.filter(l => l.name !== a.layout.name); if (!a.remove) Y.layouts.layouts.push(clone(a.layout)); else if (Y.layouts.startup_layout === a.layout.name) Y.layouts.startup_layout = null; return ++Y.layouts.revision; },
    console_layout_startup: a => { Y.layouts.startup_layout = a.name; return ++Y.layouts.revision; },
    sound_config_get: () => clone(Y.sound),
    sound_config_set: a => { Object.assign(Y.sound, a.patch); return clone(Y.sound); },
    sound_mount_set: a => { Y.sound.mounts[a.id] = Object.assign(Y.sound.mounts[a.id] || { files: [] }, a.patch); return clone(Y.sound); },
    sound_mount_delete: a => { delete Y.sound.mounts[a.id]; return clone(Y.sound); },
    sound_pick_file: a => { const m = Y.sound.mounts[a.id] = Y.sound.mounts[a.id] || { files: [] }; m.files.push({ name: 'new.wav', size: 10, mtime_ms: 2, ok: true }); return { ok: true, id: a.id }; },
    sound_import: { cancelled: true }, sound_export: { cancelled: true }, sound_reveal_config: null,
    check_for_update: { available: true, publishing: false, current_version: '0.1.524', latest_version: '0.1.525', url: 'https://example.test/releases', target: 'darwin-aarch64' },
    updater_supported: true,
    download_and_install_update: () => { window.__EMIT__('structs://update-progress', 50); return null; },
    relaunch_app: null, open_url: null,
    mcp_work: { counts: { running: 6, waiting: 2, completed: 40 }, tasks: [], pow_stats: [] },
    get_guild_configs: [{ guild_id: '0-1', name: 'Orbital Hydro', guild_tag: 'OH', guild_api: 'https://guild.test/api', is_active: true }, { guild_id: '0-7', name: 'North Ring', guild_tag: 'NR', guild_api: 'https://north.test/api', is_active: false }],
    desktop_account_open: { requested: true },
    desktop_account_export: { saved: true },
    export_log_bundle: { path: '/Users/you/Downloads/structs-2026-12-11-log.zip', bytes: 24536000, mb: 23.4 },
    mcp_roster: { rows: [{ id: '1-194', player_id: '1-194', role: 'primary', name: 'You' }, { id: '1-271', player_id: '1-271', role: 'productive', name: 'Vanta-001' }, { id: '1-272', player_id: '1-272', role: 'raider', name: 'Vanta-002' }] },
  });
})();
