//! Native raid target-selection loop — the offensive half of autonomous combat.
//!
//! ## What the data says raiding actually is
//!
//! From every raid episode in `planet_activity` (1,550 status rows, 2026-03 →
//! 2026-09-16; the 92 terminal raids since chain v0.21.0 on 2026-08-24 are the
//! ones the current defaults are tuned on):
//!
//! * **A raid that never opens never wins.** 0 of 63 raids that never reached
//!   `shieldsVulnerable` seized anything, in every era. But since v0.21.0
//!   **20 of the 24 successes were SIEGES** — the attacker killed the
//!   defender's Command Ship itself — and they carried 9,351 of 10,109 ore.
//!   Walk-ins onto an already-open planet: 4 wins, 758 ore. So the loop
//!   sieges by default; "only already-vulnerable targets" is the cautious
//!   posture, not the norm.
//! * **Loot moved from lottery to prize.** Successful raids now take a median
//!   of 401 ore (1 of 24 seized nothing); before v0.21 the median was 1. The
//!   one gate that matters is `min_ore`.
//! * **Defended targets are where the ore is.** Targets with 12+ defence edges
//!   went 11 wins / 6 defeats / 3 retreats and held all the big piles; a
//!   defender-count cap would have excluded every large haul. Defensive
//!   pressure is SCORED, never gated.
//! * **An active defender is worth more, not less.** Owners who acted in the
//!   30 minutes before the raid: 63 ore per attempt; owners idle a day: 25.
//!   The "skip awake defenders" gate declined the best targets.
//! * **Hour of day is noise** once the raider is a bot: the old 15–20 UTC
//!   sweet spot inverted after July. Gone.
//! * **Shield strength does NOT predict the outcome.** It is the proof timer,
//!   not a defence, so it counts against a target only as time exposed.
//! * **Our own waste was the raider that could not shoot.** 27 of our 31
//!   retreats since v0.21 were one raider flying to the same 2-ore grudge
//!   target, sitting 54 minutes without a single viable shot, coming home, and
//!   going straight back after the cooldown. Dispatch now refuses a raider
//!   with no viable shot into the Command Ship's ambit, a siege that cannot
//!   fire aborts within three scans, and every failed attempt doubles that
//!   planet's cooldown.
//!
//! ## Shape
//!
//! Four phases per tick, deliberately one raider at a time:
//! A refresh candidates → B score & gate → C dispatch → D supervise/retreat.
//! Phases B and C are pure functions over a snapshot ([`score`], [`gate`]), so
//! the scoring policy is unit-testable without a chain.
//!
//! Off by default, `advise` autonomy even once enabled: it will rank targets and
//! tell you what it would do long before it signs anything.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{LazyLock, Mutex, RwLock};

use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::hasher::types::now_millis;
use crate::mcp::auto_response::Autonomy;
use crate::mcp::cosmos_client::CosmosClient;

const FILENAME: &str = "auto_raid.json";


/// Ore pile that counts as "the jackpot" when normalising the prize term.
/// Successful raids since chain v0.21.0 take a median of 401 ore (max 1,059).
const ORE_SCALE: f64 = 400.0;

/// How long a swept candidate roster stays fresh. Identity and guild rarely
/// change; the expensive per-target reads happen in `evaluate`, not here.
const ROSTER_TTL_SECS: f64 = 6.0 * 3600.0;
/// The roster rebuilt from a trusted snapshot is this fresh at most.
const ROSTER_SNAPSHOT_TTL_MS: f64 = 60_000.0;
/// LCD list pages walked when the perception snapshot has not loaded yet —
/// the fallback path only. 30 pages × 100 = the whole galaxy.
const SWEEP_FALLBACK_PAGES: usize = 30;
/// Candidates evaluated per scan (four reads each). The vetoed universe is a
/// few hundred players, so this covers all of it every scan.
const EVALUATE_PER_SCAN: usize = 400;
/// Consecutive siege rounds that fire nothing before the expedition is called
/// off. A raider parked at a target it cannot shoot is the single largest
/// waste in the record (27 trips × 54 minutes, zero shots).
const SIEGE_IDLE_ROUNDS: usize = 3;
/// Blocks a cautious (no-siege) raider waits for a closed window to reopen.
const ONGOING_GRACE_BLOCKS: u64 = 60;
/// A failed attempt doubles the target's cooldown, up to 2^this.
const MAX_COOLDOWN_DOUBLINGS: u32 = 4;
/// Seconds between rounds of a hunt. A weapon costs 3-5 charge and charge
/// regenerates one a block, so this is about as fast as one fleet can shoot;
/// at the scan cadence it would fire a fifth as often.
const HUNT_ROUND_SECS: f64 = 15.0;
/// Hunt rounds in a row that fire nothing (with charge to fire) before the
/// hunt is taken to have killed all it can.
const HUNT_IDLE_ROUNDS: usize = 6;
/// How long a fleet still read at home after its move is given to be seen
/// leaving before the trip is called off.
const DEPARTURE_GRACE_MINS: f64 = 3.0;
/// How long a finished raid proof's completion is given to land before the
/// proof is solved and sent again.
const PROOF_SETTLE_MS: f64 = 60_000.0;
/// Cheapest weapon in the game: below this charge nothing can fire.
const MIN_WEAPON_CHARGE: u64 = 3;
/// Targets one hunt round plans a shot at before it gives up.
const HUNT_TRIES: usize = 5;
/// Raiders one scan may send hunting. Anything else goes one per scan.
const HUNT_DISPATCHES: usize = 4;
/// Structs at a target that count as a full score for a hunt: a built-out
/// fleet and planet.
const KILL_SCALE: f64 = 28.0;
/// Hours a player rests after ANY raid they were part of — raider or raided,
/// ours or anyone's. Bots out-pace humans; a player who just fought gets a
/// day to rebuild before we come knocking.
pub const RAID_REST_HOURS: f64 = 24.0;
/// How long one read of the galaxy's raid history is reused across scans.
const RAID_HISTORY_TTL_SECS: f64 = 5.0 * 60.0;
/// A history older than this is too stale to vouch for anyone: dispatch
/// stops rather than risk raiding a player who is resting.
const RAID_HISTORY_MAX_AGE_SECS: f64 = 60.0 * 60.0;
/// Pages of 100 `raid_status` rows walked back looking for the rest horizon.
const RAID_HISTORY_MAX_PAGES: u32 = 40;
/// Difficulty the raid proof is expected to decay to before it is worth
/// hashing — only used to turn a shield into "minutes exposed" for the score.
const RAID_PROOF_DIFFICULTY: u64 = 6;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RaidPosture {
    /// Only near-certain, high-value windows.
    Cautious,
    /// The data-backed middle: vulnerable targets with a real pile.
    #[default]
    Opportunist,
    /// Will manufacture windows and accept thin piles.
    Aggressive,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct AutoRaidConfig {
    pub enabled: bool,
    pub autonomy: Autonomy,
    /// Scan cadence. Also the siege cadence: each supervise pass fires at most
    /// one round per expedition.
    pub interval_secs: u64,
    /// Preset that rewrites the gates below in one move. Explicit edits to the
    /// individual gates survive until the posture is set again. `cautious` is
    /// the only posture that will not siege: it raids open windows only.
    pub posture: RaidPosture,

    // ── Gates ──
    /// A raid seizes ALL of the target's stored ore, so this is the whole prize.
    pub min_ore: f64,
    /// 0..100 blended score floor.
    pub min_score: f64,
    /// Recall the raider this many minutes after dispatch, whatever state the
    /// raid is in. Successful raids since v0.21.0 finished in a median of 19
    /// minutes (p90 36, max 91); retreats that ran long won nothing.
    pub give_up_after_mins: u32,

    // ── Fleet management ──
    pub max_concurrent_raids: usize,
    /// Per-target planet cooldown after any attempt. Doubles per consecutive
    /// failure on that planet (up to 16×) and resets on a seize.
    pub target_cooldown_mins: u32,

    /// Guilds to hunt ("0-8"). Their members are scored on every scan and
    /// picked ahead of everyone else, replicants first. A hunt is after hulls:
    /// it ranks targets by how many structs stand there, shoots every one it
    /// can reach, and proves the raid only when nothing is left to shoot. The
    /// vetoes (own team, allies, protected players) still win.
    pub hunt_guilds: Vec<String>,
    /// Hunt only the accounts the chain shows to be replicants (see
    /// [`replicant_tell`]); everyone else in a hunted guild is raided like
    /// anyone. Off, the whole guild is hunted.
    pub hunt_bots_only: bool,
    /// Those hunted do not get the `RAID_REST_HOURS` rest.
    pub hunt_skips_rest: bool,
    /// r24 D7: while Patrol names a guild, Raid sends hunts and no other
    /// raids (no ore raids on anyone else). With no guild named it does
    /// nothing, so a held Patrol never stops Raid.
    pub hunt_only: bool,

    // ── Scoring weights (the playstyle dial) ──
    pub w_ore: f64,
    /// Window already open now (no siege needed).
    pub w_opening: f64,
    /// Little return fire, few defenders, a short proof.
    pub w_weakness: f64,
    /// Grudge heat or priority-guild weight, whichever is higher.
    pub w_grudge: f64,

    // ── P5-R: Rivals first (N1) ──
    /// Rank Rivals (an active grudge) ahead of every other pick, then by
    /// score. Independent of `w_grudge` and of the min-ore gate: the gates
    /// still drop a Rival, and a Protected player is never a target.
    pub rivals_first: bool,
}

impl Default for AutoRaidConfig {
    fn default() -> Self {
        let mut c = Self {
            enabled: false,
            autonomy: Autonomy::Advise,
            interval_secs: 120,
            posture: RaidPosture::Opportunist,
            min_ore: 5.0,
            min_score: 40.0,
            give_up_after_mins: 60,
            max_concurrent_raids: 2,
            target_cooldown_mins: 120,
            hunt_guilds: Vec::new(),
            hunt_bots_only: true,
            hunt_skips_rest: false,
            hunt_only: false,
            w_ore: 1.0,
            w_opening: 1.0,
            w_weakness: 0.6,
            w_grudge: 0.6,
            rivals_first: false,
        };
        c.apply_posture(RaidPosture::Opportunist);
        c
    }
}

impl AutoRaidConfig {
    /// Rewrite the gates from a posture preset. Mirrors how
    /// `doctrine::preset_bundle` works: the preset is a starting point, and any
    /// field the operator sets afterwards wins until the posture is set again.
    pub fn apply_posture(&mut self, p: RaidPosture) {
        self.posture = p;
        let (min_ore, min_score, give_up) = match p {
            RaidPosture::Cautious => (30.0, 60.0, 30),
            RaidPosture::Opportunist => (5.0, 40.0, 60),
            RaidPosture::Aggressive => (1.0, 25.0, 90),
        };
        self.min_ore = min_ore;
        self.min_score = min_score;
        self.give_up_after_mins = give_up;
    }

    /// May a raider open the window itself by killing the defender's Command
    /// Ship? Everything but `cautious`. Since v0.21.0 this is how 20 of 24
    /// successful raids happened.
    pub fn sieges(&self) -> bool {
        self.posture != RaidPosture::Cautious
    }

    /// Is this guild being hunted? Whole ids only: "0-1" is not "0-11".
    pub fn hunts(&self, guild_id: &str) -> bool {
        !guild_id.is_empty() && self.hunt_guilds.iter().any(|g| g.trim() == guild_id)
    }
}

/// Read-only preset values for configuration previews; the engine owns these defaults.
pub fn posture_options() -> serde_json::Value {
    let values: Vec<_> = [RaidPosture::Cautious, RaidPosture::Opportunist, RaidPosture::Aggressive].into_iter().map(|posture| {
        let mut config = get();
        config.apply_posture(posture);
        serde_json::json!({"posture":posture,"min_ore":config.min_ore,"min_score":config.min_score,"give_up_after_mins":config.give_up_after_mins})
    }).collect();
    serde_json::json!(values)
}

static CONFIG: LazyLock<RwLock<AutoRaidConfig>> =
    LazyLock::new(|| RwLock::new(crate::mcp::config_store::load_config::<AutoRaidConfig>(FILENAME)));
static LAST_SCAN: LazyLock<Mutex<f64>> = LazyLock::new(|| Mutex::new(0.0));
static LAST_HUNT_ROUND: LazyLock<Mutex<f64>> = LazyLock::new(|| Mutex::new(0.0));
/// The last scan's funnel — scored → eligible → dispatching, and the gate
/// that stopped the most — for the Game Stats window.
static LAST_FUNNEL: LazyLock<Mutex<serde_json::Value>> = LazyLock::new(|| Mutex::new(serde_json::Value::Null));

pub fn last_funnel() -> serde_json::Value {
    LAST_FUNNEL.lock().map(|f| f.clone()).unwrap_or(serde_json::Value::Null)
}

fn note_funnel(scanned: usize, eligible: usize, dispatching: bool, top_gate: Option<(&str, usize)>) {
    if let Ok(mut f) = LAST_FUNNEL.lock() {
        *f = serde_json::json!({
            "at_ms": now_millis(), "scored": scanned, "eligible": eligible, "dispatching": dispatching,
            "top_gate": top_gate.map(|(g, n)| serde_json::json!({ "gate": g, "count": n })),
        });
    }
}
static RUNNING: AtomicBool = AtomicBool::new(false);
static RUN_GEN: AtomicU64 = AtomicU64::new(0);

pub fn get() -> AutoRaidConfig {
    CONFIG.read().map(|c| c.clone()).unwrap_or_default()
}

pub fn set(cfg: AutoRaidConfig) {
    if let Ok(mut c) = CONFIG.write() {
        *c = cfg.clone();
    }
    crate::mcp::config_store::save_config(FILENAME, &cfg);
}

// ── Patrol's hunt list, written by a guild's standing (r24 B7) ───────────────

/// What a standing's write to Patrol's hunt list did.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HuntWrite {
    /// `hunt_guilds` now reads this list.
    Written(Vec<String>),
    /// Nothing to change.
    Unchanged,
    /// Patrol is held: the change went into the hold's stash
    /// (`order_book::stash_patrol_guild`), and Resume restores it. The live
    /// list is untouched, since writing it would end the hold.
    Held,
}

/// `guild` first on the hunt list, the rest in their order. Whole ids
/// only ("0-1" is not "0-11"). Pure.
pub fn with_hunt_first(list: &[String], guild: &str) -> Vec<String> {
    let mut out = vec![guild.to_string()];
    out.extend(list.iter().filter(|g| g.trim() != guild).cloned());
    out
}

/// The hunt list without `guild`. Whole ids only. Pure.
pub fn without_hunt(list: &[String], guild: &str) -> Vec<String> {
    list.iter().filter(|g| g.trim() != guild).cloned().collect()
}

fn write_hunt(guild: &str, hunt: bool, next: impl FnOnce(&[String]) -> Vec<String>) -> HuntWrite {
    // While Patrol is held its list lives in the hold's stash: write there,
    // and Resume restores it with this change.
    if crate::mcp::order_book::stash_patrol_guild(guild, hunt) {
        return HuntWrite::Held;
    }
    let mut cfg = get();
    let list = next(&cfg.hunt_guilds);
    if list == cfg.hunt_guilds {
        return HuntWrite::Unchanged;
    }
    cfg.hunt_guilds = list.clone();
    set(cfg);
    HuntWrite::Written(list)
}

/// A guild set to Rival: Patrol hunts it first. `hunt_bots_only` and
/// `hunt_skips_rest` are left as the player set them.
pub fn hunt_first(guild: &str) -> HuntWrite {
    if guild.trim().is_empty() {
        return HuntWrite::Unchanged;
    }
    write_hunt(guild.trim(), true, |l| with_hunt_first(l, guild.trim()))
}

/// A guild no longer a Rival leaves Patrol's hunt list.
pub fn stop_hunting(guild: &str) -> HuntWrite {
    write_hunt(guild.trim(), false, |l| without_hunt(l, guild.trim()))
}

pub fn force_reset_running() {
    RUN_GEN.fetch_add(1, Ordering::SeqCst);
    RUNNING.store(false, Ordering::SeqCst);
}

// ─────────────────────────────── state ──────────────────────────────────────

/// One swept candidate: (player_id, guild_id).
/// (player, guild id or "" when unknown). The player is parsed once, where
/// the roster is built; a guild may legitimately be unknown for a grudge.
type RosterEntry = (crate::mcp::types::PlayerId, String);
/// Swept roster of non-team players worth evaluating, with its fetch timestamp.
static ROSTER: LazyLock<Mutex<(f64, Vec<RosterEntry>)>> =
    LazyLock::new(|| Mutex::new((0.0, Vec::new())));
/// Round-robin cursor into ROSTER, so a bounded per-scan budget still covers
/// the whole galaxy over time instead of re-reading the same head every tick.
static SWEEP_CURSOR: AtomicU64 = AtomicU64::new(0);
/// Last scored board, newest first — what the WAR page's TARGET BOARD renders.
static BOARD: LazyLock<Mutex<Vec<Candidate>>> = LazyLock::new(|| Mutex::new(Vec::new()));
/// planet_id -> last attempt ms, for `target_cooldown_mins`.
static TARGET_COOLDOWN: LazyLock<Mutex<HashMap<String, f64>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
/// Our own outcome ledger per target planet: (attempts, wins).
static HISTORY: LazyLock<Mutex<HashMap<String, (u32, u32)>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
/// Consecutive failures per target planet. Each one doubles the cooldown, so
/// the loop backs off a target it keeps bouncing off instead of re-flying the
/// same losing trip every two hours.
static FAIL_STREAK: LazyLock<Mutex<HashMap<String, u32>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
/// player_id -> ms of the newest raid event they took part in (last
/// `RAID_REST_HOURS`), with the ms it was read. See [`recent_raiders`].
static RAID_HISTORY: LazyLock<Mutex<(f64, HashMap<String, f64>)>> =
    LazyLock::new(|| Mutex::new((0.0, HashMap::new())));
/// Expeditions currently in flight, keyed by raider player id.
static ACTIVE: LazyLock<Mutex<HashMap<String, Expedition>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

// ── Survives a restart ──────────────────────────────────────────────────────
// What the loop REMEMBERS, as opposed to what it is configured to do: the
// swept roster (the 800-player sweep is the loop's limiter), the last scored
// board, per-target cooldowns and the win ledger, and — the one that matters
// for correctness — the expeditions in flight. A restart used to forget every
// fleet that was away, and reset every cooldown so the same planet could be
// hit again at once.
const RAID_CACHE: &str = "auto_raid_memory";
static RESTORED: std::sync::OnceLock<()> = std::sync::OnceLock::new();

#[derive(Default, Serialize, serde::Deserialize)]
#[serde(default)]
struct RaidMemory {
    roster_at_ms: f64,
    roster: Vec<RosterEntry>,
    board: Vec<Candidate>,
    cooldown: HashMap<String, f64>,
    history: HashMap<String, (u32, u32)>,
    /// Consecutive failed attempts per target planet; drives the cooldown.
    fail_streak: HashMap<String, u32>,
    active: HashMap<String, Expedition>,
}

fn ensure_restored() {
    RESTORED.get_or_init(|| {
        let Some(m) = crate::mcp::cache_store::load::<RaidMemory>(RAID_CACHE) else { return };
        if let Ok(mut r) = ROSTER.lock() {
            if r.1.is_empty() {
                *r = (m.roster_at_ms, m.roster);
            }
        }
        if let Ok(mut b) = BOARD.lock() {
            if b.is_empty() {
                *b = m.board;
            }
        }
        if let Ok(mut c) = TARGET_COOLDOWN.lock() {
            for (k, v) in m.cooldown {
                c.entry(k).or_insert(v);
            }
        }
        if let Ok(mut h) = HISTORY.lock() {
            for (k, v) in m.history {
                h.entry(k).or_insert(v);
            }
        }
        if let Ok(mut f) = FAIL_STREAK.lock() {
            for (k, v) in m.fail_streak {
                f.entry(k).or_insert(v);
            }
        }
        if let Ok(mut a) = ACTIVE.lock() {
            for (k, v) in m.active {
                a.entry(k).or_insert(v);
            }
        }
    });
}

fn persist_memory() {
    let (roster_at_ms, roster) = ROSTER.lock().map(|r| r.clone()).unwrap_or_default();
    let m = RaidMemory {
        roster_at_ms,
        roster,
        board: BOARD.lock().map(|b| b.clone()).unwrap_or_default(),
        cooldown: TARGET_COOLDOWN.lock().map(|c| c.clone()).unwrap_or_default(),
        history: HISTORY.lock().map(|h| h.clone()).unwrap_or_default(),
        fail_streak: FAIL_STREAK.lock().map(|f| f.clone()).unwrap_or_default(),
        active: ACTIVE.lock().map(|a| a.clone()).unwrap_or_default(),
    };
    crate::mcp::cache_store::save_in_background(RAID_CACHE, m);
}

#[derive(Debug, Clone, Default, Serialize, serde::Deserialize)]
#[serde(default)]
pub struct Expedition {
    pub raider_player: String,
    pub raider_index: u32,
    pub fleet_id: String,
    pub home_planet: String,
    pub target_planet: String,
    pub target_player: String,
    pub started_ms: f64,
    /// Set once the raid proof has been kicked off.
    pub hashing: bool,
    /// First block at which we saw the target's shields back up.
    pub ongoing_since_block: Option<u64>,
    /// Shots spent so far trying to open the window by force.
    pub siege_shots: usize,
    /// Consecutive siege rounds that could not fire. `SIEGE_IDLE_ROUNDS` of
    /// them end the expedition.
    pub idle_rounds: usize,
    /// Times the Command Ship has changed ambit to reach a target.
    pub cmd_moves: u32,
    /// After hulls, not ore: shoots everything it can — Command Ship, then the
    /// planetary shield, then the rest — and proves the raid as soon as it opens.
    pub hunt: bool,
    /// Enemy structs seen go down while we were there.
    pub kills: usize,
    /// Enemy structs alive at the last look.
    pub last_alive: Vec<String>,
    /// Why it is over, once it is: the fleet has been told to come home and is
    /// tracked until it is seen there. A recall that fails is tried again.
    pub returning: Option<String>,
    /// Seen away from its own planet at least once. Until then a read that
    /// finds it at home means the move has not landed, not that the raid is over.
    pub left_home: bool,
    /// When the running proof was first found gone. A completion is given
    /// `PROOF_SETTLE_MS` to land before the proof is solved again.
    pub proof_ended_ms: Option<f64>,
    pub note: String,
}

/// One scored raid target.
// No struct-level Default: a candidate without a player is not a candidate,
// so `player_id` is required and every other field defaults on its own.
#[derive(Debug, Clone, Serialize, serde::Deserialize)]
pub struct Candidate {
    pub player_id: crate::mcp::types::PlayerId,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub guild_id: String,
    #[serde(default)]
    pub planet_id: String,
    #[serde(default)]
    pub fleet_id: String,
    /// The prize — a raid takes all of it.
    #[serde(default)]
    pub stored_ore: f64,
    /// Ore left in the target PLANET's crust. A raid dies if the defender
    /// re-planets, and a planet is exhaustible — see the `gate` that reads this.
    #[serde(default)]
    pub planet_ore_remaining: f64,
    /// A fleet already parked at the target, if any. Someone else's raid.
    #[serde(default)]
    pub occupied_by: Option<String>,
    #[serde(default)]
    pub planetary_shield: u64,
    /// Minutes until the raid proof decays to `raid_difficulty`.
    #[serde(default)]
    pub raid_minutes: f64,
    #[serde(default)]
    pub vulnerable: bool,
    #[serde(default)]
    pub vulnerability_reason: String,
    #[serde(default)]
    pub command_struct: Option<String>,
    /// The ambit the target's Command Ship STANDS in. A Command Ship may sit in
    /// any of water/land/air/space, and a raider that cannot put a viable shot
    /// into that ambit has flown out for nothing — see `dispatch`.
    #[serde(default)]
    pub command_ambit: String,
    #[serde(default)]
    pub defenders_on_cmd: usize,
    /// Occupied fleet slots — a crude but effective measure of return fire.
    #[serde(default)]
    pub enemy_fleet_structs: usize,
    #[serde(default)]
    pub last_action_block: u64,
    #[serde(default)]
    pub blocks_since_action: u64,
    /// Hours since this player last took part in any raid, either side, if
    /// within `RAID_REST_HOURS`. `None` = rested.
    #[serde(default)]
    pub raided_hours_ago: Option<f64>,
    /// One we hunt: see `hunt_guilds` and `hunt_bots_only`.
    #[serde(default)]
    pub hunted: bool,
    /// Known to be a replicant. Asked only of a hunted guild's members.
    #[serde(default)]
    pub replicant: bool,
    /// Structs standing at the target, per ambit (land, water, air, space):
    /// what a hunt could kill there.
    #[serde(default)]
    pub structs_by_ambit: [usize; 4],
    #[serde(default)]
    pub score: f64,
    /// `None` = GO. `Some(reason)` = NO-GO, shown verbatim on the board.
    #[serde(default)]
    pub blocked_by: Option<String>,
}

impl Candidate {
    pub fn structs(&self) -> usize {
        self.structs_by_ambit.iter().sum()
    }
}

pub fn target_board() -> Vec<Candidate> {
    ensure_restored();
    BOARD.lock().map(|b| b.clone()).unwrap_or_default()
}

pub fn active_expeditions() -> Vec<Expedition> {
    ensure_restored();
    ACTIVE.lock().map(|a| a.values().cloned().collect()).unwrap_or_default()
}

// ───────────────────────────── pure scoring ─────────────────────────────────

/// Blocks until a raid proof against a planet with `shield` decays to
/// `difficulty`. The chain's decay is
/// `difficulty = 64 − floor(log10(age)/log10(range) × 63)` with `range` = the
/// planet's `planetaryShield`, so the inverse is `age = shield^((64−d)/63)`.
/// A shield of 125 therefore reaches difficulty 1 at age 125 blocks, which is
/// exactly what the docs state.
pub fn raid_ready_blocks(shield: u64, difficulty: u64) -> f64 {
    let range = shield.max(2) as f64; // log10(1) = 0 would divide by zero
    let d = difficulty.clamp(1, 64) as f64;
    range.powf((64.0 - d) / 63.0)
}

/// The same figure in wall-clock minutes.
pub fn raid_ready_minutes(shield: u64, difficulty: u64) -> f64 {
    raid_ready_blocks(shield, difficulty) * crate::chain_clock::block_secs() / 60.0
}

/// Score a candidate 0..100 under `cfg`. Pure — no chain, no clock.
///
/// Each term is normalised to 0..1 and then weighted, and the total is divided
/// by the sum of the weights, so re-weighting changes the *ordering* without
/// silently moving the `min_score` goalposts.
pub fn score(c: &Candidate, cfg: &AutoRaidConfig) -> f64 {
    score_with(c, cfg, &crate::mcp::combat_lists::get(), now_millis())
}

/// [`score`] on a given set of lists at `now` (r24 D5: a doctrine version's,
/// for a re-pick of a recorded scan). Pure.
pub fn score_with(c: &Candidate, cfg: &AutoRaidConfig, lists: &crate::mcp::combat_lists::CombatLists, now: f64) -> f64 {
    let ore_term = (c.stored_ore.max(0.0) + 1.0).ln() / (ORE_SCALE + 1.0).ln();
    // An open window is a raid we can start proving on arrival; a closed one
    // is a siege first. Partial credit only when this posture will siege —
    // a cautious loop cannot use a closed window at all.
    let opening_term = if c.vulnerable {
        1.0
    } else if cfg.sieges() {
        0.4
    } else {
        0.0
    };
    // Defensive pressure: registered defenders on the Command Ship, the size of
    // the fleet that would shoot back, and how long the proof keeps us exposed
    // (the shield is a timer, not a defence — a 325 shield is ~40 minutes on
    // station). Scored, never gated: the richest targets in the record were
    // the best defended.
    let pressure = ((c.defenders_on_cmd as f64) / 8.0
        + (c.enemy_fleet_structs as f64) / 16.0
        + c.raid_minutes.max(0.0) / 120.0)
        .min(1.0);
    let weakness_term = 1.0 - pressure;
    // Personal grudge or standing priority on the whole guild, whichever the
    // operator has set higher.
    let grudge_term = if c.hunted {
        1.0
    } else {
        lists.heat_at(c.player_id.as_str(), now).max(lists.weight_of(Some(&c.guild_id))).min(1.0)
    };

    // A hunt is after hulls: what stands there is the prize, and an open
    // window is nothing to it, so the prize takes both weights.
    let (prize, opening) = if c.hunted {
        let kill_term = (c.structs() as f64 / KILL_SCALE).min(1.0);
        (kill_term, kill_term)
    } else {
        (ore_term, opening_term)
    };
    let terms = [
        (cfg.w_ore, prize),
        (cfg.w_opening, opening),
        (cfg.w_weakness, weakness_term),
        (cfg.w_grudge, grudge_term),
    ];
    let total_w: f64 = terms.iter().map(|(w, _)| w.max(0.0)).sum();
    if total_w <= 0.0 {
        return 0.0;
    }
    let sum: f64 = terms.iter().map(|(w, t)| w.max(0.0) * t.clamp(0.0, 1.0)).sum();
    (100.0 * sum / total_w).clamp(0.0, 100.0)
}

/// Hard gates, evaluated BEFORE the score so nothing can outrank a veto.
/// Returns `None` for GO, or the reason it's a NO-GO.
/// Does this player's PROFILE let it fly raids?
///
/// Replaces three separate `role == Raider` literals. The built-in `raider`
/// profile sets `raids: true` and nothing else does, so the reading is
/// unchanged until an author says otherwise — but a player can now define, say,
/// a productive profile that also raids, without a new enum variant.
fn raids(p: &crate::mcp::virtual_players::VirtualPlayer) -> bool {
    crate::mcp::profile::for_player(p.profile.as_deref(), Some(p.role))
        .capabilities
        .raids
}

/// May Raid send this player now: it raids, and Raid is not off for it.
fn may_send(p: &crate::mcp::virtual_players::VirtualPlayer) -> bool {
    raids(p) && !p.player_id.as_deref().is_some_and(|id| crate::mcp::order_players::off("raid", id))
}

/// Is this player denied the rest because it is hunted?
fn skips_rest(c: &Candidate, cfg: &AutoRaidConfig) -> bool {
    c.hunted && cfg.hunt_skips_rest
}

pub fn gate(c: &Candidate, cfg: &AutoRaidConfig, cooldown_remaining_mins: f64) -> Option<String> {
    gate_with(c, cfg, cooldown_remaining_mins, &crate::mcp::combat_lists::get())
}

/// [`gate`] on a given set of lists (r24 D5: a doctrine version's). Pure but
/// for our own team, which no version changes.
pub fn gate_with(c: &Candidate, cfg: &AutoRaidConfig, cooldown_remaining_mins: f64, lists: &crate::mcp::combat_lists::CombatLists) -> Option<String> {
    // Friend-or-foe first: our own accounts, allied guilds and protected players
    // are never targets, whatever they're holding.
    if lists.vetoes(c.player_id.as_str(), Some(&c.guild_id)) {
        return Some("vetoed (own team, allied guild, or protected)".into());
    }
    if c.planet_id.is_empty() {
        return Some("no planet".into());
    }
    // r24 D7: Patrol is hunting and Raid sends nothing else.
    if cfg.hunt_only && !cfg.hunt_guilds.is_empty() && !c.hunted {
        return Some("hunting: Patrol sends no other raids".into());
    }
    // Anyone who raided or was raided in the last day is left alone. Humans
    // are slower than bots; back-to-back raids are no fun to play against.
    // The hunted get no such courtesy when the operator says so.
    if let Some(h) = c.raided_hours_ago.filter(|h| !skips_rest(c, cfg) && *h < RAID_REST_HOURS) {
        return Some(format!(
            "resting — in a raid {:.0} h ago, off-limits for {:.0} h more",
            h,
            (RAID_REST_HOURS - h).max(1.0)
        ));
    }
    // A hunted replicant is worth flying to for its structs alone, or for a
    // raid that is open to finish. A person, when hunted too, still has to be
    // holding something.
    if c.hunted && c.replicant {
        if c.structs() == 0 && !c.vulnerable {
            return Some("nothing standing to kill".into());
        }
    } else if c.stored_ore < cfg.min_ore {
        return Some(format!("ore {:.0} < min_ore {:.0}", c.stored_ore, cfg.min_ore));
    }
    // Someone is already parked here. A planet runs ONE raid at a time — and
    // as of chain v0.21.0 the enemy-fleet queue is CAPPED at one: a second
    // arrival is turned around and sent home by the chain itself. The trip is
    // a pure loss — travel out and back with the raider's OWN planet exposed
    // the whole time.
    if let Some(fid) = &c.occupied_by {
        return Some(format!("fleet {fid} is already raiding here — a second fleet is inert"));
    }
    // A raid that never opens never wins (0 of 63 in the record). Cautious
    // will not open one itself, so it only flies at windows already open; the
    // other postures siege, which is where 20 of the last 24 successes came
    // from.
    if !cfg.sieges() && !c.vulnerable && !c.hunted {
        return Some("shields up — cautious posture raids only open windows".into());
    }
    if cooldown_remaining_mins > 0.0 {
        return Some(format!("target cooldown, {:.0} min left", cooldown_remaining_mins));
    }
    None
}

/// What stopped the most targets, as a player reads it. `gate` is the first
/// word of a [`gate`] reason (`ore 0 < min_ore 15` → `ore`). Pure.
pub fn gate_cause(gate: &str) -> String {
    match gate.trim_end_matches(':') {
        "ore" => "too little ore".into(),
        "resting" => "resting".into(),
        "vetoed" => "protected".into(),
        "fleet" | "our" => "already being raided".into(),
        "shields" => "shields up".into(),
        "target" => "on cooldown".into(),
        "raid" => "raid history unread".into(),
        "no" => "no planet".into(),
        "nothing" | "hunting" => "nothing standing to kill".into(),
        other => other.to_string(),
    }
}

/// Raid's line when a scan sends nothing, in targets and causes:
/// `400 targets · 354 too little ore · 46 under score 35`. `top` is the
/// gate that stopped the most and how many; `low_score` passed every gate
/// and scored under `min_score`. Pure.
pub fn funnel_words(scanned: usize, top: Option<(&str, usize)>, low_score: usize, min_score: f64) -> String {
    let targets = if scanned == 1 { "1 target".to_string() } else { format!("{scanned} targets") };
    let mut parts = vec![targets];
    if let Some((gate, n)) = top {
        parts.push(format!("{n} {}", gate_cause(gate)));
    }
    if low_score > 0 {
        parts.push(format!("{low_score} under score {min_score}"));
    }
    parts.join(" \u{b7} ")
}

// ── r24 D2: which doctrine rule a gate is ───────────────────────────────────

/// The rule a [`gate`] reason belongs to (Raider · 1, 2, 3, 7 …). Pure;
/// `None` for a reason that is no rule of the doctrine (no planet, no record).
pub fn gate_rule(why: &str) -> Option<&'static str> {
    use crate::mcp::telemetry::rule;
    let w = why.trim_start();
    Some(if w.starts_with("vetoed") {
        rule::RAID_VETO
    } else if w.starts_with("resting") {
        rule::RAID_REST
    } else if w.starts_with("ore ") {
        rule::RAID_OPEN_WINDOW
    } else if w.starts_with("nothing standing to kill") || w.starts_with("hunting:") {
        rule::PATROL_HUNT
    } else if w.starts_with("fleet ") && w.contains("already raiding") || w.starts_with("our own raid is under way") {
        rule::RAID_ONE_PER_PLANET
    } else if w.starts_with("shields up") {
        rule::RAID_SIEGE
    } else if w.starts_with("target cooldown") {
        rule::RAID_COOLDOWN
    } else {
        return None;
    })
}

/// What held a candidate this scan: its gate's rule, else the score floor.
/// Pure.
pub fn held_by(c: &Candidate, cfg: &AutoRaidConfig) -> Option<(&'static str, String)> {
    match c.blocked_by.as_deref() {
        Some(why) => gate_rule(why).map(|r| (r, why.to_string())),
        None if c.score < cfg.min_score => Some((
            crate::mcp::telemetry::rule::RAID_MIN_SCORE,
            format!("score {:.0}, under {:.0}", c.score, cfg.min_score),
        )),
        None => None,
    }
}

/// The rule that sends a raid at this target: a hunt is Patrol's, an open
/// window Raider · 3's, a shut one the siege's. Pure.
pub fn send_rule(c: &Candidate) -> &'static str {
    use crate::mcp::telemetry::rule;
    if c.hunted {
        rule::PATROL_HUNT
    } else if c.vulnerable {
        rule::RAID_OPEN_WINDOW
    } else {
        rule::RAID_SIEGE
    }
}

// ── P5-R: Rivals first (N1), the raid cap (N9), Call off ───────────────────

/// A candidate's pick rank, compared before the score: `(hunt, rival)`. A
/// hunt outranks everyone (Patrol); with `rivals_first` on, a Rival outranks
/// every other pick. Pure: `rival` is the caller's read of the Rival list.
/// The weights (`w_grudge`) play no part.
pub fn rank_key(c: &Candidate, cfg: &AutoRaidConfig, rival: bool) -> (u8, u8) {
    (hunt_rank(c), u8::from(cfg.rivals_first && rival))
}

/// The Order's picks in the order it takes them: candidates every gate passed
/// (`blocked_by` none) and scoring at least `min_score`, by [`rank_key`] then
/// score. Pure. Gates are applied before this, so a Rival a gate dropped (or a
/// Protected player, vetoed by [`gate`]) never appears.
pub fn ordered_picks<'a>(board: &'a [Candidate], cfg: &AutoRaidConfig, rival: &dyn Fn(&str) -> bool) -> Vec<&'a Candidate> {
    let mut out: Vec<&Candidate> = board.iter().filter(|c| c.blocked_by.is_none() && c.score >= cfg.min_score).collect();
    out.sort_by(|a, b| {
        rank_key(b, cfg, rival(b.player_id.as_str()))
            .cmp(&rank_key(a, cfg, rival(a.player_id.as_str())))
            .then(b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal))
            .then(a.planet_id.cmp(&b.planet_id))
    });
    out
}

/// Raids in flight (not coming home), every one: the loop's and the manual
/// ones sent with [`raid_now`] or the Raid Ticket (N9, §8d 18).
pub fn in_flight() -> usize {
    ensure_restored();
    ACTIVE.lock().map(|a| a.values().filter(|e| e.returning.is_none()).count()).unwrap_or(0)
}

/// `3 in flight, max 2`: the Raid Order's state detail at the cap (the row
/// reads `blocked by raids · 3 in flight, max 2`). Pure.
pub fn cap_words(in_flight: usize, max: usize) -> String {
    format!("{in_flight} in flight, max {max}")
}

/// The cap's block on the Raid Order right now, if it binds.
pub fn cap_block() -> Option<String> {
    let max = get().max_concurrent_raids;
    let n = in_flight();
    (n >= max).then(|| cap_words(n, max))
}

// ── Follow-up · the routing table's `Our raid at risk` row (B14:3) ──────────

/// Why a raid of ours may not land.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Risk {
    /// The defender's shields are back up: the raid clock stopped at this block.
    Shut(u64),
    /// A siege round found no shot at the Command Ship.
    NoShot,
}

/// `Raid 2-8812 · window shut at block 2,591,370 · Tollan-3`. Pure.
pub fn risk_words(planet: &str, raider: &str, risk: Risk) -> String {
    let why = match risk {
        Risk::Shut(b) => format!("window shut at block {}", crate::mcp::ticket::fmt_block(b)),
        Risk::NoShot => format!("siege · no shot · gives up after {SIEGE_IDLE_ROUNDS} scans"),
    };
    format!("Raid {planet} · {why} · {raider}")
}

/// Fire the row once per raid and risk (Alert, Sound, OS as routed).
fn raid_at_risk(ex: &Expedition, risk: Risk) {
    let kind = match risk {
        Risk::Shut(_) => "shut",
        Risk::NoShot => "no_shot",
    };
    let cause = format!("{}@{}:{kind}", ex.target_planet, ex.started_ms as u64);
    let words = risk_words(&ex.target_planet, &crate::mcp::feed::name_of(&ex.raider_player), risk);
    crate::notifications::fire("raid_at_risk", &cause, &words, Some(&ex.target_planet), true);
}

/// Register an expedition. The one way a raid enters the in-flight set,
/// whoever sent it.
pub(crate) fn record_expedition(ex: Expedition) {
    if let Ok(mut a) = ACTIVE.lock() {
        a.insert(ex.raider_player.clone(), ex);
    }
}

#[cfg(test)]
pub(crate) fn forget_expedition(raider: &str) {
    if let Ok(mut a) = ACTIVE.lock() {
        a.remove(raider);
    }
}

/// The gates under `cfg` for a candidate already scored, with the target
/// cooldown and our own raid under way read live (the posture preview's
/// re-run). `raided_hours_ago` is the scan's.
pub fn gate_now(c: &Candidate, cfg: &AutoRaidConfig) -> Option<String> {
    let mut g = gate(c, cfg, cooldown_remaining_mins(&c.planet_id, cfg.target_cooldown_mins, c.hunted && c.structs() > 0));
    if g.is_none() && ACTIVE.lock().map(|a| a.values().any(|e| e.target_planet == c.planet_id)).unwrap_or(false) {
        g = Some("our own raid is under way here".into());
    }
    g
}

/// ▲ Call off: the raid at `fleet_or_planet` comes home now. Supervise then
/// tracks it until it is seen there. Returns the expedition called off.
pub async fn call_off(app: &tauri::AppHandle, fleet_or_planet: &str) -> Result<Expedition, String> {
    ensure_restored();
    let ex = ACTIVE
        .lock()
        .ok()
        .and_then(|a| {
            a.values()
                .find(|e| e.returning.is_none() && (e.fleet_id == fleet_or_planet || e.target_planet == fleet_or_planet))
                .cloned()
        })
        .ok_or_else(|| format!("no raid of ours in flight at {fleet_or_planet}"))?;
    if let Ok(mut a) = ACTIVE.lock() {
        if let Some(e) = a.get_mut(&ex.raider_player) {
            e.returning = Some("left".into());
            e.note = "left".into();
        }
    }
    persist_memory();
    send_home(app, &ex).await?;
    Ok(ex)
}

// ─────────────────────────────── the loop ───────────────────────────────────

pub async fn tick(app_handle: &tauri::AppHandle, force: bool) {
    let cfg = get();
    if !cfg.enabled {
        return;
    }
    let now = now_millis();
    if !force {
        let due = {
            let mut last = LAST_SCAN.lock().unwrap();
            let due = now - *last >= (cfg.interval_secs as f64) * 1000.0;
            if due {
                *last = now;
            }
            due
        };
        if !due {
            hunt_tick(app_handle, &cfg, now).await;
            return;
        }
    } else if let Ok(mut last) = LAST_SCAN.lock() {
        *last = now;
    }
    if RUNNING.swap(true, Ordering::SeqCst) {
        return;
    }
    let gen = RUN_GEN.load(Ordering::SeqCst);
    let run = crate::mcp::telemetry::LoopRun::start("auto_raid");
    ensure_restored();
    scan(app_handle, &cfg, &run).await;
    persist_memory();
    if RUN_GEN.load(Ordering::SeqCst) != gen {
        run.finish_stale(Some("invalidated by watchdog reset mid-scan".into()));
        return;
    }
    run.finish(None);
    if run.errors.load(Ordering::Relaxed) == 0 {
        crate::mcp::loop_util::report_clean_scan();
    }
    RUNNING.store(false, Ordering::SeqCst);
}

/// Between scans: one supervise pass while a hunt is under way, so a fleet
/// shoots as often as its charge allows instead of once a scan.
async fn hunt_tick(app: &tauri::AppHandle, cfg: &AutoRaidConfig, now: f64) {
    let hunting =
        ACTIVE.lock().map(|a| a.values().any(|e| e.hunt && e.returning.is_none())).unwrap_or(false);
    if !hunting {
        return;
    }
    {
        let mut last = LAST_HUNT_ROUND.lock().unwrap();
        if now - *last < HUNT_ROUND_SECS * 1000.0 {
            return;
        }
        *last = now;
    }
    if RUNNING.swap(true, Ordering::SeqCst) {
        return;
    }
    let gen = RUN_GEN.load(Ordering::SeqCst);
    let run = crate::mcp::telemetry::LoopRun::start("auto_raid");
    supervise(app, &CosmosClient::new(), cfg, &run).await;
    persist_memory();
    if RUN_GEN.load(Ordering::SeqCst) != gen {
        run.finish_stale(Some("invalidated by watchdog reset mid-run".into()));
        return;
    }
    run.finish(None);
    RUNNING.store(false, Ordering::SeqCst);
}

/// Has a roster ever been read? An empty board means "nobody in range" only then.
fn roster_known() -> bool {
    ROSTER.lock().map(|r| !r.1.is_empty()).unwrap_or(false)
}

/// Read, score and gate one batch of targets, best first, and keep it as the
/// target board. Sends nobody: `scan` sends from what this returns, and
/// [`look_now`] only looks.
async fn look(client: &CosmosClient, cfg: &AutoRaidConfig) -> Result<Vec<Candidate>, &'static str> {
    crate::mcp::perception::maybe_refresh(client);
    crate::mcp::loop_util::ensure_perception(client, "auto_raid", 120_000.0).await;
    let roster = refresh_roster(client).await;
    if roster.is_empty() {
        return Ok(Vec::new());
    }
    let batch = with_hunted(hunted_members(cfg), next_batch(&roster, EVALUATE_PER_SCAN));

    // Who fought in the last day. Without it we cannot tell a resting player
    // from a fresh one, so no new raid goes out — expeditions already in
    // flight were supervised above and carry on. Hunted guilds that do not rest
    // stay raidable without it.
    let recent = recent_raiders(client).await;
    if recent.is_none() && (cfg.hunt_guilds.is_empty() || !cfg.hunt_skips_rest) {
        return Err("raid history unavailable — not dispatching until resting players are known");
    }

    // ── Phase B: evaluate + score. ──
    let client_c = client.clone();
    // Defender counts come from the GRASS-fed snapshot, built once per scan.
    // This was one guild `/struct-defender/protected` read per candidate
    // with a Command Ship — ~200 a minute, fetched before any gate.
    let defenders = std::sync::Arc::new(crate::mcp::perception::defender_counts());
    let mut board: Vec<Candidate> = crate::mcp::loop_util::map_concurrent(
        batch,
        crate::mcp::capacity::reads_fanout(),
        move |(pid, guild)| {
            let client = client_c.clone();
            let defenders = defenders.clone();
            async move { evaluate(&client, &pid, &guild, defenders.as_ref().as_ref()).await }
        },
    )
    .await
    .into_iter()
    .flatten()
    .collect();

    mark_hunted(client, cfg, &mut board).await;
    let under_way: std::collections::HashSet<String> =
        ACTIVE.lock().map(|a| a.values().map(|e| e.target_planet.clone()).collect()).unwrap_or_default();
    let now = now_millis();
    for c in board.iter_mut() {
        c.raided_hours_ago = recent
            .as_ref()
            .and_then(|r| r.get(c.player_id.as_str()))
            .map(|ms| ((now - ms) / 3_600_000.0).max(0.0));
        c.score = score(c, cfg);
        c.blocked_by = gate(c, cfg, cooldown_remaining_mins(&c.planet_id, cfg.target_cooldown_mins, c.hunted && c.structs() > 0));
        if c.blocked_by.is_none() && recent.is_none() && !skips_rest(c, cfg) {
            c.blocked_by = Some("raid history unavailable — resting players unknown".into());
        }
        // With no cooldown to hold it, nothing else keeps a second raider from
        // following the first to a planet that takes one raid.
        if c.blocked_by.is_none() && under_way.contains(&c.planet_id) {
            c.blocked_by = Some("our own raid is under way here".into());
        }
    }
    // P5-R: hunts first, then (Rivals first on) Rivals, then score.
    let rival = |c: &Candidate| crate::mcp::combat_lists::is_rival(c.player_id.as_str());
    board.sort_by(|a, b| {
        a.blocked_by
            .is_some()
            .cmp(&b.blocked_by.is_some())
            .then(rank_key(b, cfg, rival(b)).cmp(&rank_key(a, cfg, rival(a))))
            .then(b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal))
    });
    if let Ok(mut b) = BOARD.lock() {
        *b = board.clone();
    }
    Ok(board)
}

/// One look at the galaxy for targets, sending nobody. For the War room while
/// the Raid Order is off: its own scan keeps the board fresh when it is on.
/// Answers how many it read; a look already under way is not joined by another.
pub async fn look_now() -> Result<usize, String> {
    static LOOKING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    struct Done;
    impl Drop for Done {
        fn drop(&mut self) {
            LOOKING.store(false, Ordering::SeqCst);
        }
    }
    if LOOKING.swap(true, Ordering::SeqCst) {
        return Err("Already looking for targets.".into());
    }
    let _done = Done;
    ensure_restored();
    let cfg = get();
    let board = look(&CosmosClient::new(), &cfg).await?;
    let eligible = board.iter().filter(|c| c.blocked_by.is_none() && c.score >= cfg.min_score).count();
    note_funnel(board.len(), eligible, false, None);
    persist_memory();
    Ok(board.len())
}

async fn scan(
    app: &tauri::AppHandle,
    cfg: &AutoRaidConfig,
    run: &std::sync::Arc<crate::mcp::telemetry::LoopRun>,
) {
    let client = CosmosClient::new();
    let scan_ms = now_millis();
    crate::mcp::combat_lists::prune_expired();

    // Seed the ally veto with our own guild the first time we know it.
    if let Some(g) = crate::game_state::GAME_STATE.read().ok().and_then(|g| g.guild_id.clone()) {
        crate::mcp::combat_lists::seed_own_guild(&g);
    }

    // ── Phase D first: an expedition already in flight outranks new targets. ──
    // Recover anything that was in flight across a restart before supervising,
    // or the raider sits at the enemy planet forever.
    // Once per raider: one whose whereabouts could not be read is asked about
    // again, rather than left standing at an enemy planet until a restart.
    // Not repeated for the rest — a fleet away later on was sent by hand.
    static READOPT: LazyLock<Mutex<Option<Vec<(String, u32)>>>> = LazyLock::new(|| Mutex::new(None));
    let ask = READOPT.lock().map(|r| r.clone()).unwrap_or_default().unwrap_or_else(raider_list);
    if !ask.is_empty() {
        let unread = readopt_expeditions(&client, ask).await;
        if let Ok(mut r) = READOPT.lock() {
            *r = Some(unread);
        }
    }
    supervise(app, &client, cfg, run).await;

    // ── Is there anyone to send? ──
    // Raids are flown only by players whose profile grants `raids`. With none in the
    // registry the loop can never dispatch, whatever the target board says —
    // and it would still report the gate that stopped the most CANDIDATES
    // ("24 stopped at 'ore'"), sending you off to lower min_ore when the real
    // fix is one click of the Armada roster's role control. Report the
    // unconditional blocker first, and skip the scan that cannot be acted on.
    let raider_count = crate::mcp::virtual_players::REGISTRY
        .read()
        .map(|reg| {
            reg.players
                .iter()
                .filter(|p| may_send(p))
                .count()
        })
        .unwrap_or(0);
    if raider_count == 0 {
        run.blocked(
            "no players may raid — assign a profile with the `raids` capability, or switch Raid on for one \
             (Armada → select a player → Set role → raider, or Launch one)",
        );
        return;
    }

    // ── Phase A: candidates. ──
    // Evaluating targets reads each one through `entity()`, which answers
    // from the snapshot only while it is trusted. Before the launch refresh
    // lands (or while it cannot), every target would be a network read: wait
    // for it, bounded, as the economy loops do. In-flight expeditions above
    // were supervised first and never wait on this.
    let board = match look(&client, cfg).await {
        Ok(b) if b.is_empty() && !roster_known() => return,
        Ok(b) => b,
        Err(why) => {
            run.blocked(why);
            return;
        }
    };
    run.players.fetch_add(board.len() as u32, Ordering::Relaxed);
    let rival = |c: &Candidate| crate::mcp::combat_lists::is_rival(c.player_id.as_str());
    // r24 D2: what each gate and the score floor held this scan.
    for c in &board {
        if let Some((rule, why)) = held_by(c, cfg) {
            crate::mcp::telemetry::decision("auto_raid", rule, crate::mcp::telemetry::Outcome::Held, c.planet_id.as_str(), why);
        }
    }

    // ── Phase C: dispatch the best GO, if we have room and a raider. ──
    // Every early return below is a DIFFERENT reason the loop did nothing, and
    // all of them used to leave the loop reporting "running normally" — 13 runs
    // that scored 25 candidates and dispatched nothing looked identical to a
    // healthy idle loop. Each one now says why (see telemetry::LoopRun::blocked).
    let scanned = board.len();
    // Every candidate that cleared the GATES and the score floor. The gates are
    // absolute — vetoed players, occupied planets, exhausted crusts and closed
    // windows never reach this list — so anything here is a legal raid, and the
    // pick among them is a matter of taste rather than legality.
    let eligible: Vec<&Candidate> = board
        .iter()
        .filter(|c| c.blocked_by.is_none() && c.score >= cfg.min_score)
        .filter(|c| DISPATCH_BACKOFF.ready(&c.planet_id))
        .collect();
    // While a hunted player is raidable, nobody else is picked; the temperament
    // below chooses only within the best rank. The rest stay behind it, in
    // order, for when that pick turns out to be out of reach.
    // P5-R: with Rivals first on, a raidable Rival outranks everyone but a hunt.
    let top_rank = eligible.iter().map(|c| rank_key(c, cfg, rival(c))).max().unwrap_or((0, 0));
    let ranked: Vec<&Candidate> = eligible.iter().copied().filter(|c| rank_key(c, cfg, rival(c)) == top_rank).collect();
    // Raiders choose with a raider's temperament. At temperature 0 this is the
    // top-scoring candidate, exactly as before; warmer spreads our pressure
    // across the board instead of hammering one planet into its cooldown.
    let best = crate::mcp::variance::pick_now(
        &ranked,
        |c| c.score,
        &crate::mcp::variance::for_role(Some(crate::mcp::virtual_players::VPlayerRole::Raider)),
        // TODO(profile): once dispatch resolves its raider before scoring, take
        // the temperament from that player's own profile instead of the role.
    )
    .map(|i| ranked[i])
    .or_else(|| ranked.first().copied())
    .cloned();
    // …and, should that one turn out to be out of reach, the rest in order.
    let others: Vec<Candidate> = eligible
        .iter()
        .filter(|c| best.as_ref().is_none_or(|b| b.planet_id != c.planet_id))
        .take(DISPATCH_TRIES - 1)
        .map(|c| (*c).clone())
        .collect();
    {
        let mut tally: std::collections::HashMap<&str, usize> = std::collections::HashMap::new();
        for c in &board {
            if let Some(why) = c.blocked_by.as_deref() {
                *tally.entry(why.split_whitespace().next().unwrap_or(why)).or_default() += 1;
            }
        }
        let top = tally.iter().max_by_key(|(_, n)| **n).map(|(k, n)| (*k, *n));
        note_funnel(scanned, eligible.len(), best.is_some(), top);
    }
    let Some(target) = best else {
        if scanned == 0 {
            run.blocked("no targets in range this scan");
        } else {
            // Name the gate that actually stopped the most targets — "25
            // blocked" is not actionable, "all 25 hold less than min_ore 15" is.
            let mut tally: std::collections::HashMap<&str, usize> = std::collections::HashMap::new();
            let mut passed_gates_but_low_score = 0usize;
            for c in &board {
                match c.blocked_by.as_deref() {
                    Some(why) => {
                        // Collapse "ore 0 < min_ore 15" to its gate name.
                        let key = why.split_whitespace().next().unwrap_or(why);
                        *tally.entry(key).or_default() += 1;
                    }
                    None => passed_gates_but_low_score += 1,
                }
            }
            let top = tally.iter().max_by_key(|(_, n)| **n).map(|(k, n)| (*k, *n));
            run.blocked(funnel_words(scanned, top, passed_gates_but_low_score, cfg.min_score));
        }
        return;
    };

    // N9: every raid in flight counts, a manual one (raid_now) included.
    let in_flight = in_flight();
    if in_flight >= cfg.max_concurrent_raids {
        run.blocked(cap_words(in_flight, cfg.max_concurrent_raids));
        crate::mcp::telemetry::decision(
            "auto_raid",
            send_rule(&target),
            crate::mcp::telemetry::Outcome::Held,
            target.planet_id.as_str(),
            format!("{} raids already out", in_flight),
        );
        return;
    }

    if cfg.autonomy == Autonomy::Advise {
        // N7: the recommendation is a Needs-you row, not a signature.
        crate::mcp::needs_you::note_raid_advise(crate::mcp::needs_you::RaidPlan {
            planet: target.planet_id.clone(),
            owner_name: target.name.clone(),
            ore: target.stored_ore as f64,
            why: target.vulnerability_reason.clone(),
            at_ms: crate::hasher::types::now_millis(),
        });
        crate::mcp::feed::report(
            raid_line(
                format!(
                "GO recommendation: {} ({}) — {:.0} ore, shield {} (~{:.0} min proof), {} defenders, score {:.0}. {}",
                target.name,
                target.planet_id,
                target.stored_ore,
                target.planetary_shield,
                target.raid_minutes,
                target.defenders_on_cmd,
                target.score,
                target.vulnerability_reason
            ),
                &target.planet_id,
            )
            .sev(crate::mcp::feed::Severity::Notice),
        );
        return;
    }

    let room = cfg.max_concurrent_raids - in_flight;
    let mut sent = 0usize;
    for target in std::iter::once(target).chain(others) {
        // Past the first, only another hunt goes out in the same scan.
        if sent > 0 && (!target.hunted || sent >= room.min(HUNT_DISPATCHES)) {
            return;
        }
        match dispatch(app, &client, cfg, &target).await {
            Dispatch::Sent(msg) => {
                sent += 1;
                // r24 D5: the board this send was picked from, for By us · replayed.
                crate::mcp::raid_scans::note_send(scan_ms, &board, &target);
                // r24 D2: the rule that sent it, and Rivals first when it ranked the pick.
                crate::mcp::telemetry::decision("auto_raid", send_rule(&target), crate::mcp::telemetry::Outcome::Fired, target.planet_id.as_str(), msg.clone());
                if !target.hunted && cfg.rivals_first && rival(&target) {
                    crate::mcp::telemetry::decision("auto_raid", crate::mcp::telemetry::rule::RAID_RIVALS_FIRST, crate::mcp::telemetry::Outcome::Fired, target.planet_id.as_str(), format!("{} ranked first · a Rival", target.name));
                }
                run.acted(); // clears any blocked reason from an earlier scan
                run.actions.fetch_add(1, Ordering::Relaxed);
                crate::mcp::feed::report(raid_line(msg, &target.planet_id).sev(crate::mcp::feed::Severity::Important));
                if !target.hunted {
                    return;
                }
            }
            Dispatch::NoRaider(why) => {
                if sent == 0 {
                    run.blocked(why);
                }
                return;
            }
            Dispatch::OutOfReach(why) => {
                DISPATCH_BACKOFF.fail(&target.planet_id);
                run.blocked(why.clone());
                crate::mcp::telemetry::tlog(
                    "auto_raid",
                    crate::mcp::telemetry::Sev::Notice,
                    format!("not dispatched to {}: {why}", target.planet_id),
                );
            }
            Dispatch::Failed(e) => {
                run.errors.fetch_add(1, Ordering::Relaxed);
                run.blocked(format!("dispatch failed: {e}"));
                crate::mcp::telemetry::tlog(
                    "auto_raid",
                    crate::mcp::telemetry::Sev::Warn,
                    format!("dispatch to {} failed: {}", target.planet_id, e),
                );
                return;
            }
        }
    }
}

/// Targets one scan may try before it gives up until the next.
const DISPATCH_TRIES: usize = 5;

enum Dispatch {
    Sent(String),
    /// Nobody can go anywhere; another target will not help.
    NoRaider(String),
    /// Nobody can usefully go HERE; another target may be reachable.
    OutOfReach(String),
    /// The send did not go through for a reason that is not about the target.
    Failed(String),
}

/// Sweep the perception snapshot (or, before it loads, the chain's player
/// list) into a cached roster of non-team candidates. Long-lived
/// (`ROSTER_TTL_SECS`): identity and guild rarely change, and the expensive
/// per-target reads happen in `evaluate`, not here.
async fn refresh_roster(client: &CosmosClient) -> Vec<RosterEntry> {
    {
        // Long-lived only when it came from the chain's pages (the expensive
        // fallback). Built from the trusted snapshot it costs a millisecond,
        // so it follows the snapshot within a minute — new players, guild
        // moves, a veto or an un-veto in the combat lists — instead of
        // holding a six-hour copy of it.
        let ttl_ms = if crate::mcp::perception::trusted() { ROSTER_SNAPSHOT_TTL_MS } else { ROSTER_TTL_SECS * 1000.0 };
        let cache = ROSTER.lock().unwrap();
        if !cache.1.is_empty() && now_millis() - cache.0 < ttl_ms {
            return cache.1.clone();
        }
    }
    let mut out: Vec<RosterEntry> = Vec::new();
    let consider = |out: &mut Vec<RosterEntry>, p: &serde_json::Value| {
        let Some(id) = p.get("id").and_then(|x| x.as_str()) else { return };
        let Ok(pid) = crate::mcp::types::PlayerId::parse(id) else { return };
        // A player with no planet has nothing to raid.
        if p.get("planetId").and_then(|x| x.as_str()).unwrap_or("").is_empty() {
            return;
        }
        let guild = p.get("guildId").and_then(|x| x.as_str()).unwrap_or("").to_string();
        if crate::mcp::combat_lists::is_vetoed(id, Some(&guild)) {
            return;
        }
        out.push((pid, guild));
    };
    // The whole player table is in the perception snapshot (every player,
    // GRASS-fresh); walking the chain's player store in pages of 100 — up to
    // `SWEEP_FALLBACK_PAGES` LCD requests per roster — is only the fallback
    // for a snapshot that has not loaded yet.
    let from_snapshot: Vec<serde_json::Value> =
        crate::mcp::perception::with_snapshot(|s| s.players.values().cloned().collect()).unwrap_or_default();
    if !from_snapshot.is_empty() {
        for p in &from_snapshot {
            consider(&mut out, p);
        }
    } else {
        let mut key: Option<String> = None;
        for _ in 0..SWEEP_FALLBACK_PAGES {
            let Ok(page) = client.list_entities("player", key.as_deref(), Some(100)).await else { break };
            if let Some(arr) = page.get("Player").and_then(|x| x.as_array()) {
                for p in arr {
                    consider(&mut out, p);
                }
            }
            key = page
                .get("pagination")
                .and_then(|x| x.get("next_key"))
                .and_then(|x| x.as_str())
                .filter(|s| !s.is_empty())
                .map(String::from);
            if key.is_none() {
                break;
            }
        }
    }
    // Anyone we hold a grudge against is always a candidate, even if the bounded
    // sweep never reached their page.
    for g in crate::mcp::combat_lists::get().grudges {
        if g.muted || out.iter().any(|(id, _)| id.as_str() == g.player_id) {
            continue;
        }
        let Ok(pid) = crate::mcp::types::PlayerId::parse(&g.player_id) else { continue };
        out.push((pid, g.guild_id.clone().unwrap_or_default()));
    }
    if !out.is_empty() {
        *ROSTER.lock().unwrap() = (now_millis(), out.clone());
    }
    out
}

/// Take the next `n` roster entries round-robin, so a bounded per-scan budget
/// still sweeps the whole galaxy over successive ticks. Grudge-listed players
/// jump the queue — they're the reason the list exists.
fn next_batch(roster: &[RosterEntry], n: usize) -> Vec<RosterEntry> {
    if roster.is_empty() {
        return vec![];
    }
    let n = n.max(1).min(roster.len());
    let mut out: Vec<RosterEntry> = Vec::with_capacity(n);
    let lists = crate::mcp::combat_lists::get();
    for (id, guild) in roster {
        if out.len() >= n {
            break;
        }
        if lists.grudges.iter().any(|g| g.player_id == id.as_str() && !g.muted) {
            out.push((id.clone(), guild.clone()));
        }
    }
    let start = SWEEP_CURSOR.fetch_add(n as u64, Ordering::Relaxed) as usize;
    for i in 0..roster.len() {
        if out.len() >= n {
            break;
        }
        let e = &roster[(start + i) % roster.len()];
        if !out.iter().any(|(id, _)| *id == e.0) {
            out.push(e.clone());
        }
    }
    out
}

const AMBITS: [&str; 4] = ["land", "water", "air", "space"];

/// The struct ids in a planet's or fleet's slots.
fn slot_ids(body: Option<&serde_json::Value>) -> Vec<String> {
    AMBITS
        .iter()
        .filter_map(|a| body?.get(a)?.as_array())
        .flatten()
        .filter_map(|v| v.as_str().filter(|s| !s.is_empty()).map(String::from))
        .collect()
}

/// Occupied slots per ambit of a planet's or fleet's row.
fn slots_by_ambit(body: Option<&serde_json::Value>) -> [usize; 4] {
    AMBITS.map(|a| {
        body.and_then(|b| b.get(a))
            .and_then(|x| x.as_array())
            .map(|arr| arr.iter().filter(|v| v.as_str().is_some_and(|s| !s.is_empty())).count())
            .unwrap_or(0)
    })
}

/// How strongly the hunt prefers this candidate: 2 a hunted replicant, 1 any
/// other hunted player, 0 everyone else.
fn hunt_rank(c: &Candidate) -> u8 {
    match (c.hunted, c.replicant) {
        (true, true) => 2,
        (true, false) => 1,
        _ => 0,
    }
}

/// Every member of a hunted guild who has a planet, straight from the snapshot:
/// the cached roster is hours old and a fleet being launched grows by the minute.
fn hunted_members(cfg: &AutoRaidConfig) -> Vec<RosterEntry> {
    if cfg.hunt_guilds.is_empty() {
        return Vec::new();
    }
    let text = |p: &serde_json::Value, k: &str| p.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
    let members: Vec<(String, String)> = crate::mcp::perception::with_snapshot(|s| {
        s.players
            .values()
            .filter(|p| !text(p, "planetId").is_empty() && cfg.hunts(&text(p, "guildId")))
            .map(|p| (text(p, "id"), text(p, "guildId")))
            .collect()
    })
    .unwrap_or_default();
    members
        .into_iter()
        .filter(|(id, guild)| !crate::mcp::combat_lists::is_vetoed(id, Some(guild)))
        .filter_map(|(id, guild)| crate::mcp::types::PlayerId::parse(&id).ok().map(|p| (p, guild)))
        .collect()
}

/// Hunted players first, then the scan's normal batch without them.
fn with_hunted(mut hunted: Vec<RosterEntry>, batch: Vec<RosterEntry>) -> Vec<RosterEntry> {
    let seen: std::collections::HashSet<_> = hunted.iter().map(|(id, _)| id.clone()).collect();
    hunted.extend(batch.into_iter().filter(|(id, _)| !seen.contains(id)));
    hunted
}

/// player id → is a replicant, with when we asked. A yes is kept for the
/// session; a no is asked again, because a fresh replicant grants and is
/// named a few blocks after it appears.
static REPLICANT_TELLS: LazyLock<Mutex<HashMap<String, (bool, f64)>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
const REPLICANT_NO_TTL_MS: f64 = 60.0 * 60_000.0;

/// Is this account a replicant: has it given ANOTHER player full control of
/// itself? Only its own grant says so. A name a generator could have minted is
/// also a name a person can type, so it decides nothing here.
fn replicant_tell(player_id: &str, permissions: &[serde_json::Value]) -> bool {
    crate::mcp::onboarding_players::replicants_from(permissions).contains_key(player_id)
}

/// Ask the chain. `None` is a read that failed, which is never a yes.
async fn read_replicant(client: &CosmosClient, player_id: &str) -> Option<bool> {
    let perms = client.lcd_get(&format!("/structs/permission/object/{player_id}")).await.ok()?;
    let rows = perms.get("permissionRecords")?.as_array()?;
    Some(replicant_tell(player_id, rows))
}

/// Pure: is a hunted guild's member itself hunted?
fn hunts_member(cfg: &AutoRaidConfig, replicant: bool) -> bool {
    replicant || !cfg.hunt_bots_only
}

/// Fill `replicant` and `hunted` for the members of the guilds we hunt, asking
/// the chain only about accounts not already known. A read that fails is not a
/// yes, and is asked again next scan.
async fn mark_hunted(client: &CosmosClient, cfg: &AutoRaidConfig, board: &mut [Candidate]) {
    let now = now_millis();
    let known = REPLICANT_TELLS.lock().map(|m| m.clone()).unwrap_or_default();
    let ask: Vec<String> = board
        .iter()
        .filter(|c| cfg.hunts(&c.guild_id))
        .map(|c| c.player_id.as_str().to_string())
        .filter(|id| !known.get(id).is_some_and(|(yes, at)| *yes || now - at < REPLICANT_NO_TTL_MS))
        .collect();
    let client_c = client.clone();
    let answers = crate::mcp::loop_util::map_concurrent(ask, crate::mcp::capacity::reads_fanout(), move |id| {
        let client = client_c.clone();
        async move { read_replicant(&client, &id).await.map(|yes| (id, yes)) }
    })
    .await;
    if let Ok(mut m) = REPLICANT_TELLS.lock() {
        for (id, yes) in answers.into_iter().flatten() {
            m.insert(id, (yes, now));
        }
        for c in board.iter_mut() {
            let hunted_guild = cfg.hunts(&c.guild_id);
            c.replicant = hunted_guild && m.get(c.player_id.as_str()).is_some_and(|(yes, _)| *yes);
            c.hunted = hunted_guild && hunts_member(cfg, c.replicant);
        }
    }
    // A hunt is flown for what it can kill, and the chain will not let anyone
    // shoot a struct still being built. A slot count sent raiders back and
    // forth all night to a bot whose last three structs were unbuilt.
    let hunted: Vec<(usize, String, String)> = board
        .iter()
        .enumerate()
        .filter(|(_, c)| c.hunted)
        .map(|(i, c)| (i, c.player_id.as_str().to_string(), c.planet_id.clone()))
        .collect();
    let client_c = client.clone();
    let counts = crate::mcp::loop_util::map_concurrent(hunted, crate::mcp::capacity::reads_fanout(), move |(i, owner, planet)| {
        let client = client_c.clone();
        async move { prey_at(&client, &owner, &planet).await.ok().map(|p| (i, prey_by_ambit(&p))) }
    })
    .await;
    for (i, n) in counts.into_iter().flatten() {
        board[i].structs_by_ambit = n;
    }
}

/// Pure: prey counted per ambit, in `AMBITS` order.
fn prey_by_ambit(prey: &[Prey]) -> [usize; 4] {
    AMBITS.map(|a| {
        let bit = crate::mcp::tools::format::ambit_bit(a);
        prey.iter().filter(|p| p.ambit_bit == bit).count()
    })
}

/// Is this player one we hunt, right now? `None` = could not be read.
async fn is_hunted(client: &CosmosClient, cfg: &AutoRaidConfig, player_id: &str) -> Option<bool> {
    if cfg.hunt_guilds.is_empty() {
        return Some(false);
    }
    let p = client.entity("player", player_id).await.ok()?;
    if !cfg.hunts(p.pointer("/Player/guildId").and_then(|x| x.as_str()).unwrap_or("")) {
        return Some(false);
    }
    if hunts_member(cfg, false) {
        return Some(true);
    }
    if REPLICANT_TELLS.lock().ok()?.get(player_id).is_some_and(|(yes, _)| *yes) {
        return Some(true);
    }
    let yes = read_replicant(client, player_id).await?;
    REPLICANT_TELLS.lock().ok()?.insert(player_id.to_string(), (yes, now_millis()));
    Some(yes)
}

/// Resolve everything the gates and score need for one candidate.
/// Four reads: player, planet, fleet, Command Ship.
/// Only an ACTIVE planet can be moved to or raided (v0.22). An absent status
/// reads as active — older records and partial reads never carried one.
fn planet_is_raidable(planet: &serde_json::Value) -> bool {
    planet
        .pointer("/Planet/status")
        .and_then(|s| s.as_str())
        .map_or(true, |s| s.is_empty() || s == "active")
}

async fn evaluate(
    client: &CosmosClient,
    player_id: &crate::mcp::types::PlayerId,
    guild_id: &str,
    defenders: Option<&std::collections::HashMap<u64, usize>>,
) -> Option<Candidate> {
    use crate::mcp::types::EntityView;
    let pl = client.entity("player", player_id.as_str()).await.ok()?;
    let p = pl.get("Player")?;
    let planet_id = p.get("planetId").and_then(|x| x.as_str()).unwrap_or("").to_string();
    let fleet_id = p.get("fleetId").and_then(|x| x.as_str()).unwrap_or("").to_string();
    if planet_id.is_empty() {
        return None;
    }
    let pv = EntityView::new(&pl);
    let stored_ore = pv.grid_f64("ore");
    let last_action = pv.last_action().get();
    let current_block = crate::game_state::GAME_STATE
        .read()
        .map(|g| g.current_block_height)
        .unwrap_or(0);

    let planet = client.entity("planet", &planet_id).await.ok()?;
    // v0.22: a completed planet is unreachable — FleetMove refuses it as a
    // destination and PlanetRaidComplete refuses to settle there. The owner's
    // `planetId` can still name it until they explore a new one.
    if !planet_is_raidable(&planet) {
        return None;
    }
    let planetary_shield = EntityView::new(&planet).planet_attr_u64("planetaryShield");
    let planet_ore_remaining = EntityView::new(&planet).grid_f64("ore");
    // Is somebody else already raiding here? A planet hosts ONE raid: a second
    // fleet that arrives is completely inert — it creates no raid, cannot
    // attack, and cannot be attacked. Verified live on 2-7324, where a third
    // party's Tank and the defender's Mobile Artillery each rejected the other
    // as "unreachable" while both stood on the planet.
    //
    // The visitor list is left DANGLING when a fleet departs (`locationListLast`
    // keeps naming it), so confirm the fleet is really still there rather than
    // trusting the pointer.
    let occupied_by = match planet
        .get("Planet")
        .and_then(|p| p.get("locationListStart"))
        .and_then(|x| x.as_str())
        .filter(|s| !s.is_empty())
    {
        Some(fid) => client
            .entity("fleet", fid)
            .await
            .ok()
            .filter(|f| {
                f.get("Fleet")
                    .and_then(|x| x.get("locationId"))
                    .and_then(|x| x.as_str())
                    == Some(planet_id.as_str())
            })
            .map(|_| fid.to_string()),
        None => None,
    };

    // ── Vulnerability: the chain's IsDefenderCommandStructVulnerable(), which is
    // the single variable that decides whether a raid can complete at all. ──
    let mut reasons: Vec<&str> = Vec::new();
    let mut command_struct: Option<String> = None;
    let mut command_ambit = String::new();
    let mut enemy_fleet_structs = 0usize;
    let mut structs_by_ambit = slots_by_ambit(planet.get("Planet"));
    if fleet_id.is_empty() {
        reasons.push("no fleet");
    } else if let Ok(fl) = client.entity("fleet", &fleet_id).await {
        let f = fl.get("Fleet");
        let on_station = f.and_then(|x| x.get("status")).and_then(|x| x.as_str()) == Some("onStation")
            && f.and_then(|x| x.get("locationId")).and_then(|x| x.as_str()) == Some(planet_id.as_str());
        if !on_station {
            reasons.push("fleet off-station");
        } else {
            for (n, m) in structs_by_ambit.iter_mut().zip(slots_by_ambit(f)) {
                *n += m;
            }
        }
        for ambit in ["land", "water", "air", "space"] {
            if let Some(arr) = f.and_then(|x| x.get(ambit)).and_then(|a| a.as_array()) {
                enemy_fleet_structs += arr.iter().filter(|v| v.as_str().map(|s| !s.is_empty()).unwrap_or(false)).count();
            }
        }
        command_struct = f
            .and_then(|x| x.get("commandStruct"))
            .and_then(|x| x.as_str())
            .filter(|s| !s.is_empty())
            .map(String::from);
        match &command_struct {
            None => reasons.push("no Command Ship"),
            Some(cs) => {
                if let Ok(e) = client.entity("struct", cs).await {
                    let sa = e.get("structAttributes");
                    command_ambit = e
                        .get("Struct")
                        .and_then(|x| x.get("operatingAmbit"))
                        .and_then(|x| x.as_str())
                        .unwrap_or("")
                        .to_string();
                    if let Some(i) = AMBITS.iter().position(|a| *a == command_ambit).filter(|_| on_station) {
                        structs_by_ambit[i] += 1;
                    }
                    if crate::mcp::loop_util::parse_bool(sa.and_then(|x| x.get("isDestroyed"))) {
                        reasons.push("Command Ship destroyed");
                    } else if !crate::mcp::loop_util::parse_bool(sa.and_then(|x| x.get("isOnline"))) {
                        reasons.push("Command Ship offline");
                    }
                }
            }
        }
    }
    let vulnerable = !reasons.is_empty();

    // Defenders registered on the Command Ship — what a siege would have to strip.
    let defenders_on_cmd = match (&command_struct, defenders) {
        (Some(cs), Some(counts)) => crate::mcp::types::StructId::parse(cs)
            .map(|s| counts.get(&s.index()).copied().unwrap_or(0))
            .unwrap_or(0),
        // No snapshot installed yet: ask the guild, as before.
        (Some(cs), None) => client
            .guild
            .struct_defender_by_protected(cs, 1)
            .await
            .map(|p| p.items.len())
            .unwrap_or(0),
        (None, _) => 0,
    };

    Some(Candidate {
        player_id: player_id.clone(),
        name: p
            .get("name")
            .and_then(|x| x.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or(player_id.as_str())
            .to_string(),
        guild_id: guild_id.to_string(),
        planet_id,
        fleet_id,
        stored_ore,
        planet_ore_remaining,
        occupied_by,
        planetary_shield,
        raid_minutes: raid_ready_minutes(planetary_shield, RAID_PROOF_DIFFICULTY),
        vulnerable,
        vulnerability_reason: if vulnerable {
            format!("VULNERABLE — {}", reasons.join(", "))
        } else {
            "shields up (Command Ship online, fleet on station)".to_string()
        },
        command_struct,
        command_ambit,
        defenders_on_cmd,
        enemy_fleet_structs,
        last_action_block: last_action,
        blocks_since_action: crate::mcp::types::Block::new(current_block).since(crate::mcp::types::Block::new(last_action)),
        raided_hours_ago: None,
        hunted: false,
        replicant: false,
        structs_by_ambit,
        score: 0.0,
        blocked_by: None,
    })
}

/// One raid seen in the history: (planet, raiding fleet, newest event ms).
type RaidSighting = (String, Option<String>, f64);

/// Pure: fold `raid_status` activity rows into one sighting per
/// (planet, fleet), keeping only events at or after `horizon_ms`. Every status
/// counts — a raid that was turned back still put both players through it.
fn raid_sightings(rows: &[serde_json::Value], horizon_ms: f64) -> Vec<RaidSighting> {
    let text = |v: Option<&serde_json::Value>| {
        v.and_then(|x| x.as_str()).map(str::trim).filter(|s| !s.is_empty()).map(String::from)
    };
    let mut newest: HashMap<(String, Option<String>), f64> = HashMap::new();
    for row in rows {
        if text(row.get("category")).as_deref() != Some("raid_status") {
            continue;
        }
        let Some(ms) = text(row.get("time"))
            .as_deref()
            .and_then(crate::mcp::raid_view::parse_guild_time)
        else {
            continue;
        };
        if ms < horizon_ms {
            continue;
        }
        // `detail` arrives as an object or as a JSON string, by route.
        let detail = match row.get("detail") {
            Some(serde_json::Value::String(s)) => serde_json::from_str(s).unwrap_or_default(),
            Some(v) => v.clone(),
            None => serde_json::Value::Null,
        };
        let Some(planet) = text(row.get("planet_id")).or_else(|| text(detail.get("planet_id"))) else {
            continue;
        };
        let e = newest.entry((planet, text(detail.get("fleet_id")))).or_insert(ms);
        *e = e.max(ms);
    }
    newest.into_iter().map(|((p, f), ms)| (p, f, ms)).collect()
}

/// Every player who took part in a raid — the fleet's owner and the planet's
/// owner — in the last `RAID_REST_HOURS`, with the time of their newest one.
/// `None` when the history cannot be read and the last good read is too old
/// to trust; the caller must not dispatch on a guess.
async fn recent_raiders(client: &CosmosClient) -> Option<HashMap<String, f64>> {
    let now = now_millis();
    {
        let cache = RAID_HISTORY.lock().unwrap();
        if cache.0 > 0.0 && now - cache.0 < RAID_HISTORY_TTL_SECS * 1000.0 {
            return Some(cache.1.clone());
        }
    }
    let horizon = now - RAID_REST_HOURS * 3_600_000.0;
    let stale_fallback = || {
        let cache = RAID_HISTORY.lock().unwrap();
        (cache.0 > 0.0 && now - cache.0 < RAID_HISTORY_MAX_AGE_SECS * 1000.0).then(|| cache.1.clone())
    };

    // The feed is newest-first (time DESC), so walk until a page reaches past
    // the horizon. Hitting the page cap first means the day held more raids
    // than we read — the oldest few hours are then unknown, and treated so.
    let mut rows: Vec<serde_json::Value> = Vec::new();
    let mut reached_horizon = false;
    for page in 1..=RAID_HISTORY_MAX_PAGES {
        let p = match client.guild.planet_activity_by_category("raid_status", page).await {
            Ok(p) => p,
            Err(e) => {
                crate::mcp::telemetry::tlog(
                    "auto_raid",
                    crate::mcp::telemetry::Sev::Warn,
                    format!("raid history page {page} failed: {e}"),
                );
                return stale_fallback();
            }
        };
        let oldest = p
            .items
            .iter()
            .filter_map(|r| r.get("time").and_then(|t| t.as_str()))
            .filter_map(crate::mcp::raid_view::parse_guild_time)
            .fold(f64::INFINITY, f64::min);
        let more = p.has_more;
        rows.extend(p.items);
        if !more || oldest < horizon {
            reached_horizon = true;
            break;
        }
    }
    if !reached_horizon {
        crate::mcp::telemetry::tlog(
            "auto_raid",
            crate::mcp::telemetry::Sev::Warn,
            format!(
                "raid history: {RAID_HISTORY_MAX_PAGES} pages did not reach back {RAID_REST_HOURS} h — \
                 not dispatching"
            ),
        );
        return stale_fallback();
    }

    let mut lookups: Vec<(&'static str, String, f64)> = Vec::new();
    for (planet, fleet, ms) in raid_sightings(&rows, horizon) {
        lookups.push(("planet", planet, ms));
        if let Some(f) = fleet {
            lookups.push(("fleet", f, ms));
        }
    }
    // Owners from the perception snapshot; the chain only for what it lacks.
    let client_o = client.clone();
    let resolved = crate::mcp::loop_util::map_concurrent(
        lookups,
        crate::mcp::capacity::reads_fanout(),
        move |(kind, id, ms)| {
            let client = client_o.clone();
            async move {
                let wrapper = if kind == "planet" { "Planet" } else { "Fleet" };
                let read = |v: &serde_json::Value| {
                    v.get(wrapper)
                        .and_then(|b| b.get("owner"))
                        .and_then(|o| o.as_str())
                        .filter(|s| !s.is_empty())
                        .map(String::from)
                };
                let owner = match crate::mcp::perception::snapshot_entity(kind, &id).as_ref().and_then(read) {
                    Some(o) => Some(o),
                    None => client.entity(kind, &id).await.ok().as_ref().and_then(read),
                };
                owner.map(|p| (p, ms))
            }
        },
    )
    .await;
    let mut out: HashMap<String, f64> = HashMap::new();
    for (player, ms) in resolved.into_iter().flatten() {
        let e = out.entry(player).or_insert(ms);
        *e = e.max(ms);
    }
    *RAID_HISTORY.lock().unwrap() = (now, out.clone());
    Some(out)
}

/// Minutes of cooldown left on a target. The configured cooldown doubles for
/// every consecutive failed attempt on that planet (capped at 2^4 = 16×), so a
/// target we keep bouncing off drifts from two hours to a day and a half
/// instead of being re-flown every two hours forever.
fn cooldown_remaining_mins(planet_id: &str, cooldown_mins: u32, hunted: bool) -> f64 {
    let now = now_millis();
    let streak = FAIL_STREAK
        .lock()
        .ok()
        .and_then(|f| f.get(planet_id).copied())
        .unwrap_or(0)
        .min(MAX_COOLDOWN_DOUBLINGS);
    let effective = if hunted {
        hunt_cooldown_mins(cooldown_mins, streak)
    } else {
        effective_cooldown_mins(cooldown_mins, streak)
    };
    TARGET_COOLDOWN
        .lock()
        .ok()
        .and_then(|m| m.get(planet_id).copied())
        .map(|t| {
            let elapsed_mins = (now - t) / 60_000.0;
            (effective - elapsed_mins).max(0.0)
        })
        .unwrap_or(0.0)
}

/// Pure: the cooldown after `streak` consecutive failures.
pub fn effective_cooldown_mins(cooldown_mins: u32, streak: u32) -> f64 {
    cooldown_mins as f64 * (1u32 << streak.min(MAX_COOLDOWN_DOUBLINGS)) as f64
}

/// Pure: the same for a hunted target. None after a seize; after a failure it
/// is one step shorter, kept only so a planet we cannot take does not eat
/// every raider we have.
pub fn hunt_cooldown_mins(cooldown_mins: u32, streak: u32) -> f64 {
    match streak {
        0 => 0.0,
        n => effective_cooldown_mins(cooldown_mins, n - 1),
    }
}

/// Book the end of an expedition against its target planet.
fn record_outcome(planet_id: &str, won: bool) {
    if won {
        if let Ok(mut h) = HISTORY.lock() {
            h.entry(planet_id.to_string()).or_insert((0, 0)).1 += 1;
        }
        if let Ok(mut f) = FAIL_STREAK.lock() {
            f.remove(planet_id);
        }
    } else if let Ok(mut f) = FAIL_STREAK.lock() {
        *f.entry(planet_id.to_string()).or_insert(0) += 1;
    }
    // The cooldown runs from the END of the attempt, not its dispatch — a
    // 90-minute siege used to come home with most of its cooldown spent.
    if let Ok(mut c) = TARGET_COOLDOWN.lock() {
        c.insert(planet_id.to_string(), now_millis());
    }
}

/// Did the chain already close this expedition as a seize? On `raidSuccessful`
/// the raiding fleet is sent home by the chain, so a fleet found back at its
/// own planet with the raid recorded against it is a win — anything else that
/// ends an expedition is a failure for cooldown purposes.
///
/// Read from the raid_status FEED. This asked `raid/active/fleet`, which only
/// ever returns raids still running, so no win could match and every one was
/// booked as a failure.
async fn expedition_won(client: &CosmosClient, ex: &Expedition) -> bool {
    crate::mcp::guild_api::fetch_all_pages(
        |page| client.guild.planet_activity_by_category("raid_status", page),
        3,
    )
    .await
    .map(|rows| seized(&rows, &ex.target_planet, &ex.fleet_id, ex.started_ms))
    .unwrap_or(false)
}

/// Does the feed hold a `raidSuccessful` by this fleet on this planet since
/// `since_ms`? The time bound keeps an earlier win here from counting twice.
fn seized(rows: &[serde_json::Value], planet_id: &str, fleet_id: &str, since_ms: f64) -> bool {
    rows.iter().any(|row| {
        let detail = match row.get("detail") {
            Some(serde_json::Value::String(s)) => serde_json::from_str(s).unwrap_or(serde_json::Value::Null),
            Some(v) => v.clone(),
            None => serde_json::Value::Null,
        };
        let is = |v: &serde_json::Value, k: &str, want: &str| v.get(k).and_then(|x| x.as_str()) == Some(want);
        is(row, "category", "raid_status")
            && (is(row, "planet_id", planet_id) || is(&detail, "planet_id", planet_id))
            && is(&detail, "fleet_id", fleet_id)
            && is(&detail, "status", "raidSuccessful")
            && row
                .get("time")
                .and_then(|t| t.as_str())
                .and_then(crate::mcp::onboarding::parse_ts)
                .is_some_and(|t| t as f64 >= since_ms)
    })
}

/// A raider's own combat hulls, reduced to what readiness needs. Fleet structs
/// only: planetary structs have no weapon reach and cannot travel.
async fn raider_hulls(
    client: &CosmosClient,
    raider_pid: &str,
    fleet_id: &str,
) -> Vec<crate::mcp::readiness::Hull> {
    let structs = crate::mcp::loop_util::player_structs_cached(
        client,
        raider_pid,
        crate::mcp::loop_util::STRUCTS_CACHE_TTL_MS,
    )
    .await;
    let gs = crate::game_state::GAME_STATE.read().unwrap();
    structs
        .iter()
        .filter(|s| {
            !crate::mcp::loop_util::parse_bool(s.get("is_destroyed"))
                && crate::mcp::loop_util::parse_bool(s.get("is_built"))
                && s.get("location_id").and_then(|x| x.as_str()) == Some(fleet_id)
        })
        .filter_map(|s| {
            let id = s.get("id").and_then(|x| x.as_str())?;
            let t = gs.struct_types.get(&crate::mcp::loop_util::extract_type_id(s))?;
            let stands = s
                .get("operating_ambit")
                .and_then(|x| x.as_str())
                .map(crate::mcp::tools::format::ambit_bit)
                .unwrap_or(0);
            crate::mcp::readiness::Hull::from_type(id, stands, t)
        })
        .collect()
}

/// Send a raider to `target`. Phase C proper: pick an idle raider that can
/// hurt it, move its fleet, and register the expedition for Phase D to
/// supervise. Every idle raider is tried: the preferred one being blind to
/// this target, or refused the move, says nothing about the next.
async fn dispatch(
    app: &tauri::AppHandle,
    client: &CosmosClient,
    cfg: &AutoRaidConfig,
    target: &Candidate,
) -> Dispatch {
    dispatch_with(app, client, cfg, target, None).await
}

/// [`dispatch`], limited to one raider when `only` names it (the Raid
/// Ticket's Lead).
async fn dispatch_with(
    app: &tauri::AppHandle,
    client: &CosmosClient,
    cfg: &AutoRaidConfig,
    target: &Candidate,
    only: Option<&str>,
) -> Dispatch {
    let _ = cfg;
    // F11: a raider named by hand moves from wherever its fleet is, as the
    // chain allows (named_raider); the loop's own pick still sends only idle
    // raiders from home.
    let mut raiders = match only {
        Some(lead) => match named_raider(client, lead).await {
            Ok(r) => vec![r],
            Err(why) => return Dispatch::NoRaider(why),
        },
        None => idle_raiders(client).await,
    };
    // Patrol can be off for a raider that still raids for ore.
    if target.hunted && only.is_none() {
        raiders.retain(|(p, _)| !crate::mcp::order_players::off("patrol", p));
    }
    // A hunt with something standing goes to the raiders that can shoot it; a
    // bare planet whose raid is open needs only someone to arrive and prove it.
    if target.hunted && target.structs() > 0 {
        raiders = by_kill_reach(client, raiders, target).await;
        if raiders.is_empty() && !idle_raiders(client).await.is_empty() {
            return Dispatch::OutOfReach(format!("no idle raider reaches a struct at {}", target.planet_id));
        }
    }
    if raiders.is_empty() {
        return Dispatch::NoRaider(
            "no idle raider available (need a profile with `raids`, a live Command Ship, and a fleet on station)".to_string(),
        );
    }
    let mut last = String::new();
    for (raider_pid, raider_idx) in raiders {
        let Some((fleet_id, home_planet)) = raider_location(client, &raider_pid).await else {
            last = format!("could not resolve {raider_pid}'s fleet");
            continue;
        };

        // Can this raider actually hurt the thing it is being sent to kill?
        // Checked HERE rather than in `gate` because it depends on the raider
        // that was picked, not on the target alone. Not optional: with this
        // check switched off one raider flew 27 round trips to a planet it
        // could not put a shot into, 54 minutes each, and fired nothing.
        if !target.hunted && !target.command_ambit.is_empty() {
            let bit = crate::mcp::tools::format::ambit_bit(&target.command_ambit);
            if bit != 0 {
                let hulls = raider_hulls(client, &raider_pid, &fleet_id).await;
                let r = crate::mcp::readiness::assess(&hulls, bit, true);
                if r.blind_mask & bit != 0 {
                    let posture = r.per_ambit.first().map(|a| a.posture.as_str()).unwrap_or("unreachable");
                    last = format!(
                        "{raider_pid} has no viable shot into {} where {}'s Command Ship sits ({posture}) — \
                         the trip would leave its own planet raidable and never land a hit",
                        target.command_ambit, target.planet_id
                    );
                    continue;
                }
            }
        }

        let sent = crate::mcp::tx_retry::sign_with_retry(
            app,
            raider_idx,
            "/structs.structs.MsgFleetMove",
            json!({ "fleetId": fleet_id, "destinationLocationId": target.planet_id }),
            &format!("auto_raid:{raider_pid}"),
        )
        .await;
        if let Err(e) = &sent {
            if crate::mcp::tx_retry::was_skipped(e) {
                return Dispatch::Failed(e.clone());
            }
            if !crate::mcp::tx_retry::worth_retrying_soon(e) {
                // A verdict on THIS raider's move.
                DISPATCH_BACKOFF.fail(&raider_pid);
                crate::mcp::telemetry::tlog(
                    "auto_raid",
                    crate::mcp::telemetry::Sev::Warn,
                    format!("{raider_pid}'s move to {} refused: {e}", target.planet_id),
                );
                last = format!("{raider_pid}'s move was refused: {e}");
                continue;
            }
            // Nobody heard the outcome, so the fleet may be on its way: it is
            // supervised as if it were, and a second one is not sent after it.
        }

        TARGET_COOLDOWN.lock().unwrap().insert(target.planet_id.clone(), now_millis());
        HISTORY.lock().unwrap().entry(target.planet_id.clone()).or_insert((0, 0)).0 += 1;
        record_expedition(
            Expedition {
                raider_player: raider_pid.clone(),
                raider_index: raider_idx,
                fleet_id,
                home_planet,
                target_planet: target.planet_id.clone(),
                target_player: target.player_id.to_string(),
                started_ms: now_millis(),
                hashing: false,
                ongoing_since_block: None,
                siege_shots: 0,
                idle_rounds: 0,
                cmd_moves: 0,
                hunt: target.hunted,
                kills: 0,
                last_alive: Vec::new(),
                returning: None,
                left_home: false,
                proof_ended_ms: None,
                note: if sent.is_ok() { "en route".into() } else { "en route (move unconfirmed)".into() },
            },
        );
        return match sent {
            Ok(_) => Dispatch::Sent(format!(
                "raider {} dispatched to {} ({}) — {:.0} ore, {}",
                raider_pid,
                target.planet_id,
                target.name,
                target.stored_ore,
                if target.hunted {
                    format!("Patrol: {} structs to kill", target.structs())
                } else {
                    target.vulnerability_reason.clone()
                }
            )),
            Err(e) => Dispatch::Failed(e),
        };
    }
    Dispatch::OutOfReach(last)
}

/// F11 · A raider named by hand (the Raid Ticket). `MsgFleetMove` needs only
/// the owner online and a Command Ship present and online
/// (keeper v0.23.0 msg_server_fleet_move.go, `PlanetMoveReadinessCheck`), from
/// any planet: the fleet need not be home. The app adds one rule of its own:
/// no raid it supervises is live for this raider (leave that one first). A
/// fleet sailing home from an ended raid may be sent on.
async fn named_raider(client: &CosmosClient, lead: &str) -> Result<(String, u32), String> {
    let idx = {
        let reg = crate::mcp::virtual_players::REGISTRY.read().map_err(|_| "the raider registry is unreadable".to_string())?;
        reg.players.iter().find(|p| p.player_id.as_deref() == Some(lead) && raids(p)).map(|p| p.index)
    }
    .ok_or_else(|| format!("{lead} is not a raider (a profile with `raids`)"))?;
    if crate::mcp::order_players::off("raid", lead) {
        return Err(format!("Raid is off for {lead}"));
    }
    let live = ACTIVE.lock().ok().and_then(|a| a.get(lead).filter(|e| e.returning.is_none()).map(|e| e.target_planet.clone()));
    if let Some(at) = live {
        return Err(format!("{lead} is raiding {at} (leave that raid first)"));
    }
    let pl = client.entity("player", lead).await.map_err(|e| format!("couldn't read {lead}: {e}"))?;
    let fleet = pl.pointer("/Player/fleetId").and_then(|x| x.as_str()).unwrap_or("").to_string();
    if fleet.is_empty() {
        return Err(format!("{lead} has no fleet"));
    }
    let fl = client.entity("fleet", &fleet).await.map_err(|e| format!("couldn't read fleet {fleet}: {e}"))?;
    let cmd = fl.pointer("/Fleet/commandStruct").and_then(|x| x.as_str()).unwrap_or("").to_string();
    if cmd.is_empty() {
        return Err(format!("fleet {fleet} has no Command Ship (no_command_struct)"));
    }
    let e = client.entity("struct", &cmd).await.map_err(|e| format!("couldn't read Command Ship {cmd}: {e}"))?;
    let sa = e.get("structAttributes");
    if crate::mcp::loop_util::parse_bool(sa.and_then(|x| x.get("isDestroyed"))) {
        return Err(format!("fleet {fleet} has no Command Ship (no_command_struct)"));
    }
    if !crate::mcp::loop_util::parse_bool(sa.and_then(|x| x.get("isOnline"))) {
        return Err(format!("Command Ship {cmd} is offline (command_offline)"));
    }
    Ok((lead.to_string(), idx))
}

/// Idle raiders, best first: role `Raider`, fleet on station at its own planet, Command
/// Ship alive, and not already on an expedition.
async fn idle_raiders(client: &CosmosClient) -> Vec<(String, u32)> {
    let busy: Vec<String> = ACTIVE.lock().map(|a| a.keys().cloned().collect()).unwrap_or_default();
    let candidates: Vec<(String, u32)> = {
        let Ok(reg) = crate::mcp::virtual_players::REGISTRY.read() else { return Vec::new() };
        reg.players
            .iter()
            .filter(|p| may_send(p))
            .filter_map(|p| p.player_id.clone().map(|id| (id, p.index)))
            .filter(|(id, _)| !busy.contains(id) && DISPATCH_BACKOFF.ready(id))
            .collect()
    };
    // Eligible raiders with the ore they are carrying, so the pick can prefer the
    // one with least to lose. Sending a fleet out makes its OWN planet instantly
    // raidable — verified live on 2-7324: a raider arrived and `blockStartRaid`
    // armed the same block, status straight to `shieldsVulnerable`, even though
    // the absent player's Command Ship was alive and undamaged. Being on station
    // is what protects you, not owning a Command Ship somewhere.
    //
    // So every dispatch trades our own exposure for the target's ore, and a
    // raider sitting on a previous haul is the worst one to send.
    let mut eligible: Vec<(String, u32, f64, bool)> = Vec::new();
    for (pid, idx) in candidates {
        let Ok(pl) = client.entity("player", &pid).await else { continue };
        let p = pl.get("Player");
        let fleet = p.and_then(|x| x.get("fleetId")).and_then(|x| x.as_str()).unwrap_or("");
        if fleet.is_empty() {
            continue;
        }
        let Ok(fl) = client.entity("fleet", fleet).await else { continue };
        let f = fl.get("Fleet");
        if f.and_then(|x| x.get("status")).and_then(|x| x.as_str()) != Some("onStation") {
            continue; // already in the field
        }
        // A raider with no Command Ship can neither move nor raid.
        let cmd = f.and_then(|x| x.get("commandStruct")).and_then(|x| x.as_str()).unwrap_or("");
        if cmd.is_empty() {
            continue;
        }
        // ONLINE, not merely undestroyed. A Command Ship that has been rebuilt
        // but whose BUILD proof has not landed sits at `status: 1`
        // (materialized) — `commandStruct` is populated and `isDestroyed` is
        // false, yet the chain refuses the move with "fleet (9-X) needs an
        // online command struct before deploy". Checking only `isDestroyed`
        // picked such a raider and burned a transaction on a certain reject.
        match client.entity("struct", cmd).await {
            Ok(e) => {
                let sa = e.get("structAttributes");
                if crate::mcp::loop_util::parse_bool(sa.and_then(|x| x.get("isDestroyed")))
                    || !crate::mcp::loop_util::parse_bool(sa.and_then(|x| x.get("isOnline")))
                {
                    continue;
                }
            }
            Err(_) => continue,
        }
        let ore = crate::mcp::loop_util::parse_f64(
            pl.get("gridAttributes").and_then(|g| g.get("ore")),
        );
        // Does this raider actually carry the siege kit its doctrine assumes?
        // Mobile Artillery (8) grinds a defended Command Ship with ZERO
        // attrition (counter-immune); the Battleship (2) is the only
        // armour-piercing hull. A raider without either pays 2+ HP per landed
        // shot to stacked counters and loses Tanks every 2-3 shots — the
        // dispatch itself is what should notice, not the siege after arrival.
        let siege_kit = crate::mcp::loop_util::scan_player_structs(client, &pid)
            .await
            .0
            .iter()
            .filter(|s| !crate::mcp::loop_util::parse_bool(s.get("is_destroyed")))
            .filter_map(|s| s.get("type").map(|t| t.to_string().trim_matches('"').to_string()))
            .any(|t| t == "8" || t == "2");
        eligible.push((pid, idx, ore, siege_kit));
    }
    // Siege-equipped first, then least ore at risk; ties keep registry order.
    // A preference rather than a hard gate so a young fleet still raids while
    // auto_build converges it toward RAIDER_LOADOUT.
    eligible.sort_by(|a, b| {
        b.3.cmp(&a.3)
            .then(a.2.partial_cmp(&b.2).unwrap_or(std::cmp::Ordering::Equal))
    });
    eligible.into_iter().map(|(pid, idx, _, _)| (pid, idx)).collect()
}

async fn raider_location(client: &CosmosClient, pid: &str) -> Option<(String, String)> {
    let pl = client.entity("player", pid).await.ok()?;
    let p = pl.get("Player")?;
    let fleet = p.get("fleetId").and_then(|x| x.as_str())?.to_string();
    let planet = p.get("planetId").and_then(|x| x.as_str())?.to_string();
    Some((fleet, planet))
}

/// Re-adopt expeditions that were in flight when the app last stopped.
///
/// `ACTIVE` is in-memory, and so is the PoW task queue — so a restart mid-raid
/// loses both. On-chain the consequences persist: the raid window stays armed
/// and the raider's fleet stays parked at the target, but nothing is grinding a
/// proof and nothing is watching for the abort conditions. Observed live: an
/// app restart during a raid left the window open at `blockStartRaid` with the
/// raider stranded at the enemy planet indefinitely.
///
/// Reality is the source of truth, so reconcile against it rather than trying
/// to persist our own bookkeeping: any Raider whose fleet is somewhere other
/// than its own planet is, by definition, on an expedition. Re-created entries
/// carry `hashing: false`, which is exactly what makes `supervise` restart the
/// proof (or abort and sail home) on the very next pass.
///
/// Returns the raiders that could not be read, to be asked about again.
async fn readopt_expeditions(client: &CosmosClient, raiders: Vec<(String, u32)>) -> Vec<(String, u32)> {
    let mut unread = Vec::new();
    for (pid, idx) in raiders {
        if ACTIVE.lock().map(|a| a.contains_key(&pid)).unwrap_or(true) {
            continue; // already tracked
        }
        let Some((fleet_id, home_planet)) = raider_location(client, &pid).await else {
            unread.push((pid, idx));
            continue;
        };
        let Ok(fl) = client.entity("fleet", &fleet_id).await else {
            unread.push((pid, idx));
            continue;
        };
        let where_now = fl
            .get("Fleet")
            .and_then(|x| x.get("locationId"))
            .and_then(|x| x.as_str())
            .unwrap_or_default()
            .to_string();
        if where_now.is_empty() || where_now == home_planet {
            continue; // at home — nothing in flight
        }
        let target_player = client
            .entity("planet", &where_now)
            .await
            .ok()
            .and_then(|e| {
                e.get("Planet")
                    .and_then(|p| p.get("owner"))
                    .and_then(|x| x.as_str())
                    .map(str::to_string)
            })
            .unwrap_or_default();
        let hunt = is_hunted(client, &get(), &target_player).await.unwrap_or(false);
        ACTIVE.lock().unwrap().insert(
            pid.clone(),
            Expedition {
                raider_player: pid.clone(),
                raider_index: idx,
                fleet_id,
                home_planet,
                target_planet: where_now.clone(),
                target_player,
                // Unknown — treat as just-started so the wall-clock abort gives
                // the re-adopted raid a full window rather than killing it at
                // once for time it may never have spent.
                started_ms: now_millis(),
                hashing: false,
                ongoing_since_block: None,
                siege_shots: 0,
                idle_rounds: 0,
                cmd_moves: 0,
                hunt,
                kills: 0,
                last_alive: Vec::new(),
                returning: None,
                left_home: true,
                proof_ended_ms: None,
                note: "re-adopted after restart".into(),
            },
        );
        crate::mcp::telemetry::tlog(
            "auto_raid",
            crate::mcp::telemetry::Sev::Notice,
            format!("re-adopted in-flight expedition: {pid} is at {where_now}, not home"),
        );
    }
    unread
}

fn raider_list() -> Vec<(String, u32)> {
    crate::mcp::virtual_players::REGISTRY
        .read()
        .map(|reg| {
            reg.players
                .iter()
                .filter(|p| raids(p))
                .filter_map(|p| p.player_id.clone().map(|id| (id, p.index)))
                .collect()
        })
        .unwrap_or_default()
}

/// Raiders whose recall did not go through.
static RECALL_BACKOFF: LazyLock<crate::mcp::loop_util::Backoff> =
    LazyLock::new(|| crate::mcp::loop_util::Backoff::new(60_000.0, 10.0 * 60_000.0));
/// Targets a dispatch could not be made to, and raiders whose move was refused.
static DISPATCH_BACKOFF: LazyLock<crate::mcp::loop_util::Backoff> =
    LazyLock::new(|| crate::mcp::loop_util::Backoff::new(10.0 * 60_000.0, 2.0 * 3_600_000.0));

/// Order the fleet home. Backs off from the moment it is asked, so a recall
/// that was accepted has time to land before it is asked again.
async fn send_home(app: &tauri::AppHandle, ex: &Expedition) -> Result<(), String> {
    RECALL_BACKOFF.fail(&ex.raider_player);
    crate::mcp::tx_retry::sign_with_retry(
        app,
        ex.raider_index,
        "/structs.structs.MsgFleetMove",
        json!({ "fleetId": ex.fleet_id, "destinationLocationId": ex.home_planet }),
        // NOT `auto_raid:` — this is the deadline-bound retreat.
        // See tx_gate::classify.
        &format!("auto_raid_abort:{}", ex.raider_player),
    )
    .await
    .map(|_| ())
}

/// Phase D — watch every expedition: start the proof when the clock arms, and
/// pull the fleet home the moment the window closes or the raider is in danger.
async fn supervise(
    app: &tauri::AppHandle,
    client: &CosmosClient,
    cfg: &AutoRaidConfig,
    run: &std::sync::Arc<crate::mcp::telemetry::LoopRun>,
) {
    let expeditions: Vec<Expedition> = ACTIVE.lock().map(|a| a.values().cloned().collect()).unwrap_or_default();
    let current_block = crate::game_state::GAME_STATE
        .read()
        .map(|g| g.current_block_height)
        .unwrap_or(0);

    // Hunts shoot first, all at once: each is a fleet with its own charge, and
    // signed one after another sixteen of them would take minutes a round.
    // A hunt ends the moment its target stops being one we hunt: the setting
    // was turned off, or this is no bot and we hunt only those. It comes home without
    // another shot. Unread fires nothing this round.
    let mut hunts: Vec<Expedition> = Vec::new();
    let mut called_off: std::collections::HashSet<String> = Default::default();
    for e in expeditions.iter().filter(|e| e.hunt && e.returning.is_none()) {
        match is_hunted(client, cfg, &e.target_player).await {
            Some(true) => hunts.push(e.clone()),
            Some(false) => {
                called_off.insert(e.raider_player.clone());
            }
            None => {}
        }
    }
    let (app_c, client_c) = (app.clone(), client.clone());
    let mut rounds: HashMap<String, HuntRound> =
        crate::mcp::loop_util::map_concurrent(hunts, 16, move |ex| {
            let (app, client) = (app_c.clone(), client_c.clone());
            async move { (ex.raider_player.clone(), hunt_round(&app, &client, &ex).await) }
        })
        .await
        .into_iter()
        .collect();

    for mut ex in expeditions {
        // ── Coming home. ── Tracked until it is SEEN there: a recall that
        // failed used to be discarded and the fleet forgotten, stranded at the
        // enemy planet with its own planet raidable until the app restarted.
        if let Some(why) = ex.returning.clone() {
            let Ok(fl) = client.entity("fleet", &ex.fleet_id).await else { continue };
            let here = fl.get("Fleet").and_then(|f| f.get("locationId")).and_then(|x| x.as_str()).unwrap_or_default();
            if here == ex.home_planet {
                RECALL_BACKOFF.clear(&ex.raider_player);
                ACTIVE.lock().unwrap().remove(&ex.raider_player);
            } else if RECALL_BACKOFF.ready(&ex.raider_player) {
                if let Err(e) = send_home(app, &ex).await {
                    crate::mcp::telemetry::tlog(
                        "auto_raid",
                        crate::mcp::telemetry::Sev::Warn,
                        format!("{} is still at {here} ({why}); recall failed, will retry: {e}", ex.raider_player),
                    );
                }
            }
            continue;
        }

        let elapsed_mins = (now_millis() - ex.started_ms) / 60_000.0;

        // ── Abort conditions, cheapest first. ──
        let mut abort: Option<String> = None;
        // Set when the chain has already closed the raid in our favour and
        // sent the fleet home — the expedition is over, not aborted.
        let mut won = false;
        // Nothing of theirs is left that we can shoot: going straight back
        // would fire at nothing.
        let mut hunted_out = false;
        if elapsed_mins > cfg.give_up_after_mins as f64 {
            abort = Some(format!("gave up after {} min", cfg.give_up_after_mins));
            crate::mcp::telemetry::decision("auto_raid", crate::mcp::telemetry::rule::RAID_GIVE_UP, crate::mcp::telemetry::Outcome::Fired, ex.target_planet.as_str(), format!("called home after {} min", cfg.give_up_after_mins));
        }
        if called_off.contains(&ex.raider_player) {
            abort = Some("no longer hunted".into());
        }
        // A raider without a Command Ship can neither raid nor move; the
        // expedition is over. There is deliberately no "recall at N HP" rule:
        // hulls are the raid's budget (operator doctrine), our winning raids
        // lost none, and our losses were decided by the defender's response,
        // not by how early we ran.
        if abort.is_none() {
            if let Ok(fl) = client.entity("fleet", &ex.fleet_id).await {
                let cmd = fl
                    .get("Fleet")
                    .and_then(|x| x.get("commandStruct"))
                    .and_then(|x| x.as_str())
                    .unwrap_or("");
                if cmd.is_empty() {
                    abort = Some("raider Command Ship lost".into());
                } else if let Ok(e) = client.entity("struct", cmd).await {
                    let sa = e.get("structAttributes");
                    if crate::mcp::loop_util::parse_bool(sa.and_then(|x| x.get("isDestroyed"))) {
                        abort = Some("raider Command Ship destroyed".into());
                    }
                }
                // The chain sends a fleet home the moment its raid seizes (and
                // turns a second arrival around). A fleet found back at its
                // own planet is therefore an expedition that has ENDED, and
                // the raid record says how. Before this, a win sat here as a
                // "siege" that could not fire until the give-up timer ran out,
                // and was then booked as a failure.
                let mut where_now = fl
                    .get("Fleet")
                    .and_then(|x| x.get("locationId"))
                    .and_then(|x| x.as_str())
                    .unwrap_or_default()
                    .to_string();
                // The snapshot can still show a fleet at home seconds after
                // it left. Ending the trip on that read forgets a fleet that
                // is on its way, and nothing watches it again (2-91554: two
                // and a half hours parked there with its own planet open).
                // So "home" is asked of the chain before it ends anything.
                if abort.is_none() && where_now == ex.home_planet {
                    match client.query_entity("fleet", &ex.fleet_id).await {
                        Ok(chain) => {
                            where_now = chain
                                .pointer("/Fleet/locationId")
                                .and_then(|x| x.as_str())
                                .unwrap_or_default()
                                .to_string();
                        }
                        Err(_) => {
                            ACTIVE.lock().unwrap().insert(ex.raider_player.clone(), ex);
                            continue;
                        }
                    }
                }
                if where_now != ex.home_planet {
                    ex.left_home = true;
                }
                // Seen at home before it was ever seen away: the move has not
                // happened yet. Give it a few minutes before calling it off.
                if abort.is_none()
                    && where_now == ex.home_planet
                    && !ex.left_home
                    && elapsed_mins < DEPARTURE_GRACE_MINS
                {
                    ex.note = "departing".into();
                    ACTIVE.lock().unwrap().insert(ex.raider_player.clone(), ex);
                    continue;
                }
                if abort.is_none() && where_now == ex.home_planet {
                    won = expedition_won(client, &ex).await;
                    abort = Some(if won {
                        "raid seized — fleet home".into()
                    } else {
                        "fleet already home (chain closed the raid)".into()
                    });
                }
            }
        }

        // ── Hunting. ── A hunt shoots every round it can — the Command Ship
        // first (its death opens the raid), then whatever feeds the planetary
        // shield (each kill makes our own proof easier), then the rest — and
        // still finishes the raid: the proof starts the moment the clock arms,
        // whatever ore the target holds, and the shooting goes on while it runs.
        let mut hunt_shot = false;
        let mut hunt_spent = false;
        if abort.is_none() && ex.hunt {
            let round = rounds
                .remove(&ex.raider_player)
                .unwrap_or_else(|| HuntRound { did: Hunt::Waiting, ..Default::default() });
            ex.kills += round.kills;
            if let Some(alive) = &round.alive {
                ex.last_alive = alive.clone();
            }
            match round.did {
                Hunt::Fired => {
                    ex.siege_shots += 1;
                    ex.idle_rounds = 0;
                    hunt_shot = true;
                    crate::mcp::telemetry::decision("auto_raid", crate::mcp::telemetry::rule::PATROL_HUNT, crate::mcp::telemetry::Outcome::Fired, ex.target_planet.as_str(), "hunt shot");
                    run.actions.fetch_add(1, Ordering::Relaxed);
                }
                Hunt::Moved => {
                    ex.cmd_moves += 1;
                    crate::mcp::telemetry::decision("auto_raid", crate::mcp::telemetry::rule::RAID_CMD_MOVE, crate::mcp::telemetry::Outcome::Fired, ex.target_planet.as_str(), "Command Ship moved into reach");
                    ex.idle_rounds = 0;
                    hunt_shot = true;
                }
                Hunt::Waiting => {}
                Hunt::Nothing => ex.idle_rounds += 1,
            }
            hunt_spent = round.alive.as_ref().is_some_and(|a| a.is_empty()) || ex.idle_rounds >= HUNT_IDLE_ROUNDS;
            ex.note = format!("Patrol — {} killed, {} left, {} shots", ex.kills, ex.last_alive.len(), ex.siege_shots);
        }

        // ── The raid clock. `blockStartRaid == 0` means either no raider is
        // present or the defender isn't vulnerable — the chain collapses both
        // into one value, so a zero after we've arrived means shields are back. ──
        if abort.is_none() {
            // The shield comes back with the clock because the raid proof's
            // difficulty decays over `planetaryShield` blocks — see
            // `start_raid_proof`, which needs it as the decay RANGE.
            // Unread is not "clock unset": that counts toward giving up, and
            // would recall a fleet whose proof is grinding. Try next scan.
            let Ok(planet) = client.entity("planet", &ex.target_planet).await else {
                ACTIVE.lock().unwrap().insert(ex.raider_player.clone(), ex);
                continue;
            };
            let (clock, shield) = {
                let v = crate::mcp::types::EntityView::new(&planet);
                (v.planet_block("blockStartRaid").get(), v.planet_attr_u64("planetaryShield"))
            };
            if clock == 0 && ex.hunt {
                // The hunt round is the siege: the Command Ship is its first
                // target. A closed clock with nothing built standing is a
                // Command Ship being rebuilt — wait for it and shoot it the
                // moment it stands (the give-up timer still bounds the wait).
                // Things standing that nothing of ours can shoot: the raid
                // cannot be opened from here.
                if ex.last_alive.is_empty() {
                    ex.idle_rounds = 0;
                    ex.note = format!("Patrol — waiting for the Command Ship rebuild, {} killed", ex.kills);
                    ACTIVE.lock().unwrap().insert(ex.raider_player.clone(), ex);
                    continue;
                }
                if hunt_spent && !hunt_shot {
                    abort = Some(format!(
                        "Patrol over, {} killed, {} shots — the raid could not be opened",
                        ex.kills, ex.siege_shots
                    ));
                    hunted_out = true;
                } else {
                    ACTIVE.lock().unwrap().insert(ex.raider_player.clone(), ex);
                    continue;
                }
            } else if clock == 0 {
                // Siege: the clock stays unset while the defender's Command Ship
                // is up, so every posture but cautious spends the trip trying to
                // take it down rather than waiting out the timer. Bounded by
                // `give_up_after_mins` — and by the raider's ability to fire at
                // all: a round that cannot shoot is counted, and three in a row
                // end the trip. That is the failure the record is full of.
                if cfg.sieges() {
                    match siege_round(app, client, &ex).await {
                        Siege::Fired => {
                            crate::mcp::telemetry::decision("auto_raid", crate::mcp::telemetry::rule::RAID_SIEGE, crate::mcp::telemetry::Outcome::Fired, ex.target_planet.as_str(), "siege shot at the Command Ship");
                            ex.siege_shots += 1;
                            ex.idle_rounds = 0;
                            ex.note = format!("siege — {} shots spent", ex.siege_shots);
                            ACTIVE.lock().unwrap().insert(ex.raider_player.clone(), ex);
                            continue;
                        }
                        Siege::Moved(ambit) => {
                            ex.cmd_moves += 1;
                            crate::mcp::telemetry::decision("auto_raid", crate::mcp::telemetry::rule::RAID_CMD_MOVE, crate::mcp::telemetry::Outcome::Fired, ex.target_planet.as_str(), format!("Command Ship moved to {ambit}"));
                            ex.idle_rounds = 0;
                            ex.note = format!("siege — Command Ship moved to {ambit}");
                            ACTIVE.lock().unwrap().insert(ex.raider_player.clone(), ex);
                            continue;
                        }
                        Siege::Idle => {}
                    }
                    ex.idle_rounds += 1;
                    if ex.idle_rounds == 1 {
                        raid_at_risk(&ex, Risk::NoShot);   // Follow-up
                    }
                    if ex.idle_rounds >= SIEGE_IDLE_ROUNDS {
                        abort = Some(format!(
                            "siege cannot fire — {} scans without a viable shot at the Command Ship",
                            ex.idle_rounds
                        ));
                    } else {
                        ex.note = format!("siege — waiting for a shot ({}/{})", ex.idle_rounds, SIEGE_IDLE_ROUNDS);
                    }
                } else {
                    if ex.ongoing_since_block.is_none() {
                        raid_at_risk(&ex, Risk::Shut(current_block));   // Follow-up
                    }
                    let since = *ex.ongoing_since_block.get_or_insert(current_block);
                    if current_block.saturating_sub(since) > ONGOING_GRACE_BLOCKS {
                        abort = Some("defender restored shields (raid clock unset)".to_string());
                    }
                }
            } else {
                ex.ongoing_since_block = None;
                ex.idle_rounds = 0; // consecutive, not lifetime
                // ── Slot ownership. A planet runs ONE raid, and the chain
                // auto-promotes the next co-located fleet in the SAME block
                // when the holder leaves — ignoring team. An armed clock does
                // NOT mean it is OUR raid: if another fleet holds the slot our
                // fleet is inert here (attacks rejected both directions) and
                // any proof we grind can never land. Observed live 2026-08-13:
                // an armed window transferred to a co-located sibling fleet
                // with no proof running, which sat for 31 minutes and lost its
                // Command Ship to the defender's response.
                let slot_holder = client
                    .guild
                    .planet_raid_active_by_planet(&ex.target_planet)
                    .await
                    .ok()
                    .and_then(|raid| {
                        let r = raid.as_array().and_then(|a| a.first()).cloned().unwrap_or(raid);
                        r.get("fleet_id").and_then(|x| x.as_str()).map(String::from)
                    });
                if let Some(holder) = slot_holder {
                    if holder != ex.fleet_id {
                        // Kill our proof if one is grinding — it can never land.
                        if ex.hashing {
                            use crate::hasher::types::TaskRegistry;
                            use std::sync::Arc as StdArc;
                            use tauri::Manager;
                            if let Some(reg) = app.try_state::<StdArc<TaskRegistry>>() {
                                if let Some((_, h)) = reg.tasks.remove(&ex.fleet_id) {
                                    h.cancel.store(true, std::sync::atomic::Ordering::SeqCst);
                                }
                            }
                        }
                        abort = Some(format!(
                            "raid slot held by {holder} — our fleet is inert here"
                        ));
                    }
                }
                // A proof that is no longer running has usually just been SIGNED:
                // the completion is landing, and the snapshot still shows the
                // clock armed and the fleet away for a few seconds more. Re-issuing
                // on that read solved and sent a second proof after nearly every
                // win (24 of 78 completions, all refused). So the chain is asked
                // first: a fleet it has sent home won. Only a proof gone a while
                // with the fleet still out there is re-issued.
                if abort.is_none() && ex.hashing && !proof_running(app, &ex.fleet_id) {
                    let ended = *ex.proof_ended_ms.get_or_insert_with(now_millis);
                    let chain_home = match client.query_entity("fleet", &ex.fleet_id).await {
                        Ok(f) => Some(
                            f.pointer("/Fleet/locationId").and_then(|x| x.as_str()) == Some(ex.home_planet.as_str()),
                        ),
                        Err(_) => None,
                    };
                    match proof_ended_verdict(chain_home, now_millis() - ended) {
                        ProofEnded::Won => {
                            won = true;
                            abort = Some("raid seized — fleet home".into());
                        }
                        ProofEnded::Settling => {
                            ex.note = "raid proof submitted — waiting for the chain".into();
                            ACTIVE.lock().unwrap().insert(ex.raider_player.clone(), ex);
                            continue;
                        }
                        ProofEnded::Lost => {}
                    }
                }
                if abort.is_none() && ex.hashing && !proof_running(app, &ex.fleet_id) {
                    ex.hashing = false;
                    ex.proof_ended_ms = None;
                    crate::mcp::telemetry::tlog(
                        "auto_raid",
                        crate::mcp::telemetry::Sev::Warn,
                        format!(
                            "{}: raid proof ended without seizing {} — re-issuing",
                            ex.raider_player, ex.target_planet
                        ),
                    );
                }
                if abort.is_none() && !ex.hashing {
                    let target =
                        raid_difficulty_target(client, &ex.raider_player, &ex.fleet_id, shield).await;
                    match start_raid_proof(app, &ex, clock, target).await {
                        Ok(()) => {
                            ex.hashing = true;
                            ex.proof_ended_ms = None;
                            ex.note = "raid proof running".into();
                            run.actions.fetch_add(1, Ordering::Relaxed);
                            crate::mcp::feed::report(
                                raid_line(
                                    format!(
                                        "{}: raid clock armed at {} — proof started against {}",
                                        ex.raider_player, ex.target_planet, ex.target_player
                                    ),
                                    &ex.target_planet,
                                )
                                .sev(crate::mcp::feed::Severity::Important),
                            );
                        }
                        Err(e) => crate::mcp::telemetry::tlog(
                            "auto_raid",
                            crate::mcp::telemetry::Sev::Warn,
                            format!("{}: raid proof failed to start: {}", ex.raider_player, e),
                        ),
                    }
                } else if abort.is_none() && cfg.sieges() && !ex.hunt {
                    // (A hunt already shot this round, shield structs first.)
                    // Proof grinding: keep shooting the defender's
                    // planetary-shield structs — the raid difficulty is a decay
                    // range tracking the LIVE shield, so every kill shortens our
                    // own proof (and 1-61 does exactly this to us).
                    let spent = shield_grind_round(app, client, &ex).await;
                    if spent > 0 {
                        ex.siege_shots += spent;
                        crate::mcp::telemetry::decision("auto_raid", crate::mcp::telemetry::rule::RAID_SHIELD_GRIND, crate::mcp::telemetry::Outcome::Fired, ex.target_planet.as_str(), format!("{spent} shield hulls shot"));
                    }
                }
            }
        }

        match abort {
            Some(why) => {
                // Always bring the fleet home: a raider left standing at an
                // enemy planet is a queued loss, and its own planet is raidable
                // for as long as it is away. Skipped only when the chain has
                // already returned it.
                record_outcome(&ex.target_planet, won);
                crate::mcp::raid_scans::note_end(&ex, won);
                if ex.kills > 0 && !hunted_out {
                    // Killing is what it went for: not a failure to back off from.
                    if let Ok(mut f) = FAIL_STREAK.lock() {
                        f.remove(&ex.target_planet);
                    }
                }
                let at_home = why.contains("home");
                let failed = if at_home { None } else { send_home(app, &ex).await.err() };
                let said = match &failed {
                    None => format!("{} recalled from {} — {}", ex.raider_player, ex.target_planet, why),
                    Some(e) => format!("{} could not be recalled from {} ({}), retrying: {}", ex.raider_player, ex.target_planet, why, e),
                };
                crate::mcp::feed::report(raid_line(said.clone(), &ex.target_planet).sev(crate::mcp::feed::Severity::Notice));
                if at_home {
                    ACTIVE.lock().unwrap().remove(&ex.raider_player);
                } else {
                    ex.note = format!("returning — {why}");
                    ex.returning = Some(why);
                    ACTIVE.lock().unwrap().insert(ex.raider_player.clone(), ex);
                }

            }
            None => {
                ACTIVE.lock().unwrap().insert(ex.raider_player.clone(), ex);
            }
        }
    }
}

/// One round of the siege kill-chain: fire the raider's own co-located structs
/// at the defender's Command Ship (or, when a same-ambit blocker shields it, at
/// that blocker first — `structs_strike`'s STRIP phase). Killing the Command
/// Ship is what arms the raid clock.
///
/// When nothing reaches that target, our own Command Ship goes to it: the one
/// hull that can stand in any ambit and shoots whatever shares it. Only where
/// it would win the whole exchange — see [`crate::mcp::command_ship`].
///
/// Only the raider's own structs take part: they are the ones parked at the
/// target planet, and the whole point of the raider role is that these are the
/// hulls we can afford to lose.
async fn siege_round(
    app: &tauri::AppHandle,
    client: &CosmosClient,
    ex: &Expedition,
) -> Siege {
    // Re-resolve the defender's Command Ship each round: it may have been
    // rebuilt, or already killed by the previous round.
    let Ok(pl) = client.entity("player", &ex.target_player).await else { return Siege::Idle };
    let fleet = pl
        .get("Player")
        .and_then(|p| p.get("fleetId"))
        .and_then(|x| x.as_str())
        .filter(|s| !s.is_empty());
    let Some(fleet) = fleet else { return Siege::Idle };
    let Ok(fl) = client.entity("fleet", fleet).await else { return Siege::Idle };
    let cmd = fl
        .get("Fleet")
        .and_then(|f| f.get("commandStruct"))
        .and_then(|x| x.as_str())
        .filter(|s| !s.is_empty());
    let Some(cmd) = cmd else { return Siege::Idle }; // already down — the clock should arm
    if client
        .entity("struct", cmd)
        .await
        .map(|e| {
            crate::mcp::loop_util::parse_bool(e.get("structAttributes").and_then(|a| a.get("isDestroyed")))
        })
        .unwrap_or(false)
    {
        return Siege::Idle;
    }

    // Kill-chain: you cannot damage the Command Ship through a living
    // SAME-AMBIT blocker — the blocker absorbs everything, even counter-immune
    // artillery fire. The doc used to CLAIM this walk happened; now it does.
    // (1-61's Tank blocker ate seven straight MA shots aimed at his CMD.)
    let fire_at = match crate::mcp::tools::strike::resolve_fire_target(client, cmd).await {
        Ok((t, phase, note)) => {
            if phase == "STRIP" {
                crate::mcp::telemetry::tlog(
                    "auto_raid",
                    crate::mcp::telemetry::Sev::Info,
                    format!("siege kill-chain for {}: {}", ex.raider_player, note),
                );
            }
            t
        }
        // Pruned = already destroyed: there is nothing to shoot.
        Err(e) if crate::mcp::cosmos_client::is_absent_object(&e) => return Siege::Idle,
        Err(_) => cmd.to_string(),
    };
    match fire_best_at(app, client, ex, &fire_at, "siege", true).await {
        Shot::Fired => Siege::Fired,
        Shot::NoReach if ex.cmd_moves < crate::mcp::command_ship::MAX_MOVES => {
            let ship = crate::mcp::command_ship::Ship {
                player: &ex.raider_player,
                index: ex.raider_index,
                fleet: &ex.fleet_id,
                planet: &ex.target_planet,
                component: "auto_raid",
                context: format!("auto_raid_siege:{}", ex.raider_player),
            };
            match crate::mcp::command_ship::bring(app, client, &ship, &fire_at).await {
                Some(ambit) => Siege::Moved(ambit),
                None => Siege::Idle,
            }
        }
        Shot::NoReach => Siege::Idle,
        Shot::Failed | Shot::Unheard => Siege::Idle,
    }
}

enum Siege {
    Fired,
    /// Our Command Ship changed ambit to reach the target; it fires next round.
    Moved(&'static str),
    Idle,
}

enum Shot {
    Fired,
    /// Nothing of the raider's can hit it from where it stands.
    NoReach,
    /// Nobody heard the answer, or our own gate held it back: not a verdict.
    Unheard,
    Failed,
}

#[derive(Default)]
struct HuntRound {
    did: Hunt,
    /// Enemy structs standing when the round began. `None` = could not be read.
    alive: Option<Vec<String>>,
    /// Of those standing last round, how many have been destroyed since.
    kills: usize,
}

#[derive(Default, PartialEq, Debug)]
enum Hunt {
    Fired,
    Moved,
    /// On charge, or on a service that did not answer: not a round that found
    /// nothing to shoot.
    Waiting,
    #[default]
    Nothing,
}

/// One enemy struct a hunt could shoot.
#[derive(Debug, Clone)]
struct Prey {
    id: String,
    hp: f64,
    ambit_bit: u64,
    hidden: bool,
    defense: crate::mcp::combat::DefenseProfile,
    /// What killing it does for the raid: 2 the Command Ship (its death opens
    /// the raid), 1 a planetary-shield contributor (its death eases our proof),
    /// 0 neither.
    rank: u8,
}

/// Every built, living struct of `owner`'s at `planet`, from the snapshot.
async fn prey_at(client: &CosmosClient, owner: &str, planet: &str) -> Result<Vec<Prey>, String> {
    let p = client.entity("planet", planet).await?;
    let mut ids = slot_ids(p.get("Planet"));
    let pl = client.entity("player", owner).await?;
    let mut command: Option<String> = None;
    if let Some(fid) = pl.pointer("/Player/fleetId").and_then(|x| x.as_str()).filter(|s| !s.is_empty()) {
        let fl = client.entity("fleet", fid).await?;
        if fl.pointer("/Fleet/locationId").and_then(|x| x.as_str()) == Some(planet) {
            ids.extend(slot_ids(fl.get("Fleet")));
            if let Some(cs) = fl.pointer("/Fleet/commandStruct").and_then(|x| x.as_str()).filter(|s| !s.is_empty()) {
                ids.push(cs.to_string());
                command = Some(cs.to_string());
            }
        }
    }
    let mut out = Vec::new();
    for id in ids {
        let e = match client.entity("struct", &id).await {
            Ok(e) => e,
            Err(e) if crate::mcp::cosmos_client::is_absent_object(&e) => continue,
            Err(e) => return Err(e),
        };
        let sa = e.get("structAttributes");
        let flag = |k: &str| crate::mcp::loop_util::parse_bool(sa.and_then(|x| x.get(k)));
        if flag("isDestroyed") || !flag("isBuilt") {
            continue;
        }
        let type_id = crate::mcp::loop_util::extract_type_id(e.get("Struct").unwrap_or(&serde_json::Value::Null));
        let gs = crate::game_state::GAME_STATE.read().map_err(|e| e.to_string())?;
        let shield = gs.struct_types.get(&type_id).and_then(|t| t.planetary_shield_contribution).unwrap_or(0);
        let rank = if command.as_deref() == Some(id.as_str()) {
            2
        } else if shield > 0 {
            1
        } else {
            0
        };
        out.push(Prey {
            rank,
            id,
            hp: crate::mcp::loop_util::parse_f64(sa.and_then(|x| x.get("health"))),
            ambit_bit: e
                .pointer("/Struct/operatingAmbit")
                .and_then(|x| x.as_str())
                .map(crate::mcp::tools::format::ambit_bit)
                .unwrap_or(0),
            hidden: flag("isHidden"),
            defense: gs.struct_types.get(&type_id).map(crate::mcp::combat::DefenseProfile::from_type).unwrap_or_default(),
        });
    }
    Ok(out)
}

/// The weapons a raider brought, each with the ambit it fires from.
async fn raider_weapons(client: &CosmosClient, raider: &str, fleet: &str) -> Vec<(crate::mcp::combat::WeaponStats, u64)> {
    use crate::mcp::combat::WeaponStats;
    let structs =
        crate::mcp::loop_util::player_structs_cached(client, raider, crate::mcp::loop_util::STRUCTS_CACHE_TTL_MS).await;
    let gs = crate::game_state::GAME_STATE.read().unwrap();
    structs
        .iter()
        .filter(|s| {
            !crate::mcp::loop_util::parse_bool(s.get("is_destroyed"))
                && crate::mcp::loop_util::parse_bool(s.get("is_built"))
                && s.get("location_id").and_then(|x| x.as_str()) == Some(fleet)
        })
        .filter_map(|s| {
            let t = gs.struct_types.get(&crate::mcp::loop_util::extract_type_id(s))?;
            let stands =
                s.get("operating_ambit").and_then(|x| x.as_str()).map(crate::mcp::tools::format::ambit_bit).unwrap_or(0);
            Some([false, true].map(|second| (WeaponStats::from_type(t, second).standing_in(stands), stands)))
        })
        .flatten()
        .filter(|(w, _)| w.ambits != 0)
        .collect()
}

/// Pure: the charge it takes our best weapon to kill this struct, if any of
/// them can. Charge is the only thing a hunt spends per shot, so the cheapest
/// kills first is the most kills.
fn kill_cost(p: &Prey, weapons: &[(crate::mcp::combat::WeaponStats, u64)]) -> Option<f64> {
    weapons
        .iter()
        .filter(|(w, _)| w.ambits & p.ambit_bit != 0)
        .filter(|(_, stands)| !p.hidden || *stands == p.ambit_bit)
        .map(|(w, stands)| {
            let r = crate::mcp::combat::simulate(w, p.ambit_bit, p.hp, &p.defense, *stands == p.ambit_bit);
            (r.expected_damage, w.charge.max(1))
        })
        .filter(|(dmg, _)| *dmg > 0.0)
        .map(|(dmg, charge)| (p.hp.max(1.0) / dmg).ceil() * charge as f64)
        .min_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal))
}

/// The order a hunt shoots in: what the raid needs first — the Command Ship,
/// then the planetary shield — and within that the cheapest kill, which also
/// finishes whatever the last round wounded. Unreachable structs are left out.
fn hunt_order<'a>(prey: &'a [Prey], weapons: &[(crate::mcp::combat::WeaponStats, u64)]) -> Vec<&'a Prey> {
    let mut ranked: Vec<(f64, &Prey)> = prey.iter().filter_map(|p| kill_cost(p, weapons).map(|c| (c, p))).collect();
    ranked.sort_by(|a, b| b.1.rank.cmp(&a.1.rank).then(a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal)));
    ranked.into_iter().map(|(_, p)| p).collect()
}

/// One round of a hunt: one shot, at the struct we can kill soonest. Shots our
/// hulls outlive come first; a hull is spent only when there is no other shot.
async fn hunt_round(app: &tauri::AppHandle, client: &CosmosClient, ex: &Expedition) -> HuntRound {
    let Ok(prey) = prey_at(client, &ex.target_player, &ex.target_planet).await else {
        return HuntRound { did: Hunt::Waiting, ..Default::default() };
    };
    // Gone from the planet is not killed: a fleet can leave.
    let mut kills = 0;
    for id in ex.last_alive.iter().filter(|id| !prey.iter().any(|p| p.id == **id)) {
        kills += match client.entity("struct", id).await {
            Ok(e) => crate::mcp::loop_util::parse_bool(e.pointer("/structAttributes/isDestroyed")) as usize,
            Err(e) => crate::mcp::cosmos_client::is_absent_object(&e) as usize,
        };
    }
    let alive = Some(prey.iter().map(|p| p.id.clone()).collect::<Vec<_>>());
    let done = |did| HuntRound { did, alive, kills };
    if let Ok(me) = client.entity("player", &ex.raider_player).await {
        let now = crate::game_state::GAME_STATE.read().map(|g| g.current_block_height).unwrap_or(0);
        let last = crate::mcp::types::EntityView::new(&me).last_action().get();
        if now.saturating_sub(last) < MIN_WEAPON_CHARGE {
            return done(Hunt::Waiting);
        }
    }
    let weapons = raider_weapons(client, &ex.raider_player, &ex.fleet_id).await;
    // Aim at what would really take the hit: a same-ambit blocker absorbs the
    // shot meant for what it guards.
    // Each aim with whether it is on the way to the Command Ship: that one is
    // worth a hull, as in a siege; the rest are shot only by hulls that live.
    let mut aims: Vec<(String, bool)> = Vec::new();
    let mut unread = false;
    for p in hunt_order(&prey, &weapons) {
        if aims.len() >= HUNT_TRIES {
            break;
        }
        let aim = match crate::mcp::tools::strike::resolve_fire_target(client, &p.id).await {
            Ok((_, phase, _)) if phase == "DOWN" => continue,
            // Only ever the hunted player's own: someone else's struct standing
            // in the way is not ours to shoot.
            Ok((t, _, _)) if !prey.iter().any(|p| p.id == t) => continue,
            Ok((t, _, _)) => t,
            Err(e) => {
                unread |= !crate::mcp::cosmos_client::is_absent_object(&e);
                continue;
            }
        };
        if !aims.iter().any(|(a, _)| *a == aim) {
            aims.push((aim, p.rank == 2));
        }
    }
    for spend_hulls in [false, true] {
        for (aim, opens_raid) in &aims {
            match fire_best_at(app, client, ex, aim, "hunt", spend_hulls || *opens_raid).await {
                Shot::Fired => return done(Hunt::Fired),
                Shot::NoReach => {}
                Shot::Unheard => return done(Hunt::Waiting),
                Shot::Failed => return done(Hunt::Nothing),
            }
        }
    }
    // Nothing we brought reaches: the Command Ship is the one hull that can go
    // to it, where that costs us nothing.
    if ex.cmd_moves < crate::mcp::command_ship::MAX_MOVES {
        let ship = crate::mcp::command_ship::Ship {
            player: &ex.raider_player,
            index: ex.raider_index,
            fleet: &ex.fleet_id,
            planet: &ex.target_planet,
            component: "auto_raid",
            context: format!("auto_raid_siege:{}", ex.raider_player),
        };
        let mut targets: Vec<String> = aims.into_iter().map(|(a, _)| a).collect();
        targets.extend(prey.iter().map(|p| p.id.clone()).filter(|id| !targets.contains(id)).take(HUNT_TRIES).collect::<Vec<_>>());
        for t in targets.iter().take(HUNT_TRIES) {
            if crate::mcp::command_ship::bring(app, client, &ship, t).await.is_some() {
                return done(Hunt::Moved);
            }
        }
    }
    done(if unread { Hunt::Waiting } else { Hunt::Nothing })
}

/// Structs at the target this raider has a viable shot at.
fn kill_reach(hulls: &[crate::mcp::readiness::Hull], structs_by_ambit: &[usize; 4]) -> usize {
    AMBITS
        .iter()
        .zip(structs_by_ambit)
        .filter(|(a, _)| {
            let bit = crate::mcp::tools::format::ambit_bit(a);
            hulls.iter().any(|h| h.reach & bit != 0)
        })
        .map(|(_, n)| n)
        .sum()
}

/// Raiders that reach something at the target, the one reaching most first;
/// ties keep the order they came in.
async fn by_kill_reach(client: &CosmosClient, raiders: Vec<(String, u32)>, target: &Candidate) -> Vec<(String, u32)> {
    let mut out: Vec<(usize, (String, u32))> = Vec::new();
    for (pid, idx) in raiders {
        let Some((fleet, _)) = raider_location(client, &pid).await else { continue };
        let n = kill_reach(&raider_hulls(client, &pid, &fleet).await, &target.structs_by_ambit);
        if n > 0 {
            out.push((n, (pid, idx)));
        }
    }
    out.sort_by_key(|(n, _)| std::cmp::Reverse(*n));
    out.into_iter().map(|(_, r)| r).collect()
}

/// While the raid proof is grinding, every planetary-shield contributor the
/// defender loses shortens OUR OWN proof: the raid difficulty is a decay range
/// tracking the LIVE `planetaryShield` (−50 per Ore Bunker, −25 per OSG, −13
/// per PDC, −12 per Jamming Satellite). 1-61 does exactly this — 84 Tank shots
/// at Ore Bunkers, 80 counter-immune artillery shots at Defense Cannons, 54 at
/// Shield Generators. Costs the PDC's 1 damage per shot; shares the siege
/// budget so it cannot run away.
async fn shield_grind_round(
    app: &tauri::AppHandle,
    client: &CosmosClient,
    ex: &Expedition,
) -> usize {
    let (structs, _) = crate::mcp::loop_util::scan_player_structs(client, &ex.target_player).await;
    let contributors = {
        let gs = crate::game_state::GAME_STATE.read().unwrap();
        let mut candidates: Vec<(u64, String)> = structs
            .iter()
            .filter(|s| {
                !crate::mcp::loop_util::parse_bool(s.get("is_destroyed"))
                    && s.get("location_id").and_then(|x| x.as_str()) == Some(ex.target_planet.as_str())
            })
            .filter_map(|s| {
                let id = s.get("id").and_then(|x| x.as_str())?.to_string();
                let tid = s.get("type").map(|t| match t {
                    serde_json::Value::Number(n) => n.to_string(),
                    serde_json::Value::String(v) => v.clone(),
                    _ => String::new(),
                })?;
                let contrib = gs
                    .struct_types
                    .get(&tid)
                    .and_then(|t| t.planetary_shield_contribution)
                    .unwrap_or(0);
                (contrib > 0).then_some((contrib, id))
            })
            .collect();
        candidates.sort_by(|a, b| b.0.cmp(&a.0));
        candidates
    };
    // Biggest first; one nothing of ours reaches must not hide the rest.
    for (contrib, target) in contributors.into_iter().take(4) {
        if matches!(fire_best_at(app, client, ex, &target, "shield-grind", true).await, Shot::Fired) {
            crate::mcp::telemetry::tlog(
                "auto_raid",
                crate::mcp::telemetry::Sev::Info,
                format!(
                    "shield grind: {} targeting {} (−{} planetary shield on kill → shorter proof)",
                    ex.raider_player, target, contrib
                ),
            );
            return 1;
        }
    }
    0
}

/// Fire the raider's best co-located shooter (evasion-, armour- and
/// counter-aware via `plan_strike`) once at `target`.
async fn fire_best_at(
    app: &tauri::AppHandle,
    client: &CosmosClient,
    ex: &Expedition,
    target: &str,
    label: &str,
    spend_hulls: bool,
) -> Shot {
    let Ok(mut plan) = crate::mcp::tools::intel::plan_strike(
        client,
        &json!({ "target": target, "players": [ex.raider_player.clone()] }),
    )
    .await
    else {
        return Shot::Unheard;
    };
    crate::mcp::tools::intel::keep_safe_command_shots(client, &mut plan).await;
    // One shot per player per charge cycle, best (evasion- and counter-aware)
    // first. Bounded by the expedition's give-up timer, not a shot count.
    let mut shots: Vec<&crate::mcp::tools::intel::StrikeRow> =
        plan.rows.iter().filter(|r| r.reachable).collect();
    shots.sort_by(|a, b| {
        // The Command Ship last: it fires when nothing else safely can.
        a.is_command
            .cmp(&b.is_command)
            .then(a.counter_risk.cmp(&b.counter_risk))
            .then(b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal))
    });
    // Survival is a RANKING, not a filter: prefer a shooter that outlives its
    // own shot, but when every reaching hull is doomed, the best doomed one
    // fires anyway — a siege that stops shooting has already lost, and the
    // hulls are the raid's budget (operator doctrine 2026-08-20: "doing
    // nothing shouldn't be a result").
    let mut best = None;
    let mut doomed_fallback = None;
    for s in &shots {
        // A hull killed since the composition was cached cannot fire (the chain
        // calls that "no play permission"); skip it and refresh its owner.
        if !crate::mcp::loop_util::struct_standing(client, &s.struct_id, s.player_id.as_deref()).await {
            continue;
        }
        if crate::mcp::tools::intel::shot_is_suicidal(client, s).await {
            if doomed_fallback.is_none() {
                doomed_fallback = Some(*s);
            }
            continue;
        }
        best = Some(*s);
        break;
    }
    if !spend_hulls {
        doomed_fallback = None;
    }
    let sacrificial = best.is_none() && doomed_fallback.is_some();
    let Some(best) = best.or(doomed_fallback) else { return Shot::NoReach };
    if sacrificial {
        crate::mcp::telemetry::tlog(
            "auto_raid",
            crate::mcp::telemetry::Sev::Notice,
            format!(
                "{}: every reaching shooter is doomed — firing {} anyway ({} counter damage will destroy it)",
                label, best.struct_id, best.counter_risk
            ),
        );
    }

    let wsys = if best.weapon.eq_ignore_ascii_case("secondary") {
        "secondaryWeapon"
    } else {
        "primaryWeapon"
    };
    match crate::mcp::tx_retry::sign_with_retry(
        app,
        ex.raider_index,
        "/structs.structs.MsgStructAttack",
        json!({
            "operatingStructId": best.struct_id,
            "targetStructId": [target],
            "weaponSystem": wsys,
        }),
        &format!("auto_raid_siege:{}", ex.raider_player),
    )
    .await
    {
        Ok(_) => {
            crate::mcp::telemetry::tlog(
                "auto_raid",
                crate::mcp::telemetry::Sev::Notice,
                format!(
                    "{}: {} fired {} at {} (~{:.1} dmg, {} counter exposure)",
                    label, ex.raider_player, best.struct_id, target, best.expected_dmg, best.counter_exposure
                ),
            );
            Shot::Fired
        }
        Err(e) => {
            crate::mcp::telemetry::tlog(
                "auto_raid",
                crate::mcp::telemetry::Sev::Warn,
                format!("{} shot failed for {}: {}", label, ex.raider_player, e),
            );
            if crate::mcp::tx_retry::was_skipped(&e) || crate::mcp::tx_retry::worth_retrying_soon(&e) {
                Shot::Unheard
            } else {
                Shot::Failed
            }
        }
    }
}

/// Is a raid proof genuinely still running for this expedition?
///
/// `Expedition::hashing` is set optimistically the moment the task starts and
/// was never checked again, so a proof that died — rejected by the chain,
/// cancelled by the pool, dropped on a tuner reset — left the flag stuck `true`
/// while `supervise`'s `if !ex.hashing` guard refused to re-issue it. The raid
/// then sat in `shieldsVulnerable` until the wall-clock abort, doing nothing.
/// Reconcile against the registry rather than trusting our own bookkeeping.
///
/// `start_hash_task_core` inserts into `registry.tasks` synchronously before it
/// returns `Ok`, so there is no window where a live task reads as missing.
/// What a raid proof that is no longer running means.
#[derive(Debug, PartialEq)]
enum ProofEnded {
    /// The chain has sent the fleet home: the completion seized the raid.
    Won,
    /// Probably signed and landing: wait before solving it again.
    Settling,
    /// Gone long enough with the fleet still out: solve it again.
    Lost,
}

/// Pure: `chain_home` is the chain's own answer (None = unread), `since_ms`
/// how long the proof has been gone.
fn proof_ended_verdict(chain_home: Option<bool>, since_ms: f64) -> ProofEnded {
    match chain_home {
        Some(true) => ProofEnded::Won,
        _ if since_ms < PROOF_SETTLE_MS => ProofEnded::Settling,
        _ => ProofEnded::Lost,
    }
}

fn proof_running(app: &tauri::AppHandle, fleet_id: &str) -> bool {
    use crate::hasher::types::TaskRegistry;
    use std::sync::Arc;
    use tauri::Manager;
    app.try_state::<Arc<TaskRegistry>>()
        .map(|r| r.tasks.contains_key(fleet_id))
        .unwrap_or(false)
}

/// The raid proof's `difficulty_target`, straight from the chain.
///
/// This is the DECAY RANGE, not a difficulty: the required difficulty is
/// `64 − floor(log10(age)/log10(range) × 63)`, the same slot `MINE_TARGET` /
/// `REFINE_TARGET` (14_000 / 28_000) fill. The chain publishes the raid's value
/// on a `work` record, which is where the game's own client reads it
/// (`TaskStateFactory.initTaskFromWork`) — so read it rather than derive it.
///
/// The value is **live, not frozen at arm time** — a claim that stood in this
/// comment for weeks and is exactly backwards. Verified 2026-08-07 by
/// destroying one Orbital Shield Generator mid-raid: the chain's RAID `work`
/// record went 238 → 213, precisely that struct's −25 contribution. It has to
/// be live, or `shield_grind_round` thirty lines above — which spends shots on
/// the defender's shield structs specifically to shorten our own proof — would
/// be pointless.
///
/// So this read is the START of the story, not the end: a task that begins
/// grinding here is frozen against a number that keeps moving, and
/// [`crate::hasher::retune`] is what keeps it tracking. Reading the work record
/// rather than the planet still matters at start time (it is the chain's own
/// answer); the shield is the fallback when the feed is unavailable, and the
/// two agree.
async fn raid_difficulty_target(
    client: &CosmosClient,
    raider_player: &str,
    fleet_id: &str,
    fallback_shield: u64,
) -> u64 {
    let rows = client.guild.work_by_player(raider_player).await.ok();
    let found = rows.as_ref().and_then(|v| v.as_array()).and_then(|arr| {
        arr.iter()
            .find(|w| {
                w.get("category").and_then(|x| x.as_str()) == Some("RAID")
                    && w.get("object_id").and_then(|x| x.as_str()) == Some(fleet_id)
            })
            .and_then(|w| crate::mcp::loop_util::parse_f64(w.get("difficulty_target")).into())
    });
    let target = found.filter(|v| *v >= 2.0).map(|v| v as u64).unwrap_or(fallback_shield);
    // log10(1) = 0 would divide by zero in the decay formula.
    target.max(2)
}

/// Start the proof-of-work that completes a raid.
///
/// `difficulty_target` is a decay RANGE — see [`raid_difficulty_target`]. This
/// used to pass `cfg.raid_difficulty` (default **4**) into that slot, conflating
/// a difficulty level with a range. With range 4 the app believes the
/// requirement has decayed to 1 after four blocks — about twenty seconds — so it
/// solved a trivial proof and submitted it immediately. The chain, whose `work`
/// record said 238, still wanted difficulty ~48 and rejected every one:
///
/// ```text
/// work failure for input (9-2136@2-6607RAID2007423NONCE6452945563)
/// ```
///
/// Observed live on planet 2-6607: two proofs submitted seconds after the clock
/// armed, both rejected, and the raid then sat in `shieldsVulnerable`
/// indefinitely because `hashing` stayed `true`.
async fn start_raid_proof(
    app: &tauri::AppHandle,
    ex: &Expedition,
    block_start_raid: u64,
    difficulty_target: u64,
) -> Result<(), String> {
    use crate::hasher::types::{TaskParams, TaskRegistry};
    use std::sync::Arc;
    use tauri::Manager;
    let registry = app
        .try_state::<Arc<TaskRegistry>>()
        .map(|r| r.inner().clone())
        .ok_or_else(|| "task registry unavailable".to_string())?;
    let params = TaskParams::for_raid(
        &ex.fleet_id,
        &ex.target_planet,
        block_start_raid,
        difficulty_target,
    );
    crate::hasher::start_hash_task_core(params, app.clone(), &registry)?;
    crate::hasher::register_vplayer_hash(ex.fleet_id.clone(), ex.raider_index, crate::mcp::types::TaskType::Raid);
    Ok(())
}

// ───────────────────── one raid, ordered by the agent ─────────────────────

/// Send one raider at `target` (a player id, or a planet id) now, with the
/// same dispatch and siege machinery as the loop, whatever the loop's
/// thresholds say: an explicit order skips scoring, not the vetoes. Returns
/// the raiding fleet's id and the dispatch message.
pub async fn raid_now(app: &tauri::AppHandle, target: &str) -> Result<(String, String), String> {
    raid_now_by(app, target, None).await
}

/// [`raid_now`] with the raider named (the Raid Ticket's Lead). `None` picks
/// the best idle raider, as before.
pub async fn raid_now_by(app: &tauri::AppHandle, target: &str, raider: Option<&str>) -> Result<(String, String), String> {
    let client = CosmosClient::new();
    let candidate = target_candidate(&client, target).await?;
    let cfg = get();
    match dispatch_with(app, &client, &cfg, &candidate, raider).await {
        Dispatch::Sent(msg) => {
            let fleet = ACTIVE
                .lock()
                .ok()
                .and_then(|a| a.values().find(|e| e.target_planet == candidate.planet_id && e.returning.is_none()).map(|e| e.fleet_id.clone()))
                .ok_or("dispatched, but the expedition wasn't recorded")?;
            // A hand raid is whoever asked for it (a window, the agent), not
            // the Raid Order; War's Raid Ticket writes its own line around it.
            crate::mcp::feed::report(
                crate::mcp::feed::FeedLine::acting(crate::mcp::feed::clean(&msg))
                    .sev(crate::mcp::feed::Severity::Important)
                    .naming_ids()
                    .at(&candidate.planet_id),
            );
            Ok((fleet, msg))
        }
        Dispatch::NoRaider(why) | Dispatch::OutOfReach(why) | Dispatch::Failed(why) => Err(why),
    }
}

/// Raid's report on the planet it is about (`Map ›`), naming every player
/// and fleet its words carry.
pub fn raid_line(words: String, planet: &str) -> crate::mcp::feed::FeedLine {
    crate::mcp::feed::FeedLine::order("Raid", crate::mcp::feed::clean(&words)).naming_ids().at(planet)
}

/// A player or planet id as a scored candidate, with the vetoes applied
/// (own team, allied guild, Protected): an explicit order skips scoring, not
/// the vetoes. `score` is filled under the live config; `blocked_by` is not.
pub async fn target_candidate(client: &CosmosClient, target: &str) -> Result<Candidate, String> {
    let player = match crate::mcp::types::ObjectId::parse(target) {
        Ok(id) if id.as_player().is_some() => target.to_string(),
        Ok(_) => client
            .entity("planet", target)
            .await
            .ok()
            .and_then(|v| v.get("Planet")?.get("owner")?.as_str().map(str::to_string))
            .ok_or_else(|| format!("couldn't read who owns {target}"))?,
        Err(e) => return Err(format!("{target} isn't a player or planet id: {}", e.0)),
    };
    let pid = crate::mcp::types::PlayerId::parse(&player).map_err(|e| e.0)?;
    let guild = client
        .entity("player", &player)
        .await
        .ok()
        .and_then(|v| v.get("Player")?.get("guildId")?.as_str().map(str::to_string))
        .unwrap_or_default();
    if crate::mcp::combat_lists::is_vetoed(&player, Some(&guild)) {
        return Err(format!("{player} is vetoed (own team, allied guild, or protected)"));
    }
    let mut candidate = evaluate(client, &pid, &guild, None)
        .await
        .ok_or_else(|| format!("couldn't evaluate {player} as a target"))?;
    candidate.score = score(&candidate, &get());
    Ok(candidate)
}

/// The expedition this fleet is on, if it is still on one.
pub fn expedition_of(fleet_id: &str) -> Option<Expedition> {
    ACTIVE.lock().ok()?.values().find(|e| e.fleet_id == fleet_id).cloned()
}

/// Keep expeditions moving while the loop itself is off: the siege, the proof
/// and the recall all happen in `supervise`, which only the loop's scan runs.
pub async fn supervise_while_off(app: &tauri::AppHandle) {
    let cfg = get();
    if cfg.enabled || RUNNING.load(Ordering::SeqCst) {
        return;
    }
    let run = crate::mcp::telemetry::LoopRun::start("auto_raid");
    supervise(app, &CosmosClient::new(), &cfg, &run).await;
    persist_memory();
    run.finish(None);
}

/// Did this (finished) expedition seize the planet?
pub async fn expedition_outcome(ex: &Expedition) -> bool {
    expedition_won(&CosmosClient::new(), ex).await
}

#[cfg(test)]
mod tests {
    use super::*;

    /// T10: the line a blocked Raid shows is in targets and causes, never
    /// the engine's words.
    #[test]
    fn a_scan_that_sends_nothing_says_so_in_targets_and_causes() {
        let w = funnel_words(400, Some(("ore", 354)), 46, 35.0);
        assert_eq!(w, "400 targets \u{b7} 354 too little ore \u{b7} 46 under score 35");
        for engine in ["dispatchable", "gates", "scored", "stopped at", "min_score", "'"] {
            assert!(!w.contains(engine), "{engine} in {w}");
        }
        assert_eq!(funnel_words(12, None, 12, 40.0), "12 targets \u{b7} 12 under score 40");
        assert_eq!(funnel_words(1, Some(("shields", 1)), 0, 40.0), "1 target \u{b7} 1 shields up");
        assert_eq!(funnel_words(9, Some(("hunting:", 9)), 0, 40.0), "9 targets \u{b7} 9 nothing standing to kill");
        // Every reason `gate` gives maps to a cause by its first word.
        for (reason, cause) in [
            ("ore 0 < min_ore 15", "too little ore"),
            ("resting: raided 2h ago", "resting"),
            ("vetoed (own team, allied guild, or protected)", "protected"),
            ("fleet 9-1 already raiding", "already being raided"),
            ("our own raid is under way", "already being raided"),
            ("shields up", "shields up"),
            ("target cooldown 12 min", "on cooldown"),
            ("raid history unavailable", "raid history unread"),
            ("no planet", "no planet"),
            ("nothing standing to kill", "nothing standing to kill"),
        ] {
            assert_eq!(gate_cause(reason.split_whitespace().next().unwrap()), cause, "{reason}");
        }
        // The order book files the line under one word.
        assert_eq!(crate::mcp::order_book::blocked_word(&w), "targets");
    }

    /// r24 B7: a guild Rival goes FIRST on Patrol's hunt list; the rest keep
    /// their order; whole ids only; leaving Rival takes it off.
    #[test]
    fn a_guild_rival_goes_first_on_the_hunt_list() {
        let l = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(with_hunt_first(&l(&["0-9"]), "0-8"), l(&["0-8", "0-9"]), "Rekt Gang first, then Bad Kids");
        assert_eq!(with_hunt_first(&l(&["0-9", "0-8"]), "0-8"), l(&["0-8", "0-9"]), "moved, not doubled");
        assert_eq!(with_hunt_first(&l(&["0-11"]), "0-1"), l(&["0-1", "0-11"]), "0-1 is not 0-11");
        assert_eq!(without_hunt(&l(&["0-8", "0-9", "0-81"]), "0-8"), l(&["0-9", "0-81"]));
        assert_eq!(with_hunt_first(&[], "0-8"), l(&["0-8"]));
        // Patrol's own knobs keep their defaults: bots first, no rest skip.
        let c = AutoRaidConfig::default();
        assert!(c.hunt_bots_only && !c.hunt_skips_rest);
    }

    #[test]
    fn a_raid_at_risk_names_its_planet_why_and_raider() {
        // Follow-up: the words the `Our raid at risk` row fires with.
        assert_eq!(risk_words("2-8812", "Tollan-3", Risk::Shut(2_591_370)), "Raid 2-8812 · window shut at block 2,591,370 · Tollan-3");
        assert_eq!(risk_words("2-8812", "Tollan-3", Risk::NoShot), "Raid 2-8812 · siege · no shot · gives up after 3 scans · Tollan-3");
    }

    /// A win is read from the feed, for this fleet, on this trip.
    #[test]
    fn a_seize_is_recognised_once() {
        let row = |time: &str, status: &str, fleet: &str| {
            json!({ "category": "raid_status", "planet_id": "2-855", "time": time,
                    "detail": json!({ "status": status, "fleet_id": fleet, "planet_id": "2-855" }).to_string() })
        };
        let t0 = crate::mcp::onboarding::parse_ts("2026-07-28 14:00:00+00").unwrap() as f64;
        let won = row("2026-07-28 14:45:02.5+00", "raidSuccessful", "9-471");
        assert!(seized(&[won.clone()], "2-855", "9-471", t0));
        assert!(!seized(&[won.clone()], "2-855", "9-47", t0), "whole-id match");
        assert!(!seized(&[won.clone()], "2-85", "9-471", t0));
        assert!(!seized(&[won], "2-855", "9-471", t0 + 3_600_000.0), "an earlier trip's win");
        assert!(!seized(&[row("2026-07-28 14:45:02+00", "attackerDefeated", "9-471")], "2-855", "9-471", t0));
    }

    #[test]
    fn completed_planets_are_not_raid_targets() {
        assert!(planet_is_raidable(&json!({ "Planet": { "status": "active" } })));
        assert!(planet_is_raidable(&json!({ "Planet": {} })));
        assert!(!planet_is_raidable(&json!({ "Planet": { "status": "complete" } })));
    }

    /// `gate()` consults the combat lists, which load from the OPERATOR'S data
    /// directory — so without this these tests assert against whatever guilds
    /// and players happen to be on the running machine. They passed until `0-1`
    /// (the fixture's guild) was added as a real ally, at which point every
    /// gate test failed with "vetoed". Pin the lists to empty first.
    fn isolate_lists() {
        crate::mcp::combat_lists::set_for_test(Default::default());
    }

    fn cand() -> Candidate {
        Candidate {
            player_id: crate::mcp::types::PlayerId::parse("1-61").unwrap(),
            name: "JPEG".into(),
            guild_id: "0-1".into(),
            planet_id: "2-855".into(),
            fleet_id: "9-61".into(),
            stored_ore: 100.0,
            planet_ore_remaining: 5.0,
            occupied_by: None,
            planetary_shield: 125,
            raid_minutes: 12.0,
            vulnerable: true,
            vulnerability_reason: "VULNERABLE — fleet off-station".into(),
            command_struct: Some("5-14098".into()),
            command_ambit: "land".into(),
            defenders_on_cmd: 1,
            enemy_fleet_structs: 4,
            last_action_block: 0,
            blocks_since_action: 100_000,
            raided_hours_ago: None,
            hunted: false,
            replicant: false,
            structs_by_ambit: [4, 0, 0, 0],
            score: 0.0,
            blocked_by: None,
        }
    }

    /// r24 D2: every gate the scan applies is a doctrine rule, so a held
    /// decision always names the rule (Raider · 1, 2, 3, 7, the floor).
    #[test]
    fn decision_rows_carry_rule_ids_for_every_gate() {
        use crate::mcp::telemetry::rule;
        isolate_lists();
        let cfg = AutoRaidConfig { min_ore: 1_000.0, min_score: 40.0, ..AutoRaidConfig::default() };
        let mut c = cand();
        c.raided_hours_ago = Some(3.0);
        c.blocked_by = gate(&c, &cfg, 0.0);
        assert_eq!(held_by(&c, &cfg).map(|h| h.0), Some(rule::RAID_REST));
        c.raided_hours_ago = None;
        c.blocked_by = gate(&c, &cfg, 0.0);
        assert_eq!(held_by(&c, &cfg).map(|h| h.0), Some(rule::RAID_OPEN_WINDOW), "{:?}", c.blocked_by);
        c.stored_ore = 4_000.0;
        c.blocked_by = gate(&c, &cfg, 30.0);
        assert_eq!(held_by(&c, &cfg).map(|h| h.0), Some(rule::RAID_COOLDOWN));
        c.blocked_by = None;
        c.score = 38.0;
        let (r, why) = held_by(&c, &cfg).unwrap();
        assert_eq!((r, why.as_str()), (rule::RAID_MIN_SCORE, "score 38, under 40"));
        c.score = 60.0;
        assert_eq!(held_by(&c, &cfg), None, "a pick is not held");
        assert_eq!(gate_rule("vetoed (own team, allied guild, or protected)"), Some(rule::RAID_VETO));
        assert_eq!(gate_rule("fleet 9-1 is already raiding here — a second fleet is inert"), Some(rule::RAID_ONE_PER_PLANET));
        assert_eq!(gate_rule("shields up — cautious posture raids only open windows"), Some(rule::RAID_SIEGE));
        assert_eq!(gate_rule("no planet"), None);
        assert_eq!(send_rule(&c), rule::RAID_OPEN_WINDOW);
        c.vulnerable = false;
        assert_eq!(send_rule(&c), rule::RAID_SIEGE);
        c.hunted = true;
        assert_eq!(send_rule(&c), rule::PATROL_HUNT);
        assert!(rule::ALL.iter().all(|r| r.contains('.')));
    }

    #[test]
    fn a_player_in_a_raid_within_a_day_rests() {
        isolate_lists();
        let cfg = AutoRaidConfig::default();
        let mut c = cand();
        c.raided_hours_ago = Some(3.0);
        let why = gate(&c, &cfg, 0.0).expect("a fresh raid must block");
        assert!(why.starts_with("resting"), "{why}");
        assert!(why.contains("21 h"), "{why}");
        c.raided_hours_ago = Some(23.9);
        assert!(gate(&c, &cfg, 0.0).is_some(), "still inside the day");
        c.raided_hours_ago = Some(24.0);
        assert!(gate(&c, &cfg, 0.0).is_none(), "a full day of rest clears it");
    }

    #[test]
    fn rest_outranks_a_rich_open_target() {
        isolate_lists();
        let mut c = cand();
        c.stored_ore = 5_000.0;
        c.vulnerable = true;
        c.raided_hours_ago = Some(0.1);
        assert!(gate(&c, &AutoRaidConfig::default(), 0.0).unwrap().starts_with("resting"));
    }

    #[test]
    fn raid_sightings_keep_both_sides_inside_the_horizon() {
        let horizon = crate::mcp::raid_view::parse_guild_time("2026-11-16 12:00:00+00").unwrap();
        let rows = vec![
            // Fresh, detail as a JSON string — the inconsistent route shape.
            json!({"category": "raid_status", "planet_id": "2-10", "time": "2026-11-17 09:00:00+00",
                   "detail": "{\"status\":\"initiated\",\"fleet_id\":\"9-7\"}"}),
            // Same raid, later status: one sighting, newest time wins.
            json!({"category": "raid_status", "planet_id": "2-10", "time": "2026-11-17 10:00:00+00",
                   "detail": {"status": "attackerRetreated", "fleet_id": "9-7"}}),
            // Too old.
            json!({"category": "raid_status", "planet_id": "2-11", "time": "2026-11-15 10:00:00+00",
                   "detail": {"status": "raidSuccessful", "fleet_id": "9-8"}}),
            // Not a raid row.
            json!({"category": "fleet_arrive", "planet_id": "2-12", "time": "2026-11-17 10:00:00+00",
                   "detail": {"fleet_id": "9-9"}}),
        ];
        let s = raid_sightings(&rows, horizon);
        assert_eq!(s.len(), 1);
        let (planet, fleet, ms) = &s[0];
        assert_eq!(planet, "2-10");
        assert_eq!(fleet.as_deref(), Some("9-7"));
        assert_eq!(*ms, crate::mcp::raid_view::parse_guild_time("2026-11-17 10:00:00+00").unwrap());
    }

    /// A config written before a new field existed must still load, with the
    /// loop's `enabled` intact.
    ///
    /// This is the regression that took auto_raid offline for a day: adding
    /// `min_planet_ore` without a serde default made every existing
    /// `auto_raid.json` unparseable, `load_config` fell back to `Default`
    /// (`enabled: false`), and the watchdog read `enabled` from that same value
    /// so it reported nothing wrong.
    #[test]
    fn an_older_config_file_still_loads_and_stays_enabled() {
        // Exactly the shape on disk before the field was introduced.
        let older = r#"{
            "enabled": true, "autonomy": "auto", "interval_secs": 300,
            "posture": "opportunist", "min_ore": 15.0, "min_score": 55.0,
            "max_raid_minutes": 20, "max_defenders": 34,
            "require_vulnerable_now": true, "allow_siege": true,
            "siege_max_shots": 12, "skip_if_defender_active_mins": 30,
            "raid_hours_utc": [], "w_ore": 1.0, "w_vulnerability": 1.0,
            "w_weakness": 0.8, "w_grudge": 1.2, "w_guild": 0.5, "w_speed": 0.4,
            "w_history": 0.6, "raider_players": [], "max_concurrent_raids": 1,
            "target_cooldown_mins": 120, "abort_on_ongoing_blocks": 300,
            "abort_cmd_hp_below": 0.0, "max_raid_wall_minutes": 90,
            "return_home_after": true, "roster_ttl_secs": 21600,
            "sweep_max_pages": 8, "evaluate_per_scan": 25,
            "raid_difficulty": 4, "dry_run": false
        }"#;
        let cfg: AutoRaidConfig =
            serde_json::from_str(older).expect("an older config must still deserialize");
        assert!(cfg.enabled, "the operator's enabled flag must survive an upgrade");
        assert_eq!(cfg.posture, RaidPosture::Opportunist, "known fields still read");
        assert_eq!(cfg.w_opening, 1.0, "a field the file predates takes its default");
        assert_eq!(cfg.give_up_after_mins, 60, "…and so does every other new one");
    }


    /// Off and advising on first launch — but once armed, the default posture
    /// sieges. Since v0.21.0 that is where 20 of 24 successful raids came from.
    #[test]
    fn defaults_are_safe_and_opportunist() {
        let d = AutoRaidConfig::default();
        assert!(d.hunt_guilds.is_empty() && !d.hunt_skips_rest, "nobody is hunted until the operator names a guild");
        assert!(d.hunt_bots_only, "and then only its bots");
        let old: AutoRaidConfig = serde_json::from_value(json!({ "enabled": true, "autonomy": "auto" })).unwrap();
        assert!(old.hunt_guilds.is_empty() && !old.hunt_skips_rest, "nor by upgrading with raids already on");
        assert!(old.hunt_bots_only);
        isolate_lists();
        let c = AutoRaidConfig::default();
        assert!(!c.enabled);
        assert_eq!(c.autonomy, Autonomy::Advise);
        assert_eq!(c.posture, RaidPosture::Opportunist);
        assert!(c.sieges(), "the default posture must be able to open a window");
        assert_eq!(c.max_concurrent_raids, 2);
    }

    /// Each posture must produce exactly the documented gate table.
    /// A Command Ship can sit in ANY ambit, and most of our fleets answer only
    /// one or two of the four. Sending a raider that can only manage a
    /// same-ambit shot means it parks at the target, never fires (the
    /// survivability gate refuses those), and leaves its OWN planet raidable
    /// for the whole trip. Modelled directly on the live roster: a fleet whose
    /// only land reach is Tanks standing in land.
    #[test]
    fn same_ambit_only_raider_is_not_a_viable_dispatch() {
        use crate::mcp::readiness::{assess, Hull, Posture};
        const LAND: u64 = 4;
        let tanks = vec![
            Hull { struct_id: "5-1".into(), type_name: "Tank".into(), reach: LAND,
                   operating_ambit: LAND, counter_immune: false },
        ];
        let r = assess(&tanks, LAND, true);
        assert_eq!(r.per_ambit[0].posture, Posture::SameAmbit);
        assert!(r.blind_mask & LAND != 0, "dispatch must treat this as no viable shot");

        // A Battleship standing in SPACE reaching land is the shot that worked
        // live against 1-471 on 2026-08-18.
        let bship = vec![
            Hull { struct_id: "5-2".into(), type_name: "Battleship".into(), reach: 2 | LAND,
                   operating_ambit: 16, counter_immune: false },
        ];
        let r2 = assess(&bship, LAND, true);
        assert_eq!(r2.per_ambit[0].posture, Posture::CrossAmbit);
        assert_eq!(r2.blind_mask & LAND, 0, "cross-ambit into land is a viable dispatch");
    }

    #[test]
    fn postures_set_the_documented_gates() {
        isolate_lists();
        let mut c = AutoRaidConfig::default();
        c.apply_posture(RaidPosture::Cautious);
        assert_eq!((c.min_ore, c.min_score, c.give_up_after_mins), (30.0, 60.0, 30));
        assert!(!c.sieges());

        c.apply_posture(RaidPosture::Opportunist);
        assert_eq!((c.min_ore, c.min_score, c.give_up_after_mins), (5.0, 40.0, 60));
        assert!(c.sieges());

        c.apply_posture(RaidPosture::Aggressive);
        assert_eq!((c.min_ore, c.min_score, c.give_up_after_mins), (1.0, 25.0, 90));
        assert!(c.sieges());
    }

    /// The docs state a shield of 125 reaches difficulty 1 at age 125 blocks —
    /// the inverse of the chain's decay formula must reproduce that exactly.
    #[test]
    fn raid_proof_decay_matches_the_documented_example() {
        isolate_lists();
        assert!((raid_ready_blocks(125, 1) - 125.0).abs() < 0.001);
        // A harder proof is reached sooner; an easier one takes longer.
        assert!(raid_ready_blocks(125, 8) < raid_ready_blocks(125, 1));
        // A bigger shield is a longer wait at the same difficulty.
        assert!(raid_ready_blocks(325, 4) > raid_ready_blocks(125, 4));
    }

    /// The raid proof's `difficulty_target` is a DECAY RANGE, not a difficulty.
    /// Passing `cfg.raid_difficulty` (4) into that slot made the app think the
    /// requirement had decayed to 1 after four blocks, so it submitted a trivial
    /// proof seconds after the clock armed and the chain rejected every one with
    /// "work failure". Pin the two apart.
    #[test]
    fn raid_proof_range_is_the_shield_not_the_difficulty() {
        use crate::hasher::difficulty::calculate_difficulty;
        const SHIELD: u64 = 238; // planet 2-6607, live
        const BAD: u64 = 4; // the old value: cfg.raid_difficulty

        // Four blocks in, the shield-ranged requirement is still brutal...
        let real = calculate_difficulty(4, SHIELD);
        assert!(real > 40, "chain still wants a hard proof at age 4, got {real}");
        // ...while the mis-scaled range says "trivial, ship it".
        assert_eq!(calculate_difficulty(4, BAD), 1);

        // The range must also behave like MINE/REFINE's: bigger range = slower
        // decay, so the requirement at a given age is strictly harder.
        assert!(calculate_difficulty(100, SHIELD) > calculate_difficulty(100, BAD));
        // And it does eventually decay to 1, once age reaches the shield.
        assert_eq!(calculate_difficulty(SHIELD, SHIELD), 1);
    }

    /// The range is LIVE, not frozen when the raid arms — the fact the doc
    /// comment on `raid_difficulty_target` got backwards, and the reason
    /// `shield_grind_round` spends shots on shield structs at all. Observed
    /// 2026-08-07: one Orbital Shield Generator destroyed mid-raid moved the
    /// chain's RAID work record 238 → 213, exactly its −25 contribution.
    ///
    /// Both directions matter, and they are not symmetric. A shield that FALLS
    /// leaves our held proof valid but needlessly strong; one that RISES makes
    /// it too weak to be accepted at all. `hasher::retune` is what acts on this.
    #[test]
    fn the_decay_range_is_live_so_a_shield_kill_shortens_our_own_proof() {
        use crate::hasher::difficulty::calculate_difficulty;
        const ARMED: u64 = 238; // at arm time
        const AFTER_KILL: u64 = 213; // one Orbital Shield Generator later

        // Killing a contributor is a strictly easier proof at every age that
        // still asks for work.
        for age in [4u64, 20, 100, 200] {
            assert!(
                calculate_difficulty(age, AFTER_KILL) <= calculate_difficulty(age, ARMED),
                "age {age}: a smaller shield must never be the harder proof"
            );
        }
        assert!(calculate_difficulty(100, AFTER_KILL) < calculate_difficulty(100, ARMED));

        // And the dangerous direction: a defender who BUILDS raises the
        // chain's requirement above the one a frozen task is solving for, so
        // the proof it finds is rejected.
        let held = calculate_difficulty(100, ARMED);
        let chain_wants = calculate_difficulty(100, ARMED + 50); // an Ore Bunker
        assert!(
            chain_wants > held,
            "a rebuilt shield must demand more than the range we started with"
        );
    }


    /// A planet runs ONE raid. The second fleet to arrive is inert in both
    /// directions — verified live on 2-7324, where a third party's Tank and the
    /// defender's Mobile Artillery each rejected the other as "unreachable"
    /// while both stood on the planet, and the arrival created no raid record.
    /// Dispatching there costs a trip and exposes our own planet for nothing.
    #[test]
    fn a_planet_someone_else_is_raiding_is_gated_out() {
        isolate_lists();
        let cfg = AutoRaidConfig::default();
        let mut c = cand();
        c.occupied_by = Some("9-280".into());
        let why = gate(&c, &cfg, 0.0).expect("an occupied planet must be gated out");
        assert!(why.contains("inert"), "unexpected reason: {why}");
        // Empty planet is fine.
        c.occupied_by = None;
        assert_eq!(gate(&c, &cfg, 0.0), None);
    }

    /// A closed window is a siege, and only the cautious posture refuses one.
    #[test]
    fn a_closed_window_is_gated_only_for_cautious() {
        isolate_lists();
        let mut cfg = AutoRaidConfig::default();
        let mut c = cand();
        c.vulnerable = false;
        assert_eq!(gate(&c, &cfg, 0.0), None, "opportunist sieges");
        cfg.apply_posture(RaidPosture::Cautious);
        let why = gate(&c, &cfg, 0.0).expect("cautious must refuse");
        assert!(why.contains("shields up"), "got: {why}");
    }

    #[test]
    fn thin_piles_are_gated_out() {
        isolate_lists();
        let cfg = AutoRaidConfig::default();
        let mut c = cand();
        c.stored_ore = 3.0;
        assert!(gate(&c, &cfg, 0.0).unwrap().contains("min_ore"));
    }

    /// Defenders, fleet size and proof length are SCORED, never gated: the
    /// richest targets in the record (12+ defence edges, 325 shield) were the
    /// ones worth flying at.
    #[test]
    fn a_slow_proof_and_a_thick_guard_are_scored_not_gated() {
        isolate_lists();
        let cfg = AutoRaidConfig::default();
        let mut hard = cand();
        hard.raid_minutes = 45.0;
        hard.defenders_on_cmd = 12;
        hard.enemy_fleet_structs = 16;
        assert_eq!(gate(&hard, &cfg, 0.0), None);
        assert!(score(&hard, &cfg) < score(&cand(), &cfg));
    }

    /// An awake defender is not a reason to skip (owners active in the last 30
    /// minutes returned 63 ore per attempt against 25 for a day-idle owner);
    /// a cooldown is.
    #[test]
    fn an_awake_defender_passes_and_a_cooldown_blocks() {
        isolate_lists();
        let cfg = AutoRaidConfig::default();
        let mut fresh = cand();
        fresh.blocks_since_action = 10; // ~1 minute ago
        assert_eq!(gate(&fresh, &cfg, 0.0), None);
        assert!(gate(&cand(), &cfg, 45.0).unwrap().contains("cooldown"));
    }

    #[test]
    fn a_clean_target_passes_every_gate() {
        isolate_lists();
        assert!(gate(&cand(), &AutoRaidConfig::default(), 0.0).is_none());
    }

    /// r24 D7: hunting with no other raids holds everyone Patrol is not
    /// hunting, on Patrol's rule; with no guild named it changes nothing.
    #[test]
    fn hunt_only_sends_hunts_and_nothing_else() {
        crate::mcp::combat_lists::set_for_test(Default::default());
        let mut person: Candidate = serde_json::from_value(serde_json::json!({ "player_id": "1-50", "guild_id": "0-5", "planet_id": "2-50", "stored_ore": 5_000.0, "vulnerable": true })).unwrap();
        let cfg = AutoRaidConfig { hunt_guilds: vec!["0-8".into()], hunt_only: true, min_ore: 1.0, ..Default::default() };
        let why = gate(&person, &cfg, 0.0).expect("not hunted: held");
        assert_eq!(gate_rule(&why), Some(crate::mcp::telemetry::rule::PATROL_HUNT), "{why}");
        person.hunted = true;
        person.replicant = true;
        person.structs_by_ambit = [1, 0, 0, 0];
        assert_eq!(gate(&person, &cfg, 0.0), None, "a hunt still goes");
        person.hunted = false;
        let held_patrol = AutoRaidConfig { hunt_guilds: Vec::new(), ..cfg.clone() };
        assert_eq!(gate(&person, &held_patrol, 0.0), None, "no guild named: Raid raids as before");
        let off = AutoRaidConfig { hunt_only: false, ..cfg };
        assert_eq!(gate(&person, &off, 0.0), None);
    }

    #[test]
    fn score_rewards_ore_vulnerability_and_weakness() {
        isolate_lists();
        let cfg = AutoRaidConfig::default();
        let base = score(&cand(), &cfg);

        let mut poorer = cand();
        poorer.stored_ore = 16.0;
        assert!(score(&poorer, &cfg) < base);

        let mut shielded = cand();
        shielded.vulnerable = false;
        assert!(score(&shielded, &cfg) < base);

        let mut guarded = cand();
        guarded.defenders_on_cmd = 8;
        guarded.enemy_fleet_structs = 16;
        assert!(score(&guarded, &cfg) < base);

        let mut slower = cand();
        slower.raid_minutes = 19.0;
        assert!(score(&slower, &cfg) < base);
    }

    /// Re-weighting must change the ORDER of targets without moving the 0..100
    /// scale, so `min_score` keeps meaning the same thing.
    #[test]
    fn score_stays_on_a_zero_to_hundred_scale_under_reweighting() {
        isolate_lists();
        let mut cfg = AutoRaidConfig::default();
        for w in [0.1, 1.0, 5.0] {
            cfg.w_ore = w;
            cfg.w_grudge = 10.0 - w;
            let s = score(&cand(), &cfg);
            assert!((0.0..=100.0).contains(&s), "score {s} out of range at w={w}");
        }
        // All-zero weights degrade to 0 rather than dividing by zero.
        cfg = AutoRaidConfig::default();
        cfg.w_ore = 0.0;
        cfg.w_opening = 0.0;
        cfg.w_weakness = 0.0;
        cfg.w_grudge = 0.0;
        assert_eq!(score(&cand(), &cfg), 0.0);
    }

    #[test]
    fn siege_gives_a_closed_window_partial_credit_but_only_when_the_posture_sieges() {
        isolate_lists();
        let mut cfg = AutoRaidConfig::default();
        let mut c = cand();
        c.vulnerable = false;
        let sieging = score(&c, &cfg);
        cfg.apply_posture(RaidPosture::Cautious);
        assert!(score(&c, &cfg) < sieging);
    }

    /// Every posture that lets a closed window through the gate must also
    /// siege, or the raider would sit at the planet doing nothing until the
    /// give-up timer fired. One switch, `posture`, decides both.
    #[test]
    fn a_posture_that_accepts_a_closed_window_sieges() {
        isolate_lists();
        let mut c = cand();
        c.vulnerable = false;
        let mut cfg = AutoRaidConfig::default();
        for p in [RaidPosture::Cautious, RaidPosture::Opportunist, RaidPosture::Aggressive] {
            cfg.apply_posture(p);
            assert_eq!(gate(&c, &cfg, 0.0).is_none(), cfg.sieges(), "{p:?}");
        }
    }

    /// A target we keep bouncing off backs off geometrically: 27 identical
    /// failed trips two hours apart is the pattern this exists to end.
    #[test]
    fn a_failed_attempt_doubles_the_cooldown_up_to_a_cap() {
        assert_eq!(effective_cooldown_mins(120, 0), 120.0);
        assert_eq!(effective_cooldown_mins(120, 1), 240.0);
        assert_eq!(effective_cooldown_mins(120, 3), 960.0);
        assert_eq!(effective_cooldown_mins(120, 4), 1920.0);
        assert_eq!(effective_cooldown_mins(120, 9), 1920.0, "capped at 2^4");
    }

    #[test]
    fn a_hunted_guild_rests_unless_told_otherwise_and_has_no_cooldown_after_a_seize() {
        isolate_lists();
        let cfg = AutoRaidConfig { hunt_guilds: vec!["0-8".into()], ..Default::default() };
        assert!(cfg.hunts("0-8"));
        for other in ["0-1", "0-80", "0", "8", ""] {
            assert!(!cfg.hunts(other), "{other}");
        }
        assert!(!AutoRaidConfig { hunt_guilds: vec!["".into()], ..Default::default() }.hunts(""));
        let mut c = cand();
        c.raided_hours_ago = Some(0.1);
        assert!(gate(&c, &cfg, 0.0).is_some());
        c.hunted = true;
        assert!(gate(&c, &cfg, 0.0).unwrap().starts_with("resting"), "the rest is its own switch");
        let cfg = AutoRaidConfig { hunt_skips_rest: true, ..cfg };
        assert_eq!(gate(&c, &cfg, 0.0), None);
        c.hunted = false;
        assert!(gate(&c, &cfg, 0.0).is_some(), "only for the hunted");
        assert_eq!(hunt_cooldown_mins(120, 0), 0.0);
        assert_eq!(hunt_cooldown_mins(120, 1), 120.0);
        assert_eq!(hunt_cooldown_mins(120, 2), 240.0);
    }

    fn weapon(ambits: u64, damage: u64, charge: u64) -> crate::mcp::combat::WeaponStats {
        crate::mcp::combat::WeaponStats {
            shots: 1,
            guaranteed: 0,
            success_num: 1,
            success_den: 1,
            damage,
            recoil: 0,
            ambits,
            blockable: true,
            counterable: true,
            control: crate::mcp::combat::WeaponControl::Unguided,
            armour_piercing: false,
            charge,
        }
    }

    fn prey(id: &str, hp: f64, ambit_bit: u64) -> Prey {
        Prey { id: id.into(), hp, ambit_bit, hidden: false, defense: Default::default(), rank: 0 }
    }

    #[test]
    fn a_hunt_shoots_the_cheapest_kill_first_and_skips_what_it_cannot_reach() {
        let (land, water, air) = (4u64, 2u64, 8u64);
        let weapons = [(weapon(land, 2, 3), land), (weapon(water, 2, 5), land)];
        let all = [prey("bunker", 10.0, land), prey("fresh", 3.0, land), prey("wounded", 1.0, land), prey("sub", 1.0, water), prey("jet", 1.0, air)];
        let order: Vec<&str> = hunt_order(&all, &weapons).iter().map(|p| p.id.as_str()).collect();
        assert_eq!(order, ["wounded", "sub", "fresh", "bunker"], "jet is out of reach");
    }

    #[test]
    fn a_hunt_counts_only_what_it_can_shoot() {
        use crate::mcp::tools::format::ambit_bit;
        let all = [prey("a", 3.0, ambit_bit("land")), prey("b", 3.0, ambit_bit("land")), prey("c", 1.0, ambit_bit("space"))];
        assert_eq!(prey_by_ambit(&all), [2, 0, 0, 1], "land, water, air, space");
        // A bot whose structs are all unbuilt has no prey: with its Command
        // Ship up there is nothing to fly to…
        isolate_lists();
        let mut c = cand();
        c.stored_ore = 0.0;
        c.hunted = true;
        c.replicant = true;
        c.vulnerable = false;
        c.structs_by_ambit = prey_by_ambit(&[]);
        assert_eq!(gate(&c, &AutoRaidConfig::default(), 0.0).as_deref(), Some("nothing standing to kill"));
        // …but with none, its raid is open and a hunt finishes it, ore or not.
        c.vulnerable = true;
        assert_eq!(gate(&c, &AutoRaidConfig::default(), 0.0), None);
    }

    #[test]
    fn a_finished_proof_is_not_solved_again_while_it_lands() {
        assert_eq!(proof_ended_verdict(Some(true), 0.0), ProofEnded::Won, "home = seized");
        assert_eq!(proof_ended_verdict(Some(true), 1e9), ProofEnded::Won);
        assert_eq!(proof_ended_verdict(Some(false), 5_000.0), ProofEnded::Settling, "still out: give it time to land");
        assert_eq!(proof_ended_verdict(None, 5_000.0), ProofEnded::Settling, "unread is not lost");
        assert_eq!(proof_ended_verdict(Some(false), PROOF_SETTLE_MS + 1.0), ProofEnded::Lost);
        assert_eq!(proof_ended_verdict(None, PROOF_SETTLE_MS + 1.0), ProofEnded::Lost);
    }

    #[test]
    fn a_hunt_shoots_what_the_raid_needs_first() {
        let land = 4u64;
        let weapons = [(weapon(land, 2, 3), land)];
        let rank = |mut p: Prey, r: u8| {
            p.rank = r;
            p
        };
        let all = [
            prey("cheap", 1.0, land),
            rank(prey("shield", 3.0, land), 1),
            rank(prey("command", 6.0, land), 2),
            rank(prey("weak-shield", 1.0, land), 1),
        ];
        let order: Vec<&str> = hunt_order(&all, &weapons).iter().map(|p| p.id.as_str()).collect();
        assert_eq!(order, ["command", "weak-shield", "shield", "cheap"]);
    }

    #[test]
    fn a_hidden_struct_is_prey_only_from_its_own_ambit() {
        let (land, water) = (4u64, 2u64);
        let mut sub = prey("sub", 3.0, water);
        sub.hidden = true;
        assert!(kill_cost(&sub, &[(weapon(water, 2, 3), land)]).is_none());
        assert!(kill_cost(&sub, &[(weapon(water, 2, 3), water)]).is_some());
    }

    #[test]
    fn a_hunt_ranks_by_what_stands_there_not_by_ore() {
        isolate_lists();
        let cfg = AutoRaidConfig { hunt_guilds: vec!["0-8".into()], ..Default::default() };
        let mut many = cand();
        (many.hunted, many.replicant, many.stored_ore) = (true, true, 0.0);
        many.structs_by_ambit = [6, 4, 4, 4];
        let mut few = many.clone();
        few.structs_by_ambit = [1, 0, 0, 0];
        assert!(score(&many, &cfg) > score(&few, &cfg));
        assert_eq!(gate(&many, &cfg, 0.0), None, "a replicant is hunted for its structs, ore or not");
        many.structs_by_ambit = [0; 4];
        many.vulnerable = false;
        assert!(gate(&many, &cfg, 0.0).unwrap().contains("nothing standing"));
        few.replicant = false;
        assert!(gate(&few, &cfg, 0.0).unwrap().contains("min_ore"), "a person still has to hold something");
    }

    #[test]
    fn slots_are_counted_per_ambit() {
        let row = json!({ "land": ["5-1", "", "5-2"], "water": [""], "space": ["5-3"] });
        assert_eq!(slots_by_ambit(Some(&row)), [2, 0, 0, 1]);
        assert_eq!(slot_ids(Some(&row)), ["5-1", "5-2", "5-3"]);
        assert_eq!(slots_by_ambit(None), [0; 4]);
    }

    #[test]
    fn hunting_never_outranks_a_veto() {
        isolate_lists();
        let mut l = crate::mcp::combat_lists::CombatLists::default();
        l.protected_players.push("1-61".into());
        crate::mcp::combat_lists::set_for_test(l);
        let mut c = cand();
        c.hunted = true;
        assert!(gate(&c, &AutoRaidConfig::default(), 0.0).unwrap().contains("vetoed"));
        isolate_lists();
    }

    #[test]
    fn only_bots_are_hunted_unless_told_otherwise() {
        let cfg = AutoRaidConfig::default();
        assert!(cfg.hunt_bots_only);
        assert!(hunts_member(&cfg, true));
        assert!(!hunts_member(&cfg, false));
        let whole = AutoRaidConfig { hunt_bots_only: false, ..cfg };
        assert!(hunts_member(&whole, true) && hunts_member(&whole, false));
    }

    #[test]
    fn replicants_rank_over_humans_and_hunted_over_everyone() {
        let mut c = cand();
        c.replicant = true;
        assert_eq!(hunt_rank(&c), 0, "a replicant outside the hunt is nobody special");
        c.hunted = true;
        assert_eq!(hunt_rank(&c), 2);
        c.replicant = false;
        assert_eq!(hunt_rank(&c), 1);
    }

    #[test]
    fn a_replicant_is_told_only_by_its_own_grant() {
        let row = |id: &str, v: &str| serde_json::json!({ "permissionId": id, "value": v });
        let own = row("1-14760@1-14760", "33554431");
        let grant = row("1-14760@1-303", "33554431");
        assert!(replicant_tell("1-14760", &[own.clone(), grant.clone()]));
        assert!(!replicant_tell("1-14760", &[own]), "control of yourself is everyone");
        assert!(!replicant_tell("1-303", &[grant.clone()]), "the one holding the grant is a person");
        assert!(!replicant_tell("1-1476", &[grant]), "whole ids only");
        assert!(!replicant_tell("1-14760", &[row("1-14760@1-303", "1")]), "some control is not full control");
        assert!(!replicant_tell("1-14760", &[]), "no records, no evidence");
    }

    #[test]
    fn hunted_players_lead_the_batch_once() {
        let e = |i, g: &str| (crate::mcp::types::PlayerId::from_index(i), g.to_string());
        let got = with_hunted(vec![e(3, "0-8")], vec![e(1, "0-1"), e(3, "0-1"), e(2, "0-5")]);
        assert_eq!(got, vec![e(3, "0-8"), e(1, "0-1"), e(2, "0-5")]);
    }

    #[test]
    fn round_robin_covers_the_roster_across_scans() {
        isolate_lists();
        let roster: Vec<RosterEntry> = (0..10)
            .map(|i| (crate::mcp::types::PlayerId::from_index(i), "0-9".to_string()))
            .collect();
        let mut seen = std::collections::HashSet::new();
        for _ in 0..5 {
            for (id, _) in next_batch(&roster, 3) {
                seen.insert(id);
            }
        }
        assert!(seen.len() > 3, "cursor should advance past the first page, saw {}", seen.len());
    }
}
