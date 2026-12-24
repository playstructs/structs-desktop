/* Sample data for Work (rooms/work.js), on the made-up armada of command.js.
 *   /_harness_console.html?n=2412#cluster/proofs   &case=many | short | limit | guess | unread | paused | off | idle | quiet | failed | slow | long
 * Shapes: tools/board_pages.rs mcp_work and its `ahead_of`, hasher/kept.rs mcp_proofs_kept, order_outlook.rs mcp_proof_outlook,
 * r2_reads.rs mcp_proof_worth, tools/hasher.rs (the `hash` settings), telemetry.rs pow_recent.
 */
(function () {
  'use strict';
  const q = new URLSearchParams(location.search), CASE = () => window.__CMD_CASE__ || q.get('case') || '', F = window.__FIX__, T0 = Date.now(), HEIGHT = 2612440;
  const wait = v => (CASE() === 'slow' ? new Promise(() => {}) : v), no = () => { throw new Error('The guild server did not answer.'); }, answer = f => () => (CASE() === 'failed' ? no() : CASE() === 'slow' ? new Promise(() => {}) : f());
  const hash = window.__HASH__ = { enabled: CASE() !== 'off', paused: CASE() === 'paused', paused_since_ms: CASE() === 'paused' ? T0 - 1560000 : null, first: ['RAID'], engine_pref: 'auto', effective_engine: 'gpu', gpu_available: true, difficulty_start: 6, max_concurrent: 16, auto_tune: true, active_tasks: 0, saturated: false };
  const gone = new Set(), roster = () => F.mcp_roster(), idOf = (r, k) => '5-' + (20000 + (r.index || 0) * 2 + (k === 'refine' ? 1 : 0));
  /* The engine's speed, as the day's own sum has it. */
  const speed = () => { const y = roster().day, c = y && y.count; if (!c || CASE() === 'guess') return null; const n = c.mine[1] + c.mine[2] + c.refine[1] + c.refine[2]; return n && c.hash_secs ? n * 6e8 / c.hash_secs : 4e6; };
  /* A build or raid: its price halves as it ages (hasher/work.rs bit_ages, near enough). */
  const eases = (range, from, work) => { const out = []; for (let w = work / 2, h = from; w >= 16 && out.length < 24; w /= 2) { h += Math.round(range * .055); out.push([h, w]); } return out; };
  function world() {
    const v = roster(), rows = v.rows.filter(r => r.day && !r.err && (r.role !== 'primary' || v.rows.length < 2)), L = [], worth = {}, hps = speed() || 4e6, home = v.rows.filter(r => r.planet_id && !r.err && r.role !== 'primary'), stop = CASE() === 'paused';
    if (CASE() === 'off' || CASE() === 'idle' || CASE() === 'quiet') return { tasks: [], worth };
    const steps = []; for (const r of rows) for (const k of ['mine', 'refine']) { const d = r.day[k]; if (['open', 'todo'].includes(d[2])) steps.push([r, k, d]); }
    steps.sort((a, b) => (b[2][2] === 'open') - (a[2][2] === 'open') || b[2][0] - a[2][0] || (b[1] === 'refine') - (a[1] === 'refine'));
    const base = (id, type, o) => Object.assign({ task_id: id, task_type: type, status: 'running', percent_complete: '40%', eta: '', current_difficulty: 28, range: 0, hashrate_per_ms: hps / 1000 / 12, iterations: 0, block_start: HEIGHT - 900, block_age: 900, run_id: 'run-' + id, target_id: null, result_exists: false, height: HEIGHT, opens: null, step: null, deadline: null, blocker: null, eases: null, by_secs: null }, o);
    const raids = home.slice(8, CASE() === 'many' ? 12 : 9);
    raids.forEach((r, i) => { const id = r.fleet_id, w = 3.2e9 / (i + 1); L.push(base(id, 'RAID', { target_id: '2-' + (7001 + i * 37), work: w, eases: eases(9000, HEIGHT, w), opens: HEIGHT - 400, by_secs: [w / hps * .6, w / hps * 1.8], iterations: w * .35 })); worth[id] = { task_type: 'RAID', owner: r.player_id, owner_name: r.name, planet: '2-' + (7001 + i * 37), payoff: { prize_ore: 212 - i * 27, worth_ualpha: 212e6 } }; });
    home.slice(20, CASE() === 'many' ? 29 : 22).forEach((r, i) => { const id = '5-' + (90001 + i), w = i ? 4e9 / i : 9e8, shut = i > 0; L.push(base(id, 'BUILD', { status: shut ? 'waiting' : 'running', work: w, eases: eases(3600, HEIGHT + (shut ? 220 * i : 0), w), opens: HEIGHT + (shut ? 220 * i : -40), by_secs: shut ? null : [w / hps * .7, w / hps * 2.1], iterations: shut ? 0 : w * .8 })); worth[id] = { task_type: 'BUILD', owner: r.player_id, owner_name: r.name, planet: r.planet_id, payoff: { struct_type: ['Ore Extractor', 'Planetary Defense Cannon', 'Ore Refinery', 'Command Ship'][i % 4] } }; });
    steps.slice(0, Math.min(26, steps.length)).forEach(([r, k, d], i) => { const id = idOf(r, k), on = i < 12, sp = hps / 1000 / 12, spent = on ? ((Date.now() - T0) / 1000 + i * 9) * hps / 12 : 0; L.push(base(id, k.toUpperCase(), { status: on ? 'running' : 'waiting', work: 6e8, step: d[0] + 1, deadline: Math.floor(v.day.ends_ms / 1000), hashrate_per_ms: on ? sp : 0, iterations: i === 2 ? 1.2e9 : spent % 9e8, by_secs: on ? [.693 * 6e8 / (hps / 12), 2.303 * 6e8 / (hps / 12)] : null })); worth[id] = { task_type: k.toUpperCase(), owner: r.player_id, owner_name: r.name, planet: null, payoff: { of: d[1], step: d[0] + 1, gives: k === 'mine' ? 'ore' : 'alpha' } }; });
    const tasks = L.filter(t => !gone.has(t.task_id)); if (stop) for (const t of tasks) { t.by_secs = null; t.status = t.status === 'running' ? 'waiting' : t.status; }
    let up = 0; for (const t of tasks) if (t.status === 'running' && ++up > hash.max_concurrent) { t.status = 'waiting'; t.by_secs = null; t.iterations = 0; }
    return { tasks, worth };
  }
  const dropped = new Set();
  function kept() {
    if (CASE() === 'quiet' || CASE() === 'idle' || CASE() === 'off') return [];
    const v = roster(), end = v.day ? Math.floor(v.day.ends_ms / 1000) : null, R = v.rows.filter(r => r.planet_id && !r.err && r.role !== 'primary'), n = CASE() === 'many' ? 14 : 4, WHY = ['a raider is at the planet', 'Order Harvest holding', 'the chain did not answer', 'a raider is at the planet'];
    return R.slice(30, 30 + n).map((r, i) => ({ object: idOf(r, i % 3 ? 'mine' : 'refine'), index: r.index, kind: i % 3 ? 'MINE' : 'REFINE', anchor: HEIGHT - 5000, planet: r.planet_id, first_legal: HEIGHT - 5000, deadline: end, difficulty: 6e8, solved_ms: T0 - 400000 - i * 90000, state: i === 3 ? 'signing' : 'held', why: i === 3 ? null : WHY[i % 3] })).filter(k => !dropped.has(k.object));
  }
  const solved = () => { const R = roster().rows.filter(r => r.day && !r.err && r.role !== 'primary'); return R.slice(0, 40).map((r, i) => ({ id: 9100 - i, ts_ms: T0 - 20000 - i * 47000, object_id: '5-' + (30000 + i), task_type: i % 9 === 4 ? 'build' : i % 2 ? 'refine' : 'mine', engine: 'gpu', difficulty: 6e8, difficulty_target: 6e8, duration_ms: 2100 + (i * 7919) % 90000, iterations: 6e8, hashrate: 1e5, struct_type: i % 9 === 4 ? 'Ore Extractor' : null, planet_id: r.planet_id, owner_id: r.player_id })); };
  Object.assign(F, {
    mcp_work: a => (CASE() === 'failed' ? no() : CASE() === 'slow' ? new Promise(() => {}) : ((() => { const { tasks } = world(), counts = { running: tasks.filter(t => t.status === 'running').length, waiting: tasks.filter(t => t.status === 'waiting').length, completed: 0 }; return a && a.proofTasksOnly ? { tasks, counts } : { tasks, counts, pow_stats: [], pow_recent: solved(), hash_config: hash, loops: {}, loop_health: [], tx_summary: {} }; })())),
    mcp_proof_worth: answer(() => ({ ok: true, unit: 'ualpha', proofs: world().worth })),
    mcp_proofs_kept: answer(() => ({ rows: kept(), read_at_ms: Date.now() })),
    mcp_proof_send: a => { dropped.add(a.object); return { ok: true }; },
    mcp_proof_drop: a => { dropped.add(a.object); return { ok: true }; },
    stop_hash_task: a => { gone.add(a.pid); return null; },
    mcp_proof_outlook: answer(() => ({ rate_hps: speed(), proof_hps: speed() && speed() / 12, workers: 16, aims: { build: 6, start: 6 }, first: hash.first, paused: hash.paused, block_secs: 1.5, day: (roster().day || {}).count || null, step_hashes: 6e8, builds: Array.from({ length: 24 }, (x, i) => (CASE() === 'quiet' ? 0 : [2, 0, 1, 3, 0, 0, 5, 1][i % 8])), last_hour: { mine: { n: 61, secs: 1300 }, refine: { n: 54, secs: 1180 }, build: { n: 3, secs: 190 } } })),
    mcp_config_bundle: answer(() => ({ hash: Object.assign({}, hash) })),
    mcp_config_set: a => { const p = a.payload || {}; if ('paused' in p) { hash.paused = p.paused; hash.paused_since_ms = p.paused ? Date.now() : null; } for (const k of ['first', 'enabled', 'difficulty_start', 'max_concurrent', 'auto_tune']) if (k in p) hash[k] = p[k]; if (p.engine) { hash.engine_pref = p.engine; hash.effective_engine = p.engine === 'cpu' ? 'cpu' : 'gpu'; } return { ok: true, hash: Object.assign({}, hash) }; },
    list_hash_tasks: answer(() => ({ engine: hash.effective_engine, gpu_available: true, active_tasks: 14, cpu_threads: 12, gpu_info: { name: CASE() === 'long' ? 'NVIDIA GeForce RTX 4090 Laptop GPU' : 'Apple M2 Max', backend: 'Metal' }, tasks: [] })),
    mcp_tx_snapshot: a => (CASE() === 'failed' ? no() : wait({ queue: null, history: CASE() === 'quiet' || !a || a.orderId !== 'harvest' ? [] : [{ outcome: 'failed', action: '/structs.structs.MsgStructOreMinerComplete', player_id: '1-9013', context: 'proof:5-20026', translated: 'the work was not enough', ts_ms: Date.now() - 840000 }] })),
  });
})();
