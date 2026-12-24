/* SimRaid: raid runs on a planet's four bands, seeded.
 *
 * Loads after simulator-types.js and simulator-chain.js (the struct combat
 * engine it extends); no window, no DOM, no network.
 *
 * ── API (stable; War, the Map's race readout and the Raid Ticket call it) ──
 *
 *   SimRaid.run(snapshot, opts) → {
 *     lands_first,      // runs where the proof landed before the gate shut
 *                       // (null when a gap stops the runs)
 *     of,               // runs (opts.runs, default 20)
 *     expected_ore?,    // lands_first ÷ of × stored ore (a landing takes all)
 *     net_alpha?,       // seat 'attacker': expected_ore × ore Alpha − priced attacker losses
 *     at_risk_alpha?,   // seat 'defender': lands_first ÷ of × stored ore × ore Alpha
 *     losses: [{ side, type, type_id, in, count, alpha_each?, alpha? }],
 *                       // in = runs that lost at least one; count = total lost;
 *                       // alpha = count ÷ of × alpha_each (expected Alpha per raid)
 *     runs: [{ run, result, block, stopped_by, shots, lost:[{id,type,side}], ore,
 *              destroyed:[{id,type,block,side}], erased:[{id,type,work,blocks}],
 *              hp:{id: health}, shut_at, rules }],
 *                       // erased: a planetary Extractor's (Refinery's) clock
 *                       // age at its destruction, from sim.mine_clock_start
 *                       // (refine_clock_start); absent when no clock is given
 *     same_every_run,   // every run ended the same way (result, losses,
 *                       // erasures, ore)
 *                       // result: 'landed' | 'shut' | 'defeated' | 'held'
 *     proof: { clock_start, difficulty, shield, done:{from,to} } | null,
 *                       // done = the blocks the lottery is 5 % and 95 % through
 *                       // (null while the gate is shut: no proof odds then)
 *     gate: { open, why },
 *     model: { seed, plan, seat, runs, horizon, hash_rate, block_secs, defender },
 *     assumed: [{ key, value, source }],   // inputs not read from the snapshot
 *     gaps: [{ key, why }],                // numbers it could not compute
 *   }
 *
 *   opts = {
 *     runs: 20, seed: 'any string or number',
 *     plan: 'wait' | 'lock' | 'recorded' | { target: '5-…' },
 *            // 'recorded' (r24 D4): the raider's acts are the record's
 *            // (opts.recorded.acts: { block, kind: 'attack' | 'landed' |
 *            // 'left', struct, target, ws, by }): each shot is signed at its
 *            // recorded block, the proof lands at its recorded block when
 *            // the gate lets it (no lottery), and a shut window does not end
 *            // the run (what the record did next still plays).
 *            // the raider's acts from now: 'wait' signs nothing more (the
 *            // proof against the defender); 'lock' shoots the defender's
 *            // Command Ship until destroyed (the lock lever); {target} shoots
 *            // that struct until destroyed. Default 'wait' with a raider at
 *            // the planet, 'lock' for a raid not yet sent (opts.raider).
 *     wait: 0,              // blocks before the raider's first act
 *     trace: false,         // each run also carries trace: [{block, txs, events}]
 *     seat: 'attacker' | 'defender',
 *     hash_rate: H/s,       // the raid proof's rate (raid task status)
 *     block_secs: 1.5,      // seconds a block (default: the app's measure)
 *     horizon: blocks,      // default 3 × shield, at least 60
 *     prices: { ore: Alpha, structs: { 'Starfighter' | 3 | 'struct:3': Alpha } }
 *           | [{ item: 'ore' | type name | 'struct:3', alpha }],   // mcp_board_prices rows
 *     types: [...],         // struct-type catalogue; default SimulatorTypes.types
 *     defender: { mode: 'human' | 'auto' | 'absent', p_awake, median,
 *                 awake_at, awake_median, scan_blocks,
 *                 rules, protect },
 *            // rules (r24 D4): the doctrine's acts in their order, instead
 *            // of the fixed reactivate → recall → shoot: [{ id, act:
 *            // 'reactivate' | 'recall' | 'recall_guard' | 'recall_shoot' |
 *            // 'shoot' | 'grudge' | 'hold_charge' | 'defend' | 'advise',
 *            // needs_protect, guard, ward, own_hulls, hp }]. A rule that
 *            // needs Protect my own planet and fleet does nothing while
 *            // protect is false. Each run reports, per rule, the block it
 *            // first fired or why it did not (rules: { id: { fired, why } }).
 *     recorded: { acts: [...] },   // with plan 'recorded'
 *     raider: { id, fleet_id, last_action | charge, capacity_mw, load_mw,
 *               structs: [snapshot struct rows] },   // a raid not yet sent:
 *                                                    // it arrives next block
 *   }
 *
 *   SimRaid.requiredBits(age, range)   types.RequiredBits (integer form)
 *   SimRaid.difficulty(age, range)     …as leading zeros, four bits each
 *   SimRaid.raidRange(shield)          types.RaidRange
 *   SimRaid.readyAge(range, bits)      the first age that asks no more than bits
 *   SimRaid.doneRange({ shield, clock_start, from, hash_rate, block_secs })
 *   SimRaid.interval(n, of)            Wilson 90 % bounds on n of `of`
 *   SimRaid.tooClose(a, b)             two results whose intervals overlap
 *
 * ── Snapshot shape (mcp/spectator.rs `enriched_snapshot`, as pulled by the
 *    Map and War; every field optional unless marked) ──
 *
 *   planet_id*, owner*, height*, planetary_shield, block_start_raid,
 *   raid_status, raiding_fleet, raider_id, stored_ore,
 *   owner_last_action, owner_charge, raider_last_action, raider_charge,
 *   owner_overloaded, raider_overloaded, owner_defenses_secure,
 *   structs*: [{ id, type_id, owner, side: 'defender'|'attacker',
 *                category: 'planet'|'fleet', ambit, slot, health, max_health,
 *                destroyed, online, built, hidden, protects, is_command }],
 *   struct_types (not read: the catalogue carries the rates the chain rolls)
 *
 *   plus, when known, a `sim` block the snapshot does not carry yet:
 *   sim: { owner_capacity_mw, owner_load_mw, raider_capacity_mw,
 *          raider_load_mw, raider_arrived, defender_fleet_away,
 *          defender: { … as opts.defender } }
 *
 * ── What a run is ──
 * Block by block from snapshot.height + 1, each side signs at most one
 * charged act a block (charge = height − lastAction), the proof lands in a
 * block with the chance its hash rate buys at that block's difficulty, and
 * the block's transactions run in a seeded order. A run ends at the first of:
 * the proof lands (landed), the gate shuts (shut: the clock restarts at age
 * 0, so the proof did not land first), the raider's Command Ship dies
 * (defeated), or the horizon (held). Combat is SimulatorChain's transcription
 * of structsd, here at the planet: planetary structs as targets, the Jamming
 * Satellite's interception of guided shots at planetary structs, Planetary
 * Defense Cannon fire on any attacker of a planetary struct, blocking by the
 * first ready same-ambit defender and countering by every registered one, the
 * shield setting the proof's range, and the raid gate (structsd f6dc0047fa89
 * attack_context.go resolveEvasion / resolvePlanetaryDefense, planet_cache.go
 * IsDefenderCommandStructVulnerable / RefreshRaidVulnerability /
 * LowOrbitBallisticsInterceptorNetworkRecalculate, struct_cache.go GoOnline /
 * GoOffline / isReachable / IsProtecting, msg_server_planet_raid_complete.go).
 *
 * The defender's attention is not on chain: a human defender is awake in a
 * run with probability p_awake (weighed down by every block the open window
 * has already gone unanswered) and acts after an exponential delay (median);
 * pass awake_at when the defender has been seen acting in this raid (a THEM
 * line: a Deactivate, a shot) and the delay runs from there (awake_median).
 * Response on 'auto' acts every scan (3 blocks). The defaults are measured
 * (DEFAULT_REACT) and listed in `assumed` whenever used.
 */
(function (root) {
  'use strict';

  var Base = root.SimulatorChain;
  var VERSION = 1;
  var COMMAND = 'Command Ship';

  /* Galaxy prior for a human defender: structs.planet_activity raid_status,
   * 2026-10-01 → 2026-12-03, windows that opened (shieldsVulnerable) and were
   * decided: 2,277 landed, 114 shut (ongoing) and 18 attackerDefeated before
   * landing; the shuts came a median 8.5 blocks after the window opened
   * (p25 3, p75 14.75). 132 of 2,409 ≈ 0.055 shut first; with landings a
   * median 29 blocks in, p_awake ≈ 0.055 ÷ (1 − 2^(−29 ÷ 8.5)) ≈ 0.06.
   * Seen awake: the p25 of the shut delay, 3 blocks. */
  var DEFAULT_REACT = { p_awake: 0.06, median: 8.5, awake_median: 3 };
  // Those blocks were 5.28 s long, and a person answers in seconds: a run turns them into its own chain's blocks.
  var REACT_BLOCK_SECS = 5.28;
  var REACT_SOURCE = 'planet_activity 2026-10-01 → 2026-12-03: 132 of 2,409 opened windows shut first, median 8.5 blocks of 5.28 s';
  // mcp/auto_response.rs while a planet is raided: every 3 blocks, never sooner than 4 s.
  var RESPONSE_SCAN_BLOCKS = 3, RESPONSE_SCAN_FLOOR_SECS = 4;
  // The app's measured block time (units.js, from Rust chain_clock); the last measure on record where that is not loaded.
  function paceSecs() { var U = root.StructsUnits; return U && U.blockSecs ? U.blockSecs() : 1.5; }
  var HASH_RATE_FLOOR = 1e6;            // a CPU-class floor when no rate is given
  var DONE_LO = 0.05, DONE_HI = 0.95;

  function hash32(str) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h >>> 0;
  }
  function mulberry(a) {
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function num(v) { if (v == null || v === '') return null; var n = Number(v); return isFinite(n) ? n : null; }

  /* ── The chain's work rules ───────────────────────────────────────────── */

  /* types.RequiredBits (x/structs/types/timed_work.go, chain v0.24):
   * 256 − max{k ≤ 252 : range^k ≤ age^252}, 4 once the age reaches the range,
   * 256 while there is nothing to price. In integers. */
  var bitsCache = {}, OPENING_BITS = 31, SHIELD_BASE = 25;
  function requiredBits(age, range) {
    var key = String(age) + ':' + String(range);
    if (bitsCache[key] != null) return bitsCache[key];
    var a = BigInt(age), r = BigInt(range), out;
    if (a < 2n || r < 2n) out = 256;
    else if (a >= r) out = 4;
    else {
      var top = a ** 252n, lo = 0, hi = 252;
      while (lo + 1 < hi) {
        var mid = (lo + hi) >> 1;
        if (r ** BigInt(mid) <= top) lo = mid; else hi = mid;
      }
      out = 256 - lo;
    }
    bitsCache[key] = out;
    return out;
  }
  /* types.RaidRange: the first 200 points of shield above the base count for
   * three quarters; under the base no raid job opens. */
  function raidRange(shield) {
    if (shield < SHIELD_BASE) return 0;
    var band = Math.min(shield - SHIELD_BASE, 200);
    return shield - band + Math.floor(band * 75 / 100);
  }
  /* The same as the leading zeros a player reads: four bits each. */
  function difficulty(age, range) { return Math.floor(requiredBits(age, range) / 4); }
  /* The smallest age whose bits are ≤ target; a proof is refused above OPENING_BITS. */
  function readyAge(range, target) {
    var r = Number(range);
    if (target < 4 || r < 2) return null;
    var lo = 2, hi = r;
    while (lo < hi) {
      var mid = lo + Math.floor((hi - lo) / 2);
      if (requiredBits(mid, r) <= target) hi = mid; else lo = mid + 1;
    }
    return lo;
  }
  /* The chance a proof lands in the block executing at `age`: every hash in
   * the block before it is an independent draw at 2^−bits. */
  function landChance(age, shield, perBlock) {
    var bits = requiredBits(age, raidRange(shield));
    return bits > OPENING_BITS ? 0 : 1 - Math.exp(-perBlock * Math.pow(2, -bits));
  }
  function doneRange(o) {
    var shield = num(o.shield), start = num(o.clock_start);
    if (shield == null || start == null || start <= 0) return null;
    var per = (num(o.hash_rate) || HASH_RATE_FLOOR) * (num(o.block_secs) || paceSecs());
    var from = Math.max(num(o.from) || start + 1, start + 1);
    var miss = 1, lo = null;
    for (var h = from; h <= from + 4 * shield + 64; h++) {
      miss *= 1 - landChance(h - start, shield, per);
      if (lo == null && 1 - miss >= DONE_LO) lo = h;
      if (1 - miss >= DONE_HI) return { from: lo, to: h };
    }
    return null;
  }

  /* Wilson score interval, z = 1.645. */
  function interval(n, of) {
    if (!of) return null;
    var z = 1.645, p = n / of, z2 = z * z;
    var c = (p + z2 / (2 * of)) / (1 + z2 / of);
    var w = z * Math.sqrt(p * (1 - p) / of + z2 / (4 * of * of)) / (1 + z2 / of);
    return { lo: Math.max(0, c - w), hi: Math.min(1, c + w) };
  }
  function tooClose(a, b) {
    if (!a || !b || a.lands_first == null || b.lands_first == null) return false;
    var x = interval(a.lands_first, a.of), y = interval(b.lands_first, b.of);
    return !(x.hi < y.lo || y.hi < x.lo);
  }

  /* ── The planet as a chain (SimulatorChain, at a planet) ──────────────── */

  var STATUS = Base ? Base.STATUS : {};
  var AMBIT_FLAG = Base ? Base.AMBIT_FLAG : {};

  function RaidChain(m) {
    this.types = {};
    for (var i = 0; i < m.types.length; i++) this.types[m.types[i].id] = m.types[i];
    this.seed = String(m.seed);
    this.height = m.height;
    this.planetId = m.planet.id;
    this.players = clone(m.players);
    this.fleets = clone(m.fleets);
    this.structs = clone(m.structs);
    this.defenders = clone(m.defenders);
    this.destructionQueue = {};
    this.mempool = [];
    this.txSeq = 0;
    this.planet = clone(m.planet);
    this.log = [];
  }
  if (Base) {
    RaidChain.prototype = Object.create(Base.prototype);
    RaidChain.prototype.constructor = RaidChain;
  }
  var P = RaidChain.prototype;

  P.playerOnline = function (pid) { var p = this.players[pid]; return !!p && p.load <= p.capacity; };
  P.defFleet = function () { return this.fleets[this.planet.defFleet] || null; };
  P.raiderFleet = function () { return this.planet.raider ? this.fleets[this.planet.raider] : null; };
  P.atHome = function (s) { return s.owner === this.planet.owner; };
  /* Where a struct is: the planet's own structs, the defender's fleet while
   * on station, the visiting fleet while it heads the list. */
  P.atPlanet = function (s) {
    if (!s) return false;
    if (s.locationType === 'planet') return true;
    var f = this.fleets[s.locationId];
    if (!f) return false;
    return f.owner === this.planet.owner ? !!f.onStation : this.planet.raider === f.id;
  };

  /* planet_cache.go IsDefenderCommandStructVulnerable. */
  P.vulnerable = function () {
    var f = this.defFleet();
    if (!f) return true;
    if (!f.onStation) return true;
    if (!f.commandStruct) return true;
    var c = this.structs[f.commandStruct];
    if (!c) return true;
    if (this.isDestroyed(c)) return true;
    return !this.isOnline(c);
  };
  P.gateWhy = function () {
    var f = this.defFleet();
    if (!f) return 'no defending fleet';
    if (!f.onStation) return 'fleet ' + f.id + ' away';
    var c = f.commandStruct && this.structs[f.commandStruct];
    if (!c) return 'no Command Ship';
    if (this.isDestroyed(c)) return c.id + ' destroyed';
    if (!this.isOnline(c)) return c.id + ' offline';
    return c.id + ' online';
  };
  /* planet_cache.go RefreshRaidVulnerability. */
  P.refreshRaid = function () {
    if (!this.planet.raider) return;
    if (this.vulnerable()) {
      if (!this.planet.clockStart) {
        this.planet.clockStart = this.height;
        this.planet.opened = true;
        this.raidEvent('shieldsVulnerable');
      }
    } else if (this.planet.clockStart) {
      this.planet.clockStart = 0;
      this.planet.shut = true;
      this.raidEvent('ongoing');
    }
  };
  P.raidEvent = function (status, extra) {
    var d = { status: status, fleet_id: this.planet.raider, planet_id: this.planetId };
    if (extra) for (var k in extra) d[k] = extra[k];
    if (this.ctx) this.emit('raid_status', d);
    else this.log.push({ category: 'raid_status', detail: d });
  };

  /* struct_cache.go ReadinessCheck: destroyed, offline, or an offline owner. */
  P.readinessCheck = function (s) {
    if (this.isDestroyed(s)) throw Object.assign(new Error(s.id + ' is destroyed (readiness_check)'), { code: 'struct_state' });
    if (!this.isOnline(s)) throw Object.assign(new Error(s.id + ' is offline (readiness_check)'), { code: 'struct_state' });
    if (!this.playerOnline(s.owner)) throw Object.assign(new Error('player ' + s.owner + ' is offline'), { code: 'player_power' });
  };
  /* struct_cache.go isReachable, for one planet with one visitor: the
   * planet's side reaches the fleet heading its list, and that fleet reaches
   * everything on the planet. */
  P.isReachable = function (from, to) {
    if (!this.atPlanet(from) || !this.atPlanet(to)) return false;
    if (!this.planet.raider) return false;
    return from.owner !== to.owner;
  };
  /* struct_cache.go IsProtecting: co-located with its ward. */
  P.isProtecting = function (d, t) {
    if (d.locationId === t.locationId) return true;
    return d.owner === t.owner && this.atPlanet(d) && this.atPlanet(t);
  };
  P.canCounterAttack = function (counter, attacker) {
    if (this.isDestroyed(counter) || !this.isOnline(counter) || !this.playerOnline(counter.owner)) return 'readiness';
    if (this.ctx.counterSpent[counter.id]) return 'spent';
    if (this.isDestroyed(attacker)) return 'destroyed';
    if (!Base.canCounterTargetAmbit(this.typeOf(counter), counter.ambit, attacker.ambit)) return 'out_of_range';
    if (!this.isReachable(counter, attacker)) return 'unreachable';
    return null;
  };

  /* struct_cache.go GoOnline / GoOffline: the owner's load, the planet's
   * shield and defence counts, and the Command Ship's raid hook. */
  function planetEffects(self, s, sign) {
    if (s.locationType !== 'planet' || s.owner !== self.planet.owner) return;
    var t = self.typeOf(s);
    if (t.oreReserveDefenses && t.oreReserveDefenses !== 'noOreReserveDefenses') {
      self.planet.shield = Math.max(0, self.planet.shield + sign * (t.planetaryShieldContribution || 0));
    }
    if (t.planetaryDefenses === 'defensiveCannon') self.planet.cannons = Math.max(0, self.planet.cannons + sign);
    if (t.planetaryDefenses === 'lowOrbitBallisticInterceptorNetwork') self.planet.lobin = Math.max(0, self.planet.lobin + sign);
  }
  P.goOffline = function (s) {
    if (!this.isOnline(s)) return;
    this.players[s.owner].load -= this.typeOf(s).passiveDraw || 0;
    planetEffects(this, s, -1);
    this.setStatus(s, STATUS.ONLINE, false);
    if (this.isDefenderCommand(s)) this.refreshRaid();
  };
  P.goOnline = function (s) {
    this.players[s.owner].load += this.typeOf(s).passiveDraw || 0;
    planetEffects(this, s, +1);
    this.setStatus(s, STATUS.ONLINE, true);
    if (this.isDefenderCommand(s)) this.refreshRaid();
  };
  P.isDefenderCommand = function (s) { var f = this.defFleet(); return !!f && f.commandStruct === s.id; };

  /* DestroyAndCommit + CanTriggerRaidDefeatByDestruction: a Command Ship
   * away from home defeats its fleet, which goes home. */
  P.destroy = function (s) {
    if (this.isDestroyed(s)) return;
    var t = this.typeOf(s);
    this.goOffline(s);
    this.destroyStructDefender(s.id);
    this.setStatus(s, STATUS.DESTROYED, true);
    s.destroyedAt = this.height;
    if (t.triggerRaidDefeatByDestruction && !this.atHome(s)) {
      var f = this.fleetOf(s);
      if (f && this.planet.raider === f.id) {
        this.raidEvent('attackerDefeated');
        this.planet.raider = null;
        this.planet.clockStart = 0;
        this.planet.defeated = true;
      }
    }
    (this.destructionQueue[this.height] = this.destructionQueue[this.height] || []).push(s.id);
  };

  /* One target, as the chain resolves it, with the planetary evasion
   * (resolveEvasion) the fleet duel leaves out. */
  P.shotAgainst = function (attacker, at, ws, target) {
    var tt = this.typeOf(target);
    var healthBefore = target.health;
    var why = this.canAttack(attacker, target, ws);
    if (why) throw Object.assign(new Error(attacker.id + ' cannot attack ' + target.id + ': ' + why), { code: 'combat_targeting' });
    var control = Base.weaponField(at, ws, 'Control');
    var n = control === 'guided' ? tt.guidedDefensiveSuccessRateNumerator : tt.unguidedDefensiveSuccessRateNumerator;
    var d = control === 'guided' ? tt.guidedDefensiveSuccessRateDenominator : tt.unguidedDefensiveSuccessRateDenominator;
    var evaded = false, planetary = false;
    if (n && d) evaded = this.isSuccessful(target, n, d);
    if (!evaded && target.locationType === 'planet' && control === 'guided'
      && this.planet.owner === target.owner && this.planet.lobin > 0 && this.playerOnline(target.owner)) {
      // LowOrbitBallisticsInterceptorNetworkRecalculate: 1 − (2/3)^n.
      var den = Math.pow(3, this.planet.lobin), fail = Math.pow(2, this.planet.lobin);
      evaded = planetary = this.isSuccessful(target, den - fail, den);
    }
    if (tt.category === 'planet') this.ctx.planets[this.planetId] = true;
    var r = { evaded: evaded, counters: [], block: null, volley: null, targetCounter: null };
    this.resolveDefenders(attacker, at, ws, target, evaded, r);
    if (!evaded && !(r.block && r.block.blocked) && this.isOnline(attacker)) r.volley = this.volleyOn(attacker, at, ws, target, false);
    if (at.attackCounterable && Base.weaponField(at, ws, 'Counterable')) {
      if (!this.canCounterAttack(target, attacker)) r.targetCounter = this.counterDamage(attacker, target);
    }
    var rows = this.endShot(attacker, at, ws, target, tt, healthBefore, r);
    if (planetary) rows.forEach(function (row) { row.evadedByPlanetaryDefenses = true; row.evadedCause = 'lowOrbitBallisticInterceptorNetwork'; });
    return rows;
  };
  /* resolvePlanetaryDefense runs after recoil and before Finalize, which is
   * where the base engine emits the attack: the cannons fire there. */
  P.emit = function (category, detail, owner) {
    if (category === 'struct_attack' && this.ctx && Object.keys(this.ctx.planets).length) {
      var a = this.structs[detail.attackerStructId];
      var at = a && this.typeOf(a);
      var counterable = at && at.attackCounterable && Base.weaponField(at, detail.weaponSystem, 'Counterable');
      if (a && counterable && !this.isDestroyed(a) && this.planet.cannons > 0 && this.playerOnline(this.planet.owner)) {
        var dmg = this.planet.cannons;
        if (this.decrementHealth(a, dmg) === 0) this.destroy(a);
        detail.planetaryDefenseCannonDamageToAttacker = true;
        detail.planetaryDefenseCannonDamage = dmg;
        detail.planetaryDefenseCannonDamageDestroyedAttacker = this.isDestroyed(a);
        detail.attackerHealthAfter = a.health;
      }
    }
    return Base.prototype.emit.call(this, category, detail, owner);
  };

  /* A failed transaction reverts the planet too. */
  P.deliver = function (tx, block) {
    var saved = clone(this.planet);
    var r = Base.prototype.deliver.call(this, tx, block);
    if (!r.ok) this.planet = saved;
    return r;
  };
  P.route = function (signer, msg) {
    this.ctx.planets = {};          // the planets this attack targets
    switch (msg['@type']) {
      case '/structs.structs.MsgFleetMove': return this.fleetMove(signer, msg);
      case '/structs.structs.MsgPlanetRaidComplete': return this.raidComplete(signer, msg);
      default: return Base.prototype.route.call(this, signer, msg);
    }
  };
  /* msg_server_fleet_move.go: free, lands in its block. */
  P.fleetMove = function (signer, msg) {
    var f = this.fleets[msg.fleetId];
    if (!f || f.owner !== signer) throw Object.assign(new Error('fleet ' + msg.fleetId + ' not playable'), { code: 'permission' });
    if (msg.destination === 'home') {
      if (f.owner === this.planet.owner) { f.onStation = true; this.refreshRaid(); return; }
      if (this.planet.raider === f.id) { this.planet.raider = null; this.planet.clockStart = 0; this.raidEvent('attackerRetreated'); }
      f.atPlanet = false;
      return;
    }
    if (this.planet.raider && this.planet.raider !== f.id) throw Object.assign(new Error('queue_full'), { code: 'queue_full' });
    // SetLocationListStart: the clock starts at arrival when the gate is open.
    this.planet.raider = f.id;
    f.atPlanet = true;
    this.planet.arrived = this.height;
    this.raidEvent('initiated');
    this.planet.clockStart = 0;
    if (this.vulnerable()) { this.planet.clockStart = this.height; this.planet.opened = true; this.raidEvent('shieldsVulnerable'); }
  };
  /* msg_server_planet_raid_complete.go */
  P.raidComplete = function (signer, msg) {
    var f = this.fleets[msg.fleetId];
    if (!f || this.planet.raider !== f.id) throw Object.assign(new Error('fleet not at the planet'), { code: 'fleet_state' });
    if (!this.playerOnline(f.owner)) throw Object.assign(new Error('offline'), { code: 'player_power' });
    if (!this.vulnerable()) throw Object.assign(new Error('shields_active'), { code: 'shields_active' });
    if (!this.planet.clockStart) throw Object.assign(new Error('raid_clock_unset'), { code: 'raid_clock_unset' });
    var need = requiredBits(this.height - this.planet.clockStart, raidRange(this.planet.shield));
    if (need > OPENING_BITS || need > msg.achieved) throw Object.assign(new Error('work failure'), { code: 'work_failure' });
    var ore = this.planet.storedOre;
    this.planet.taken = ore;
    this.planet.storedOre = 0;
    this.raidEvent('raidSuccessful', { seized_ore: ore });
    this.planet.raider = null;
    this.planet.clockStart = 0;
    this.planet.landed = true;
    f.atPlanet = false;
  };

  /* ── Snapshot → model ─────────────────────────────────────────────────── */

  function normalize(snap, opts) {
    var gaps = [], assumed = [];
    var catalog = opts.types || (root.SimulatorTypes && root.SimulatorTypes.types) || [];
    var byId = {};
    catalog.forEach(function (t) { byId[t.id] = t; });
    var sim = snap.sim || {};
    var owner = snap.owner, height = num(snap.height);
    if (!owner) gaps.push({ key: 'owner', why: 'the planet has no owner in the snapshot' });
    if (height == null) gaps.push({ key: 'height', why: 'the snapshot has no height' });

    var rows = (snap.structs || []).slice();
    var raider = opts.raider || null;
    var raiderId = snap.raider_id || null, raidFleet = snap.raiding_fleet || null;
    if (raider) {
      raiderId = raider.id;
      raidFleet = raider.fleet_id || ('fleet:' + raider.id);
      (raider.structs || []).forEach(function (s) { rows.push(Object.assign({}, s, { owner: raider.id, side: 'attacker', category: 'fleet' })); });
    }
    if (!raiderId) {
      rows.forEach(function (s) { if (s.side === 'attacker' && s.owner) raiderId = raiderId || s.owner; });
    }
    if (!raiderId) gaps.push({ key: 'raider', why: 'no raiding fleet at the planet and none given' });
    if (raiderId && !raidFleet) raidFleet = 'fleet:' + raiderId;

    var defFleetId = sim.defender_fleet || ('fleet:' + owner);
    var structs = {}, defenders = {}, unknown = [];
    var players = {};
    function player(pid) {
      return players[pid] || (players[pid] = { id: pid, name: pid, fleetId: pid === owner ? defFleetId : raidFleet, nonce: 0, lastAction: 0, capacity: 0, load: 0 });
    }
    var fleets = {};
    fleets[defFleetId] = { id: defFleetId, owner: owner, onStation: true, commandStruct: null };
    if (raidFleet) fleets[raidFleet] = { id: raidFleet, owner: raiderId, atPlanet: !raider, commandStruct: null };
    var noHealth = 0;
    rows.forEach(function (s) {
      var t = byId[num(s.type_id)];
      if (!t) { if (!s.destroyed) unknown.push(s.id + ' (type ' + s.type_id + ')'); return; }
      var side = s.side || (s.owner === owner ? 'defender' : 'attacker');
      var pid = s.owner || (side === 'defender' ? owner : raiderId);
      player(pid);
      var category = s.category || t.category;
      var status = STATUS.MATERIALIZED;
      if (s.built !== false) status |= STATUS.BUILT;
      if (s.online !== false && !s.destroyed && s.built !== false) status |= STATUS.ONLINE;
      if (s.hidden) status |= STATUS.HIDDEN;
      if (s.destroyed) status |= STATUS.DESTROYED;
      var health = num(s.health);
      if (health == null) { health = s.destroyed ? 0 : t.maxHealth; if (!s.destroyed) noHealth++; }
      structs[s.id] = {
        id: s.id, typeId: t.id, owner: pid,
        locationType: category === 'planet' ? 'planet' : 'fleet',
        locationId: category === 'planet' ? snap.planet_id : (side === 'defender' ? defFleetId : raidFleet),
        ambit: String(s.ambit || '').toLowerCase(), slot: num(s.slot) || 0,
        health: health, status: status, protectedStructId: null, destroyedAt: null,
      };
      if ((s.is_command || t.type === COMMAND) && category !== 'planet') {
        fleets[structs[s.id].locationId].commandStruct = s.id;
      }
    });
    if (unknown.length) gaps.push({ key: 'types', why: 'not in the struct-type catalogue: ' + unknown.join(', ') });
    if (noHealth) assumed.push({ key: 'health', value: noHealth + ' at full', source: 'the snapshot left health out' });
    rows.forEach(function (s) {
      if (s.protects && structs[s.id] && structs[s.protects]) {
        (defenders[s.protects] = defenders[s.protects] || {})[s.id] = true;
        structs[s.id].protectedStructId = s.protects;
      }
    });

    // Power: load is what the online structs draw; capacity is the chain's
    // number when given, else no spare headroom (a free Deactivate makes room).
    var loads = {};
    Object.keys(structs).forEach(function (id) {
      var s = structs[id];
      if (s.status & STATUS.ONLINE) loads[s.owner] = (loads[s.owner] || 0) + (byId[s.typeId].passiveDraw || 0);
    });
    var powerAssumed = [];
    function power(pid, capKey, loadKey, overKey) {
      if (!pid || !players[pid]) return;
      var p = players[pid];
      var cap = num(sim[capKey]), load = num(sim[loadKey]);
      if (cap != null && load != null) { p.capacity = cap; p.load = load; return; }
      p.load = loads[pid] || 0;
      if (snap[overKey] === true) { p.capacity = p.load - 1; powerAssumed.push(pid + ' offline (overloaded)'); }
      else { p.capacity = p.load; powerAssumed.push(pid + ' no headroom'); }
    }
    power(owner, 'owner_capacity_mw', 'owner_load_mw', 'owner_overloaded');
    power(raiderId, 'raider_capacity_mw', 'raider_load_mw', 'raider_overloaded');
    if (powerAssumed.length) assumed.push({ key: 'power', value: powerAssumed.join(', '), source: 'capacity not in the snapshot: load = online draw, a free Deactivate makes room (§8d 26)' });

    // Charge: lastAction when given, else back out of the charge read.
    function lastAction(pid, laKey, chKey, given) {
      if (!pid || !players[pid]) return;
      var la = num(given && given.last_action != null ? given.last_action : snap[laKey]);
      var ch = num(given && given.charge != null ? given.charge : snap[chKey]);
      if (la != null) players[pid].lastAction = la;
      else if (ch != null && height != null) players[pid].lastAction = height - ch;
      else { players[pid].lastAction = (height || 0) - 1000; assumed.push({ key: 'charge:' + pid, value: 'full', source: 'no charge in the snapshot' }); }
    }
    lastAction(owner, 'owner_last_action', 'owner_charge', null);
    lastAction(raiderId, 'raider_last_action', 'raider_charge', raider);

    // The planet: shield, defence counts, the raid clock.
    var shield = num(snap.planetary_shield);
    var lobin = 0, cannons = 0, contrib = 25;
    Object.keys(structs).forEach(function (id) {
      var s = structs[id], t = byId[s.typeId];
      if (s.locationType !== 'planet' || s.owner !== owner || !(s.status & STATUS.ONLINE)) return;
      if (t.planetaryDefenses === 'lowOrbitBallisticInterceptorNetwork') lobin++;
      if (t.planetaryDefenses === 'defensiveCannon') cannons++;
      if (t.oreReserveDefenses && t.oreReserveDefenses !== 'noOreReserveDefenses') contrib += t.planetaryShieldContribution || 0;
    });
    if (shield == null) { shield = contrib; assumed.push({ key: 'shield', value: shield, source: 'base 25 + online contributions (no shield in the snapshot)' }); }
    var away = sim.defender_fleet_away;
    if (away == null) {
      var cmdId = fleets[defFleetId].commandStruct, cmd = cmdId && structs[cmdId];
      away = snap.owner_defenses_secure === false && !!cmd && !!(cmd.status & STATUS.ONLINE);
    }
    fleets[defFleetId].onStation = !away;
    if (!fleets[defFleetId].commandStruct && sim.defender_fleet_away == null) {
      assumed.push({ key: 'defender_fleet', value: 'no Command Ship at the planet', source: 'none on station in the snapshot; a fleet away could come home (pass sim.defender_fleet_away)' });
    }

    var start = num(snap.block_start_raid) || 0;
    var planet = {
      id: snap.planet_id, owner: owner, shield: shield, lobin: lobin, cannons: cannons,
      defFleet: defFleetId, raider: raider ? null : (raidFleet && raiderId ? raidFleet : null),
      clockStart: raider ? 0 : start, arrived: num(sim.raider_arrived) || 0,
      storedOre: num(snap.stored_ore), opened: false, shut: false,
    };
    var playersOut = {};
    Object.keys(players).forEach(function (k) { playersOut[k] = players[k]; });
    return {
      gaps: gaps, assumed: assumed, types: catalog,
      height: height, planet: planet, players: playersOut, fleets: fleets, structs: structs,
      defenders: defenders, raiderId: raiderId, raidFleet: raidFleet, presend: !!raider,
    };
  }

  /* ── Who shoots ───────────────────────────────────────────────────────── */

  function weaponSystems(t) {
    return ['primaryWeapon', 'secondaryWeapon'].filter(function (ws) {
      var w = Base.weaponField(t, ws, '');
      return w && w !== 'noActiveWeaponry';
    });
  }
  /* The struct a volley at `target` lands on: the first ready same-ambit
   * defender (resolveBlock), else the target. */
  function blockerOf(c, target) {
    var ids = c.defendersOf(target.id);
    for (var i = 0; i < ids.length; i++) {
      var d = c.structs[ids[i]];
      if (!d || d.id === target.id || c.isDestroyed(d) || !c.isOnline(d) || !c.playerOnline(d.owner)) continue;
      if (!c.isProtecting(d, target) || !c.canDefend(d)) continue;
      if (d.ambit === target.ambit) return d;
    }
    return null;
  }
  function counterRisk(c, shooter, target, victim, kills) {
    var st = c.typeOf(shooter), risk = 0;
    c.defendersOf(target.id).forEach(function (id) {
      var d = c.structs[id];
      if (!d || d.id === target.id || c.isDestroyed(d) || !c.isOnline(d) || !c.playerOnline(d.owner)) return;
      if (!c.isProtecting(d, target) || !c.canDefend(d)) return;
      if (!Base.canCounterTargetAmbit(c.typeOf(d), d.ambit, shooter.ambit)) return;
      var dt = c.typeOf(d);
      risk += (d.ambit === shooter.ambit ? dt.counterAttackSameAmbit : dt.counterAttack) || 0;
    });
    if (!kills && victim === target && c.isOnline(target) && c.playerOnline(target.owner)
      && Base.canCounterTargetAmbit(c.typeOf(target), target.ambit, shooter.ambit)) {
      var tt = c.typeOf(target);
      risk += (target.ambit === shooter.ambit ? tt.counterAttackSameAmbit : tt.counterAttack) || 0;
    }
    if (c.typeOf(target).category === 'planet' && c.planet.cannons > 0) risk += c.planet.cannons;
    void st;
    return risk;
  }
  /* The best legal shot at `target` for `pid` at execution height h:
   * a survivable shot first, then one that kills, then the least counter
   * damage, a Command Ship last, then the cheaper charge, then the id. */
  function pickShot(c, pid, target, h) {
    if (!target || c.isDestroyed(target)) return null;
    var charge = c.chargeOf(pid, h);
    var victim = blockerOf(c, target) || target;
    var best = null;
    Object.keys(c.structs).sort().forEach(function (id) {
      var s = c.structs[id];
      if (s.owner !== pid || c.isDestroyed(s) || !c.isOnline(s) || !c.atPlanet(s)) return;
      var t = c.typeOf(s);
      weaponSystems(t).forEach(function (ws) {
        var cost = Base.weaponField(t, ws, 'Charge') || 0;
        if (cost > charge) return;
        if ((Base.weaponField(t, ws, 'Targets') || 0) !== 1) return;
        if (c.canAttack(s, target, ws)) return;
        var n = Base.weaponField(t, ws, 'ShotSuccessRateNumerator') || 0, d = Base.weaponField(t, ws, 'ShotSuccessRateDenominator') || 1;
        var shots = Base.weaponField(t, ws, 'Shots') || 0, g = Base.weaponField(t, ws, 'GuaranteedShots') || 0;
        var dmg = (g + (shots - g) * (n / d)) * (Base.weaponField(t, ws, 'Damage') || 0);
        var kills = dmg >= victim.health && victim === target;
        // The gate's own Command Ship never takes a counter for a shot that
        // does not kill: losing it opens the window it holds shut.
        if (c.isDefenderCommand(s) && !kills && counterRisk(c, s, target, victim, kills) > 0) return;
        var risk = counterRisk(c, s, target, victim, kills);
        var key = [risk >= s.health ? 1 : 0, kills ? 0 : 1, risk, t.type === COMMAND ? 1 : 0, kills ? cost : 0, -dmg, cost, -s.health, id];
        if (!best || less(key, best.key)) best = { key: key, struct: s, ws: ws, target: target, cost: cost };
      });
    });
    return best;
  }
  function less(a, b) {
    for (var i = 0; i < a.length; i++) { if (a[i] < b[i]) return true; if (a[i] > b[i]) return false; }
    return false;
  }
  function attackMsg(shot) {
    return { '@type': '/structs.structs.MsgStructAttack', operatingStructId: shot.struct.id, targetStructId: [shot.target.id], weaponSystem: shot.ws };
  }

  /* ── Runs ─────────────────────────────────────────────────────────────── */

  function priceBook(prices, catalog) {
    var book = { ore: null, structs: {} };
    if (!prices) return book;
    function put(item, alpha) {
      var a = num(alpha);
      if (a == null) return;
      var k = String(item).trim();
      if (/^ore(?:to)?(?:alpha)?$/.test(k.toLowerCase().replace(/[^a-z]/g, ''))) { book.ore = a; return; }
      var m = /^(?:struct|type)[:\s]*(\d+)$/i.exec(k);
      if (m) { book.structs[Number(m[1])] = a; return; }
      if (/^\d+$/.test(k)) { book.structs[Number(k)] = a; return; }
      catalog.forEach(function (t) {
        if (t.type === k || t.classAbbreviation === k || t['class'] === k) book.structs[t.id] = a;
      });
    }
    if (Array.isArray(prices)) prices.forEach(function (r) { if (r) put(r.item, r.alpha); });
    else if (prices.rows) prices.rows.forEach(function (r) { if (r) put(r.item, r.alpha); });
    else {
      if (prices.ore != null) put('ore', prices.ore);
      var s = prices.structs || {};
      Object.keys(s).forEach(function (k) { put(k, s[k]); });
    }
    return book;
  }

  function run(snapshot, opts) {
    opts = opts || {};
    var runs = Math.max(1, Math.floor(num(opts.runs) || 20));
    var seed = opts.seed == null ? '' : String(opts.seed);
    var out = { lands_first: null, of: runs, losses: [], runs: [], proof: null, gate: null, model: null, assumed: [], gaps: [] };
    if (!Base) { out.gaps.push({ key: 'engine', why: 'simulator-chain.js is not loaded' }); return out; }
    if (!snapshot || !snapshot.planet_id) { out.gaps.push({ key: 'snapshot', why: 'no planet snapshot' }); return out; }

    var m = normalize(snapshot, opts);
    out.gaps = m.gaps; out.assumed = m.assumed;
    var sim = snapshot.sim || {};
    var blockSecs = num(opts.block_secs) || num(sim.block_secs);
    if (blockSecs == null) { blockSecs = paceSecs(); out.assumed.push({ key: 'block_secs', value: blockSecs, source: 'the app’s measured block time' }); }
    var rate = num(opts.hash_rate) || num(sim.hash_rate);
    if (rate == null) { rate = HASH_RATE_FLOOR; out.assumed.push({ key: 'hash_rate', value: HASH_RATE_FLOOR, source: 'floor: no raid-proof rate given' }); }
    var perBlock = rate * blockSecs;
    var shield0 = m.planet.shield;
    var horizon = Math.floor(num(opts.horizon) || Math.max(60, 3 * shield0));
    var seat = opts.seat === 'defender' ? 'defender' : 'attacker';
    var plan = opts.plan || (m.presend ? 'lock' : 'wait');
    var wait = Math.max(0, Math.floor(num(opts.wait) || 0));
    // r24 D4: a recorded fight plays the record's acts block by block.
    var recorded = opts.recorded || sim.recorded || null;
    var byBlock = null;
    if (plan === 'recorded') {
      if (!recorded || !Array.isArray(recorded.acts)) {
        out.gaps.push({ key: 'recorded', why: 'no recorded acts for this fight' });
        out.model = { seed: seed, plan: plan, seat: seat, runs: runs };
        return out;
      }
      byBlock = {};
      var lastAct = m.height;
      recorded.acts.forEach(function (a) {
        var b = num(a && a.block);
        if (b == null || b <= m.height) return;
        (byBlock[b] = byBlock[b] || []).push(a);
        if (b > lastAct) lastAct = b;
      });
      if (opts.horizon == null) horizon = lastAct - m.height + 6;
    }

    // The defender's attention.
    var dIn = Object.assign({}, sim.defender || {}, opts.defender || {});
    var mode = dIn.mode || 'human';
    var react = {
      rules: Array.isArray(dIn.rules) ? dIn.rules : null,
      protect: dIn.protect !== false,
      mode: mode,
      p_awake: num(dIn.p_awake), median: num(dIn.median), awake_median: num(dIn.awake_median),
      awake_at: num(dIn.awake_at),
      scan_blocks: num(dIn.scan_blocks) || Math.max(RESPONSE_SCAN_BLOCKS, RESPONSE_SCAN_FLOOR_SECS / blockSecs),
    };
    var defaulted = [], reactBlocks = function (b) { return Math.round(b * REACT_BLOCK_SECS / blockSecs * 10) / 10; };
    if (mode === 'human') {
      // Only the inputs a run reads are defaulted and listed.
      var seen = react.awake_at != null;
      if (react.p_awake == null) { react.p_awake = DEFAULT_REACT.p_awake; if (!seen) defaulted.push('p_awake ' + react.p_awake); }
      if (react.median == null) { react.median = reactBlocks(DEFAULT_REACT.median); if (!seen) defaulted.push('median ' + react.median + ' blocks'); }
      if (react.awake_median == null) { react.awake_median = reactBlocks(DEFAULT_REACT.awake_median); if (seen) defaulted.push('awake median ' + react.awake_median + ' blocks'); }
      if (defaulted.length) out.assumed.push({ key: 'defender', value: defaulted.join(' · '), source: REACT_SOURCE });
    }

    if (out.gaps.some(function (g) { return g.key === 'owner' || g.key === 'height' || g.key === 'raider' || g.key === 'types'; })) {
      out.model = { seed: seed, plan: plan, seat: seat, runs: runs, horizon: horizon, hash_rate: rate, block_secs: blockSecs, defender: react };
      return out;
    }

    // The race as it stands (the readout's head and proof line).
    var c0 = new RaidChain({ types: m.types, seed: seed, height: m.height, planet: m.planet, players: m.players, fleets: m.fleets, structs: m.structs, defenders: m.defenders });
    var open0 = c0.vulnerable();
    out.gate = { open: open0, why: c0.gateWhy() };
    var start0 = m.presend ? (open0 ? m.height + 1 + wait : 0) : m.planet.clockStart;
    if (open0 && start0) {
      out.proof = {
        clock_start: start0, shield: shield0,
        difficulty: difficulty(Math.max(0, m.height - start0), raidRange(shield0)),
        done: doneRange({ shield: shield0, clock_start: start0, from: m.height + 1, hash_rate: rate, block_secs: blockSecs }),
      };
    }

    var catalog = m.types;
    var book = priceBook(opts.prices || sim.prices, catalog);
    var landed = 0, lossTally = {};
    for (var i = 0; i < runs; i++) {
      var r = oneRun(m, { seed: seed + '/' + i, rng: mulberry(hash32(seed + '|simraid|' + i)), plan: plan, wait: wait, horizon: horizon, perBlock: perBlock, react: react, trace: !!opts.trace, byBlock: byBlock, clocks: { mine: num(sim.mine_clock_start), refine: num(sim.refine_clock_start) } });
      r.run = i + 1;
      if (r.result === 'landed') landed++;
      var perType = {};
      r.lost.forEach(function (l) {
        var k = l.side + ':' + l.type_id;
        perType[k] = (perType[k] || 0) + 1;
        var e = lossTally[k] || (lossTally[k] = { side: l.side, type: l.type, type_id: l.type_id, in: 0, count: 0 });
        e.count++;
      });
      Object.keys(perType).forEach(function (k) { lossTally[k].in++; });
      r.lost = r.lost.map(function (l) { return { id: l.id, type: l.type, side: l.side }; });
      out.runs.push(r);
    }
    out.lands_first = landed;
    // Did every run end the same way? (The recorded plan's claim: no dice.)
    var sig = function (r) { return JSON.stringify([r.result, r.ore, r.lost.map(function (l) { return l.id; }).sort(), (r.erased || []).map(function (e) { return e.id + ':' + e.blocks; }), r.hp]); };
    out.same_every_run = out.runs.every(function (r) { return sig(r) === sig(out.runs[0]); });

    // Losses, priced where the prices table names the type.
    var unpricedLoss = [];
    out.losses = Object.keys(lossTally).sort().map(function (k) {
      var e = lossTally[k], each = book.structs[e.type_id];
      if (each != null) { e.alpha_each = each; e.alpha = e.count / runs * each; }
      else if (e.side === seat) unpricedLoss.push(e.type);
      return e;
    });
    var ore = m.planet.storedOre;
    if (ore == null) out.gaps.push({ key: 'expected_ore', why: 'stored ore not in the snapshot' });
    else out.expected_ore = landed / runs * ore;
    if (book.ore == null) out.gaps.push({ key: 'net_alpha', why: 'no ore price' });
    else if (unpricedLoss.length) out.gaps.push({ key: 'net_alpha', why: 'no price for ' + unpricedLoss.join(', ') });
    else if (ore != null) {
      if (seat === 'attacker') {
        var lossAlpha = out.losses.filter(function (e) { return e.side === 'attacker'; }).reduce(function (a, e) { return a + (e.alpha || 0); }, 0);
        out.net_alpha = out.expected_ore * book.ore - lossAlpha;
      } else {
        out.at_risk_alpha = out.expected_ore * book.ore;
      }
    }
    out.model = { seed: seed, plan: plan, seat: seat, runs: runs, horizon: horizon, hash_rate: rate, block_secs: blockSecs, defender: react, version: VERSION };
    return out;
  }

  function sampleAwake(m, o, rng) {
    var react = o.react, h0 = m.height + 1;
    if (react.mode === 'absent') return Infinity;
    if (react.mode === 'auto') {
      var phase = Math.floor(rng() * Math.max(1, react.scan_blocks));
      return h0 + phase;
    }
    function delay(median) { return Math.floor(-median * Math.log(1 - rng()) / Math.LN2); }
    if (react.awake_at != null) return Math.max(h0, react.awake_at) + delay(react.awake_median);
    // Not seen yet: P(awake | no reaction in the elapsed open window).
    var elapsed = m.planet.clockStart ? Math.max(0, m.height - m.planet.clockStart) : 0;
    var surv = Math.pow(2, -elapsed / react.median);
    var pa = react.p_awake * surv / (react.p_awake * surv + 1 - react.p_awake);
    var u = rng(), d = delay(react.median);
    return u < pa ? h0 + d : Infinity;
  }

  function oneRun(m, o) {
    var c = new RaidChain({ types: m.types, seed: o.seed, height: m.height, planet: m.planet, players: m.players, fleets: m.fleets, structs: m.structs, defenders: m.defenders });
    var rng = o.rng;
    var owner = m.planet.owner, raider = m.raiderId, rf = m.raidFleet;
    var awakeAt = sampleAwake(m, o, rng);
    var scan = Math.max(1, o.react.scan_blocks);
    var h0 = m.height + 1;
    var res = { result: 'held', block: null, stopped_by: null, shots: 0, lost: [], ore: 0, destroyed: [], erased: [], hp: {}, shut_at: null };
    if (o.react.rules) res.rules = ruleReport(o.react);
    var seenDead = {};
    var planetIds = Object.keys(c.structs).filter(function (id) { return c.structs[id].owner === owner && c.structs[id].locationType === 'planet'; });
    var presend = m.presend, firstAct = h0 + o.wait;

    for (var h = h0; h <= m.height + o.horizon; h++) {
      var groups = [], cause = null;
      // The raider.
      if (o.plan === 'recorded') {
        (o.byBlock[h] || []).forEach(function (a) {
          if (a.kind === 'attack' && a.struct && a.target) {
            groups.push([[a.by || raider, attackMsg({ struct: { id: a.struct }, target: { id: a.target }, ws: a.ws || 'primaryWeapon' })]]);
          } else if (a.kind === 'landed' && c.planet.raider === rf) {
            var at = c.planet.clockStart ? requiredBits(Math.max(0, h - c.planet.clockStart), raidRange(c.planet.shield)) : 256;
            groups.push([[raider, { '@type': '/structs.structs.MsgPlanetRaidComplete', fleetId: rf, achieved: at }]]);
          } else if (a.kind === 'left' && c.planet.raider === rf) {
            groups.push([[raider, { '@type': '/structs.structs.MsgFleetMove', fleetId: rf, destination: 'home' }]]);
          }
        });
      } else if (h >= firstAct) {
        if (presend && !c.planet.raider && !c.planet.defeated && !c.planet.landed && !c.fleets[rf].left) {
          groups.push([[raider, { '@type': '/structs.structs.MsgFleetMove', fleetId: rf, destination: c.planetId }]]);
          c.fleets[rf].left = true;
        } else if (c.planet.raider === rf) {
          var target = null;
          if (o.plan === 'lock') {
            var df = c.defFleet(), cmd = df && df.commandStruct && c.structs[df.commandStruct];
            if (cmd && !c.isDestroyed(cmd) && c.atPlanet(cmd)) target = cmd;
          } else if (o.plan && typeof o.plan === 'object' && o.plan.target) {
            var t = c.structs[o.plan.target];
            if (t && !c.isDestroyed(t)) target = t;
          }
          var shot = target && pickShot(c, raider, target, h);
          if (shot) groups.push([[raider, attackMsg(shot)]]);
        }
      }
      // The defender.
      var acts = h >= awakeAt && (o.react.mode !== 'auto' || (h - awakeAt) % Math.round(scan) === 0);
      if (acts) {
        var g = o.react.rules ? ruleActs(c, owner, h, o.react, res.rules) : defenderActs(c, owner, h);
        if (g.length) { groups.push(g); cause = g.cause; }
      }
      // The proof: a hash in the block before lands now with this chance.
      if (o.plan !== 'recorded' && c.planet.raider === rf && c.planet.clockStart && c.vulnerable()) {
        var age = h - c.planet.clockStart;
        if (age > 0 && rng() < landChance(age, c.planet.shield, o.perBlock)) {
          groups.push([[raider, { '@type': '/structs.structs.MsgPlanetRaidComplete', fleetId: rf, achieved: requiredBits(age, raidRange(c.planet.shield)) }]]);
        }
      }
      // Seeded order within the block; one signer's messages keep theirs.
      for (var k = groups.length - 1; k > 0; k--) { var j = Math.floor(rng() * (k + 1)); var tmp = groups[k]; groups[k] = groups[j]; groups[j] = tmp; }
      var wasOpen = !!(c.planet.raider && c.planet.clockStart);
      c.planet.shut = false;
      c.planet.opened = false;
      groups.forEach(function (grp) { grp.forEach(function (tx) { c.submit(tx[0], tx[1]); }); });
      var block = c.produceBlock();
      block.txs.forEach(function (tx) { if (tx.ok && tx.type === '/structs.structs.MsgStructAttack' && tx.signer === raider) res.shots++; });
      if (o.trace) (res.trace = res.trace || []).push({ block: h, txs: block.txs.map(function (tx) { return { signer: tx.signer, type: tx.type.split('.').pop(), ok: tx.ok, code: tx.code || null }; }), events: block.events.map(function (e) { return { category: e.category, detail: e.detail }; }) });
      Object.keys(c.structs).forEach(function (id) {
        if (!seenDead[id] && c.isDestroyed(c.structs[id]) && m.structs[id] && !(m.structs[id].status & STATUS.DESTROYED)) seenDead[id] = h;
      });
      Object.keys(m.structs).forEach(function (id) { if (!c.structs[id] && !seenDead[id] && !(m.structs[id].status & STATUS.DESTROYED)) seenDead[id] = h; });
      if (c.planet.landed) { res.result = 'landed'; res.block = h; res.ore = c.planet.taken || 0; break; }
      if (c.planet.defeated) { res.result = 'defeated'; res.block = h; res.stopped_by = 'destroyed ' + (c.fleets[rf].commandStruct || 'Command Ship'); break; }
      // A shut that reopened in the same block still restarted the clock.
      if ((wasOpen || c.planet.opened) && c.planet.shut || wasOpen && !c.planet.clockStart) {
        // The record plays on past a shut: what it did next is the story.
        if (o.plan === 'recorded') { if (res.shut_at == null) { res.shut_at = h; res.stopped_by = cause || c.gateWhy(); } continue; }
        res.result = 'shut'; res.block = h; res.stopped_by = cause || c.gateWhy(); break;
      }
    }
    if (o.plan === 'recorded' && res.result === 'held' && res.shut_at != null) { res.result = 'shut'; res.block = res.shut_at; }
    // What fell when, and the work each lost rig had on its clock.
    Object.keys(seenDead).sort().forEach(function (id) {
      var w = m.structs[id], t = c.types[w.typeId];
      var side = w.owner === owner ? 'defender' : 'attacker';
      res.destroyed.push({ id: id, type: t.type, block: seenDead[id], side: side });
      if (side !== 'defender' || w.locationType !== 'planet') return;
      var work = t.type === 'Ore Extractor' ? 'mine' : t.type === 'Ore Refinery' ? 'refine' : null;
      var anchor = work && o.clocks ? o.clocks[work] : null;
      if (work && anchor != null && seenDead[id] >= anchor) res.erased.push({ id: id, type: t.type, work: work, blocks: seenDead[id] - anchor });
    });
    planetIds.forEach(function (id) { var x = c.structs[id]; res.hp[id] = x && !c.isDestroyed(x) ? x.health : 0; });
    Object.keys(c.structs).forEach(function (id) {
      var s = c.structs[id], was = m.structs[id];
      if (c.isDestroyed(s) && was && !(was.status & STATUS.DESTROYED)) {
        var t = c.typeOf(s);
        res.lost.push({ id: id, type: t.type, type_id: t.id, side: s.owner === owner ? 'defender' : 'attacker' });
      }
    });
    // Structs swept out of the store were destroyed in the run too.
    Object.keys(m.structs).forEach(function (id) {
      if (!c.structs[id] && !(m.structs[id].status & STATUS.DESTROYED)) {
        var t = c.types[m.structs[id].typeId];
        res.lost.push({ id: id, type: t.type, type_id: t.id, side: m.structs[id].owner === owner ? 'defender' : 'attacker' });
      }
    });
    return res;
  }

  /* ── r24 D4: the defender's doctrine as rules ─────────────────────────── */

  function ruleReport(react) {
    var rep = {};
    react.rules.forEach(function (r) {
      rep[r.id] = { act: r.act, fired: null, why: null };
    });
    return rep;
  }
  function typeNamed(c, s) { var t = c.typeOf(s); return t && t.type; }
  function firstOf(c, pred) {
    var ids = Object.keys(c.structs).sort();
    for (var i = 0; i < ids.length; i++) { var s = c.structs[ids[i]]; if (pred(s)) return s; }
    return null;
  }
  /* One scan of the defender's rules, in their order. A rule acts at most
   * once (recall, guard, reactivate); shoot acts every scan it can. */
  function ruleActs(c, owner, h, react, rep) {
    var out = [];
    var df = c.defFleet();
    var cmd = df && df.commandStruct && c.structs[df.commandStruct];
    var note = function (r, why) { if (rep[r.id] && rep[r.id].fired == null && !rep[r.id].why) rep[r.id].why = why; };
    var fire = function (r, cause) {
      if (rep[r.id] && rep[r.id].fired == null) { rep[r.id].fired = h; rep[r.id].why = null; }
      if (cause) out.cause = out.cause ? out.cause + ' · ' + cause : cause;   // a rule with no act names no cause
    };
    var home = false;
    // Would a rule's act match now? (A rule held by Protect says so only
    // when it matched: the board's `not matched` vs `Protect … is off`.)
    function matches(r) {
      if (r.act === 'reactivate') return !!(cmd && !c.isDestroyed(cmd) && !c.isOnline(cmd) && df.onStation);
      if (/^recall/.test(r.act)) return !!(df && !df.onStation);
      return !!c.planet.raider;
    }
    react.rules.forEach(function (r) {
      if (r.needs_protect && !react.protect) { note(r, matches(r) ? 'protect_off' : 'not_matched'); return; }
      var st = rep[r.id] || {};
      switch (r.act) {
        case 'grudge': case 'hold_charge': case 'defend':
          if (c.planet.raider) fire(r, null);
          return;
        case 'advise':
          if (cmd && !c.isDestroyed(cmd) && cmd.health < (num(r.hp) || 3)) fire(r, null); else note(r, 'not_matched');
          return;
        case 'reactivate':
          if (st.fired != null) return;
          if (cmd && !c.isDestroyed(cmd) && !c.isOnline(cmd) && df.onStation) {
            out.push([owner, { '@type': '/structs.structs.MsgStructActivate', structId: cmd.id }]);
            fire(r, 'reactivated ' + cmd.id);
          } else note(r, cmd && !c.isOnline(cmd) ? 'away' : 'not_matched');
          return;
        case 'recall': case 'recall_guard': case 'recall_shoot':
          if (st.fired != null) return;
          if (!df || df.onStation) { if (!home) { note(r, 'not_matched'); return; } }
          if (df && !df.onStation && !home) {
            out.push([owner, { '@type': '/structs.structs.MsgFleetMove', fleetId: df.id, destination: 'home' }]);
            home = true;
          }
          if (r.act === 'recall_guard') {
            var guard = firstOf(c, function (s) { return s.owner === owner && s.locationType === 'fleet' && typeNamed(c, s) === (r.guard || 'Command Ship') && !c.isDestroyed(s); });
            var ward = firstOf(c, function (s) { return s.owner === owner && s.locationType === 'planet' && typeNamed(c, s) === (r.ward || 'Ore Extractor') && !c.isDestroyed(s); });
            if (!guard || !ward) { note(r, 'no_guard'); return; }
            out.push([owner, { '@type': '/structs.structs.MsgStructDefenseSet', defenderStructId: guard.id, protectedStructId: ward.id }]);
            fire(r, 'recalled ' + df.id + ' · ' + guard.id + ' guards ' + ward.id);
            return;
          }
          if (r.act === 'recall_shoot') {
            var rf0 = c.raiderFleet(), rc0 = rf0 && rf0.commandStruct && c.structs[rf0.commandStruct];
            if (rc0 && !c.isDestroyed(rc0)) {
              var guardT = blockerOf(c, rc0) || rc0;
              var shot0 = firstOf(c, function (s) { return s.owner === owner && s.locationType === 'fleet' && !c.isDestroyed(s) && weaponSystems(c.typeOf(s)).length; });
              if (shot0) out.push([owner, attackMsg({ struct: shot0, target: guardT, ws: weaponSystems(c.typeOf(shot0))[0] })]);
            }
          }
          fire(r, 'recalled ' + df.id);
          return;
        case 'shoot':
          var rf = c.raiderFleet();
          var rcmd = rf && rf.commandStruct && c.structs[rf.commandStruct];
          if (!rcmd || c.isDestroyed(rcmd)) { note(r, 'not_matched'); return; }
          if (r.own_hulls === false) { note(r, 'own_hulls_out'); return; }
          var target = blockerOf(c, rcmd) || rcmd;
          var shot = (df && (df.onStation || home)) ? pickShot(c, owner, target, h) : null;
          if (shot) { out.push([owner, attackMsg(shot)]); fire(r, 'shot by ' + shot.struct.id); }
          else note(r, 'nothing_on_station');
          return;
      }
    });
    return out;
  }

  /* The gate's verbs in order (§5b): Activate the Command Ship (a free
   * Deactivate first when the power is short), Recall the fleet, then shoot
   * the raider's Command Ship (its same-ambit blocker first). */
  function defenderActs(c, owner, h) {
    var out = [];
    var df = c.defFleet();
    var cmd = df && df.commandStruct && c.structs[df.commandStruct];
    var charge = c.chargeOf(owner, h);
    var p = c.players[owner];
    if (cmd && !c.isDestroyed(cmd) && !c.isOnline(cmd) && df.onStation) {
      var t = c.typeOf(cmd);
      if (charge < (t.activateCharge || 0)) return out;
      var need = p.load + (t.passiveDraw || 0) - p.capacity;
      if (need > 0) {
        var free = Object.keys(c.structs).map(function (id) { return c.structs[id]; }).filter(function (s) {
          return s.owner === owner && s.id !== cmd.id && c.isOnline(s) && !c.isDestroyed(s) && (c.typeOf(s).passiveDraw || 0) >= need;
        }).sort(function (a, b) {
          var ta = c.typeOf(a), tb = c.typeOf(b);
          var da = (ta.planetaryShieldContribution || ta.planetaryDefenses !== 'noPlanetaryDefense' || ta.category === 'fleet') ? 1 : 0;
          var db = (tb.planetaryShieldContribution || tb.planetaryDefenses !== 'noPlanetaryDefense' || tb.category === 'fleet') ? 1 : 0;
          return da - db || (ta.passiveDraw - tb.passiveDraw) || (a.id < b.id ? -1 : 1);
        })[0];
        if (!free) return out;
        out.push([owner, { '@type': '/structs.structs.MsgStructDeactivate', structId: free.id }]);
      }
      out.push([owner, { '@type': '/structs.structs.MsgStructActivate', structId: cmd.id }]);
      out.cause = 'reactivated ' + cmd.id;
      return out;
    }
    if (df && !df.onStation) {
      out.push([owner, { '@type': '/structs.structs.MsgFleetMove', fleetId: df.id, destination: 'home' }]);
      out.cause = 'recalled ' + df.id;
      return out;
    }
    var rf = c.raiderFleet();
    var rcmd = rf && rf.commandStruct && c.structs[rf.commandStruct];
    if (rcmd && !c.isDestroyed(rcmd)) {
      var target = blockerOf(c, rcmd) || rcmd;
      var shot = pickShot(c, owner, target, h);
      if (shot) { out.push([owner, attackMsg(shot)]); out.cause = 'shot by ' + shot.struct.id; }
    }
    return out;
  }

  root.SimRaid = {
    VERSION: VERSION,
    run: run,
    requiredBits: requiredBits,
    raidRange: raidRange,
    difficulty: difficulty,
    readyAge: readyAge,
    doneRange: doneRange,
    landChance: landChance,
    interval: interval,
    tooClose: tooClose,
    normalize: normalize,
    Chain: RaidChain,
    DEFAULT_REACT: DEFAULT_REACT,
  };
})(typeof window !== 'undefined' ? window : globalThis);
