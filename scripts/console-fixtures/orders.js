/* Sample data for Armada's four screens: the made-up armada of any size from command.js under the Orders, behaviours and
 * settings of armada.js. Who sits an Order out is kept here (order_players.rs), with what each Order did (order_outlook.rs).
 *   /_harness_console.html?n=2412&case=many#armada/field      cases as in command.js, and: old (an app without the new readings)
 */
(function () {
  'use strict';
  const W = window.__ARMADA__, rows = window.__CMD_ROWS__;
  if (!W || !rows) return;
  const CASE = () => window.__CMD_CASE__ || new URLSearchParams(location.search).get('case') || '', clone = v => JSON.parse(JSON.stringify(v));
  const guard = f => a => { if (CASE() === 'failed') throw new Error('The app did not answer.'); if (CASE() === 'slow') return new Promise(() => {}); return f(a || {}); };
  const newer = f => guard(a => { if (CASE() === 'old') throw new Error('Command not found'); return f(a); });
  const ours = () => rows().filter(r => r.role !== 'primary'), PER = ['harvest', 'build', 'sweep', 'defend', 'response', 'raid', 'patrol', 'rebuild_losses'], HOLD = ['harvest', 'build', 'sweep', 'raid', 'patrol'];
  const SETS = { economy: ['harvest', 'build', 'sweep', 'defend', 'rebuild_losses'], turtle: ['harvest', 'build', 'defend', 'response', 'rebuild_losses'], warfighter: PER };
  const T = window.__ORDERS__ = { off: Object.fromEntries(PER.map(o => [o, new Set()])), held: {}, undo: [], n: 0 };
  /* Two more behaviours, so every kind in command.js's armada has one. */
  const like = (id, label, from, caps, loadout) => { const p = clone(W.profiles.find(x => x.id === from)); p.id = p.document.id = id; p.label = p.document.label = label; Object.assign(p.capabilities, caps); Object.assign(p.document.capabilities, caps); p.builtin = false; p.replication_weight = 1; if (loadout) { p.loadout = loadout; p.document.loadout = clone(loadout); } W.profiles.push(p); };
  const b = (target, ambit, type_name, want) => ({ target, ambit, type_name, want });
  like('fortress', CASE() === 'long' ? 'The Impregnable Fortress of the Outer Harbour — holds its ground' : 'Fortress — holds its ground', 'productive', { sweeps_alpha: false, refines: false }, [b('fleet', 'space', 'Command Ship', 1), b('planet', 'space', 'Orbital Shield Generator', 2), b('planet', 'land', 'Ore Extractor', 1), b('fleet', 'land', 'Tank', 2), b('fleet', 'water', 'Cruiser', 2)]);
  like('engineer', 'Engineer — builds first', 'productive', {});
  W.catalog = [['Command Ship', 50, 'fleet', ['space', 'air', 'land', 'water'], true, ['own']], ['Battleship', 135, 'fleet', ['space'], false, ['space', 'land', 'water']], ['Starfighter', 60, 'fleet', ['space'], false, ['space']], ['Frigate', 75, 'fleet', ['space'], false, ['space', 'air']],
    ['Pursuit Fighter', 60, 'fleet', ['air'], false, ['air']], ['Stealth Bomber', 125, 'fleet', ['air'], false, ['land', 'water']], ['High Altitude Interceptor', 125, 'fleet', ['air'], false, ['space', 'air']], ['Mobile Artillery', 75, 'fleet', ['land'], false, ['land', 'water']], ['Tank', 75, 'fleet', ['land'], false, ['land']],
    ['SAM Launcher', 75, 'fleet', ['land'], false, ['space', 'air']], ['Cruiser', 110, 'fleet', ['water'], false, ['land', 'water', 'air']], ['Destroyer', 100, 'fleet', ['water'], false, ['air', 'water']], ['Submersible', 125, 'fleet', ['water'], false, ['space', 'water']],
    ['Ore Extractor', 500, 'planet', ['land', 'water'], true, []], ['Ore Refinery', 500, 'planet', ['land', 'water'], true, []], ['Orbital Shield Generator', 200, 'planet', ['space'], false, []], ['Jamming Satellite', 600, 'planet', ['space'], true, []], ['Ore Bunker', 200, 'planet', ['land'], true, []], ['Planetary Defense Cannon', 600, 'planet', ['land', 'water'], true, []], ['Field Generator', 500, 'planet', ['land'], true, []]].map(x => [x[0], x[1] * 1000, x[2], x[3], x[4], x[5]]);
  for (const id of ['infuse', 'replicate', 'defend', 'response', 'patrol', 'rebuild_losses', 'delegation', 'damage_control']) W.limits.push({ id, limit: { infuse: 4, defend: 20, response: 12, patrol: 10, rebuild_losses: 6, delegation: 12, damage_control: 4 }[id] || null, used: { defend: 3, patrol: 1 }[id] || 0 });
  W.loops.infuse = { enabled: true, keep_grams: 5000, interval_secs: 600, target_builds: 4, keep_powered_migrated: true };
  /* An armada of this size: room to grow, and nearly every rig at work. */
  W.replication.config.ceiling = Math.ceil((ours().length + 40) / 50) * 50;
  for (const r of rows()) if (r.role !== 'primary' && r.behaviour !== 'raider' && r.behaviour !== 'bait' && r.mine_eta_s === null && r.refine_eta_s === null && Number(r.player_id.slice(2)) % 19) { const n = Number(r.player_id.slice(2)); r[n % 2 ? 'mine_eta_s' : 'refine_eta_s'] = (n * 977) % 88000; }
  for (const p of W.profiles) for (const l of [p.loadout, p.document.loadout]) for (const x of l) if (x.type_name === 'Interceptor') x.type_name = 'High Altitude Interceptor';
  const kinds = W.catalog.map(c => c[0]);
  const hull = (r, i) => { const p = W.profiles.find(x => x.id === (W.assigned[r.player_id] || r.behaviour)), types = {}; for (const l of (p || W.profiles[0]).loadout) types[kinds.indexOf(l.type_name)] = (types[kinds.indexOf(l.type_name)] || 0) + l.want; if (i % 97 === 5) delete types[0]; const structs = Object.values(types).reduce((n, v) => n + v, 0); return { owner: r.player_id, structs, damaged: i % 41 === 3 ? 1 : 0, destroyed: 0, building: i % 53 === 7 ? 1 : 0, hp: structs * 3, hp_max: structs * 3, types: Object.entries(types).map(([k, n]) => [Number(k), n]) }; };
  const mark = (words, r) => { const id = ++T.n; T.undo.push([id, r]); return id; }, snap = () => ({ off: Object.fromEntries(PER.map(o => [o, [...T.off[o]]])), held: { ...T.held }, orders: clone(W.orders) });
  function set(a) {
    const c = a.change, ids = a.players, was = snap(), woke = []; let changed = 0;
    for (const id of ids) if (!ours().some(r => r.player_id === id)) throw new Error(id + " isn't one of your players");
    const wake = o => { const x = W.orders.find(q => q.id === o); if (x.state === 'holding') { for (const r of ours()) if (!ids.includes(r.player_id)) T.off[o].add(r.player_id); x.state = 'running'; x.on = true; delete x.hold; woke.push(o); } };
    const put = (o, id, on) => { if (T.off[o].has(id) === on) changed++; if (on) T.off[o].delete(id); else T.off[o].add(id); };
    if (c.set) { for (const o of SETS[c.set]) wake(o); for (const id of ids) { delete T.held[id]; for (const o of PER) put(o, id, SETS[c.set].includes(o)); } }
    else if (c.hold !== undefined) for (const id of ids) { if (c.hold) { T.held[id] = Date.now(); for (const o of HOLD) put(o, id, false); } else { delete T.held[id]; for (const o of HOLD) put(o, id, true); } }
    if (c.hold === false) for (const o of HOLD) { const x = W.orders.find(q => q.id === o); if (!x.hold) continue; for (const r of ours()) if (!ids.includes(r.player_id)) { T.off[o].add(r.player_id); T.held[r.player_id] = T.held[r.player_id] || Date.now(); } x.state = 'running'; x.on = true; delete x.hold; woke.push(o); }
    else { for (const o of c.orders) { if (c.on) wake(o); for (const id of ids) put(o, id, c.on); } }
    return { changed, dropped_writes: 0, woke, undo: mark('', was), words: null };
  }
  const HOURS = { harvest: 28, build: 4, sweep: 6, defend: 5, response: 2, raid: 3, patrol: 2, rebuild_losses: 1, infuse: 1 };
  const outlook = a => {
    const L = ours().filter(r => !r.err), o = W.orders.find(x => x.id === a.order), H = 2612440, off = id => T.off[a.order] && T.off[a.order].has(id), out = {}, inn = [], put = (k, r) => (out[k] = out[k] || []).push(r.player_id);
    const cap = { sweep: 'sweeps_alpha', defend: 'auto_defends', raid: 'raids', patrol: 'raids' }[a.order];
    for (const r of L) { const p = W.profiles.find(x => x.id === (W.assigned[r.player_id] || r.behaviour)); if (off(r.player_id)) put('off', r); else if (cap && !(p && p.capabilities[cap])) put('behaviour', r); else if (r.dark) put('dark', r); else if (a.order === 'harvest' && !r.planet_ore && !r.ore) put('mined_out', r); else if (a.order === 'harvest' && r.mine_eta_s === null && r.refine_eta_s === null) put('no_rig', r); else inn.push(r); }
    const secs = s => H + Math.round(s / 1.5), per = PER.includes(a.order);
    const next = ['defend', 'response'].includes(a.order) || !per ? null : a.order === 'harvest' ? { rows: inn.flatMap(r => [['mine', r.mine_eta_s], ['refine', r.refine_eta_s]].filter(x => x[1] !== null).map(x => ({ what: x[0], who: r.player_id, planet: r.planet_id, height: secs(x[1]) }))).sort((x, y) => x.height - y.height).slice(0, 12), now: inn.filter(r => r.mine_eta_s !== null && r.mine_eta_s <= 0).length, in_hour: inn.filter(r => r.mine_eta_s !== null && r.mine_eta_s < 3600).length, n: inn.length }
      : a.order === 'raid' ? CASE() === 'onus' ? { rows: [], n: 0 } : { rows: [['2-7001', '1-88', 'Kestrel', 212], ['2-7038', '1-89', 'Grimsby', 185]].map(x => ({ what: 'raid', planet: x[0], target: x[1], name: x[2], ore: x[3] })), n: 2 } : { rows: inn.slice(0, 5).map(r => ({ what: a.order === 'sweep' ? 'sweep' : a.order === 'build' ? 'build' : 'rebuild', who: r.player_id, ualpha: 30200000, ...(a.order === 'build' ? { height: secs(900) } : {}) })), n: Math.min(5, inn.length) };
    return { order: a.order, on: o.state !== 'holding', height: H, last_look_ms: Date.now() - 40000, next_look_ms: Date.now() + 80000, next, players: per ? L.length : null, in: per ? inn.length : null, out: per ? Object.entries(out).map(([key, who]) => ({ key, n: who.length, who })).sort((x, y) => (x.key === 'behaviour') - (y.key === 'behaviour') || y.n - x.n) : null };
  };
  const A = W.answers, fix = {
    mcp_roster: a => { const r = rows(); for (const x of r) { if (W.assigned[x.player_id]) x.profile = x.behaviour = W.assigned[x.player_id]; if (x.planet_name) window.__PLANET_NAMES__[x.planet_id] = x.planet_name; } return { rows: r, refreshed_at_ms: Date.now() - (CASE() === 'stale' ? 1500000 : 30000), refreshing: false, current_block: 2612440, mine_cycle_s: 90000, refine_cycle_s: 90000, read_at_ms: Date.now(), perception: { block: 2612440 } }; },
    mcp_orders_status: a => { const v = A.mcp_orders_status(a), n = ours().length; for (const o of v.orders) { if (PER.includes(o.id)) o.scope = n + ' replicants'; if (o.id === 'raid' && o.state === 'blocked') { if (CASE() === 'onus') o.blocked_detail = '400 targets · 353 too little ore · 47 under score ' + W.loops.raid.min_score; else { o.state = 'running'; o.blocked_by = null; o.blocked_detail = null; } } } return v; },
    mcp_profiles_get: a => { const v = A.mcp_profiles_get(a); v.catalog = W.catalog.map(c => ({ name: c[0], draw: c[1], max_health: 3, target: c[2], ambits: c[3], one_per_player: c[4], hits: c[5] })); if (Array.isArray(v.assignments)) v.assignments = ours().map(r => ({ player_id: r.player_id, profile: W.assigned[r.player_id] || r.behaviour || null, role: r.role })); return v; },
    mcp_config_bundle: a => { const v = A.mcp_config_bundle(a); v.loops.infuse = clone(W.loops.infuse); v.policies = { auto_rebuild_losses: { enabled: true, config: null }, watchdog_remediate: { enabled: true, config: null } }; return v; },
    mcp_config_set: a => { const p = a.payload || {}; if (a.domain === 'profile' && p.action === 'assign') { if (!rows().some(r => r.player_id === p.player)) throw new Error('no such player ' + p.player); W.assigned[p.player] = p.id; const r = rows().find(x => x.player_id === p.player); r.profile = r.behaviour = p.id; return { ok: true, activity: null }; } const r = A.mcp_config_set(a); if (a.domain === 'loop') r.loops = clone(W.loops); return r; },
    terminal_replication: () => { const n = ours().length, by = {}; for (const r of ours()) { const k = W.assigned[r.player_id] || r.behaviour; by[k] = (by[k] || 0) + 1; } return { rates: n ? { ore_g_h: n * .11, alpha_ualpha_h: n * 98000, seized_g_h: 14, window_h: 6 } : { ore_g_h: null, alpha_ualpha_h: null }, hashing: { running: Math.min(12, n), max_concurrent: 12, workers: 12, saturated: false }, births_24h: 3, enabled: W.replication.config.enabled, order_held: !!W.orders.find(o => o.id === 'replicate').hold, queue: W.replication.queue, incubating: W.replication.incubating, replicants: n, room_now: 2, room_reason: null, next_round_ms: 90000, held: { n: 0, reason: null },
      config: clone(W.replication.config), energy: { substation_id: '4-1', supportable_more: 28, connection_capacity_mw: 7000000, floor_mw: 6100000, floor_basis: 'heaviest', min_share_mw: 4000000 }, snapshots: W.profiles.map(p => ({ id: p.id, n: by[p.id] || 0, weight: p.replication_weight })) }; },
    mcp_queue_replication: a => { W.replication.queue += a.request.count; return { accepted: { count: a.request.count, request_id: a.request.request_id } }; },
    mcp_behaviour_preview: a => ({ players: a.ids.length, to: a.behaviour, gaps: [], effect: [{ label: 'raiding', value: a.behaviour === 'raider' ? 'on' : 'off' }, { label: 'builds', value: '5 structs each' }] }),
  };
  for (const k of Object.keys(A)) if (!fix[k] && /^mcp_(orders_|doctrine|guard_web|feed_lines|ticket|protect|sweep)/.test(k)) fix[k] = A[k];
  const next = {
    mcp_order_players: () => ({ per_player: PER, hold_set: HOLD, sets: Object.entries(SETS).map(([id, orders]) => ({ id, orders })), off: Object.fromEntries(PER.map(o => [o, [...T.off[o]]])), held: { ...T.held } }),
    mcp_order_players_set: set,
    mcp_order_players_undo: a => { const i = T.undo.findIndex(x => x[0] === a.id); if (i < 0) throw new Error('That change can no longer be undone'); const [[, was]] = T.undo.splice(i, 1); for (const o of PER) T.off[o] = new Set(was.off[o]); T.held = was.held; W.orders = was.orders; return { ok: true }; },
    mcp_order_hours: () => ({ from_ms: Date.now() - 86400000, hours: 24, orders: Object.fromEntries(Object.entries(HOURS).map(([id, v]) => [id, { signed: Array.from({ length: 24 }, (x, i) => Math.round(v * (.6 + .4 * Math.sin(i / 3 + v)))), tried: Array.from({ length: 24 }, (x, i) => Math.round(v * (.6 + .4 * Math.sin(i / 3 + v))) + (i === 9 ? 2 : 0)) }])) }),
    mcp_order_outlook: outlook,
    mcp_order_pace: () => ({ hours: 24, block_secs: 1.5, landed: { mines: Math.round(ours().length * .9), refines: Math.round(ours().length * .8) }, players: Object.fromEntries(ours().filter(r => !r.dark && !r.err && (r.mine_eta_s !== null || r.refine_eta_s !== null)).map((r, i) => [r.player_id, [.05, .045, r.behaviour === 'raider' ? 1 : 0, i % 7 ? 0 : 1, 0]])) }),
    mcp_armada_structs: a => { const g = a.filter && a.filter.hull_group; if (!g || g.view !== 'owners') return { rows: [], total: 0, page: 0, page_size: 100, pages: 1, at_block: 2612440, columns: [], conditions: {} }; const L = ours().map(hull); return CASE() === 'old' ? { owners: L.map(({ types, building, ...x }) => x), at_block: 2612440 } : { kinds, owners: L, at_block: 2612440 }; },
  };
  for (const k of Object.keys(fix)) window.__FIX__[k] = guard(fix[k]);
  for (const k of Object.keys(next)) window.__FIX__[k] = k === 'mcp_armada_structs' ? guard(next[k]) : newer(next[k]);
})();
