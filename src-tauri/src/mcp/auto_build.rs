//! Native auto-FILL loop — builds out each virtual player's defenses across every
//! free slot, hands-off, so the operator never has to fire hundreds of charge-paced
//! builds by hand. Two jobs per scan, per owned player:
//!   1. COMPLETE — any building struct whose build-PoW difficulty has decayed to ≤
//!      the threshold gets its `complete_build` PoW kicked off (same path as mining).
//!   2. INITIATE — if charge ≥ 8 and power headroom remains, initiate ONE build in
//!      the next free slot, picking a defensive type by a per-ambit loadout.
//! Charge-paced by construction (one initiate per player per scan; charge resets to
//! 0 per action and regenerates ~1/block), power-capped (won't push a player
//! offline), and it idles once every slot is full. Off until enabled. Sibling to
//! [`auto_harvest`]; both spawn from `sync_game_state`.

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex, RwLock};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::Manager;

use crate::hasher::types::{now_millis, TaskRegistry};
use crate::mcp::cosmos_client::CosmosClient;

const FILENAME: &str = "auto_build.json";
pub(crate) const SLOTS_PER_AMBIT: usize = 4;
/// Charge a build initiate needs before the type is chosen: the largest
/// `buildCharge` in the synced struct catalogue (1 for every type since
/// v0.22; it was 8). The old constant until the catalogue has synced, so an
/// unknown never builds early.
/// A build the mirror says can be completed now.
#[derive(Clone, Debug, PartialEq)]
pub struct BuildPick {
    pub struct_id: String,
    pub anchor: u64,
    /// The type's own build range, from the chain's catalogue.
    pub range: u64,
}

/// READY build forecasts per owner. Pure. Blocked (no power to take the
/// passive draw) and undecidable builds are not hashed.
pub fn build_plan(forecasts: &[crate::mirror::forecast::Forecast]) -> HashMap<String, Vec<BuildPick>> {
    use crate::mirror::forecast::{Kind, Status};
    let mut out: HashMap<String, Vec<BuildPick>> = HashMap::new();
    for f in forecasts.iter().filter(|f| f.kind == Kind::Build && f.status == Status::Ready && f.anchor > 0) {
        out.entry(f.owner.clone()).or_default().push(BuildPick { struct_id: f.subject.clone(), anchor: f.anchor, range: f.range });
    }
    out
}

fn build_charge() -> u64 {
    crate::game_state::GAME_STATE
        .read()
        .ok()
        .and_then(|gs| gs.struct_types.values().filter_map(|t| t.build_charge).max())
        .filter(|c| *c > 0)
        .unwrap_or(8)
}

/// Priority-ordered defensive loadout: (target location_type, ambit, type name,
/// want-count). Cheap/high-value first (shields, then evasive ships), heavy Ore
/// Bunkers last so the power gate trims them rather than the cheaper structs.
///
/// `want` is the TOTAL number of that type this loadout keeps in that
/// (location, ambit) key. The old format had no count, and the walk filled all
/// four slots with the FIRST entry per key — so `Submersible`, `Starfighter`
/// and the raider `Tank` were dead letters that never built, and every fleet
/// was a 4×-monoculture per ambit. The game is rock-paper-scissors across 13
/// fleet hulls (guided vs unguided vs jamming vs armour vs counter-immunity);
/// a monoculture has no answer to whole classes of opponent.
///
/// The template is the strongest player on the shard (1-61 "JPEG", 68
/// successful raids, K/D 397:93, home cracked once in 9 attempts): his fleet
/// fields ALL 13 hull types — a diverse line per ambit — and his planet stacks
/// shield contributors (4× Ore Bunker, 3× OSG, Jamming Satellite, PDC).
pub(crate) const LOADOUT: &[(&str, &str, &str, usize)] = &[
    // Miner + core planetary defense first — the 1-per-player types are
    // skipped when already present, but get rebuilt after an explore (the old
    // planet's structs are destroyed on completion, freeing the limit).
    ("planet", "land", "Ore Extractor", 1),
    ("planet", "water", "Planetary Defense Cannon", 1),
    ("planet", "space", "Orbital Shield Generator", 3),
    // Second guided-evasion layer for every planet-borne struct (the
    // interceptor net), +12 planetary shield — and we never fielded one.
    ("planet", "space", "Jamming Satellite", 1),
    // FLEET ORDER IS COVERAGE ORDER. Slots free ONE AT A TIME through combat
    // attrition (the chain has no decommission message), so whatever sits at
    // the top of this list is what a rebuilding fleet actually gets — possibly
    // for months. The old order led with Pursuit Fighter x2 and Tank x2, both
    // of which reach ONLY the ambit they stand in: every shot they can ever
    // offer is same-ambit, which eats the full counter and is refused by
    // auto_response's suicidal-shot gate. Measured on the live roster
    // 2026-08-18: under the old order a fleet was still BLIND after 2 rebuilt
    // slots and PARTIAL after 8; under this one it is READY after 2.
    //
    // The two hulls that buy it, both from LAND slots:
    //   * Mobile Artillery — counter-immune (pays nothing however defended the
    //     target is) and reaches water+land.
    //   * SAM Launcher — reaches AIR+SPACE from land, i.e. cross-ambit into the
    //     two ambits nothing else in the list covers early. Air was blind
    //     across every player audited on the live roster.
    // A Command Ship can sit in ANY of the four ambits, so all four must be
    // answerable — see `mcp::readiness`.
    //
    // Totals per ambit are UNCHANGED (land 4, water 4, air 4, space 4); this is
    // purely priority. Same-ambit-only hulls (Tank, Pursuit Fighter,
    // Starfighter) still build — they block and they add bulk — but last,
    // once every ambit already has a viable answer.
    ("fleet", "land", "Mobile Artillery", 1),
    ("fleet", "land", "SAM Launcher", 1),
    // A Battleship sits in a SPACE slot but its primary reaches [water, land]
    // and is ARMOUR-PIERCING — the only piercing hull, the answer to armoured
    // Tanks and the armoured planetary hulls.
    ("fleet", "space", "Battleship", 2),
    // A Cruiser earns its slot on its SECONDARY: the only unguided weapon in
    // the game that reaches AIR, where signalJamming Pursuit Fighters (2/3
    // evade vs guided) live. Without one we cannot answer that hull.
    ("fleet", "water", "Cruiser", 2),
    // Best counter in the game after the CMD: advancedCounterAttack 2 same /
    // 1 cross, reach water+air.
    ("fleet", "water", "Destroyer", 1),
    ("fleet", "water", "Submersible", 1),
    ("fleet", "space", "Frigate", 1),
    // defensiveManeuver: the ONLY hull that evades UNGUIDED 2/3 — the mirror
    // of the Pursuit Fighter, and the duelist vs Battleships/Tanks/artillery.
    ("fleet", "air", "High Altitude Interceptor", 1),
    ("fleet", "air", "Stealth Bomber", 1),
    // Same-ambit-only from here down: real value as blockers and bulk, no
    // value as an answer to a raider's Command Ship.
    ("fleet", "land", "Tank", 2),
    ("fleet", "air", "Pursuit Fighter", 2),
    ("fleet", "space", "Starfighter", 1),
    ("planet", "land", "Ore Bunker", 3),
];

/// Offence-first loadout for RAIDERS. Their job is to grind down a defended
/// Command Ship and survive to do it again, which rewards a different set from
/// the defensive filler above.
///
/// Leads with the two hulls that change the arithmetic of a siege:
///   * **Mobile Artillery** cannot be countered at all (`attackCounterable:
///     false` overrides its own weapon flag — measured: it shot a surviving
///     same-ambit Tank and took nothing back, where a Tank doing the same took
///     1). Counter damage is what kills raiders: a Command Ship returns 2 and
///     defender counters STACK on top, so a Tank assault loses a hull every two
///     or three shots while Mobile Artillery grinds for free.
///   * **Battleship** pierces armour, doubling damage against the Tank and the
///     armoured planetary hulls, from a space slot the defender is rarely
///     contesting.
///
/// A Command Ship comes early because a raider without one is grounded — the
/// chain refuses `MsgFleetMove` with "needs an online command struct".
pub(crate) const RAIDER_LOADOUT: &[(&str, &str, &str, usize)] = &[
    ("fleet", "land", "Command Ship", 1),
    ("fleet", "land", "Mobile Artillery", 2),
    // Ahead of the Battleship deliberately: the Battleship is 2 slots of
    // armour-piercing damage, but the Frigate is the ONE hull that unlocks two
    // whole ambits. Being able to reach the target at all precedes hitting it
    // harder — a raider that cannot reach the ambit its target sits in has
    // flown out for nothing.
    // Moved up from 10th 2026-08-18: reaches AIR+SPACE from one space slot, so
    // a raider can answer a Command Ship parked in either. Mobile Artillery
    // and the Battleship already cover water+land, so this single hull is what
    // completes all four — and a raider that cannot reach the ambit its target
    // sits in has flown out for nothing.
    ("fleet", "space", "Frigate", 1),
    // The Frigate above buys AIR but not SPACE — it STANDS in space, so a
    // space target is a same-ambit shot for it and the suicidal gate refuses
    // that. This reaches space from an AIR slot, which is what actually closes
    // the last ambit. Kept ahead of the rest of the filler for that reason.
    ("fleet", "air", "High Altitude Interceptor", 1),
    ("fleet", "space", "Battleship", 2),
    ("planet", "land", "Ore Refinery", 1),
    // The Tank was a dead letter before (Mobile Artillery filled all four land
    // slots first): now capped at 2 MA so the raider carries a same-ambit
    // armoured BLOCKER for its own Command Ship. Measured 2026-08-13: our
    // raider's Tank blocker absorbed three counter-immune Mobile Artillery
    // shots aimed at the Command Ship before falling — blocking is the only
    // defense counter-immunity cannot bypass.
    // ONE, not two: land holds 4 and the Command Ship plus 2 Mobile Artillery
    // already claim 3, so a `2` here was a slot that never existed.
    ("fleet", "land", "Tank", 1),
    ("fleet", "water", "Cruiser", 2),
    ("fleet", "air", "Stealth Bomber", 1),
    ("fleet", "space", "Starfighter", 1),
    ("fleet", "water", "Destroyer", 1),
    ("fleet", "water", "Submersible", 1),
    ("fleet", "air", "Pursuit Fighter", 2),
    // A raid dispatch opens the raider's own home for the whole trip; shield
    // contributors lengthen the proof anyone grinds against it meanwhile.
    ("planet", "space", "Orbital Shield Generator", 2),
];

/// Production-first loadout for PRODUCTIVE players: extractor + refinery (the
/// alpha pipeline) + a command ship (raid gate) + light defense. The 1-per-player
/// types build only if absent (see ONE_PER_PLAYER); the rest fill by slot count.
pub(crate) const PRODUCTIVE_LOADOUT: &[(&str, &str, &str, usize)] = &[
    ("planet", "land", "Ore Extractor", 1),
    ("planet", "land", "Ore Refinery", 1),
    ("fleet", "land", "Command Ship", 1),
    ("planet", "space", "Orbital Shield Generator", 3),
    ("planet", "space", "Jamming Satellite", 1),
    // Coverage order, same rationale as LOADOUT: a Command Ship can sit in any
    // of the four ambits, and a hull that only reaches its OWN ambit can never
    // offer a shot auto_response will take. Counter-immune decapitation first
    // (killing the raider's Command Ship ends a raid 17/17, and Mobile
    // Artillery does it with zero attrition), then the one hull that covers
    // the two hard ambits at once.
    ("fleet", "land", "Mobile Artillery", 1),
    // Reaches AIR+SPACE from a space slot. Added 2026-08-18: without it a
    // productive player was BLIND IN AIR outright — nothing in this list
    // reached air cross-ambit, so a raider parking a Command Ship there was
    // untouchable. Fits the one free space slot; nothing was displaced.
    ("fleet", "space", "Frigate", 1),
    // Same reasoning as LOADOUT: one armour-piercing hull that can answer a
    // land-based raider before the cheaper filler.
    // Closes SPACE. The Frigate above stands IN space, so a space target is a
    // same-ambit shot for it; this reaches space from an AIR slot.
    ("fleet", "air", "High Altitude Interceptor", 1),
    ("fleet", "space", "Battleship", 2),
    ("fleet", "water", "Cruiser", 1),
    // Same-ambit-only: blockers and bulk, never an answer. Last.
    ("fleet", "land", "Tank", 2),
    ("fleet", "space", "Starfighter", 1),
    // Workers hold the ore pile between sweeps; bunkers block the refinery and
    // add +50 shield each (a longer raid proof for the attacker).
    ("planet", "land", "Ore Bunker", 2),
];

/// Struct types limited to one per player (buildLimit 1) — a loadout entry for
/// one of these is skipped when the player already has it, instead of trying
/// (and having the chain reject) a duplicate.
pub(crate) const ONE_PER_PLAYER: &[&str] = &[
    "Ore Extractor",
    "Ore Refinery",
    "Command Ship",
    "Field Generator",
    "Planetary Defense Cannon",
    // buildLimit 1 on the chain type table (verified 2026-08-13); it was
    // missing here AND from game_state::is_limited_type.
    "Jamming Satellite",
];

/// The chain OVERLOADS one error string — `cannot handle new load requirements
/// (required: X, available: Y)` — for two gates, told apart by magnitude: tiny
/// equal integers = the per-player build-COUNT cap (we already own this
/// 1-per-player struct); large values = a real milliwatt power shortage. Returns
/// true only for the COUNT-cap variant, so the caller can treat the type as
/// already-present and advance instead of backing the whole player off. We
/// pre-gate power before initiating (see `available <= draw`), so a load error
/// reaching us is almost always the count cap — but we still check the numbers
/// so a power reject that slips through (e.g. when conn_cap is unknown) is NOT
/// mistaken for a count cap. See the `build_load_error_is_count_cap` notes.
fn is_count_cap_reject(err: &str) -> bool {
    if !err.contains("cannot handle new load requirements") {
        return false;
    }
    // The trailing "(required: X, available: Y)" are the last two integers in the
    // string (earlier digits are the message index and the player id). Count cap
    // when both are small; a power shortage reports milliwatt magnitudes.
    let nums: Vec<u64> = err
        .split(|c: char| !c.is_ascii_digit())
        .filter_map(|s| s.parse::<u64>().ok())
        .collect();
    match nums.as_slice() {
        [.., required, available] => *required < 1000 && *available < 1000,
        _ => false,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AutoBuildConfig {
    /// Master on/off. Off by default — it auto-signs build txs.
    pub enabled: bool,
    /// Complete a building struct once its build difficulty is ≤ this. Lower =
    /// more patient (waits for the proof to decay cheaper); default 4 lets one
    /// GPU complete builds for a much larger vplayer fleet.
    pub complete_difficulty: u64,
    /// Min seconds between scans. Charge regenerates ~1/block (~6s), so a build
    /// becomes affordable again ~48s after the last; 120s leaves comfortable margin.
    pub interval_secs: u64,
    /// Also fill the primary player's slots (default just the vplayers).
    pub include_primary: bool,
}

impl Default for AutoBuildConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            complete_difficulty: 4,
            interval_secs: 120,
            include_primary: false,
        }
    }
}

static CONFIG: LazyLock<RwLock<AutoBuildConfig>> = LazyLock::new(|| RwLock::new(load()));
static LAST_SCAN: LazyLock<Mutex<f64>> = LazyLock::new(|| Mutex::new(0.0));
static RUNNING: AtomicBool = AtomicBool::new(false);
/// Struct ids confirmed built — never re-read their entity again (steady-state
/// completion reads → ~0 once the fleet is built out).
static BUILT_CACHE: LazyLock<Mutex<HashSet<String>>> = LazyLock::new(|| Mutex::new(HashSet::new()));

/// Thrash guard: player_id -> don't attempt another INITIATE before this ms
/// epoch. Set when the chain deterministically rejects a build (slot occupied,
/// load requirements, …) — state we mis-modeled won't change in 120s, so
/// retrying every scan just burns cycles and floods the ledger (the failure
/// mode structs_system caught live: 3.6k identical rejects/hour). The next
/// attempt after the backoff re-derives everything from fresh chain state.
static INITIATE_BACKOFF: LazyLock<Mutex<HashMap<String, f64>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

// ── Survives a restart ──────────────────────────────────────────────────────
// The set of structs confirmed built is what keeps steady-state completion
// reads at ~0; a restart used to re-read every one. The initiate backoffs
// come back too, so a deterministic rejection is not retried the instant the
// app relaunches.
const BUILD_CACHE: &str = "auto_build_memory";
static RESTORED: std::sync::OnceLock<()> = std::sync::OnceLock::new();

#[derive(Default, serde::Serialize, serde::Deserialize)]
#[serde(default)]
struct BuildMemory {
    built: HashSet<String>,
    backoff: HashMap<String, f64>,
}

fn ensure_restored() {
    RESTORED.get_or_init(|| {
        let Some(m) = crate::mcp::cache_store::load::<BuildMemory>(BUILD_CACHE) else { return };
        if let Ok(mut b) = BUILT_CACHE.lock() {
            b.extend(m.built);
        }
        if let Ok(mut bo) = INITIATE_BACKOFF.lock() {
            for (k, v) in m.backoff {
                bo.entry(k).or_insert(v);
            }
        }
    });
}

fn persist_memory() {
    // The set only ever grew: a struct destroyed or pruned stayed "built"
    // here forever (and on disk). The trusted snapshot is the existence test.
    if crate::mcp::perception::trusted() {
        let gone: Vec<String> = BUILT_CACHE
            .lock()
            .map(|b| {
                crate::mcp::perception::with_snapshot(|s| {
                    b.iter()
                        .filter(|id| !s.struct_exists(id) || s.struct_status(id) & crate::mcp::perception::status::DESTROYED != 0)
                        .cloned()
                        .collect()
                })
                .unwrap_or_default()
            })
            .unwrap_or_default();
        if !gone.is_empty() {
            if let Ok(mut b) = BUILT_CACHE.lock() {
                for id in &gone {
                    b.remove(id);
                }
            }
        }
    }
    let m = BuildMemory {
        built: BUILT_CACHE.lock().map(|b| b.clone()).unwrap_or_default(),
        backoff: INITIATE_BACKOFF.lock().map(|b| b.clone()).unwrap_or_default(),
    };
    crate::mcp::cache_store::save_in_background(BUILD_CACHE, m);
}
/// How long a player sits out after a deterministic initiate rejection.
const INITIATE_BACKOFF_MS: f64 = 30.0 * 60_000.0;
/// `{player}|{type}` the chain refuses to start.
static TYPE_BACKOFF: LazyLock<crate::mcp::loop_util::Backoff> =
    LazyLock::new(|| crate::mcp::loop_util::Backoff::new(INITIATE_BACKOFF_MS, 4.0 * 3_600_000.0));

fn load() -> AutoBuildConfig {
    crate::mcp::config_store::load_config(FILENAME)
}
pub fn get() -> AutoBuildConfig {
    CONFIG.read().map(|c| c.clone()).unwrap_or_default()
}
pub fn set(cfg: AutoBuildConfig) {
    if let Ok(mut c) = CONFIG.write() {
        *c = cfg.clone();
    }
    crate::mcp::config_store::save_config(FILENAME, &cfg);
}

/// Run generation: bumped by every watchdog reset. A scan captures the value
/// at start; if it changed by the time the scan finishes, the scan was
/// invalidated (a newer scan may already own RUNNING) and its epilogue must
/// not clear the guard or report liveness — otherwise a slow-but-alive scan
/// that survives a reset would unlock a THIRD concurrent scan and corrupt the
/// watchdog's picture, exactly when the node is already struggling.
/// A slot this player has taken that the snapshot does not show yet.
#[derive(Clone, Debug, PartialEq)]
pub struct Claim {
    pub target: String,
    pub ambit: String,
    pub slot: u64,
    /// The type our accepted initiate put there; `None` when only a live read
    /// said the slot is occupied.
    pub type_name: Option<String>,
    pub at_ms: f64,
}

/// Slots claimed per player. An accepted initiate is in a block a few
/// seconds later, but the snapshot only learns of the new struct from a
/// frame or the next refresh; until then every scan re-picked the same slot
/// and paid a live read to be told no (9,164 times in 30 min on
/// 2026-11-08, every one a slot our own build had filled).
static CLAIMS: LazyLock<Mutex<HashMap<String, Vec<Claim>>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
/// A claim outlives at least one snapshot refresh, then the snapshot rules.
const CLAIM_TTL_MS: f64 = 15.0 * 60_000.0;

fn claim(pid: &str, target: &str, ambit: &str, slot: u64, type_name: Option<&str>) {
    CLAIMS.lock().unwrap().entry(pid.to_string()).or_default().push(Claim {
        target: target.to_string(),
        ambit: ambit.to_string(),
        slot,
        type_name: type_name.map(String::from),
        at_ms: now_millis(),
    });
}

/// Fold a player's live claims into the scan's view, dropping any the
/// snapshot already shows (a struct is in that slot) or that have expired.
pub fn apply_claims(
    claims: &mut Vec<Claim>,
    now_ms: f64,
    occ: &mut HashMap<(String, String), HashSet<u64>>,
    have: &mut HashMap<(String, String, String), usize>,
    present: &mut HashSet<String>,
) {
    claims.retain(|c| {
        let key = (c.target.clone(), c.ambit.clone());
        if now_ms - c.at_ms > CLAIM_TTL_MS {
            return false;
        }
        if occ.get(&key).is_some_and(|o| o.contains(&c.slot)) {
            // The snapshot shows the slot taken, but a slot filled from a live
            // read carries its id, not its type. Until the claim expires its
            // type stays present: dropping it here made a player whose new
            // extractor was only an id in slot 0 build a second one in slot 2,
            // and the chain refused it at the one-per-player cap (2,129 such
            // refusals on 2026-12-05).
            return match &c.type_name {
                Some(t) => {
                    present.insert(t.clone());
                    true
                }
                None => false,
            };
        }
        occ.entry(key).or_default().insert(c.slot);
        if let Some(t) = &c.type_name {
            *have.entry((c.target.clone(), c.ambit.clone(), t.clone())).or_insert(0) += 1;
            present.insert(t.clone());
        }
        true
    });
}

static RUN_GEN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// Watchdog remediation: invalidate the wedged scan and clear the
/// single-flight guard so the next tick can scan again.
pub fn force_reset_running() {
    RUN_GEN.fetch_add(1, Ordering::SeqCst);
    RUNNING.store(false, Ordering::SeqCst);
}

/// What the chain holds in a fleet's Command Ship place.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum CommandPlace {
    /// Empty: a rebuild is taken.
    Free,
    /// A destroyed ship is still registered. The chain sweeps it 5 blocks
    /// after its death (`StructSweepDelay`) and refuses a rebuild until then.
    Sweeping,
    /// A living ship, or one being built.
    Taken,
}

/// How many blocks a rebuild waits for the sweep before it leaves the player
/// to the next incident or the roster walk.
const SWEEP_WAIT_BLOCKS: u32 = 10;

/// Pure: the place, from the chain's fleet and the ship it names. A fleet that
/// could not be read is `Free`: the chain judges the act itself.
fn command_place(fleet: &Result<Value, String>, ship: Option<&Result<Value, String>>) -> CommandPlace {
    if named_command_ship(fleet).is_none() {
        return CommandPlace::Free;
    }
    match ship {
        Some(Ok(e)) if parse_bool(e.pointer("/structAttributes/isDestroyed")) => CommandPlace::Sweeping,
        Some(Err(e)) if crate::mcp::cosmos_client::is_absent_object(e) => CommandPlace::Sweeping,
        _ => CommandPlace::Taken,
    }
}

/// The Command Ship the chain's fleet names, if any.
fn named_command_ship(fleet: &Result<Value, String>) -> Option<crate::mcp::types::StructId> {
    let id = fleet.as_ref().ok()?.pointer("/Fleet/commandStruct")?.as_str()?;
    crate::mcp::types::StructId::parse(id).ok()
}

async fn command_place_live(client: &CosmosClient, fleet: &str) -> CommandPlace {
    let f = client.query_entity("fleet", fleet).await;
    let ship = match named_command_ship(&f) {
        Some(id) => Some(client.query_entity("struct", id.as_str()).await),
        None => None,
    };
    command_place(&f, ship.as_ref())
}

/// Players whose rebuild is under way here, so a raid worked every few seconds
/// starts one and not one per scan.
static REBUILDING: LazyLock<Mutex<HashSet<String>>> = LazyLock::new(|| Mutex::new(HashSet::new()));

struct Rebuilding(String);
impl Rebuilding {
    fn start(pid: &str) -> Option<Self> {
        REBUILDING.lock().ok()?.insert(pid.to_string()).then(|| Self(pid.to_string()))
    }
}
impl Drop for Rebuilding {
    fn drop(&mut self) {
        if let Ok(mut s) = REBUILDING.lock() {
            s.remove(&self.0);
        }
    }
}

/// Rebuild a player's Command Ship the moment it is known dead — callable from
/// ANY loop, not just this one's roster walk.
///
/// The in-scan command-first gate above does the same thing, but it only runs
/// when the sweep REACHES the player: on 2026-08-20, 1-1040 lost its Command
/// Ship to a raid at 19:49 and sat instantly-raidable for 50+ minutes because
/// the walk was still in the 1-2xx range. A Command Ship death is an EVENT,
/// and the answer to an event cannot be "wait for the tour to come around".
/// auto_response calls this the moment it works an incident whose defender
/// has no living command struct.
///
/// Idempotent by the chain's own registration: an initiate registers in
/// `commandStruct` immediately (verified live on 1-396), so a fleet whose
/// commandStruct exists and is not destroyed — built OR mid-build — is left
/// alone. Insufficient charge just after a fight is expected: the reject is
/// ledgered and the next incident (or the roster walk) retries.
pub(crate) async fn ensure_command_ship(
    app: &tauri::AppHandle,
    client: &crate::mcp::cosmos_client::CosmosClient,
    pid: &crate::mcp::types::PlayerId,
    index: u32,
) -> Option<String> {
    // The rebuild is the Rebuild losses Order's act (r24 B3): its switch
    // gates it, whoever asks.
    if !crate::mcp::order_book::rebuild_losses_on() || crate::mcp::order_players::off("rebuild_losses", pid.as_str()) {
        return None;
    }
    // A player's fleet shares its index (fleet 9-N belongs to player 1-N).
    let fleet = crate::mcp::types::FleetId::from_index(pid.index());
    let fleet_id = fleet.to_string();
    let cmd = crate::mcp::verify::fleet_command_struct(client, &fleet).await.ok()?;
    if let Some(cmd) = cmd {
        let alive = crate::mcp::verify::struct_state(client, &cmd)
            .await
            .map(|s| !s.destroyed)
            // Gone from the chain is dead. Unreadable = assume alive; the walk re-checks.
            .unwrap_or_else(|e| !crate::mcp::cosmos_client::is_absent_object(&e));
        if alive {
            return None;
        }
    }
    let type_id = {
        let gs = crate::game_state::GAME_STATE.read().ok()?;
        gs.struct_types
            .values()
            .find(|t| t.name.eq_ignore_ascii_case("Command Ship"))?
            .id
    };
    let _one = Rebuilding::start(pid.as_str())?;
    // The dead ship keeps its place for a few blocks. An initiate sent inside
    // them was refused, and the next try came 5 minutes later (seen
    // 2026-12-25): wait them out, then sign.
    let mut waited = 0;
    loop {
        match command_place_live(client, &fleet_id).await {
            CommandPlace::Free => break,
            CommandPlace::Taken => return None,
            CommandPlace::Sweeping if waited >= SWEEP_WAIT_BLOCKS => return None,
            CommandPlace::Sweeping => {
                waited += 1;
                tokio::time::sleep(std::time::Duration::from_millis(crate::chain_clock::block_ms() as u64)).await;
            }
        }
    }
    // Prefer a genuinely free fleet slot; the initiate names one but does not
    // consume it (verified live on 1-280), so a full fleet still rebuilds.
    // Source-switched (mcp/verify.rs); a failed read just names slot 0.
    let (amb, slot) = crate::mcp::verify::first_free_slot(client, &fleet.object_id(), &["land", "water", "air", "space"])
        .await
        .ok()
        .flatten()
        .unwrap_or(("land".to_string(), 0));
    let amb = amb.as_str();
    let payload = serde_json::json!({
        "playerId": pid,
        "structTypeId": type_id,
        "operatingAmbit": ambit_to_enum(amb),
        "slot": slot,
    });
    match crate::mcp::tx_retry::sign_with_retry(
        app,
        index,
        "/structs.structs.MsgStructBuildInitiate",
        payload,
        rebuild_context(pid),
    )
    .await
    {
        Ok(_) => {
            crate::mcp::telemetry::tlog(
                "auto_build",
                crate::mcp::telemetry::Sev::Notice,
                format!("{pid}: Command Ship destroyed — rebuild initiated ({amb} slot {slot})"),
            );
            crate::mcp::feed::report(rebuild_line(pid.as_str(), amb, slot));
            Some(format!("rebuild initiated ({amb} slot {slot})"))
        }
        Err(e) => {
            crate::mcp::telemetry::tlog(
                "auto_build",
                crate::mcp::telemetry::Sev::Warn,
                format!("{pid}: immediate Command Ship rebuild failed ({e}) — the roster walk retries"),
            );
            None
        }
    }
}

/// The context a Command Ship rebuild signs under, wherever it starts (the
/// roster walk or Response's triage): `cmd_rebuild:‹player›`, which
/// `feed::order_of` files under Rebuild losses, so holding Build never holds
/// it and holding Rebuild losses does (r24 B3).
pub(crate) fn rebuild_context(pid: &crate::mcp::types::PlayerId) -> crate::mcp::types::Context {
    crate::mcp::types::Context::player_action("cmd_rebuild", pid)
}

/// Rebuild losses' report: `rebuild started · 1-4302's Command Ship · fleet
/// land slot 0`, on the player whose ship it is.
pub(crate) fn rebuild_line(pid: &str, amb: &str, slot: impl std::fmt::Display) -> crate::mcp::feed::FeedLine {
    crate::mcp::feed::FeedLine::order("Rebuild losses", format!("rebuild started \u{b7} {pid}'s Command Ship \u{b7} fleet {amb} slot {slot}"))
        .about(crate::mcp::feed::Ref::player(pid))
        .sev(crate::mcp::feed::Severity::Notice)
}

/// Is this player's fleet away from home (status not `onStation`, or out on
/// one of our raids)? From the snapshot and the raid loop's own record; an
/// unread fleet is not called away. Read-only.
fn fleet_away(pid: &str) -> bool {
    let Ok(p) = crate::mcp::types::PlayerId::parse(pid) else { return false };
    let fid = crate::mcp::types::FleetId::from_index(p.index()).to_string();
    let snap = crate::mcp::perception::with_snapshot(|s| s.fleets.get(&fid).map(fleet_is_away)).flatten();
    snap.unwrap_or(false)
        || crate::mcp::auto_raid::active_expeditions().iter().any(|e| e.raider_player == pid && e.returning.is_none())
}

/// A fleet row (snapshot or chain shape) that is not on station. Pure; a row
/// that names no status is not called away.
fn fleet_is_away(f: &Value) -> bool {
    let row = f.get("Fleet").unwrap_or(f);
    match row.get("status").and_then(|x| x.as_str()) {
        Some(st) => st != "onStation",
        None => false,
    }
}

fn ambit_to_enum(a: &str) -> i64 {
    match a {
        "water" => 1,
        "land" => 2,
        "air" => 3,
        "space" => 4,
        "local" => 5,
        _ => 0,
    }
}

use crate::mcp::loop_util::{parse_bool, parse_f64, read_u64_field};

/// Lowest free slot index in 0..SLOTS_PER_AMBIT not present in `occupied`.
fn first_free(occupied: &HashSet<u64>) -> Option<u64> {
    (0..SLOTS_PER_AMBIT as u64).find(|i| !occupied.contains(i))
}

/// One loadout entry that could be built right now.
/// Pre-sign chain check for a build initiate that was DECIDED from the
/// perception snapshot. One player read (charge + location ids) and, when
/// the build consumes a slot, one location read (is that slot still empty?).
/// Two reads per ACTION, replacing the one-per-struct-per-scan fan-out.
/// Anything but `Verified` means do not sign (logged as perception drift, or
/// a read failed — never sign blind). `NoCharge` / `ReadFailed` are about the
/// PLAYER, so the caller stops trying other loadout entries for this scan;
/// `SlotTaken` is about one entry, so the caller moves to the next. (Before
/// this distinction a player with no charge was re-read once per ripe entry —
/// five identical drift lines 20 ms apart in the log.) The Command Ship
/// passes `require_free_slot = false`: its initiate does not consume the slot
/// it names (verified live, 1-280).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum InitiateCheck {
    Verified,
    NoCharge,
    SlotTaken,
    ReadFailed,
}

async fn initiate_verified_on_chain(
    client: &CosmosClient,
    pid: &crate::mcp::types::PlayerId,
    target: &str,
    ambit: &str,
    slot: u64,
    require_free_slot: bool,
    current_block: u64,
) -> InitiateCheck {
    // Source-switched reads (mcp/verify.rs): Guild API by default, LCD on
    // failover or when `verify_source` says so.
    let Ok(charge) = crate::mcp::verify::player_charge(client, pid, crate::mcp::types::Block::new(current_block)).await else {
        return InitiateCheck::ReadFailed;
    };
    let need = build_charge();
    if !charge.covers(need) {
        crate::mcp::telemetry::tlog(
            "auto_build",
            crate::mcp::telemetry::Sev::Notice,
            format!("perception drift: {pid} charge {charge} < {need} on chain — initiate skipped"),
        );
        return InitiateCheck::NoCharge;
    }
    if !require_free_slot {
        return InitiateCheck::Verified;
    }
    let Some(kind) = crate::mcp::types::LocationKind::parse(target) else { return InitiateCheck::ReadFailed };
    let Ok(Some(loc)) = crate::mcp::verify::player_location(client, pid, kind).await else { return InitiateCheck::ReadFailed };
    // LIVE, not snapshot: a slot the snapshot still shows free (its frame
    // lost) is a rejected initiate and a 30-minute back-off. 35 in one hour.
    let Ok(occupied) = crate::mcp::verify::slot_occupied_live(client, &loc, ambit, slot).await else {
        return InitiateCheck::ReadFailed;
    };
    if occupied {
        crate::mcp::telemetry::tlog(
            "auto_build",
            crate::mcp::telemetry::Sev::Notice,
            format!("perception drift: {pid} {target} {ambit} slot {slot} occupied on chain — initiate skipped"),
        );
        return InitiateCheck::SlotTaken;
    }
    InitiateCheck::Verified
}

/// Every struct id in a planet/fleet row's slot arrays (and a fleet's
/// Command Ship), in slot order. Pure.
fn slot_ids(row: &Value) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for amb in ["land", "water", "air", "space"] {
        for v in row.get(amb).and_then(|a| a.as_array()).into_iter().flatten() {
            if let Some(id) = v.as_str().filter(|x| !x.is_empty()) {
                out.push(id.to_string());
            }
        }
    }
    if let Some(c) = row.get("commandStruct").and_then(|c| c.as_str()).filter(|c| !c.is_empty()) {
        if !out.iter().any(|x| x == c) {
            out.push(c.to_string());
        }
    }
    out
}

/// Before initiating a one-per-player type: does the player already have
/// one at this location, LIVE? The decision came from the snapshot, and the
/// snapshot can hold a new struct as a bare id in its slot (filled by a live
/// slot read) with no row to say what it is. One LCD read of the location,
/// then a struct read only for ids the snapshot has no type for (usually
/// none or one). A read that fails answers `Err` (do not sign blind).
async fn already_has_live(client: &CosmosClient, pid: &crate::mcp::types::PlayerId, target: &str, type_name: &str) -> Result<bool, String> {
    let kind = crate::mcp::types::LocationKind::parse(target).ok_or_else(|| format!("{target} is not a location"))?;
    let Some(loc) = crate::mcp::verify::player_location(client, pid, kind).await? else { return Ok(false) };
    let want = {
        let gs = crate::game_state::GAME_STATE.read().unwrap();
        gs.struct_types.values().find(|t| t.name.eq_ignore_ascii_case(type_name)).map(|t| t.id.to_string())
    };
    let Some(want) = want else { return Ok(false) };
    let entity = client.query_entity(kind.as_str(), &loc.to_string()).await?;
    let row = entity.get(kind.lcd_wrapper()).ok_or_else(|| format!("{loc}: no {}", kind.lcd_wrapper()))?;
    for sid in slot_ids(row) {
        let known = crate::mcp::perception::with_snapshot(|sn| sn.struct_row(&sid).map(|r| r.type_id.clone())).flatten();
        let tid = match known {
            Some(t) => t,
            None => match client.query_entity("struct", &sid).await {
                Ok(e) if crate::mcp::loop_util::standing_of(&e) => e
                    .get("Struct")
                    .and_then(|x| x.get("type"))
                    .map(|t| match t {
                        Value::Number(n) => n.to_string(),
                        Value::String(v) => v.clone(),
                        _ => String::new(),
                    })
                    .unwrap_or_default(),
                Ok(_) => continue,
                Err(e) if crate::mcp::cosmos_client::is_absent_object(&e) => continue,
                Err(e) => return Err(e),
            },
        };
        if tid == want {
            return Ok(true);
        }
    }
    Ok(false)
}

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct RipeEntry {
    /// Position in the loadout — lower is higher priority.
    pub idx: usize,
    pub target: String,
    pub ambit: String,
    pub type_name: String,
    pub slot: u64,
}

/// Every loadout entry that is buildable for this player right now, in loadout
/// order.
///
/// Extracted from the scan loop so PRODUCTION AND TESTS SHARE ONE WALK. The
/// tests previously drove a private reimplementation of this logic, which meant
/// that once selection became stochastic they would have kept passing while
/// asserting nothing true about the running system — the worst kind of test.
///
/// Pure: every input is passed in. `buildable` answers "is this type known to
/// the catalog and affordable on the current power budget", which is the only
/// part that needs `GAME_STATE`.
pub fn ripe_entries(
    loadout: &[crate::mcp::profile::LoadoutEntry],
    present: &HashSet<String>,
    have: &HashMap<(String, String, String), usize>,
    occ: &HashMap<(String, String), HashSet<u64>>,
    buildable: impl Fn(&str) -> bool,
) -> Vec<RipeEntry> {
    let empty = HashSet::new();
    let mut out = Vec::new();
    for (idx, e) in loadout.iter().enumerate() {
        if ONE_PER_PLAYER.contains(&e.type_name.as_str()) && present.contains(&e.type_name) {
            continue; // already have this 1-per-player struct
        }
        let have_n = have
            .get(&(e.target.clone(), e.ambit.clone(), e.type_name.clone()))
            .copied()
            .unwrap_or(0);
        if have_n >= e.want {
            continue; // this entry's share of the ambit is filled
        }
        let key = (e.target.clone(), e.ambit.clone());
        let occupied = occ.get(&key).unwrap_or(&empty);
        if occupied.len() >= SLOTS_PER_AMBIT {
            continue;
        }
        let Some(slot) = first_free(occupied) else { continue };
        if !buildable(&e.type_name) {
            continue; // unknown type, or would push the player offline
        }
        out.push(RipeEntry {
            idx,
            target: e.target.clone(),
            ambit: e.ambit.clone(),
            type_name: e.type_name.clone(),
            slot,
        });
    }
    out
}

/// Walk a loadout forward `n` builds on an EMPTY player, returning what gets
/// built in order.
///
/// Production code path shared with the editor's preview and with the tests, so
/// "what would this profile build?" is answered by the same walk that actually
/// builds. `buildable` decides whether a type is known/affordable — pass
/// `|_| true` to ask the pure ordering question.
pub fn simulate_builds(
    loadout: &[crate::mcp::profile::LoadoutEntry],
    n: usize,
    t: &crate::mcp::variance::Temperament,
    buildable: impl Fn(&str) -> bool,
) -> Vec<RipeEntry> {
    let mut built: Vec<RipeEntry> = Vec::new();
    let present: HashSet<String> = HashSet::new();
    let mut have: HashMap<(String, String, String), usize> = HashMap::new();
    let mut occ: HashMap<(String, String), HashSet<u64>> = HashMap::new();
    while built.len() < n {
        let ripe = ripe_entries(loadout, &present, &have, &occ, &buildable);
        if ripe.is_empty() {
            break;
        }
        let Some(k) = choose_entry(&ripe, t) else { break };
        let e = ripe[k].clone();
        *have
            .entry((e.target.clone(), e.ambit.clone(), e.type_name.clone()))
            .or_insert(0) += 1;
        occ.entry((e.target.clone(), e.ambit.clone()))
            .or_default()
            .insert(e.slot);
        built.push(e);
    }
    built
}

/// Which ripe entry to build, honouring this player's temperament.
///
/// Scored by negated loadout position, so the deterministic path
/// (`temperature 0`) picks the earliest entry — byte-for-byte the old
/// "first ripe wins" walk. Warmer temperaments wander down the list, which is
/// how a roster stops converging on one composition.
pub fn choose_entry(ripe: &[RipeEntry], t: &crate::mcp::variance::Temperament) -> Option<usize> {
    crate::mcp::variance::pick_now(ripe, |e| -(e.idx as f64), t)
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
    let run = crate::mcp::telemetry::LoopRun::start("auto_build");
    ensure_restored();
    scan(app_handle, &cfg, &run).await;
    persist_memory();
    if RUN_GEN.load(Ordering::SeqCst) != gen {
        // Invalidated by a watchdog reset mid-scan: a newer scan owns the
        // guard now — record the row, touch nothing else.
        run.finish_stale(Some("invalidated by watchdog reset mid-scan".into()));
        return;
    }
    run.finish(Some(format!(
        "eff_conc={}",
        crate::mcp::capacity::reads_fanout()
    )));
    if run.errors.load(std::sync::atomic::Ordering::Relaxed) == 0 {
        crate::mcp::loop_util::report_clean_scan();
    }
    RUNNING.store(false, Ordering::SeqCst);
}

async fn scan(
    app_handle: &tauri::AppHandle,
    cfg: &AutoBuildConfig,
    run: &std::sync::Arc<crate::mcp::telemetry::LoopRun>,
) {
    let registry = match app_handle.try_state::<Arc<TaskRegistry>>() {
        Some(r) => r.inner().clone(),
        None => return,
    };
    let current_block = crate::game_state::GAME_STATE
        .read()
        .map(|g| g.current_block_height)
        .unwrap_or(0);
    if current_block == 0 {
        return;
    }
    let client = CosmosClient::new();

    // Guild substation per-connection capacity = each player's capacitySecondary.
    let conn_cap = {
        let gid = crate::game_state::GAME_STATE.read().ok().and_then(|g| g.guild_id.clone());
        match gid.filter(|s| !s.is_empty()) {
            // Unread is not "no share": zero switches the power gate off, and
            // the whole fleet then signs builds the chain refuses. The last
            // good reading stands in; before there is one, nothing starts.
            Some(g) => {
                static LAST_GOOD: LazyLock<Mutex<HashMap<String, f64>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
                match crate::mcp::guild_power::resolve_guild_power(&client, &g).await {
                    Ok(gp) => {
                        LAST_GOOD.lock().unwrap().insert(g, gp.sub_connection_capacity);
                        Some(gp.sub_connection_capacity)
                    }
                    Err(_) => LAST_GOOD.lock().unwrap().get(&g).copied(),
                }
            }
            None => Some(0.0),
        }
    };

    // (player_id, vplayer index | None for primary, role | None for primary).
    // This walk does two Orders' work, Build and Rebuild losses: only a player
    // who sits both out leaves it.
    let targets: Vec<_> = crate::mcp::virtual_players::collect_targets(cfg.include_primary)
        .into_iter()
        .filter(|(p, _, _)| {
            !(crate::mcp::order_players::off("build", p.as_str()) && crate::mcp::order_players::off("rebuild_losses", p.as_str()))
        })
        .collect();

    // Fan out the per-player body with bounded concurrency so every player is
    // scanned in the same wave (≤ MAX_CONCURRENT_PLAYERS in flight) instead of
    // serially — the serial walk reached the tail cohort minutes late.
    let complete_difficulty = cfg.complete_difficulty;
    let app = app_handle.clone();
    // Scan-level counters → one summary feed entry instead of per-player spam.
    let completes = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let initiates = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let (completes_c, initiates_c) = (completes.clone(), initiates.clone());
    let run_c = run.clone();
    // Keep the shared perception snapshot current (no-op if fresh or already
    // refreshing); the scan below reads from it when fresh, the chain otherwise.
    // Structs announced since the last refresh get their one entity read here.
    crate::mcp::perception::maybe_refresh(&client);
    // Never fan out to the chain just because the launch refresh has not
    // landed yet (that was ~59k LCD requests per launch): wait for it.
    crate::mcp::loop_util::ensure_perception(&client, "auto_build", 120_000.0).await;
    crate::mcp::perception::resolve_pending(&client, 50).await;
    // Which builds to complete, from one mirror forecast over the team.
    let owners: Vec<String> = targets.iter().map(|(p, _, _)| p.as_str().to_string()).collect();
    let opts = crate::mirror::forecast::Options { target: complete_difficulty, within: None, project: false, verify: false };
    let (plan, tip) = match crate::mirror::forecast_now(None, Some(&owners), &opts).await {
        Some(now) => (build_plan(&now.forecasts), now.tip),
        None => (Default::default(), current_block),
    };
    // Prove only picks this scan can actually start — not one already
    // hashing or already known built (each skipped below anyway) — and, behind
    // an unbroken GRASS stream, only one in PROOF_SAMPLE_EVERY of those (see
    // verify::proof_sampling_allowed); the rest hash on the snapshot's word.
    let sampling = crate::mcp::verify::proof_sampling_allowed();
    let mut trusted: HashSet<String> = HashSet::new();
    let facts: Vec<crate::mirror::verify::Fact> = plan
        .values()
        .flatten()
        .filter(|p| {
            if BUILT_CACHE.lock().unwrap().contains(&p.struct_id) {
                return false;
            }
            let busy = registry
                .tasks
                .get(&p.struct_id)
                .is_some_and(|t| matches!(t.snapshot().status.as_str(), "running" | "waiting" | "starting"));
            // A completion signed in the last two minutes: the snapshot may
            // not show it built yet, and a second proof would be refused.
            if busy || crate::hasher::completion_in_flight(&p.struct_id) == Some(p.anchor) {
                return false;
            }
            if sampling && !crate::mcp::verify::take_proof_sample() {
                trusted.insert(p.struct_id.clone());
                return false;
            }
            true
        })
        .flat_map(|p| {
            use crate::mirror::verify::{Fact, Store};
            [
                Fact { store: Store::Struct, attribute: "status", object: p.struct_id.clone() },
                Fact { store: Store::Struct, attribute: "blockStartBuild", object: p.struct_id.clone() },
            ]
        })
        .collect();
    let proven = std::sync::Arc::new(crate::mirror::verify::prove_for("auto_build", &facts).await);
    let plan = std::sync::Arc::new(plan);
    let trusted = std::sync::Arc::new(trusted);
    crate::mcp::loop_util::for_each_player_concurrent(
        targets,
        crate::mcp::capacity::reads_fanout(),
        move |(pid, idx_opt, role)| {
            let app = app.clone();
            let client = client.clone();
            let registry = registry.clone();
            let completes = completes_c.clone();
            let initiates = initiates_c.clone();
            let run = run_c.clone();
            let plan = plan.clone();
            let proven = proven.clone();
            let trusted = trusted.clone();
            async move {
                // Stand down while this player is answering a raid: charge is
                // one action per block and the response needs it. Deferral
                // only — the work happens on the next scan.
                if crate::mcp::combat_lists::is_held_for_combat(pid.as_str()) {
                    return;
                }
                run.players.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                // Resolve THIS player's structs from its planet + fleet slot arrays.
                // The guild struct-LIST endpoints are broken (ignore their filter,
                // return a global page) — using them made auto_build see no structs
                // on the player's own planet and OVER-BUILD duplicates, inflating
                // structsLoad toward a brownout. See loop_util::player_structs.
                //
                // SCAN reads: perception snapshot when fresh, chain otherwise
                // (mcp::perception). Every read before a sign is the chain.
                let (structs, scan_src) = crate::mcp::loop_util::scan_player_structs(&client, pid.as_str()).await;
                let scanned_from_snapshot = scan_src == crate::mcp::loop_util::ReadSource::Snapshot;
                if structs.is_empty() {
                    return;
                }

                // ── 1. Complete ripe builds: the mirror decides. ──
                // A build is hashed only when the forecast is READY: ripe at
                // the execution height under the type's own build range, and
                // power to spare once the build draw is released and the
                // passive draw added (the chain's completion check).
                let no_builds = crate::mcp::order_players::off("build", pid.as_str());
                for pick in plan.get(pid.as_str()).into_iter().flatten() {
                    let sid = pick.struct_id.clone();
                    // Build sits this player out: only a proof the signing
                    // check would still take (its Command Ship's) is worth
                    // the GPU time.
                    if crate::mcp::order_players::off_why(&format!("pow_complete:{sid}:build")).is_some() {
                        continue;
                    }
                    if BUILT_CACHE.lock().unwrap().contains(&sid) {
                        continue;
                    }
                    if let Some(t) = registry.tasks.get(&sid) {
                        if matches!(t.snapshot().status.as_str(), "running" | "waiting" | "starting") {
                            continue;
                        }
                    }
                    if crate::hasher::completion_in_flight(&sid) == Some(pick.anchor) {
                        continue;
                    }
                    // ── CHAIN RE-VERIFY before committing GPU work. ── The
                    // forecast ran on the snapshot; the build clock is the
                    // proof anchor, so read it from the chain once per ISSUED
                    // completion (not once per struct per scan).
                    let anchor = if trusted.contains(&sid) {
                        crate::mcp::verify::note_proof_skipped();
                        pick.anchor
                    } else {
                        use crate::mirror::verify::Store;
                        let Ok(sid_t) = crate::mcp::types::StructId::parse(&sid) else { continue };
                        let proven_status = proven.as_ref().as_ref().and_then(|b| b.get(Store::Struct, "status", &sid));
                        let proven_clock = proven.as_ref().as_ref().and_then(|b| b.get(Store::Struct, "blockStartBuild", &sid));
                        let (built, destroyed) = match proven_status {
                            Some(st) => (st & crate::mcp::perception::status::BUILT != 0, st & crate::mcp::perception::status::DESTROYED != 0),
                            None => {
                                let Ok(live) = crate::mcp::verify::struct_state(&client, &sid_t).await else { continue };
                                (live.built, live.destroyed)
                            }
                        };
                        crate::mcp::verify::note_presign("presign_build_pending", false, built || destroyed);
                        if built || destroyed {
                            BUILT_CACHE.lock().unwrap().insert(sid.clone());
                            continue;
                        }
                        let live_anchor = match proven_clock {
                            Some(c) => crate::mcp::types::Block::new(c),
                            None => {
                                let Ok(a) = crate::mcp::verify::build_anchor(&client, &sid_t).await else { continue };
                                a
                            }
                        };
                        let mut anchor = pick.anchor;
                        crate::mcp::verify::note_presign("presign_build_clock", anchor, live_anchor.get());
                        if live_anchor.get() != anchor {
                            crate::mcp::telemetry::tlog(
                                "auto_build",
                                crate::mcp::telemetry::Sev::Notice,
                                format!("perception drift: {sid} build anchor {anchor} forecast vs {} on chain", live_anchor.get()),
                            );
                            anchor = live_anchor.get();
                            let exec = crate::mirror::rules::earliest_execution(tip);
                            let ripe = anchor != 0
                                && crate::mirror::rules::ready_height(anchor, pick.range, complete_difficulty).is_some_and(|h| h <= exec);
                            if !ripe {
                                continue;
                            }
                        }
                        anchor
                    };
                    if !crate::mcp::loop_util::COMPLETION_BACKOFF.ready(&sid) {
                        continue; // the chain refused this one's completion
                    }
                    // Registered first: a build this old can be solved before
                    // the call below returns.
                    let build = crate::mcp::types::TaskType::Build;
                    if let Some(idx) = idx_opt {
                        crate::hasher::register_vplayer_hash(sid.clone(), idx, build);
                    }
                    let job = crate::hasher::start_job(&app, &registry, &client, build, &sid, Some(complete_difficulty)).await;
                    if let Err(e) = &job {
                        crate::mcp::telemetry::tlog("auto_build", crate::mcp::telemetry::Sev::Debug, format!("complete {sid}: {e}"));
                    }
                    if job.is_ok() {
                        completes.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                        run.actions.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                        crate::mcp::telemetry::tlog(
                            "auto_build",
                            crate::mcp::telemetry::Sev::Info,
                            format!("complete {sid} (anchor {anchor}, range {}, aim {complete_difficulty})", pick.range),
                        );
                    }
                }

                // ── 2. Initiate one build in the next free slot (charge + power gated) ──
                let Some(conn_cap) = conn_cap else { return }; // power unknown
                // Thrash guard: sit out the backoff window after a deterministic
                // chain rejection instead of re-failing every scan.
                if INITIATE_BACKOFF
                    .lock()
                    .unwrap()
                    .get(pid.as_str())
                    .is_some_and(|until| now_millis() < *until)
                {
                    return;
                }
                // Read the player's grid (charge from lastAction, structsLoad, personal cap).
                let player = match crate::mcp::loop_util::scan_entity(&client, "player", pid.as_str()).await {
                    Ok((p, _)) => p,
                    Err(_) => return,
                };
                let ga = player.get("gridAttributes");
                let last_action = read_u64_field(ga, "lastAction");
                // The chain's charge at the height an initiate signed now would
                // execute (mirror::rules), against the catalogue's build
                // charge; the pre-sign gate re-checks the chosen type's own.
                let charge = crate::mirror::rules::charge(crate::mirror::rules::earliest_execution(current_block), last_action);
                if charge < build_charge() {
                    return; // not enough charge to build this scan
                }
                let structs_load = parse_f64(ga.and_then(|x| x.get("structsLoad")));
                let personal_cap = parse_f64(ga.and_then(|x| x.get("capacity")));
                let personal_load = parse_f64(ga.and_then(|x| x.get("load")));
                let total_cap = personal_cap + conn_cap;
                let available = total_cap - structs_load - personal_load;

                // Occupied slots per (location_type, ambit).
                let mut occ: HashMap<(String, String), HashSet<u64>> = HashMap::new();
                for s in &structs {
                    if parse_bool(s.get("is_destroyed")) {
                        continue;
                    }
                    let lt = s.get("location_type").and_then(|x| x.as_str()).unwrap_or("").to_string();
                    let amb = s.get("operating_ambit").and_then(|x| x.as_str()).unwrap_or("").to_string();
                    let slot = s.get("slot").and_then(|x| x.as_u64()).unwrap_or(0);
                    occ.entry((lt, amb)).or_default().insert(slot);
                }

                // The loadout comes from this player's PROFILE. Built-ins are
                // derived from the same const tables the three roles used, so a
                // player with no explicit profile builds exactly what it did
                // before; a player with one builds what its author specified.
                let profile = crate::mcp::profile::for_player(
                    crate::mcp::virtual_players::profile_of(pid.as_str()).as_deref(),
                    role,
                );
                let loadout: &[crate::mcp::profile::LoadoutEntry] = &profile.loadout;
                // Type names the player already has (to skip 1-per-player duplicates).
                // The guild list response can omit `type_name` (occ works off
                // `location_type`, but `type_name` came back absent → `present` was
                // empty → the loop kept trying to rebuild the 1-per-player Ore
                // Extractor, which the chain rejects with "cannot handle new load",
                // and never advanced to the refinery). So fall back to resolving the
                // numeric `type` id through the catalog, which is always present.
                // Resolve a struct's type NAME robustly: `type_name` is EMPTY or
                // ABSENT on some entities (notably the Command Ship, resolved via
                // `commandStruct`), so fall back to the numeric `type` id through
                // the catalog — which is always present. Used for both `present`
                // (1-per-player skip) and the command-built check below. A raw
                // `type_name` read made `cmd_built` never match "Command Ship",
                // so the gate `!cmd_built` returned for EVERY player → auto_build
                // built nothing fleet-wide (workers stranded on empty planets).
                let (present, cmd_built, have): (HashSet<String>, bool, HashMap<(String, String, String), usize>) = {
                    let gs = crate::game_state::GAME_STATE.read().unwrap();
                    let name_of = |s: &Value| -> Option<String> {
                        if let Some(n) = s.get("type_name").and_then(|x| x.as_str()) {
                            if !n.is_empty() {
                                return Some(n.to_string());
                            }
                        }
                        let tid = s.get("type").map(|t| match t {
                            Value::Number(n) => n.to_string(),
                            Value::String(s) => s.clone(),
                            _ => String::new(),
                        })?;
                        gs.struct_types.get(&tid).map(|st| st.name.clone())
                    };
                    let present: HashSet<String> = structs
                        .iter()
                        .filter(|s| !parse_bool(s.get("is_destroyed")))
                        .filter_map(name_of)
                        .collect();
                    let cmd_built = structs.iter().any(|s| {
                        !parse_bool(s.get("is_destroyed"))
                            && parse_bool(s.get("is_built"))
                            && name_of(s).as_deref() == Some("Command Ship")
                    });
                    // Per-(location, ambit, type) counts, so a loadout can hold
                    // a MIX per ambit (want-counts) instead of the first entry
                    // monopolising all four slots.
                    let mut have: HashMap<(String, String, String), usize> = HashMap::new();
                    for s in structs.iter().filter(|s| !parse_bool(s.get("is_destroyed"))) {
                        let Some(name) = name_of(s) else { continue };
                        let lt = s.get("location_type").and_then(|x| x.as_str()).unwrap_or("").to_string();
                        let amb = s.get("operating_ambit").and_then(|x| x.as_str()).unwrap_or("").to_string();
                        *have.entry((lt, amb, name)).or_insert(0) += 1;
                    }
                    (present, cmd_built, have)
                };

                // ── Command-struct-first gate ──
                // Raids target the Command Ship (it's the raid gate), and a fleet
                // with no living command struct can build almost NOTHING: every
                // other fleet deploy rejects with "fleet (9-X) needs a command
                // struct before deploy" and planet builds require the Command Ship
                // online. So when it's been destroyed, rebuilding it is the only
                // useful (or even possible) initiate. Verified live on 1-396: a
                // command-less fleet CAN initiate a replacement (no catch-22) and
                // the new ship registers in `commandStruct` immediately.
                //
                // It also does not occupy a fleet slot — and, verified live on
                // 1-280, the initiate does not even require the slot it names to
                // be FREE. A Command Ship was built into land slot 0 while
                // `5-2421` sat in that slot; the land slots came back unchanged
                // and `commandStruct` was populated.
                //
                // That matters because this used to give up when every fleet slot
                // was occupied, and a player with no Command Ship is INSTANTLY
                // raidable — the loot clock arms the block a raider arrives, with
                // no `initiated` phase to buy time. Four accounts (1-273, 1-275,
                // 1-279, 1-280) were found stuck exactly there, re-logging the
                // same warning every three minutes while sitting wide open. So
                // prefer a genuinely free slot for tidiness, but never refuse to
                // rebuild for want of one.
                let cmd_alive = present.contains("Command Ship");
                if !cmd_alive {
                    // The rebuild is Rebuild losses' act, not Build's (r24
                    // B3): it signs `cmd_rebuild`, and Rebuild losses' switch
                    // gates it (held or off, nothing else is buildable for a
                    // command-less fleet either, so the walk moves on).
                    if !crate::mcp::order_book::rebuild_losses_on() || crate::mcp::order_players::off("rebuild_losses", pid.as_str()) {
                        return;
                    }
                    let (type_id, draw) = {
                        let gs = crate::game_state::GAME_STATE.read().unwrap();
                        match gs.struct_types.values().find(|t| t.name.eq_ignore_ascii_case("Command Ship")) {
                            Some(t) => (t.id, t.passive_draw.unwrap_or(0.0)),
                            None => return,
                        }
                    };
                    if conn_cap > 0.0 && available <= draw {
                        return; // no headroom even for the CMD ship — wait for power
                    }
                    let (amb, slot) = ["land", "water", "air", "space"]
                        .iter()
                        .find_map(|amb| {
                            let key = ("fleet".to_string(), amb.to_string());
                            let used = occ.get(&key).cloned().unwrap_or_default();
                            if used.len() >= SLOTS_PER_AMBIT {
                                return None;
                            }
                            first_free(&used).map(|slot| (*amb, slot))
                        })
                        // Fleet full: name a valid slot anyway. The Command Ship
                        // does not consume it, and being command-less is far more
                        // dangerous than an untidy slot number.
                        .unwrap_or(("land", 0));
                    let Some(idx) = idx_opt else { return };
                    // Chain re-verify (charge only — the Command Ship needs no free slot).
                    if scanned_from_snapshot
                        && initiate_verified_on_chain(&client, &pid, "fleet", amb, slot, false, current_block).await
                            != InitiateCheck::Verified
                    {
                        return;
                    }
                    // The dead ship still holds its place: the rebuild waits
                    // those blocks out on its own, not the whole walk.
                    let fleet = crate::mcp::types::FleetId::from_index(pid.index()).to_string();
                    match command_place_live(&client, &fleet).await {
                        CommandPlace::Free => {}
                        CommandPlace::Taken => return,
                        CommandPlace::Sweeping => {
                            let (app, pid) = (app.clone(), pid.clone());
                            tauri::async_runtime::spawn(async move {
                                ensure_command_ship(&app, &CosmosClient::new(), &pid, idx).await;
                            });
                            return;
                        }
                    }
                    let payload = json!({
                        "playerId": pid,
                        "structTypeId": type_id,
                        "operatingAmbit": ambit_to_enum(amb),
                        "slot": slot,
                    });
                    let res = crate::mcp::tx_retry::sign_with_retry(
                        &app,
                        idx,
                        "/structs.structs.MsgStructBuildInitiate",
                        payload,
                        rebuild_context(&pid),
                    )
                    .await;
                    match res {
                        Ok(_) => {
                            initiates.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                            run.actions.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                            // The player's composition just changed; drop the
                            // shared cache so strike planning sees the new hull.
                            crate::mcp::loop_util::invalidate_player_structs(pid.as_str());
                            crate::mcp::telemetry::tlog(
                                "auto_build",
                                crate::mcp::telemetry::Sev::Notice,
                                format!("rebuilding LOST Command Ship for {pid} (fleet {} slot {})", amb, slot),
                            );
                            crate::mcp::feed::report(rebuild_line(pid.as_str(), amb, slot));
                        }
                        Err(e) if is_count_cap_reject(&e) => {
                            // We actually do have one (stale read) — benign; no backoff.
                        }
                        // A charge lost to a same-block race (a completion the hasher signed a
                        // moment earlier) is a DEFER like a skip, not a 30-minute back-off:
                        // the charge is back next block and nothing about the plan was wrong.
                        Err(e) if crate::mcp::tx_retry::was_skipped(&e) || e.contains("already discharged") => {
                            // Charge was spent by a sibling loop while this sat in
                            // the gate: nothing hit the chain, nothing to back off.
                            crate::mcp::telemetry::tlog(
                                "auto_build",
                                crate::mcp::telemetry::Sev::Notice,
                                format!("initiate for {pid} deferred to the next scan: {e}"),
                            );
                            return; // the CMD ship is the only thing buildable this scan
                        }
                        Err(e) => {
                            run.errors.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                            // Only a verdict is worth half an hour: a signing
                            // outage used to bench every player it touched.
                            if !crate::mcp::tx_retry::worth_retrying_soon(&e) {
                                let until = now_millis() + INITIATE_BACKOFF_MS;
                                INITIATE_BACKOFF.lock().unwrap().insert(pid.to_string(), until);
                            }
                            crate::mcp::telemetry::tlog(
                                "auto_build",
                                crate::mcp::telemetry::Sev::Warn,
                                format!("Command Ship rebuild failed for {pid} (backing off): {e}"),
                            );
                        }
                    }
                    return; // the CMD ship is the only thing buildable this scan
                }
                if no_builds {
                    return;
                }
                if !cmd_built {
                    // Replacement CMD is still under construction — every other
                    // initiate would still be rejected, so wait; the completion
                    // pass above finishes it as its difficulty decays.
                    return;
                }

                // One charged action per player per BLOCK, and the other loops
                // sweep the same roster concurrently. Racing them is a certain
                // code-2022 reject — and here it costs more than the wasted
                // attempt, because a generic Err also arms INITIATE_BACKOFF and
                // sits the player out for minutes. Defer to the next scan.
                if crate::mcp::loop_util::acted_this_block(&pid) {
                    return;
                }

                // Resolve a loadout type name to (id, passive draw) from the
                // catalog. `<=` on the budget: the chain rejects equality too
                // ("cannot handle new load requirements (required: 1,
                // available: 1)" seen live).
                let resolve = |type_name: &str| -> Option<(u64, f64)> {
                    let gs = crate::game_state::GAME_STATE.read().unwrap();
                    let t = gs
                        .struct_types
                        .values()
                        .find(|t| t.name.eq_ignore_ascii_case(type_name))?;
                    let draw = t.passive_draw.unwrap_or(0.0);
                    if conn_cap > 0.0 && available <= draw {
                        return None; // would push offline
                    }
                    Some((t.id, draw))
                };

                // Everything buildable right now, then ONE pick weighted by this
                // player's temperament. At temperature 0 this is the old
                // "first ripe entry wins" walk exactly.
                let (mut present, mut have) = (present, have);
                if let Some(c) = CLAIMS.lock().unwrap().get_mut(pid.as_str()) {
                    apply_claims(c, now_millis(), &mut occ, &mut have, &mut present);
                }
                let mut ripe = ripe_entries(loadout, &present, &have, &occ, |tn| {
                    resolve(tn).is_some() && TYPE_BACKOFF.ready(&format!("{pid}|{tn}"))
                });
                // A fleet that is away (out raiding) cannot build: the chain
                // refuses it ("fleet (9-N) cannot build while away"), and each
                // try was a signature spent for a refusal. Its planet still can.
                if fleet_away(pid.as_str()) {
                    ripe.retain(|e| e.target != "fleet");
                }
                let temperament = crate::mcp::variance::for_role(role);
                while !ripe.is_empty() {
                    let Some(k) = choose_entry(&ripe, &temperament) else { break };
                    let entry = ripe.remove(k);
                    let (target, ambit, type_name, slot) =
                        (entry.target, entry.ambit, entry.type_name, entry.slot);
                    let Some((type_id, _draw)) = resolve(&type_name) else { continue };
                    let payload = json!({
                        "playerId": pid,
                        "structTypeId": type_id,
                        "operatingAmbit": ambit_to_enum(&ambit),
                        "slot": slot,
                    });
                    // Only vplayers route through the façade signer; primary needs its own
                    // path (not wired here), so skip primary initiates for now.
                    let Some(idx) = idx_opt else { break };
                    // Chain re-verify: charge, and that the chosen slot is
                    // still empty on the live planet/fleet row. A drift here
                    // means the snapshot missed a build or a move; try the
                    // next ripe entry rather than sign into an occupied slot.
                    if scanned_from_snapshot {
                        match initiate_verified_on_chain(&client, &pid, &target, &ambit, slot, true, current_block).await {
                            InitiateCheck::Verified => {}
                            // This entry's slot is gone; another may still be free.
                            InitiateCheck::SlotTaken => {
                                claim(pid.as_str(), &target, &ambit, slot, None);
                                continue;
                            }
                            // The PLAYER cannot initiate this scan — stop, don't re-read per entry.
                            InitiateCheck::NoCharge | InitiateCheck::ReadFailed => break,
                        }
                        // One per player: a second is refused at the count cap
                        // (it reads as "cannot handle new load requirements
                        // (required: 1, available: 1)") after the signature is
                        // spent. Ask the chain first.
                        if ONE_PER_PLAYER.contains(&type_name.as_str()) && type_name != "Command Ship" {
                            match already_has_live(&client, &pid, &target, &type_name).await {
                                Ok(false) => {}
                                Ok(true) => {
                                    crate::mcp::telemetry::tlog(
                                        "auto_build",
                                        crate::mcp::telemetry::Sev::Notice,
                                        format!("perception drift: {pid} already has {type_name} on chain — initiate skipped"),
                                    );
                                    TYPE_BACKOFF.fail(&format!("{pid}|{type_name}"));
                                    continue;
                                }
                                Err(_) => break,
                            }
                        }
                    }
                    let res = crate::mcp::tx_retry::sign_with_retry(
                        &app,
                        idx,
                        "/structs.structs.MsgStructBuildInitiate",
                        payload,
                        crate::mcp::types::Context::player_action("auto_build", &pid),
                    )
                    .await;
                    match res {
                        Ok(_) => {
                            claim(pid.as_str(), &target, &ambit, slot, Some(&type_name));
                            initiates.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                            run.actions.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                            // Composition changed — drop the shared struct cache
                            // so strike planning picks the new hull up next scan.
                            crate::mcp::loop_util::invalidate_player_structs(pid.as_str());
                            crate::mcp::telemetry::tlog(
                                "auto_build",
                                crate::mcp::telemetry::Sev::Info,
                                format!("{} {} {} slot {} (player {})", target, ambit, type_name, slot, pid),
                            );
                            break; // one successful initiate per player per scan (charge resets to 0)
                        }
                        // The chain rejected a 1-per-player struct we actually already
                        // own — our `present` set missed it (a stale/cold struct read).
                        // Don't back the whole player off (that stranded freshly-explored
                        // workers retrying an extractor they already have); treat the type
                        // as present and advance to the next loadout item THIS scan. A
                        // count-cap reject doesn't consume charge, so this is free.
                        Err(e) if is_count_cap_reject(&e) => {
                            crate::mcp::telemetry::tlog(
                                "auto_build",
                                crate::mcp::telemetry::Sev::Debug,
                                format!("{pid} already has {type_name} (count cap) — advancing to next type"),
                            );
                            continue; // try the next loadout item, no backoff/break
                        }
                        Err(e) if crate::mcp::tx_retry::was_skipped(&e) || e.contains("already discharged") => {
                            // Charge was spent by a sibling loop while this sat in
                            // the gate: nothing hit the chain, nothing to back off.
                            crate::mcp::telemetry::tlog(
                                "auto_build",
                                crate::mcp::telemetry::Sev::Notice,
                                format!("initiate for {pid} deferred to the next scan: {e}"),
                            );
                            break;
                        }
                        Err(e) => {
                            run.errors.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                            // A verdict on THIS build benches this build; the
                            // player's other entries still get their turn.
                            // Offline, or short of power, is a verdict on the player.
                            if crate::mcp::tx_retry::is_player_offline(&e) || e.contains("cannot handle new load requirements") {
                                let until = now_millis() + INITIATE_BACKOFF_MS;
                                INITIATE_BACKOFF.lock().unwrap().insert(pid.to_string(), until);
                            } else if !crate::mcp::tx_retry::worth_retrying_soon(&e) {
                                TYPE_BACKOFF.fail(&format!("{pid}|{type_name}"));
                            }
                            crate::mcp::telemetry::tlog(
                                "auto_build",
                                crate::mcp::telemetry::Sev::Warn,
                                format!("{type_name} initiate failed for {pid}: {e}"),
                            );
                            break; // real failure — stop this player for this scan
                        }
                    }
                }
            }
        },
    )
    .await;
    let (nc, ni) = (
        completes.load(std::sync::atomic::Ordering::Relaxed),
        initiates.load(std::sync::atomic::Ordering::Relaxed),
    );
    if nc + ni > 0 {
        crate::mcp::feed::report(
            crate::mcp::feed::FeedLine::order("Build", format!("{} build completion(s) started · {} build(s) initiated", nc, ni))
                .sev(crate::mcp::feed::Severity::Info),
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Seen live 2026-12-25: a Command Ship died, and the rebuild 3 s
    /// later was refused ("already has a command struct"), and the next came
    /// five minutes on. The answers are the chain's own shapes.
    #[test]
    fn a_rebuild_waits_for_the_dead_ship_to_leave_its_place() {
        let fleet = |cmd: &str| Ok(json!({ "Fleet": { "id": "9-90316", "owner": "1-90316", "status": "onStation", "commandStruct": cmd } }));
        let ship = |dead: bool, online: bool| Ok(json!({ "Struct": { "id": "5-1099135" }, "structAttributes": { "isBuilt": true, "isOnline": online, "isDestroyed": dead } }));
        let gone = Err("API returned 500 Internal Server Error: {\"code\":2,\"message\":\"codespace structs code 1050: object not found\"}".to_string());
        assert_eq!(command_place(&fleet("5-1099135"), Some(&ship(false, true))), CommandPlace::Taken);
        assert_eq!(command_place(&fleet("5-1099135"), Some(&ship(true, false))), CommandPlace::Sweeping);
        assert_eq!(command_place(&fleet("5-1099135"), Some(&gone)), CommandPlace::Sweeping);
        assert_eq!(command_place(&fleet(""), None), CommandPlace::Free);
        // The replacement, still being built, is not rebuilt again.
        assert_eq!(command_place(&fleet("5-1135332"), Some(&Ok(json!({ "structAttributes": { "isBuilt": false, "isDestroyed": false } })))), CommandPlace::Taken);
        // A ship that could not be read is not called dead; a fleet that could not be read leaves it to the chain.
        assert_eq!(command_place(&fleet("5-1099135"), Some(&Err("HTTP error: timed out".into()))), CommandPlace::Taken);
        assert_eq!(command_place(&Err("HTTP error: timed out".into()), None), CommandPlace::Free);
        assert!(SWEEP_WAIT_BLOCKS > 5, "longer than the chain's own sweep");
    }

    #[test]
    fn one_rebuild_at_a_time_for_a_player() {
        let first = Rebuilding::start("1-990001");
        assert!(first.is_some());
        assert!(Rebuilding::start("1-990001").is_none());
        assert!(Rebuilding::start("1-990002").is_some());
        drop(first);
        assert!(Rebuilding::start("1-990001").is_some());
    }

    #[test]
    fn claims_hold_a_slot_until_the_snapshot_shows_it() {
        let c = |slot, t: Option<&str>, at| Claim { target: "planet".into(), ambit: "land".into(), slot, type_name: t.map(String::from), at_ms: at };
        let mut claims = vec![c(1, Some("Ore Extractor"), 1_000.0), c(2, None, 1_000.0), c(3, None, 0.0)];
        let mut occ: HashMap<(String, String), HashSet<u64>> = HashMap::new();
        occ.entry(("planet".into(), "land".into())).or_default().insert(2); // the snapshot caught up on slot 2
        let (mut have, mut present) = (HashMap::new(), HashSet::new());
        apply_claims(&mut claims, CLAIM_TTL_MS + 500.0, &mut occ, &mut have, &mut present);
        let land = &occ[&("planet".to_string(), "land".to_string())];
        assert!(land.contains(&1) && land.contains(&2) && !land.contains(&3), "{land:?}");
        assert_eq!(have.get(&("planet".to_string(), "land".to_string(), "Ore Extractor".to_string())), Some(&1));
        assert!(present.contains("Ore Extractor"));
        assert_eq!(claims, vec![c(1, Some("Ore Extractor"), 1_000.0)], "slot 2 is in the snapshot now, slot 3 expired");
    }

    #[test]
    fn slot_ids_reads_every_ambit_and_the_command_ship_once() {
        let row = json!({ "land": ["5-1", "", "5-2", ""], "water": ["", ""], "air": [], "space": ["5-3"], "commandStruct": "5-9" });
        assert_eq!(slot_ids(&row), vec!["5-1", "5-2", "5-3", "5-9"]);
        let fleet = json!({ "land": ["5-9"], "commandStruct": "5-9" });
        assert_eq!(slot_ids(&fleet), vec!["5-9"], "a Command Ship in a slot is not counted twice");
        assert!(slot_ids(&json!({})).is_empty());
    }

    #[test]
    fn a_claimed_type_stays_present_while_the_snapshot_knows_only_its_slot() {
        let c = |slot, t: Option<&str>, at| Claim { target: "planet".into(), ambit: "land".into(), slot, type_name: t.map(String::from), at_ms: at };
        // 1-3411, 2026-12-05: the extractor went into slot 0; a live read filled slot 0's id.
        let mut claims = vec![c(0, Some("Ore Extractor"), 1_000.0)];
        let mut occ: HashMap<(String, String), HashSet<u64>> = HashMap::new();
        occ.entry(("planet".into(), "land".into())).or_default().insert(0);
        let (mut have, mut present) = (HashMap::new(), HashSet::new());
        apply_claims(&mut claims, 2_000.0, &mut occ, &mut have, &mut present);
        assert!(present.contains("Ore Extractor"), "the slot's id alone must not make the extractor vanish");
        assert!(have.is_empty(), "the slot is the snapshot's to count, not the claim's");
        assert_eq!(claims.len(), 1, "kept until it expires");
        apply_claims(&mut claims, CLAIM_TTL_MS + 1_001.0, &mut occ, &mut have, &mut HashSet::new());
        assert!(claims.is_empty());
    }

    /// Reach masks for every fleet hull, each confirmed from a live `scout`
    /// on 2026-08-18 (chain values Water=2 Land=4 Air=8 Space=16). Test-only:
    /// production reads these from the synced type catalog.
    /// (type, ambit it STANDS in, ambits its weapons REACH, counter-immune)
    const HULLS: &[(&str, u64, u64, bool)] = &[
        ("Pursuit Fighter", 8, 8, false),
        ("Battleship", 16, 2 | 4, false),
        ("Tank", 4, 4, false),
        ("Cruiser", 2, 2 | 4, false),
        ("Mobile Artillery", 4, 2 | 4, true),
        ("SAM Launcher", 4, 8 | 16, false),
        ("High Altitude Interceptor", 8, 8 | 16, false),
        ("Stealth Bomber", 8, 2 | 4, false),
        ("Destroyer", 2, 2 | 8, false),
        ("Submersible", 2, 2 | 16, false),
        ("Starfighter", 16, 16, false),
        ("Frigate", 16, 8 | 16, false),
        ("Command Ship", 4, 0, false),
    ];

    /// Ambits still lacking a VIABLE shot after walking `loadout`'s fleet
    /// entries in order and building the first `n` hulls. Viable = counter-
    /// immune, or cross-ambit (counters halve); a same-ambit-only shot is
    /// refused by auto_response's suicidal gate, so it does not count.
    /// Ambits still lacking a VIABLE shot after `n` builds, driving the REAL
    /// selection (`ripe_entries` + `choose_entry`) rather than a private copy
    /// of the walk.
    ///
    /// This used to be a test-local reimplementation that consumed the loadout
    /// in strict array order. Once selection became stochastic that would have
    /// kept passing while asserting nothing true about the running system, so
    /// it now shares production's code path and takes a `Temperament` — pass
    /// the default for the deterministic ordering claim, or a warm one to make
    /// a distributional claim.
    /// Ambits still lacking a VIABLE shot after `n` builds, driving the REAL
    /// walk via `simulate_builds` — production and tests share one path, so a
    /// change to selection can never leave these assertions silently vacuous.
    fn blind_after_with(
        loadout: &[(&'static str, &'static str, &'static str, usize)],
        n: usize,
        t: &crate::mcp::variance::Temperament,
    ) -> Vec<&'static str> {
        let loadout: Vec<crate::mcp::profile::LoadoutEntry> = loadout
            .iter()
            .map(crate::mcp::profile::LoadoutEntry::from_tuple)
            .collect();
        let built: Vec<(u64, u64, bool)> = simulate_builds(&loadout, n, t, |tn| {
            HULLS.iter().any(|(hn, ..)| *hn == tn)
        })
        .iter()
        .filter(|e| e.target == "fleet")
        .filter_map(|e| {
            HULLS
                .iter()
                .find(|(hn, ..)| *hn == e.type_name.as_str())
                .map(|h| (h.1, h.2, h.3))
        })
        .collect();

        [("water", 2u64), ("land", 4), ("air", 8), ("space", 16)]
            .into_iter()
            .filter(|(_, bit)| {
                !built.iter().any(|(stands, reach, immune)| {
                    reach & bit != 0 && (*immune || *stands != *bit)
                })
            })
            .map(|(n, _)| n)
            .collect()
    }

    /// The deterministic walk: what `temperature 0` builds, in order.
    fn blind_after(
        loadout: &[(&'static str, &'static str, &'static str, usize)],
        n: usize,
    ) -> Vec<&'static str> {
        blind_after_with(loadout, n, &crate::mcp::variance::Temperament::default())
    }

    /// A Command Ship can occupy ANY of the four ambits, so a fully-built fleet
    /// must be able to answer all four. Regression guard for 2026-08-17, when
    /// scout1 held fire for three minutes against a land Command Ship.
    #[test]
    fn every_loadout_answers_all_four_ambits_when_fully_built() {
        for (name, l) in [
            ("LOADOUT", LOADOUT),
            ("RAIDER_LOADOUT", RAIDER_LOADOUT),
            ("PRODUCTIVE_LOADOUT", PRODUCTIVE_LOADOUT),
        ] {
            assert!(
                blind_after(l, usize::MAX).is_empty(),
                "{name} leaves {:?} with no viable shot when fully built",
                blind_after(l, usize::MAX)
            );
        }
    }

    /// Slots free ONE AT A TIME through combat attrition, so the ORDER decides
    /// what a rebuilding fleet gets. Coverage must come from the first handful
    /// of builds, not the last. The old order was still blind in air+space
    /// after eight.
    #[test]
    fn coverage_is_bought_early_not_late() {
        assert!(
            blind_after(LOADOUT, 2).is_empty(),
            "LOADOUT must answer all four ambits within 2 builds (Mobile Artillery + SAM Launcher), still blind in {:?}",
            blind_after(LOADOUT, 2)
        );
        for (name, l, budget) in [
            ("RAIDER_LOADOUT", RAIDER_LOADOUT, 5),
            ("PRODUCTIVE_LOADOUT", PRODUCTIVE_LOADOUT, 4),
        ] {
            assert!(
                blind_after(l, budget).is_empty(),
                "{name} still blind in {:?} after {budget} builds",
                blind_after(l, budget)
            );
        }
    }

    /// The POINT of variance: two rebuilds must not produce the same fleet.
    ///
    /// A fixed order is why 1,876 of 2,238 players ended up with no viable shot
    /// into water — every fleet walked the same list and converged on the same
    /// composition. Sampling is the fix, so assert the diversity directly.
    #[test]
    fn a_warm_temperament_produces_different_fleets() {
        let warm = crate::mcp::variance::Temperament {
            temperature: 0.8,
            ..Default::default()
        };
        let mut shapes = std::collections::HashSet::new();
        for _ in 0..40 {
            shapes.insert(blind_after_with(LOADOUT, 4, &warm));
        }
        assert!(
            shapes.len() > 1,
            "warm temperament still produced one fixed composition — no diversification"
        );
    }

    /// ...but variance must not throw the coverage win away. The reordered
    /// loadout front-loads Mobile Artillery + SAM Launcher; at the shipped
    /// raider temperature most rebuilds should still reach all four ambits
    /// quickly, even though individual ones wander.
    #[test]
    fn coverage_still_arrives_quickly_at_the_shipped_temperature() {
        let mut cfg = crate::mcp::variance::VarianceConfig::default();
        cfg.apply_preset(crate::mcp::variance::VariancePreset::Human);
        let t = cfg.raider;
        let trials = 200;
        let covered = (0..trials)
            .filter(|_| blind_after_with(LOADOUT, 6, &t).is_empty())
            .count();
        assert!(
            covered * 2 > trials,
            "only {covered}/{trials} rebuilds covered all four ambits within 6 builds — \
             variance is costing more than it buys"
        );
    }

    /// Temperature 0 must reproduce the old deterministic walk exactly, which
    /// is what lets every ordering assertion in this file keep meaning something.
    #[test]
    fn temperature_zero_reproduces_the_fixed_order() {
        let zero = crate::mcp::variance::Temperament::default();
        for _ in 0..20 {
            assert!(blind_after_with(LOADOUT, 2, &zero).is_empty());
        }
    }

    /// The reorder must not change WHAT a fleet ends up as — same hulls, same
    /// counts, only priority. Guards against a reorder quietly dropping a type.
    #[test]
    fn reorder_did_not_change_per_ambit_slot_totals() {
        let mut per: std::collections::BTreeMap<&str, usize> = Default::default();
        for (target, ambit, _, want) in LOADOUT {
            if *target == "fleet" {
                *per.entry(ambit).or_insert(0) += want;
            }
        }
        assert_eq!(per.get("land"), Some(&4));
        assert_eq!(per.get("water"), Some(&4));
        assert_eq!(per.get("air"), Some(&4));
        assert_eq!(per.get("space"), Some(&4));
    }

    #[test]
    fn default_off_and_loadout_shape() {
        let c = AutoBuildConfig::default();
        assert!(!c.enabled);
        assert_eq!(c.complete_difficulty, 4);
        assert_eq!(LOADOUT[0].2, "Ore Extractor"); // miner first (rebuilt after explore)
        assert_eq!(LOADOUT.last().unwrap().2, "Ore Bunker"); // heavy last
        // The only armour-piercing hull we field must be in the defensive
        // loadout, and ahead of the Starfighter that shares its slot — a
        // raider's Command Ship is armoured and nothing else we build pierces.
        let space: Vec<&str> = LOADOUT.iter()
            .filter(|(t, a, _, _)| *t == "fleet" && *a == "space").map(|(_, _, n, _)| *n).collect();
        assert_eq!(space.first(), Some(&"Battleship"), "Battleship must lead the fleet space slot");
        assert!(space.contains(&"Starfighter"));
        // Only unguided weapon reaching AIR, and Pursuit Fighters evade guided
        // 2-in-3 — without it we cannot answer the hull we ourselves field.
        assert!(
            LOADOUT.iter().any(|(_, _, n, _)| *n == "Cruiser"),
            "need an unguided air answer to signalJamming"
        );
        // Raiders lead with the counter-immune hull, then the armour-piercing
        // one — counter damage, not HP, is what kills a besieging fleet.
        let raider_fleet: Vec<&str> = RAIDER_LOADOUT
            .iter()
            .filter(|(loc, _, _, _)| *loc == "fleet")
            .map(|(_, _, n, _)| *n)
            .collect();
        assert_eq!(raider_fleet.first(), Some(&"Command Ship"), "grounded without one");
        assert_eq!(
            raider_fleet.get(1),
            Some(&"Mobile Artillery"),
            "the counter-immune siege hull must lead the offensive set"
        );
        assert!(
            raider_fleet.iter().position(|n| *n == "Mobile Artillery")
                < raider_fleet.iter().position(|n| *n == "Tank"),
            "Mobile Artillery grinds for free; a Tank pays a counter every shot"
        );
        assert!(
            raider_fleet.contains(&"Tank"),
            "the raider CMD needs a same-ambit armoured blocker — the only defense counter-immunity cannot bypass"
        );
        assert!(PRODUCTIVE_LOADOUT.iter().any(|(_, _, n, _)| *n == "Battleship"));
        assert_eq!(PRODUCTIVE_LOADOUT[0].2, "Ore Extractor");
        assert_eq!(PRODUCTIVE_LOADOUT[1].2, "Ore Refinery");
    }

    /// The rock-paper-scissors point: every fleet hull class has to actually be
    /// buildable. The old walk let the first entry per (location, ambit) key
    /// monopolise all four slots, so Submersible/Starfighter/raider-Tank were
    /// dead letters. Want-counts make the mix explicit — verify the mix fits.
    #[test]
    fn loadouts_fit_slots_and_field_the_full_roster() {
        for (label, lo) in [
            ("LOADOUT", LOADOUT),
            ("RAIDER_LOADOUT", RAIDER_LOADOUT),
            ("PRODUCTIVE_LOADOUT", PRODUCTIVE_LOADOUT),
        ] {
            let mut per_key: HashMap<(&str, &str), usize> = HashMap::new();
            for (loc, amb, name, want) in lo {
                assert!(*want >= 1, "{label}: zero-want entry {name}");
                // The Command Ship does not consume a fleet slot.
                if *name != "Command Ship" {
                    *per_key.entry((*loc, *amb)).or_insert(0) += want;
                }
                // No duplicate entries for the same (key, type): counts are totals.
                assert_eq!(
                    lo.iter().filter(|(l, a, n, _)| l == loc && a == amb && n == name).count(),
                    1,
                    "{label}: duplicate entry for {loc}/{amb}/{name}"
                );
            }
            for ((loc, amb), total) in &per_key {
                assert!(
                    *total <= SLOTS_PER_AMBIT,
                    "{label}: {loc}/{amb} wants {total} > {SLOTS_PER_AMBIT} slots"
                );
            }
        }
        // The default (bait) loadout must field ALL 13 fleet hull types — the
        // strongest player on the shard does, and each answers a class the
        // others cannot (1-61's fleet, measured 2026-08-13).
        let fleet_types: HashSet<&str> = LOADOUT
            .iter()
            .filter(|(l, _, _, _)| *l == "fleet")
            .map(|(_, _, n, _)| *n)
            .collect();
        for hull in [
            "Battleship", "Starfighter", "Frigate", "Pursuit Fighter", "Stealth Bomber",
            "High Altitude Interceptor", "Mobile Artillery", "Tank", "SAM Launcher",
            "Cruiser", "Destroyer", "Submersible",
        ] {
            assert!(fleet_types.contains(hull), "LOADOUT missing fleet hull {hull}");
        }
        // Jamming Satellite is buildLimit 1 — the walk must know that or it
        // will retry forever after the first one builds.
        assert!(ONE_PER_PLAYER.contains(&"Jamming Satellite"));
    }

    #[test]
    fn count_cap_reject_detection() {
        // Tiny equal integers = build-count cap → true (advance, don't back off).
        assert!(is_count_cap_reject(
            "failed to execute message; message index: 0: player (1-403) cannot handle new load requirements (required: 1, available: 1)"
        ));
        // Large milliwatt values = real power shortage → false (back off).
        assert!(!is_count_cap_reject(
            "player (1-403) cannot handle new load requirements (required: 500000, available: 300000)"
        ));
        // Unrelated errors → false.
        assert!(!is_count_cap_reject("account sequence mismatch"));
        assert!(!is_count_cap_reject("insufficient charge"));
    }

    #[test]
    fn a_fleet_off_station_is_away_and_an_unread_one_is_not() {
        assert!(fleet_is_away(&json!({"id": "9-5", "status": "away"})));
        assert!(fleet_is_away(&json!({"Fleet": {"id": "9-5", "status": "away"}})));
        assert!(!fleet_is_away(&json!({"id": "9-5", "status": "onStation"})));
        assert!(!fleet_is_away(&json!({"id": "9-5"})), "no status read is not a reason to stop building");
    }

    #[test]
    fn first_free_slot() {
        let mut occ = HashSet::new();
        assert_eq!(first_free(&occ), Some(0));
        occ.insert(0);
        occ.insert(1);
        assert_eq!(first_free(&occ), Some(2));
        occ.insert(2);
        occ.insert(3);
        assert_eq!(first_free(&occ), None); // full
    }

    #[test]
    fn only_ready_builds_are_completed_with_the_types_own_range() {
        use crate::mirror::forecast::{Forecast, Kind, Status};
        let f = |sid: &str, status, anchor| Forecast {
            kind: Kind::Build,
            subject: sid.into(),
            owner: "1-1".into(),
            label: "Command Ship".into(),
            planet: None,
            anchor,
            range: 200,
            target: 4,
            ready_height: Some(300),
            blocks_away: Some(0),
            difficulty_now: Some(4),
            status,
            exact: false,
            checks: vec![],
        };
        let p = build_plan(&[f("5-1", Status::Ready, 100), f("5-2", Status::Blocked, 100), f("5-3", Status::Uncertain, 100), f("5-4", Status::Ready, 0)]);
        assert_eq!(p["1-1"], vec![BuildPick { struct_id: "5-1".into(), anchor: 100, range: 200 }]);
    }
}
