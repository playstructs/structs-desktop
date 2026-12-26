//! Native raid-response loop — the defensive half of autonomous combat.
//!
//! ## Why this exists, and why it is fast
//!
//! `planet_activity` (92k events, 2026-03 → 2026-07) says the entire defensive
//! game is decided in the first two minutes:
//!
//! * A raid runs `initiated` → `shieldsVulnerable` → seize. Median time from
//!   `initiated` to `shieldsVulnerable` was **2.1 min**, and the vulnerable→loot
//!   lock is a hard **22 blocks**: 2 min 6 s when this was measured (5.2 s a
//!   block), and 33 s since blocks sped up to 1.5 s on 2026-12-09. Charge comes
//!   back per block, so both sides also shoot that much sooner. A raid being
//!   watched is therefore looked at every few BLOCKS ([`raid_pace_ms`]), not on
//!   the scan interval.
//! * Of the 16 raids in the entire dataset that ended `attackerDefeated`,
//!   **16/16 had the defender shooting back within ~1.8 min**. Of the 123 that
//!   ended `raidSuccessful`, only 11 saw any return fire at all, median 12.3 min
//!   — far too late.
//! * Destroying the raider's **Command Ship** ends the raid outright: 16/16
//!   `attackerDefeated` episodes had it, 0/279 other outcomes did. It is the one
//!   deterministic lever in the game, and the raiding Command Ship is parked at
//!   OUR planet for the duration, which is what makes it reachable.
//!
//! So this loop triggers on `raid_status: initiated` (not on damage), resolves
//! the raiding fleet's Command Ship, and fires every co-located shooter at it.
//!
//! ## Two things that constrain shooter selection
//!
//! 1. **Combat is co-located.** Every `struct_attack` in the dataset originates
//!    from a fleet, and a struct can only be hit by something at its location.
//!    Our other 180 vplayers sit at their own planets, so their charge bars are
//!    irrelevant here: the responders are the attacked player's own on-station
//!    fleet plus anyone else already parked at that planet.
//! 2. **GRASS stubs real fights.** A `struct_attack` payload over ~8 KB — which
//!    any multi-shot exchange produces — arrives as `{category, stub:"true"}`
//!    with no attacker fields. Detection therefore runs off the effect events
//!    that always stream in full, and the attacker identity is *pulled* from the
//!    Guild API's `planet-activity` feed.
//!
//! Off by default; `autonomy: advise` even once enabled, so turning it on shows
//! you the plan before it ever signs.

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{LazyLock, Mutex, RwLock};

use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::hasher::types::now_millis;
use crate::mcp::cosmos_client::CosmosClient;

const FILENAME: &str = "auto_response.json";

/// How the loop is allowed to act. Mirrors the doctrine's own vocabulary.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Autonomy {
    /// Compute and surface the plan; sign nothing.
    #[default]
    Advise,
    /// Fire without confirmation.
    Auto,
}

/// Ignore repeat triggers from the same attacker inside this window for plain
/// skirmishes; one fight produces dozens of events. Raids bypass it entirely
/// (see `cooldown_gags_us`).
const INCIDENT_COOLDOWN_SECS: u64 = 60;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct AutoResponseConfig {
    /// Master on/off. Off by default — it can auto-sign attacks.
    pub enabled: bool,
    /// advise (surface the plan) | auto (fire).
    pub autonomy: Autonomy,
    /// Scan cadence while nobody is raiding us. Raid events force a tick, and a
    /// raid being watched is followed at [`raid_pace_ms`], so this only finds
    /// what no event told us.
    pub interval_secs: u64,
    /// Rolling one-hour ceiling across all incidents — the runaway guard, and
    /// the ONLY cap. Per-incident caps decided nothing in the record: winning
    /// defences used 3–5 shots, losing ones 10–20, and the operator raised
    /// every cap to the sky within a week. One raid is bounded by its own
    /// four-minute window and by how many hulls stand at the planet.
    pub max_shots_per_hour: usize,
    /// Let the primary contribute shots. Off by default: its charge is better
    /// spent on its own defense, and it is the galaxy's biggest ore pile.
    pub include_primary_shooters: bool,
}

impl Default for AutoResponseConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            autonomy: Autonomy::Advise,
            interval_secs: 20,
            max_shots_per_hour: 240,
            include_primary_shooters: false,
        }
    }
}

static CONFIG: LazyLock<RwLock<AutoResponseConfig>> =
    LazyLock::new(|| RwLock::new(crate::mcp::config_store::load_config::<AutoResponseConfig>(FILENAME)));
/// Planets of ours with a raid clock currently running, kept alive across scans.
///
/// A raid does NOT stop because the raider stopped shooting. Observed live: the
/// attacker killed miner4's Command Ship, which armed the raid, then went
/// completely quiet to grind the raid proof. This loop is event-driven — it
/// raises alarms only for events newer than `EVENT_HW` — so with no new shots
/// there were no alarms, and the defence sat idle for the rest of the raid
/// while the ore was taken. Once a raid is seen, the planet stays watched and
/// re-alarms every scan until the clock clears or the raider's CMD is dead.
/// How often [`seed_raid_watch`] reconciles against the chain's raid feed.
///
/// This used to be a one-shot `AtomicBool`, which fired on the FIRST scan —
/// the single worst moment to ask. At startup `team_owned` is walking the whole
/// registry serially against a cold `OWNED_CACHE`, and any query that fails
/// under that burst silently drops its planet from `owned`. The seed then
/// matched nothing, logged nothing, and never ran again, so a raid already in
/// progress across a restart stayed unwatched for the rest of its life.
///
/// Re-seeding costs three pages of one guild-API feed, so just keep doing it:
/// it also recovers raids the event path missed for any other reason.
const SEED_INTERVAL_MS: f64 = 5.0 * 60.0 * 1000.0;

/// Last time the raid watch was reconciled, ms epoch. 0 = never.
static LAST_SEED: LazyLock<Mutex<f64>> = LazyLock::new(|| Mutex::new(0.0));

/// Raids [`seed_raid_watch`] has already considered, so the periodic re-seed
/// never re-adopts one the watch has since dropped.
///
/// Without this the two halves fight: the seed adopts a non-terminal raid row,
/// the watch reads the planet, finds no raider still there, and stands down —
/// then five minutes later the seed adopts the very same row again. Observed
/// live on 2-7354 as an endless adopt/stand-down pair in the log. The raid feed
/// keeps stale non-terminal rows (raids that ended without a closing event), so
/// this is the normal case, not an edge one.
///
/// Dropping a planet from the seed's remit costs nothing: a genuinely new raid
/// there announces itself with events, and the event path raises the alarm
/// directly. Seeding only exists to recover raids already in flight when the
/// process started.
static SEEDED_PLANETS: LazyLock<Mutex<HashSet<String>>> =
    LazyLock::new(|| Mutex::new(HashSet::new()));

static RAID_WATCH: LazyLock<Mutex<HashMap<String, String>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// Is this planet currently under a WATCHED raid? Exposed for the other loops:
/// chain v0.21.0 pauses all mining/refining on a raided planet, so issuing a
/// harvest task against one wastes GPU time on a proof whose completion the
/// chain will refuse. The watch is event-fed and re-seeded from the chain's
/// raid feed, so it is exactly as fresh as the response loop itself.
pub fn planet_under_raid(planet_id: &str) -> bool {
    RAID_WATCH
        .lock()
        .map(|w| w.contains_key(planet_id))
        .unwrap_or(false)
}

/// Every planet of ours under a watched raid, for Needs you (`Raid on us`).
pub fn watched_raids() -> Vec<String> {
    let mut v: Vec<String> = RAID_WATCH.lock().map(|w| w.keys().cloned().collect()).unwrap_or_default();
    v.sort();
    v
}

/// How old an attack record may be and still describe what is happening NOW.
/// The planet-activity feed is history: its newest row can be weeks old, and a
/// watched raid reads it every scan. Anything older identifies nobody — the
/// fleet parked at the planet does.
const ATTACK_FRESH_MS: f64 = 10.0 * 60.0 * 1000.0;

/// Is this attack record current? An undated row counts as current: alarms are
/// raised by live events, so something did just happen.
fn attack_is_current(time: &str, now_ms: f64) -> bool {
    crate::mcp::onboarding::parse_ts(time)
        .map(|t| now_ms - t as f64 <= ATTACK_FRESH_MS)
        .unwrap_or(true)
}

/// (planet, attacker) → the newest attack `seq` already written to the grudge
/// list; 0 for a raider who has not fired. A watched raid re-alarms every scan,
/// and every scan re-reads the same newest row.
static RECORDED: LazyLock<Mutex<HashMap<(String, String), i64>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/// True the first time this (planet, attacker, seq) is seen. `seq` is monotonic
/// per planet, so a lower one is a row already counted.
fn first_sight(seen: &mut HashMap<(String, String), i64>, planet: &str, attacker: &str, seq: i64) -> bool {
    match seen.get_mut(&(planet.to_string(), attacker.to_string())) {
        Some(last) if seq <= *last => false,
        Some(last) => {
            *last = seq;
            true
        }
        None => {
            seen.insert((planet.to_string(), attacker.to_string()), seq);
            true
        }
    }
}

static LAST_SCAN: LazyLock<Mutex<f64>> = LazyLock::new(|| Mutex::new(0.0));
static RUNNING: AtomicBool = AtomicBool::new(false);
static RUN_GEN: AtomicU64 = AtomicU64::new(0);

/// Newest event timestamp already considered. The first scan only establishes
/// this baseline so a restart never re-fights hours of buffered history.
static EVENT_HW: LazyLock<Mutex<f64>> = LazyLock::new(|| Mutex::new(0.0));

/// attacker key -> last time we responded to it, for `incident_cooldown_secs`.
static INCIDENT_SEEN: LazyLock<Mutex<HashMap<String, f64>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

/// Timestamps of shots fired, for the rolling hourly budget.
static SHOT_LOG: LazyLock<Mutex<Vec<f64>>> = LazyLock::new(|| Mutex::new(Vec::new()));

/// Recent incidents, newest first, for the WAR page's INCIDENTS card.
static INCIDENTS: LazyLock<Mutex<Vec<Incident>>> = LazyLock::new(|| Mutex::new(Vec::new()));
const INCIDENT_CAP: usize = 50;

// ── Survives a restart ──────────────────────────────────────────────────────
// The WAR page's incident log is the record of what the defence actually did;
// it vanished on every restart. The per-attacker cooldowns and the hourly shot
// budget come back with it so a restart is not a free reload.
const RESPONSE_CACHE: &str = "auto_response_memory";
static RESTORED: std::sync::OnceLock<()> = std::sync::OnceLock::new();

#[derive(Default, Serialize, serde::Deserialize)]
#[serde(default)]
struct ResponseMemory {
    incidents: Vec<Incident>,
    incident_seen: HashMap<String, f64>,
    shot_log: Vec<f64>,
}

fn ensure_restored() {
    RESTORED.get_or_init(|| {
        let Some(m) = crate::mcp::cache_store::load::<ResponseMemory>(RESPONSE_CACHE) else { return };
        if let Ok(mut v) = INCIDENTS.lock() {
            if v.is_empty() {
                *v = m.incidents;
                v.truncate(INCIDENT_CAP);
            }
        }
        if let Ok(mut seen) = INCIDENT_SEEN.lock() {
            for (k, t) in m.incident_seen {
                seen.entry(k).or_insert(t);
            }
        }
        if let Ok(mut log) = SHOT_LOG.lock() {
            if log.is_empty() {
                *log = m.shot_log;
            }
        }
    });
}

fn persist_memory() {
    let m = ResponseMemory {
        incidents: INCIDENTS.lock().map(|v| v.clone()).unwrap_or_default(),
        incident_seen: INCIDENT_SEEN.lock().map(|s| s.clone()).unwrap_or_default(),
        shot_log: SHOT_LOG.lock().map(|l| l.clone()).unwrap_or_default(),
    };
    crate::mcp::cache_store::save_in_background(RESPONSE_CACHE, m);
}

#[derive(Debug, Clone, Default, Serialize, serde::Deserialize)]
#[serde(default)]
pub struct Incident {
    pub at_ms: f64,
    pub planet_id: String,
    pub defender_player: String,
    pub attacker_player: Option<String>,
    pub attacker_struct: Option<String>,
    /// What we actually aimed at (the Command Ship in `decapitate`).
    pub fire_target: Option<String>,
    pub target_kind: String,
    pub mode: String,
    pub shots_planned: usize,
    pub shots_fired: usize,
    pub projected_damage: f64,
    pub note: String,
}

pub fn get() -> AutoResponseConfig {
    CONFIG.read().map(|c| c.clone()).unwrap_or_default()
}

pub fn set(cfg: AutoResponseConfig) {
    if let Ok(mut c) = CONFIG.write() {
        *c = cfg.clone();
    }
    crate::mcp::config_store::save_config(FILENAME, &cfg);
}

/// Watchdog remediation: invalidate the wedged scan and clear the guard.
pub fn force_reset_running() {
    RUN_GEN.fetch_add(1, Ordering::SeqCst);
    RUNNING.store(false, Ordering::SeqCst);
}

pub fn recent_incidents() -> Vec<Incident> {
    ensure_restored();
    INCIDENTS.lock().map(|i| i.clone()).unwrap_or_default()
}

/// Shots fired in the last hour, and the configured ceiling.
pub fn shot_budget() -> (usize, usize) {
    let cfg = get();
    let now = now_millis();
    let used = SHOT_LOG
        .lock()
        .map(|l| l.iter().filter(|t| now - **t < 3_600_000.0).count())
        .unwrap_or(0);
    (used, cfg.max_shots_per_hour)
}

fn record_incident(i: Incident) {
    if let Ok(mut v) = INCIDENTS.lock() {
        v.insert(0, i);
        v.truncate(INCIDENT_CAP);
    }
}

/// Reserve `n` shots against the rolling hourly budget; returns how many are
/// actually allowed (may be fewer, or zero).
fn reserve_shots(n: usize, cap: usize) -> usize {
    let now = now_millis();
    let Ok(mut log) = SHOT_LOG.lock() else { return 0 };
    log.retain(|t| now - *t < 3_600_000.0);
    let free = cap.saturating_sub(log.len());
    let grant = n.min(free);
    for _ in 0..grant {
        log.push(now);
    }
    grant
}

/// Return the newest `n` reservations.
fn refund_shots(n: usize) {
    if let Ok(mut log) = SHOT_LOG.lock() {
        let keep = log.len().saturating_sub(n);
        log.truncate(keep);
    }
}

/// Blocks between two looks at a raid on us. A weapon costs 3 to 5 charge and a
/// player gains one a block, so looking more often finds nobody new to fire.
const RAID_PACE_BLOCKS: f64 = 3.0;
/// Each look reads the planet, the raider's fleet and the shooters.
const RAID_PACE_FLOOR_MS: f64 = 4_000.0;

/// How long to wait before looking at a watched raid again. Follows the chain's
/// own pace, and never slower than the scan the player configured.
fn raid_pace_ms(block_ms: f64, interval_secs: u64) -> f64 {
    let scan = (interval_secs as f64 * 1000.0).max(RAID_PACE_FLOOR_MS);
    (RAID_PACE_BLOCKS * block_ms).clamp(RAID_PACE_FLOOR_MS, scan)
}

/// One follow-up look is waiting at a time, however many ticks ask for it.
static FOLLOWING: AtomicBool = AtomicBool::new(false);

/// While a raid on us is watched, look again after [`raid_pace_ms`]. The sync
/// tick alone would look every 20 s, which at 1.5 s blocks is most of the
/// 22-block window.
fn follow_the_raid(app: &tauri::AppHandle) {
    let cfg = get();
    if !cfg.enabled || watched_raids().is_empty() || FOLLOWING.swap(true, Ordering::SeqCst) {
        return;
    }
    let (app, wait) = (app.clone(), raid_pace_ms(crate::chain_clock::block_ms(), cfg.interval_secs));
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(wait as u64)).await;
        FOLLOWING.store(false, Ordering::SeqCst);
        // Boxed: the look it starts may schedule the next one.
        let next: std::pin::Pin<Box<dyn std::future::Future<Output = ()> + Send>> = Box::pin(async move { tick(&app, true).await });
        next.await;
    });
}

/// planet → what was last said about it there, and when.
static SAID: LazyLock<Mutex<HashMap<String, (String, f64)>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
/// The same words about the same raid are worth repeating once a minute.
const SAY_AGAIN_MS: f64 = 60_000.0;

/// May this be written to the feed? A raid is looked at every few seconds, and
/// most looks find what the last one found. Pure.
fn worth_saying(said: &mut HashMap<String, (String, f64)>, planet: &str, words: &str, now: f64) -> bool {
    if said.get(planet).is_some_and(|(w, at)| w == words && now - at < SAY_AGAIN_MS) {
        return false;
    }
    said.insert(planet.to_string(), (words.to_string(), now));
    true
}

fn say_once(planet: &str, words: &str) -> bool {
    SAID.lock().map(|mut m| worth_saying(&mut m, planet, words, now_millis())).unwrap_or(true)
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
    let run = crate::mcp::telemetry::LoopRun::start("auto_response");
    ensure_restored();
    scan(app_handle, &cfg, &run).await;
    persist_memory();
    if RUN_GEN.load(Ordering::SeqCst) != gen {
        // Invalidated by a watchdog reset mid-scan. Deliberately does NOT clear
        // `RUNNING`: `force_reset_running` already cleared it when it bumped the
        // generation, so a newer tick may own the guard by now. Record the row
        // and touch nothing else.
        run.finish_stale(Some("invalidated by watchdog reset mid-scan".into()));
        return;
    }
    run.finish(None);
    if run.errors.load(Ordering::Relaxed) == 0 {
        crate::mcp::loop_util::report_clean_scan();
    }
    RUNNING.store(false, Ordering::SeqCst);
    follow_the_raid(app_handle);
}

/// One incident, as distilled from the event stream before we go looking for
/// the attacker.
#[derive(Debug, Clone)]
struct Alarm {
    planet_id: String,
    /// The defending roster player, when the planet is one of ours and the
    /// owner is known. None = respond as the primary / unknown.
    defender_player: Option<crate::mcp::types::PlayerId>,
    label: String,
    /// A raid alarm is the urgent one — the 22-block clock is running.
    is_raid: bool,
}

async fn scan(
    app_handle: &tauri::AppHandle,
    cfg: &AutoResponseConfig,
    run: &std::sync::Arc<crate::mcp::telemetry::LoopRun>,
) {
    use crate::mcp::tools::events;

    let client = CosmosClient::new();
    let owned = events::build_owned(true).await;
    if owned.planets.is_empty() {
        return;
    }

    // ── Drain the event buffer since the high-water mark. ──
    let recent = crate::mcp::event_buffer::get_recent(200, None, None);
    let since = *EVENT_HW.lock().unwrap();
    let mut hw = since;
    let mut alarms: HashMap<String, Alarm> = HashMap::new(); // planet -> alarm
    for e in &recent {
        hw = hw.max(e.timestamp);
        // First scan only establishes the baseline; never refight history.
        if since <= 0.0 || e.timestamp <= since {
            continue;
        }
        let Some(threat) = events::classify(e, &owned) else { continue };
        let Some(planet) = owned.planet_for(e) else { continue };
        // A raid alarm supersedes a damage alarm for the same planet.
        let is_raid = threat == events::Threat::RaidArmed
            || threat == events::Threat::HostileInbound
            || e.category.contains("raid");
        let entry = alarms.entry(planet.clone()).or_insert_with(|| Alarm {
            planet_id: planet.clone(),
            defender_player: owned.player_by_planet.get(&planet).and_then(|p| crate::mcp::types::PlayerId::parse(p).ok()),
            label: owned.label_by_planet.get(&planet).cloned().unwrap_or_else(|| "you".into()),
            is_raid,
        });
        entry.is_raid |= is_raid;
    }
    *EVENT_HW.lock().unwrap() = hw;

    // ── Recover raids that were already running ───────────────────────────
    // `RAID_WATCH` is in-memory and only ever populated by a NEW event, so a
    // restart mid-raid leaves the raider parked at our planet and completely
    // unopposed: nothing has shot recently, so nothing alarms, so the planet is
    // never watched. Observed live — a raider sat on 2-6607 through a relaunch
    // and the loop ran 162 times without raising a single incident.
    //
    // Same shape as auto_raid's `readopt_expeditions`: reconcile against
    // reality rather than trying to persist our own bookkeeping. One paged
    // guild-API read of the raid feed, no per-planet queries and no enrichment
    // — we only need the planet ids, and `owned` already tells us which are
    // ours. Runs on a timer rather than once, so a seed that lands during a
    // cold start (when `owned` can still be incomplete) is not the only chance
    // we get. See [`SEED_INTERVAL_MS`].
    let due = LAST_SEED
        .lock()
        .map(|last| now_millis() - *last >= SEED_INTERVAL_MS)
        .unwrap_or(false);
    if due {
        if let Ok(mut last) = LAST_SEED.lock() {
            *last = now_millis();
        }
        seed_raid_watch(&client, &owned).await;
    }

    // ── Sustained defence ────────────────────────────────────────────────
    // Re-raise an alarm for every planet whose raid clock is still running,
    // whether or not anything new happened this scan. Cost is bounded by the
    // number of raids actually running against us (normally one), not by the
    // roster: only watched planets are read.
    let watched: Vec<(String, String)> = RAID_WATCH
        .lock()
        .map(|w| w.iter().map(|(k, v)| (k.clone(), v.clone())).collect())
        .unwrap_or_default();
    for (planet_id, defender) in watched {
        // A planet we could not read has not been seen to be clear. Keep the
        // watch and ask again next scan.
        let Ok(planet) = client.entity("planet", &planet_id).await else { continue };
        let armed =
            crate::mcp::loop_util::read_u64_field(planet.get("planetAttributes"), "blockStartRaid");
        // A raid has TWO phases and the clock only covers the second one.
        // `blockStartRaid` stays 0 for the whole `initiated` phase — the raider
        // is parked at our planet working through the defences, and the clock
        // arms only once our Command Ship dies.
        //
        // Standing down on `armed == 0` therefore did the opposite of the
        // intent: the defence engaged only AFTER our CMD was destroyed, which
        // is exactly when the defender has nothing left to fight with. Verified
        // live — a raider sat at 2-6607 with `raid_status: initiated`,
        // `block_start_raid: 0`, and the watch dropped it on the next scan.
        //
        // So keep fighting while EITHER the clock is running OR a hostile fleet
        // is still parked here. Reading the fleet also re-identifies the
        // attacker, which is what the event path fails to do once the shooting
        // stops ("attacker not identifiable yet").
        let still_here = if armed != 0 {
            true
        } else {
            match raiding_fleet(&client, &planet_id, None, true).await {
                Ok(f) => f.is_some(),
                // Could not look. Keep the watch; standing down needs a "no".
                Err(_) => continue,
            }
        };
        if !still_here {
            if let Ok(mut w) = RAID_WATCH.lock() {
                w.remove(&planet_id);
            }
            // The next visit is a new incident.
            if let Ok(mut r) = RECORDED.lock() {
                r.retain(|(p, _), _| p != &planet_id);
            }
            if let Ok(mut m) = CMD_MOVES.lock() {
                m.remove(&planet_id);
            }
            if let Ok(mut m) = SAID.lock() {
                m.remove(&planet_id);
            }
            crate::mcp::telemetry::tlog(
                "auto_response",
                crate::mcp::telemetry::Sev::Notice,
                format!("{planet_id}: raider gone and clock clear — standing down"),
            );
            // Whatever failed in this raid is over with it.
            if RAID_WATCH.lock().map(|w| w.is_empty()).unwrap_or(false) {
                run.acted();
            }
            continue;
        }
        alarms.entry(planet_id.clone()).or_insert_with(|| Alarm {
            planet_id: planet_id.clone(),
            defender_player: crate::mcp::types::PlayerId::parse(&defender).ok(),
            label: owned
                .label_by_planet
                .get(&planet_id)
                .cloned()
                .unwrap_or_else(|| "you".into()),
            is_raid: true,
        });
    }

    if alarms.is_empty() {
        return;
    }

    crate::mcp::combat_lists::prune_expired();

    // NOTE: this loop deliberately does NOT consult `combat_lists::is_vetoed`.
    //
    // Allies and protected players are vetoes on TARGET SELECTION — they stop
    // `auto_raid` from picking a fight. They must never restrain the response to
    // a fight somebody else picked. If a guild-mate raids us we fight back with
    // everything available, exactly as we would anyone else; the alternative is
    // standing still while an ally empties our ore, which is neither good
    // defence nor good play.
    //
    // The only identity filter on this path is `raiding_fleet`'s
    // `is_team_player` check, which exists so our own vplayers do not shoot each
    // other. That one is about not fighting OURSELVES, not about diplomacy.

    for (_, alarm) in alarms {
        // Keep fighting this one until the raider leaves, even if it never
        // fires another shot. `is_raid` covers both phases: `classify` returns
        // RaidArmed for any non-terminal raid_status on our planet, which
        // includes `initiated`.
        if let (true, Some(defender)) = (alarm.is_raid, &alarm.defender_player) {
            if let Ok(mut w) = RAID_WATCH.lock() {
                w.insert(alarm.planet_id.clone(), defender.to_string());
            }
        }
        run.players.fetch_add(1, Ordering::Relaxed);
        match handle_alarm(app_handle, &client, cfg, &owned, &alarm, run).await {
            Ok(acted) => {
                // An action is a shot landed (or a plan surfaced), not a scan
                // that looked and held its fire.
                run.actions.fetch_add(acted as u32, Ordering::Relaxed);
            }
            Err(e) => {
                run.errors.fetch_add(1, Ordering::Relaxed);
                crate::mcp::telemetry::tlog(
                    "auto_response",
                    crate::mcp::telemetry::Sev::Warn,
                    format!("{}: {}", alarm.planet_id, e),
                );
            }
        }
    }
}

/// planet → times its defender's Command Ship has changed ambit this raid.
static CMD_MOVES: LazyLock<Mutex<HashMap<String, u32>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

/// Send the defender's own Command Ship after `target`, if it may go.
async fn bring_command_ship(app: &tauri::AppHandle, client: &CosmosClient, alarm: &Alarm, target: &str) -> Option<&'static str> {
    let defender = alarm.defender_player.as_ref()?.as_str();
    if CMD_MOVES.lock().ok()?.get(&alarm.planet_id).copied().unwrap_or(0) >= crate::mcp::command_ship::MAX_MOVES {
        return None;
    }
    // The primary signs with the device key, HD index 0.
    let is_primary = crate::game_state::GAME_STATE.read().ok()?.player_id.as_deref() == Some(defender);
    let index = match is_primary {
        true => 0,
        false => crate::mcp::virtual_players::REGISTRY.read().ok()?.find(defender)?.index,
    };
    let player = client.entity("player", defender).await.ok()?;
    let fleet = player.pointer("/Player/fleetId").and_then(|x| x.as_str()).filter(|s| !s.is_empty())?.to_string();
    let ship = crate::mcp::command_ship::Ship {
        player: defender,
        index,
        fleet: &fleet,
        planet: &alarm.planet_id,
        component: "auto_response",
        context: format!("auto_response:{defender}"),
    };
    let moved = crate::mcp::command_ship::bring(app, client, &ship, target).await?;
    *CMD_MOVES.lock().ok()?.entry(alarm.planet_id.clone()).or_default() += 1;
    Some(moved)
}

async fn handle_alarm(
    app: &tauri::AppHandle,
    client: &CosmosClient,
    cfg: &AutoResponseConfig,
    owned: &crate::mcp::tools::events::Owned,
    alarm: &Alarm,
    run: &std::sync::Arc<crate::mcp::telemetry::LoopRun>,
) -> Result<bool, String> {
    // ── 1. Who hit us? ──
    // The GRASS event may be a stub, so the authoritative record comes from the
    // Guild API's planet-activity feed. A raid alarm can also identify the
    // attacker straight from the raiding fleet, which is faster and works even
    // before a single shot has been exchanged.
    // Our struct ids at this planet, so a volley between two OTHER players on a
    // shared planet can't be mistaken for an attack on us.
    let mine: HashSet<String> = owned.structs.clone();
    let attack = crate::mcp::tools::intel::fetch_attack_events(client, &alarm.planet_id, 10)
        .await
        .unwrap_or_default()
        .into_iter()
        .filter(|a| attack_is_current(&a.time, now_millis()))
        .find(|a| {
            let hostile = a
                .attacker_player_id
                .as_deref()
                .map(|p| !crate::mcp::virtual_players::is_team_player(p))
                .unwrap_or(false);
            // Prefer the explicit target id; fall back to matching struct ids
            // when the flat `targetPlayerId` is absent from this payload shape.
            let at_us = a
                .target_player_id
                .as_deref()
                .map(crate::mcp::virtual_players::is_team_player)
                .unwrap_or_else(|| mine.is_empty() || a.hits_any(&mine));
            hostile && at_us
        });

    let from_shots = attack.as_ref().and_then(|a| a.attacker_player_id.clone());
    let visitors = raiding_fleet(client, &alarm.planet_id, from_shots.as_deref(), alarm.is_raid).await;
    // Looked, and nobody hostile is here: the raid ended between the alarm and now.
    let gone = alarm.is_raid && matches!(visitors, Ok(None));
    let raider_fleet = visitors.unwrap_or(None);
    let attacker_player = from_shots.or_else(|| raider_fleet.as_ref().and_then(|f| f.owner.clone()));

    // ── 2. Record the grudge, whatever we decide to do about it. ──
    // This happens even in `harden` and even when no shot is possible: the raid
    // loop uses it to retaliate later, on our schedule instead of theirs.
    // Once per attack: a watched raid comes back through here every scan.
    let seq = attack.as_ref().map(|a| a.seq).unwrap_or(0);
    let new_incident = attacker_player.as_deref().filter(|atk| {
        RECORDED.lock().map(|mut r| first_sight(&mut r, &alarm.planet_id, atk, seq)).unwrap_or(false)
    });
    if let Some(atk) = new_incident {
        let (dmg, lost) = attack
            .as_ref()
            .map(|a| (a.total_damage(), a.destroyed_count()))
            .unwrap_or((0, 0));
        if lost > 0 {
            // Someone's fleet just got smaller. We only know the planet, not
            // which side lost what, so drop every cached composition rather than
            // plan the next volley around a hull that no longer exists.
            crate::mcp::loop_util::invalidate_all_player_structs();
        }
        let g = crate::mcp::combat_lists::record_attack(atk, None, dmg, lost, 0.0);
        crate::mcp::telemetry::decision("auto_response", crate::mcp::telemetry::rule::RESPONSE_GRUDGE, crate::mcp::telemetry::Outcome::Fired, alarm.planet_id.as_str(), format!("{atk}, grudge {}", g.attacks));
        crate::mcp::telemetry::tlog_kv(
            "auto_response",
            crate::mcp::telemetry::Sev::Notice,
            format!("attack on {} ({}) by {}", alarm.planet_id, alarm.label, atk),
            json!({ "attacks": g.attacks, "structs_lost": g.structs_lost, "raid": alarm.is_raid }),
        );
    }

    // Response sits this player out: the grudge is kept, nothing is signed.
    if alarm.defender_player.as_ref().is_some_and(|d| crate::mcp::order_players::off("response", d.as_str())) {
        return Ok(false);
    }

    // Reserve this defender's charge for combat before anything else can
    // return early. The economy loops act once per block per player and a
    // weapon costs several charge, so without this they spend exactly what the
    // response needs — observed live at 2-14676, where auto_response found a
    // co-located shooter with no charge ready while the raid ran.
    if let Some(defender) = &alarm.defender_player {
        crate::mcp::combat_lists::hold_for_combat(defender.as_str());
        crate::mcp::telemetry::decision("auto_response", crate::mcp::telemetry::rule::RESPONSE_HOLD_CHARGE, crate::mcp::telemetry::Outcome::Fired, alarm.planet_id.as_str(), format!("charge held for {defender}"));
    }

    // ── 3. Hardening. ──
    // TOMBSTONE (chain v0.21.0, 2026-08-24): `panic_refine` is dead mechanics.
    // It fired an immediate refine when a raid landed — "refining is the only
    // thing that removes ore from the pot" — and that was true for as long as
    // refining DURING a raid was legal. v0.21.0 pauses all mining and refining
    // on a planet under raid, so the panic refine is now a guaranteed reject
    // that spends the defender's once-per-block action — the exact action the
    // response loop needs for its first shot. The config flag stays (an older
    // config file must still parse) but it no longer does anything. Ore on a
    // raided planet is defended by WINNING now: kill the raider's Command
    // Ship, or recall the fleet (3b below) — there is no launder-it-mid-raid
    // escape hatch any more.

    // ── 3b. Come home. ──────────────────────────────────────────────────────
    // The cheapest defence in the game, and we were not using it.
    //
    // A planet is vulnerable while its owner's fleet is OFF STATION — not merely
    // when the Command Ship is dead. Verified live on 2-7324: a raider arrived
    // at a planet whose owner had gone raiding, and `blockStartRaid` armed on
    // the arrival block with the owner's Command Ship alive and undamaged.
    //
    // The reverse is just as immediate. Bringing the fleet home cleared
    // `blockStartRaid` (2015930 → 0) in a single block, dropped the raid from
    // `shieldsVulnerable` back to `ongoing`, and preserved all 66 ore — with the
    // raiding fleet still parked on the planet. One transaction, no combat, no
    // charge, nothing lost.
    //
    // So whenever we are raided while our own fleet is away, recall it. This is
    // deliberately not gated on `mode`: like `panic_refine` it is purely
    // defensive and never fires a shot.
    if let (true, Some(defender)) = (alarm.is_raid, &alarm.defender_player) {
        // Power first, then position. A Command Ship that is merely switched
        // OFF arms `blockStartRaid` with the fleet still on station, and it is
        // also the precondition the chain checks before allowing a recall — so
        // doing this first fixes the standalone case and unblocks the other.
        if let Err(e) = restore_command_ship(app, client, defender.as_str()).await {
            crate::mcp::telemetry::tlog(
                "auto_response",
                crate::mcp::telemetry::Sev::Warn,
                format!("{}: could not reactivate Command Ship: {e}", alarm.planet_id),
            );
        }
        let recalled = match recall_fleet(app, client, defender.as_str()).await {
            Ok(r) => r,
            Err(e) => {
                crate::mcp::telemetry::tlog(
                    "auto_response",
                    crate::mcp::telemetry::Sev::Warn,
                    format!("{}: could not recall fleet: {e}", alarm.planet_id),
                );
                false
            }
        };
        // r24 T1:3: the player's own rules, in their place after the recall.
        player_rules_after_recall(app, alarm, defender.as_str(), recalled, attacker_player.as_deref()).await;
    }

    // The cooldown exists so one skirmish does not produce dozens of incidents.
    // A RAID is the opposite case: the clock is running, the whole window is
    // about four minutes, and every scan we skip is a shot the raider does not
    // have to survive. At the shipped 300s cooldown a defender got ONE shot per
    // raid against an attacker firing every 38 seconds.
    let cooldown_key = attacker_player.clone().unwrap_or_else(|| alarm.planet_id.clone());
    if cooldown_gags_us(alarm.is_raid, in_cooldown(&cooldown_key, INCIDENT_COOLDOWN_SECS)) {
        return Ok(false);
    }

    // ── 3b. Command Ship triage, in parallel with the response. ──
    // A defender whose command struct died is INSTANTLY raidable and stays
    // that way until a replacement is BUILT — ~15 minutes of proof decay at
    // best, so every minute the initiate waits is a minute added to the
    // vulnerable window. The roster walk rebuilds it eventually; an incident
    // is the moment we KNOW, so start it now. Spawned so it never consumes
    // the response window, and idempotent against the walk doing it first.
    let defender_index = alarm.defender_player.as_ref().and_then(|d| defender_signer(d.as_str()));
    if let Some(idx) = defender_index {
        let app2 = app.clone();
        let pid = alarm.defender_player.clone();
        tauri::async_runtime::spawn(async move {
            let Some(pid) = pid else { return };
            let client = crate::mcp::cosmos_client::CosmosClient::new();
            crate::mcp::auto_build::ensure_command_ship(&app2, &client, &pid, idx).await;
        });
    }

    // ── 4. Pick what to shoot. ──
    // Decapitate: the raider's Command Ship. Killing it while its fleet is away
    // sets `attackerDefeated` and sends the fleet home — every one of the 53
    // attackerDefeated raids on record, and the only mechanic that ends a raid
    // without losing the ore. There is no "shoot whoever shot us" mode any
    // more: it was strictly worse and nobody used it.
    let (fire_target, target_kind) = match raider_fleet.as_ref().and_then(|f| f.command_struct.clone()) {
        Some(cmd) => (Some(cmd), "raider_command_ship"),
        // No live Command Ship (fleet already left, or it is a plain
        // attack rather than a raid) — fall back to the shooter.
        None => (
            attack.as_ref().and_then(|a| a.attacker_struct_id.clone()),
            "attacking_struct",
        ),
    };
    // Still nothing? A hostile fleet parked on our planet IS a target list —
    // "the attack record hasn't resolved yet" used to stand the loop down
    // entirely, which meant the first response always waited on event
    // plumbing while the seize clock ran. Any hull of the raiding fleet is a
    // legal, useful thing to be shooting while the picture sharpens.
    let (fire_target, target_kind) = match fire_target {
        Some(t) => (Some(t), target_kind),
        None => (
            raider_fleet.as_ref().and_then(|f| f.hulls.first().cloned()),
            "raider_fleet_hull",
        ),
    };
    let Some(fire_target) = fire_target else {
        // Nothing left to answer is not a shot missed: say nothing. The watch
        // stands down on its own next look.
        if gone {
            return Ok(false);
        }
        run.blocked("attacker not identifiable yet (no attack record, no visiting fleet)");
        alert(app, alarm, "attacker not yet identifiable — no shot taken");
        return Ok(false);
    };

    // ── 4b. Walk the kill-chain. ──
    // You cannot damage a struct through its living SAME-AMBIT blockers — the
    // blocker absorbs every shot (including counter-immune artillery fire), so
    // shooting the protected target directly wastes the entire response window.
    // Redirect to the current blocker; re-alarms walk strip → kill over scans.
    let resolved = match crate::mcp::tools::strike::resolve_fire_target(client, &fire_target).await {
        // The chain prunes a destroyed struct, so "no such object" IS the dead
        // target — not a read failure to shoot through.
        Err(e) if crate::mcp::cosmos_client::is_absent_object(&e) => {
            Ok((fire_target.clone(), "DOWN".to_string(), String::new()))
        }
        other => other,
    };
    let (fire_target, target_kind) =
        match resolved {
            Ok((t, phase, note)) => {
                if phase == "DOWN" {
                    // The CHOSEN target is dead — but mid-raid the fleet it
                    // came from is still here and still shooting. Standing
                    // down here surrendered the rest of the window; hand the
                    // first live hull to the attrition path instead and only
                    // stop when the fleet has nothing left to shoot at.
                    match raider_fleet.as_ref().and_then(|f| {
                        f.hulls.iter().find(|h| **h != fire_target).cloned()
                    }) {
                        Some(next) => (next, "attrition (prior target destroyed)"),
                        None => {
                            run.blocked("resolved attacker struct already destroyed, no other hulls known");
                            return Ok(false);
                        }
                    }
                } else
                if phase == "STRIP" {
                    crate::mcp::telemetry::tlog(
                        "auto_response",
                        crate::mcp::telemetry::Sev::Info,
                        format!("kill-chain: {}", note),
                    );
                    (t, "blocker (strip phase)")
                } else {
                    (t, target_kind)
                }
            }
            // Resolution is best-effort — on a read failure fall back to the
            // direct target rather than staying silent for the whole window.
            Err(_) => (fire_target, target_kind),
        };

    // ── 5. Who can actually reach it? ──
    // Combat is co-located: only structs at this planet can engage. Every other
    // vplayer's charge bar is useless here, however many we have.
    let shooters = co_located_players(owned, &alarm.planet_id, cfg.include_primary_shooters);
    if shooters.is_empty() {
        run.blocked(format!(
            "no co-located combat structs at {} — nothing can reach the attacker",
            alarm.planet_id
        ));
        alert(app, alarm, "no co-located combat structs — nothing can reach the attacker");
        return Ok(false);
    }

    let mut plan = crate::mcp::tools::intel::plan_strike(
        client,
        &json!({ "target": fire_target, "players": shooters }),
    )
    .await?;
    crate::mcp::tools::intel::keep_safe_command_shots(client, &mut plan).await;
    // ── 5b. Attrition fallback. ──
    // The kill-chain above picks ONE target (Command Ship, or its blocker).
    // When that target sits in an ambit none of our surviving hulls can reach,
    // the old behaviour was to stand down for the rest of the raid — which is
    // how the 2026-08-20 defence of 2-15535 ended up fought BY HAND: our land
    // reach died with two Tanks, the loop had nothing to say about the enemy
    // Battleship greasing our Command Ship from space, and a human made four
    // kills with the Starfighters the loop was ignoring. A raid is a fleet,
    // and a fleet is a TARGET LIST: when the head is out of reach, shoot the
    // body — active shooters die too, and every kill is a permanent slot.
    let mut fire_target = fire_target;
    let mut target_kind = target_kind;
    if !plan.rows.iter().any(|r| r.reachable) {
        let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
        seen.insert(fire_target.clone());
        let mut candidates: Vec<String> = Vec::new();
        if let Some(a) = attack.as_ref().and_then(|a| a.attacker_struct_id.clone()) {
            candidates.push(a);
        }
        if let Some(f) = raider_fleet.as_ref() {
            candidates.extend(f.hulls.iter().cloned());
        }
        candidates.retain(|c| seen.insert(c.clone()));
        // Bounded: each probe is a full strike plan. Six candidates covers a
        // 16-slot fleet's distinct ambits with room to spare.
        for cand in candidates.into_iter().take(6) {
            let Ok(mut p2) = crate::mcp::tools::intel::plan_strike(
                client,
                &json!({ "target": cand, "players": shooters }),
            )
            .await
            else {
                continue;
            };
            crate::mcp::tools::intel::keep_safe_command_shots(client, &mut p2).await;
            // A dead hull resolves with 0 HP — shooting it is a wasted tx.
            if p2.tgt_hp > 0.0 && p2.rows.iter().any(|r| r.reachable) {
                crate::mcp::telemetry::tlog(
                    "auto_response",
                    crate::mcp::telemetry::Sev::Notice,
                    format!(
                        "{} unreachable by every surviving hull — attrition fallback to {}",
                        fire_target, cand
                    ),
                );
                plan = p2;
                fire_target = cand;
                target_kind = "attrition (primary unreachable)";
                break;
            }
        }
    }

    // One shot per player (any action zeroes that player's charge bar), best
    // first, and only from players whose charge is actually ready.
    let charge_ready = charge_ready_map();
    let mut best: HashMap<String, &crate::mcp::tools::intel::StrikeRow> = HashMap::new();
    for r in plan.rows.iter().filter(|r| r.reachable) {
        let Some(pid) = r.player_id.as_deref() else { continue };
        // Charge gate — but ONLY when we actually know the charge. The map is
        // fed by the roster cache, which is EMPTY for up to a full sweep
        // (~18 min) after an app restart, and `.unwrap_or(false)` read that
        // absence as "broke": on 2026-08-20 a defender with ~11,000 blocks of
        // banked charge was refused for an entire raid while the loop reported
        // "none with charge ready". Absent evidence is not evidence of
        // absence; the chain arbitrates an uncharged shot with a clean
        // insufficient-charge reject that costs one ledgered tx — the raid
        // costs the fleet. Skip only on a KNOWN-low reading.
        if let Some(c) = charge_ready.get(pid) {
            if *c < weapon_cost(&r.struct_id, &r.weapon) {
                continue;
            }
        }
        // Least counter risk first, then damage. counter_risk is the honest
        // number (it includes same-ambit counters that reach-based exposure
        // misses — the CMD's 2/2). This used to be a switch; off, the loop
        // fed 3 HP hulls into a defended Command Ship's counters for nothing.
        let e = best.entry(pid.to_string()).or_insert(r);
        // The Command Ship fires only when nothing else of theirs can.
        if (r.is_command, r.counter_risk, -r.score) < (e.is_command, e.counter_risk, -e.score) {
            *e = r;
        }
    }
    let mut shots: Vec<&crate::mcp::tools::intel::StrikeRow> = best.into_values().collect();
    shots.sort_by(|a, b| {
        a.counter_risk
            .cmp(&b.counter_risk)
            .then(b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal))
    });
    // Reorder by temperament. The list is already filtered to reachable shots
    // with charge ready, so every ordering here is legal — what varies is which
    // legal shot we open with, and therefore how readable we are to an opponent
    // watching two engagements in a row.
    //
    // Quality is the sort key inverted: lowest counter_risk and highest score
    // first, so `-(position)` scores the sorted list and temperature 0 leaves it
    // untouched.
    let temperament = crate::mcp::variance::for_role(
        crate::mcp::virtual_players::role_of(alarm.defender_player.as_ref().map(|d| d.as_str()).unwrap_or("")),
    );
    if temperament.temperature > 0.0 || temperament.mistake_rate > 0.0 {
        // Score by position in the already-sorted list: earlier is better, so
        // temperature 0 is a no-op and warmer shuffles the near-equals.
        let mut ranked: Vec<(f64, &crate::mcp::tools::intel::StrikeRow)> = shots
            .iter()
            .enumerate()
            .map(|(i, r)| (-(i as f64), *r))
            .collect();
        let mut reordered = Vec::with_capacity(ranked.len());
        while !ranked.is_empty() {
            let Some(k) = crate::mcp::variance::pick_now(&ranked, |(q, _)| *q, &temperament) else {
                break;
            };
            reordered.push(ranked.remove(k).1);
        }
        shots = reordered;
    }
    let projected: f64 = shots.iter().map(|s| s.expected_dmg).sum();
    let planned = shots.len();

    // Nothing of theirs is reachable by anything of ours: the Command Ship can
    // go where the raider is. Only in a raid, only for the target the kill-chain
    // chose, and only out of a fight it survives. It fires next scan.
    if planned == 0 && alarm.is_raid && cfg.autonomy != Autonomy::Advise && !plan.rows.iter().any(|r| r.reachable) {
        if let Some(ambit) = bring_command_ship(app, client, alarm, &fire_target).await {
            run.acted();
            crate::mcp::feed::report(
                response_line(format!("{} under attack — Command Ship moved to {ambit} to reach {fire_target}", alarm.label), alarm)
                    .sev(crate::mcp::feed::Severity::Notice),
            );
            return Ok(true);
        }
    }

    if planned == 0 {
        // With the attrition fallback and the unknown-charge fix above, this
        // now means what it says: nothing we still own reaches ANY hull of the
        // raiding force, or every reaching hull has KNOWN-insufficient charge.
        // Both are chain facts, not policy timidity.
        run.blocked(format!(
            "{} co-located shooter(s) at {} — none reaches any raiding hull with charge for the shot",
            shooters.len(), alarm.planet_id
        ));
        alert(app, alarm, "no shooter reaches any raiding hull with charge ready");
        return Ok(false);
    }

    // ── 6. Fire, or surface the plan. ──
    let advise = cfg.autonomy == Autonomy::Advise;
    let mut fired = 0usize;
    // The plan on offer is refreshed every look; it is written down when it changes.
    let new_plan = !advise || say_once(&alarm.planet_id, &format!("plan {fire_target} {planned}"));
    if advise {
        // N7: an advising Response signs nothing; its first shot is a
        // Needs-you row (the raid-on-us row's plan when the raid is watched).
        if let Some(s) = shots.first() {
            let have = s.player_id.as_deref().and_then(|p| charge_ready.get(p).copied()).unwrap_or(5);
            let (tty, _, _) = crate::mcp::feed::struct_facts(&fire_target);
            let target_label = match tty {
                Some(t) => format!("{t} {fire_target}"),
                None if target_kind.contains("command") => format!("Command Ship {fire_target}"),
                None => fire_target.clone(),
            };
            crate::mcp::needs_you::note_response_advise(crate::mcp::needs_you::ShotPlan {
                planet: alarm.planet_id.clone(),
                target: fire_target.clone(),
                target_label,
                target_hp: plan.tgt_hp,
                shooter: s.struct_id.clone(),
                shooter_type: crate::mcp::feed::struct_facts(&s.struct_id).0,
                player: if s.hd_index.is_some() { s.player_id.clone() } else { None },
                owner_name: s.player_id.as_deref().map(crate::mcp::feed::name_of).unwrap_or_else(|| s.player.clone()),
                weapon: s.weapon.clone(),
                damage: s.expected_dmg,
                have,
                at_ms: crate::hasher::types::now_millis(),
            });
        }
        let lines: Vec<String> = shots
            .iter()
            .map(|s| {
                format!(
                    "{} · {} [{}, {}] → ~{:.1} dmg, counter exposure {}",
                    s.player, s.struct_id, s.weapon, s.control.as_str(), s.expected_dmg, s.counter_exposure
                )
            })
            .collect();
        if new_plan { crate::mcp::feed::report(
            response_line(
                format!(
                "{} under attack — PLAN: {} shot(s) at {} ({}), ~{:.1} dmg vs {:.0} HP\n{}",
                alarm.label,
                planned,
                fire_target,
                target_kind,
                projected,
                plan.tgt_hp,
                lines.join("\n")
            ),
                alarm,
            )
            .sev(crate::mcp::feed::Severity::Important),
        ); }
    } else {
        let granted = reserve_shots(planned, cfg.max_shots_per_hour);
        if granted == 0 {
            run.blocked(format!("hourly shot budget exhausted ({} max)", cfg.max_shots_per_hour));
            alert(app, alarm, "hourly shot budget exhausted — no response fired");
            return Ok(false);
        }
        // Survival is a RANKING, not a filter (operator doctrine 2026-08-20:
        // "doing nothing shouldn't be a result"). The old gate held every
        // doomed hull back, which on a fleet with no cross-ambit reach meant
        // zero shots for the whole raid — 1-274 sat silent for 8 minutes while
        // holding 41 ore. And the gate's own premise ("dies for 0") is only
        // sometimes true: in the manual override that ended that raid, the
        // doomed Tank landed its damage BEFORE dying, and the raider withdrew.
        // So: survivors keep priority (their trade is strictly better), doomed
        // hulls fire after them rather than never, each logged as the trade it
        // is. The existing order within each class — counter-risk, score,
        // temperament — is preserved.
        let mut doomed: Vec<bool> = Vec::with_capacity(shots.len());
        for s in shots.iter() {
            doomed.push(crate::mcp::tools::intel::shot_is_suicidal(client, s).await);
        }
        let mut tried = 0usize;
        let mut refused = 0usize;
        for &i in fire_order(&doomed).iter() {
            if tried >= granted {
                break;
            }
            let s = &shots[i];
            // A hull killed since the composition was cached cannot fire; the
            // next one in order takes its turn.
            if !crate::mcp::loop_util::struct_standing(client, &s.struct_id, s.player_id.as_deref()).await {
                continue;
            }
            tried += 1;
            if doomed[i] {
                crate::mcp::telemetry::tlog(
                    "auto_response",
                    crate::mcp::telemetry::Sev::Notice,
                    format!(
                        "firing {} knowing {} counter damage will destroy it — trading the hull for pressure",
                        s.struct_id, s.counter_risk
                    ),
                );
            }
            // Hesitate. A defender that answers with identical latency every
            // single time reads as a machine however well it aims; this is the
            // cheapest part of looking human. Bounded well inside the ~2 minute
            // seize window, and zero when the temperament is cold.
            let pause = temperament.hesitation();
            if !pause.is_zero() {
                tokio::time::sleep(pause).await;
            }
            match fire(app, s, &fire_target).await {
                Shot::Landed => fired += 1,
                Shot::Waits => {}
                Shot::Refused => refused += 1,
            }
        }
        // A volley the chain never took must not spend the hour's budget:
        // another planet may need it.
        refund_shots(granted.saturating_sub(fired));
        if fired == 0 && refused == 0 {
            // Held back before signing: the shooter is still charging, or the
            // target is already gone. The next look fires; nothing is stuck.
            return Ok(false);
        }
        if fired == 0 {
            run.blocked(format!("The chain refused {}", if granted == 1 { "the shot".to_string() } else { format!("all {granted} shots") }));
            return Err(format!("{granted} shot(s) at {fire_target} ({target_kind}) all failed"));
        }
        crate::mcp::feed::report(
            response_line(
                format!(
                    "Fired {} for {} at {}{}",
                    if fired == 1 { "1 shot".to_string() } else { format!("{fired} shots") },
                    alarm.label,
                    if target_kind.contains("command") { "the raider's Command Ship".to_string() } else { format!("raider struct {fire_target}") },
                    if target_kind == "raider_command_ship" && projected >= plan.tgt_hp { ", enough to end the raid" } else { "" }
            ),
                alarm,
            )
            .sev(crate::mcp::feed::Severity::Important),
        );
    }

    if fired > 0 {
        crate::mcp::telemetry::decision("auto_response", crate::mcp::telemetry::rule::RESPONSE_SHOOT, crate::mcp::telemetry::Outcome::Fired, alarm.planet_id.as_str(), format!("{fired} shot(s) at {fire_target}"));
    }
    run.acted();
    mark_incident(&cooldown_key);
    if !new_plan {
        return Ok(true);
    }
    record_incident(Incident {
        at_ms: now_millis(),
        planet_id: alarm.planet_id.clone(),
        defender_player: alarm.label.clone(),
        attacker_player,
        attacker_struct: attack.as_ref().and_then(|a| a.attacker_struct_id.clone()),
        fire_target: Some(fire_target),
        target_kind: target_kind.into(),
        mode: if advise { "advise".into() } else { "auto".into() },
        shots_planned: planned,
        shots_fired: fired,
        projected_damage: projected,
        note: format!("target HP {:.0}{}", plan.tgt_hp, incoming_summary(attack.as_ref())),
    });
    Ok(advise || fired > 0)
}

/// What became of one shot.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Shot {
    Landed,
    /// Never signed: our own gate held it (no charge yet, or nothing left to hit).
    Waits,
    Refused,
}

/// Pure: a shot from what signing it said. `None`: it landed.
fn shot_of(err: Option<&str>) -> Shot {
    match err {
        None => Shot::Landed,
        Some(e) if crate::mcp::tx_retry::was_skipped(e) => Shot::Waits,
        Some(_) => Shot::Refused,
    }
}

async fn fire(
    app: &tauri::AppHandle,
    s: &crate::mcp::tools::intel::StrikeRow,
    target: &str,
) -> Shot {
    match s.hd_index {
        Some(index) => {
            let wsys = if s.weapon.eq_ignore_ascii_case("secondary") {
                "secondaryWeapon"
            } else {
                "primaryWeapon"
            };
            let payload = json!({
                "operatingStructId": s.struct_id,
                "targetStructId": [target],
                "weaponSystem": wsys,
            });
            let sent = crate::mcp::tx_retry::sign_with_retry(
                app,
                index,
                "/structs.structs.MsgStructAttack",
                payload,
                &format!("auto_response:{}", s.player_id.clone().unwrap_or_default()),
            )
            .await;
            shot_of(sent.err().as_deref())
        }
        // The primary signs through the webview queue, not the façade.
        None => {
            let args = json!({
                "action_type": "struct_attack",
                "operating_struct_id": s.struct_id,
                "target_struct_id": target,
                "weapon_system": s.weapon,
                "charge_cost": weapon_cost(&s.struct_id, &s.weapon),
            });
            match crate::mcp::tx_retry::submit_with_retry(app, "struct_attack", args, "auto_response:primary").await {
                Ok(r) if r.success => Shot::Landed,
                Ok(_) => Shot::Refused,
                Err(e) => shot_of(Some(&e)),
            }
        }
    }
}

/// A one-line reading of the incoming volley for the INCIDENTS card: what hit
/// us, with what, and how the shots actually resolved. Empty when the attack
/// record hasn't landed yet (a raid alarm can fire before the first shot).
fn incoming_summary(a: Option<&crate::mcp::tools::intel::AttackEvent>) -> String {
    let Some(a) = a else { return String::new() };
    let evaded = a.shots.iter().filter(|s| s.evaded).count();
    let blocked = a.shots.iter().filter(|s| s.blocked).count();
    let countered: u64 = a.shots.iter().filter(|s| s.countered).map(|s| s.countered_damage).sum();
    let hit: Vec<&str> = a
        .shots
        .iter()
        .filter(|s| s.damage_dealt > 0)
        .filter_map(|s| s.target_struct_id.as_deref())
        .collect();
    let mut out = format!(
        " · incoming: {} ({}) {} {}",
        a.attacker_struct_id.as_deref().unwrap_or("?"),
        a.attacker_struct_type.as_deref().unwrap_or("?"),
        a.weapon_system.as_deref().unwrap_or("weapon"),
        a.attacker_ambit
            .as_deref()
            .map(|x| format!("from {x}"))
            .unwrap_or_default()
    );
    out.push_str(&format!(" → {} dmg", a.total_damage()));
    if !hit.is_empty() {
        out.push_str(&format!(" on {}", hit.join(", ")));
    }
    for (n, label) in [(evaded, "evaded"), (blocked, "blocked")] {
        if n > 0 {
            out.push_str(&format!(", {n} {label}"));
        }
    }
    if countered > 0 {
        out.push_str(&format!(", we countered for {countered}"));
    }
    if a.destroyed_count() > 0 {
        out.push_str(&format!(", {} struct(s) LOST", a.destroyed_count()));
    }
    out
}

fn alert(app: &tauri::AppHandle, alarm: &Alarm, why: &str) {
    let _ = app;
    if !say_once(&alarm.planet_id, why) {
        return;
    }
    crate::mcp::feed::report(
        response_line(format!("{} ({}) under attack — {}", alarm.label, alarm.planet_id, why), alarm)
            .sev(crate::mcp::feed::Severity::Important),
    );
}

/// Response's report on the planet under attack (`Map ›`), naming the ids
/// its words carry.
fn response_line(words: String, alarm: &Alarm) -> crate::mcp::feed::FeedLine {
    crate::mcp::feed::FeedLine::order("Response", crate::mcp::feed::clean(&words)).naming_ids().at(&alarm.planet_id)
}

fn in_cooldown(key: &str, cooldown_secs: u64) -> bool {
    let now = now_millis();
    INCIDENT_SEEN
        .lock()
        .map(|m| m.get(key).map(|t| now - *t < cooldown_secs as f64 * 1000.0).unwrap_or(false))
        .unwrap_or(false)
}

/// Adopt any raid already in progress against one of our planets.
///
/// Called once per process. Reads the chain's raid feed and watches every
/// non-terminal raid on a planet we own, so a restart cannot leave a raider
/// unopposed simply because it has stopped shooting.
async fn seed_raid_watch(client: &CosmosClient, owned: &crate::mcp::tools::events::Owned) {
    let rows = match crate::mcp::guild_api::fetch_all_pages(
        |page| client.guild.planet_activity_by_category("raid_status", page),
        3,
    )
    .await
    {
        Ok(r) => r,
        Err(e) => {
            crate::mcp::telemetry::tlog(
                "auto_response",
                crate::mcp::telemetry::Sev::Warn,
                format!("could not seed raid watch: {e}"),
            );
            return;
        }
    };
    let now = now_millis();
    let mut adopted = 0usize;
    for r in crate::mcp::raid_view::reduce_raids(&rows, now, crate::mcp::raid_view::STALE_AFTER_MS) {
        if r.is_terminal() || !owned.planets.contains(&r.planet_id) {
            continue;
        }
        let Some(defender) = owned.player_by_planet.get(&r.planet_id).cloned() else { continue };
        // This RAID (planet, fleet and status time — not the planet, which can
        // be raided again) was considered already: it is still watched, or the
        // watch looked and stood down. Either way the seed has nothing to add.
        match SEEDED_PLANETS.lock() {
            Ok(mut seen) => {
                if !seen.insert(format!("{}|{}|{}", r.planet_id, r.fleet_id.as_deref().unwrap_or(""), r.updated_ms)) {
                    continue;
                }
            }
            Err(_) => continue,
        }
        if RAID_WATCH
            .lock()
            .map(|mut w| w.insert(r.planet_id.clone(), defender).is_some())
            .unwrap_or(true)
        {
            continue; // already watched — not news
        }
        adopted += 1;
        crate::mcp::telemetry::tlog(
            "auto_response",
            crate::mcp::telemetry::Sev::Notice,
            format!("adopted in-progress raid on {} ({})", r.planet_id, r.status),
        );
    }
    if adopted > 0 {
        crate::mcp::telemetry::tlog(
            "auto_response",
            crate::mcp::telemetry::Sev::Notice,
            format!("raid watch seeded with {adopted} in-progress raid(s)"),
        );
    }
}

/// Should the per-attacker cooldown suppress this response?
///
/// The cooldown exists so one skirmish does not produce dozens of incidents.
/// A RAID is the opposite case: the clock is running, the whole window is about
/// four minutes, and every scan skipped is a shot the raider does not have to
/// survive. Live evidence — at the shipped 300s cooldown a defender landed ONE
/// shot against an attacker firing every 38 seconds, and lost the ore.
fn cooldown_gags_us(is_raid: bool, cooling: bool) -> bool {
    !is_raid && cooling
}

fn mark_incident(key: &str) {
    if let Ok(mut m) = INCIDENT_SEEN.lock() {
        m.insert(key.to_string(), now_millis());
    }
}

/// A hostile fleet parked at one of our planets, with its Command Ship.
#[derive(Debug, Clone, Default)]
struct RaiderFleet {
    #[allow(dead_code)]
    fleet_id: String,
    owner: Option<String>,
    command_struct: Option<String>,
    /// Every hull in the fleet's four ambit rows — the attrition-fallback
    /// candidate list for when the Command Ship sits in an ambit nothing of
    /// ours can viably reach (see the fallback below step 5).
    hulls: Vec<String>,
}

/// Is a recall both needed and possible?
///
/// Needed when the fleet is not on station at `home`. Possible only with an
/// ONLINE command struct: the chain rejects the move otherwise ("fleet (9-X)
/// needs an online command struct before deploy"), so a player whose Command
/// Ship is dead or still building cannot use this escape at all.
///
/// NOTE: an off-station fleet is only ONE of the two ways to be raidable — see
/// [`should_restore_command_ship`] for the other.
fn should_recall(status: Option<&str>, at: &str, home: &str, cmd_online: bool) -> bool {
    if home.is_empty() {
        return false;
    }
    let on_station = status == Some("onStation") && at == home;
    !on_station && cmd_online
}

/// The OTHER way to be raidable: a Command Ship that is merely switched OFF.
///
/// Measured live (2026-08-12, planet 2-10784): `deactivate` on the Command Ship
/// moved its status 7 → 3 and armed `blockStartRaid` in the same block **with
/// the fleet still on station**; `activate` cleared it again. The gate is the
/// ONLINE bit, not presence — so `should_recall` returning false because
/// `cmd_online` is false is precisely the case where the planet is exposed and
/// nothing was fixing it: the recall is skipped, and no loop anywhere ever
/// called `MsgStructActivate`.
///
/// This matters at roster scale rather than as a curiosity. Substation 4-1
/// carries ~1,283 connections and `connectionCapacity` dilutes as connections
/// grow, so a capacity squeeze can drop many Command Ships offline at once and
/// silently arm every one of those planets.
///
/// Reactivating is the cheapest possible defence: one transaction, no combat,
/// and it also unblocks the recall path for a fleet that is genuinely away.
fn should_restore_command_ship(cmd: &str, cmd_online: bool) -> bool {
    !cmd.is_empty() && !cmd_online
}

/// May this Command Ship be switched on, by the chain's own answer? Pure.
fn can_switch_on(chain: &Result<serde_json::Value, String>) -> bool {
    match chain {
        Ok(e) => !crate::mcp::loop_util::parse_bool(e.pointer("/structAttributes/isDestroyed")),
        // Gone from the chain: nothing to switch on. A read that failed for
        // any other reason does not hold a defence back.
        Err(e) => !crate::mcp::cosmos_client::is_absent_object(e),
    }
}

/// The index that signs `player`'s own defence (recall, reactivate, the
/// Command Ship rebuild): a roster player's own index; the primary's index 0
/// only with Protect my own planet and fleet on (precedent `auto_infuse`).
/// Off, the primary has none: exactly the loop before Protect. Pure.
pub fn response_signer(roster_index: Option<u32>, is_primary: bool, protect_own: bool) -> Option<u32> {
    match roster_index {
        Some(i) => Some(i),
        None if is_primary && protect_own => Some(0),
        None => None,
    }
}

/// [`response_signer`] for a live player id.
fn defender_signer(player: &str) -> Option<u32> {
    let roster = crate::mcp::virtual_players::REGISTRY
        .read()
        .unwrap_or_else(|e| e.into_inner())
        .players
        .iter()
        .find(|v| v.player_id.as_deref() == Some(player))
        .map(|v| v.index);
    let is_primary = !player.is_empty()
        && crate::game_state::GAME_STATE.read().ok().and_then(|g| g.player_id.clone()).as_deref() == Some(player);
    response_signer(roster, is_primary, crate::mcp::protect::on())
}

/// Bring `player`'s fleet home if it is off station, restoring their shields.
///
/// Returns `Ok(())` when there is nothing to do as well as when the recall was
/// signed — "already home" is the common case and is not an error.
///
/// See the call site for why this matters: on-station is what confers
/// invulnerability, so a fleet that wandered off is the whole reason the planet
/// is raidable, and the move undoes it in one block.
async fn recall_fleet(
    app: &tauri::AppHandle,
    client: &CosmosClient,
    player: &str,
) -> Result<bool, String> {
    let pl = client.entity("player", player).await?;
    let p = pl.get("Player");
    let home = p.and_then(|x| x.get("planetId")).and_then(|x| x.as_str()).unwrap_or("");
    let fleet = p.and_then(|x| x.get("fleetId")).and_then(|x| x.as_str()).unwrap_or("");
    if home.is_empty() || fleet.is_empty() {
        return Ok(false);
    }
    let fl = client.entity("fleet", fleet).await?;
    let f = fl.get("Fleet");
    let at = f.and_then(|x| x.get("locationId")).and_then(|x| x.as_str()).unwrap_or("");
    let status = f.and_then(|x| x.get("status")).and_then(|x| x.as_str());
    // A fleet cannot deploy without an ONLINE command struct, so a recall would
    // be rejected outright while the Command Ship is dead or still building.
    let cmd = f.and_then(|x| x.get("commandStruct")).and_then(|x| x.as_str()).unwrap_or("");
    let cmd_online = if cmd.is_empty() {
        false
    } else {
        let e = client.entity("struct", cmd).await?;
        crate::mcp::loop_util::parse_bool(
            e.get("structAttributes").and_then(|x| x.get("isOnline")),
        )
    };
    if !should_recall(status, at, home, cmd_online) {
        return Ok(false);
    }
    // A roster player signs with its own key; the primary only with Protect
    // on, at index 0. Off, the primary is left to steer his own fleet.
    let Some(index) = defender_signer(player) else {
        note_unsigned(crate::mcp::telemetry::rule::RESPONSE_RECALL, home, player);
        return Ok(false);
    };
    crate::mcp::tx_retry::sign_with_retry(
        app,
        index,
        "/structs.structs.MsgFleetMove",
        json!({ "fleetId": fleet, "destinationLocationId": home }),
        &format!("auto_response:{player}"),
    )
    .await?;
    crate::mcp::telemetry::tlog(
        "auto_response",
        crate::mcp::telemetry::Sev::Notice,
        format!("recalled {player}'s fleet {fleet} from {at} to {home} — shields restored"),
    );
    crate::mcp::telemetry::decision("auto_response", crate::mcp::telemetry::rule::RESPONSE_RECALL, crate::mcp::telemetry::Outcome::Fired, home, format!("fleet {fleet} home"));
    Ok(true)
}

/// Switch `player`'s Command Ship back on if it is off, restoring their shields.
///
/// The companion to [`recall_fleet`] for the other route to raidability. Both
/// are pure defence — no shot is fired — and both are one transaction. Returns
/// `Ok(())` when there was nothing to do; "already online" is the common case
/// and is not an error.
///
/// Deliberately runs BEFORE the recall: bringing the Command Ship back online
/// both clears `blockStartRaid` on its own AND satisfies the chain's
/// "needs an online command struct before deploy" precondition, so a player who
/// is off-station *and* powered down can be rescued by the two calls in order.
async fn restore_command_ship(
    app: &tauri::AppHandle,
    client: &CosmosClient,
    player: &str,
) -> Result<(), String> {
    let pl = client.entity("player", player).await?;
    let fleet = pl
        .get("Player")
        .and_then(|x| x.get("fleetId"))
        .and_then(|x| x.as_str())
        .unwrap_or("");
    if fleet.is_empty() {
        return Ok(());
    }
    let fl = client.entity("fleet", fleet).await?;
    let cmd = fl
        .get("Fleet")
        .and_then(|x| x.get("commandStruct"))
        .and_then(|x| x.as_str())
        .unwrap_or("");
    if cmd.is_empty() {
        return Ok(()); // destroyed or never built — rebuilding is not our job
    }
    let e = client.entity("struct", cmd).await?;
    let attrs = e.get("structAttributes");
    let cmd_online = crate::mcp::loop_util::parse_bool(attrs.and_then(|x| x.get("isOnline")));
    if !should_restore_command_ship(cmd, cmd_online) {
        return Ok(());
    }
    // Shot down: the snapshot already says so. The rebuild is not our job.
    if crate::mcp::loop_util::parse_bool(attrs.and_then(|x| x.get("isDestroyed"))) {
        return Ok(());
    }
    // A half-built Command Ship cannot be switched on; leave it to auto_build.
    if !crate::mcp::loop_util::parse_bool(attrs.and_then(|x| x.get("isBuilt"))) {
        return Ok(());
    }
    // A roster player signs with its own key; the primary only with Protect
    // on, at index 0. Off, the primary is left to steer his own fleet.
    let Some(index) = defender_signer(player) else {
        note_unsigned(crate::mcp::telemetry::rule::RESPONSE_REACTIVATE, cmd, player);
        return Ok(());
    };
    // The snapshot can still hold a ship that was just shot down as built and
    // off: only the chain knows it is gone, and it is asked before each try.
    if !can_switch_on(&client.query_entity("struct", cmd).await) {
        return Ok(());
    }
    crate::mcp::tx_retry::sign_with_retry(
        app,
        index,
        "/structs.structs.MsgStructActivate",
        json!({ "structId": cmd }),
        &format!("auto_response:{player}"),
    )
    .await?;
    crate::mcp::telemetry::tlog(
        "auto_response",
        crate::mcp::telemetry::Sev::Notice,
        format!("reactivated {player}'s Command Ship {cmd} — shields restored"),
    );
    crate::mcp::telemetry::decision("auto_response", crate::mcp::telemetry::rule::RESPONSE_REACTIVATE, crate::mcp::telemetry::Outcome::Fired, cmd, format!("Command Ship {cmd} on"));
    Ok(())
}

/// r24 T1:3: run the player's own Response rules after the recall (their
/// place in Response's steps). A rule fires only when every condition it
/// was built with holds now; a fact the app cannot read holds nothing.
/// `Guard the Extractor` = the fleet home, then its Command Ship (or a
/// Starfighter) guards the planet's Extractor: one Defense set, charged.
async fn player_rules_after_recall(app: &tauri::AppHandle, alarm: &Alarm, defender: &str, recalled: bool, raider: Option<&str>) {
    use crate::mcp::doctrine_versions::{Cond, Then};
    use crate::mcp::telemetry::{decision, rule, Outcome};
    let rules = crate::mcp::doctrine_versions::player_rules();
    for r in rules.rules.iter().filter(|r| r.order == "response") {
        let Then::RecallGuard { guard, ward } = &r.then else { continue };
        let subject = format!("{} · {}", alarm.planet_id, r.name);
        // Protect: the primary has a signer only with it on (defender_signer).
        let fleet_of = |s: &crate::mcp::perception::Snapshot| s.player_row(defender).and_then(|p| p.get("fleetId")).and_then(|v| v.as_str()).map(String::from);
        let holds = r.when.iter().all(|c| match c {
            Cond::RaidOpens => alarm.is_raid,
            Cond::FleetAway => recalled,
            Cond::RaiderRival => raider.is_some_and(crate::mcp::combat_lists::is_rival),
            Cond::ExtractorNearRipe { .. } => crate::mcp::doctrine_versions::extractor_near_ripe(&alarm.planet_id) == Some(true),
            Cond::CommandIn { ambit } => crate::mcp::perception::with_snapshot(|s| {
                let f = fleet_of(s)?;
                s.structs.values().find(|x| x.location_id == f && type_named(&x.type_id).as_deref() == Some("Command Ship")).map(|x| x.operating_ambit.eq_ignore_ascii_case(ambit))
            })
            .flatten()
                == Some(true),
        });
        if !holds {
            continue;
        }
        if r.who == "you" {
            decision("auto_response", rule::RESPONSE_PLAYER, Outcome::Held, subject, "waits for you");
            crate::mcp::feed::report(response_line(format!("{} matched · your fleet was away · {} guards your {} when you act", r.name, guard, ward), alarm).sev(crate::mcp::feed::Severity::Important));
            continue;
        }
        let pair = crate::mcp::perception::with_snapshot(|s| {
            let f = fleet_of(s)?;
            let g = s.structs.values().filter(|x| x.location_id == f && type_named(&x.type_id).as_deref() == Some(guard.as_str())).map(|x| x.id.clone()).min()?;
            let w = s.structs.values().filter(|x| x.location_type == "planet" && x.location_id == alarm.planet_id && type_named(&x.type_id).as_deref() == Some(ward.as_str())).map(|x| x.id.clone()).min()?;
            Some((g, w))
        })
        .flatten();
        let Some((g, w)) = pair else {
            decision("auto_response", rule::RESPONSE_PLAYER, Outcome::Held, subject, format!("no {guard} or {ward} read"));
            continue;
        };
        let Some(index) = defender_signer(defender) else {
            note_unsigned(rule::RESPONSE_PLAYER, &subject, defender);
            continue;
        };
        match crate::mcp::tx_retry::sign_with_retry(app, index, "/structs.structs.MsgStructDefenseSet", json!({ "defenderStructId": g, "protectedStructId": w }), &format!("auto_response:{defender}")).await {
            Ok(_) => decision("auto_response", rule::RESPONSE_PLAYER, Outcome::Fired, subject, format!("{guard} {g} guards {ward} {w}")),
            Err(e) => decision("auto_response", rule::RESPONSE_PLAYER, Outcome::Held, subject, e),
        }
    }
}

/// A struct type's name from its id (the game's catalogue).
fn type_named(type_id: &str) -> Option<String> {
    let id: u64 = type_id.parse().ok()?;
    let gs = crate::game_state::GAME_STATE.read().ok()?;
    gs.struct_types.values().find(|t| t.id == id).map(|t| t.name.clone())
}

/// r24 D2: a Response act that matched but has nobody to sign it. For the
/// primary with Protect off that is the setting holding it.
fn note_unsigned(rule: &'static str, subject: &str, player: &str) {
    let why = if crate::mcp::virtual_players::is_team_player(player) && !crate::mcp::protect::on() {
        "Protect my own planet and fleet is off".to_string()
    } else {
        format!("no signer for {player}")
    };
    crate::mcp::telemetry::decision("auto_response", rule, crate::mcp::telemetry::Outcome::Held, subject, why);
}

/// Is this fleet a raider we can actually shoot at `planet_id`?
///
/// Split out from [`raiding_fleet`] so the "keep looking" semantics below are
/// testable without a chain to talk to.
fn hostile_and_here(
    owner: Option<&str>,
    location: Option<&str>,
    planet_id: &str,
    is_team: fn(&str) -> bool,
) -> bool {
    // One of ours visiting is not a raider.
    if owner.map(is_team).unwrap_or(false) {
        return false;
    }
    // Combat is co-located: a Command Ship sitting at its own home planet is
    // unreachable from ours, and firing at it would just burn the roster's
    // charge on a guaranteed reject.
    location == Some(planet_id)
}

/// Find the hostile fleet sitting at `planet_id` and resolve its Command Ship.
///
/// Two routes, because each covers the other's blind spot:
/// * If we already know who shot us, go straight to their fleet and confirm it
///   is parked here. This works even before a raid clock has armed.
/// * Otherwise sweep every fleet parked at the planet and take the first
///   hostile one.
///
/// `sweep_anyway` sweeps even when the named attacker is not here: during a
/// raid the fleet to fight is whoever is parked on us, and a shooter who has
/// since left must not hide it. Outside a raid it stays off, so one player's
/// hit-and-run is never answered by shooting a bystander.
///
/// `Err` is "could not look everywhere", which is not "nobody is here".
///
/// That sweep used to read `locationListStart` alone — the HEAD of the planet's
/// visitor list — and return `None` outright if that one fleet turned out to be
/// friendly. The visitor list is a linked list, so a single friendly fleet
/// ahead of the raider blinded the defence completely: no raider found means
/// the watch stands down and the planet is left to be seized. Worse, it was
/// self-inflicted — `auto_defend` sending a teammate's fleet to help is exactly
/// what puts a friendly entry at the head of that list.
async fn raiding_fleet(
    client: &CosmosClient,
    planet_id: &str,
    attacker_player: Option<&str>,
    sweep_anyway: bool,
) -> Result<Option<RaiderFleet>, String> {
    let is_team: fn(&str) -> bool = crate::mcp::virtual_players::is_team_player;

    // Candidates, best first. A named attacker is the strongest signal, so try
    // their fleet before paying for the visitor walk.
    let mut named: Option<String> = None;
    if let Some(atk) = attacker_player.filter(|p| !is_team(p)) {
        if let Ok(pl) = client.entity("player", atk).await {
            if let Some(f) = pl
                .get("Player")
                .and_then(|p| p.get("fleetId"))
                .and_then(|x| x.as_str())
                .filter(|s| !s.is_empty())
            {
                named = Some(f.to_string());
            }
        }
    }
    if let Some(fleet_id) = &named {
        if let Some(r) = hostile_fleet_at(client, fleet_id, planet_id, is_team).await? {
            return Ok(Some(r));
        }
        if !sweep_anyway {
            return Ok(None);
        }
    }
    // Reuses the spectator's walker: both list directions, with the same
    // dangling-pointer guard. Sorted only so the pick is deterministic —
    // `locations_at_planet` returns a set.
    let (locations, mut complete) = crate::mcp::spectator::try_locations_at_planet(client, planet_id).await;
    let mut visitors: Vec<String> = locations.into_iter().filter(|id| id != planet_id).collect();
    visitors.sort();

    for fleet_id in visitors {
        if named.as_deref() == Some(fleet_id.as_str()) {
            continue; // just read
        }
        match hostile_fleet_at(client, &fleet_id, planet_id, is_team).await {
            Ok(Some(r)) => return Ok(Some(r)),
            // Friendly or gone: the raider may be further down the list.
            Ok(None) => {}
            Err(_) => complete = false,
        }
    }
    if complete {
        Ok(None)
    } else {
        Err(format!("not every fleet at {planet_id} could be read"))
    }
}

/// `fleet_id` as a [`RaiderFleet`], if it is hostile and parked at `planet_id`.
async fn hostile_fleet_at(
    client: &CosmosClient,
    fleet_id: &str,
    planet_id: &str,
    is_team: fn(&str) -> bool,
) -> Result<Option<RaiderFleet>, String> {
    let fleet = match client.entity("fleet", fleet_id).await {
        Ok(f) => f,
        Err(e) if crate::mcp::perception::is_not_found(&e) => return Ok(None),
        Err(e) => return Err(e),
    };
    let Some(f) = fleet.get("Fleet") else { return Err(format!("{fleet_id} read without a Fleet")) };
    let owner = f.get("owner").and_then(|x| x.as_str()).map(String::from);
    if !hostile_and_here(
        owner.as_deref(),
        f.get("locationId").and_then(|x| x.as_str()),
        planet_id,
        is_team,
    ) {
        return Ok(None);
    }
    let command_struct = f
        .get("commandStruct")
        .and_then(|x| x.as_str())
        .filter(|s| !s.is_empty())
        .map(String::from);
    // A destroyed Command Ship is not a target.
    let command_struct = match command_struct {
        Some(cs) => {
            let dead = client
                .entity("struct", &cs)
                .await
                .map(|e| {
                    crate::mcp::loop_util::parse_bool(
                        e.get("structAttributes").and_then(|a| a.get("isDestroyed")),
                    )
                })
                .unwrap_or(true);
            if dead {
                None
            } else {
                Some(cs)
            }
        }
        None => None,
    };
    let mut hulls: Vec<String> = Vec::new();
    for row in ["water", "land", "air", "space"] {
        if let Some(arr) = f.get(row).and_then(|x| x.as_array()) {
            hulls.extend(
                arr.iter()
                    .filter_map(|x| x.as_str())
                    .filter(|id| !id.is_empty())
                    .map(String::from),
            );
        }
    }
    Ok(Some(RaiderFleet { fleet_id: fleet_id.to_string(), owner, command_struct, hulls }))
}

/// Team players with structs AT `planet_id` — the only ones that can engage.
/// In practice this is the attacked player itself plus any teammate whose fleet
/// happens to be parked there.
fn co_located_players(
    owned: &crate::mcp::tools::events::Owned,
    planet_id: &str,
    include_primary: bool,
) -> Vec<String> {
    let mut out: HashSet<String> = HashSet::new();
    if let Some(pid) = owned.player_by_planet.get(planet_id) {
        out.insert(pid.clone());
    }
    if !include_primary {
        if let Some(me) = crate::game_state::GAME_STATE.read().ok().and_then(|g| g.player_id.clone()) {
            // Only exclude the primary when it isn't the victim — a player under
            // attack always defends itself.
            let victim = owned.player_by_planet.get(planet_id).cloned().unwrap_or_default();
            if victim != me {
                out.remove(&me);
            }
        }
    }
    out.into_iter().collect()
}

/// player_id -> current charge, from the roster cache (primary from game state).
fn charge_ready_map() -> HashMap<String, u64> {
    let mut m: HashMap<String, u64> = crate::mcp::roster_cache::all_rows()
        .into_iter()
        .map(|r| (r.player_id, r.charge))
        .collect();
    if let Ok(gs) = crate::game_state::GAME_STATE.read() {
        if let Some(me) = gs.player_id.clone() {
            m.insert(me, gs.get_charge());
        }
    }
    m
}

/// Charge cost of one weapon on one struct, from synced struct types.
/// Falls back to the genesis default of 3 when types aren't synced yet.
fn weapon_cost(struct_id: &str, weapon: &str) -> u64 {
    let gs = crate::game_state::GAME_STATE.read().unwrap();
    gs.structs
        .get(struct_id)
        .and_then(|s| gs.struct_types.get(&s.struct_type_id.to_string()))
        .and_then(|t| {
            if weapon.eq_ignore_ascii_case("secondary") {
                t.secondary_weapon_charge
            } else {
                t.primary_weapon_charge
            }
        })
        .unwrap_or(3)
}

/// Firing order over an already-ranked shot list: survivors first, doomed
/// hulls AFTER them — never dropped. Stable, so the caller's ranking
/// (counter-risk, score, temperament) is preserved within each class.
///
/// This encodes the 2026-08-20 doctrine change: survival is a ranking, not a
/// filter. The predecessor `continue`d over doomed shooters, and a fleet with
/// no cross-ambit reach therefore fired NOTHING for an entire raid.
fn fire_order(doomed: &[bool]) -> Vec<usize> {
    let mut order: Vec<usize> = (0..doomed.len()).collect();
    order.sort_by_key(|&i| doomed[i]);
    order
}

#[cfg(test)]
mod tests {
    /// Doomed shooters are DEPRIORITISED, never dropped: every index survives
    /// into the firing order, survivors lead, and the caller's ranking holds
    /// within each class. If someone reintroduces a filter here, this fails.
    #[test]
    fn doomed_shooters_fire_last_but_always_fire() {
        // ranked: s0 (survivor), s1 (doomed), s2 (survivor), s3 (doomed)
        let order = super::fire_order(&[false, true, false, true]);
        assert_eq!(order, vec![0, 2, 1, 3], "survivors first, stable within class");

        // The scout1 / 1-274 case: EVERY reaching shooter is doomed. The old
        // gate fired nothing for the whole raid; now the ranking stands as-is.
        assert_eq!(super::fire_order(&[true, true, true]), vec![0, 1, 2]);

        assert_eq!(super::fire_order(&[]), Vec::<usize>::new());
    }

    use super::*;

    #[test]
    fn defaults_are_safe() {
        let c = AutoResponseConfig::default();
        assert!(!c.enabled, "must not fight on first launch");
        assert_eq!(c.autonomy, Autonomy::Advise, "enabling it shows the plan first");
        assert!(!c.include_primary_shooters, "the primary's charge stays home");
    }

    /// The live failure of 2026-11: a volley from October was read as the
    /// attack in progress on every scan for a day.
    #[test]
    fn only_a_recent_attack_describes_the_present() {
        let now = crate::mcp::onboarding::parse_ts("2026-11-24 20:54:00+00").unwrap() as f64;
        assert!(attack_is_current("2026-11-24 20:53:10.135966+00", now));
        assert!(!attack_is_current("2026-11-24 20:40:00+00", now));
        assert!(!attack_is_current("2026-10-01 15:46:29.429489+00", now));
        assert!(attack_is_current("", now), "an undated row follows a live event");
    }

    /// One attack is one entry on the grudge list, however many scans see it.
    #[test]
    fn an_attack_is_recorded_once() {
        let mut seen = HashMap::new();
        assert!(first_sight(&mut seen, "2-9462", "1-61", 41));
        assert!(!first_sight(&mut seen, "2-9462", "1-61", 41), "the next scan");
        assert!(!first_sight(&mut seen, "2-9462", "1-61", 0), "the row aged out; not a new attack");
        assert!(first_sight(&mut seen, "2-9462", "1-61", 42), "a new volley");
        // A raider who never fires is one incident.
        assert!(first_sight(&mut seen, "2-9462", "1-406", 0));
        assert!(!first_sight(&mut seen, "2-9462", "1-406", 0));
        // seq is per planet.
        assert!(first_sight(&mut seen, "2-7", "1-61", 3));
    }

    /// A raid must never be gagged by the per-attacker cooldown: the raider
    /// stops shooting once the clock is armed and simply grinds the proof, so
    /// waiting for "new activity" means waiting out the raid.
    #[test]
    fn a_raid_keeps_firing_through_the_cooldown() {
        assert!(!cooldown_gags_us(true, true), "a live raid must not be gagged");
        assert!(!cooldown_gags_us(true, false));
        // A plain skirmish still gets the anti-spam cooldown.
        assert!(cooldown_gags_us(false, true));
        assert!(!cooldown_gags_us(false, false));
    }

    /// Recall is the cheapest defence we have — verified live on 2-7324, where
    /// bringing the fleet home cleared `blockStartRaid` in one block with the
    /// raider still parked. But it is only available with an ONLINE command
    /// struct, which is exactly the case a freshly-decapitated player is NOT in.
    /// Golden (r24 B4): with Protect off, who signs a defence is exactly
    /// what it was: a roster player its own index, the primary nobody.
    #[test]
    fn protect_off_is_the_loop_before_protect() {
        for (roster, primary) in [(Some(4219), false), (Some(3), false), (None, true), (None, false)] {
            assert_eq!(response_signer(roster, primary, false), roster, "{roster:?} primary={primary}");
        }
        // Every signing site goes through the one switch-aware lookup; none
        // reads the roster for an index of its own any more.
        let src = include_str!("auto_response.rs");
        let body = &src[..src.find("#[cfg(test)]").unwrap()];
        assert_eq!(body.matches("defender_signer(").count(), 5, "recall, reactivate, triage, the player's own rule (r24 T1:3) + the fn itself");
        assert!(!body.contains("the primary signs elsewhere"));
    }

    /// Protect on: the primary's recall, reactivate and Command Ship rebuild
    /// sign at index 0; a roster player keeps its own key.
    #[test]
    fn protect_on_signs_the_primarys_defence_at_index_0() {
        assert_eq!(response_signer(None, true, true), Some(0));
        assert_eq!(response_signer(Some(4219), false, true), Some(4219));
        assert_eq!(response_signer(None, false, true), None, "an unknown player is never signed for");
    }

    #[test]
    fn recall_only_when_away_and_able() {
        const HOME: &str = "2-7324";
        // Away with a working Command Ship: the whole point.
        assert!(should_recall(Some("away"), "2-7354", HOME, true));
        // On station already — nothing to do, and no wasted transaction.
        assert!(!should_recall(Some("onStation"), HOME, HOME, true));
        // "onStation" somewhere that is not home still counts as away.
        assert!(should_recall(Some("onStation"), "2-7354", HOME, true));
        // Command Ship dead or mid-rebuild: the chain would reject the move.
        assert!(!should_recall(Some("away"), "2-7354", HOME, false));
        // Unknown home: never guess a destination.
        assert!(!should_recall(Some("away"), "2-7354", "", true));
    }

    /// 2-16595, 2026-12-26: Response beat the raider in 27 s and then read
    /// "stuck", because its last shot had only been waiting for charge.
    #[test]
    fn a_shot_that_waits_for_charge_is_not_a_failed_one() {
        let waits = "skipped by the mirror (insufficient_charge): MsgStructAttack: 1-90621 has 1 charge at 4910148, needs 5 (ready at 4910152)";
        assert_eq!(shot_of(Some(waits)), Shot::Waits);
        assert_eq!(shot_of(Some("failed to execute message; message index: 0: struct (5-1) not found")), Shot::Refused);
        assert_eq!(shot_of(None), Shot::Landed);
    }

    /// A Command Ship shot down in the raid was asked to switch on every few
    /// seconds until the raid ended (372 refused signatures in one day).
    #[test]
    fn a_dead_command_ship_is_not_switched_on() {
        let ship = |dead: bool| Ok(json!({ "Struct": { "id": "5-2391" }, "structAttributes": { "isBuilt": true, "isOnline": false, "isDestroyed": dead } }));
        assert!(can_switch_on(&ship(false)));
        assert!(!can_switch_on(&ship(true)));
        assert!(!can_switch_on(&Err("LCD error 404: codespace structs code 1050: object not found".into())));
        assert!(can_switch_on(&Err("LCD error 502 Bad Gateway".into())));
    }

    /// The gap this closes. A planet is raidable by EITHER route — fleet off
    /// station, or Command Ship merely switched off — and only the first had an
    /// owner. Measured on 2-10784: `deactivate` armed `blockStartRaid` with the
    /// fleet still on station, `activate` cleared it.
    ///
    /// Note the exact overlap with `should_recall`: where that returns false
    /// *because* `cmd_online` is false, this returns true. The recall gives up
    /// on precisely the player who is exposed, which is why nothing was fixing
    /// it — and why this runs first.
    #[test]
    fn a_powered_down_command_ship_is_restored() {
        const HOME: &str = "2-7324";
        // Switched off — the case that had no owner.
        assert!(should_restore_command_ship("5-2391", false));
        // Already online: nothing to do, no wasted transaction.
        assert!(!should_restore_command_ship("5-2391", true));
        // Destroyed / never built: rebuilding belongs to auto_build, not here.
        assert!(!should_restore_command_ship("", false));

        // The two defences are complementary, never both idle when exposed.
        let (status, at, cmd_online) = (Some("onStation"), HOME, false);
        assert!(
            !should_recall(status, at, HOME, cmd_online),
            "recall correctly declines — the fleet is already home"
        );
        assert!(
            should_restore_command_ship("5-2391", cmd_online),
            "…so the reactivation must be the one to answer"
        );
    }

    /// A friendly fleet parked at our planet must not hide the raider behind
    /// it. `locationListStart` is the HEAD of a linked list, and the old code
    /// tested only that one entry — so a teammate sent by `auto_defend` was
    /// enough to make the raid invisible and stand the defence down.
    #[test]
    fn a_friendly_fleet_at_the_head_does_not_hide_the_raider() {
        const HOME: &str = "2-6607";
        let is_team: fn(&str) -> bool = |p: &str| p == "1-275" || p == "1-2136";
        // (fleet, owner, location) in visitor-list order: ours first.
        let visitors = [
            ("9-2136", Some("1-2136"), Some(HOME)), // teammate helping out
            ("9-61", Some("1-61"), Some(HOME)),     // the actual raider
        ];
        let picked = visitors
            .iter()
            .find(|(_, owner, loc)| hostile_and_here(*owner, *loc, HOME, is_team))
            .map(|(f, ..)| *f);
        assert_eq!(picked, Some("9-61"), "the raider behind a friendly must still be found");
    }

    /// The co-location rule still holds: a hostile fleet that has gone home is
    /// unreachable, and shooting at it only burns charge on a certain reject.
    #[test]
    fn a_hostile_fleet_that_left_is_not_a_target() {
        const HOME: &str = "2-6607";
        let is_team: fn(&str) -> bool = |p: &str| p == "1-275";
        assert!(hostile_and_here(Some("1-61"), Some(HOME), HOME, is_team));
        assert!(!hostile_and_here(Some("1-61"), Some("2-9"), HOME, is_team));
        assert!(!hostile_and_here(Some("1-275"), Some(HOME), HOME, is_team));
        // Unknown owner is treated as hostile — better to check than to ignore.
        assert!(hostile_and_here(None, Some(HOME), HOME, is_team));
    }

    /// Sizing check: a 6 HP Command Ship taking ~1 net damage per shot needs
    /// more shots than the old 30/hour ceiling allowed inside one raid.
    #[test]
    fn hourly_budget_can_finish_one_raid() {
        let cfg = AutoResponseConfig::default();
        // Four minutes of looks, at the pace a watched raid is followed.
        let pace = raid_pace_ms(1_507.0, cfg.interval_secs) / 1000.0;
        let shots_available = (4.0 * 60.0 / pace) as usize;
        assert!(
            cfg.max_shots_per_hour >= shots_available,
            "hourly cap {} cuts off a raid that affords {} shots",
            cfg.max_shots_per_hour, shots_available
        );
        assert!(shots_available >= 6, "need >=6 shots to kill a 6 HP CMD at ~1 net dmg");
    }

    /// The seize lock is 22 blocks whatever a block takes, so a watched raid is
    /// looked at several times inside it at either pace the chain has had, and
    /// never less often than the player's own scan.
    #[test]
    fn a_watched_raid_is_followed_at_the_chains_pace() {
        let scan = AutoResponseConfig::default().interval_secs;
        for block_ms in [1_507.0, 5_280.0] {
            let looks = 22.0 * block_ms / raid_pace_ms(block_ms, scan);
            assert!(looks >= 6.0, "{looks:.1} looks in the lock at {block_ms} ms a block");
        }
        assert_eq!(raid_pace_ms(1_507.0, scan), 3.0 * 1_507.0);
        assert_eq!(raid_pace_ms(400.0, scan), RAID_PACE_FLOOR_MS, "never hammers the node");
        assert_eq!(raid_pace_ms(60_000.0, scan), scan as f64 * 1000.0);
        assert_eq!(raid_pace_ms(1_507.0, 1), RAID_PACE_FLOOR_MS);
    }

    /// Looking every few seconds must not write the same line every few seconds.
    #[test]
    fn a_followed_raid_says_a_thing_once_a_minute() {
        let mut said = HashMap::new();
        assert!(worth_saying(&mut said, "2-1", "no shooter", 0.0));
        assert!(!worth_saying(&mut said, "2-1", "no shooter", 5_000.0));
        assert!(worth_saying(&mut said, "2-2", "no shooter", 5_000.0), "another planet is another story");
        assert!(worth_saying(&mut said, "2-1", "plan 5-1 2", 6_000.0), "news is said at once");
        assert!(worth_saying(&mut said, "2-1", "plan 5-1 2", 66_001.0));
    }

    #[test]
    fn scan_interval_fits_inside_the_raid_window() {
        assert!(AutoResponseConfig::default().interval_secs <= 30);
    }

    #[test]
    fn hourly_budget_grants_then_refuses() {
        SHOT_LOG.lock().unwrap().clear();
        assert_eq!(reserve_shots(4, 5), 4);
        assert_eq!(reserve_shots(4, 5), 1, "only one slot left in the window");
        assert_eq!(reserve_shots(1, 5), 0);
        SHOT_LOG.lock().unwrap().clear();
    }

    #[test]
    fn incident_cooldown_suppresses_a_repeat() {
        INCIDENT_SEEN.lock().unwrap().clear();
        assert!(!in_cooldown("1-61", 300));
        mark_incident("1-61");
        assert!(in_cooldown("1-61", 300));
        // A zero-length cooldown never suppresses.
        assert!(!in_cooldown("1-61", 0));
        INCIDENT_SEEN.lock().unwrap().clear();
    }

    /// A config file written before the 2026-09-16 simplification carries
    /// fields that no longer exist (mode, per-incident cap, panic_refine…).
    /// It must still load with `enabled` intact: `load_config` falls back to
    /// `Default` on a parse failure, and Default is OFF — the same silent
    /// switch-off that took auto_raid offline for a day once.
    #[test]
    fn an_older_config_file_still_loads_and_stays_enabled() {
        let older = r#"{
            "enabled": true, "autonomy": "auto", "interval_secs": 20,
            "mode": "decapitate", "max_shots_per_incident": 500,
            "max_shots_per_hour": 524, "incident_cooldown_secs": 20,
            "min_charge_margin": 0, "prefer_counter_free_ambit": false,
            "panic_refine": true, "include_primary_shooters": false,
            "dry_run": false
        }"#;
        let cfg: AutoResponseConfig = serde_json::from_str(older).expect("older file must load");
        assert!(cfg.enabled);
        assert_eq!(cfg.autonomy, Autonomy::Auto);
        assert_eq!(cfg.max_shots_per_hour, 524, "the operator's value survives");
    }
}
