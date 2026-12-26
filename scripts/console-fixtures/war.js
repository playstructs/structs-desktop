/* Sample data for War and Since You Left (rooms/war.js, rooms/away.js), on the made-up armada of command.js.
 *   /_harness_console.html?n=2412#war/targets     &case=quiet | many | failed | slow | long | onus
 * Shapes: raid_sides.rs mcp_raid_sides, war.rs mcp_war_targets, raid_view.rs mcp_raids, raid_view/replay.rs mcp_raid_replay,
 * spectator.rs Snapshot, charts.rs `ledger`. The fleets are SimRaid's own shape, so the odds are really worked out.
 */
(function () {
  'use strict';
  const q = new URLSearchParams(location.search), N = window.__CMD_N__ != null ? window.__CMD_N__ : q.get('n') === null ? 24 : Number(q.get('n')), CASE = () => window.__CMD_CASE__ || q.get('case') || '';
  const F = window.__FIX__, NOW = Date.now(), ago = m => NOW - m * 60000, wait = v => (CASE() === 'slow' ? new Promise(() => {}) : v), no = () => { throw new Error('The guild server did not answer.'); };
  const WHO = ['Kestrel', 'Grimsby', 'Halcyon', 'Sable', 'Tern', 'Marlowe', 'Dredge', 'Cairn', 'Thresh', 'Orrin', 'Vex', 'Pike'], WHERE = ['Saltmarsh', 'Halcyon Reach', 'Dross', 'Marrow Deep', 'Cinder', 'Ashfall', 'Tern Rock', 'Low Ember', 'Quarry Nine', 'Bleak Harbour', 'Vantage', 'Coldwater'];
  const HP = { 1: 6 }, T = n => (HP[n] || (n >= 14 ? 3 : 3)), planet = i => '2-' + (7001 + i * 37), foe = i => '1-' + (7100 + i);
  const AMB = { 1: 'space', 2: 'space', 3: 'space', 4: 'space', 5: 'air', 6: 'air', 7: 'air', 8: 'land', 9: 'land', 10: 'land', 11: 'water', 12: 'water', 13: 'water', 14: 'land', 15: 'land', 16: 'space', 17: 'space' };
  let sid = 50000;
  const hull = (type, owner, side, o) => Object.assign({ id: '5-' + (++sid), type_id: type, owner, side, category: type >= 14 ? 'planet' : 'fleet', ambit: AMB[type], slot: 0, health: T(type), online: true, built: true, destroyed: false, hidden: false, protects: null }, o);
  const fleet = (owner, side, types, o) => { const l = types.map(t => hull(t, owner, side, t === 1 ? Object.assign({ is_command: true }, o) : null)); const c = l.find(x => x.type_id === 1); if (c && l[1] && l[1].ambit === c.ambit) l[1].protects = c.id; const slot = {}; for (const h of l) h.slot = slot[h.ambit + h.category] = (slot[h.ambit + h.category] || 0) + 1; return l; };
  const RIVAL = [[1, 2, 3, 5, 9, 10, 14, 15], [1, 14, 15], [1, 4, 12, 14, 15], [1, 3, 3, 5, 5, 8, 9, 11, 13, 14, 15, 16], [1, 9, 14, 15], [1, 2, 6, 10, 14, 15]];
  const WINDOW = [['siege', false, 'shut · siege'], ['cmd_offline', true, 'open · CMD offline'], ['fleet_away', true, 'open · fleet away'], ['siege', false, 'shut · siege'], ['destroyed', true, 'open · CMD destroyed'], ['siege', false, 'shut · siege']];
  const M = CASE() === 'quiet' && N < 1 ? 0 : 64, name = i => (CASE() === 'long' ? 'Constantinopolitan-Featherstonehaugh-' + i : WHO[i % 12] + (i >= 12 ? '-' + i : '')), place = i => (i < 12 ? (CASE() === 'long' ? 'Saint Bartholomew of the Outer Reaches ' + i : WHERE[i]) : null);
  const oreAt = i => Math.max(2, Math.round(640 / (1 + i * .16)));
  const sides = new Map();
  function side(i) {
    if (sides.has(i)) return sides.get(i);
    const w = WINDOW[i % 6], open = w[1], own = fleet(foe(i), 'defender', RIVAL[i % 6].filter(t => !(w[0] === 'fleet_away' && t < 14)), w[0] === 'cmd_offline' ? { online: false } : w[0] === 'destroyed' ? { destroyed: true, health: 0 } : null);
    const v = { planet_id: planet(i), owner: foe(i), owner_name: name(i), height: 4781000, planetary_shield: 25 + (i % 6) * 40, stored_ore: oreAt(i), structs: own, struct_types: {}, raid_status: null, raider_id: i === 4 && CASE() !== 'quiet' ? '1-6099' : null, block_start_raid: 0, owner_charge: 40, sim: { owner_capacity_mw: 2e6, owner_load_mw: 1e6 } };
    sides.set(i, v); return v;
  }
  const mates = () => F.mcp_roster().rows.filter(r => r.behaviour === 'raider' && r.planet_id && !r.err);
  const SHAPES = [[1, 2, 3, 3, 5, 5, 8, 9, 10, 11, 12, 13], [1, 2, 3, 5, 6, 9, 10, 12], [1, 3, 5, 9], [1, 4, 5, 9, 12, 13]];
  const shapes = () => { const m = mates(), all = N < 1 ? [] : SHAPES.map((t, k) => ({ who: m.filter((r, i) => i % 4 === k).slice(0, 40).map(r => ({ id: r.player_id, ore: 0 })), t, k })).filter(x => x.who.length); return all.map(x => ({ n: x.who.length, key: 'shape' + x.k, who: x.who, side: { id: 'shape' + x.k, structs: fleet(x.who[0].id, 'attacker', x.t), charge: 60, capacity_mw: 2e6, load_mw: 1e6 } })); };
  let kept = null;
  const DONE = [['attacker', 'raidSuccessful', 0, 912, 340], ['defender', 'attackerDefeated', 7, 0, 210], ['defender', 'raidSuccessful', 3, 40, 420], ['attacker', 'raidSuccessful', 8, 118, 95], ['attacker', 'attackerDefeated', 5, 0, 160], ['attacker', 'attackerRetreated', 2, 0, 500], ['defender', 'attackerDefeated', 7, 0, 260], ['attacker', 'raidSuccessful', 10, 64, 1500]];
  const ours = i => F.mcp_roster().rows.filter(r => r.planet_id && !r.err && r.role !== 'primary')[i] || F.mcp_roster().rows[0];
  const prevRaids = F.mcp_raids, prevRefs = F.matrix_refs;
  /* One volley, as the app records it. */
  const shot = (t, a, d, dmg, left, o) => Object.assign({ at_ms: t, attacker_id: a.id, attacker_type: a.name, attacker_ambit: a.ambit, attacker_player: a.owner, attacker_health_before: 3, attacker_health_after: 3,
    shots: [{ targetStructId: d.id, targetStructType: d.name, targetStructOperatingAmbit: d.ambit, targetPlayerId: d.owner, targetHealthBefore: left + dmg, targetHealthAfter: left, targetDestroyed: left === 0, damageDealt: dmg, evaded: dmg === 0, blocked: false }] }, o);
  const NAMES = { 1: 'Command Ship', 2: 'Battleship', 3: 'Starfighter', 5: 'Pursuit Fighter', 8: 'Mobile Artillery', 9: 'Tank', 12: 'Destroyer' };
  function replay(p, end) {
    const r = list().find(x => x.planet_id === p) || {}, H = (n, k, owner) => ({ id: '5-' + (n * 100 + k), name: NAMES[k], ambit: AMB[k], owner }), a = [1, 2, 3, 5, 9, 12].map(k => H(81, k, r.attacker)), d = [1, 2, 3, 9, 8].map(k => H(82, k, r.defender)), t = end - 400000, w = r.status === 'raidSuccessful';
    if (r.status === 'attackerRetreated') return { planet_id: p, attacks: [], rows: [], partial: false };
    const seq = [[a[2], d[2], 2, 1], [d[3], a[4], 1, 2], [a[2], d[2], 1, 0], [a[4], d[3], 0, 3], [a[4], d[3], 3, 0], [a[1], d[1], 3, 0], [a[0], d[0], 2, 4], [d[0], a[0], 2, w ? 4 : 1], [a[3], d[4], 3, 0]].concat(w ? [[a[1], d[0], 4, 0]] : [[d[0], a[0], 1, 0]]);
    return { planet_id: p, partial: false, rows: [], attacks: seq.map((x, i) => shot(t + i * 38000, x[0], x[1], x[2], x[3])) };
  }
  function list() { if (N < 1) return []; return DONE.map(([s, st, i, ore, m]) => { const o = ours(12 + i), us = s === 'defender'; return { planet_id: us ? o.planet_id : planet(i), fleet_id: '9-1', attacker: us ? foe(i) : o.player_id, defender: us ? o.player_id : foe(i), our_side: s, status: st, live: false, stale: false, seized_ore: ore, updated_ms: ago(m) }; }); }
  /* A fight as the app reads it (spectator.rs): both fleets, some already hit. */
  function snapshot(p, us, raider, owner) {
    const key = p + us; if (kept && kept.key === key) return kept.v;
    const def = fleet(owner, 'defender', us ? [1, 3, 9, 14, 15] : [1, 2, 3, 5, 9, 14, 15], us ? { online: false } : null), atk = fleet(raider, 'attacker', [1, 2, 3, 5, 9, 12]), t = window.StructsRef.TYPES;
    const all = def.concat(atk); for (const h of all) { h.type_name = t[h.type_id].name; h.max_health = T(h.type_id); h.is_command = h.type_id === 1; }
    def[1].health = 1; atk[2].health = 2; def[2].destroyed = !us; if (!us) { def[2].health = 0; def[0].health = 4; }
    const types = {}; for (const k of Object.keys(t)) types[k] = { id: Number(k), build_draw: k === '1' ? 50000 : 25000, primary_weapon_ambits: REACH[k] || 0, activate_charge: 5, defend_change_charge: 1 };
    const at = (Number(p.slice(2)) - 7001) / 37, foe1 = !us && Number.isInteger(at) && at >= 0 && at < M ? side(at) : null;
    const v = { planet_id: p, owner, owner_name: '', raider_id: raider, height: 4781388, block_start_raid: us ? 4781300 : 0, raid_status: us ? 'shieldsVulnerable' : 'initiated', planetary_shield: foe1 ? foe1.planetary_shield : 60, stored_ore: foe1 ? foe1.stored_ore : 212, owner_charge: 14, owner_overloaded: false, owner_energy: us ? '225K/200K' : '100K/200K', structs: all, struct_types: types, simraid: null, sim: { owner_capacity_mw: 200e6, owner_load_mw: 225e6 } };
    kept = { key, v }; return v;
  }
  /* A planet nobody is at: the same ships, with the names, the health and the reach the app reads them with. */
  const AT = { space: 16, air: 8, land: 4, water: 2 }, REACH = { 1: 32, 2: 24, 3: 16, 4: 24, 5: 24, 6: 12, 8: 12, 9: 4, 10: 24, 11: 18, 12: 6, 13: 6 };
  function peace(v) {
    const t = window.StructsRef.TYPES, types = {}; for (const k of Object.keys(t)) types[k] = { id: Number(k), type_name: t[k].name, build_draw: k === '1' ? 50000 : 25000, primary_weapon_ambits: REACH[k] || 0, secondary_weapon_ambits: 0, activate_charge: 5 };
    const structs = v.structs.map(h => Object.assign({}, h, { type_name: t[h.type_id].name, max_health: T(h.type_id), is_command: h.type_id === 1 })), c = structs.find(h => h.is_command);
    return Object.assign({}, v, { structs, struct_types: types, owner_defenses_secure: !!(c && !c.destroyed && c.online !== false), slots: { space: 4, air: 4, land: 4, water: 4 }, fleets: [], planet_name: window.__PLANET_NAMES__[v.planet_id] || '' });
  }
  const home = m => ({ planet_id: m.planet_id, owner: m.player_id, owner_name: m.name, height: 4781000, planetary_shield: 85, stored_ore: m.ore == null ? 212 : m.ore, structs: fleet(m.player_id, 'defender', [1, 2, 3, 5, 9, 12, 14, 15]), raid_status: null, block_start_raid: 0, sim: { owner_capacity_mw: 240e6, owner_load_mw: 225e6 } });
  const rosterRow = id => F.mcp_roster().rows.find(r => r.player_id === id) || null, GUILD = [['0-1', 'Orbital Hydro', 'OH'], ['0-2', 'Ruinwright', 'RUIN'], ['0-3', 'Outer Reach', 'OHX'], ['0-4', 'Vexillary', 'VEX'], ['0-5', 'Tidewright', 'TIDE']];
  function person(id) {
    const i = Number(id.slice(2)) - 7100, foeIs = i >= 0 && i < M, m = foeIs ? null : rosterRow(id); if (!foeIs && !m) return null;
    const g = foeIs ? GUILD[1 + i % 4] : GUILD[0], pl = foeIs ? planet(i) : m.planet_id;
    return { player_id: id, entity: { Player: { id, name: foeIs ? name(i) : m.name, guildId: g[0], guildRank: foeIs ? 3 + i % 5 : 2, substationId: '4-' + (foeIs ? 40 + i % 5 : 7), planetId: pl, fleetId: '9-' + id.slice(2), pfpClientRenderAttributes: JSON.stringify(foeIs ? { head: 1 + i % 9, neck: 1 + i % 5, body: 1 + i % 8, arms: 1 + i % 7, background: 1 + i % 4 } : m.pfp_attrs || { head: 4, neck: 2, body: 5, arms: 2, background: 3 }) },
      gridAttributes: { ore: String(foeIs ? oreAt(i) : m.ore || 0), load: '0', structsLoad: '225000000', capacity: foeIs || i % 3 ? '140000000' : '0', lastAction: '4780100' }, playerInventory: { rocks: { denom: 'ualpha', amount: '18400000' } } }, guild: { id: g[0], guild_id: g[0], name: g[1], tag: g[2] } };
  }
  const slots = (n, f) => Array.from({ length: n }, (x, i) => f(i, n));
  Object.assign(F, {
    mcp_war_targets: () => (CASE() === 'failed' ? no() : wait((() => { const rows = N < 0 ? [] : Array.from({ length: M }, (x, i) => { const w = WINDOW[i % 6]; if (place(i)) window.__PLANET_NAMES__[planet(i)] = place(i); return { player: foe(i), name: name(i), planet: planet(i), planet_name: place(i), guild: '0-' + (2 + i % 4), standing: i % 4 === 0 ? 'rival' : null, stored_ore: oreAt(i), shield: 25 + (i % 6) * 40, defenders: RIVAL[i % 6].length, score: 60 - i, window: { kind: w[0], open: w[1], words: w[2] }, gate: { picked: i % 9 === 1, blocked_by: '' }, reach: { ambit: 'land', of: 32, raiders: 32 }, sim_seed: '' }; });
      return { rows, total: rows.length, page: 0, page_size: 500, pages: 1, counts: { raidable: rows.length, window_open: rows.filter(r => r.window.open).length, rivals: rows.filter(r => r.standing).length, picked: rows.filter(r => r.gate.picked).length }, scanned_at_ms: window.__LOOKED__ || ago(1), at_block: 4781000, protected_not_listed: 0 }; })())),
    mcp_war_look: () => { window.__LOOKED__ = Date.now(); return { read: 400 }; },
    mcp_raid_sides: a => (CASE() === 'failed' ? no() : wait({ height: 4781000, block_secs: 1.5, hash_rate: 4e7, targets: Object.fromEntries(a.planets.map(p => [p, (Number(p.slice(2)) - 7001) / 37]).filter(x => Number.isInteger(x[1]) && x[1] >= 0 && x[1] < M).map(([p, i]) => [p, side(i)])), unread: a.planets.filter(p => !Number.isInteger((Number(p.slice(2)) - 7001) / 37)), shapes: shapes(), of: mates().length, held: N < 1 ? {} : { away: 2 }, age_ms: 900 })),
    mcp_raids: () => { if (CASE() === 'failed') no(); const v = prevRaids(); return Promise.resolve(v).then(d => (d && d.raids ? Object.assign({}, d, { raids: d.raids.concat(list()) }) : d)); },
    mcp_raid_replay: a => replay(a.planetId, a.endMs),
    mcp_raid_state: a => { const r = ours(3), i = (Number(a.planetId.slice(2)) - 7001) / 37, trip = F.mcp_war_bundle().expeditions.find(x => x.target_planet === a.planetId);
      if (!trip && a.planetId !== r.planet_id) { const mine = F.mcp_roster().rows.find(x => x.planet_id === a.planetId), known = Number.isInteger(i) && i >= 0 && i < M; if (mine || known) return wait({ ok: true, snapshot: peace(known ? side(i) : home(mine)) }); }
      return wait({ ok: true, snapshot: a.planetId === r.planet_id ? snapshot(a.planetId, true, '1-88', r.player_id) : snapshot(a.planetId, false, trip ? trip.raider_player : '', Number.isInteger(i) ? foe(i) : ours(12).player_id) }); },
    mcp_player_profile: (prev => a => (CASE() === 'failed' ? no() : wait(person(a.player) || (typeof prev === 'function' ? prev(a) : no()))))(F.mcp_player_profile),
    mcp_player_detail: a => { const m = rosterRow(a.player); return { player_id: a.player, index: m && m.role !== 'primary' ? 12 : null, name: m ? m.name : '', role: m ? m.role : '', struct_ids: [], struct_count: 8, structs_available: true, structs_error: null }; },
    mcp_object_records: (prev => a => ({ source: 'Configured chain LCD', records: a.ids.map(id => (/^4-/.test(id) ? { id, path: '/structs/substation/' + id, record: { Substation: { id }, gridAttributes: { connectionCapacity: '100000000', connectionCount: '12' } }, height: 4781000 } : /^2-/.test(id) ? { id, path: '/structs/planet/' + id, record: { Planet: { id, status: 'active' }, gridAttributes: { ore: '3' } }, height: 4781000 } : typeof prev === 'function' ? prev({ ids: [id] }).records[0] : { id, error: 'object not found', absent: true })) }))(F.mcp_object_records),
    mcp_raid_log: a => { const i = (Number(a.planetId.slice(2)) - 7001) / 37, foeIs = Number.isInteger(i) && i >= 0 && i < M, me1 = ours(12), who = foeIs ? me1.player_id : foe(3), day = d => new Date(NOW - d * 864e5).toISOString();
      return { planet_id: a.planetId, partial: false, players: { [who]: { name: foeIs ? me1.name : name(3), tag: foeIs ? 'OH' : 'TIDE' } }, rows: [['raidSuccessful', .1, 278], ['attackerDefeated', .4, 0], ['raidSuccessful', 1.2, 284], ['attackerRetreated', 3, 0]].map(([st, d, o], k) => ({ category: 'raid_status', actor: who, date: day(d), block: 4780000 - k * 40000, detail: 'raid ' + st + (o ? ' seized ' + o + ' ore' : '') })) }; },
    matrix_refs: a => { const d = prevRefs(a), by = new Map(((d && d.refs) || []).map(r => [r.id, r])); return { refs: (a.ids || []).map(id => { const i = Number(String(id).split('-')[1]) - 7100; return /^1-/.test(id) && i >= 0 && i < M ? { id, kind: 'player', icon: 'icon-member', title: name(i), subtitle: '[' + ['RUIN', 'OHX', 'VEX', 'TIDE'][i % 4] + '] PID #' + id, pfp_attrs: { head: 1 + i % 9, neck: 1 + i % 5, body: 1 + i % 8, arms: 1 + i % 7, background: 1 + i % 4 }, planet_id: planet(i) } : (r => (r && r.kind === 'player' && !r.pfp_attrs ? Object.assign({}, r, { pfp_attrs: { head: 4, neck: 2, body: 5, arms: 2, background: 3 } }) : r))(by.get(id)); }).filter(Boolean) }; },
    terminal_chart_series: (prev => a => (a.series && a.series[0] && a.series[0].source === 'ledger' && a.series.length === 6
      ? (() => { const n = a.points, step = a.windowS * 1000 / n, V = { ore_seized_in: i => [0, 40, 0, 912, 118][i % 5], ore_mined: i => 700 + (i * 137) % 300, ore_seized_out: () => 0, alpha_refined: i => (410 + (i * 61) % 90) * 1e6, hulls_lost: i => (i % 3 === 0 ? 4 : 0), hulls_killed: () => 6 }; return { start_ms: NOW - a.windowS * 1000, end_ms: NOW, step_ms: step, window_s: a.windowS, points: n, series: a.series.map(s => ({ source: 'ledger', metric: s.metric, subject: s.subject, values: N < 1 ? slots(n, () => null) : slots(n, i => (i === n - 1 ? null : V[s.metric](i))) })) }; })() : prev ? prev(a) : { series: [] }))(F.terminal_chart_series),
    /* What of theirs can shoot at the raider who would go: every third target nothing, one never read. */
    mcp_hits_us: a => ({ lead: a.lead, lead_fleet: '9-' + String(a.lead).slice(2), lead_ambits: ['space', 'land'], height: 1, age_ms: 900, rows: (a.planets || []).map(p => { const n = Number(p.slice(2)), k = n % 3 ? n % 5 + 1 : 0; return n % 7 === 6 ? { planet: p, owner: null, read: false, fleet_home: false, hits: null, by_ambit: {}, by_type: [], cannons: null } : { planet: p, owner: '1-4409', read: true, fleet_home: true, hits: k, by_ambit: k ? { space: k, land: 1 } : {}, by_type: [], cannons: n % 4 === 1 ? 1 : 0 }; }) }),
    mcp_ticket_preview: (prev => a => (a.act === 'raid' ? { act: 'raid', planet: a.args.planet, raider: a.args.raider, reviewed: 'x', signs_words: 'one signature · no charge', effect: Number(a.args.planet.slice(2)) % 5 === 0 ? [{ label: 'HOME', value: 'open while it is away', warn: true }] : [], refusal: null } : a.act === 'raid_bulk' ? { act: 'raid_bulk', pairs: a.args.planets.map((p, i) => ({ planet: p, raider: a.args.raiders[i] })), signs: [], signatures: a.args.planets.length, signs_words: ['none', 'one signature', 'two signatures', 'three signatures'][a.args.planets.length] || a.args.planets.length + ' signatures', effect: a.args.planets.map((p, i) => ({ label: p, value: a.args.raiders[i] + ' · open' })).concat([{ label: 'Net', value: '~4.2 g' }, { label: 'Home', value: a.args.planets.length + ' windows open while away · 2-1 · 2-2 · 40 ore at risk' }]), refusal: null } : prev ? prev(a) : no()))(F.mcp_ticket_preview),
    mcp_war_bundle: (prev => a => { const d = prev(a); return !d || d.then ? d : Object.assign({}, d, { targets: (d.targets || []).map(t => { const i = (Number(String(t.planet_id).slice(2)) - 7001) / 37; return Number.isInteger(i) && i >= 0 && i < M ? Object.assign({}, t, { stored_ore: oreAt(i) }) : t; }), lists: Object.assign({}, d.lists, { rival_guilds: [{ guild_id: '0-2', label: 'Ruinwright' }] }) }); })(F.mcp_war_bundle),
    mcp_feed_mark_seen: a => ({ left_at_ms: a.at_ms }),
  });
  const lines = F.mcp_feed_lines; F.mcp_feed_lines = a => Promise.resolve(lines(a)).then(d => Object.assign({}, d, { left_at_ms: ago(CASE() === 'here' ? 5 : 450) }));
})();
