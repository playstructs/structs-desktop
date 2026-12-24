// Simulator raid runs (SimRaid) checks.
//
//   node scripts/harness-tests/simraid.test.mjs
//
// 1. The chain's work rule against the mirror's golden vectors
//    (src-tauri/src/mirror/golden/work.json, generated from structsd's
//    own work.go): every CalculateDifficulty triple and every ready_age.
// 2. The planet rules SimRaid adds to the fleet-duel engine, each naming the
//    Go it pins: the raid gate and clock, the raid proof, jamming, the
//    Planetary Defense Cannon, the shield, blocking vs countering, charge,
//    the free Deactivate, the raider's defeat.
// 3. Same seed → same result; the measured prior behaves as its numbers say.
// 4. The B7 fixture planet (simraid-b7.fixture.json): the readout's numbers.
// 5. Gaps: what cannot be computed is named and left out.
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(resolve(repo, p), 'utf8');
let failures = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ok ' : 'FAIL ') + name + (ok || detail == null ? '' : ' — ' + detail));
  if (!ok) failures++;
}

function load(files) {
  const ctx = vm.createContext({ window: {}, console });
  ctx.globalThis = ctx;
  for (const f of files) vm.runInContext(read('frontend/' + f), ctx);
  return ctx.window;
}
const W = load(['simulator-types.js', 'simulator-chain.js', 'simraid.js']);
const SimRaid = W.SimRaid, T = W.SimulatorTypes.types;
const byName = Object.fromEntries(T.map((t) => [t.type, t]));
const tid = (name) => byName[name].id;
const FX = JSON.parse(read('scripts/harness-tests/simraid-b7.fixture.json'));

/* ── 1. Golden vectors (mirror) ─────────────────────────────────────────── */
console.log('— the work rule, against the mirror’s golden vectors');
{
  // u64 values past 2^53 stay strings so BigInt gets them exact.
  const g = JSON.parse(read('src-tauri/src/mirror/golden/work.json').replace(/([[,:]\s*)(\d{16,})(?=\s*[\],}])/g, '$1"$2"'));
  let bad = g.target.filter(([age, range, bits]) => SimRaid.requiredBits(age, range) !== Number(bits));
  check(`RequiredBits matches all ${g.target.length} golden rows`, g.target.length > 5000 && bad.length === 0, JSON.stringify(bad.slice(0, 5)));
  bad = g.raid.filter(([shield, range]) => Number(shield) < 1e15 && SimRaid.raidRange(Number(shield)) !== Number(range));
  check(`RaidRange matches ${g.raid.length} golden shields`, g.raid.length > 500 && bad.length === 0, JSON.stringify(bad.slice(0, 5)));
  bad = g.opens.filter(([range, age]) => Number(range) > 1 && Number(range) < 1e7 && SimRaid.readyAge(Number(range), 31) !== Number(age));
  check('the first legal age matches the golden openings', bad.length === 0, JSON.stringify(bad.slice(0, 5)));
  check('shield 37 is a range of 34, and at age 16 needs 14 zeros (B7:1 proof line)', SimRaid.raidRange(37) === 34 && SimRaid.difficulty(16, 34) === 14);
  check('…it opens at age 24 and is as easy as it gets once the age reaches the range', SimRaid.readyAge(34, 31) === 24 && SimRaid.requiredBits(34, 34) === 4);
}

/* ── helpers ────────────────────────────────────────────────────────────── */
const D = '1-1', A = '1-2';
const st = (id, name, owner, category, ambit, extra = {}) => ({
  id, type_id: tid(name), owner, side: owner === D ? 'defender' : 'attacker', category, ambit, slot: 0,
  health: extra.health ?? byName[name].maxHealth, destroyed: false, online: true, built: true, hidden: false, ...extra,
});
function snap(structs, o = {}) {
  return {
    planet_id: '2-1', owner: D, height: 1000, planetary_shield: o.shield ?? 25, block_start_raid: o.start ?? 990,
    raiding_fleet: o.noRaider ? null : '9-2', raider_id: o.noRaider ? null : A, stored_ore: o.ore === undefined ? 500 : o.ore,
    owner_last_action: o.dla ?? 900, raider_last_action: o.ala ?? 900,
    structs, sim: Object.assign({ hash_rate: 1e7, block_secs: 5 }, o.sim || {}),
  };
}
function chainOf(s, seed = 't') {
  const m = SimRaid.normalize(s, {});
  return new SimRaid.Chain(Object.assign({ seed }, m));
}
const ATTACK = '/structs.structs.MsgStructAttack';
const atk = (from, to, ws = 'primaryWeapon') => ({ '@type': ATTACK, operatingStructId: from, targetStructId: [to], weaponSystem: ws });
function blockOf(c, txs) {
  for (const [signer, msg] of txs) c.submit(signer, msg);
  return c.produceBlock();
}
const shotRows = (tx) => (tx.events.find((e) => e.category === 'struct_attack') || { detail: { eventAttackShotDetail: [] } }).detail.eventAttackShotDetail;
const attackDetail = (tx) => (tx.events.find((e) => e.category === 'struct_attack') || {}).detail || {};

/* ── 2. Planet rules ────────────────────────────────────────────────────── */
console.log('\n— the raid gate and the clock (planet_cache.go)');
{
  const base = () => [
    st('5-1', 'Command Ship', D, 'fleet', 'space', { is_command: true, online: false }),
    st('5-2', 'Ore Refinery', D, 'planet', 'land'),
    st('5-9', 'Command Ship', A, 'fleet', 'space', { is_command: true }),
    st('5-10', 'Starfighter', A, 'fleet', 'space'),
  ];
  let c = chainOf(snap(base()));
  check('offline Command Ship: the gate is open, the clock runs', c.vulnerable() && c.planet.clockStart === 990);
  blockOf(c, [[D, { '@type': '/structs.structs.MsgStructDeactivate', structId: '5-2' }], [D, { '@type': '/structs.structs.MsgStructActivate', structId: '5-1' }]]);
  check('a free Deactivate then Activate shuts it in one block and clears the clock (RefreshRaidVulnerability)', !c.vulnerable() && c.planet.clockStart === 0 && c.planet.shut === true);
  check('…and Deactivate spent no charge, Activate did', c.players[D].lastAction === 1001);

  c = chainOf(snap(base()));
  const r = blockOf(c, [[D, { '@type': '/structs.structs.MsgStructActivate', structId: '5-1' }]]);
  check('no headroom and no Deactivate: Activate refused capacity_exceeded (ActivationReadinessCheck)', r.txs[0].ok === false && r.txs[0].code === 'player_power');

  c = chainOf(snap(base(), { start: 0, noRaider: true, sim: {} }), 'arrive');
  // A raid not yet sent: the fleet arrives next block at an open gate.
  const m = SimRaid.normalize(snap(base().filter((s) => s.owner === D), { start: 0, noRaider: true }), { raider: { id: A, fleet_id: '9-2', last_action: 900, structs: base().filter((s) => s.owner === A) } });
  c = new SimRaid.Chain(Object.assign({ seed: 'x' }, m));
  blockOf(c, [[A, { '@type': '/structs.structs.MsgFleetMove', fleetId: '9-2', destination: '2-1' }]]);
  check('arriving at an open gate starts the clock at arrival (SetLocationListStart; mirror arriving_first_starts_the_raid)', c.planet.raider === '9-2' && c.planet.clockStart === 1001 && c.planet.arrived === 1001);
  const second = blockOf(c, [[A, { '@type': '/structs.structs.MsgFleetMove', fleetId: '9-2', destination: '2-1' }]]);
  void second;

  const up = base(); up[0].online = true;
  c = chainOf(snap(up, { start: 0 }));
  check('online Command Ship on station: shields up, no clock', !c.vulnerable() && c.planet.clockStart === 0);
  blockOf(c, [[D, { '@type': '/structs.structs.MsgStructDeactivate', structId: '5-1' }]]);
  check('…taking it offline mid-raid starts the clock at that block (mirror a_command_ship_going_offline)', c.vulnerable() && c.planet.clockStart === 1001);

  c = chainOf(snap(base(), { sim: { defender_fleet_away: true } }));
  check('a fleet off station opens the gate whatever its Command Ship (IsDefenderCommandStructVulnerable)', c.vulnerable() && /away/.test(c.gateWhy()));
}

console.log('\n— the raid proof (msg_server_planet_raid_complete.go)');
{
  const base = () => [
    st('5-1', 'Command Ship', D, 'fleet', 'space', { is_command: true, online: false }),
    st('5-9', 'Command Ship', A, 'fleet', 'space', { is_command: true }),
  ];
  const done = (achieved) => ({ '@type': '/structs.structs.MsgPlanetRaidComplete', fleetId: '9-2', achieved });
  let c = chainOf(snap(base()));
  let b = blockOf(c, [[A, done(SimRaid.requiredBits(11, 25))]]);
  check('before the job opens even a good enough proof is refused (work failure)', b.txs[0].ok === false && b.txs[0].code === 'work_failure');
  c = chainOf(snap(base(), { start: 981 }));
  b = blockOf(c, [[A, done(SimRaid.requiredBits(20, 25) - 1)]]);
  check('a proof short of the difficulty at the executing age is refused (work failure)', b.txs[0].ok === false && b.txs[0].code === 'work_failure');
  c = chainOf(snap(base(), { start: 981 }));
  b = blockOf(c, [[A, done(SimRaid.requiredBits(20, 25))]]);
  check('a proof at the difficulty lands: all the stored ore, fleet home', b.txs[0].ok && c.planet.taken === 500 && c.planet.storedOre === 0 && c.planet.raider === null);
  const up = base(); up[0].online = true;
  c = chainOf(snap(up, { start: 0 }));
  b = blockOf(c, [[A, done(4)]]);
  check('shields up: refused shields_active', b.txs[0].ok === false && b.txs[0].code === 'shields_active');
  const dr = SimRaid.doneRange({ shield: 37, clock_start: 2591354, from: 2591371, hash_rate: 6.2e6, block_secs: 5.9 });
  check('done range at shield 37, 6.2 MH/s: blocks 2,591,378–2,591,381 (B7:1, ages 24–27)', dr && dr.from === 2591378 && dr.to === 2591381, JSON.stringify(dr));
  const fast = SimRaid.doneRange({ shield: 37, clock_start: 2591354, from: 2591371, hash_rate: 12.4e6, block_secs: 5.9 });
  check('…doubling the rate moves the finish by under a block (no hash lever)', fast.to - dr.to <= 0 && dr.from - fast.from <= 1, JSON.stringify(fast));
}

console.log('\n— jamming and the cannon (attack_context.go resolveEvasion / resolvePlanetaryDefense)');
{
  const lineup = (sats, extra = {}) => [
    st('5-1', 'Command Ship', D, 'fleet', 'space', { is_command: true }),
    st('5-3', 'Ore Extractor', D, 'planet', 'land'),
    ...Array.from({ length: sats }, (_, i) => st('5-2' + i, 'Jamming Satellite', D, 'planet', 'space')),
    st('5-9', 'Command Ship', A, 'fleet', 'space', { is_command: true }),
    st('5-11', 'Battleship', A, 'fleet', 'space'),
    st('5-12', 'Starfighter', A, 'fleet', 'space'),
    ...(extra.pdc ? [st('5-30', 'Planetary Defense Cannon', D, 'planet', 'land')] : []),
  ];
  function evadeRate(sats, shooter, ws, target, n = 600, simX = {}) {
    let ev = 0;
    for (let i = 0; i < n; i++) {
      const c = chainOf(snap(lineup(sats), { start: 0, sim: simX }), 'jam' + i);
      const b = blockOf(c, [[A, atk(shooter, target, ws)]]);
      const rows = shotRows(b.txs[0]);
      if (rows.some((r) => r.evadedByPlanetaryDefenses)) ev++;
    }
    return ev / n;
  }
  const one = evadeRate(1, '5-11', 'secondaryWeapon', '5-20');
  check(`one Jamming Satellite: a guided shot at a planetary struct is intercepted 1 in 3 (${one.toFixed(3)})`, Math.abs(one - 1 / 3) < 0.06);
  const two = evadeRate(2, '5-11', 'secondaryWeapon', '5-20');
  check(`two: 1 − (2/3)² = 5 in 9 (${two.toFixed(3)}) (LowOrbitBallisticsInterceptorNetworkRecalculate)`, Math.abs(two - 5 / 9) < 0.06);
  check('unguided ordnance is never jammed', evadeRate(2, '5-11', 'primaryWeapon', '5-3', 200) === 0);
  check('a fleet struct is never jammed (only planetary targets)', evadeRate(2, '5-12', 'primaryWeapon', '5-1', 200) === 0);
  check('an offline owner backs no interception', evadeRate(2, '5-11', 'secondaryWeapon', '5-20', 200, { owner_capacity_mw: 0, owner_load_mw: 1 }) === 0);

  let c = chainOf(snap(lineup(0, { pdc: true }), { start: 0 }));
  let b = blockOf(c, [[A, atk('5-11', '5-3')]]);
  let d = attackDetail(b.txs[0]);
  check('a shot at a planetary struct takes the cannon’s fire: 1 per online PDC', d.planetaryDefenseCannonDamage === 1 && c.structs['5-11'].health === 2);
  c = chainOf(snap(lineup(0, { pdc: true }), { start: 0 }));
  b = blockOf(c, [[A, atk('5-12', '5-1')]]);
  d = attackDetail(b.txs[0]);
  check('…a shot at a fleet struct takes none (measured live 2026-08-07)', !d.planetaryDefenseCannonDamage);
  c = chainOf(snap(lineup(1), { start: 0, shield: 37 }));
  const before = c.planet.shield;
  // Starfighter volleys (2 each, guided, so some are jammed) until the 6 HP Satellite dies.
  for (let i = 0; i < 30 && !c.isDestroyed(c.structs['5-20']); i++) { c.players[A].lastAction = c.height - 10; blockOf(c, [[A, atk('5-12', '5-20')]]); }
  check('destroying the Jamming Satellite drops the shield by 12 and the interceptor count to 0 (GoOffline)', c.isDestroyed(c.structs['5-20']) && c.planet.shield === 25 && c.planet.lobin === 0, `shield ${before} → ${c.planet.shield}`);
}

console.log('\n— blocking vs countering (attack_context.go ResolveDefenders)');
{
  const lineup = () => [
    st('5-1', 'Command Ship', D, 'fleet', 'space', { is_command: true, online: false }),
    st('5-4', 'Starfighter', D, 'fleet', 'space', { protects: '5-1' }),
    st('5-5', 'Frigate', D, 'fleet', 'air', { protects: '5-1' }),
    st('5-6', 'Ore Extractor', D, 'planet', 'space', { protects: '5-1' }),
    st('5-9', 'Command Ship', A, 'fleet', 'space', { is_command: true }),
    st('5-12', 'Starfighter', A, 'fleet', 'space'),
  ];
  const c = chainOf(snap(lineup()));
  const b = blockOf(c, [[A, atk('5-12', '5-1')]]);
  const row = shotRows(b.txs[0]).slice(-1)[0];
  check('the same-ambit defender blocks and takes the volley', row.blocked && row.blockedByStructId === '5-4' && c.structs['5-4'].health === 1 && c.structs['5-1'].health === 6);
  const counters = (row.eventAttackDefenderCounterDetail || []).map((x) => x.counterByStructId).sort();
  check('every registered fleet defender counters, the cross-ambit Frigate too (it never blocks)', counters.join() === '5-4,5-5', counters.join());
  check('a planetary struct never defends (CanDefend false)', !counters.includes('5-6'));
  check('counter damage: Starfighter 1 + Frigate 1 off a 3 HP Starfighter', c.structs['5-12'].health === 1);
  const second = blockOf(c, [[A, atk('5-12', '5-1')]]);
  check('one charged act a block: the next is refused insufficient charge (charge = height − lastAction)', second.txs[0].ok === false && second.txs[0].code === 'insufficient_charge');
}

console.log('\n— the raider’s defeat (CanTriggerRaidDefeatByDestruction)');
{
  const lineup = () => [
    st('5-1', 'Command Ship', D, 'fleet', 'space', { is_command: true, online: false, health: 2 }),
    st('5-4', 'Starfighter', D, 'fleet', 'space'),
    st('5-9', 'Command Ship', A, 'fleet', 'space', { is_command: true, health: 2 }),
    st('5-12', 'Starfighter', A, 'fleet', 'space'),
  ];
  let c = chainOf(snap(lineup()));
  blockOf(c, [[D, atk('5-4', '5-9')]]);
  check('the raider’s Command Ship destroyed at the planet: attacker defeated, clock cleared', c.planet.defeated === true && c.planet.raider === null && c.planet.clockStart === 0);
  c = chainOf(snap(lineup()));
  blockOf(c, [[A, atk('5-12', '5-1')]]);
  check('the defender’s Command Ship destroyed at home: no defeat, the gate stays open and the clock keeps running', c.isDestroyed(c.structs['5-1']) && !c.planet.defeated && c.vulnerable() && c.planet.clockStart === 990);
}

/* ── 3. Seeds and the prior ─────────────────────────────────────────────── */
console.log('\n— same seed, same runs');
{
  const f = FX.frames['2591370'];
  const a = SimRaid.run(f, { seed: 's1', prices: FX.prices });
  const b = SimRaid.run(f, { seed: 's1', prices: FX.prices });
  check('the same seed reproduces every run exactly', JSON.stringify(a) === JSON.stringify(b));
  const outs = new Set(['s2', 's3', 's4', 's5', 's6'].map((s) => JSON.stringify(SimRaid.run(f, { seed: s }).runs)));
  check('different seeds draw different runs', outs.size > 1);
  check('runs default to 20', a.of === 20 && a.runs.length === 20 && a.runs.every((r, i) => r.run === i + 1));
  const n = 7;
  check('runs: n of n', SimRaid.run(f, { seed: 's1', runs: n }).of === n);
}
{
  // The galaxy prior: p_awake 0.06, median 8.5. At a fresh window with the
  // proof done ~27–29 blocks in, the shut share is
  // p × (1 − 2^(−~27.5 / 8.5)) ≈ 0.054; 400 runs sit inside ±0.04 of it.
  const f = JSON.parse(JSON.stringify(FX.frames['2591370']));
  f.height = f.block_start_raid;          // the window has just opened
  delete f.sim.defender;
  const r = SimRaid.run(f, { seed: 'prior', runs: 400 });
  const shut = 1 - r.lands_first / r.of;
  check(`the measured prior: ${(shut * 100).toFixed(1)} % shut first (expected ~5.4 %)`, Math.abs(shut - 0.054) < 0.04);
  // A person answers in seconds: on a chain 3.5 times as fast the same 45 s is 3.5 times the blocks.
  const quick = JSON.parse(JSON.stringify(f)); quick.sim.block_secs = 1.5;
  const q = SimRaid.run(quick, { seed: 'prior', runs: 400 });
  check('…on a 1.5 s chain he has the same seconds, so more blocks', q.model.defender.median === 29.9 && q.lands_first >= r.lands_first, JSON.stringify(q.model.defender) + ' ' + q.lands_first + ' ' + r.lands_first);
  check('…and the prior is listed as assumed, with its source', r.assumed.some((x) => x.key === 'defender' && /p_awake 0.06/.test(x.value) && /planet_activity/.test(x.source)));
  const late = SimRaid.run(FX.frames['2591370'], { seed: 'prior', runs: 400, defender: { p_awake: null, median: null, awake_at: null } });
  check('…an open window already 16 blocks unanswered weighs the prior down', late.lands_first / late.of >= r.lands_first / r.of);
  const auto = SimRaid.run(FX.frames['2591370'], { seed: 'auto', defender: { mode: 'auto' } });
  check('Response on auto (every 20 s scan) reactivates first in every run', auto.lands_first === 0 && auto.runs.every((x) => x.result === 'shut' && /reactivated 5-33138/.test(x.stopped_by)));
  const none = SimRaid.run(FX.frames['2591370'], { seed: 'absent', defender: { mode: 'absent' } });
  check('an absent defender: the proof lands in every run', none.lands_first === 20);
}

/* ── 4. The B7 fixture planet ───────────────────────────────────────────── */
console.log('\n— B7 fixture: Raid 2-8812 (seed ' + FX.seed + ')');
{
  const f370 = FX.frames['2591370'], f375 = FX.frames['2591375'], f376 = FX.frames['2591376'];
  const o = { seed: FX.seed, runs: FX.runs, prices: FX.prices };
  const r = SimRaid.run(f370, o);
  check('370 (B7:1): gate open · 5-33138 offline', r.gate.open && r.gate.why === '5-33138 offline');
  check('…proof difficulty 14, done ~2,591,378–2,591,381', r.proof.difficulty === 14 && r.proof.done.from === 2591378 && r.proof.done.to === 2591381, JSON.stringify(r.proof));
  check('…proof lands first in 14 of 20', r.lands_first === FX.expect['2591370'].lands_first && r.of === 20, r.lands_first);
  check('…Expected 14 ÷ 20 × 3,900 = 2,730 ore; nothing raider-side lost while it waits, so Net ~2,730 α', r.expected_ore === 2730 && r.net_alpha === 2730 && !r.losses.some((l) => l.side === 'attacker'), JSON.stringify(r.losses));
  check('…every shut names the reactivation', r.runs.filter((x) => x.result === 'shut').every((x) => /^reactivated 5-33138$/.test(x.stopped_by)));
  check('…a landing takes all 3,900, a shut none (no partial take)', r.runs.every((x) => (x.result === 'landed' ? x.ore === 3900 : x.ore === 0)));
  check('…landings fall in the done range', r.runs.filter((x) => x.result === 'landed').every((x) => x.block >= 2591378 && x.block <= 2591381));
  check('…nothing the fixture states is assumed', r.assumed.length === 0, JSON.stringify(r.assumed));
  check('…no gaps', r.gaps.length === 0, JSON.stringify(r.gaps));

  const lock = SimRaid.run(f370, Object.assign({ plan: 'lock' }, o));
  check('…the lock lever (Attack 5-33138): lands first 14 → 20 of 20', lock.lands_first === FX.expect['2591370'].lock_lands_first, lock.lands_first);
  check('…one shot kills the 2 HP Command Ship', lock.runs.every((x) => x.shots >= 1) && lock.losses.some((l) => l.side === 'defender' && l.type === 'Command Ship' && l.in === 20));
  check('…Net prices the Starfighters it loses (P(lost) × 300)', Math.abs(lock.net_alpha - (lock.expected_ore - (lock.losses.find((l) => l.type === 'Starfighter' && l.side === 'attacker') || { alpha: 0 }).alpha)) < 1e-9);

  const r375 = SimRaid.run(f375, o);
  check('375 (B7:1b): Halcyon seen acting, Refinery off → proof lands first in 8 of 20', r375.lands_first === FX.expect['2591375'].lands_first, r375.lands_first);
  check('…with the power free, no Deactivate is needed', r375.runs.filter((x) => x.result === 'shut').length === 12);
  const r376 = SimRaid.run(f376, o);
  check('376 (B7:1c): Command Ship destroyed → window locked, 20 of 20', r376.lands_first === 20 && r376.gate.why === '5-33138 destroyed');
  check('the readout’s odds change only the way the board draws: 14 → 8 → 20', r.lands_first > r375.lands_first && r376.lands_first === 20);
  check('tooClose: 14 vs 3 is a call, 14 vs 13 too close', !SimRaid.tooClose(r, { lands_first: 3, of: 20 }) && SimRaid.tooClose(r, { lands_first: 13, of: 20 }));
}

console.log('\n— a raid not yet sent (Raid Ticket, B6:2)');
{
  const f = JSON.parse(JSON.stringify(FX.frames['2591370']));
  f.height = 2591353;
  f.block_start_raid = 0; f.raid_status = null; f.raiding_fleet = null; f.raider_id = null; f.raider_last_action = null;
  const raider = { id: '1-4219', fleet_id: '9-4219', last_action: 2591340, structs: f.structs.filter((s) => s.side === 'attacker').map((s) => Object.assign({}, s, { health: 3 })) };
  raider.structs.find((s) => s.id === '5-40210').health = 6;
  f.structs = f.structs.filter((s) => s.side === 'defender').map((s) => (s.id === '5-33138' ? Object.assign({}, s, { health: 6 }) : s));
  f.owner_last_action = 2591300;
  f.sim.defender = { mode: 'human', p_awake: 1, median: 15, awake_median: 2, awake_at: null };
  const r = SimRaid.run(f, { seed: FX.seed, prices: FX.prices, raider });
  check('the plan defaults to the lock for a raid not yet sent', r.model.plan === 'lock');
  check('the clock starts at arrival, the block after the send (no transit)', r.proof && r.proof.clock_start === 2591354);
  check('the runs carry the Simulator table: result · stopped by · shots · lost · ore', r.runs.every((x) => ['landed', 'shut', 'defeated', 'held'].includes(x.result) && 'stopped_by' in x && Number.isInteger(x.shots) && Array.isArray(x.lost) && Number.isFinite(x.ore)));
  check('a 6 HP Command Ship takes 3 Starfighter hits, one every 3 blocks', r.runs.filter((x) => x.result === 'landed').every((x) => x.shots >= 3));
}

console.log('\n— the defender’s seat (B7:5-shaped: shields up, Response on auto)');
{
  const V = D, K = A;
  const s = snap([
    st('5-9021', 'Command Ship', V, 'fleet', 'space', { is_command: true }),
    st('5-9040', 'Starfighter', V, 'fleet', 'space', { protects: '5-9021' }),
    st('5-9044', 'Frigate', V, 'fleet', 'space', { health: 3 }),
    st('5-3185', 'Command Ship', K, 'fleet', 'space', { is_command: true, health: 4 }),
  ], { start: 0, shield: 25, ore: 1240, sim: { hash_rate: 6.2e6, block_secs: 5.9, defender: { mode: 'auto' } } });
  const r = SimRaid.run(s, { seed: 'b7-5', plan: 'lock', seat: 'defender', prices: FX.prices });
  check('shields up: the gate is shut and no proof line is drawn', r.gate.open === false && r.proof === null);
  check(`the raid lands in few runs (${r.lands_first} of 20): Response kills the raider’s Command Ship first`, r.lands_first <= 4 && r.runs.filter((x) => x.result === 'defeated').length >= 14);
  check('the defender seat prices what is at risk, not a raider’s Net', r.at_risk_alpha === r.lands_first / 20 * 1240 && r.net_alpha === undefined);
}

/* ── 4b. r24 D4: a recorded fight replayed (T1:2–4, Nov 18) ──────────── */
console.log('\n— Nov 18 replayed from the record (plan \'recorded\', simraid-nov18.fixture.json)');
{
  const N = JSON.parse(read('scripts/harness-tests/simraid-nov18.fixture.json'));
  const replay = (rules, protect, extra = {}) => SimRaid.run(N.snapshot, Object.assign({ seed: N.seed, plan: 'recorded', recorded: N.recorded, defender: { mode: 'auto', rules: N.rules[rules], protect } }, extra));
  const hm = (blocks, secs) => { const m = Math.round(blocks * secs / 60); return Math.floor(m / 60) + ' h ' + (m % 60) + ' m'; };

  const v1 = replay('v1', false);
  const ex = (r) => r.destroyed.find((d) => d.id === '5-9033');
  check('v1 as lived: the Extractor destroyed at 208 in every run', v1.runs.every((r) => ex(r) && ex(r).block === 2399208), JSON.stringify(v1.runs[0].destroyed));
  const er = v1.runs[0].erased.find((e) => e.id === '5-9033');
  check('…~11 h 49 m of mining erased (7,210 blocks × 5.9 s from the clock at 2,391,998)', er && er.blocks === 7210 && hm(er.blocks, 5.9) === '11 h 49 m', JSON.stringify(er));
  check('…and he lands at 228 with the 410 ore, 20 of 20', v1.lands_first === 20 && v1.runs.every((r) => r.result === 'landed' && r.block === 2399228 && r.ore === 410));
  check('…20 of 20 the same (no dice: his shots are the record\'s)', v1.of === 20 && v1.same_every_run === true);
  check('…the proof lands at its recorded block, never by lottery', replay('v1', false, { seed: 'other' }).runs.every((r) => r.block === 2399228));
  const rep = v1.runs[0].rules;
  check('…what each rule did under v1: grudge and charge held fired; Bring it home held by Protect; own hulls out',
    rep['vesk-1'].fired != null && rep['vesk-2'].fired != null && rep['vesk-3'].why === 'not_matched' && rep['vesk-4'].why === 'protect_off' && rep['vesk-5'].why === 'own_hulls_out' && rep.defend.why === 'protect_off', JSON.stringify(rep));
  check('…nothing assumed (the record states it all)', v1.assumed.length === 0, JSON.stringify(v1.assumed));

  const alone = replay('v1', true);
  check('Protect alone (v1, on): Response brings the fleet home at 191–194 and the window shuts', alone.runs.every((r) => r.shut_at >= 2399191 && r.shut_at <= 2399194 && /^recalled 9-195$/.test(r.stopped_by)), alone.runs.map((r) => r.shut_at).join());
  check('…the 410 ore is kept, 20 of 20', alone.lands_first === 0 && alone.runs.every((r) => r.ore === 0));
  check('…but the Extractor still falls at 208 (Protect guards only the Command Ship)', alone.runs.every((r) => ex(r) && ex(r).block === 2399208 && r.erased.some((e) => e.blocks === 7210)));
  check('…20 of 20 the same', alone.same_every_run === true);

  const v5 = replay('v5', true);
  check('v5 (Guard the Extractor, Protect on): the Extractor is kept in 20 of 20 runs', v5.runs.every((r) => !ex(r) && r.hp['5-9033'] > 0), v5.runs.map((r) => r.hp['5-9033']).join());
  check('…0 h erased and the 410 ore kept, 20 of 20', v5.runs.every((r) => r.erased.length === 0 && r.ore === 0) && v5.lands_first === 0);
  check('…his Battleship falls by 202', v5.runs.every((r) => r.destroyed.some((d) => d.id === '5-3187' && d.block <= 2399202)));
  check('…the rule fired at the first scan, 191–194', v5.runs.every((r) => r.rules['vesk-4'].fired >= 2399191 && r.rules['vesk-4'].fired <= 2399194));
  const off5 = replay('v5', false);
  check('v5 with Protect off: the rule waits on it (the record plays as lived)', off5.runs.every((r) => r.rules['vesk-4'].why === 'protect_off' && ex(r) && ex(r).block === 2399208) && off5.lands_first === 20);
  check('the same seed reproduces a replay exactly', JSON.stringify(replay('v5', true)) === JSON.stringify(v5));
  const none = SimRaid.run(N.snapshot, { seed: N.seed, plan: 'recorded' });
  check('plan \'recorded\' with no record: no odds, the record named', none.lands_first === null && none.gaps.some((g) => g.key === 'recorded'));
}

/* ── 5. Gaps ────────────────────────────────────────────────────────────── */
console.log('\n— gaps: named, never filled in');
{
  const f = FX.frames['2591370'];
  const noPrice = SimRaid.run(f, { seed: 'g' });
  check('no prices: Net is left out and named', noPrice.net_alpha === undefined && noPrice.gaps.some((g) => g.key === 'net_alpha') && noPrice.lands_first != null);
  const lockNoSf = SimRaid.run(f, { seed: FX.seed, plan: 'lock', prices: { ore: 1 } });
  const lostSf = lockNoSf.losses.some((l) => l.side === 'attacker');
  check('a lost hull with no price: Net left out and the type named', !lostSf || (lockNoSf.net_alpha === undefined && lockNoSf.gaps.some((g) => g.key === 'net_alpha' && /Starfighter/.test(g.why))));
  const g2 = JSON.parse(JSON.stringify(f)); g2.stored_ore = null;
  const noOre = SimRaid.run(g2, { seed: 'g', prices: FX.prices });
  check('no stored ore: Expected and Net left out, odds kept', noOre.expected_ore === undefined && noOre.net_alpha === undefined && noOre.lands_first != null && noOre.gaps.some((g) => g.key === 'expected_ore'));
  const g3 = JSON.parse(JSON.stringify(f)); g3.structs.push({ id: '5-99', type_id: 999, owner: g3.owner, side: 'defender', category: 'planet', ambit: 'land', online: true, built: true });
  const unknown = SimRaid.run(g3, { seed: 'g' });
  check('a struct of an unknown type: no odds at all, the struct named', unknown.lands_first === null && unknown.gaps.some((g) => g.key === 'types' && /5-99/.test(g.why)));
  const g4 = JSON.parse(JSON.stringify(f)); g4.raiding_fleet = null; g4.raider_id = null; g4.structs = g4.structs.filter((s) => s.side === 'defender');
  const noRaider = SimRaid.run(g4, { seed: 'g' });
  check('no raider at the planet and none given: no odds, named', noRaider.lands_first === null && noRaider.gaps.some((g) => g.key === 'raider'));
  const g5 = JSON.parse(JSON.stringify(f)); delete g5.sim;
  const bare = SimRaid.run(g5, { seed: 'g' });
  check('a bare spectator snapshot runs, listing every input it assumed (rate, block time, power, attention)', bare.lands_first != null
    && ['hash_rate', 'block_secs', 'power', 'defender'].every((k) => bare.assumed.some((a) => a.key === k)), bare.assumed.map((a) => a.key).join());
  const W2 = load(['simulator-types.js', 'simraid.js']);
  const noEngine = W2.SimRaid.run(f, {});
  check('without simulator-chain.js: no odds, the engine named', noEngine.lands_first === null && noEngine.gaps.some((g) => g.key === 'engine'));
  check('prices accept the Prices table rows and a plain map alike', SimRaid.run(f, { seed: 'p', prices: { rows: [{ item: 'ore', alpha: 1 }] } }).net_alpha === SimRaid.run(f, { seed: 'p', prices: { ore: 1 } }).net_alpha);
  check('…an Ore Extractor price is not the ore price', SimRaid.run(f, { seed: 'p', prices: [{ item: 'Ore Extractor', alpha: 50 }] }).gaps.some((g) => g.key === 'net_alpha' && /no ore price/.test(g.why)));
}

console.log('\n— the fleet-duel engine is untouched');
{
  const src = read('frontend/simulator-chain.js');
  check('simulator-chain.js still opens with the duel’s own header (no raid blocks in it)', /^\/\* A local structsd/.test(src) && !/SimRaid/.test(src));
}

console.log(failures ? failures + ' failing check(s)' : 'all checks passed');
process.exit(failures ? 1 : 0);
