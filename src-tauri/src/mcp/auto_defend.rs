//! Native auto-defense loop — builds and MAINTAINS each vplayer's on-chain
//! defense web (`MsgStructDefenseSet` / `MsgStructDefenseClear`), modeled on the
//! lattice the shard's strongest player (1-61 "JPEG") runs: his home has been
//! cracked once in nine raid attempts, and the crack cost the attacker a
//! counter-immune siege hull grinding through LAYERS of blockers.
//!
//! The web, in priority order (see [`plan_web`]):
//!   1. **Command Ship ← same-ambit armoured blocker** (Tank). The CMD is the
//!      raid gate; a blocker absorbs shots INCLUDING counter-immune Mobile
//!      Artillery fire — blocking is the only defense counter-immunity cannot
//!      bypass (measured 2026-08-13: a Tank blocker ate 3 MA shots aimed at our
//!      raider's CMD).
//!   2. **Command Ship ← counter-guards** — hulls whose weapons cover many
//!      ambits, so whatever ambit the attacker fires from, something answers.
//!   3. **The blocker ← its own guards** — stripping the blocker must cost the
//!      attacker (counter damage STACKS across every armed defender).
//!   4. **Refinery / Extractor ← same-ambit blockers** (Ore Bunkers).
//!   5. **Every remaining armed hull is wired in round-robin** — 1-61 wires his
//!      ENTIRE fleet (15 edges); an idle charge bar defends nothing.
//!
//! Unlike the previous version this loop also CLEARS: a defender pointing at a
//! dead or low-value target while a critical edge is unfilled gets a
//! `MsgStructDefenseClear` (then re-assigned next scan). The chain auto-removes
//! edges on destruction, but never re-points a survivor — that's our job, and
//! it is exactly what 1-61 does by hand after every fight (6 re-adds within 20
//! minutes of losing his CMD on 2026-08-13).
//!
//! One action per player per scan (defend costs charge), off by default.
//! Covers ALL roles: raider fleets especially need webs — fleet defenders
//! travel with the fleet, and a raider's CMD dying mid-raid ends the raid,
//! strands the fleet, and opens its home planet.

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{LazyLock, Mutex, RwLock};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::hasher::types::now_millis;
use crate::mcp::cosmos_client::CosmosClient;

const FILENAME: &str = "auto_defend.json";
use crate::mcp::types::TypeId;

const COMMAND_SHIP_TYPE: TypeId = TypeId::new(1);
/// The protection priority the loop used before profiles could state one:
/// Command Ship, then Ore Refinery, then Ore Extractor.
const DEFAULT_PROTECT: &[TypeId] = &[COMMAND_SHIP_TYPE, REFINERY_TYPE, EXTRACTOR_TYPE];

/// One protection target, resolved to chain type IDS so the planner stays pure.
#[derive(Debug, Clone, PartialEq)]
pub struct ProtectTarget {
    pub type_id: TypeId,
    /// Relative pull when a spare hull chooses what to cover.
    pub weight: f64,
    /// Defender type IDS permitted on this target; empty = any.
    pub by: Vec<TypeId>,
}

fn blocks_label(type_id: TypeId) -> &'static str {
    match type_id {
        t if t == COMMAND_SHIP_TYPE => "blocks the Command Ship",
        t if t == REFINERY_TYPE => "blocks the Refinery",
        t if t == EXTRACTOR_TYPE => "blocks the Extractor",
        _ => "blocks a protected struct",
    }
}

fn counters_label(type_id: TypeId) -> &'static str {
    match type_id {
        t if t == COMMAND_SHIP_TYPE => "counters attacks on the Command Ship",
        t if t == REFINERY_TYPE => "counters attacks on the Refinery",
        t if t == EXTRACTOR_TYPE => "counters attacks on the Extractor",
        _ => "counters attacks on a protected struct",
    }
}

fn blocker_guard_label(type_id: Option<TypeId>) -> &'static str {
    match type_id {
        Some(t) if t == COMMAND_SHIP_TYPE => "guards the Command Ship's blocker",
        Some(t) if t == REFINERY_TYPE => "guards the Refinery's blocker",
        _ => "guards the primary's blocker",
    }
}

impl ProtectTarget {
    pub fn plain(type_id: TypeId) -> Self {
        Self { type_id, weight: 1.0, by: Vec::new() }
    }
}
const REFINERY_TYPE: TypeId = TypeId::new(15);
const EXTRACTOR_TYPE: TypeId = TypeId::new(14);
/// Production / command types — PROTECTED targets, never used as defenders.
const PROTECTED_TYPES: &[TypeId] = &[EXTRACTOR_TYPE, REFINERY_TYPE, COMMAND_SHIP_TYPE];
/// Counter-guards assigned directly to the Command Ship (beyond its blocker).
const CMD_GUARDS: usize = 2;
/// Guards assigned to the Command Ship's blocker.
const BLOCKER_GUARDS: usize = 2;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct AutoDefendConfig {
    /// Master on/off. Off by default — it auto-signs defense-set/clear txs.
    pub enabled: bool,
    /// Min seconds between scans.
    pub interval_secs: u64,
    /// Also web BAIT players (default true — bait carry real fleets, and a
    /// blocked CMD turns a free decapitation into a grind).
    pub include_bait: bool,
    /// Also web RAIDER players (default true). Fleet defenders TRAVEL with the
    /// fleet: a raider's Tank blocker keeps absorbing counter-immune fire at
    /// the target planet, which is where its CMD is most likely to die.
    #[serde(default = "default_true")]
    pub include_raiders: bool,
}

fn default_true() -> bool {
    true
}

impl Default for AutoDefendConfig {
    fn default() -> Self {
        Self { enabled: false, interval_secs: 180, include_bait: true, include_raiders: true }
    }
}

/// Whose web one roster row is, and the index that signs it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WebSeat {
    pub index: u32,
    /// The primary's own planet and fleet (Protect my own planet and fleet).
    pub own: bool,
}

/// Who signs a row's web. A roster player signs with its own index. The
/// primary (a row with no index) is wired only with Protect on, and signs at
/// HD index 0 (precedent `auto_infuse`). Off, the primary is skipped: exactly
/// the loop before Protect existed. Pure.
pub fn web_seat(index: Option<u32>, protect_own: bool) -> Option<WebSeat> {
    match index {
        Some(index) => Some(WebSeat { index, own: false }),
        None if protect_own => Some(WebSeat { index: 0, own: true }),
        None => None,
    }
}

/// What Defend guards on the primary's own planet: the Command Ship only
/// (CANON: Protect alone keeps the ore; the Extractor needs its own rule).
pub fn own_protect() -> Vec<ProtectTarget> {
    vec![ProtectTarget::plain(COMMAND_SHIP_TYPE)]
}

static CONFIG: LazyLock<RwLock<AutoDefendConfig>> = LazyLock::new(|| RwLock::new(load()));
static LAST_SCAN: LazyLock<Mutex<f64>> = LazyLock::new(|| Mutex::new(0.0));
static RUNNING: AtomicBool = AtomicBool::new(false);

/// A living, relevant struct of the player being planned.
#[derive(Debug, Clone)]
pub struct Hull {
    pub id: String,
    pub type_id: TypeId,
    pub ambit: String,
    pub location_id: String,
}

/// The slice of the type catalog the planner needs. Kept separate from
/// [`crate::game_state::StructTypeInfo`] so [`plan_web`] is a pure function
/// tests can drive without a synced GAME_STATE.
#[derive(Debug, Clone)]
pub struct TypeStats {
    /// Cross-ambit counter damage.
    pub counter: u64,
    /// Same-ambit counter damage.
    pub counter_same: u64,
    /// Armour (attack_reduction) — what makes a hull a good BLOCKER.
    pub armour: u64,
    /// Union of primary|secondary weapon ambit masks (Water=2, Land=4, Air=8, Space=16).
    pub reach: u64,
    /// v0.21.0: only types the chain flags `canDefend` may be registered as
    /// defenders — fleet hulls yes, planetary structs no. The whole "Ore
    /// Bunker blocks the refinery" edge class died with that release
    /// (measured: 155 of 188 auto_defend txs rejected `cannot defend` in the
    /// first two hours it was live).
    pub can_defend: bool,
}

/// Default is PERMISSIVE (`can_defend: true`): a type missing from the synced
/// catalog fails open and the chain arbitrates with a clean, ledgered reject —
/// the same doctrine as the unknown-charge rule. Fleet hulls are the common
/// case, so open is also usually correct.
impl Default for TypeStats {
    fn default() -> Self {
        // CLOSED. This used to fail open ("the chain arbitrates with a clean
        // reject") and on 2026-09-05 that reject was 200 an hour: Ore Bunkers
        // proposed as Command Ship guards, each a charged sign that burned
        // the player's block. Only fleet types may be registered as
        // defenders (the chain's `canDefend`); a type the catalog cannot
        // vouch for is not wired until it can.
        Self { counter: 0, counter_same: 0, armour: 0, reach: 0, can_defend: false }
    }
}

/// One desired edge of the defense web.
#[derive(Debug, Clone, PartialEq)]
pub struct Edge {
    pub defender: String,
    pub protected: String,
    pub why: &'static str,
}

/// The ambits this defender can COUNTER an attack from: everything its weapon
/// reaches, plus the ambit it stands in.
///
/// Verified live 2026-08-18 (1-471): a defender standing in the attacker's
/// ambit counters regardless of weapon reach. Scoring on `reach` alone
/// under-counted every hull's real coverage.
fn counter_ambits(stats: &TypeStats, defender_ambit: &str) -> u64 {
    // No weapon, no counter — standing there is not enough. Ore Bunkers
    // (`primary_weapon_ambits = 0`, `noActiveWeaponry`) protecting a land
    // Command Ship were measured blocking EVERY land attack and countering
    // none. Without this guard they would score as full-coverage counter
    // guards and crowd out hulls that can actually shoot back.
    if stats.reach == 0 {
        return 0;
    }
    stats.reach | crate::mcp::tools::format::ambit_bit(defender_ambit)
}

fn breadth(reach: u64) -> u64 {
    (reach & 0b11110).count_ones() as u64
}

/// Does this pairing keep working when it is needed most?
///
/// Both block and counter require the two structs to be CO-LOCATED at the
/// moment of the shot. Planetary structs DO NOT TRAVEL, so they silently stop
/// defending a fleet the instant it leaves home — which is exactly when it is
/// raiding and most exposed. A fleet defender moves with what it guards.
fn travels_with_target(defender_loc: &str, target_loc: &str) -> bool {
    !defender_loc.is_empty() && defender_loc == target_loc
}

/// How useful is this hull as a defender of a target in `target_ambit`?
///
/// A defender contributes two SEPARATE things under two DIFFERENT conditions:
///   * **Blocking** — absorbs the shot entirely (even from counter-immune
///     hulls). Requires the defender to share the TARGET's ambit.
///   * **Countering** — damages the attacker, and can outright NEGATE the
///     attack. Happens when the defender's WEAPON reaches the attacker's ambit
///     **OR** the defender simply STANDS in it. The second half was missing
///     here and it is not academic: on 2026-08-18 vs 1-471, their
///     space-standing Battleship countered our space attacker for 1 despite
///     its weapon reaching only water|land. See [`counter_ambits`].
///
/// Blocking is the stronger effect, so same-ambit dominates; among the rest,
/// value follows counter strength times how many ambits the weapon can answer
/// from. Reach is primary|secondary — the Cruiser's air answer lives on its
/// SECONDARY and a primary-only read made it invisible here.
fn rank(stats: &TypeStats, target_ambit: &str, defender_ambit: &str) -> u64 {
    let blocks = !target_ambit.is_empty() && defender_ambit == target_ambit;
    let counter_value = stats.counter_same.max(stats.counter) * breadth(stats.reach);
    if blocks { 100 + counter_value } else { counter_value }
}

/// Compute the FULL desired defense web for one player's structs.
///
/// Pure: takes the living hulls and a type-stats view, returns priority-ordered
/// edges. Every defender protects at most one struct (`protectedStructIndex` is
/// singular), so this is a greedy allocation down the priority list; a hull
/// whose best remaining assignment scores zero is left free.
pub fn plan_web(hulls: &[Hull], stats: &HashMap<TypeId, TypeStats>) -> Vec<Edge> {
    plan_web_with(hulls, stats, &crate::mcp::variance::Temperament::default())
}

/// [`plan_web`] with an explicit temperament.
///
/// Kept pure (all state passed in) so tests can pin it. The hard filters —
/// same-ambit for a blocker, `rank(..) > 0` for a guard — are applied exactly
/// as before; only the CHOICE among eligible hulls is sampled, so a warm
/// temperament can never produce a pairing that does nothing.
pub fn plan_web_with(
    hulls: &[Hull],
    stats: &HashMap<TypeId, TypeStats>,
    temperament: &crate::mcp::variance::Temperament,
) -> Vec<Edge> {
    let default: Vec<ProtectTarget> = DEFAULT_PROTECT.iter().map(|t| ProtectTarget::plain(*t)).collect();
    plan_web_stance(hulls, stats, temperament, "", &default, CMD_GUARDS, BLOCKER_GUARDS)
}

/// [`plan_web_seeded`] with an explicit protection priority list.
///
/// `protect_ids` is struct TYPE IDS, highest priority first. The first entry
/// that this player actually owns becomes the PRIMARY: it gets a same-ambit
/// blocker, counter-guards, and guards on that blocker. Every later entry that
/// exists gets a same-ambit blocker of its own.
///
/// This is what makes "protect the Command Ship, then the Refinery once it is
/// gone" expressible: the list is walked fresh every scan, so when the primary
/// dies the next survivor is promoted automatically — no special-casing.
///
/// Type IDS rather than names so this stays PURE and testable; the caller
/// [`plan_web_stance`] with the shipped priority and guard counts, seeded from
/// `key` so one player's web is stable across scans.
pub fn plan_web_seeded(
    hulls: &[Hull],
    stats: &HashMap<TypeId, TypeStats>,
    temperament: &crate::mcp::variance::Temperament,
    key: &str,
) -> Vec<Edge> {
    let default: Vec<ProtectTarget> = DEFAULT_PROTECT.iter().map(|t| ProtectTarget::plain(*t)).collect();
    plan_web_stance(hulls, stats, temperament, key, &default, CMD_GUARDS, BLOCKER_GUARDS)
}

/// resolves the profile's names against the synced catalog.
pub fn plan_web_stance(
    hulls: &[Hull],
    stats: &HashMap<TypeId, TypeStats>,
    temperament: &crate::mcp::variance::Temperament,
    key: &str,
    protect: &[ProtectTarget],
    guards_on_primary: usize,
    guards_on_blocker: usize,
) -> Vec<Edge> {
    plan_web_reconcile(hulls, stats, temperament, key, protect, guards_on_primary, guards_on_blocker, &HashMap::new())
}

/// [`plan_web_stance`] that KEEPS the spare hulls' existing edges.
///
/// `current` is defender id -> protected id as it stands on chain. The
/// structural edges (blocker, guards, production blockers) are planned exactly
/// as before; only the leftover "additional counter mass" step honours
/// `current`: a spare hull already wired to a target it can usefully defend
/// stays there, and only unwired (or uselessly wired) hulls are sampled.
///
/// Why: that step SAMPLES, and the seeded RNG is one stream across all its
/// draws. Any change to the target set — a bait explores and rebuilds its
/// Extractor, which becomes a new target — shifts every later draw, so every
/// spare hull got re-dealt between the Command Ship and its blocker. Spare
/// hulls of the same ambit are interchangeable, so the re-deal bought nothing
/// and cost a clear + set per hull: measured 2026-11-13 on 1-14534, seven hulls
/// rotated CMD <-> Tank one every three minutes, every time its planet
/// changed, on this machine and another.
#[allow(clippy::too_many_arguments)]
pub fn plan_web_reconcile(
    hulls: &[Hull],
    stats: &HashMap<TypeId, TypeStats>,
    temperament: &crate::mcp::variance::Temperament,
    key: &str,
    protect: &[ProtectTarget],
    guards_on_primary: usize,
    guards_on_blocker: usize,
    current: &HashMap<String, String>,
) -> Vec<Edge> {
    let mut rng = crate::mcp::variance::seeded_rng(key);
    let get = |tid: TypeId| stats.get(&tid).cloned().unwrap_or_default();
    // Walk the priority list and keep whatever this player actually owns. The
    // head is the primary; the tail get blockers. Re-derived every scan, so a
    // destroyed primary promotes the next survivor on the following pass.
    let owned: Vec<(&Hull, &ProtectTarget)> = protect
        .iter()
        .filter_map(|p| hulls.iter().find(|h| h.type_id == p.type_id).map(|h| (h, p)))
        .collect();
    let cmd = owned.first().map(|(h, _)| *h);
    let primary_weight = owned.first().map(|(_, p)| p.weight).unwrap_or(1.0);
    let secondary: Vec<(&Hull, f64)> = owned.iter().skip(1).map(|(h, p)| (*h, p.weight)).collect();
    // target hull id -> permitted defender type ids (empty = any).
    let accepts: HashMap<String, Vec<TypeId>> =
        owned.iter().map(|(h, p)| (h.id.clone(), p.by.clone())).collect();

    // The defender pool: everything that is not itself a protected production/
    // command struct AND that the chain will accept as a defender. Until
    // v0.21.0 planetary hulls were eligible and "an Ore Bunker blocking the
    // refinery" was a real, load-bearing edge; the CanDefend flag ended that —
    // only fleet hulls defend now, and a planetary DefenseSet is a guaranteed
    // `cannot defend` reject.
    let mut pool: Vec<&Hull> = hulls
        .iter()
        .filter(|h| !PROTECTED_TYPES.contains(&h.type_id))
        .filter(|h| get(h.type_id).can_defend)
        .collect();
    let mut edges: Vec<Edge> = Vec::new();
    let mut take = |pool: &mut Vec<&Hull>, best: Option<usize>, protected: &Hull, why: &'static str, edges: &mut Vec<Edge>| {
        if let Some(i) = best {
            let d = pool.remove(i);
            edges.push(Edge { defender: d.id.clone(), protected: protected.id.clone(), why });
        }
    };

    let mut cmd_blocker: Option<Hull> = None;
    if let Some(cmd) = cmd {
        // 1. The blocker: same ambit (that is what blocking requires), travels
        // with the CMD, and ARMOUR first — a blocker's job is absorbing, and
        // armour halves what 2-damage weapons do to it. This is the Tank.
        let best = pool
            .iter()
            .enumerate()
            .filter(|(_, h)| h.ambit == cmd.ambit)
            .max_by_key(|(_, h)| {
                let s = get(h.type_id);
                (travels_with_target(&h.location_id, &cmd.location_id), s.armour, s.counter_same, breadth(s.reach))
            })
            .map(|(i, _)| i);
        if let Some(i) = best {
            cmd_blocker = Some(pool[i].clone());
        }
        take(&mut pool, best, cmd, blocks_label(cmd.type_id), &mut edges);

        // 2. Counter-guards on the CMD: the attacker's ambit is unknown until
        // the shot lands, so what matters is that SOMETHING answers from every
        // ambit — and that is a property of the guard SET, not of any one hull.
        //
        // Scoring each candidate in isolation (counter x breadth) picked the two
        // highest-breadth hulls, which are often the same TYPE and so cover the
        // same two ambits twice while leaving the other two open. Greedy on
        // MARGINAL coverage instead: each pick is the hull that answers the most
        // ambits nothing already covers, and only then the hardest-hitting.
        //
        // This is what actually won the 2026-08-18 fight against 1-471: the
        // guard set covered all four ambits, so their land, water AND space
        // attacks were each countered, and twelve of their hulls died to the
        // return fire without our Command Ship ever taking a point.
        //
        // The BLOCKER above is chosen deterministically on purpose: it is the
        // one hull whose job is to absorb, armour halves what it takes, and a
        // worse blocker is a straight downgrade with no unpredictability worth
        // buying. The GUARDS are where variety is free — several hulls answer
        // an ambit adequately, so which one takes the slot is taste, and a web
        // that differs per player is harder to read off-chain.
        let mut covered: u64 = 0;
        for _ in 0..guards_on_primary {
            let eligible: Vec<(usize, &Hull)> = pool
                .iter()
                .enumerate()
                .filter(|(_, h)| {
                    let s = get(h.type_id);
                    rank(&s, &cmd.ambit, &h.ambit) > 0
                })
                .map(|(i, h)| (i, *h))
                .collect();
            // Same key as before, flattened to one scalar so it can be sampled:
            // travels dominates, then newly-covered ambits, then raw counter
            // value, then armour. At temperature 0 this is the old argmax.
            let quality = |h: &Hull| -> f64 {
                let s = get(h.type_id);
                let gain = (counter_ambits(&s, &h.ambit) & !covered).count_ones() as f64;
                let travels = if travels_with_target(&h.location_id, &cmd.location_id) { 1.0 } else { 0.0 };
                travels * 10_000.0
                    + gain * 100.0
                    + (s.counter_same.max(s.counter) * breadth(s.reach)) as f64
                    + s.armour as f64 / 10.0
            };
            let best =
                crate::mcp::variance::pick(&eligible, |(_, h)| quality(h), temperament, &mut rng)
                    .map(|k| eligible[k].0);
            if let Some(i) = best {
                let s = get(pool[i].type_id);
                covered |= counter_ambits(&s, &pool[i].ambit);
            }
            take(&mut pool, best, cmd, counters_label(cmd.type_id), &mut edges);
        }
    }

    // 3. Guards on the blocker: stripping it has to cost the attacker.
    let primary_type: Option<TypeId> = cmd.map(|c| c.type_id);
    if let Some(blocker) = &cmd_blocker {
        for _ in 0..guards_on_blocker {
            let best = pool
                .iter()
                .enumerate()
                .filter(|(_, h)| {
                    let s = get(h.type_id);
                    rank(&s, &blocker.ambit, &h.ambit) > 0
                })
                .max_by_key(|(_, h)| {
                    let s = get(h.type_id);
                    (travels_with_target(&h.location_id, &blocker.location_id), s.counter_same.max(s.counter) * breadth(s.reach))
                })
                .map(|(i, _)| i);
            take(&mut pool, best, blocker, blocker_guard_label(primary_type), &mut edges);
        }
    }

    // 4. Production blockers: same ambit, co-located, armour first (this is
    // where Ore Bunkers earn their keep — they can never counter, but a land
    // bunker blocks every land shot at the refinery).
    for (prod, _w) in secondary.iter().copied() {
        let why: &'static str = blocks_label(prod.type_id);
        let best = pool
            .iter()
            .enumerate()
            .filter(|(_, h)| h.ambit == prod.ambit && travels_with_target(&h.location_id, &prod.location_id))
            .max_by_key(|(_, h)| {
                let s = get(h.type_id);
                (s.armour, std::cmp::Reverse(s.counter_same.max(s.counter) * breadth(s.reach)))
            })
            .map(|(i, _)| i);
        take(&mut pool, best, prod, why, &mut edges);
    }

    // 5. Every remaining armed hull picks WHAT IT COVERS, weighted.
    //
    // This used to round-robin targets, which mechanically alternated and gave
    // every player the same web. Now each leftover hull scores its eligible
    // targets — defensive value x the stance's weight for that target — and
    // SAMPLES one at the profile's temperature.
    //
    // Two things fall out that a fixed walk cannot express: two identical hulls
    // can end up on different structs (once one Tank covers the Command Ship
    // the marginal value there drops, so the second is drawn elsewhere), and a
    // stance can restrict a target to particular defender types via `by`, so
    // "Ore Bunkers cover the Refinery, Tanks cover the Command Ship" needs no
    // rule in code.
    let mut targets: Vec<(&Hull, f64)> = Vec::new();
    if let Some(c) = cmd {
        targets.push((c, primary_weight));
    }
    // (The blocker is in `edges`, not `pool`; find it among hulls.)
    if let Some(b) = &cmd_blocker {
        if let Some(h) = hulls.iter().find(|h| h.id == b.id) {
            targets.push((h, 1.0));
        }
    }
    for (r, w) in secondary.iter().copied() {
        targets.push((r, w));
    }
    if !targets.is_empty() {
        // How many defenders each target already carries, so value tapers
        // rather than piling every hull onto the richest target.
        let mut load: HashMap<String, f64> = HashMap::new();
        for e in edges.iter() {
            *load.entry(e.protected.clone()).or_insert(0.0) += 1.0;
        }
        // Keep what is already wired (see [`plan_web_reconcile`]). An edge
        // stays when the chain would still honour it usefully: the target is
        // one of this web's targets, the hull can block or counter for it, the
        // stance permits that defender type, and it travels with the target —
        // or nothing this hull could cover travels with it either (a fleet
        // away from home), in which case re-pointing gains nothing.
        let legal = |h: &Hull, t: &Hull| -> bool {
            rank(&get(h.type_id), &t.ambit, &h.ambit) > 0
                && accepts.get(&t.id).map(|by| by.is_empty() || by.contains(&h.type_id)).unwrap_or(true)
        };
        let mut kept = 0usize;
        while kept < pool.len() {
            let h = pool[kept];
            let keep = current.get(&h.id).and_then(|cur| {
                let (t, _) = targets.iter().find(|(t, _)| &t.id == cur)?;
                if !legal(h, t) {
                    return None;
                }
                let travels = travels_with_target(&h.location_id, &t.location_id);
                let could_travel = targets
                    .iter()
                    .any(|(o, _)| legal(h, o) && travels_with_target(&h.location_id, &o.location_id));
                (travels || !could_travel).then_some(*t)
            });
            match keep {
                Some(t) => {
                    *load.entry(t.id.clone()).or_insert(0.0) += 1.0;
                    take(&mut pool, Some(kept), t, "additional counter mass", &mut edges);
                }
                None => kept += 1,
            }
        }
        while !pool.is_empty() {
            // Every legal (defender, target) pairing left on the board.
            let mut options: Vec<(usize, usize, f64)> = Vec::new(); // (pool idx, target idx, score)
            for (pi, h) in pool.iter().enumerate() {
                let s = get(h.type_id);
                for (ti, (t, weight)) in targets.iter().enumerate() {
                    let r = rank(&s, &t.ambit, &h.ambit);
                    if r == 0 {
                        continue; // cannot block or counter for this target — law
                    }
                    let allowed = accepts
                        .get(&t.id)
                        .map(|by| by.is_empty() || by.contains(&h.type_id))
                        .unwrap_or(true);
                    if !allowed {
                        continue; // stance reserves this target for other types
                    }
                    let travels = if travels_with_target(&h.location_id, &t.location_id) { 1.0 } else { 0.0 };
                    let taper = 1.0 / (1.0 + load.get(&t.id).copied().unwrap_or(0.0));
                    options.push((pi, ti, (r as f64) * weight * taper + travels * 1_000.0));
                }
            }
            if options.is_empty() {
                break; // nothing left that can usefully defend anything
            }
            let Some(k) = crate::mcp::variance::pick(&options, |o| o.2, temperament, &mut rng) else {
                break;
            };
            let (pi, ti, _) = options[k];
            let t = targets[ti].0;
            *load.entry(t.id.clone()).or_insert(0.0) += 1.0;
            take(&mut pool, Some(pi), t, "additional counter mass", &mut edges);
        }
    }
    edges
}

/// Defender struct id -> protected struct id it defends on-chain (cached to
/// avoid re-querying every struct every scan). Entries are EVICTED when either
/// side dies or when we clear the edge — the old version never removed
/// anything, so a defender whose target died was frozen out of the web forever.
/// `{defender}>{protected}` edges the chain refuses to wire.
static EDGE_BACKOFF: LazyLock<crate::mcp::loop_util::Backoff> =
    LazyLock::new(|| crate::mcp::loop_util::Backoff::new(15.0 * 60_000.0, 4.0 * 3_600_000.0));

fn edge_key(e: &Edge) -> String {
    format!("{}>{}", e.defender, e.protected)
}

static ASSIGNED_CACHE: LazyLock<Mutex<HashMap<String, String>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

// ── Survives a restart ──────────────────────────────────────────────────────
// The defender→protected map is one entity read per struct to rebuild, and
// evictions keep it honest; last session's copy is a head start.
const DEFEND_CACHE: &str = "auto_defend_memory";
static RESTORED: std::sync::OnceLock<()> = std::sync::OnceLock::new();

fn ensure_restored() {
    RESTORED.get_or_init(|| {
        if let Some(m) = crate::mcp::cache_store::load::<HashMap<String, String>>(DEFEND_CACHE) {
            if let Ok(mut c) = ASSIGNED_CACHE.lock() {
                for (k, v) in m {
                    c.entry(k).or_insert(v);
                }
            }
        }
    });
}

fn persist_memory() {
    let m = ASSIGNED_CACHE.lock().map(|c| c.clone()).unwrap_or_default();
    crate::mcp::cache_store::save_in_background(DEFEND_CACHE, m);
}

fn path() -> Option<std::path::PathBuf> {
    dirs::config_dir().map(|d| d.join("structs-app").join(FILENAME))
}
fn load() -> AutoDefendConfig {
    path()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}
pub fn get() -> AutoDefendConfig {
    CONFIG.read().map(|c| c.clone()).unwrap_or_default()
}

/// Run generation: bumped by every watchdog reset. See auto_build::RUN_GEN —
/// a scan whose generation went stale must not clear the guard or report
/// liveness (a newer scan owns them).
static RUN_GEN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// Watchdog remediation: invalidate the wedged scan and clear the
/// single-flight guard so the next tick can scan again.
pub fn force_reset_running() {
    RUN_GEN.fetch_add(1, Ordering::SeqCst);
    RUNNING.store(false, Ordering::SeqCst);
}
pub fn set(cfg: AutoDefendConfig) {
    if let Ok(mut c) = CONFIG.write() {
        *c = cfg.clone();
    }
    if let (Some(p), Ok(j)) = (path(), serde_json::to_string_pretty(&cfg)) {
        if let Some(parent) = p.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let _ = std::fs::write(p, j);
    }
}

/// The struct's type, from `type` or the `struct_type` fallback. A struct
/// with no readable type cannot be planned for and is left out.
fn type_id_of(s: &Value) -> Option<TypeId> {
    TypeId::from_value(s.get("type").or_else(|| s.get("struct_type")))
}
fn truthy(v: Option<&Value>) -> bool {
    matches!(v, Some(Value::Bool(true))) || matches!(v, Some(Value::String(s)) if s.eq_ignore_ascii_case("true"))
}

/// Build the planner's type-stats view from the synced game state.
fn catalog() -> HashMap<TypeId, TypeStats> {
    let mut out = HashMap::new();
    if let Ok(gs) = crate::game_state::GAME_STATE.read() {
        for (tid, t) in gs.struct_types.iter() {
            let Some(tid) = TypeId::parse(tid) else { continue };
            out.insert(
                tid,
                TypeStats {
                    counter: t.counter_attack.unwrap_or(0),
                    counter_same: t.counter_attack_same_ambit.unwrap_or(0),
                    armour: t.attack_reduction.unwrap_or(0),
                    reach: t.primary_weapon_ambits.unwrap_or(0) | t.secondary_weapon_ambits.unwrap_or(0),
                    // Pre-0.21 sync payloads lack the flag; fall back to the
                    // category (fleet defends, planetary does not — exactly
                    // the ship rule the flag encodes).
                    can_defend: t
                        .can_defend
                        .unwrap_or_else(|| t.category.as_deref() == Some("fleet")),
                },
            );
        }
    }
    out
}

pub async fn tick(app_handle: &tauri::AppHandle, force: bool) {
    let cfg = get();
    if !cfg.enabled {
        return;
    }
    let now = now_millis();
    if !force {
        let mut last = LAST_SCAN.lock().unwrap();
        if now - *last < (cfg.interval_secs as f64) * 1000.0 {
            return;
        }
        *last = now;
    } else if let Ok(mut last) = LAST_SCAN.lock() {
        *last = now;
    }
    if RUNNING.swap(true, Ordering::SeqCst) {
        return;
    }
    let gen = RUN_GEN.load(Ordering::SeqCst);
    let run = crate::mcp::telemetry::LoopRun::start("auto_defend");
    ensure_restored();
    scan(app_handle, &cfg, &run).await;
    persist_memory();
    if RUN_GEN.load(Ordering::SeqCst) != gen {
        run.finish_stale(Some("invalidated by watchdog reset mid-scan".into()));
        return;
    }
    run.finish(Some(format!(
        "eff_conc={}",
        crate::mcp::capacity::reads_fanout()
    )));
    if run.errors.load(Ordering::Relaxed) == 0 {
        crate::mcp::loop_util::report_clean_scan();
    }
    RUNNING.store(false, Ordering::SeqCst);
}

async fn scan(
    app_handle: &tauri::AppHandle,
    cfg: &AutoDefendConfig,
    run: &std::sync::Arc<crate::mcp::telemetry::LoopRun>,
) {
    use crate::mcp::virtual_players::VPlayerRole;
    let client = CosmosClient::new();
    // Protect my own planet and fleet: the primary joins the roster (r24 B4).
    let protect_own = crate::mcp::protect::on();
    let mut targets = crate::mcp::virtual_players::collect_targets(protect_own);
    targets.retain(|(p, _, _)| !crate::mcp::order_players::off("defend", p.as_str()));
    let include_bait = cfg.include_bait;
    let include_raiders = cfg.include_raiders;
    let app = app_handle.clone();
    let run_c = run.clone();
    let stats = catalog();

    // Keep the shared perception snapshot current (no-op if fresh or already
    // refreshing); the scan below reads from it when fresh, the chain otherwise.
    // Structs announced since the last refresh get their one entity read here.
    crate::mcp::perception::maybe_refresh(&client);
    // Never fan out to the chain just because the launch refresh has not
    // landed yet (that was ~59k LCD requests per launch): wait for it.
    crate::mcp::loop_util::ensure_perception(&client, "auto_defend", 120_000.0).await;
    crate::mcp::perception::resolve_pending(&client, 50).await;
    crate::mcp::loop_util::for_each_player_concurrent(
        targets,
        crate::mcp::capacity::reads_fanout(),
        move |(pid, idx_opt, role)| {
            let client = client.clone();
            let app = app.clone();
            let run = run_c.clone();
            let stats = stats.clone();
            async move {
                // Roster players sign with their own index; the primary only
                // with Protect on, at index 0.
                let Some(seat) = web_seat(idx_opt, protect_own) else { return };
                let idx = seat.index;
                run.players.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                // Whether this player maintains a web is a PROFILE capability.
                // The loop-level include_bait / include_raiders flags remain as
                // a roster-wide override on top, so an operator can still mute a
                // whole role without editing every profile. The primary under
                // Protect has no role or profile: the setting is the say-so.
                if !seat.own {
                    let caps = crate::mcp::profile::for_player(
                        crate::mcp::virtual_players::profile_of(pid.as_str()).as_deref(),
                        role,
                    )
                    .capabilities;
                    if !caps.auto_defends {
                        return;
                    }
                    if !include_raiders && role == Some(VPlayerRole::Raider) {
                        return;
                    }
                    if !include_bait && role == Some(VPlayerRole::Bait) {
                        return;
                    }
                }
                // Resolve THIS player's structs from its planet + fleet slot arrays;
                // the guild struct-LIST endpoints are broken (return a global page,
                // not the owner's). See loop_util::player_structs.
                // SCAN reads: perception snapshot when fresh, chain otherwise
                // (mcp::perception). The read before the sign is always the chain.
                let (structs, scan_src) = crate::mcp::loop_util::scan_player_structs(&client, pid.as_str()).await;
                let scanned_from_snapshot = scan_src == crate::mcp::loop_util::ReadSource::Snapshot;
                if structs.is_empty() {
                    return;
                }
                let alive: Vec<&Value> = structs.iter().filter(|s| !truthy(s.get("is_destroyed"))).collect();
                let alive_ids: HashSet<String> = alive
                    .iter()
                    .filter_map(|s| s.get("id").and_then(|x| x.as_str()).map(String::from))
                    .collect();

                // Evict cache entries invalidated by combat: the chain removes
                // an edge when either side dies, so our mirror must too.
                {
                    let mut cache = ASSIGNED_CACHE.lock().unwrap();
                    cache.retain(|d, t| {
                        // Only judge entries belonging to this player's structs.
                        let ours = alive_ids.contains(d)
                            || structs.iter().any(|s| s.get("id").and_then(|x| x.as_str()) == Some(d.as_str()));
                        if !ours {
                            return true;
                        }
                        alive_ids.contains(d) && alive_ids.contains(t)
                    });
                }

                // Current on-chain edges + built-ness for this player's hulls.
                let mut current: HashMap<String, String> = HashMap::new();
                let mut built: HashSet<String> = HashSet::new();
                // The trusted snapshot holds every edge (struct_defense_add /
                // remove frames patch protectedStructIndex), including ones
                // somebody else changed; the memo only stands in for it while
                // it cannot answer, when each miss would be a chain read.
                let snapshot_answers = crate::mcp::perception::trusted();
                for s in &alive {
                    let Some(sid) = s.get("id").and_then(|x| x.as_str()).map(String::from) else { continue };
                    if !snapshot_answers {
                        if let Some(target) = ASSIGNED_CACHE.lock().unwrap().get(&sid).cloned() {
                            current.insert(sid.clone(), target);
                            built.insert(sid);
                            continue;
                        }
                    }
                    let entity = match crate::mcp::loop_util::scan_entity(&client, "struct", &sid).await {
                        Ok((e, _)) => e,
                        Err(_) => continue,
                    };
                    let sa = entity.get("structAttributes");
                    if !truthy(sa.and_then(|x| x.get("isBuilt"))) {
                        continue; // not online yet — neither defender nor edge target
                    }
                    built.insert(sid.clone());
                    let prot_idx = sa
                        .and_then(|x| x.get("protectedStructIndex"))
                        .and_then(|x| x.as_u64().or_else(|| x.as_str().and_then(|v| v.parse().ok())))
                        .unwrap_or(0);
                    if prot_idx != 0 {
                        let target = crate::mcp::types::StructId::from_index(prot_idx).to_string();
                        ASSIGNED_CACHE.lock().unwrap().insert(sid.clone(), target.clone());
                        current.insert(sid, target);
                    } else {
                        // No edge now: the memo must not resurrect one.
                        ASSIGNED_CACHE.lock().unwrap().remove(&sid);
                    }
                }

                // Plan the full desired web over BUILT hulls only.
                let hulls: Vec<Hull> = alive
                    .iter()
                    .filter_map(|s| {
                        let id = s.get("id").and_then(|x| x.as_str())?.to_string();
                        if !built.contains(&id) {
                            return None;
                        }
                        let f = |k: &str| s.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
                        Some(Hull { id, type_id: type_id_of(s)?, ambit: f("operating_ambit"), location_id: f("location_id") })
                    })
                    .collect();
                // The defence web varies by role: a raider's is loose, the
                // economy's is tight. The blocker stays deterministic either
                // way — only the guard slots are sampled.
                // The defensive stance is the profile's, resolved to type ids.
                // An empty resolution (cold catalog, or every name unknown)
                // falls back to the shipped priority rather than leaving the
                // player with no web at all.
                let profile = crate::mcp::profile::for_player(
                    crate::mcp::virtual_players::profile_of(pid.as_str()).as_deref(),
                    role,
                );
                let mut protect = if seat.own { own_protect() } else { crate::mcp::profile::resolved_protect(&profile) };
                if protect.is_empty() {
                    protect = DEFAULT_PROTECT.iter().map(|t| ProtectTarget::plain(*t)).collect();
                }
                let desired = plan_web_reconcile(
                    &hulls,
                    &stats,
                    &profile.temperament,
                    pid.as_str(),
                    &protect,
                    profile.defence.guards_on_primary,
                    profile.defence.guards_on_blocker,
                    &current,
                );
                if desired.is_empty() {
                    return;
                }

                // Diff → ONE action this scan, highest-priority first:
                // the first desired edge not yet on chain. If its defender is
                // currently wired to something else, CLEAR it (set happens next
                // scan); otherwise SET it.
                let missing = desired
                    .iter()
                    // One the chain keeps refusing steps aside for the next,
                    // or the rest of the web is never wired.
                    .find(|e| {
                        current.get(&e.defender).map(|t| t != &e.protected).unwrap_or(true)
                            && EDGE_BACKOFF.ready(&edge_key(e))
                    });
                let Some(edge) = missing else { return }; // web complete

                // One charged action per player per BLOCK, and auto_build /
                // auto_harvest sweep the same roster concurrently. Racing them
                // is a guaranteed code-2022 reject ("already discharged") that
                // costs a signing slot and a transaction attempt — 24 of them
                // in one hour, always the same players. Defer to the next scan.
                if crate::mcp::loop_util::acted_this_block(&pid) {
                    return;
                }
                let mut needs_clear = current.contains_key(&edge.defender);
                // ── CHAIN RE-VERIFY before the sign. ── The edge was chosen
                // from the perception snapshot; a defense set/clear is a
                // charged action, so confirm the two hulls it names from the
                // chain: both must still exist and be built, and the defender's
                // live `protectedStructIndex` decides SET vs CLEAR (the snapshot
                // may have missed a defense change — measured 8 of 29 in one
                // window). Two reads per ACTION, not per struct per scan.
                if scanned_from_snapshot {
                    // Source-switched (mcp/verify.rs): Guild API by default.
                    let (Ok(defender_t), Ok(protected_t)) = (
                        crate::mcp::types::StructId::parse(&edge.defender),
                        crate::mcp::types::StructId::parse(&edge.protected),
                    ) else {
                        return; // never sign blind
                    };
                    let (Ok(d), Ok(p)) = (
                        crate::mcp::verify::struct_state(&client, &defender_t).await,
                        crate::mcp::verify::struct_state(&client, &protected_t).await,
                    ) else {
                        return; // never sign blind
                    };
                    if !d.alive_and_built() || !p.alive_and_built() {
                        crate::mcp::telemetry::tlog(
                            "auto_defend",
                            crate::mcp::telemetry::Sev::Notice,
                            format!("perception drift: {} → {} no longer both built on chain — skipped", edge.defender, edge.protected),
                        );
                        EDGE_BACKOFF.fail(&edge_key(edge));
                        return;
                    }
                    let Ok(live_target) = crate::mcp::verify::defender_target_live(&client, &defender_t).await else {
                        return; // never sign blind
                    };
                    if live_target.as_ref() == Some(&protected_t) {
                        // Already wired on chain; the snapshot was behind.
                        ASSIGNED_CACHE.lock().unwrap().insert(edge.defender.clone(), edge.protected.clone());
                        return;
                    }
                    let live_needs_clear = live_target.is_some();
                    if live_needs_clear != needs_clear {
                        crate::mcp::telemetry::tlog(
                            "auto_defend",
                            crate::mcp::telemetry::Sev::Notice,
                            format!("perception drift: {} wired={} on chain vs {} scanned", edge.defender, live_needs_clear, needs_clear),
                        );
                        needs_clear = live_needs_clear;
                    }
                }

                let (msg, payload, verb) = if needs_clear {
                    (
                        "/structs.structs.MsgStructDefenseClear",
                        json!({ "defenderStructId": edge.defender }),
                        "re-pointing (clear)",
                    )
                } else {
                    (
                        "/structs.structs.MsgStructDefenseSet",
                        json!({ "defenderStructId": edge.defender, "protectedStructId": edge.protected }),
                        "set",
                    )
                };
                let res = crate::mcp::tx_retry::sign_with_retry(
                    &app,
                    idx,
                    msg,
                    payload,
                    crate::mcp::types::Context::player_action("auto_defend", &pid),
                )
                .await;
                match res {
                    Ok(_) => {
                        let mut cache = ASSIGNED_CACHE.lock().unwrap();
                        if needs_clear {
                            cache.remove(&edge.defender);
                        } else {
                            cache.insert(edge.defender.clone(), edge.protected.clone());
                        }
                        drop(cache);
                        EDGE_BACKOFF.clear(&edge_key(edge));
                        run.actions.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                        if !needs_clear {
                            crate::mcp::telemetry::decision("auto_defend", crate::mcp::telemetry::rule::DEFEND_GUARD, crate::mcp::telemetry::Outcome::Fired, edge.protected.as_str(), format!("{} guards {}", edge.defender, edge.protected));
                        }
                        crate::mcp::telemetry::tlog(
                            "auto_defend",
                            crate::mcp::telemetry::Sev::Info,
                            format!("{verb}: {} → {} [{}] (player {pid})", edge.defender, edge.protected, edge.why),
                        );
                        crate::mcp::feed::report(
                            crate::mcp::feed::FeedLine::order("Defend", format!("{pid}: {} {} → {} ({})", verb, edge.defender, edge.protected, edge.why))
                                .about(crate::mcp::feed::Ref::new("struct", &edge.protected, None))
                                .naming(crate::mcp::feed::Ref::new("struct", &edge.defender, None))
                                .naming(crate::mcp::feed::Ref::player(pid.as_str()))
                                .sev(crate::mcp::feed::Severity::Info),
                        );
                    }
                    Err(e) => {
                        // Two rejects are CONVERGENCE, not failure — the chain
                        // is telling us the desired end-state already holds:
                        //  · "is not_defending … for defense_clear": the
                        //    registration we wanted gone is already gone (the
                        //    v0.21.0 upgrade wiped every planetary-defender
                        //    registration wholesale; our cache lagged it).
                        //  · "cannot defend": the defender is a type the chain
                        //    no longer accepts — un-cache it so the planner
                        //    stops re-proposing a doomed edge on stale state.
                        if !crate::mcp::tx_retry::worth_retrying_soon(&e) && !e.contains("not_defending") {
                            EDGE_BACKOFF.fail(&edge_key(edge));
                        }
                        let benign = e.contains("not_defending") || crate::mcp::tx_retry::was_skipped(&e) || e.contains("already discharged");
                        // r24 D2: a guard that matched and waited for charge.
                        if e.contains("charge") {
                            crate::mcp::telemetry::decision("auto_defend", crate::mcp::telemetry::rule::DEFEND_GUARD, crate::mcp::telemetry::Outcome::Held, edge.protected.as_str(), "waited for charge");
                        }
                        if benign || e.contains("cannot defend") {
                            ASSIGNED_CACHE.lock().unwrap().remove(&edge.defender);
                        }
                        if e.contains("cannot defend") {
                            // The keeper refused the defender's TYPE. Say what we believed
                            // about it, so a catalog gap is named, not guessed at.
                            let type_id = crate::mcp::perception::with_snapshot(|s| s.struct_row(&edge.defender).map(|r| r.type_id.clone()))
                                .flatten()
                                .unwrap_or_default();
                            let believed = crate::game_state::GAME_STATE
                                .read()
                                .ok()
                                .and_then(|gs| gs.struct_types.get(&type_id).map(|t| format!("can_defend={:?} category={:?} name={}", t.can_defend, t.category, t.name)))
                                .unwrap_or_else(|| "NOT IN CATALOG".to_string());
                            crate::mcp::telemetry::tlog(
                                "auto_defend",
                                crate::mcp::telemetry::Sev::Notice,
                                format!("chain refused defender {} (type {type_id:?}): catalog said {believed}", edge.defender),
                            );
                        }
                        if benign {
                            crate::mcp::telemetry::tlog(
                                "auto_defend",
                                crate::mcp::telemetry::Sev::Debug,
                                format!("defense {verb} for {pid}: already converged ({e})"),
                            );
                        } else {
                            run.errors.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                            crate::mcp::telemetry::tlog(
                                "auto_defend",
                                crate::mcp::telemetry::Sev::Warn,
                                format!("defense {verb} failed for {pid}: {e}"),
                            );
                        }
                    }
                }
                // One action per player per scan (charge-paced).
            }
        },
    )
    .await;
}

#[cfg(test)]
mod tests {
    /// A fleet type as the catalog reports it: eligible to defend. The
    /// production default is CLOSED, so fixtures say so explicitly.
    fn fleet_ok() -> TypeStats {
        TypeStats { can_defend: true, ..Default::default() }
    }

    /// Guard selection must cover AMBITS, not maximise per-hull breadth.
    ///
    /// Two Battleships both answer water+land; picking both leaves air and
    /// space open, which is a raider's free lane. The set that actually won on
    /// 2026-08-18 was Battleship + High Altitude Interceptor — between them all
    /// four ambits answer, which is why every incoming attack was countered.
    #[test]
    fn cmd_guards_cover_distinct_ambits_rather_than_doubling_up() {
        const WATER: u64 = 2;
        const LAND: u64 = 4;
        const AIR: u64 = 8;
        const SPACE: u64 = 16;
        // Real type ids: 1 = Command Ship, 9 = Tank, 2 = Battleship,
        // 6 = High Altitude Interceptor.
        let mut st: HashMap<TypeId, TypeStats> = HashMap::new();
        st.insert(TypeId::new(1), fleet_ok());
        st.insert(TypeId::new(9), TypeStats { counter: 1, counter_same: 1, reach: LAND, armour: 1, ..fleet_ok() });
        st.insert(TypeId::new(2), TypeStats { counter: 1, counter_same: 1, reach: WATER | LAND, ..fleet_ok() });
        st.insert(TypeId::new(6), TypeStats { counter: 1, counter_same: 1, reach: AIR | SPACE, ..fleet_ok() });

        let hulls = vec![
            hull("5-cmd", "1", "land", "9-1"),
            hull("5-tank", "9", "land", "9-1"),
            hull("5-b1", "2", "space", "9-1"),
            hull("5-b2", "2", "space", "9-1"),
            hull("5-hai", "6", "air", "9-1"),
        ];
        let web = plan_web(&hulls, &st);
        let guards: Vec<&str> = web
            .iter()
            .filter(|e| e.protected == "5-cmd" && e.why.contains("counters"))
            .map(|e| e.defender.as_str())
            .collect();
        assert!(
            guards.contains(&"5-hai"),
            "the air/space answer must beat a second identical Battleship, got {guards:?} (web {web:?})"
        );
        let mut covered = 0u64;
        for g in &guards {
            let h = hulls.iter().find(|x| &x.id == g).unwrap();
            covered |= counter_ambits(st.get(&h.type_id).unwrap(), &h.ambit);
        }
        assert_eq!(
            covered & (WATER | LAND | AIR | SPACE),
            WATER | LAND | AIR | SPACE,
            "guard set leaves an ambit unanswered: covered={covered:b}"
        );
    }

    /// Warm temperaments must vary the WEB without ever producing a pairing
    /// that does nothing — the eligibility filter (`rank(..) > 0`) is law at
    /// every temperature, only the choice among eligible hulls is taste.
    #[test]
    fn a_warm_web_varies_but_never_wires_a_useless_pairing() {
        const WATER: u64 = 2;
        const LAND: u64 = 4;
        const AIR: u64 = 8;
        const SPACE: u64 = 16;
        let mut st: HashMap<TypeId, TypeStats> = HashMap::new();
        st.insert(TypeId::new(1), fleet_ok());
        st.insert(TypeId::new(9), TypeStats { counter: 1, counter_same: 1, reach: LAND, armour: 1, ..fleet_ok() });
        st.insert(TypeId::new(2), TypeStats { counter: 1, counter_same: 1, reach: WATER | LAND, ..fleet_ok() });
        st.insert(TypeId::new(6), TypeStats { counter: 1, counter_same: 1, reach: AIR | SPACE, ..fleet_ok() });
        // A hull that can neither block the land CMD nor counter anything.
        st.insert(TypeId::new(99), fleet_ok());

        let hulls = vec![
            hull("5-cmd", "1", "land", "9-1"),
            hull("5-tank", "9", "land", "9-1"),
            hull("5-b1", "2", "space", "9-1"),
            hull("5-b2", "2", "space", "9-1"),
            hull("5-hai", "6", "air", "9-1"),
            hull("5-dud", "99", "space", "9-1"),
        ];
        let warm = crate::mcp::variance::Temperament { temperature: 1.2, ..Default::default() };

        // Variance lives BETWEEN players (see `plan_web_seeded`), so vary the
        // key rather than re-rolling one player's web — re-rolling is the churn
        // this design exists to prevent.
        let mut seen = std::collections::HashSet::new();
        for i in 0..60 {
            let web = plan_web_seeded(&hulls, &st, &warm, &format!("1-{i:04}"));
            for e in &web {
                assert_ne!(e.defender, "5-dud", "a useless hull was wired in — filter was sampled");
            }
            // The blocker is deliberately NOT sampled: it absorbs, and armour
            // halves what it takes, so a worse one is a pure downgrade.
            assert_eq!(web[0].defender, "5-tank", "blocker must stay deterministic");
            seen.insert(web.iter().map(|e| e.defender.clone()).collect::<Vec<_>>());
        }
        assert!(seen.len() > 1, "warm temperament produced one fixed web across all players");
    }

    /// The web must SETTLE. It is reconciled state, not a one-shot action: if
    /// each scan sampled a different desired web, auto_defend would clear and
    /// re-set defenders forever, burning a charged transaction every time.
    #[test]
    fn a_players_web_is_stable_across_scans_but_differs_between_players() {
        const WATER: u64 = 2;
        const LAND: u64 = 4;
        const AIR: u64 = 8;
        const SPACE: u64 = 16;
        let mut st: HashMap<TypeId, TypeStats> = HashMap::new();
        st.insert(TypeId::new(1), fleet_ok());
        st.insert(TypeId::new(9), TypeStats { counter: 1, counter_same: 1, reach: LAND, armour: 1, ..fleet_ok() });
        st.insert(TypeId::new(2), TypeStats { counter: 1, counter_same: 1, reach: WATER | LAND, ..fleet_ok() });
        st.insert(TypeId::new(6), TypeStats { counter: 1, counter_same: 1, reach: AIR | SPACE, ..fleet_ok() });
        let hulls = vec![
            hull("5-cmd", "1", "land", "9-1"),
            hull("5-tank", "9", "land", "9-1"),
            hull("5-b1", "2", "space", "9-1"),
            hull("5-b2", "2", "space", "9-1"),
            hull("5-hai", "6", "air", "9-1"),
        ];
        let warm = crate::mcp::variance::Temperament { temperature: 1.2, ..Default::default() };
        let web_of = |key: &str| {
            plan_web_seeded(&hulls, &st, &warm, key)
                .iter()
                .map(|e| format!("{}->{}", e.defender, e.protected))
                .collect::<Vec<_>>()
        };
        // Same player, ten scans: identical every time, so nothing to reconcile.
        let first = web_of("1-2136");
        for _ in 0..10 {
            assert_eq!(web_of("1-2136"), first, "web churned between scans");
        }
        // Across a spread of players at least one web differs — variance lives
        // BETWEEN players, which is where it cannot cost a transaction.
        let ids = ["1-0271", "1-1035", "1-2308", "1-0400", "1-0365", "1-2464"];
        assert!(
            ids.iter().any(|k| web_of(k) != first),
            "every player produced an identical web — no variance at all"
        );
    }

    /// A rebuilt Extractor must not re-deal the spare hulls.
    ///
    /// 1-14534 (bait) on 2026-11-13: every explore rebuilt its Extractor, the
    /// new target shifted the seeded draws, and seven spare hulls rotated
    /// between the Command Ship and its Tank one clear + set at a time — then
    /// back again on the next planet. With the chain's current edges passed
    /// in, a web that already holds must come back unchanged.
    #[test]
    fn a_new_target_does_not_reshuffle_spare_hulls_already_wired() {
        let st = stats();
        let warm = crate::mcp::variance::Temperament { temperature: 1.2, ..Default::default() };
        let fleet = "9-14534";
        let hulls = vec![
            hull_t("5-cmd", COMMAND_SHIP_TYPE, "land", fleet),
            hull("5-tank", "9", "land", fleet),
            hull("5-bb1", "2", "space", fleet),
            hull("5-bb2", "2", "space", fleet),
            hull("5-cr1", "11", "water", fleet),
            hull("5-cr2", "11", "water", fleet),
            hull("5-ma", "8", "land", fleet),
            hull("5-de1", "12", "water", fleet),
            hull("5-de2", "12", "air", fleet),
        ];
        let protect = stance(&[COMMAND_SHIP_TYPE, REFINERY_TYPE, EXTRACTOR_TYPE]);
        let as_map = |web: &[Edge]| -> HashMap<String, String> {
            web.iter().map(|e| (e.defender.clone(), e.protected.clone())).collect()
        };
        for key in ["1-14534", "1-3691", "1-3693", "1-14540", "1-4243"] {
            let before = plan_web_reconcile(&hulls, &st, &warm, key, &protect, CMD_GUARDS, BLOCKER_GUARDS, &HashMap::new());
            let wired = as_map(&before);
            // Converged: replanning against its own edges changes nothing.
            assert_eq!(
                as_map(&plan_web_reconcile(&hulls, &st, &warm, key, &protect, CMD_GUARDS, BLOCKER_GUARDS, &wired)),
                wired,
                "{key}: a settled web re-planned itself"
            );
            // The bait explores and rebuilds its Extractor on the new planet.
            let mut with_ext = hulls.clone();
            with_ext.push(hull_t("5-ext", EXTRACTOR_TYPE, "land", "2-83482"));
            let after = as_map(&plan_web_reconcile(&with_ext, &st, &warm, key, &protect, CMD_GUARDS, BLOCKER_GUARDS, &wired));
            for (d, t) in &wired {
                assert_eq!(after.get(d), Some(t), "{key}: {d} was re-pointed when only an Extractor appeared");
            }
        }
        // A hull wired to something that is no longer a target IS re-planned.
        let web = plan_web_reconcile(&hulls, &st, &warm, "p", &protect, CMD_GUARDS, BLOCKER_GUARDS, &HashMap::new());
        let mut wired = as_map(&web);
        let spare = web.iter().find(|e| e.why == "additional counter mass").expect("a spare hull").defender.clone();
        wired.insert(spare.clone(), "5-dead".into());
        let replanned = as_map(&plan_web_reconcile(&hulls, &st, &warm, "p", &protect, CMD_GUARDS, BLOCKER_GUARDS, &wired));
        assert_ne!(replanned.get(&spare).map(String::as_str), Some("5-dead"));
        assert!(replanned.contains_key(&spare), "the freed hull is still wired somewhere");
    }

    /// Golden (r24 B4): with Protect off the roster is today's. Every row
    /// keeps the index it had (`let Some(idx) = idx_opt else { return }`), the
    /// primary is skipped, nothing is "own", and the roster asks for no
    /// primary (`collect_targets(false)`).
    #[test]
    fn protect_off_is_the_loop_before_protect() {
        let rows = [Some(3u32), Some(4219), None, Some(0), None];
        let before: Vec<Option<u32>> = rows.to_vec();
        let off: Vec<Option<u32>> = rows.iter().map(|i| web_seat(*i, false).map(|s| s.index)).collect();
        assert_eq!(off, before);
        assert!(rows.iter().filter_map(|i| web_seat(*i, false)).all(|s| !s.own));
        let src = include_str!("auto_defend.rs");
        let scan = &src[src.find("async fn scan(").unwrap()..];
        assert!(scan.contains("collect_targets(protect_own)"), "the primary joins the roster only through the switch");
        assert!(scan.contains("protect::on()"));
        // The config file from before the struct-level default still loads.
        let old: AutoDefendConfig = serde_json::from_str(r#"{"enabled": true, "interval_secs": 90}"#).unwrap();
        assert!(old.enabled && old.include_bait && old.include_raiders);
        assert_eq!(old.interval_secs, 90);
    }

    /// Protect on: the primary's row is wired, signs at index 0, and its web
    /// is around its Command Ship (not the Extractor).
    #[test]
    fn protect_on_guards_the_primarys_command_ship_at_index_0() {
        assert_eq!(web_seat(None, true), Some(WebSeat { index: 0, own: true }));
        assert_eq!(web_seat(Some(4219), true), Some(WebSeat { index: 4219, own: false }), "a replicant keeps its own key");
        let st = stats();
        let cold = crate::mcp::variance::Temperament::default();
        let hulls = vec![
            hull_t("5-cmd", COMMAND_SHIP_TYPE, "land", "9-195"),
            hull_t("5-ext", EXTRACTOR_TYPE, "land", "2-195"),
            hull("5-tank", "9", "land", "9-195"),
            hull("5-bb", "2", "space", "9-195"),
        ];
        let web = plan_web_stance(&hulls, &st, &cold, "1-195", &own_protect(), CMD_GUARDS, BLOCKER_GUARDS);
        assert!(!web.is_empty(), "the primary gets a web");
        assert_eq!(web[0].protected, "5-cmd", "the Command Ship takes the blocker");
        assert!(web.iter().all(|e| e.protected != "5-ext"), "Protect alone does not guard the Extractor: {web:?}");
    }

    fn stance(ids: &[TypeId]) -> Vec<ProtectTarget> {
        ids.iter().map(|t| ProtectTarget::plain(*t)).collect()
    }

    /// A hull whose type is one of the named constants.
    fn hull_t(id: &str, tid: TypeId, ambit: &str, loc: &str) -> Hull {
        Hull { id: id.into(), type_id: tid, ambit: ambit.into(), location_id: loc.into() }
    }

    /// "Protect the Command Ship, then the Refinery if it explodes."
    ///
    /// No special-casing: the priority list is walked fresh each scan, so the
    /// first SURVIVING entry becomes the primary and takes the blocker.
    #[test]
    fn the_next_survivor_is_promoted_when_the_primary_dies() {
        let st = stats();
        let cold = crate::mcp::variance::Temperament::default();
        let with_cmd = vec![
            hull_t("5-cmd", COMMAND_SHIP_TYPE, "land", "9-1"),
            hull_t("5-ref", REFINERY_TYPE, "land", "2-1"),
            hull("5-tank", "9", "land", "9-1"),
        ];
        let web = plan_web_stance(&with_cmd, &st, &cold, "p", &stance(&[COMMAND_SHIP_TYPE, REFINERY_TYPE]), CMD_GUARDS, BLOCKER_GUARDS);
        assert_eq!(web[0].protected, "5-cmd", "primary takes the blocker");
        assert_eq!(web[0].why, "blocks the Command Ship");

        // Same stance, Command Ship destroyed (absent from the hull list).
        let without_cmd = vec![
            hull_t("5-ref", REFINERY_TYPE, "land", "2-1"),
            hull("5-tank", "9", "land", "2-1"),
        ];
        let web2 = plan_web_stance(&without_cmd, &st, &cold, "p", &stance(&[COMMAND_SHIP_TYPE, REFINERY_TYPE]), CMD_GUARDS, BLOCKER_GUARDS);
        assert_eq!(web2[0].protected, "5-ref", "the next survivor is promoted");
        assert_eq!(web2[0].why, "blocks the Refinery", "and the label names it correctly");
    }

    /// A stance may reserve a target for particular defender TYPES, so
    /// "Ore Bunkers cover the Refinery" needs no rule in code.
    #[test]
    fn a_target_can_be_reserved_for_named_defender_types() {
        let st = stats();
        let cold = crate::mcp::variance::Temperament::default();
        let hulls = vec![
            hull_t("5-cmd", COMMAND_SHIP_TYPE, "land", "9-1"),
            hull_t("5-ref", REFINERY_TYPE, "land", "9-1"),
            hull("5-tank", "9", "land", "9-1"),
            hull("5-bunker", "16", "land", "9-1"),
        ];
        // Refinery accepts ONLY Ore Bunkers (type 16).
        let mut protect = stance(&[COMMAND_SHIP_TYPE, REFINERY_TYPE]);
        protect[1].by = vec![TypeId::new(16)];
        let web = plan_web_stance(&hulls, &st, &cold, "p", &protect, CMD_GUARDS, BLOCKER_GUARDS);
        for e in web.iter().filter(|e| e.protected == "5-ref") {
            assert_ne!(e.defender, "5-tank", "a Tank took a Bunker-only target");
        }
    }

    /// Identical hulls should be able to cover DIFFERENT structs rather than
    /// doubling up — the value of a target tapers as defenders pile onto it.
    #[test]
    fn identical_hulls_can_split_across_targets() {
        let st = stats();
        let cold = crate::mcp::variance::Temperament::default();
        let hulls = vec![
            hull_t("5-cmd", COMMAND_SHIP_TYPE, "land", "9-1"),
            hull_t("5-ref", REFINERY_TYPE, "land", "9-1"),
            hull("5-t1", "9", "land", "9-1"),
            hull("5-t2", "9", "land", "9-1"),
            hull("5-t3", "9", "land", "9-1"),
            hull("5-t4", "9", "land", "9-1"),
        ];
        // guards_on_primary 1, none on the blocker: the author is buying
        // BREADTH. With the default 2+2 a four-hull fleet is legitimately
        // consumed by the primary alone.
        let web = plan_web_stance(&hulls, &st, &cold, "p", &stance(&[COMMAND_SHIP_TYPE, REFINERY_TYPE]), 1, 0);
        let covered: std::collections::HashSet<&str> =
            web.iter().map(|e| e.protected.as_str()).collect();
        assert!(
            covered.contains("5-ref"),
            "four identical Tanks all piled onto one target: {web:?}"
        );
    }

    /// A defender standing in the attacker's ambit counters even when its
    /// weapon cannot reach there — their space Battleship countered our space
    /// attacker for 1 on 2026-08-18 with reach water|land.
    #[test]
    fn counter_ambits_includes_the_ambit_the_defender_stands_in() {
        let bship = TypeStats { reach: 2 | 4, ..fleet_ok() };
        assert_eq!(counter_ambits(&bship, "space") & 16, 16, "standing in space must count");
        assert_eq!(counter_ambits(&bship, "space") & 2, 2, "reach is still counted");
    }

    /// ...but a hull with NO weapon never counters, wherever it stands. Ore
    /// Bunkers block every land attack on a land Command Ship and counter none
    /// of them; crediting them with coverage would let them displace a real
    /// counter-guard.
    #[test]
    fn a_weaponless_hull_counters_from_nowhere() {
        let bunker = TypeStats { reach: 0, counter: 0, counter_same: 0, armour: 1, ..fleet_ok() };
        assert_eq!(counter_ambits(&bunker, "land"), 0);
    }

    use super::*;

    fn stats() -> HashMap<TypeId, TypeStats> {
        // A minimal but realistic catalog (values from the live chain table).
        let mut m = HashMap::new();
        let fleet = |counter, counter_same, armour, reach| TypeStats {
            counter, counter_same, armour, reach, can_defend: true
        };
        // v0.21.0: planetary types carry canDefend=false on the chain.
        let planetary = TypeStats { can_defend: false, ..fleet_ok() };
        m.insert(TypeId::new(1), fleet(2, 2, 1, 32)); // Command Ship
        m.insert(TypeId::new(2), fleet(1, 1, 0, 6)); // Battleship (water|land, AP)
        m.insert(TypeId::new(9), fleet(1, 1, 1, 4)); // Tank (armoured)
        m.insert(TypeId::new(8), fleet(0, 0, 0, 6)); // Mobile Artillery
        m.insert(TypeId::new(11), fleet(1, 1, 0, 6 | 8)); // Cruiser (secondary reaches air)
        m.insert(TypeId::new(12), fleet(1, 2, 0, 10)); // Destroyer
        m.insert(TypeId::new(18), planetary.clone()); // Ore Bunker
        m.insert(TypeId::new(15), planetary.clone()); // Refinery
        m.insert(TypeId::new(14), planetary); // Extractor
        m
    }

    fn hull(id: &str, tid: &str, ambit: &str, loc: &str) -> Hull {
        Hull { id: id.into(), type_id: TypeId::parse(tid).expect("test type id"), ambit: ambit.into(), location_id: loc.into() }
    }

    #[test]
    fn default_off_covers_all_roles() {
        let c = AutoDefendConfig::default();
        assert!(!c.enabled);
        assert!(c.include_bait, "bait carry real fleets — web them");
        assert!(c.include_raiders, "fleet defenders travel; raiders need their CMD blocked most");
        assert_eq!(c.interval_secs, 180);
    }

    /// The heart of the lattice: the CMD gets a SAME-AMBIT ARMOURED blocker
    /// first — blocking is the only defense counter-immune artillery cannot
    /// bypass, so this edge outranks everything.
    #[test]
    fn cmd_blocker_is_armoured_same_ambit_and_first() {
        let hulls = vec![
            hull("5-cmd", "1", "land", "9-1"),
            hull("5-tank", "9", "land", "9-1"),
            hull("5-ma", "8", "land", "9-1"),   // same ambit but no armour
            hull("5-bb", "2", "space", "9-1"),  // cross-ambit
        ];
        let web = plan_web(&hulls, &stats());
        assert_eq!(web[0].defender, "5-tank", "armoured same-ambit hull must be the blocker");
        assert_eq!(web[0].protected, "5-cmd");
    }

    /// Counter-guards then pile on the CMD, and the blocker itself gets guarded
    /// — stripping the blocker has to cost the attacker.
    #[test]
    fn web_layers_guards_on_cmd_and_blocker() {
        let hulls = vec![
            hull("5-cmd", "1", "land", "9-1"),
            hull("5-tank", "9", "land", "9-1"),
            hull("5-bb", "2", "space", "9-1"),
            hull("5-cruiser", "11", "water", "9-1"),
            hull("5-destroyer", "12", "water", "9-1"),
        ];
        let web = plan_web(&hulls, &stats());
        // Everything armed gets wired somewhere.
        assert_eq!(web.len(), 4, "every useful hull is in the web: {web:?}");
        let on_cmd = web.iter().filter(|e| e.protected == "5-cmd").count();
        let on_blocker = web.iter().filter(|e| e.protected == "5-tank").count();
        assert!(on_cmd >= 2, "CMD gets blocker + counter-guards");
        assert!(on_blocker >= 1, "the blocker is itself guarded");
    }

    /// Ore Bunkers can never counter, but a same-ambit co-located bunker blocks
    /// every shot at the refinery — production gets blocked, not guarded.
    #[test]
    fn production_gets_same_ambit_blockers() {
        // v0.21.0 (chain): only canDefend types may register as defenders, and
        // every planetary type ships canDefend=false. The Ore Bunker → Refinery
        // block was a real, load-bearing edge before that release; wiring it
        // now is a guaranteed `cannot defend` reject (measured: 155 of 188
        // auto_defend txs failed in the first two hours v0.21.0 was live).
        let hulls = vec![
            hull("5-ref", "15", "land", "2-1"),
            hull("5-bunker", "18", "land", "2-1"),
        ];
        let web = plan_web(&hulls, &stats());
        assert!(web.is_empty(), "a planetary hull must never be wired as a defender: {web:?}");

        // A same-ambit FLEET hull still takes the job.
        let hulls = vec![
            hull("5-ref", "15", "land", "2-1"),
            hull("5-bunker", "18", "land", "2-1"),
            hull("5-tank", "9", "land", "9-1"),
        ];
        let web = plan_web(&hulls, &stats());
        assert_eq!(
            web,
            vec![Edge { defender: "5-tank".into(), protected: "5-ref".into(), why: "blocks the Refinery" }]
        );
    }

    /// A hull that can neither block nor counter its would-be target is left
    /// free instead of burning its singular defender slot.
    #[test]
    fn useless_pairings_are_not_made() {
        // A lone space bunker-analogue (no weapon, wrong ambit) with a land CMD.
        let hulls = vec![
            hull("5-cmd", "1", "land", "9-1"),
            hull("5-osg", "18", "space", "2-1"),
        ];
        let web = plan_web(&hulls, &stats());
        assert!(web.is_empty(), "no zero-value edges: {web:?}");
    }

    /// The Cruiser's air reach lives on its SECONDARY weapon; the planner's
    /// stats view must include it (a primary-only read scored it lower than a
    /// Battleship for guard duty despite broader coverage).
    #[test]
    fn reach_is_primary_or_secondary_union() {
        let s = stats();
        assert_eq!(breadth(s[&TypeId::new(11)].reach), 3, "Cruiser reaches water+land+air via secondary");
        assert!(breadth(s[&TypeId::new(11)].reach) > breadth(s[&TypeId::new(2)].reach));
    }

    #[test]
    fn travels_with_target_basics() {
        assert!(!travels_with_target("2-10813", "9-281")); // planetary hull, fleet target
        assert!(travels_with_target("9-281", "9-281"));
        assert!(travels_with_target("2-10813", "2-10813"));
        assert!(!travels_with_target("", "9-281"));
    }

    #[test]
    fn production_types_are_not_defenders() {
        assert!(PROTECTED_TYPES.contains(&REFINERY_TYPE));
        assert!(PROTECTED_TYPES.contains(&EXTRACTOR_TYPE));
        assert!(PROTECTED_TYPES.contains(&COMMAND_SHIP_TYPE));
    }
}
