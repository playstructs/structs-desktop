/* Sample data for Command ▸ Now and the frame. A made-up armada of any size:
 *   /_harness_console.html?n=2412#command     how many replicants (24 unless said; 0 is a new player)
 *   &case=quiet | many | failed | stale | long | slow | nosector | markup     what is going on
 */
(function () {
  'use strict';
  const q = new URLSearchParams(location.search), N = window.__CMD_N__ != null ? window.__CMD_N__ : q.get('n') === null ? 24 : Number(q.get('n')), CASE = () => window.__CMD_CASE__ || q.get('case') || '';
  const ago = m => Date.now() - m * 60000, ME = '1-194';
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const FIRST = ['Mira', 'Tallow', 'Osric', 'Ferren', 'Gillian', 'Bram', 'Ilse', 'Corvin', 'Dace', 'Wren'], LAST = ['Vale', 'Lindqvist', 'Marsh', 'Okoro', 'Pell', 'Strand', 'Quill', 'Rowe'];
  const P1 = ['Oymop', 'Brell', 'Vossa', 'Ketch', 'Anwyl', 'Calder', 'Thrun', 'Dorrin', 'Sable', 'Harrow'], P2 = ['Major', 'Minor', 'Prime', 'IV', 'Beta', 'Reach', 'VII', 'Hollow'];
  const KIND = ['productive', 'productive', 'productive', 'productive', 'productive', 'raider', 'bait', 'fortress', 'engineer'], SEC = [44, 44, 127, 127, 999, 0];
  const pfp = i => JSON.stringify({ head: 1 + i % 9, neck: 1 + i % 5, body: 1 + i % 8, arms: 1 + i % 7, background: 1 + i % 4 });
  function rows() {
    seed = 7;
    const out = [{ index: null, player_id: ME, name: 'You', role: 'primary', planet_id: '2-223', planet_name: 'Oymop Major', fleet_id: '9-194', alpha_ualpha: 418000000, ore: 120, planet_ore: 3, load: 140000, capacity: 166000, structs_load: 1000, sector: 44, dark: false, day: window.__DAY__.of(1, 3, 1), fetched_at_ms: ago(1), err: null }];
    for (let i = 1; i <= N; i++) {
      const kind = KIND[Math.floor(rnd() * KIND.length)], dug = rnd(), t = rnd(), lit = rnd() > .04, home = rnd() > .01;
      const name = CASE() === 'markup' ? '<img src=x onerror=alert(1)>' : CASE() === 'long' ? 'Bartholomew-Featherstonehaugh-' + i : FIRST[Math.floor(rnd() * 10)] + '-' + LAST[Math.floor(rnd() * 8)];
      out.push({ index: i, player_id: '1-' + (9000 + i), name, role: 'vplayer', behaviour: kind, planet_id: home ? '2-' + (9000 + i) : null, planet_name: home ? (CASE() === 'markup' ? '<img src=x>' : CASE() === 'long' ? 'Saint Bartholomew of the Outer Reaches ' + i : P1[Math.floor(rnd() * 10)] + ' ' + P2[Math.floor(rnd() * 8)]) : null, fleet_id: '9-' + (9000 + i),
        alpha_ualpha: Math.floor(rnd() * 900000), ore: kind === 'raider' ? 0 : Math.floor(rnd() * 5), planet_ore: dug < .06 ? 0 : 1 + Math.floor(rnd() * 5), load: 1000, capacity: 0, structs_load: 900,
        sector: CASE() === 'nosector' ? undefined : SEC[Math.floor(rnd() * 6)], dark: CASE() === 'nosector' ? undefined : !lit, day: CASE() === 'nosector' ? undefined : kind === 'productive' || kind === 'engineer' ? window.__DAY__.of(i, dug < .06 ? 0 : 3, t < .85 ? 1 : 0, !lit, i === held()) : { mine: [0, 3, 'no_rig'], refine: [0, 6, 'not_wanted'], visited: false },
        charge: 6, fetched_at_ms: ago(1), pfp_attrs: pfp(i), err: rnd() < .004 ? 'read timed out' : null });
    }
    return out;
  }
  function held() { return 9; }
  let kept = null; const all = () => { if (!kept) { kept = rows(); const hit = kept.filter(r => r.planet_id && !r.err && r.role !== 'primary')[3]; if (hit && hit.day && N > 3 && CASE() !== 'quiet') hit.day = { mine: [0, 3, 'under_raid'], refine: [4, 6, 'todo'], visited: true }; } return kept; };
  window.__CMD_ROWS__ = all;
  const own = i => all().filter(r => r.planet_id && !r.err && r.role !== 'primary')[i] || all()[0];
  const need = (key, kind, room, title, reason, plan, mins) => ({ key, kind, room, subject: { kind: 'planet', id: (plan && plan.args && plan.args.planet_id) || '' }, title, reason, plan, since_ms: ago(mins), scope: { me: true, armada: true } });
  const quiet = () => CASE() === 'quiet' || N < 1;
  const wait = v => (CASE() === 'slow' ? new Promise(() => {}) : v), no = () => { throw new Error('The guild server did not answer.'); };
  function needs() {
    if (quiet()) return { count: 0, rows: [], status: [] };
    const r = own(3);
    return { count: 6, status: [], rows: [
      need('dark:4-7', 'dark', 'industry', 'Substation · 4-7', 'share 1.5KW · ' + own(5).name + ' + 40 replicants dark', { label: 'Feed 4-7', act: 'feed', args: { substation_id: '4-7', need_share_mw: 1500000, add_mw: 400000 }, key: 'open' }, 20),
      need('raid-on-us:' + r.planet_id, 'raid_on_us', 'military', 'Raid on us · ' + r.planet_id, 'Kestrel at ' + r.planet_id + ' · shield 40', { label: 'Map', act: 'map', args: { planet_id: r.planet_id }, key: 'open' }, 2),
      need('join:0-1', 'join', 'galaxy', 'Pell-Strand · 1-55', 'asks to join Orbital Hydro', { label: 'Approve', act: 'approve', args: { guild: '0-1', guild_id: '0-1', player_ids: ['1-55'], substation_id: '4-1' }, key: 'open' }, 65),
      need('went-off:' + own(6).planet_id, 'went_off', 'industry', 'Refinery went off · ' + own(6).planet_id, 'no power for 12 minutes', { label: 'Map', act: 'map', args: { planet_id: own(6).planet_id }, key: 'open' }, 12),
      need('blocked:build', 'order_blocked', 'industry', 'Build is stuck', '14 replicants are short of power', null, 44), need('update', 'update', 'system', 'An update is ready', '', null, 300)] };
  }
  const trips = () => (quiet() ? [] : Array.from({ length: CASE() === 'many' ? 7 : 2 }, (x, i) => ({ raider_player: own(8 + i).player_id, raider_index: i, fleet_id: own(8 + i).fleet_id, home_planet: own(8 + i).planet_id, target_planet: '2-' + (7001 + i * 37), target_player: '1-' + (88 + i), started_ms: ago(6 + i), hashing: i % 2 === 0, left_home: i !== 5, siege_shots: 0, idle_rounds: 0, cmd_moves: 0, hunt: false, kills: 0, last_alive: [], returning: i === 4 ? 'won' : null, note: '' })));
  const NAMES = { '2-7001': 'Saltmarsh', '2-7038': 'Halcyon Reach', '2-7075': 'Dross', '2-7112': 'Marrow Deep', '2-7149': 'Cinder', '2-7186': 'Ashfall', '2-7223': 'Tern Rock' };
  Object.assign(window.__PLANET_NAMES__, NAMES);
  Object.assign(window.__FIX__, {
    mcp_roster: () => { if (CASE() === 'failed') no(); const r = all(); for (const x of r) if (x.planet_name) window.__PLANET_NAMES__[x.planet_id] = x.planet_name; return wait({ rows: r, refreshed_at_ms: ago(CASE() === 'stale' ? 25 : 1), refreshing: false, current_block: 2612440, read_at_ms: Date.now(), day: CASE() === 'nosector' ? undefined : window.__DAY__.roster(r, CASE()) }); },
    mcp_needs_you: () => (CASE() === 'failed' ? no() : wait(needs())),
    mcp_war_bundle: () => (CASE() === 'failed' ? no() : wait({ lists: {}, targets: N < 1 ? [] : Object.keys(NAMES).map((id, i) => ({ planet_id: id, planet_name: NAMES[id], stored_ore: 212 - i * 27, sector: SEC[i % 5], player_id: '1-' + (88 + i) })), expeditions: trips(), incidents: [], shot_budget: { used: 0, cap: 12 } })),
    mcp_raids: () => (CASE() === 'failed' ? no() : wait({ raids: quiet() ? [] : [{ planet_id: own(3).planet_id, live: true, our_side: 'defender', attacker: '1-88', defender: own(3).player_id, updated_ms: ago(2) }], live: 1, fetched_at_ms: Date.now() })),
    mcp_raid_race: a => ({ planet_id: a.planetId || a.planet_id || a.planet, status: 'armed', age_blocks: 28, secs_per_block: 5.4, est_seconds_at_our_rate: 640, answer_window_seconds: 218, answer_basis: 'our_rate', read_at_ms: Date.now() }),
    mcp_orders_status: () => (CASE() === 'failed' ? no() : wait({ orders: [{ id: 'harvest', name: 'Harvest', state: 'running', room: 'industry' }, { id: 'infuse', name: 'Infuse', state: 'running', room: 'industry' }, { id: 'build', name: 'Build', state: quiet() ? 'running' : 'blocked', blocked_by: 'power', room: 'industry' }], counts: { running: 2, holding: 0, blocked: quiet() ? 0 : 1 }, signing: { queued: quiet() ? 0 : 3, paused: false } })),
    terminal_replication: () => (CASE() === 'failed' ? no() : wait({ rates: N < 1 ? { ore_g_h: null, alpha_ualpha_h: null } : { ore_g_h: N * .11, alpha_ualpha_h: N * 98000, seized_g_h: 14, window_h: 6 }, hashing: { running: Math.min(16, N), pending: Math.floor(N / 30), saturated: N > 2000 } })),
    mcp_power_outlook: () => (CASE() === 'failed' ? no() : wait({ ok: true, player_id: ME, now_ms: Date.now(), stations: [], sources: [], subjects: [
      { id: ME, kind: 'player', name: 'You', headroom_mw: quiet() ? 940000000 : 212000000, need_mw: 0, supply_mw: 4100000000, players: 1, dark: 0, short_in_secs: null, events: [{ in_secs: 1500, what: 'build', object: '5-31', name: 'Ore Refinery', count: 3, change_mw: 0, after_mw: 212000000 }, ...(quiet() ? [] : [{ in_secs: 47000, what: 'rental_in', object: '11-55', name: 'Marrow', count: 1, change_mw: -450000000, after_mw: -238000000 }, { in_secs: 48500, what: 'rental_out', object: '11-56', name: 'Cinder Works', count: 1, change_mw: 90000000, after_mw: -148000000 }])] },
      { id: '4-7', kind: 'substation', name: 'North Ring', headroom_mw: 4000, need_mw: 0, supply_mw: 90000000, players: 41, dark: quiet() ? 0 : 41, short_in_secs: quiet() ? null : 47000, events: [] }] })),
    mcp_feed_lines: () => (CASE() === 'failed' ? no() : wait({ names: { '1-88': 'Kestrel' }, lines: N < 1 ? [] : Array.from({ length: 14 }, (x, i) => ({ id: 'l' + i, t_ms: ago(1 + i * 7), actor: i === 0 ? 'THEM' : i % 4 === 3 ? 'YOU' : 'ORDER', order: ['Harvest', 'Build', 'Raid'][i % 3], severity: i === 0 ? 'important' : 'routine', words: i === 0 ? '1-88 raids ' + own(3).planet_id : ['refined 5g at ', 'built an Ore Refinery at ', 'mined at '][i % 3] + own(4 + i).planet_id })) })),
    matrix_refs: a => ({ refs: (a.ids || []).map((id, i) => ({ id, kind: 'player', icon: 'icon-member', title: CASE() === 'long' ? 'Constantinopolitan-Featherstonehaugh' : ['Kestrel', 'Grimsby', 'Halcyon', 'Sable', 'Tern', 'Marlowe', 'Dredge'][(Number(id.split('-')[1]) - 88) % 7] || id, subtitle: 'CW', rows: [], actions: [] })) }),
    mcp_profiles_get: { profiles: [{ id: 'productive', label: 'Productive — mines and refines' }, { id: 'fortress', label: 'Fortress — holds its ground' }], assigned: {} },
  });
})();
