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
    routes: { rows: [
      { row: 'raid_on_us', label: 'Raid on us', group: 'Raids', opens: 'Raid view', dests: { os: { on: true, allowed: true, locked: false }, alert: { on: true, allowed: true, locked: true }, feed: { on: true, allowed: true, locked: true }, hud: { on: true, allowed: true, locked: false } }, cue: 'alert.alarm', mute_until_ms: null },
      { row: 'power_used', label: 'Power used ≥ 90%', group: 'Power and guild', opens: 'Energy · Power', dests: { os: { on: false, allowed: true, locked: false }, alert: { on: true, allowed: true, locked: false }, feed: { on: true, allowed: true, locked: true }, hud: { on: false, allowed: false, locked: false } }, cue: null, mute_until_ms: null },
    ], cues: [{ id: 'alert.alarm', label: 'Alarm' }, { id: 'alert.low', label: 'Low' }], permission: true },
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
    tr('proofs', 'Proofs waiting', 'Proofs waiting for the hash engine', 'cluster/queue', 'Work'),
    tr('hash_rate', 'Hash rate', 'What the hash engine is doing', 'cluster/engine', 'Work'),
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
  Object.assign(window.__FIX__, {
    desktop_account_context: { player_id: '1-194', name: 'You', guild_id: '0-1', guild_name: 'Orbital Hydro', planet_id: '2-223', wallet_address: 'structs1q8sample0000000000000000000wallet' },
    mcp_health: { status: 'degraded', block_height: 2612440, sync_age_ms: 4000, agent: { last_call_ms: NOW - 120e3 }, loops_blocked: [],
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
        { key: 'build', name: 'Build', group: 'uplink', state: 'ok', word: 'OK', words: ['0.1.524', 'update ready'] } ] } },
    /* `names` (feed.rs names_for): who is behind each row's id. A Cluster act is filed under the struct it signs for. */
    mcp_tx_snapshot: () => ({ queue: clone(Y.queue), queue_error: null, names: { '1-287': { name: 'Vanta-031', guild: '0-1', guild_name: 'Orbital Hydro' }, '5-932934': { owner: '1-287', owner_name: 'Vanta-031', type: 'Ore Refinery' } }, history: [
      { outcome: 'success', action: '/structs.structs.MsgStructOreRefineryComplete', player_id: '5-932934', context: 'crew:5-932934', ts_ms: NOW - 30000 },
      { outcome: 'success', action: '/structs.structs.MsgStructMine', player_id: '1-287', tx_hash: 'ABCDEF0123456789', ts_ms: NOW - 60000 },
      { outcome: 'failed', action: '/structs.structs.MsgStructBuildInitiate', player_id: '1-271', translated: 'insufficient charge', ts_ms: NOW - 120000 },
      { outcome: 'skipped', action: '/structs.structs.MsgPlayerSend', context: 'sweep', translated: 'below threshold', ts_ms: NOW - 180000 } ], history_error: null, order_scope: null }),
    mcp_tx_mutate: a => { if (a.id === 't1') return { ok: false, error: 'already sending' }; if (a.op === 'cancel') Y.queue.action_queue = Y.queue.action_queue.filter(t => t.id !== a.id); else if (a.op === 'move_up') { const q = Y.queue.action_queue, i = q.findIndex(t => t.id === a.id); if (i > 0) q.splice(i - 1, 0, q.splice(i, 1)[0]); } return { ok: true }; },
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
